# Design notes

Why the code is shaped the way it is: what each decision replaced, what broke the first time, and
which parts are load-bearing. The [README](README.md) covers what this is and how to run it; this
file is for reading before changing the dashboard.

Markup lives in `index.html`, styles in `assets/dashboard.css`, pure decisions in
`assets/weather-core.js`, request adapters and the feed registry in `assets/weather-feeds.js`,
and rendering, maps, interaction and startup in `assets/dashboard.js`. These are ordinary static
files loaded in order, with shared browser globals and no build step or framework.

## What the checks cover, and how

With no build step there is nothing between an edit and production, so the mistakes that would
ship silently are checked mechanically. [`tools/check.py`](tools/check.py) catches the four
footguns this repo's shape creates — a syntax error in a served script, an origin the CSP
doesn't declare, an icon name with no `<symbol>`, and a missing or self-contradicting file at the
site root. [`tools/logic-tests.js`](tools/logic-tests.js) covers the pure decision functions:
`rangeRow()`, `alertLevel()`, `cardCmp()` and `coldVerdict()`. With no build step there is nothing
to transpile, so the harness reads the scripts referenced by the page and lifts declarations by
name. A rename fails loudly rather than leaving a test silently unused. Chromium browser scenarios
run in CI and verify the served scripts, styles, interactions and failure states; live map tiles
and other browser engines still require separate verification. `cardCmp()` and `ALERT_SEV_RANK` sit at the top level rather than
inside `loadAlerts()` for exactly this reason: the order of the alert list is the one thing about
that section a reader acts on, and it is asserted rather than eyeballed.

## The root files

Three root files are configuration rather than content, and Cloudflare Pages reads them by name:

- [`404.html`](404.html) — an unmatched path is answered with this file **and a 404 status**. With
  no such file the fallback is `index.html` at 200, so `/robots.txt` used to return 378 KB of
  dashboard (Lighthouse scored the site 92 on SEO and read it as 5,953 syntax errors), and every
  URL a crawler invented became another indexable, byte-identical copy of the homepage. Delete the
  file and all of that comes back silently, which is why `tools/check.py` insists on it.
- [`robots.txt`](robots.txt) — allows everything and points at the sitemap. There is nothing to
  exclude on a one-page site.
- [`sitemap.xml`](sitemap.xml) — the one URL there is, with no `<lastmod>`: nothing builds, so any
  date here would be a hand-written claim about freshness that starts drifting on commit.

That URL is stated in four places — `rel=canonical`, `og:url`, the sitemap's `<loc>` and the
`Sitemap:` line — each read by something that never sees the other three, so `tools/check.py`
fails if they stop agreeing. Moving the site means changing `SELF_ORIGIN` there and all four.

## One icon language, and it is not emoji

Every mark on the page except the sky-condition icons comes from the `<svg id="sprite">` block at
the top of `<body>`, drawn with `ic("name")`. Icons are stroked and sized in `em`, so a mark
inherits the colour and the size of the label it sits in — which is the whole reason for the
change. The page used to draw hazards in emoji, and emoji are a separate rendering engine: they
carry their own palette, so a heat mark could not take a warning's colour; they render as a
different picture on every platform; they sit off the text baseline; and they have tone, which is
a strange thing for a life-safety warning to have. Worse, nothing tied them together — heat was a
sweating face in five places and a flame in two, and rain was a cloud, a droplet or an umbrella
depending on which loader drew it. The sprite is one glyph per *concept*, so those are now the
same picture everywhere.

It is inline rather than a CDN set for the same reason Meteocons has a fallback at all: a page that
someone opens during severe weather cannot have its icons fail with the network. Inline also means
no origin to add to the CSP. `tools/check.py` fails if a name has no `<symbol>`, or if a `<symbol>`
has no caller — a `<use>` pointing at a missing id renders *nothing at all*, with no error anywhere,
so a typo in one arm of `hazIcon()` would silently drop an icon and stay dropped. Meteocons still
draws the sky in colour in the hero and the 24-hour chart, and `wxiFail()` now falls back to a
sprite glyph at the size the dead `<img>` had reserved.

## Severity is one ramp

`alertLevel()` returns one of `emergency → warning → watch → advisory → statement`, and the level
sets `--lv` on the card; every tinted thing inside it — the rail, the tint, the tier tag, the
progress bar, the "what to do" block — reads that one variable, mixed with `color-mix()` so the
tints follow the light theme instead of staying tuned to the dark one. This replaced two functions
that classified the same alert by two different rules at once: `alertClass()` on CAP `severity`
and `alertTier()` on the word in the event name. They disagree in practice — a Flood Advisory can
carry severity `Severe` — so a card would arrive tinted by one and tagged by the other. The ramp
ranks by the word, because that is what the reader is being asked to act on, and lets CAP severity
escalate (never demote) a step above it; a tornado warning is promoted outright, being the one
event where the word and the stakes are not the same size. The event *family* (`eventFamily`) is
*not* part of this and stays a separate axis: it answers "what kind of weather", which is a
different question from "how bad".

A **watch** is the one thing that escalation may not touch. NWS ships Tornado Watch with severity
`Extreme` — alone among watches; a sweep of every active watch in the country found `Severe` or
below on all the rest — so the rule was not handling an unusual product, it was firing on exactly
one product and firing wrong. A watch says conditions are becoming favorable, which is the tier the
word already names, and the emergency ramp is red, *pulses*, and never folds: a Tornado Watch was
arriving in the exact chrome of the Tornado Warning it most needs to be distinguishable from.

## Severity is not the sort key — location is

The office issues for forty-odd counties and the reader is standing in one spot in them, so
`cardCmp()` ranks coverage above level: an emergency leads, then everything covering this location
whatever its level, then everything else. It used to sort on level first, which reads right and
isn't — `alertLevel()` promotes every Tornado Warning to `emergency`, so a tornado two counties
away outranked a Severe Thunderstorm Warning genuinely overhead. Your Heat Advisory now sits above
a distant Winter Storm Warning, which is the correct answer to "what should I look at".

Severity sets how loud a card is; it never sets whether the card is *about you*. So it decides
nothing about which **section** a card lands in — that is coverage, alone. There used to be an
exception here, hoisting any emergency-level alert into the local section from anywhere, and what
it shipped was a card sitting under a heading that means "for this place" wearing a badge that said
it wasn't. A reader resolves that contradiction while deciding whether to move their family. The
distant tornado leads the elsewhere list instead, red rail and all. `cardCmp()` is unchanged by
this and simply runs inside each section now, so "an emergency leads" means it leads its own list;
the coverage term in it still does real work in the degraded flat mode, where zones never resolved
and one list holds everything.

## Coverage

Coverage is decided by `alertCoversMe()`, which is two tests because NWS issues alerts two ways:
storm-based warnings carry a polygon and get a real point-in-shape ray-cast (holes included), while
watches and advisories carry `affectedZones` and get an exact match against the zone URLs `/points`
hands us for this location. It returns *which* kind of match it was, so a badge can never claim
more than the evidence supports — "your forecast zone is included" is a different statement from
"you're inside this area", and NWS issues zone products against forecast zones rather than counties.
If `/points` fails the whole thing fails **open**: coverage becomes unknowable, nothing is ranked
down, and the list goes flat. A cluttered list is a much smaller failure than a hidden warning.

## Grouping is by event *and* coverage

NWS ships one record per zone group, so segments have to be consolidated or the list reads as a
dozen copies of one storm — but consolidating on the event name alone did it too well. A Severe
Thunderstorm Warning over this location and a different one three counties east arrived as one
card, flagged as covering you, wearing the union of both county lists: the local storm described
with geography that wasn't its own, and the distant one with no existence in the list at all. The
same hazard can now hold a card here and a card elsewhere, and neither speaks for the other. The
family fold (`FAMILY_CFG.merge`) is keyed the same way, and the two-way polygon↔card link on the
radar carries a `data-scope` alongside the event name, because a name no longer identifies a card
by itself.

## The rest of the office's area stays on the page

Alerts that don't cover this location sit below the local banners under one eyebrow, at one line
each. They used to live behind a collapsed "N alerts elsewhere" disclosure, which answered "is
anything out near me" with a number and made the reader tap to find out what. The rows are the
*same* `.alert` banner as the local cards — the section only takes things away (the subline, some
padding, some weight) and the existing head toggle puts them back — so there is one card renderer,
not a compact one drifting away from a full one. The separation is structural rather than tonal:
no tint, a thinner rail, smaller type, and deliberately no opacity. Dimmed text on a tinted rail
is how the contrast work gets undone, and these are still watches and warnings for somebody.

When nothing covers this location the section opens with the all-clear line, which is the answer to
the only question the reader came with. Its *voice* is conditional, though: with an emergency in
the list below, a glowing green dot sitting directly on top of a red tornado rail is the page
arguing with itself, so the row keeps the fact and drops the good news — muted, no glow — and names
what is running nearby rather than leaving it to be scrolled to.

## The page spends colour like it is scarce

Saturated colour means severity, and links are blue. That is the whole budget. Countdowns moved
off `--accent` for exactly that reason: rendered in the link colour, "23h 16m left" read as
something you could click.

## Type carries the hierarchy

Sizes come from `--fs-*`, radii from `--r-*`, spacing from `--sp-*`. There were 23 distinct font
sizes and 19 pill classes that each defined their own geometry from scratch, which is how chips
sitting side by side in one card ended up with radii between 8px and 22px. The pill classes all
still exist by name — the JS builds them by name and restored snapshots carry those names — but
they now declare only what differs. Section rails use larger sentence-case text; card headings
form a smaller second step; uppercase micro-labels remain inside data displays. Briefing and
expanded forecast prose use a 15px reading size while compact chart and station-plot internals
stay on explicit pixels: those values are tuned to SVG geometry.

## The page is ordered by what a visitor came for

Local alerts and active mesoscale discussions come first. The hero stacks a compact observations strip above NWS Key Messages,
then hourly planning and the compact seven-day forecast stack beside the radar on wide screens.
Phones read hourly, radar and seven-day in that order. Context cards keep individual disclosures.

The hero (`callCard`/`callRow`) contains verified forecaster-written AFD Key Messages from NWS
St. Louis (LSX). This dashboard’s existing location controls and boundaries are unchanged. It preserves wording, geographic qualifiers and bullet order in
semantic lists: current messages, then “Earlier” for those whose stated time has passed. It does not
rewrite or rank the official messages. Local warnings
remain prominent above the regional outlook even if the outlook describes generally calm weather.

The attribution names the office and regional scope. AFD product issuance and successful-check times
are shown explicitly; an aviation-only product update does not establish a message revision time.
A supplied section timestamp remains separate. Unknown section revision time is stated in Source
and freshness. Product and explicit section age must stay within 18 hours; the successful discussion
check must stay within one hour. These dashboard gates are a backstop for the per-message end times
described under “a message ends when its own time does”.

Missing, malformed, unavailable or stale discussions show NWS Local Forecast with a clear fallback
reason. Only a current, verified daily/hourly NWS period can supply that text; source issuance older
than 12 hours, saved HTML, overdue checks and expired periods are withheld. The official forecast
link always follows the selected coordinates. No generated text supplies the NWS message card.

The loader revalidates HTTP cache, requests only LSX discussions, sorts products by issuance and guards
both location generations and overlapping request order. Changing location clears old text immediately; the regional attribution remains LSX. Neither Key Messages nor lower discussion markup is restored from the
snapshot. The lower NWS Forecast Details card displays forecaster reasoning without duplicating
Key Messages. Disclosures and source anchors stay independent, keyboard accessible and at least
44px tall; refresh preserves focus and unchanged live-status text avoids repeated announcements.

Existing pure weather candidates remain internal safety guards for optional NBM temperature
commentary, which now lives inside hourly Temperature uncertainty details. Daily/hourly NWS and
NBM data integration is unchanged. Chart gaps still represent missing hours and do not interpolate
across unknown conditions. The grid uses DOM order throughout.

Each hero card uses its own natural height. On desktop, observations, the daily range and exposure
readings share a horizontal strip; the complete regional message list uses the row below. A short
list no longer inherits the observations' height, and long bullets or larger text grow normally.
No measured offsets, fixed message heights or clipping connect this band to the planning grid.
Exposure clauses wrap within their own tiles. Daytime browser fixtures render both UV and AQI
and check every metric/tile text fragment at 200% size, including the 681px and 1101px breakpoints;
document overflow alone cannot detect a UV clause extending into its neighboring AQI tile.

## The 24-hour chart is never nested inside `#current`

It has its own full-width card (`#h24Card`) below the hero pair; it previously sat inside
`#currentCard` as a *sibling* of `#current`, which was a different arrangement of the same
constraint. `loadCurrent()` rebuilds `#current` wholesale — including on failure — so nesting the
chart inside it would let a dead observation feed take the forecast chart down with it, breaking
the failure-ownership rule below. Wherever the chart lives next, it does not live in there.

The chart offers 24-, 48-, and 72-hour windows and measures its own container to thin its labels.
Each day's high and low is labeled at the hour it happens (`hourlyExtremes()`), and the evenly spaced
hours fill in where they leave clear room. The window's edge or an hour beside a missing one is never
marked as a high or low. When a cold evening falls below the morning low, the morning low is labeled.
A low with no room above the line goes below it, so narrow phones keep both.
Day boundaries keep repeated clock times distinguishable. Hover, touch, and a keyboard-operable
slider expose each hour's temperature, rain chance, wind, and grid-derived gusts. The Bottom Line
continues to use its existing 24-hour inputs; choosing a chart duration does not change its rules.
Worth knowing
that the threshold it switches compact geometry at is 680px of *container*, not of viewport — in the
hero column it was 617px before the page shell and 456px after, so a desktop was drawing the phone's
chart. That, rather than the whitespace, is what moving it out actually fixed.

## Event precipitation and separate severe threats

`loadForecastGrid()` uses the selected point's NWS `forecastGridData` for accumulation amounts and
gusts. It runs independently from `loadForecast()`, so either feed can fail without blanking the
other. Consecutive wet accumulation periods, including a known dry break of at most six hours,
form an event. Missing periods split events and label known subtotals. More than six known dry
hours close the previous event and its missing-data boundary, so an outage
later in the forecast cannot invalidate a completed earlier event. Events starting within
72 hours show their full forecast-period totals, even if they end beyond the chart's view; an
ongoing period includes its elapsed hours and says so. Amounts are not prorated into invented
hourly rainfall. Snow and ice are separate accumulation depths; liquid-equivalent precipitation
is called rain only when both frozen layers verify zero over the event.

The risk card queries named SPC tornado, wind, and hail probability layers for days 1 and 2.
A categorical product must first verify the current validity window, and each probability layer
must match that product's issuance as well as its validity window. An empty point query also
requires matching product timestamps from the same probability layer. SPC leaves a hazard's layer
globally empty when it draws no area in the country. That reads "Not issued" once something else proves
the outlook is out: another hazard's layer with the same issuance, or a categorical outlook with nothing
above general thunder nationwide. Without that proof an empty layer remains unavailable. Expired, mismatched, missing, or failed
responses remain unavailable. A verified point outside all contours reads `<2%` for
tornadoes and `<5%` for wind/hail, never zero risk. The explanation says probabilities apply
within 25 miles and displays the actual outlook windows in Central time. New event totals and
threat probabilities are fetched live instead of restored from rendered snapshots.

SPC named-layer discovery shares one request sequence across callers and locations. A transient
failure gets up to two automatic retries after 2 and 5 seconds; an exhausted sequence waits at
least 60 seconds before another caller can start one. HTTP/ArcGIS access denials and other
permanent client errors do not retry automatically. Retry waits pause while hidden and cancel
on pagehide; a restored page resumes through the existing risk loader. Same-location loads
share their point requests, and aborted or superseded locations cannot query or paint later
continuations. The normal 30-minute risk polling cadence is unchanged. Only discovery retries;
missing or unverified probability products remain unavailable.

## UV and air quality are tiles beside the metric grid, not inside it

They answer the same question as each other — how much is this going to cost me to be outside — so
they sit together in `.cc-expo`, wearing `.cc-item`'s chrome because the card should speak one
language. They stay *out* of `.cc-grid` on purpose: those six tiles are what the `Observed … KSUS`
footline describes, and UV and AQI come from Open-Meteo, so folding them in would make that line
assert something false. The footline names Open-Meteo for exactly that reason. They were four
run-on sentences at 12.5px until the burn clock read identically to a record from 1936; the fix
was hierarchy, not smaller type. Below them the climate line labels its figures (`NORMAL`,
`RECORD`) and drops the words "record high" and "low", because a warm/cool colour pair says it in
no characters at all, and every credit — observation age, station, records station, AirNow —
collects into one dimmer line that reads as a caption rather than a fifth row of data.

One thing there is load-bearing: the severity palettes (`uvLevel`, `aqiInfo`) are tuned for the
dark panel and arrive as inline colours, so a light-mode `filter` darkens them as a group — at tile
size, AQI "Moderate" on the light panel is otherwise 1.3:1.

## The hero row is a pair of stacks, but only on wide screens

Left is the conditions card (+ AQI when it's notable); right is the Sky card. Below 1100px they
stop being a pair and both go full width. Forcing the pair back on at 1024x768 to measure what
keeping it would cost: a 619x348 map beside a 319px reading column, against a 954px map and the
full 988px to the readings when stacked.

Width is the whole argument now, and it did not use to be. The original note leaned on the columns
also coming out ~400px unequal, but the 24-hour chart moving to its own band took that much off the
left column, and the forced pair at 1024 lands 59px apart. Cramping stands on its own: neither a
619px map nor a 319px reading column is doing its job at that size. Note also that the map's height
below the breakpoint is whatever the 62vh ceiling allows rather than a fixed number — 476px at 768
tall — so widths are the comparison that stays true across viewports.

## The reading column gives; the map doesn't

The two halves are sized by different rules — the conditions card's height is whatever its content
comes to, the Sky card's is its width over an aspect ratio — so they never naturally agree. Since
the page shell the Sky card is the taller of the two, and the difference showed as a notch under
the readings: 103px at a 1400 shell on a calm evening. The left column stretches to the row now
and the readings spread into it. Growing the *map* to close it is the mistake its aspect rules
exist to prevent (at 894px wide, tall enough to match is 1.2:1), and growing the metric tiles
instead only relocates the hole into them — a taller tile parks its label at the top of a bigger
box, so 103px buys six small holes in place of one big one.

## The Sky card is permanent

It used to earn its slot the way the AQI card does — shown only for a *radar-shaped* warning
family, a tornado/severe watch, precipitation falling now, or a wet next-few-hours, with a rail
button to summon it by hand on a calm day. That whole subsystem (`radarWorthy()`,
`RADAR_FAMILIES`, `THUNDER_MIN_POP`, `body.no-radar`, the show/hide toggle and a second full-row
layout for Current Conditions) is gone. The judgement it encoded was sound, but it was answering
"is the sky worth a map right now?" — and the honest answer for a weather dashboard is *yes, that
is what people came for*. Removing it also removed the only reason the page had two hero layouts,
so there is now one arrangement to reason about instead of two.

## Radar is a peek, not the product

Its height comes from an `aspect-ratio`, never from leftover space. An earlier version stretched
the map to match the left column, which made its size a side effect of how much content the
conditions card happened to have — that is how it ended up 660px tall on a calm day and *portrait*
(0.67) at 1000px, the worst possible shape for weather that moves west to east. It is now 16:9
(4:3 on phones), so it is landscape at every width, with fullscreen a click away for the "where
exactly, and when" case.

## Fullscreen moves the card, not the map

Fullscreen assigns dialog semantics to the existing card, makes siblings along its ancestry inert,
and contains Tab navigation. Escape restores the page's previous inert state and the invoking focus.

`body.radar-full` makes `#radarCard` fixed and full-viewport; the Leaflet instance, the loop, the
warning polygons and the layer toggles are untouched, so nothing needs re-initialising. Escape
closes it, focus returns to whatever opened it, and body scroll is locked so a wheel gesture over
the map can't scroll the page behind it. Leaflet is told to `invalidateSize()` twice — once
immediately, once after the transition — or it renders tiles for the old viewport. A
`ResizeObserver` on `#radar` covers the same hazard for any container-driven resize, which no
window event announces.

One non-obvious dependency: `body.radar-full` also has to clear the entrance animation on
`.grid>.stack`. `cardIn` ends on `transform:none`, but `animation-fill-mode: both` keeps the
animation's output applied forever after, and a *filled* transform still computes to a matrix
rather than to `none` — which makes the stack the containing block for `position:fixed`
descendants. Without that reset the fullscreen card resolves `inset:0` against its 824px column
instead of the viewport and opens as a sliver.

## The location search asks the geocoder several questions, not one

Open-Meteo's geocoder does no fuzzy matching at all — a name that doesn't match the stored spelling
character-for-character returns an empty list, not a near miss — and its index is inconsistent
about the abbreviations this area is full of. It holds *Lake Saint Louis*, *East Saint Louis*,
*Saint Ann* and *City of Saint Peters* spelled out, but *St. Louis* and *Mt. Vernon* abbreviated.
Typed the way everyone here writes them, "Lake St. Louis", "East St. Louis", "St. Ann" and
"Ste. Genevieve" all returned nothing, and "St. Charles" returned an airport plus a town in Kane
County, Illinois. So `queryVariants()` rewrites what was typed into up to six spellings —
St./Saint, Ste./Sainte, Mt./Mount, Ft./Fort, the directionals, the apostrophe repairs, `&`/and —
`geoLookup()` asks for all of them at once and merges by geoname id, and the ranking decides what
actually matched. Requests are memoised per variant string, so the next keystroke re-sends almost
nothing.

Four rules do the ranking, in the order they matter:

- **Name match beats population.** Someone who typed six characters of a small town meant that
  town. `matchScore()` grades exact, word-prefix, still-typing prefix, contained, then bigram
  similarity; population is a tiebreak worth at most 18 points.
- **Populated places beat everything else.** Searching Ste. Genevieve turns up a flying club and
  Lake St. Louis turns up its dam. Non-`PPL*` features survive only when nothing populated matched,
  where a lake or a park is plausibly the place someone wants a forecast for.
- **Coincidental alternate-name hits are pruned.** The index matches historical names it doesn't
  hand back, so "Springfield" returns Palmyra — which is in Marion County, and therefore in area.
  Left alone that made Palmyra the one suggestion for Springfield. `pruneWeak()` drops it *only*
  when something in the full result set really is named what was typed; if nothing anywhere matches
  by name, the hit came from a name we can't see and is trusted rather than thrown away.
- **A typo is rescued last, never first.** Only after every exact spelling comes back empty does
  `fuzzyRescue()` re-ask for a prefix of the query and keep what a bigram comparison says is close
  ("Chesterfeild", "Edwardsvile"). Fuzziness never reorders results that did match, where it would
  happily rank a wrong town above a right one.

A miss says which kind of miss it was, because they need different responses: a place that exists
but sits outside the CWA is the dashboard's limit, while no place at all is a spelling to fix.
Naming the out-of-area town takes an *exact* match — three characters into "Ste. Genevieve" the
index offers Ste. Marie, Illinois, and that is a confusing thing to read while still typing.

Suggestions are labelled with the county, which is the only thing that tells the three O'Fallons
apart, and printed the way the area writes them: `prettyPlace()` turns the index's *Saint* back
into *St.* and drops the *City of* prefix. Arrow keys move the highlight (`.hot` was in the
stylesheet from the start with nothing applying it) and Enter takes it.

## Location generations

Every fetch that describes *a place* captures the generation it was issued under via `locGuard()`,
and checks `fresh()` before writing to the DOM. `setLocation()` increments the generation and
aborts the previous `AbortController`, so superseded requests are both cancelled and — if they
land anyway — discarded. This is why one town's numbers can never appear under another town's
label. Feeds that are *not* location-scoped (the CWA-wide alert list, the fixed river gauges, the
AFD, the regional station plot) deliberately opt out of both.

## Every loader owns its failure

Daily and hourly payloads are validated independently: a failed daily endpoint cannot clear a
successful hourly response. Alert failures retain only unexpired last-verified products, with an
explicit warning that new warnings and cancellations cannot be checked. Expiration retires both
briefing evidence and map geometry without claiming an all-clear. Failed map initialization has
an explicit retry control and participates in full refresh; styles and time metadata use the same
20-second request deadline as JSON weather feeds.

Each has a `.catch` that degrades to an official link or to silence. One dead NOAA service must
never blank a sibling card. Error paints are generation-scoped too, so a superseded failure can't
deface the location that replaced it.

## Nothing unverified is printed

Climate statistics are gated on minimum sample sizes, ACIS departures carry missing-day counts
that are checked before use, and a figure borrowed from a different station is attributed by name.
Suppression beats false precision.

## Freshness and the region’s clock

Gauge observations need an explicit source timestamp within two hours (or the gauge's configured
maxAge). Missing, future or older timestamps produce a link with an unverified explanation; they
cannot contribute a successful live check. Forecast crest/trend guidance additionally needs an
issuance within 48 hours. Forecast high/low dates select their matching normal, and record rankings
require the forecast and historical sample to describe the same date. Central midnight invalidates
calendar-bound context before the scheduler refreshes it.

`FEEDS` records validated loader outcomes, not HTTP traffic or fulfilled task promises. Cards show
successful-check times separately from source issuance/observation times; unavailable and partial
results remain explicit. The refresh indicator summarizes those states, and the footer identifies
refresh attempts without claiming that the data updated. A check ages into overdue status after
its feed’s grace period. Location changes clear only location-scoped states, and the existing
location-generation guards protect freshness updates as well as numbers.

CPC failures cannot become equal chances or near normal. A validated empty point query means
equal chances; unrecognized attributes remain unknown. A hazards group needs all contributing
queries before claiming no hazards. JSON requests, including ACIS POSTs, abort after 20 seconds;
timeouts are distinct from a deliberate location cancellation so loaders render their failures.

All weather instants use `America/Chicago`: the header clock, warnings, radar/satellite times,
river crests, UV and briefing guidance. `weatherParts()` supplies the region’s calendar date and
hour for decisions. Open-Meteo UV uses Unix timestamps, avoiding ambiguous offset-free timestamps
around DST. NOAA day-boundary products and ACIS calendar-only dates retain their stated day;
calendar arithmetic uses UTC noon so a spring/fall day still counts as one full climate day.

## Instant paint

Eligible rendered forecast/context fragments are stored in `localStorage`. Each fragment names
its feed, and the snapshot carries that feed’s original successful-check and source timestamps.
The TTL is measured from that successful check, not from serialization, so repeated saves cannot
renew old data. Alerts, current observations and short-fused discussions are fetched live.

Restored cards explicitly say they contain saved data. The saved-view notice stays while any
restored fragment remains unverified; a successful unrelated feed cannot dismiss it. A failed
loader clears its restored fragments before painting unavailable data. The climate-context
cache also preserves its original check time and partial-result status, and expires after 12 hours.

A snapshot is restored markup under the current stylesheet, so changing markup or its freshness
contract requires bumping `SNAP_KEY`. Version 19 clears earlier snapshots after changes to hourly time geometry, dated climate comparisons and river source-time validation. Climate context uses cache v3 with an explicit record date.

## Adding a card, adding a loader

`FEEDS` owns loader names, cadence, location scope, freshness thresholds, failure policy,
location-reset markup and snapshot fragments. Manual refresh, location refresh, `SCHED` and
`SNAP_PARTS` are generated from it. Hourly shares the daily loader through an `owner` entry,
so a refresh requests that source only once. Loaders retain their source-specific unavailable
paints; `runFeed()` contains unexpected rejections, respects location generations and applies
the registry's failure policy. Storm discussions retain unexpired information, while snapshots
are best effort and map/image feeds retain their own fallback behavior.

Adding a card requires its markup, masonry rank and one registry entry. Its loader marks
validated outcomes with `feedUpdate()`. Clear any derived weather state on location changes;
reset targets and cache eligibility belong in the registry rather than separate lifecycle lists.

## Location and interaction continuity

The sticky navigation names the selected place and links back to search. Favorites store named
points locally. Shared URLs encode latitude, longitude, name and point type; a shared point takes
precedence over local storage only after `/points` verifies LSX. Verification has its own generation
guard so an older favorite or URL lookup cannot supersede a newer choice. City searches use a
representative town point; high-accuracy geolocation supplies a more precise polygon-warning basis.

River pins reorder relevant gauges while retaining every regional gauge. Pins persist separately
from location, since the gauges are regional. Pin controls retain focus across reorder and refresh.
The hourly slider stores the selected forecast instant, preserving the same hour as the forecast
window advances. A removed hour clamps to the nearest available one; an outage moves focus to the
hourly heading. Native risk explanations work by tap and keyboard and stay open across updates.

## Radar and satellite are one widget, stacked

They answer the same question at different scales, so they share one Leaflet map: GOES cloud
shield underneath, reflectivity inside it, warning polygons on top. They were two alternating
*views* until the satellite source changed. NESDIS's sector product is a finished 600x600 JPEG in
a fixed frame — nothing in it says where its corners are and its projection isn't the map's, so it
could never be laid over the radar. NASA GIBS serves the same GOES-19 ABI GeoColor imagery as WMTS
in EPSG:3857, which registers with the radar at every zoom and pan, and the tabs became
independent layer toggles.

Three details of that endpoint shape the code:

- The path is `{TileMatrix}/{TileRow}/{TileCol}` — **z/y/x**, not Leaflet's usual z/x/y.
- `GoogleMapsCompatible_Level7` provides z0–z7; z8+ answers HTTP 400. `maxNativeZoom: 7` lets
  Leaflet upscale past that rather than request tiles that aren't there. Nothing is lost — ABI
  GeoColor is 2 km data, and z7 is already finer than that.
- Omitting the time segment resolves to the newest frame *and* answers `no-store`. A dated URL is
  worse on both counts: the archive has gaps, so a computed "now minus latency" guess is a hard 404
  that blanks the layer, and a dated URL is cacheable — the opposite of what a live panel wants.
  Undated + `no-store` means a fresh layer object always fetches current pixels with no cache-buster.

GeoColor is opaque, so it hides the basemap's geography. OpenFreeMap's vector style is split into
geometry below the imagery and symbol labels above it. This keeps names visible over radar and
satellite without making the imagery translucent.

Reflectivity lives in its own Leaflet pane (`radarPane`, z-index 350 — above the tiles at 200,
below the overlays at 400). The pane is for **stacking only**: a pane rather than another `zIndex`
per layer, because the loop creates ~15 of them at runtime and they would all have to agree with
whatever the satellite is using. Warning polygons deliberately do **not** toggle with reflectivity
— someone who turns it off to read the cloud shield still needs to see where the warning is.

## The loop targets a duration, not a sweep count

It used to take `times.slice(-10)` and the Loop button's tooltip claimed "the last ~30 minutes".
Measured against the live WMS, NWS publishes `conus_bref_qcd` on a **120-second** cadence and
advertises 60 sweeps (~118 minutes), so ten sweeps was an 18-minute loop — and six, on a phone, was
ten. Long enough to prove a storm exists, too short to show where it is going, which is the only
question a loop answers. `RADAR_SPAN_MIN` (60) is now the target and
`RADAR_N_DESK`/`RADAR_N_PHONE` are a frame *budget*; `pickRadarTimes()` thins the window to fit.
Nothing hard-codes a duration any more — `radarSpanMin()` reads the built frame list and
`setRadarBtn()` writes it into both the tooltip and the `aria-label`, so the number a visitor
reads is the number of minutes on screen.

The thinning grid is **anchored to the epoch, not to "now"**, and that is the part worth not
undoing. `radarPool` keys on the timestamp string, so pooling only pays if a refresh asks for the
timestamps it asked for last time. Striding backwards from the newest sweep — the obvious
implementation — fails exactly that: two fresh sweeps land, every stride shifts two slots, and all
fifteen frames miss the pool and re-download every four minutes. Against a fixed grid the same wall
clock instants keep resolving to the same sweeps. Replayed over the archive, each refresh builds
**one** new layer and reuses fourteen, so an hour-long loop costs the same per refresh as the
18-minute one did.

## A dead feed must not look like clear skies

Every other feed on this page fails visibly, but a tile layer that fails leaves the basemap
showing, and a bare basemap under this card is what a calm evening looks like — the one wrong
answer a weather dashboard must never give confidently. Nothing was watching: `.imgfail` covers
only the case where Leaflet itself never loaded. `bindSkyHealth()` now counts
`tileload`/`tileerror` **per layer**, and that per-layer part is load-bearing: a shared counter
cannot work alongside pooling, because on a refresh fourteen frames are already painted and silent
(cached `<img>`s re-fire nothing), so a counter reset each cycle would read one new frame's
failures against zero fresh successes and cry outage over a map that is drawing perfectly. The
verdict is deliberately strict — errors *and* not one tile through — because radar tiles 404 at
the mosaic's edges routinely, and a badge that flickers red on ordinary noise is worse than no
badge.

`syncRadarBadge()` is the single owner of that badge. It used to be written from two places that
knew different things (`showRadarFrame()` had the timestamp, the `refreshRadarLayer()` catch had
the failure) and neither could say the thing that matters: whether what you are looking at is
current. It now distinguishes four states — current sweep, scrubbed back (amber), stalled, and
down (red). Stalled is its own case because it is the dangerous one: a real sweep, drawn
correctly, quietly `RADAR_STALE_MIN` minutes out of date reads as live to anyone who does not do
arithmetic against the header clock. The caption follows the same rule it always did, naming what
is actually drawn — which now has to include naming a layer that is switched on and failing, or it
goes from honest to crediting NOAA for reflectivity nobody received.

## The reflectivity key uses the server's own colours

The map painted a ramp and nothing said what it meant. The gradient stops in `.rl-bar` were
sampled per-5-dBZ out of this layer's `GetLegendGraphic` rather than eyeballed, so the key cannot
drift from what GeoServer draws; the scale runs 15→65 dBZ and the tick words sit at their real
positions, `(D−15)/50`. It is `role="img"` with an `aria-label`, because read linearly the ticks
are "light heavy hail", which is noise. It hides when reflectivity is off *or* down — a guide to
colours the map is not painting is clutter.

## The satellite follows the scrub, and the reason it does not follow playback is bytes

Scrubbing the radar back an hour used to leave the cloud shield at "now" — the storm in the past
and the system carrying it in the present, drawn as one picture, which is the exact thing stacking
the two layers was supposed to prevent. `syncSatToRadar()` re-points the satellite to the newest
GOES frame at or before the displayed radar moment.

An earlier version of these notes blamed the archive's gaps for there being no GOES time track at all.
That was the wrong diagnosis. The gaps are real — measured across three hours, only 11 of 18
nominal 10-minute slots existed, and a missing slot is a hard 404, so the moments must be
**discovered** rather than computed. But discovery is cheap: `DescribeDomains` bounded to a few
hours answers in ~350 bytes. (Unbounded it returns the archive back to 2021, about 1 MB, which is
presumably what made this look impractical.) Two details bite: the time is a segment of its own
**after** the style (`…/GOES-East_ABI_GeoColor/default/{time}/GoogleMapsCompatible_Level7/…`) —
putting it where `default` sits answers 400 for every tile — and the domain is a list of
`START/END/PERIOD` *intervals*, which is how the gaps are encoded, so it has to be expanded before
anything can snap to it.

The real constraint is tile weight. Measured: a reflectivity tile is **1,980 bytes** (sparse,
transparent), a GeoColor tile is **113,601 bytes** (opaque, full colour) — **57× bigger**. That
one ratio explains the whole design: the radar keeps ~15 frames alive, the satellite keeps exactly
**one**, and nothing preloads a parallel stack. It also decides the playback exemption — a
GeoColor frame is ~450 KB for this map, and fetching that every 450 ms would stall the loop rather
than enrich it. Playback therefore triggers no satellite work at all (verified: zero swaps, zero
tile requests across a running loop); pausing syncs once to wherever the visitor stopped. A drag
is coalesced behind a 180 ms timer and a swap generation counter, because tiles do not come back
in request order and a slow early frame must not paint last.

`gibs.earthdata.nasa.gov` appears in **both** `img-src` and `connect-src`, which looks like a
duplicate and is not: the tiles are images, the timestamp list is a fetch.

## The frame budget answers to zoom, because tile cost does

Every pooled frame refetches on a view change, and a low-zoom `GetMap` covers far more ground:
measured against the live WMS, a median **5.9 s** per tile at z4 (p95 10.1 s), **120 requests**
for fifteen frames, ~8 seconds before the set was whole again. The loop meanwhile kept stepping on
its 450 ms timer onto frames whose tiles had not arrived — which paints nothing and reads as *the
loop broke*. That is what it was: reported as "the satellite stops looping when I zoom out", and
the satellite had nothing to do with it.

Two changes. `radarFrameCount()` now returns `RADAR_N_WIDE` (7) at or below `RADAR_WIDE_ZOOM` (5)
— detail is not what a continent-wide view is for, and the *span* is unaffected, so the loop still
covers its hour, just in coarser steps. The budget is re-picked on `zoomend` from
`radarTimesCache` rather than waiting for the next 4-minute refresh, which would have left fifteen
layers thrashing across a z4 view for minutes. Measured after: **48 requests** instead of 120.

And `radarStep()` holds rather than advancing through unpainted frames, showing `loading frames…`
in the `.rc-load` slot — a style that had existed with no element behind it since the scrubber
shipped. The hold tests Leaflet's `_loading`, not the frames' own `_ready`: `_ready` is set by the
first load ever and never cleared, so it stays true through a zoom that has invalidated every tile
behind it. The hold is bounded at `RADAR_HOLD_MAX` (9 s) so a frame that never settles cannot
freeze the loop for good.

## Only the basemap is credited on the map

The NOAA and NASA lines used to ride along in the Leaflet attribution, and on a 375px phone all
four wrapped to three lines: 46px over a 236px map, a fifth of the picture. They were never
load-bearing — `#rsCap` names every source that is drawing and the
[licence table](README.md#license) lists all of them — so OpenMapTiles and OpenStreetMap stay in
the map attribution, and the rest moved to the caption. The bar is one 15px line now.
(December 2026: the caption now speaks only when something is unusual — a layer down, a pinned
satellite frame, both layers off. A healthy radar is already named by the product picker, legend
and sweep time. Source credits for NOAA and OpenFreeMap live in the footer.) This
also un-broke the map lock: `.maplock` sat at z-index 3 while Leaflet's control containers sit at
1000, and `#radar` sets no z-index so it never opens a stacking context to trap them. The controls
won, the attribution landed exactly where a bottom-centred pill lands, and `elementFromPoint` on
the middle of "Tap to interact" returned the OpenStreetMap link — the affordance announcing the
map was interactive was a link to openstreetmap.org. The overlay now sits above the controls, so
locked means locked (including the zoom buttons, which used to poke through and work while the map
said it was not listening).

## Off has to mean off the map, not hidden

The first cut toggled the radar by setting `display:none` on its pane, which looks equivalent and
isn't: a Leaflet layer that is merely invisible is still on the map, and `GridLayer` requests
tiles for the current view on every `moveend` regardless of whether anything can see them.
Measured, one pan across the state pulled ~90 reflectivity tiles with the layer "off".
`detachRadarLayers()` now removes the fallback layer and every pooled sweep and *clears* the pool
— clears, because `buildRadarFrames()` only calls `addTo()` for timestamps it hasn't seen, so a
pool of detached layers would be silently reused on the way back and draw nothing. Rebuilding
costs one capabilities fetch, and those sweeps would be stale by then anyway.

The satellite refresh swaps layers rather than calling `redraw()`, which drops every tile first
and leaves a hole while replacements load: build the new layer, swap once it has painted.
Both-layers-off is reachable by clicking but is never *restored* from `localStorage` — landing on
a bare basemap with nothing on screen explaining why is a broken first impression.


## October 2026 visual composition

The current composition supersedes the historical hero/masonry placement notes above. Alerts and short-fused discussions remain first. Compact Now observations and official LSX Key Messages use consecutive rows of a bordered hero, retaining all observations and source states. Above 1000px, the planning grid has a 60% primary column with the complete hourly widget above the seven-day forecast, and a 40% support column with radar, Risk Outlook and every river gauge. Cards flow independently with 18px gaps. The inline radar canvas is 350px tall through 1240px and 380px above, independent of either forecast's height. Fullscreen retains its existing full-viewport map and controls. Map failure stays a compact retry panel in the support column. Mobile DOM order is hourly, radar, seven-day; risk and rivers return to their original masonry homes. AQI, official discussion and the remaining local context stay below planning.

Responsive placement moves the original card nodes into the two desktop columns and restores them to comment placeholders on narrow screens. Feed state, snapshots, event handlers and map instances survive the move. Focus is restored before the existing hourly renderer refreshes its geometry. Placement waits for held pointers and fullscreen to finish, preserving native clicks and the modal's inert ancestry; closing fullscreen then applies any pending breakpoint. Masonry observation is explicitly restored after each placement, including a pack that leaves its DOM order unchanged. No forecast, record, model or river calculation changes.

The desktop band also owns the original Around-your-area heading and lower masonry container. Its measured geometry replaces a shared grid row: the heading starts 24px after the shorter core column, with its width constrained to that free side. Lower cards begin 16px after the heading and each packing lane is seeded at its own core column's bottom. Through 1240px there are two readable 60/40 lanes; wider screens split the primary side into two context lanes. Card heights are measured at candidate lane widths so wrapped prose and open details cannot overlap a neighbour. The band height includes every core and lower card. This uses no negative margins, stretched forecasts or clipped river rows.

The transparent lower container passes pointer hits to river controls still occupying the taller side; actual lower cards remain interactive. Lower-card DOM order follows their rendered order, with original card identity, focus and disclosure state retained. Planning mutations include native disclosures and class-driven daily-row expansion, while excluding date-fit and map class churn. Resize observation catches font and container changes. Station-map dimensions are invalidated after its final width changes without resetting its explored camera. Mobile restores the original heading and masonry homes and uses the existing packer.

A failed radar retains its compact panel and official link while map dependencies retry. Approaching
the station context can start that retry automatically, so reverting to the tall initial-loading
layout would move a risk disclosure between pointerdown and pointerup. Retry exposes its busy state
and restores the same button after failure; successful recovery restores the full rendered map.

The forecast now observes its own size and content to fit row dates because it no longer lives in masonry. Navigation resolves active sections from current geometry after scroll, resize, disclosure and masonry layout, with a clicked target breaking ties for side-by-side sections. River display labels separate observed Now from forecast peak-in-window or falling trend; arithmetic and freshness gates are unchanged. Snapshot v20 retires older unlabeled river markup. Every local asset remains content-versioned through `tools/version_assets.py --write`.

Reference links now sit beneath their related content: SPC Mesoanalysis in Risk Outlook, WPC QPF
under precipitation amounts, community lightning beside radar, and climate/records in Climate vs
Normal. A native, initially collapsed More weather resources disclosure holds winter and aviation
links outside masonry. The separate Deep-Dive Links card and its duplicate discussion, drought and
flood shortcuts are retired; their existing contextual destinations remain. The national drought
map covers Missouri and Illinois. Static links stay outside feed-rendered and snapshot-restored
fragments, so refreshes and outages preserve them without a new snapshot schema. A requested final
navigation section stays active when it is fully visible but too close to the document end to align
with the sticky bar, including after late context growth at the same viewport. Actual scrolling,
a new section jump or a viewport dimension change retires that remembered selection.

## November 2026 scan and startup improvements

Hourly planning leads with duration, selected-town NWS attribution, high/low/rain summary and the
chart. Wind, gusts and feels-like readings remain in the selected-hour details. Model controls and
source-cycle bookkeeping follow the chart in a native disclosure; a visible legend explains the
band when present. Incomplete, expired or failed model guidance remains visible outside it.
Precipitation events follow the chart and retain accumulation-period caveats; a verified dry
forecast becomes one sentence. Snapshot v25 retires older hourly summary markup.

Healthy feed check/source clocks move into one footer disclosure, **Sources & freshness**
(superseding the per-card Sources & updates panels; see "One outlook row, one freshness line"
below). Alerts retain their visible check time. Loading, partial, overdue, unavailable and saved states stay outside the
closed source disclosure and move back inside only after validation succeeds. Observation labels
identify the actual station by name and code; selected-town forecasts keep their own attribution.

Map bootstrap waits until radar is within 300px of the viewport, Radar navigation or controls are
used, or station context is requested. The scheduler and refresh do not create demand. A placeholder
explicitly identifies unloaded radar and offers Load radar; it never implies clear skies. Browsers
without IntersectionObserver start immediately. Existing bounded retry, layer health, freshness,
camera, fullscreen, SRI and location-generation behavior remain in place after activation.

## November 2026 "Station Log" identity

A reskin layered at the end of `assets/dashboard.css`. It changes surface, colour and type and
leaves the measured geometry alone: column split, gaps, radar height and row heights are the
October values, and the layout suites pass unchanged.

The chrome is monochrome. `--accent` now resolves to the text colour, so a link is underlined
text and a selected control is an inverted block rather than a blue tint. This supersedes "links
are blue" above; the rest of that rule is stricter than before, because saturated colour is now
*only* data: temperature, severity, radar and rain. The hourly chart draws rain with `--accent`,
so `#hourly24` and `#precipEvents` re-scope it to `--rain` instead of the chart learning a new
token.

The hero and the planning cards drop their panels and sit on the page under a 2px rule. The lower
context cards stay quiet panels: three packed lanes of unboxed text 16px apart do not read as
separate objects. Radii fall to 2–3px everywhere, including the old pills. The ambient weather
background (`#wxbg`) is hidden; it tinted a page whose point is that the chrome has no colour.

Two faces are self-hosted from `assets/fonts/` as latin-subset woff2 (about 52 KB together, SIL
OFL, credited in the README): Barlow Condensed for headings, day names and the current
temperature, and IBM Plex Mono for numerals, clocks, station codes and source lines. Body copy
stays on the system font. Both faces are preloaded from `index.html` and declared
`font-display:optional`: a face is either there for the first paint or sits that visit out and is
cached for the next one. The first version used `swap`, and the late swap moved every card below
the header; in WebKit CI a checkbox click landed where the checkbox had been. A first visit on a
slow connection therefore shows the fallback faces, which is the price of a page that does not
move under a finger. Self-hosting is not optional: the CSP's `default-src 'self'` covers fonts, and a font
CDN would be a new origin for a cosmetic gain. `tools/source.js` serves the font files to the
browser suites so layout and contrast are measured with the real faces.

No rule in the layer uses `text-transform`. The first draft set headings in capitals, and the
browser suites (like anyone copying text off the page) read rendered text, so "WENTZVILLE, MO"
was a different string from the one the page was given. Title case in the condensed face carries
the look without changing what the text says.

The navigation and section headings used to carry log-entry numbers (01–08). They are gone;
see "November 2026: one of each, and less to open" below.

`og-image.png` is regenerated in the same identity. `tools/og-image.py` now draws with the two
faces in `assets/fonts/` instead of a macOS system font, so it runs on any machine with Pillow
and numpy.

The favicon is an inline SVG that follows the browser's colour scheme the way the header mark
follows the theme: a graphite tile with the gold bolt on light, an off-white tile with a graphite
bolt on dark, so it never disappears into a dark tab strip. The home-screen icons cannot follow
a theme, so `tools/icons.py` draws one fixed colourway, graphite with the gold bolt, full-bleed
with the bolt inside the maskable safe zone.

## November 2026 "Your day" card

`#glanceCard` sits between the alerts and the hero and answers the question a visitor opens the
page with: what does today mean for me. It is the first visible output of the briefing engine
(`bottomLineHourlyCandidates`, `bottomLineWeekCandidates`, `buildBottomLine`), which had been
running and tested but rendered nowhere since the hero moved to verified NWS Key Messages.

It does not undo that decision. The Key Messages card still shows only official text; this card
is a separate section, says plainly in "How this is worked out" that the dashboard computed it,
and defers to warnings above it. It builds its own model with seven-day candidates added past
the hourly edge, so `renderTheCall._nbmContext` (read by the NBM commentary) is unchanged.

One addition to the engine: `glanceWear()` turns the feels-like range over waking hours
(7am–10pm, next 15 hours) into a clothing line, with layers, boots and umbrella cues drawn from
the same NWS chances and wording the briefing uses. It always gets a support row unless a local
warning has taken the lead.

The card is withheld, not guessed, when the hourly feed is stale, failed or too short, and it
shows nothing but a pointer to the alert during an emergency the engine cannot match to
forecast evidence. It is never restored from the snapshot, and a location change resets it with
the hourly feed. Colour is used only for the severity tone on the lead's rule and icons. On wide
screens the lead and the supporting rows sit side by side, so the card costs one short band of height.

### What qualifies for the Now callout

The space beside the temperature stays empty unless an event explicitly qualifies. One
event wins by priority. Routine forecasts, clothing advice and lower-level outlooks stay
in Your day and the detailed cards. These thresholds are dashboard display choices.
Official NWS alerts remain independent and retain their own location and timing.

| Condition | When to show it |
| --- | --- |
| Cold | December through February in Central Time, 15°F or colder. In other months, seasonal freeze and frost risks. A feels-like temperature at or below −20°F always qualifies. |
| Heat and temperature changes | Feels like 105°F or higher, or a sharp drop of at least 18°F within four consecutive hours on a warm-to-cool day. |
| Rain and snow | Heavy rain or snow in the forecast, or at least six hours of rain at 80% or three hours of snow at 70%. Light precipitation, drizzle and flurries do not count toward those runs. |
| Ice and travel | Freezing rain, freezing drizzle, sleet, ice pellets or ice storms. Blizzards, squalls and blowing snow can reduce visibility even without new precipitation. |
| Thunderstorms | Explicit strong or severe storm wording, or thunder in the hourly forecast with at least a 60% precipitation chance. A precipitation probability is never reported as the probability of a storm. |
| Wind and visibility | Sustained winds of 35 mph, gusts of 45 mph, dense or freezing fog, dense smoke or blowing dust. |
| Exposure and outlooks | UV index 11 or higher, modeled AQI above 150, or severe storm, flood, winter or fire outlooks at level 2 or higher. |

Single-hour heavy precipitation, icing and thunder cues need a reported precipitation
chance of at least 30%. The time belongs to the qualifying forecast hour, even when
a different type of weather arrives first. Gaps break consecutive-hour runs. An active,
verified tornado, severe thunderstorm or flash flood warning covering the selected point
takes priority. A future advisory cannot turn an ordinary forecast into a callout.

On phones the card shows the lead and one row (Wear when present); the rest sits behind a
44px "Show N more for today" button whose state survives refreshes. The collapse starts at two
hidden rows: hiding one row behind a button of the same height saves nothing. The freeze detail
reads "Low 31°." because the headline already names the time. Wider screens ignore the
collapse. `tools/glance-browser-tests.js` covers the toggle, the wide layout and both freeze tones.

## November 2026 temperature ramp: teal & gold

The temperature ramp no longer passes through green. The old ramp ran hue 225→0 evenly across
−10…95°F, which coloured 25–53°F green: every November day and most winter ones, including a
freezing morning. `T_RAMP` in `dashboard.js` is a set of stops, [°F, hue, saturation factor]:
purple below 0°F, blue through the 20s, teal into the 40s, a near-grey hand-off at 54–57°F, then
gold from 60°F through orange in the 80s to red at 92°F and above. The grey is what lets the hue
jump from teal to gold without passing through green, and it lands on the most comfortable
temperatures, which need the least emphasis.

`tHue()` still returns the hue, and text keeps its per-theme lightness from CSS. The saturation
factor travels as `--tk`, which `.tv` multiplies into `--t-s`. Spanning bars (seven-day,
the hero's today range) use `tGrad()`, which samples the ramp every few degrees: a two-stop CSS
gradient blends in RGB, and teal→gold through RGB is exactly the muddy green the ramp avoids. A
logic test fails if any temperature from −30 to 120°F maps to a saturated green, and the
contrast check now samples 55, 56, 60 and 100°F as well.

## November 2026 layout: bands and the calm rule

This supersedes the October composition above (the 60/40 planning columns, the measured lower
band and the reparenting that served them). The page is now a stack of bands placed by CSS grid:

1. Alerts and mesoscale discussions.
2. **Now + Your day | Radar.** Now and Your day are one joined unit on the left; radar fills the
   right. Above 1000px the split is 1 : 1.2 and the radar viewport is a fixed 440px (400px through
   1240px), so nothing else can resize a working map. The three things people open a weather page
   for share the first screen. Your day keeps its two-column wide layout only between 681px and
   1000px, where it spans the page; beside radar it stacks.
3. **Worth a look today** (`#attention`): empty and hidden on an ordinary day. See below.
4. **Hourly | Seven-day**, one row on desktop.
5. **Outlook row** (`#outlookCard`): today to next season in one row. See "One outlook row, one
   freshness line" below.
6. **NWS Key Messages | Forecast discussion**, one row on desktop. Both come from the same office
   product, so they sit together instead of a screen apart.
7. **Around your area**: the remaining context, packed by the existing masonry.

No script moves cards between breakpoints any more, so `initPlanningLayout()` and
`layoutPlanningContext()` are gone, along with the transparent-container pointer workaround they
needed. Mobile DOM order is the reading order: Now, Your day, radar, promoted cards, hourly,
seven-day, Key Messages, discussion, context. The jump bar follows that order.

**The calm rule.** A context card that shows nothing remarkable should cost one line, and one that
does should not be buried. `setAttention(id, on)` moves a card between the context pack and
`#attentionCards`, keeping its node (handlers, disclosures, pins, focus). Two cards use it:

- **Rivers.** `riverState()` reads markers `loadRivers()` writes on each gauge row. Any gauge at
  action stage or above, or any usable forecast point reaching a category, is *attention*. Both use
  the numeric thresholds (`stageCategory`), never only the label: an "unknown" category at 16.2 ft
  over a 16 ft line is at action stage, and a 15.8 → 16.1 ft forecast crosses it even though the
  trend wording ignores rises under 0.5 ft. "Below action stage" needs positive evidence
  (`data-below`): under the gauge's numeric action-stage threshold, or, when it publishes no action
  stage, an explicit no-flooding category. A forecast counts toward "none forecast to reach it" only
  with usable future points *and* an action-stage threshold to compare them against; otherwise the
  row says why it is unverified. When any gauge lacks an action stage, the summary says "no
  flooding reported" in place of "below action stage", claiming only what the data shows.
  The forecast is judged before the reading (`forecastReach`): a stale, undated or missing
  observation still shows a fresh forecast's threshold crossing and promotes the card, with the
  current level labelled unverified. Crest wording stays withheld there, since it is relative to
  the reading. Every gauge with a live reading below
  action stage is *calm*: one line, rows behind "Show all gauges". Forecasts only decide what that
  line may claim: "none forecast to reach it" needs every forecast current; otherwise it counts the
  current ones and names the gauges without one (Eureka's is often stale), so a gap is visible but
  doesn't hold six "No Flooding" rows open. Restored, loading, stale or failed *readings* are
  *unknown* and keep the full rows where they were.
- **Risk Outlook.** Promoted only when a verified SPC category is Marginal or higher, an ERO is
  Marginal or higher, fire weather is Elevated or higher, or a severe probability is non-zero.
  General thunder, zeros and missing categories never promote.

The asymmetry is deliberate: a failure can never look like an all-clear, and it does not shout
either. AQI already followed this rule (its card only appears above 100), so it is unchanged.
`tools/layout-band-tests.js` (formerly the planning-gap test) checks that bands stack without
overlap or dead space and that packed context never overlaps a card.

## November 2026: one outlook row, one freshness line

Four cards each answered one slice of "is anything coming": Risk (today to day 3), Hazards (days
3–14), Week Ahead (6–14 day leanings) and Drought (now to the season). On a calm day they spent
about 1,000px to say nothing was. `#outlookCard` sits between the forecasts and the NWS text and
gives each horizon one cell: Today–Day 3, Days 3–7, Days 8–14, 6–14 day leaning, Drought.

The row fetches nothing. Each loader hands its own result to a pure summary
(`outlookRiskSummary`, `outlookHazardSummary`, `outlookCpcSummary`, `outlookDroughtSummary` in
`dashboard-context.js`) and then to `setOutlook()`, so a cell can never disagree with its card.
Each summary returns a state (`calm`, `elevated`, `info`, `partial`, `unavailable`) and whether
every input answered (`verified`).

**Folding follows the calm rule's asymmetry.** Hazards, Week Ahead and Drought fold away (hidden,
not packed) only when every cell they feed is verified and calm, or, for the CPC leanings, verified
and complete. A missing layer, a failure, a restored snapshot that has not been re-checked yet, or
anything elevated leaves the card open. A cell for a folded card says "Show card" and opens it in
place. A card opened that way stays open until the location changes. The Risk card never folds:
its calm form is already one line plus the category explainer, and it is the card `setAttention()`
promotes when a category is elevated, so its cell only jumps to it. General storms keep the risk
cell `partial`. They are not severe, but "nothing elevated" with a thunderstorm in the forecast
would read wrong.

**One freshness line.** The per-card Sources & updates panels (about a dozen) are gone. Each
feed's `#fresh-*` line still exists with the same text and `data-state`; `freshnessCheck()` now
moves the healthy ones (ready or on demand) into `#sourcesList` in the footer's **Sources &
freshness** disclosure, whose summary is `#lastUpdate` plus a status dot. Loading, partial, overdue,
unavailable and saved lines stay on their own card, visible, exactly as before. A problem belongs
next to the data it affects. A healthy timestamp does not.

## November 2026: the storm layout

A visitor during a tornado warning needs the warning, then the radar, then what has been seen on
the ground. The usual page puts radar beside Now and Your day, and on a phone it sits a screen
below them. The storm layout (`html.lsx-active`) rearranges the page for that one case.

**What switches it.** `stormPriority()` in `weather-core.js` selects the strongest covering
convective or flash flood warning independently of the briefing. A river Flood Warning, a Heat
Warning or a Winter Storm Warning by itself keeps the usual layout. `activeModeNext()` holds the
layout 30 minutes after the last covering warning so a reissue does not flap the page, and it never
releases while the alert feed is unhealthy: the bar says the end of the warning cannot be confirmed.
An outage alone never enters it. In degraded flat mode (zones unresolved) every LSX alert counts as
local, so a warning anywhere in the office's area switches the layout. That is the same fail-open
choice the alert list makes.

**What changes, and what does not.** The order of things is kept. Only what is big and what is
folded changes:

- Radar moves ahead of the Now stack *in the DOM* (`placeRadar()`), so tab and reading order match
  the screen. The Leaflet instance survives the move; the move waits out fullscreen. Above 1000px
  radar spans the band with a 560px viewport, and Now, storm reports and Your day share the row
  beneath. Now gets its own size container there, because a third of the band is not the width the
  `nowstack` container query assumes.
- **Storm reports** (`#reportsCard`): IEM Local Storm Reports for the last 3 hours. The endpoint
  filters by state, not office, so the request is MO and IL and `stormReportRows()` keeps only
  `wfo === "LSX"`, newest first, with distance and bearing from the selected point. The same rows
  draw dots on the radar (`drawStormReports()`). The feed is deferred (`deferredFeeds.reports`): a
  calm day makes no request, and leaving the layout stops the polling.
- The 7-day forecast, the outlook row and the context pack fold to `#activeFold`, one row of
  buttons. Each button puts its section back; a jump-bar link into a folded section does the same
  before the browser scrolls. Alerts, hourly, NWS text and anything the calm rule promoted to
  `#attention` stay where they are.
- `#activeBar` says why the page looks different and offers **Show the usual layout**. That choice
  lasts until the episode ends; the next covering warning re-arms the layout.

**Review fixes (Codex, before merge).** Each of these was a state that could outlive its evidence:

- The fold button's outlook summary reads `outlookCurrent()`, the same freshness-aware value as
  the hidden cell, so an overdue Risk check says so on the button too.
- A summary folds its card only while its feed is ready (or refreshing after a ready check). A
  `partial`, `unavailable`, `stale` or `saved` feed unfolds it.
- A storm-reports response that lands after the reader leaves the layout is dropped
  (`feedRequested("reports")` is checked before painting, and again after `feedUpdate()`, which
  re-synchronizes the layout and can itself end it when a hold runs out), and a location reset
  clears reports and map dots whether or not the layout was on.
- An LSX record with no readable time or coordinates is counted, not dropped, and so is a feature
  with no office at all, since it could be LSX's. Any unreadable
  record leaves the feed `partial`; if nothing else is readable the card says the reports
  "could not be read", never "No reports". Coordinates must be present and regional, so a null
  pair is not plotted at (0, 0). Past 12 rows the card says how many it is showing.
- During an alert outage a retained warning neither renews the 30-minute hold nor lets the bar
  claim it is current; the outage branch runs first.
- `layoutMasonry()` skips a hidden pack (zero width) instead of writing zero-width cards, and the
  pack is laid out synchronously when the storm layout ends or the context fold opens, so it
  never shows a frame of squeezed cards on its way back.
- "Show card" opens the folded context pack before scrolling to a card inside it, fold buttons
  move focus to what they reveal, and a radar move deferred by fullscreen is applied when
  fullscreen closes.

There is no auto-play of the radar loop. A moving map nobody asked for costs bandwidth on a phone
in a storm, and `prefers-reduced-motion` readers would need a separate path. The loop button is
right under the map. (The camera does change once on entry; see "the storm camera" below.)

## November 2026: one of each, and less to open

A cleanup pass over the first screen and the wording. No new data sources.

**One place name, no wall clock.** The selected place was printed three times on the first phone
screen (header, sticky bar, "For <town>" in Your day) and the time twice on desktop (header clock,
alert check). The sticky label is now the only copy of the place: it stays visible while the page
scrolls, the sticky-navigation tests already lean on it, and it is the way into search (a search
glyph says so). Your day's scope line is back to "Next 24 hours". The header clock is gone because
every other time on the page is a *data* time (alerts checked, latest sweep, observed) and a wall
clock beside them only repeated one of them. The Central-time test that read the clock now reads
the alert check line, which is formatted the same way.

**Phone header.** Below 681px the search row and the saved-locations disclosure fold into the
header until the place name is tapped (`header.loc-open`), so a phone shows one row of controls,
the place and the section links, then weather. Opening unhides the panel before focusing the
input, since focus cannot land in a `display:none` element. Escape (after a first Escape has
closed any suggestions) and choosing a suggestion fold it again, and folding moves focus that was
inside it to the place name so nothing is stranded. Favorites and sharing leave the panel open:
their next control is in it. Desktop always shows the row; the class does nothing there. Tests
that use those controls open the panel the way a reader does (`openLocationPanel()`).

**No section numbers.** The jump bar's 01–08 and the matching heading numbers are removed rather
than renumbered. They had already drifted (Rivers was 07 and Climate 08 while the other context
cards had none), they named nothing a reader acts on, and the space they took is what pushed the
390px bar into cutting "Hourly" in half. With them gone, and the phone links set at 15px with 6px
padding, all eight links fit a 390px bar; a stress test checks that after the faces load.

**Forecast discussion starts folded.** `#afdCard` is the longest block on the page and explains
the Key Messages beside it, so `CONTEXT_START_COLLAPSED` folds it at startup. The heading, its
"Full discussion" link and the Key Messages card stay visible. Its feed-status line is appended to
the card, outside `.context-body`, so an outage or overdue check still shows while folded.

**"Slight chance rain".** The seven-day row printed a bare "Rain" beside 20%. `precipChanceLabel()`
in `weather-core.js` qualifies rain, showers, snow and wintry mix when the *displayed* chance (the
same nearest-ten band the row prints) is 30% or less: NWS's own word when its wording has one
(Slight chance, Chance, Isolated, Scattered), otherwise "Slight chance". An unknown chance keeps
the plain label, which claims no likelihood either way. Storms keep their own coverage words.

**Air quality is modeled.** The AQI comes from CAMS model output via Open-Meteo, not monitors. The
Now tile, the dedicated card, the Your day row ("Modeled AQI 155.") and the source lines say
"modeled", and each points to AirNow for measured values.

**Station plot placeholder.** Before its map starts, `#stnmap` says "Station map loads when you
scroll here" with a Load station map button (which calls `requestContext("stations")`), and says
"Loading station map…" while the libraries arrive. An empty grey box looked like a map with no
stations. Map failure still replaces it with the retry panel.

**Replacing a map control never drops focus.** Each place where map startup replaces a control
someone may have focused now checks first and hands focus on (`focusInside()` in
`map-runtime.js`):

- While maps retry, the radar's Retry button is `aria-disabled`, not `disabled`. A focused button
  that becomes disabled drops focus to `<body>`, and an automatic retry (the station card coming
  into range) could start while a keyboard reader sat on it, including in the fullscreen dialog,
  which then no longer contained focus.
- A failed retry rebuilds the panel and focuses the new Retry button. A successful one replaces the
  panel with the map. The radar map is built with `keyboard:false`, so its container cannot take
  focus; `focusRadarControl()` moves it to the first visible control in the radar view outside the
  map, which is inside the dialog when fullscreen is open.
- A focused "Load station map" button stays in place as a busy button while the libraries load.
  When the map replaces it, focus moves to the station map container, which Leaflet makes
  focusable.
- Crossing into the phone layout with focus in search or saved locations opens the panel
  (`header.loc-open`) instead of hiding the focused control.

**Map diagnostics behind `?debug`.** The disclosure under the radar was for whoever debugs map
tiles. `initMapDiagnostics()` now builds it only when the URL has `?debug`. The boot log behind it
records every stage regardless, so turning the flag on after a failure loses nothing.

## November 2026: the answer beside the reading, and a radar sized by the weather

**The takeaway sits beside the temperature.** When a forecast event qualifies, Now shows its
timing and a short action beside the reading. It is moved, not copied: Your day keeps its supporting rows, its status
line and "How this is worked out", and no longer prints a lead of its own. The lead lives in a
`#ccTake` slot inside `.cc-main`, filled the way `#ccToday` and `#ccUv` are. `loadCurrent()` and
the observation-outage panel both build the slot and repaint it. So a dead observation feed
rebuilds Now without taking the forecast-derived takeaway with it, which is the same
failure-ownership rule that keeps the hourly chart out of `#current`.

`paintNowTakeaway()` re-checks the hourly feed itself rather than trusting the last rendered
string. An overdue hourly check, or a location change (which resets the hourly feed to loading and
`#current` with it), means an observation repaint paints no takeaway. If the forecast lands before the observation (startup,
a location change, a slow station fallback), the painter puts the slot at the top of the loading
state rather than waiting; `loadCurrent()` rebuilds it beside the temperature when the reading
lands.

On phones it wraps under the reading. When the Now card itself is at least 560px wide, the reading
row spans the card (temperature left, takeaway right) with today's range and the metrics under it.
The test is a container query on `#currentCard`, not the viewport: the storm layout puts Now in a
two- or three-column row, where it can be about 300px wide on a wide screen, and there the takeaway
wraps under the reading as it does on a phone. Without a takeaway, the original two-column grid
stays.

**Rain-chance bars.** The hourly chart already drew one bar per hour with a chance above 0%, in the
band under the temperature line (`.h24-bar`). A stress scenario now pins that, and pins that a dry
forecast draws none.

**Calm-day radar.** On phones and tablets the radar stacks under Now, so a full-size empty map
pushes the forecasts down. `radarCalm()` in `dashboard-context.js` decides from data the page
already has, never from radar pixels: a dead tile layer looks exactly like a clear sky. The radar
is calm only when all of these hold:

- the hourly feed is verified (not partial, saved, loading, stale or unavailable);
- every one of the next 6 hours is covered, with no gap, by a period whose rain chance is known
  and below 20% (NWS's "slight chance" starts at 20), and whose wording names no precipitation;
- the alert feed is verified and nothing covers this location;
- the storm layout is off.

Anything missing or uncertain keeps the full-size radar. `html.radar-calm` then sets the phone radar
to 16:9 (from 1.2:1, about 100px shorter at 390px) and the tablet radar to 2:1. Above 1000px
nothing changes: there the radar sits beside the Now column, which is already taller, so a smaller
map would only leave a gap under it. The storm layout and fullscreen always win (`:not(.lsx-active)`,
`body:not(.radar-full)`). `syncRadarCalm()` runs from `freshnessCheck()` (resets, and every 30
seconds, so an aging forecast un-shrinks the map), at the end of `syncActiveMode()` (every alert
repaint ends there, including expiry, after `callLocalAlert` is current), and right after the hourly
periods land. The last two exist because `feedUpdate()` runs before either alert or hourly state
is stored, so a check driven only by it would read the previous value. The reason is kept in
`data-radar-calm` for debugging.

**The storm camera.** Entering the storm layout zooms the radar to roughly county scale around the
selected point: the largest zoom at which the map's shorter side still covers 40 km
(`stormCameraZoom()`, clamped to 9–11), which is zoom 9 on a phone and 10 on a desktop. At the old
zoom 7 a storm report 8 km away sat under the "you" pin; at county scale it is 30px or more clear.
It happens once per entry, with no animation and no loop playback. If the map is still loading
when the layout begins, the zoom waits for `requestMaps()` and re-checks that the layout is still
on, and `initRadarMap()` applies it if a later retry is what brings the map up. Leaving the layout
restores the earlier view, but only if the reader has not moved the map since (same zoom, centre
within 3px, because resizes re-centre with sub-pixel rounding). A camera the reader moved is
theirs. A location reset forgets the saved view.

## November 2026: the office's own story, observed rain and winter odds

Every new feed was checked with a real request first: keyless, and CORS-open for a browser origin.
Two items from the plan changed on that evidence.

**No Hazardous Weather Outlook.** NWS St. Louis does not issue one. `api.weather.gov` lists 42 HWO
offices (Paducah, Lincoln, Springfield and Kansas City among them), and LSX is not one of them;
forecast.weather.gov says "None issued by this office recently". Rather than a loader for a product
that does not exist, the outlook row links the office's Weather Story under the Today–Day 3 cell.
The link is a line under the row, not inside the cell: the cells are buttons, and a link nested in a
button is invalid and confusing to a screen reader.

**No GLM lightning layer.** GIBS's Web Mercator capabilities list GOES-East ABI imagery but no GOES
GLM product, only LIS/OLS climatologies. The Blitzortung link stays.

**Weather Story.** The office publishes it as XML (`www.weather.gov/source/lsx/wxstory/wxstory.xml`):
each graphic has a start and end time, a title, a caption and an image. The image slots are reused,
so a fixed image URL can be a week old. `currentStories()` keeps only graphics valid now, in the
office's order, so an expired fog graphic never sits on a sunny afternoon. An entry with an unreadable
time, a missing title or an image outside `www.weather.gov/images/lsx/wxstory/` is counted, not
dropped. Any such entry makes the feed partial; nothing readable makes it unavailable, never "no
story". The outlook row links the current graphic that ends first, not the first in the office's order,
which can put a later day ahead of today (`storyForLink()`). The link opens the card if it is closed and
lands on that graphic. The feed is office-wide, so it is not location-scoped. `www.weather.gov` is in both
connect-src (the XML) and img-src (the graphics).

**Observed rainfall.** From the NWS River Forecast Centers' QPE (`obs/rfc_qpe` on the existing
`mapservices` origin): a gauge-corrected multi-sensor analysis (radar, gauges, satellite) at about
4 km. One identify request answers the 24-hour, 3-day and 7-day windows at the point. Each window
carries its own reference time: 24 hours is refreshed hourly; 3 and 7 days once a day, ending 12Z
(6 AM CST). The card prints each window's "through" time, open or closed. `rainfallFromIdentify()` accepts a window
only with a finite, non-negative value and a reference time inside its age limit (4 hours; 36 for the
daily windows). A missing, NoData, undated or stale window is a gap with its reason, never 0.00″. The
alternatives were weaker. MRMS QPE is radar-only and has no 7-day window. IEM's IEMRE daily series is
calendar days, not rolling windows, and its hourly series is partly filled from IFS forecasts.
When the rolling 24-hour grid has no value at the point, the latest daily analysis (24 hours ending 12Z)
stands in, labelled with its own end time.
The windows can disagree: on December 23 the card read 0.07″ for 24 hours and 0.04″ for 3 days. The
24-hour figure is a separate, faster estimate that ends hours later. When it is larger than a longer
window and also newer, the open and closed card say "The 24-hour figure is newer than the 3- and 7-day
totals" (`rainfallNote()`). No official number is changed, added up or hidden to make them agree.
The service can take 7 to 20 seconds on a storm day, so this feed gets 45 seconds and a page refresh stops
waiting for it after 6. It can also stall, then answer in about a second. Because the
feed is hourly, a network or server failure is retried in the background after 5 and 30 seconds
(`RAINFALL_RETRY_DELAYS`). A readable answer with no usable window waits for the next hourly check.

**WPC winter guidance.** `precip/wpc_prob_winter_precip` gives WPC's chance of at least 4, 8 or 12
inches of snow and at least 0.25 inch of ice for days 1–3. It is a deferred feed (`deferredFeeds.winter`),
asked for only in November through March (Central dates) or while WSSI shows an impact today or
tomorrow (`winterDemand()`). `syncWinterDemand()` runs at the end of `syncActiveMode()`, after
`loadSpc()` has stored WSSI, and turning demand off hides the card and stops polling. `loadWinter()`
re-checks demand after its requests and again after `feedUpdate()`, so a response that lands after
demand ends never paints.

A point inside a WPC polygon takes its category. The snow layers have no "less than 10%" polygon, so
a point outside every polygon reads "Below 10%" only when that layer's own issuance is verified: one
distinct issuance, issued within 36 hours, with a period not yet over (`winterIssuanceOk()`). A
layer with nothing issued anywhere, or several issuances, cannot certify it and reads "Unverified".
SPC's globally empty layers need outside proof for the same reason. One identify answers every threshold; six small
queries verify each day's 4-inch and ice issuance. WPC days run 00Z–00Z, so each is named by its end
("Day 1 · until Wed 7 PM CT"), not by a start that falls on the previous evening in Central time.

The layer ids are hard-coded, and NOAA has renumbered map-service layers before. A shifted id here
would not fail: it would put a 12-inch polygon under the 4-inch label, a confident wrong answer. So
`loadWinter()` also reads the service's layer list, and `winterLayerCheck()` trusts an id only when
the service names it exactly as expected ("Day 1 probability of at least 4 inches of snow", "Day 1
probability of icing >0.25 inches"). Each match is whole-name and end-anchored, so the threshold is
part of what is checked: an ice layer moved to 0.50 inch reads "Unverified", not "Ice ≥0.25″ Below
10%". If any of a day's three snow thresholds fails that check, the whole day's snow reads
"Unverified". A missing layer list makes the feed unavailable.

The three new cards live in the context pack and keep individual disclosures like the cards
around them (`initContextView`). Their problem lines sit outside the folded body, so an outage still
shows when a card is collapsed.

**Road conditions.** MoDOT's Traveler Map and Getting Around Illinois are under More weather
resources, and in a line under the storm-layout bar during the storm layout or while a
winter-precipitation warning covers the location (`winterWarningCovers()`). That check walks every
covering, unexpired alert phase, not only `callLocalAlert`, because a Flood Warning can outrank a
Winter Storm Warning there. It matches winter storm, blizzard, ice storm, snow squall, heavy snow,
lake-effect snow and freezing rain by name: `eventFamily()`'s "winter" also holds Freeze, Frost and
Wind Chill warnings, which are not road hazards. Weather Story graphics are re-filtered on the
30-second freshness tick (`syncStoryClock()`), so one leaves the page when its end time passes rather
than at the next feed refresh. An empty or missing time is rejected before conversion: `Number("")`
is 0, a real instant. Both are link-only origins (`NAV_ONLY` in `tools/check.py`).

**Not added.** USGS earthquakes: off-topic for a weather page.


## December 2026 usability release

The compact header keeps one set of search and saved-location controls. At 940px and below the
selected place opens them: between 801px and about 900px the full row did not fit, so the search
box covered the name. In the St. Louis area view, which has no town name to tap, the "Choose my town"
pin opens them at the same width. At 1150px and below More exposes secondary destinations in the same
navigation landmark. Those anchors still activate the context and storm handlers. Escape returns
focus to More. The ordinary link row remains scrollable until the controller starts.

The station check clock reports the successful check, distinct from the observation time. The
NWS point forecast retains both original endpoints even when the station reports a value outside
them. Only the coloured segment represents the forecast. The track extends to include the reading
and the text explains the difference. The overnight comparison uses the local date of the next
daytime period so a pre-dawn high can be labelled today.

The short summary links to Your day. It needs six contiguous NWS hours including the current one,
each with temperature and precipitation probability, plus a healthy alert check and no covering
alert or storm episode. It describes one forecast hour and the peak hourly chance in that window.
It never turns a precipitation probability into a probability of a specific hazard. Hour rollover,
location changes and feed ageing reconsider it even when no request has completed.

## December 2026 weather details

The storm bar checks warning windows per segment, including products with the same name.
The countdown shows the latest end among current segments of the selected event. Each end
uses the earlier of CAP end and expiry. A future segment cannot supply the instructions,
polygon match or countdown until its onset. An alert outage removes the live shortcut and
countdown. Unresolved zone coverage keeps the office-wide storm layout with an explicit
location caveat. The banner preserves NWS wording and the drawer keeps the full instructions.

The timeline reuses hourly NWS forecasts, grid gusts and local solar calculations. It sorts
by instant and prints Central zone abbreviations so the two fall-back hours stay distinct.
It includes the first precipitation chance of at least 20%, the first thunder and wintry
mentions, the first drop to freezing, the peak gust of at least 30 mph and the forecast
temperature extremes. Gaps suppress crossing and full-window claims. Stale hourly data
removes the list. A missing gust feed leaves the other events in place.

Daily and hourly NBM details explain the spread between the displayed 25th and 75th
percentiles. The underlying values determine whether the range crosses freezing. A narrow
temperature range says nothing about storm timing or the accuracy of an official warning.
No new data requests or stored forecast fragments are needed.

## December 2026 dashboard views

`DashboardView` has five optional sections. Forecasts and NWS text keep their paired desktop
columns and single-column reading order on phones. Around your area moves with its heading.
Eleven local cards have independent visibility and ordering. Detailed keeps the automatic
packing tiers until a reader changes the card order. The same nodes move so the maps,
disclosures, controls and their handlers survive a change.

The View dialog edits a draft. Only Save view writes `lsxDashboardView.v1` to local storage.
That record contains a mode and the custom lists of section IDs, card IDs and hidden IDs.
Presets leave those lists intact. Only known IDs can affect layout. Invalid orders fall back
to the default order. A write failure applies the choice in memory and displays a notice.
There are no coordinates or forecast values in the record. Weather snapshots and saved
locations retain their own versions.

Visibility settings apply only in the usual layout and outside the promoted hazard area.
Feed-owned `hidden` flags still control seasonal availability and calm outlooks. If the
Outlook row is hidden, its calm cards can stand on their own. Jump links, URL fragments and
outlook buttons temporarily reveal hidden destinations without saving a preference change.
Entering storm layout closes an open dialog, returns focus to alerts and restores the
normal storm controls. Leaving the storm layout reapplies the saved choices.

## December 2026: the town's own hazard leads

**A round keeps its own name.** Your day used to call any later wet hour "another round", so rain
at noon and snow at 11 PM read as two rounds of rain above a row that said snow. "Another round"
now needs the same kind of weather as the first. A later thunder or wintry round has its own row.
Plain rain after a storm or snow round has no row of its own, so the first row names it as rain.
Below 40% there is no round, and the row used to say "Rain possible" for any weather. It now names
what the forecast says for the hours at 20% and up: rain, snow, rain or snow, or a wintry mix.

**A red row is never behind a tap.** The phone collapse in `renderGlance()` keeps the rain answer
and every `danger` row. Only the rest can sit behind "Show N more".

**The town picks its own regional message.** `townLeadMessage()` chooses which NWS Key Message
`#townTeaser` quotes. NWS bullet order speaks for the whole office, and on December 23 it led Lake
St. Louis with a fading storm risk in Illinois while snow was in the town's own forecast. The order
is: a tornado message, a message whose hazard is in this town's next 24 hourly periods (snow, ice,
storms, then a drop of 18°F within four hours), then a hazard NWS flags for today, then the older
impact-word rule. `messageElsewhere()` reads each named place alone and drops a hazard for today when none
covers this town, so Quincy is not led by fire danger on the Missouri River. A phrase such as "very
little chance for hazardous weather" is not a hazard; the rest of its message is still read. A message that
calls its own threat low or decreased ranks below the others in its step. The words are always
quoted exactly and never joined to the forecast. An overdue hourly feed gives no local match. The
St. Louis area view uses the same rules through `areaLeadMessage()`, with the hourly forecasts of the five
airports in `area-outlook.js` and never the selected town's. Each airport is read alone, so two
different readings are not a drop. Without usable airport hours it keeps NWS order. Active alerts sit
above all of this. `tools/fixtures/weather/lsx-front-2026-12-23.json` holds that day's real text.

## December 2026: more radar layers, one table

`RADAR_PRODUCTS` in `radar-map.js` is the only place that knows how radar products differ: which
server carries each one, its layer name, legend, unit, note and title. The old code asked "is it
velocity?" in five places, so every new product would have been drawn with the dBZ scale. The layer
names were read from the KLSX and CONUS GetCapabilities on December 23.

| Menu name | Layer | Source |
| --- | --- | --- |
| Reflectivity | `klsx_sr_bref`, `conus_bref_qcd` | Local or Regional |
| Velocity | `klsx_sr_bvel` | Local |
| Precipitation type | `conus_pcpn_typ` | Regional (MRMS) |
| Storm-total rain | `klsx_bdsa` | Local |
| One-hour rain | `klsx_boha` | Local |
| What the radar sees | `klsx_bdhc` | Local |

- **Choosing a product sets its source.** Local and Regional are a choice about reflectivity only, so
  they hide for every other product, and reflectivity returns to the source it had. An unknown saved
  product opens as Reflectivity (`radarViewFor()`).
- **Keys use words, not NOAA's codes.** Both type legends print "WS". On the precipitation-type layer
  it means warm stratiform rain, and on the hydrometeor layer it means wet snow. The swatch colors
  are sampled from each server legend. The numeric products show the server's own scale image.
- **Each note states the limit.** Precipitation type has no class for sleet or freezing rain. The
  hydrometeor layer describes the beam's height, where snow is common above ground-level rain.
- **One scan is not a loop.** With fewer than two frames the loop and slider stay hidden and the sweep
  time remains.
- **The desk's Layers menu has two groups.** "Show one" is a radio list built from the table. "On
  top" holds Radar, Satellite and Stations. There is no switch for warnings, and the menu says so.
  Fullscreen and the classic layout use the compact select for the same choice.

## December 2026: one "Next 24 hours", and cards that close to a line

**One section for the next day.** The desk had four places for the same hours. The hourly strip and
the rain, wind and clothing rows now share `#glanceCard` under one name, "Next 24 hours". The
Weather timeline stays because it carries sun times and forecast changes, but it is a closed row at
the end of that section. `#h24Card` is the detailed chart and is called "Hourly forecast" at every
width. `#deskHours`, `#glanceCard` and `#h24Card` are still link targets. The classic layout keeps
Your day as it was.

**Phone order.** Alerts, the leading hazard with its source and time, the temperature with the next
big change and the reading's age, Next 24 hours, radar. `placeDay()` moves `#glanceCard`; on wide
screens it sits under Now and radar. A 320 x 568 phone reaches the temperature and wind on its first
screen; the change headline is the next thing below. The old special strip for short phones is gone.
A fall of 10°F or more within six hours reads "Dropping to". The rules for "Sharp temperature drop"
did not change.

**The heading is the control.** A context card's heading row is one button with `aria-expanded` and a
chevron. "Show details" is gone. A closed card can show one line under its heading, and its routine
source link moves inside. The Full discussion link and every link in an alert stay visible.

**When a card may close by itself.** Climate, Winter Guidance and Rainfall close only when every value
is current and verified (`contextLine()` returns a sentence). A gap, a failure or an old reading keeps
the card open. A reader's own choice wins until the page is reloaded, and a card never closes around
keyboard focus. Station Plot starts closed because its map is empty until it loads. The closed winter
line is "4+ inches of snow or ¼+ inch of ice unlikely on any of the next 3 days". It gives both
amounts because WPC's lowest categories start at 4 inches of snow and a quarter inch of ice, each
under a 10% chance per day. It must never say "no snow": smaller amounts can be in the forecast.

**Checking, then unavailable.** `pointQuery()` asks once more after a dropped request, but not after a
timeout. While a check runs, cells marked `data-gap` say "Checking…". They say "Unavailable" only when
it fails.

**The last good answer has a time.** `keepLastGood()` holds each value for its feed's own age limit, for
one place, and never across 12Z, when the outlook days change. The card then says which check the value
came from. A kept value is never verified: it cannot fold a card, count as an all-clear, or drive
advice (`callRisk` still reads only the live answers).

**One full list of key messages.** The top quotes only the lead message and links to "All 3 messages". The count covers current messages only.
The list itself lives in `#callCard`.

## December 2026: one typeface, readable sizes, honest risk colours, a snow scene

**The desk uses one family.** `--fm` is the Manrope stack inside `.desk`, with tabular figures where
numbers sit in columns or change in place. The classic layout keeps IBM Plex Mono.

**Nothing a visitor reads is under 12px**, chart labels included, at any width. The hourly chart drops
wind labels that would touch; it does not shrink them. `weather-desk-tests.js` measures the drawn size,
SVG scale included. Map attribution is the only exception.

**An official colour is a swatch.** SPC paints Marginal green, and green means "fine" everywhere else on
this page. Risk Outlook and the Outlook row now show the same small swatch from `spcRisk()`, `eroRisk()`
or `fireRisk()`, beside the words and the level: "Marginal Risk 1/5". The tile itself no longer takes one
warning colour for every level. Drought tiles follow the same rule.

**Snow has its own scene.** The Arch drawing gains a cold sky, white ground and rooftops, and simple
flakes, with separate day, dusk and night colours in both themes. Dusk is within 35 minutes of sunrise or
sunset. `sceneFor()` follows the reading for 30 minutes, then this hour's forecast. A forecast draws rain,
snow or storms only at 50% or more; below that it draws clouds. With neither source the scene stays plain.
The scene is `aria-hidden`, holds still under reduced motion, and is never the only sign of a hazard.

## December 2026: a message ends when its own time does

At 12:21 AM on December 24 the area view led with storms "between 12-4PM today". NWS had carried the
bullet into a 10:59 PM bulletin, so the 18-hour limit had restarted.

- **Unclear means keep.** `nwsMessageTimes()` needs a clear range ("12-4PM", "6PM-3AM") and rejects wording
  that leaves the end open, such as "into Friday", "after 6PM", "develops between" or "the morning
  commute". With several times or days, the latest end counts. Wrongly hiding a live hazard is worse
  than showing an old one, so new wording belongs in the open list until it is proven clear.
- **"Today" belongs to the first bulletin with those words.** `nwsMessageEnds()` walks back until an
  earlier bulletin lacks the message. Until it finds one, the date is only the latest it could be. That
  can prove a window ended before the current bulletin was issued, and nothing else.
- **Past messages leave the top, not the page.** They never lead or count, tornado messages included.
  Both lists keep them under the words "Earlier · stated time has passed", in muted text that meets AA.
  When every message is past the teasers hide, with no failure text.
- **Every render checks the clock**, so an open page updates without a new bulletin.

## December 2026: an outlook counts from its issue time, and a missing sky stays missing

**A new Day 1 is used as soon as it is issued.** SPC posts each daytime update before it takes effect
(the 1630Z outlook of December 24 came out at 1553Z). `spcOutlookPeriod()` used to reject it until its
start time, so the new Day 1 severe risk read "Unavailable" just as SPC updated it. It now accepts an
issued Day 1 that starts within 90 minutes. Every other check stands: issue time, end time and the
12 UTC day.

The town view checks the dates of each categorical layer, including when the selected point is outside
all contours. During the overnight handoff, a new Day 1 supersedes Day 2 for the same period. The
remaining categories go on their Central calendar days. A missing day stays unavailable. The map
also ignores a delayed watch response once another check has changed or cleared the watches.

**No sky condition means no sky condition.** Some airports send a report with no sky group. The hero then
leaves out the line and the picture. It never shows a dash, "Clear" or a forecast in their place, because
the fallback icon is a partly cloudy sky nobody reported.

## December 2026: feels like needs a wind

At noon on December 24 the hero read "34°, feels like 34°, wind unavailable, gusts 26 mph". The report had a
gust and no wind speed. Two minutes earlier a 20 mph wind had made 34° feel like 23°.

- **At 50°F or colder, a station reading with no wind has no feels-like.** `observedFeelsLikeF()` returns
  nothing, the hero leaves the line out, and the station map leaves that station out of Feels mode. Calm is a
  known wind and still feels like the air. A wind chill or heat index sent by the station comes first, on
  the map as well as the hero.
- **Never fill the gap.** A gust is not a wind speed, and a forecast wind is not an observed one. The Wind line
  says "Unavailable".
- **Read the report before calling the wind missing.** NWS sometimes leaves the wind fields empty on a report whose
  own text has a wind. `reportedWind()` reads that group, only for the same station and minute.
- **The briefing may use the forecast.** It plans for the hour ahead, so a reading with no wind keeps this
  hour's forecast wind and works out feels like from it. `feelsLikeF()` itself is unchanged for forecasts.

## December 2026: Clear sky in light mode, and a callout that earns its place

**Light mode has no navy blocks.** The desk kept its dark header, regional panel, forecast panel and buttons
when the page went light, so a phone showed navy, white, pale blue and navy again. The header is now white, the
panels are one pale blue, and one blue fills every pressed or primary button. `theme-color` is white to match.
The light values are tokens (`--head`, `--band`, `--card`, `--solid`, `--lead` and their text colours) defined
only in the light block. Each use names dark mode's value as its fallback, so dark mode cannot drift.
The Arch scene, map labels, warnings and official risk colours are unchanged.

**The metro page answers for St. Louis.** Every airport in the region used to compete for the headline over 72
hours, with no floor. On a clear December 25 it led with Columbia feeling like 20° two mornings later.
- A hazard (score 70 or more) leads from any place. From 50 to 69 leads only for the place the page is about.
- Wind chill needs 10° or colder, and 0° or colder from another place. The table still lists 20°.
- A temperature fall is a front only if it stays 15° colder through the next afternoon. A normal night is not news.
  Past the last full day there is no next afternoon, so only a 25° fall that also ends 15° colder than the night
  before counts. The table names the front when there is one, otherwise the largest fall.
- With no headline: an NWS message about a hazard today, then St. Louis rain, then "Dry through" the last day.
  "Rain" needs a rain forecast; snow, ice or an unnamed chance reads "precipitation".
  "Dry" never replaces an NWS message about rain or storms. It names a day only if that whole day is dry.
  Day words in a message count from its bulletin: Thursday evening's "tomorrow" is today on Friday.
- Amber means hazard. A calm line uses ordinary text.
- On a 390px phone the radar, its Loop button and its legend must clear the bottom bar. An NWS message that leads
  is therefore set tighter there. Only a message of four lines or more may push the legend under the bar.

## December 2026: a plain headline, an All quiet list and storm arrival times

These apply to the town view of the desk. The classic layout and the St. Louis area view are unchanged.

**One plain sentence leads.** `plainHeadline()` turns the next 24 NWS hours into "Dry today. Light rain possible
tonight." It sits above the temperature. The peak chance and the next temperature change follow it.
- An hour is dry only under a 20% chance and with no precipitation in its wording. All 24 hours must be present with
  a known chance, or there is no sentence and the old temperature line stands. "Dry" never covers a gap, and never
  leads while the station reports rain, snow or thunder. A slight chance of snow also rules out
  "Dry today" in Your day and "Dry through" for that period in the regional forecast.
- The hourly percentage is for any precipitation. Thunderstorms stay possible unless NWS explicitly
  calls them likely. A peak during a thunderstorm hour is labeled as a precipitation chance.
- Other precipitation is "possible" under 55%, "likely" from 55%, and unqualified from 75%.
  The more serious kind names the period,
  and a graver hazard later in the window always takes the second sentence. So does a wet day after a dry night.
- When the likeliest hour brings something the sentence did not name, the peak says so: "Snow chance peaks at 90%".
- The regional NWS strip shows only for a hazard, or when messages are stale or missing. On other days a short "NWS
  messages" link under the headline takes its place. An alert, the storm layout or a takeaway still outranks the headline.

**The headline starts from the temperature outside.** It measures the next six hours from the station's reading
while that is fresh (two hours), and otherwise from this hour's forecast. It names the high and the low ahead when each
is 2° or more from now, in the order they come, each at the hour it is first reached: "Warming to 45° by 2pm, then 41°
by 5pm". A second leg that falls 10° or more from the first turn says "then dropping to". The sky after it is the last
named hour's. When the forecast is already where the town is, or only disagrees with the station, it says "Around 38° at
11pm" and claims no change. A reading that turns too old redraws the line.

**Your day has no hour strip.** The strip repeated the hourly chart. The order on every screen is headline,
temperature, radar, Your day, hourly chart. The chart opens on 72 hours, on repeat visits too, unless the saved view
holds a chart of another length. Rain, what to wear, hazards and "Since you checked" stay in Your day.
The Later row names a day the way NWS does. When that day is today's weekday a week out, it says "next Sunday".

**All quiet is one line per calm topic.** `#outlookCells` keeps its buttons and IDs, drawn as a list. Storms, flooding
and fire have a line each, and Rivers and Snow and ice join them.
- Only a verified, current, calm reading goes under All quiet. Anything elevated goes under "Worth a look"; a gap, an
  old check or a failure goes under "Not confirmed". Either way the card stays open.
- "Worth a look" comes first, then All quiet, then "Not confirmed". The card is titled "All quiet" only when nothing is
  elevated and a current, complete alert check confirms no alert covers the place. Otherwise it is
  "Outlook". When alerts are unverified, "Other outlooks" replaces the "All quiet" group heading.
- The Risk, Rivers and Winter cards may now fold here, which replaces the older rule that Risk never folds. A card
  promoted under radar never folds.
- Snow and ice is quiet only if WPC's amounts are low and the next 72 NWS hours are all present and name no wintry
  weather.
- A line, a link or a saved address opens a folded card.

**Storm arrival times are estimates, show only in the town view, and fail closed.** `stormMotion()` reads `eventMotionDescription`, the position,
direction and speed in tornado and severe thunderstorm warnings. The direction is where the storm comes from.
- No time is shown when the motion is missing, unreadable, over 30 minutes old, under 10 mph, more than 5 miles to one
  side of the town, or past the end of the warning, or when alerts cannot be verified. The warning, its instructions
  and its own countdown never depend on this.
- The time is for the storm's tracked point, so the card says wind and hail can arrive first.
- The words say "about". Past the estimate it says "The storm may be at Lake St. Louis now", never that it has passed.
- Towns come from `lsx-towns.js`, up to four, inside the warned area and still ahead. The dashed track ends at
  the first boundary crossing, bulletin expiration, warning end or one hour ahead, whichever comes first.
