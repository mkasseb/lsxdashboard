# NBM model guidance

How the optional National Blend of Models (NBM) ranges are matched, extracted and published, with the
measurements behind each limit. The [README](../README.md) covers the rest of the dashboard.

## Seven-day temperature range

Supplemental NBM ranges appear alongside official NWS day/night entries in the forecast card.
**NBM model range** spans P25–P75 alongside the official NWS high/low. Expand a day for the unchanged
NWS Day/Night forecast, a short explanation of the middle 50% (outcomes outside remain possible),
and a period-mismatch note only where the matched intervals differ. **Timing & model details** is a
native keyboard-accessible disclosure for the NWS temperature and exact interval, native NOAA
NBM P25/P50/P75 values (P50 is the median), and the model's 18-hour interval. Missing model sides are
explicit and do not suppress a usable side. Unavailable guidance leaves the official forecast usable.
Ranges remain visible with every day collapsed. When no range can be shown, the same compact
position displays an unavailable reason (including expired data); values older than 24 hours
remain withheld. An immutable preview can be refreshed from already-published main data without
running extraction, changing schedules or altering source/retrieval timestamps.
Disclosure state follows the location and NWS intervals across model refreshes and forecast repaints;
new dates and locations do not inherit state by row index. All model annotations remain inside the
existing snapshot-exclusion boundary, so the NWS snapshot schema and lifetime are unchanged.
For an in-flight native mouse/touch/keyboard activation, usable guidance for the same NWS periods
repaints after the native click. Full NWS packages publish with their rows, and the latest update
wins over context-only repaints. Changed dates/periods, location resets and unusable model sources
bypass this hold; missed release events recover when the native pressed state has ended.
While a full NWS package waits, its daily snapshot is withheld until the new rows paint.
The collapsed **About NBM ranges & unmatched windows** section explains the percentiles,
source age, nearest cell, coverage, and windows that cannot be paired. `/?nbm=0` disables guidance.

Placement requires a unique same-kind match in both directions covering at least 75% of the
NWS interval. This overlap rule does not make the windows equivalent: differing endpoints
are explicitly labeled. Missing official values, ambiguous overlaps, expired periods, and
invalid or stale model data never produce paired comparisons. Zero temperatures are valid.
All displayed endpoints use America/Chicago, including each endpoint's DST offset. Model
annotations are excluded from saved NWS HTML and require both current-location sources after
reload. The existing static dataset and publisher are reused; no new storage, backend, credentials,
or infrastructure costs are introduced.
NWS forecasts, headlines, warnings and risk decisions receive no NBM values.

### Regional refresh

The smallest supported pipeline is one Python/ecCodes extraction producing static JSON, with
no database or request-time backend. It downloads each selected GRIB message once for the entire
region. To run it locally (normal TLS only):

```bash
python3 -m venv /tmp/nbm-venv
/tmp/nbm-venv/bin/pip install -r tools/nbm-requirements.txt
/tmp/nbm-venv/bin/python tools/nbm-refresh.py --output-dir data
python3 -m http.server 8787
# Open http://localhost:8787/
```

Default discovery examines actual QMD publication within the last 24 hours and considers the two
newest published cycles. It does not infer readiness from core. Eighteen consecutive native maximum/minimum windows (about nine days)
are required before replacing the current dataset. The newest cycle receives up to three attempts,
15 seconds apart, including index-before-GRIB and incomplete-index publication races; a prior
published cycle may then be used within the same source-age limit. Transient network failures are
bounded; access denials and invalid GRIB metadata/order fail closed. An explicit `--run YYYYMMDDHH`
is available for current-cycle validation, not historical data masquerading as live data.

`.github/workflows/nbm-refresh.yml` is started by a Cloudflare timer ([setup](#the-outside-scheduler)), with
GitHub's own hourly schedule at minute 17 UTC as the backup, and also accepts manual workflow dispatch. Publication is restricted to `main`. Hourly checks accommodate delayed QMD
publication; only changed validated cycles or revisions make a data commit and trigger Pages.
Manual main-branch runs additionally verify the public data hash/receipt and rendered mobile/desktop
card over normal TLS, including nearest-cell values and native interval labels. Verification polls
Pages for at most five minutes and fails if the expected data is not served; it does not bypass TLS.
This browser job does not run on scheduled runs, from either scheduler.
The extraction job uses read-only access and retains artifacts/status for three days; the separate
publisher uses only the approved job-scoped built-in token write permission.

### Coverage and matching

Supported geography is **38.2–39.2°N, 91.1–89.5°W**, a metro rectangle, not the full LSX county-warning
area. It includes Lake St. Louis, St. Louis, Belleville, Edwardsville, Washington, Arnold and Alton.
Existing dashboard LSX location checks still apply. Requests outside the rectangle show unsupported
coverage. Inside it, the card selects the nearest stored native GRIB cell by spherical distance,
requiring at most **3 km**; it neither interpolates values nor substitutes a station. A small grid
padding permits correct selection at the rectangle's edges. All three percentiles use that same
cell, run and native interval. The point extractor uses schema 4; regional data uses schema 3. Both identify native [25, 50, 75]. Legacy P10/P50/P90 schemas are rejected.

### Data correctness and freshness

Actual QMD extrema are TMP records with GRIB2 template 4.10 and maximum/minimum statistical
processing (2/3), in kelvin at 2 m. Validated native windows are **18 hours**, not local calendar
highs/lows. For example, the October 8 maximum spans Oct 8 07:00 CDT to Oct 9 01:00 CDT; the following
minimum spans Oct 8 19:00 CDT to Oct 9 13:00 CDT. Both endpoints use America/Chicago independently
across DST. Hourly percentiles are never used to derive extrema; crossed percentiles are rejected,
not reordered. P50 is the model median, not the official NWS forecast.

Regional schema 3 stores a shared cell table and shared per-interval provenance, plus three Kelvin
values per cell. Each message preserves its NOAA URL, byte range, SHA-256, ETag, upload time, decoded
cycle, native interval and grid identity. The browser converts the selected cell to Fahrenheit and
revalidates the percentile group. Cycle age never resets on extraction or page refresh. Data 24 hours old
or older is withheld on the next 15-minute card refresh; expired native intervals are removed.
The 24-hour limit is dashboard policy, not a NOAA SLA.

Local writes use a flushed temporary file and atomic replacement, with a writer lock and rejection
of cycle rollback. A failed extraction leaves previous data bytes and retrieval/source timestamps
unchanged and emits `nbm-status.json` with a nonzero process/job result. Status preserves discovered
candidates, retry/fallback notes, the triggering candidate/phase/URL/range/attempt, per-phase request,
byte and completion counts, elapsed time and peak RSS on success and failure. Two distinct cycle snapshots are retained under
`history/`; GRIB downloads are not stored. Runtime JSON, receipt, status, lock and history are Git-ignored.

An unchanged-source gate reuses retained output only when its validation receipt matches the bytes,
validator version and cycle, the current validated index ranges match, and the readiness inventory
confirms unchanged GRIB ETags and publication times for all eighteen windows. Structural consumer
validation also runs before reuse. Version probes no longer consume re-extraction capacity when a
late window has changed. The `regional-quartiles-v2` receipt identity rejects legacy data and receipts even for the same source cycle. A missing receipt, old schema or source revision requires native extraction. An unchanged result reports
`changed:false` without rewriting data, receipt, history or retrieval time. `nbm-status.json` still
records the check; the publisher gates on `changed` and never commits status timestamps.
The receipt is local integrity evidence, not a signature or a replacement for source validation.

**Persistence boundary:** the manual workflow uses a fresh temporary directory each run. Its history
is not cross-run persistence and its artifacts are not a public serving endpoint. Last-good retention
across jobs requires a persistent publication adapter to load/preserve the existing object;
the publisher below implements that adapter. If runtime data is absent, the card shows unavailable. The committed compressed regional fixture is recorded test evidence only
and is never fetched by the dashboard. A retained file becomes stale by source age even if every later
refresh fails. Job failures/status artifacts provide reporting; no new notification integration exists.

### Data-only publisher

The approved publisher (`tools/nbm-publish.py`) is wired as a separate job with **job-scoped
`contents: write`**, using the built-in `GITHUB_TOKEN` through checkout. This permission is
repository-wide; it is not a GitHub-enforced path permission. The publisher's temporary Git index
and final tree comparison permit only `data/nbm-range.json` and `data/nbm-receipt.json`. Other staged
files, status timestamps, local history and application code cannot enter its commit.

The user authorized rollout using the existing Cloudflare Free plan (500 builds/month), accepting
that current consumption is unverified. Supplied settings confirm `main` automatic deployments,
include paths `*`, no build command and root output. Existing branch/Actions rules remain authoritative:
the readable `protect-main` ruleset blocks deletion and force-push; classic protection and Actions
settings returned 403. Normal operations must fail on policy rejection; never bypass restrictions,
create credentials or change security settings. The hourly schedule and main-only publisher implement
the approved rollout, subject to successful normal merge, workflow and deployment verification.

Extraction now loads the last committed dataset/receipt from `main` into its temporary output,
allowing unchanged-cycle reuse across jobs. It fails closed on an incomplete retained pair.
The publisher checks the receipt hash, recent successful status, source age, all regional percentile
rows and consumer provenance validation before fetching the latest `main`. It rejects older cycles
or older/equal retrieval revisions, and aborts if publishing/validation code changed during the run.
An unchanged result requires byte-identical remote files and makes no commit.

A candidate commit has the latest remote head as its sole parent, retaining concurrent app changes.
Exactly one ordinary fast-forward push is attempted. A competing push or branch-rule rejection fails
closed; there is no force-push, rebase, automatic merge or retry of an ambiguous push. The next run
reads the actual remote state. Workflow concurrency serializes NBM jobs, while Git also protects
against other writers. Remote files change together in one commit. Extraction/validation failures
leave last-good data serving; failed Pages deployment leaves the prior deployed version. A lost
push response may mean Git accepted the commit: the audit explicitly requires inspecting remote state.

Publication is bounded to two current files (each at most 2 MB), one commit and one push per run,
a five-minute publish job, and three-day audit artifacts. Local extraction retains at most two cycle
snapshots; those snapshots are not committed. The commit message records run, data SHA-256, parent,
workflow run and attempt; result JSON records the published commit or failure. Git history is still
cumulative and needs an agreed long-term policy before recurring operation. Consumer staleness uses
source age even if retained files survive every subsequent failure.

Offline tests use temporary bare Git remotes, including rejected writes and concurrent updates;
recorded data is never published by these tests. Run `python3 tools/nbm-publish-tests.py`.

### Full seven-day horizon and measured operating impact

The first prototype deliberately extracted only six native extrema windows (roughly three days).
Blank later rows were an extraction limit, not evidence that NOAA lacks later percentiles. On
2026-10-08, current 00Z QMD indexes contained complete native P10/P50/P90 groups through at least
forecast hour 258. The bounded extractor now selects 18 consecutive windows, with 12-hour-spaced
endpoints at 06/18 UTC and each native interval retaining its actual 18-hour length. This gives
buffer beyond seven NWS rows for a cycle up to 24 hours old, partial first/last periods and DST.
Only unique same-kind overlaps are paired; a missing/ambiguous NWS period is never synthesized.

The consumer accepts six-window quartile recordings for tests; legacy percentile schemas fail closed. New publication requires
all 18 windows; incomplete new cycles retry/fall back within existing limits and never publish a
shortened replacement. A cached six-window snapshot cannot pass the longer-plan unchanged gate.

The authentic full-horizon rehearsal selected **2026-10-08 00Z**, because the newer 06Z cycle's
f024 index was not yet published. It validated **2,969 cells, 18 windows, and 54 GRIB messages**:
**115,295,645 bytes**, **87 requests**, **122.220 seconds**, **184.96 MiB peak RSS**. JSON is
**1,244,080 bytes** (see the recorded compressed fixture), versus the prototype's 508,060 bytes.
A second check reused byte-identical data and its original retrieval time: **510,048 bytes**,
**51 requests**, **40.516 seconds**, **32.0 MiB RSS**, `changed:false`. These measurements are in
`tools/fixtures/weather/nbm-regional-full-*`; recorded data is used only by tests.

All existing limits remain unchanged: 100 requests, 150 MB, 10-minute extraction budget,
15-minute workflow timeout, 2 MB candidate-size ceiling and the same supported region. The larger
extraction leaves less retry headroom; exhausted budgets retain last-good data and its stale state,
so a delayed cycle is not guaranteed to recover within the same run. The longer
horizon needs about three times the GRIB transfer per changed cycle and 2.45 times the client JSON
payload. At 120 changed extractions plus 600 unchanged checks per 30 days, this measured scenario
is approximately **14.14 GB downloaded and 650 minutes** of work before startup/retries, versus
4.72 GB and 338 minutes for the earlier prototype measurements. If every hourly artifact retained
both current and new-history JSON, 72 artifacts would be about 179 MB raw before compression.
Storage/transfer use increases; no new service, credentials, region, paid entitlement, or billing
commitment is introduced. Changed-cycle publication frequency and Pages build count are unchanged.

### Original six-window measurements (historical baseline)

On 2026-10-07, automatic discovery selected **12Z QMD**, with 06Z also published. The run extracted
**2,969 cells and six windows** using **38,480,036 downloaded bytes**, **42 requests**, **55.089 seconds**
and **185.23 MiB peak RSS** on this Linux environment. Output was **508,060 bytes** (about 100 KB gzip).
These are extraction measurements; runner startup and dependency installation add time. The recorded
source and measurements are in `tools/fixtures/weather/nbm-regional-*`. A 2,665-point offline sweep
of the authentic grid found complete supported coverage, with maximum nearest-cell distance about
1.711 km. Regional values at the original default point match the independent earlier point capture.

Bounds per invocation: 100 HTTP requests, 150 MB response budget, a 10-minute work budget checked
between requests, 20-second network timeouts, and a 15-minute workflow timeout. These fail closed
rather than widening the region or dropping checks. Bounded retries may repeat a partially downloaded
cycle, but the extractor never repeats a full download for each location. Cross-run reuse requires
supplying the previously validated JSON and receipt from persistent storage or repository checkout.

The retained-data gate was tested against the original authentic capture without repeating extraction:
**174,884 bytes**, **30 requests**, **22.767 seconds**, **23.75 MiB RSS**, `changed:false` and identical
output bytes. Hourly checks therefore do not require hourly GRIB extraction or deployment. Using the
typical four QMD cycles/day as a planning scenario gives about 120 extractions and 600 unchanged checks
per 30 days: approximately **4.72 GB downloaded and 338 minutes** of measured work, before startup,
installation, source revisions and retries. Publication timing and cycle availability are discovered,
not assumed. A fresh-run rehearsal without retained data would still re-extract each time.

These are planning scenarios, not a dollar quote or a guarantee. Artifacts include current plus history copies; with the
fresh-run rehearsal and three-day retention, 72 hourly artifacts would hold roughly 73 MB of raw
JSON before archive compression, plus small status files. Existing repository artifacts share quotas.

This repository is public and uses standard Ubuntu runners, which GitHub currently documents as
[free runner usage](https://docs.github.com/en/billing/concepts/product-billing/github-actions).
Storage remains plan-dependent; no account billing entitlement was assumed. Cloudflare Pages Free
currently allows [500 builds/month](https://developers.cloudflare.com/pages/platform/limits/).
Publishing only newly validated cycles at four/day would use about **120 builds/month**, leaving
roughly 380 for ordinary app builds, previews, revisions and other usage within that quota. Actual
current consumption is unverified and was explicitly accepted by the user. Do not equate 720 hourly checks with 720 site builds.

**Simplest infrastructure option:** keep the existing Git-connected Pages deployment and publish
data-only commits only when `changed:true`. The job starts with the
last committed dataset and receipt, retains them on failure, validates a complete replacement, then
atomically commits only the approved data paths against the current branch head. No-op checks must produce no commit or build;
failed deployment must leave the prior Pages version serving. The existing same-origin data URL and
new revalidation header avoid CORS changes. This uses existing hosting and needs no new storage product.

**Actual repository constraint:** the visible `protect-main` ruleset blocks deletion and force-push.
Classic protection/default-token settings remain inaccessible (403). The user approved job-scoped
built-in token writes and rollout despite unverified consumption; existing account restrictions remain authoritative.
If classic settings require PR review, preserve that review path rather than bypass it. No PAT/App token
or relaxed protection is needed or authorized.

Automated repository updates add commit noise and long-term Git history; deleting old working-tree
snapshots does not prune that history. Concurrent app changes require conflict-safe retry rather than
force-push. GitHub notes that ordinary pushes made with
[`GITHUB_TOKEN` do not start another Actions run](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow),
so required validation must run in the publisher itself. Pages documents
[deployments on branch pushes](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/),
but the eventual approved automation identity must be verified in a non-production test before
assuming it triggers this specific installation. Other automation identities may also trigger the
ordinary app CI matrix. Only the approved built-in token permission is declared on the publisher job.

**Operating limits:** four new cycles/day is roughly 120 monthly data builds, not a guarantee.
Same-cycle NOAA revisions, validation-version changes requiring refreshed output, ordinary app
commits, previews and retries can add builds. Unchanged checks never commit status timestamps.
Check usage periodically; if quota is exhausted, preserve last-good data and let source-age expiry
withhold stale values. Pause the NBM workflow if needed rather than buying services or bypassing policy.

Normal-TLS access was verified for the [S3 source](https://noaa-nbm-grib2-pds.s3.amazonaws.com/),
[NOMADS](https://nomads.ncep.noaa.gov/pub/data/nccf/com/blend/prod/) (HTTP/1.1; malformed HTTP/2 header)
and [NBM docs](https://blend.mdl.nws.noaa.gov/nbm-documentation). The
[VLab textcard docs](https://vlab.noaa.gov/web/mdl/nbm-textcard-v5.0) returned 403; no station fallback
is implemented. Source cycle, upload time and retrieval time remain separate.

```bash
node tools/nbm-tests.js
python3 tools/nbm-extract-tests.py
python3 tools/nbm-refresh-tests.py
NODE_PATH=/path/to/playwright/node_modules CHROMIUM_PATH=/usr/bin/chromium \
  NBM_ARTIFACTS=/tmp/nbm-visual node tools/nbm-browser-tests.js
```

Tests distinguish authentic captures from deliberate malformed-data/outage mutations and cover
regional matching, boundaries, native-period provenance, unit/order failures, DST, retries,
publication races, retention, atomic interruptions, source-age preservation, and bounded main-only scheduling.
Existing dashboard checks remain required.

## Optional 24-hour NBM temperature band (dependent review)

The hourly branch depends on the reviewed seven-day work in PR #58. The existing NWS hourly
line, values, summaries, precipitation, headlines and risk logic remain primary. A checkbox in
**Plan your day** enables a separate **NBM model range** (native P25–P75) in the 24-hour view. It plots the
actual model bounds; the NWS line can be outside them. Slider, keyboard and touch details show
P25/P50/P75 and the valid Central time with CDT/CST. The range is model guidance, not an NWS
confidence interval. Longer views remain NWS-only; no interpolation fills missing native hours.

`tools/nbm-hourly-refresh.py` independently extracts instantaneous **TMP at 2 m**, GRIB2 PDT6,
NOAA centre, Kelvin, native P25/P50/P75. It checks decoded run, forecast step, valid UTC time,
percentile order and the identical subset grid/cell coordinates across all groups. These fields
are not the 18-hour TMAX/TMIN extrema. Current inventories were verified to include hourly
percentiles through f060; later sampled fields are three-hourly. QMD publication is about seven
hours behind its 00/06/12/18Z cycle, unlike the faster core product. The separate hourly payload
contains f001–f048, so a source younger than 24 hours can cover the current rolling 24-hour window.
The browser requires unique exact UTC matches to one-hour NWS periods, with no replacement of
missing NWS temperatures and no substitution of model values into official forecasts.

The actual download source is NOAA NOMADS' regional GRIB subset service. The region is padded
by 0.08 degrees before extraction and trimmed to the existing 0.05-degree cell halo. The complete
rehearsal retained 2,969 cells. Thirty P10/P50/P90 comparisons at corners, edge midpoints and
interior points in one authentic hour matched the original S3 full-grid native cells and values;
this is sampled cross-source verification, not proof that all source files are byte-identical.
The recorded subset GRIB and `nbm-hourly-edge-audit.json` make that check inspectable. All 48
hours independently passed decoded metadata, coverage and percentile validation.

NOMADS supplies Last-Modified and Content-Length, not S3's ETag. Each original NOMADS object's
metadata is checked before and after its subset is decoded; the subset SHA256 is recorded.
S3 listings are used only to discover actually published cycles (NOMADS can return 403 for an
unpublished path). An access denial is never treated as a retry/fallback signal. The unchanged
check compares all 48 NOMADS revision indicators and a retained receipt; it is not a cryptographic
proof against an upstream edit preserving both timestamp and length. No cross-source ETag identity
is claimed. Source age is based on the actual run; unchanged checks preserve retrieval time.

Hourly bounds are separate from the daily pipeline: **180 requests, 30 MB downloaded, 600 seconds,
30-second request timeout, two attempts for transient failures, 4 MB output**, and a one-second
pause between subset requests. The October 8 06Z full rehearsal measured **146 requests,
6,408,858 bytes, 410.123 seconds, 107.07 MiB peak RSS**, and **3,819,936 bytes of JSON**. The newer
12Z QMD was not listed. Values are retained to 0.001 K (maximum rounding error 0.0005 K, less than
0.001°F), avoiding meaningless decimal expansion from subset repacking. The first rehearsal
rejected oversized output; it did not publish it or relax the size guard. A subsequent unchanged
check used **50 requests, 1,038 response-body bytes and 23.157 seconds**, without replacing the
snapshot. Measurements are in `tools/fixtures/weather/nbm-hourly-*-status-recorded.json` and
`nbm-hourly-status-recorded.json`. Header/transport overhead is not included in body-byte counts.

At 120 changed cycles and 600 unchanged checks per 30 days, these measurements imply roughly
**0.77 GB of downloaded bodies and 1,052 execution minutes**, before runner setup/retries, in
addition to the existing daily job. The hourly browser payload adds 3.82 MB uncompressed per
changed response (1.07 MB with local gzip; actual delivery encoding can differ). If retained as 72 hourly artifacts, one snapshot each is about 275 MB raw before
compression. These are scenarios, not a new spending commitment. No paid service, credentials or
browser network permission is added. Reliability and latency of NOAA's subset service remain an
operational dependency; budget exhaustion or malformed/incomplete groups preserve last-good data,
which still expires at 24 hours of source age.

Hourly status includes the last operation and up to eight download-error diagnostics: candidate,
forecast hour, phase (inventory, metadata before/after decode, or subset), requested method, attempt,
HTTP status and sanitized response/redirect URL when available. Credentials, query strings, fragments,
foreign/private paths, response bodies and headers are not logged. Error text uses safe classifications
and omits upstream reason strings and arbitrary parser/exception messages. Diagnostics do not change
redirect handling, retries, fallback or resource limits.

`tools/nbm-hourly-publish.py` reuses the existing guarded Git publisher but permits only the hourly
JSON and receipt. It rejects partial, stale, malformed, oversized, rollback or obsolete-code
candidates and preserves unrelated files. Real local Git tests cover races and remote rejection.
The **NBM hourly rehearsal** workflow is manual and read-only: it produces artifacts without a
schedule or publication job. Production activation is handled by the combined release configuration
below. Immutable review previews still expire normally rather than silently refreshing themselves. Hourly model graphics are excluded from
saved NWS chart HTML and cannot pair with restored-only official data.

## Refresh reliability and publication budget (PR #59, release activation)

This section supersedes the earlier prototype's activation and four-cycles/day planning
assumptions. The daily and hourly products now share **one recurring workflow and one publisher**.
The release-approved cron checks hourly at minute 17 on `main`, unless the repository variable
`NBM_REFRESH_ENABLED` is explicitly `false`. Publication and manual verification use the same
opt-out. An unset variable enables this reviewed release configuration; branch dispatches remain
read-only rehearsals. Variable administration is not available to the release integration, so
activation is an ordinary reviewed code change rather than a new credential or permission. The existing
job-scoped `contents: write` permission is unchanged, and the workflow itself uses no secrets.
The hourly-only workflow remains manual and read-only, with no second schedule.

### The outside scheduler

GitHub's `schedule` is best effort. Asked for 24 runs a day, it started between 1 and 5 a day from
November 30 to December 24, with 17 gaps over 12 hours and the longest 26.5 hours. A range is withheld at 24 hours of
cycle age, so a long gap takes it off the page. A small Cloudflare Worker, [`tools/nbm-scheduler-worker.mjs`](../tools/nbm-scheduler-worker.mjs),
now starts the same workflow through GitHub's API. GitHub's schedule stays as the backup.

**When it runs.** From December 18 to 24, NOAA finished posting the 00Z, 06Z and 12Z cycles 7.4 to 7.9 hours after
their run time, and 18Z after 7.6 to 8.7 hours. The first start in each publication window comes after that. A start during the
upload could publish one product, use up the window and leave the other waiting six hours. The later starts
recover a failed run, and cost about a minute when the window is already used.

| Publication window (UTC) | Cycle it picks up | Starts (UTC) |
|---|---|---|
| 00–06 | 18Z, the day before | 03:10, 04:10, 05:10 |
| 06–12 | 00Z | 08:10, 09:10, 10:10, 11:10 |
| 12–18 | 06Z | 14:10, 15:10, 16:10, 17:10 |
| 18–24 | 12Z | 20:10, 21:10, 22:10, 23:10 |

These starts set the workflow's `scheduled` input. They follow the same rules as GitHub's schedule: `main` only,
stopped by `NBM_REFRESH_ENABLED=false`, no live browser check, and the same limit on data commits.

**Setup, once.** The Worker is not deployed with the site.

1. On GitHub, open Settings → Developer settings → Personal access tokens → Fine-grained tokens. Create a token
   with access to **only** `lsxdashboard` and one repository permission, **Actions: Read and write**. It can start,
   cancel and re-run workflows. It cannot change code.
2. In the Cloudflare dashboard, create a Worker named `nbm-scheduler` from the "Hello World" starter. Replace its
   code with the whole of `tools/nbm-scheduler-worker.mjs` and deploy.
3. In the Worker's settings, add a **Secret** named `GITHUB_TOKEN` holding the token. Never put it in the
   code or in this repository.
4. Add a **Cron Trigger**: `10 3-5,8-11,14-17,20-23 * * *`. Cloudflare reads it as UTC.
5. After the next start time, check that GitHub's Actions tab shows an "NBM combined refresh" run started by
   `workflow_dispatch`.

Put the token's expiry date on a calendar. Once it expires, every start fails with a 401 in the Worker's cron history and
only GitHub's own schedule is left. To stop the outside scheduler alone, delete the Cron Trigger.

Each eligible check starts from committed daily/hourly pairs and the publication budget on a
freshly fetched `main`. Each producer has independent bounds and a 630-second process deadline.
The sequential extraction job has a 38-minute limit: up to 1,890 seconds of producer execution
(daily, hourly and one hourly retry), a 75-second wait, plus checkout/setup/reporting. Daily source limits remain 100 requests/150 MB/600 seconds;
hourly limits remain 180 requests/30 MB/600 seconds, 4 MB output, two request attempts, and
one-second subset pacing. Failed/timed-out products cannot reuse a previous successful status.
Known resource use is reported even on producer failure; killed-process totals are explicitly
marked `resourceUsageIncomplete`, and their unreported work is not claimed as zero.

Daily readiness requires the exact eighteen native-window CONUS GRIB keys and their indexes.
The bounded [S3 inventory](https://docs.aws.amazon.com/AmazonS3/latest/API/API_ListObjectsV2.html)
starts at the first required forecast hour and follows at most four pages of 1,000 keys, stopping
once every required key is present even if unrelated later keys remain truncated. Missing required
keys skip that candidate before index/range extraction; malformed metadata or pagination fails closed.
Inventory is an admission check, not a substitute for index or decoded GRIB validation. Indexes and
ranges use [If-Match](https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html) and must agree
with inventoried ETags, publication times and sizes. A changed source version fails the invocation.

Daily discovery, inventory pages, indexes and ranges retry only the failing step, at most three
attempts with 15-second waits inside the existing invocation budget. Completed indexes and decoded
messages stay in the current candidate's local work; they are not fetched again on a later transient
failure. There is no persistent download cache or whole-cycle restart. Candidate and fallback
admission reserve eighteen index requests and 54 range requests; once indexes are validated, the
remaining 54 range requests and their exact total bytes are reserved. Retry and inventory overhead
must fit around that remaining work. If a late failure leaves insufficient capacity for another
complete candidate, fallback is declined before further network work and last-good data is retained.
These reservations do not guarantee recovery under every outage within the unchanged limits.

Hourly readiness now requires every exact CONUS f001–f048 file in the bounded S3 inventory.
A listing may be truncated after those files because it contains other regions; all 48 required
keys must still be present. Advertised incomplete cycles and transient failures receive at most
two selection attempts, 15 seconds apart, within the same total resource budget, before an older
eligible cycle is considered. Missing/invalid percentiles cannot enter a published snapshot.
403/access denials are never retried or hidden by fallback.

**One more hourly attempt in the same run.** A failed hourly product is run once more, from the start and
with its own unchanged limits, after 75 seconds. The two failures with saved diagnostics had different causes:

| Run | What happened |
|---|---|
| 284, December 23 | NOMADS was slow. Six 30-second timeouts used up the 600-second budget at hour 33 of 48. |
| 287, December 24 | NOMADS answered a HEAD request with a bare 302 (no redirect target) after 42 requests in 4 seconds. |

The bare 302 is probably NOAA's limit of
[120 hits a minute per address](https://www.weather.gov/media/notification/pdf2/scn21-32nomad_changes.pdf),
which counts everyone who shares a runner's address. That is not proven, so the wait is longer than a minute
either way. A 302 that names a target, 401, 403 and any other unexpected HTTP answer count as an access
denial (`accessDenied` in the status) and are not retried. Every check on the data runs again in full.
`nbm-combined-status.json` counts both attempts and keeps the first one's diagnostics (`previousAttempt`).

Both products must be individually
complete for publication (18 native daily windows; 48 instantaneous hourly fields). A failed
product retains its entire last-good pair, while its healthy sibling may publish. Their source
cycles may differ; no source age is reset by checking, retaining or publishing data.

`nbm-combined-publish.py` validates each candidate/status/receipt independently, fetches current
`main`, checks code freshness and per-product rollback, and uses one private Git index for one
ordinary fast-forward push. Changed pairs and `data/nbm-publication.json` are committed atomically.
Only those **five allowlisted data files** can change. A failed sibling is omitted completely;
its remote bytes stay intact. A partially successful publication is explicitly audited as
`degraded` and returns a failed job status so the failure remains visible. Two failed products
make no commit. A race/rejection never force-pushes, rebases or automatically retries an ambiguous
write. Local interrupted pairs are not atomic across two filesystem replacements, but an invalid
receipt or unsuccessful status prevents them from becoming a Git publication.

**Budget:** the manifest allows one changed data commit assigned to each six-hour UTC
preparation window (00–06, 06–12, 12–18, 18–24). If one product failed in that commit, the manifest names
it (`owed`). Later checks in the window then extract only that product, and may publish it once. There
is never a third commit in a window. A product that failed on an access denial is not owed. The same cap applies to manual publisher calls.
It is read from the fetched remote head and advanced only in a changed publication. Unchanged,
failed and deferred checks do not advance it. An absent manifest can bootstrap only with complete
history and no previous manifest; a deleted, malformed or future-dated established manifest fails
closed. `preparedAt` is the commit preparation time, **not a confirmed deployment timestamp**.
A push/build can complete across a window or billing-month boundary; neighboring windows can
publish close together. The cap is 120 assigned commits over 30 UTC days or 124 over 31 when both products
work, and 240 or 248 if one failed in every window. It is not a
promise about all builds in the Cloudflare billing month.

A closed window with nothing owed skips NOAA extraction and decoder installation. The next open window performs
fresh validation; deferred candidates are not blindly published later. A fixed f001–f048 hourly
payload is aligned to the rolling view in the browser, so moving the clock or requested horizon
never rewrites the payload. A no-op preserves the original retrieval timestamp and receipt.
A late product or revision can wait nearly six hours after another product uses its window. So can a
failed one when nothing starts a second check in that window. GitHub alone started about one run per window on
December 22–24, which is why the outside scheduler starts three or four. This can cause an unavailable interval during upstream disruption: old data is
still withheld at 24 hours of **source-cycle age**. The cap deliberately trades fastest possible
recovery for a predictable data-commit budget; the approved release retains that tradeoff.

Batching alone is insufficient: staggered daily/hourly arrivals can otherwise cause two commits
per cycle, and revisions could turn hourly checks into 720 monthly commits. Simulations cover
hourly revisions, clock/horizon movement, no-ops, fixed-window boundaries and sibling recovery;
real Git tests cover one transaction, retained bytes, rollback, concurrent writes and rejection.
Cloudflare documents [500 Free builds/month](https://developers.cloudflare.com/pages/platform/limits/).
App commits, preview builds, manual rebuilds, other writers and carried-over builds are outside
this publisher's cap. Existing account usage is unverified. No free-usage or zero-overage guarantee
is made for Cloudflare headroom or storage charges. All jobs in the refresh and rehearsal
workflows use standard `ubuntu-latest` GitHub-hosted runners. This repository is public, so
[that runner execution is free](https://docs.github.com/en/billing/concepts/product-billing/github-actions):
the runtime estimate below is not billable runner minutes or consumption of a private-repository
minutes allowance. Larger runners would be charged even for a public repository; none are selected.
Artifact/cache storage and other service limits remain separate from runner execution and
Cloudflare builds.

Live normal-TLS rehearsal measurements (October 8): fresh daily extraction **89 requests,
115,471,105 response-body bytes, 119.696 seconds**; a combined unchanged check **103 requests,
845,578 bytes, 70.345 seconds**, with unchanged hourly data/receipt bytes and retrieval time.
Recorded reports are `nbm-daily-reliability-recorded.json` and `nbm-combined-noop-recorded.json`.
The first rehearsal correctly isolated a too-strict inventory check as an hourly failure while
daily extraction succeeded; the inventory handling was corrected and the combined check passed.
The earlier authentic full hourly extraction measured 146 requests, 6,408,858 bytes and 410.123
seconds; the new full inventory adds roughly 0.34 MB compared with its old discovery query.
Combining those observations, a planning scenario of 120 paired extractions, 120 eligible no-ops
and 480 closed-window skips is approximately **14.8 GB of NOAA response bodies, 40,560 requests
and 1,200 producer minutes of runtime per 30 days**, before setup/retries—not paid runner minutes
for this public repository on standard runners. This is an estimate assembled
from separate measured runs, not a measured month or a bound. Failed runs can consume their full
budgets without publishing. Git checkout/history transfer, package installation, response headers,
artifact storage, app/preview CI and source revisions are additional. Full history is fetched for
reliable deleted-budget detection; repository growth therefore remains an operational cost.
Artifacts can include both current pairs plus daily history: roughly 6.3 MB per changed artifact
before compression in this rehearsal, about 450 MB if all 72 hourly artifacts were that size.
Account quotas and remaining usage are not verified here; this existing-service release makes no zero-overage promise.

The daily and hourly interfaces say **NBM model range** and use native NOAA P25/P50/P75.
Roughly 25% of modeled outcomes lie below the range and 25% above it; outcomes outside remain possible.
This applies to each hour or native extrema window, not the chance that the whole time series stays inside.
No accuracy improvement or confidence probability is claimed. P50 is the median, not the midpoint of P25
and P75. Daily details preserve explicit native 18-hour windows; hourly details retain exact UTC matching
and Central display time. Percentile definitions and source details remain keyboard/touch accessible. A failed browser check retains validated same-location guidance
with a clear previous-range notice until its original expiry; location reset clears it immediately.

## Native quartile draft preview

This scoped change replaces the three stored values with native NOAA P25/P50/P75; it does not add
wider percentiles or interpolate the old P10/P50/P90 values. Daily schema 3 (point schema 4), hourly
schema 2, top-level percentile tuples, member/hour tuples and new receipt identities all agree.
Legacy schemas and mixed identities are withheld. Snapshot v22 discards v21; versioned asset URLs
and real HTTP-cache upgrade tests cover retained old JSON. Same-cycle migration requires a real
native extraction, while valid no-ops retain original data, receipts and retrieval timestamps.
The optional threshold sentence and its tail-based API/styles/markup have been removed.

The October 9 00Z preview dataset was extracted once over normal TLS: daily **72 requests,
115,829,780 response-body bytes, 29.966 seconds, 1,244,105 output bytes**; hourly **146 requests,
6,718,439 bytes, 375.318 seconds, 3,819,881 output bytes**. Both include 2,969 native cells;
daily has 18 windows/54 messages and hourly has fixed f001–f048. The explicit-cycle command omits
normal discovery overhead. Historical measurements above used older percentile schemas and
remain historical evidence, not active quartile fixtures. Existing request/byte/runtime/output
limits and the six-hour production publication budget are unchanged. Header/transport, package,
Git and deployment overhead are outside measured response-body counts. Hourly output has only
180,119 bytes of remaining headroom; no five-value payload is introduced.

New authentic recordings are `tools/fixtures/weather/nbm-quartile-*`. Historical wider-percentile
recordings remain unmodified as negative controls. Tests cover old/malformed/mixed schemas,
missing periods, ordering, receipt/cache migration, no-ops/budgets, native daily/hourly alignment,
NWS wording/state, location changes, stale withholding and phone/desktop/200% text layouts.
[Preview provenance and measurements](native-quartile-preview.md) record sampled raw-GRIB
validation and limits. The immutable preview retains actual source timestamps and expires at
October 10 00Z; that expiry is distinct from production refresh failure. This draft does not merge,
activate production refreshes, change permissions, or create services/credentials.
