# LSX Dashboard

A one-page weather dashboard for the **NWS St. Louis (LSX) County Warning Area** — eastern Missouri
and southwest Illinois. Alerts, radar, forecasts, river gauges, and climate context for a location
inside the CWA.

Not an official NWS product. During severe weather, defer to official warnings and a NOAA Weather Radio.

[Open the dashboard](https://lsxdashboard.com/).

## Weather desk

The weather desk is the default layout. Add `?desk=0` to open the classic layout, which uses the same feeds, location controls, themes and saved views. The first paint waits up to two seconds for the desk to assemble. If the desk script fails, the classic layout appears. If only the 72-hour outlook file fails, alerts, radar and forecasts keep working.

First-time visitors start in the area view. Visitors with a saved town start in that town until they choose a view. A shared link to a different town opens that town without changing the saved view.

The **St. Louis area** view orders alerts by urgency. Within each tier, alerts covering the selected town come first. Each bulletin keeps its own area and end time. Expand it for the original affected area and instructions. Tornado and severe thunderstorm watches stay visible. The red navigation label indicates an active tornado, severe thunderstorm or flash flood warning covering the selected location. Check the alert status for gaps in updates.

**Next 72 hours.** The area headline compares the highest Storm Prediction Center (SPC) category intersecting the LSX boundary with NWS hourly changes at Quincy, Columbia, St. Louis, Salem, IL and Farmington. These fixed airport samples stay the same in either view. The outlook names the regions a risk area reaches by checking about 45 reference towns inside the LSX boundary (`OUTLOOK_REGIONS` in `assets/area-outlook.js`), then lists up to three of them. “Parts of” means some of that region’s towns are at a lower risk. Failed requests retry. The dashboard shows current warnings separately and falls back to NWS Key Messages when there is no qualifying forecast change.

The timing table gives the peak precipitation chance, the first hour with storms in the forecast and at least a 30% precipitation chance, any wintry precipitation, the largest drop of at least 15°F over up to 12 consecutive hours, gusts of 30 mph or more, and the coldest it will feel when that is 20°F or lower (wind chill, or the air temperature when winds are near calm). The time of peak probability is not a predicted start time. Forecast comparisons use Central time. Missing SPC products or incomplete hourly coverage are marked. Storm categories are outlooks, not warnings.

**My town.** Verified location choices open the town forecast. The pin opens search on phones. A restored location respects an explicit view preference or section link. The local briefing summarizes the next six hours and tomorrow’s high when available. The hourly strip identifies the first consecutive run of precipitation chances at or above 30% in the next 24 hours. These are forecast hours, not measured rain arrivals.

**Forecast changes.** The town view stores one NWS hourly grid forecast in this browser. A newer issue can show changes of at least 5°F or 20 percentage points for identical hourly timestamps on that grid, compared with a check within 24 hours. The comparison stores no device coordinates. Storage failures leave the forecast usable.

**Metro and wider region.** The initial metro view covers six airports in Missouri and Illinois. Wider region restores the five-station forecast-area view. Both show all regional warnings and the same NWS highlights. Whole area widens the radar without changing the metro station table. New tornado or severe thunderstorm watches and tornado, severe thunderstorm or flash flood warnings automatically fit the forecast area. Metro returns to the closer view. Compact radar requires at least three dry sky reports, current alert coverage and precipitation chances below 10% for both the current and displayed periods. Light echoes can have non-weather causes. The display preserves all radar returns. The whole-area map adds airports across the region, such as Quincy, Columbia, Farmington, Salem, IL and Litchfield. These never change the metro table or headline. Overlapping labels are left out, so phones show fewer. Unlock the map and tap compact temperature markers for place names. Under Layers, choose temperature, wind or gusts. Readings stay current during playback. On phones, the map grows for wet weather or warnings and shrinks in quieter conditions.

**Stations** compares airport observations with the NWS forecast at each airport. After reaching the daytime high or from 3 PM Central, forecasts look ahead to tonight’s low. The town view pairs it with tomorrow’s high. The five-day strip uses St. Louis Lambert, using the night icon only when the overnight chance reaches 30% and exceeds the daytime chance. Similar metro readings collapse into an expandable airport table. The headline and town card show the age of the newest reading when it is more than 30 minutes old. Station coverage counts appear with the comparison and table. Missing reports stay marked.

The boundary and zone membership come from the [NOAA NWS reference layers](https://mapservices.weather.noaa.gov/static/rest/services/nws_reference_maps/nws_reference_map/MapServer). Run `python3 tools/lsx-boundary.py` to refresh the checked-in geometry and codes after a boundary update, then run `python3 tools/version_assets.py --write` and review the diff.

Tap the town name to open the point forecast and **St. Louis area** to return. The dashboard remembers your choice in this browser. A link to a specific section opens its corresponding view. Tap **Details** for station readings and **Layers** for radar products. Select an hour to move the full forecast cursor. Arrow keys, Home and End work on the timeline. During a verified warning the dashboard prioritizes the NWS instructions and radar. The illustrated skyline is decorative.

Run `node tools/weather-desk-tests.js` with the browser test dependencies installed to exercise the desk with recorded weather. The shared test harness opens the default layout in town view. Suites that measure the classic layout call `setLayout('classic')`. The self-hosted Manrope font is licensed under the [SIL Open Font License](assets/fonts/OFL-manrope.txt).

## Choose your dashboard

Select **View** beside the location. **Detailed** is the default. **Essential** keeps
the hourly and seven-day forecasts and the NWS briefing below the current weather and radar.
For **Custom**, check the sections you want and use the up and down arrows to reorder them.
Expand **Choose local cards** for individual controls for river gauges, rainfall, climate and
the other local cards.

**Save view** remembers your choices in this browser. Changing presets preserves your last
custom layout. **Cancel** and Escape discard edits. **Reset** followed by **Save view**
restores the original layout. A shortcut to a hidden section opens it for the current visit.

Alerts, Now, the next 24 hours and radar are always available. Elevated risks and river gauges can
still move to the top. The storm layout takes priority until the episode ends or you choose
the usual layout. No account is required.

## What it is

A static page with plain assets: [`index.html`](index.html) contains the markup,
[`assets/dashboard.css`](assets/dashboard.css) the styles,
[`assets/weather-contracts.js`](assets/weather-contracts.js) shared input validation and units,
[`assets/weather-core.js`](assets/weather-core.js) the decision functions,
[`assets/weather-feeds.js`](assets/weather-feeds.js) the feed registry and loaders, and
[`assets/dashboard.js`](assets/dashboard.js) card rendering, freshness and refresh orchestration.
The scripts retain explicit load order in `index.html` and share the existing global interfaces.

| UI responsibility | Asset |
|---|---|
| Radar, satellite, playback and fullscreen | `assets/radar-map.js` |
| Station plotting and map filters | `assets/station-map.js` |
| Bounded map-library bootstrap, diagnostics and retry | `assets/map-runtime.js` |
| Location generations, search, favorites and sharing | `assets/location-controls.js` |
| Saved-view provenance, TTLs and sanitization | `assets/saved-view.js` |
| Outlook row, storm layout and context demand | `assets/dashboard-context.js` |
| Dashboard presets, visibility and section order | `assets/dashboard-view.js` |
| Climate and current-condition context | `assets/climate-view.js` |
| Daily/hourly forecast UI and context | `assets/forecast-view.js`, `assets/dashboard-context.js` |
| Model ingestion and selected-point presentation | `assets/model-data.js`, `assets/model-worker.js`, `assets/forecast-range.js`, `assets/hourly-range.js` |

[`meteograms.html`](meteograms.html) is a separate, self-contained page (served at `/meteograms`) that draws
WeatherBELL-style daily high/low bars and hourly meteograms from Open-Meteo model output (NBM by
default; GFS, ECMWF, GEM and ICON selectable), with dashed NCEI 1991–2020 normal high/low lines from the same ACIS
normals feed and nearest-climate-station rule the dashboard uses. It shares the dashboard's theme preference and starts
at the dashboard's last-chosen location. For private points, it uses two decimal places for forecast and climate
lookups and omits coordinates from the chart, saved image, and address bar. Public town and station links
are the default sharing options. Copy an exact location link only when you want recipients to have those
coordinates. If Meteograms cannot read the private point selected on the dashboard, it shows a labeled
forecast for the nearby public town when available, or for the default station.

- **No build step.** No bundler, no transpiler, no runtime `package.json`. Edit a plain file and reload.
- **No API keys.** Every feed was chosen because it is keyless and CORS-open, so the whole thing
  runs as a static page with no server and no secrets.
- **Three pinned map dependencies** from CDNs with SRI hashes: Leaflet 1.9.4, MapLibre GL, and its
  Leaflet adapter. Meteocons sky-condition icons load separately from a CDN with an inline fallback.
  The maps link to the official NWS view if the map libraries fail to load.
- **Installable PWA** via [`manifest.webmanifest`](manifest.webmanifest). There is deliberately no
  service worker — return visits paint from a `localStorage` snapshot once the page loads, but the
  page itself is not available offline.

## Running it locally

Serve it over `localhost` rather than opening the file directly. Browsers handle geolocation and
`localStorage` differently for `file://` pages; `localhost` gives the app a consistent origin and
counts as a secure context for geolocation.

```bash
python3 -m http.server 8787
```

Then open <http://localhost:8787>.

With no build step there is nothing between an edit and production, so the mistakes that would
ship silently are checked mechanically. CI runs static and logic checks on every pull request:

```bash
python3 tools/check.py        # HTML/CSS comments, JS syntax, CSP, icons, root files
node tools/logic-tests.js     # the functions that decide something
node tools/weather-contract-tests.js # units, missing values and source clocks
node tools/model-data-tests.js # cached parity, expiry and local timing measurements
node tools/feed-health-tests.js # offline feed-check failure/budget tests
node tools/spc-discovery-tests.js # bounded SPC retries, cancellation and concurrency
```

The browser suite runs in CI alongside the static and logic checks, against intercepted NWS/ArcGIS-shaped
weather scenarios and a recorded LSX response set. It covers heavy rain, snow and ice, warning
expiration, SPC issuance changes, AQI/UV, river trends, feed failures, daylight-saving changes,
phone/tablet/desktop widths, rapid location changes and repeated refresh/chart work. Freshness
checks cover full and partial outages, request timeouts, saved-view TTLs and per-feed verification.
Weather timing is checked in Chicago, UTC, Los Angeles and Tokyo browser timezones, including UV
samples across both daylight-saving transitions. Interaction checks cover focus and selected-hour
preservation, briefing disclosures, sticky location context, favorites, shared URLs and river pins.
It also checks
2,000 seeded accumulation cases against a separate oracle. The fixture records its source URLs
and retrieval time; extreme scenarios are synthetic. Map scenarios load the pinned Leaflet/MapLibre libraries against deterministic tiles and styles,
including initial style failure/retry, radar playback, tile outages and fullscreen keyboard behavior.
The full stress suite runs in Chromium; targeted regression, map, accessibility and model-worker suites
also run in Firefox and WebKit. Controlled scenarios do not establish live tile availability.

Install Playwright separately from the dashboard (which has no npm dependencies), then run with a
local Chromium executable:

```bash
npm install --prefix /tmp/lsx-browser-tests playwright@1.62.1 @axe-core/playwright@4.14.0 pngjs@7.0.0 leaflet@1.9.4 maplibre-gl@5.24.0 @maplibre/maplibre-gl-leaflet@0.1.4
NODE_PATH=/tmp/lsx-browser-tests/node_modules CHROMIUM_PATH=/usr/bin/chromium \
  node tools/weather-stress-tests.js
```

Set `WEATHER_STRESS_REPORT` to choose the JSON report path (default:
`/tmp/lsx-weather-stress-report.json`). `WEATHER_CASE_FILTER=expiration` runs just matching case
names for debugging; omit it for the full suite. Network responses are intercepted, so a test run
does not depend on live weather services.

[`tools/check.py`](tools/check.py) checks HTML/CSS comment balance, served JavaScript syntax, CSP
origins, sprite references, and the site root files and URLs. [`tools/logic-tests.js`](tools/logic-tests.js)
covers pure decisions such as alert scope, forecast summaries, radar geometry, and temperature
calculations; visual rendering is reviewed by eye.
`tools/source.js` reads the same local scripts and styles referenced by the page, so the tests
exercise the served assets. CI installs Playwright outside the app and saves its scenario report.
Locally, omit `CHROMIUM_PATH` to use a browser installed with Playwright's `install chromium` command.

`tools/startup-tests.js` holds the main script's response while exercising the preceding modules,
then verifies normal radar/fullscreen activation once startup completes. Radar handlers bind in the
final startup step so controls cannot call dependencies that are still downloading.

`tools/dashboard-regression-tests.js` checks overlapping refreshes, location-search cancellation,
compact phone hourly planning, source disclosures with visible outage/expiry states, and radar
loading on viewport approach, direct navigation, station demand or explicit controls. Radar libraries,
styles and tiles wait until demand; browsers without IntersectionObserver load maps immediately.
Healthy check/source timestamps sit in the footer's **Sources & freshness** panel; warnings stay on their own card and are repeated at the top of that panel, which lists every counted feed plus radar.
The Now card identifies its observation station by name, while the hourly card identifies the
selected town's NWS point forecast. Model settings follow the chart; model failures remain visible.
It also covers
unknown daily rain chances, legacy snapshot invalidation, elapsed forecast periods, UV outages and snapshot provenance,
independent air-quality/UV rendering, invalid station timestamps, and retryable source metadata.
Climate recovery checks keep the station label, departures and daily normals together, including
when an older fallback response is still pending. `tools/observation-backup-tests.js` replays the Dec 23,
2026 stall in NWS station reports against the METAR backup.
It also checks the mobile fullscreen control's accessible name and AQI/UV contrast in both themes.
It uses the same browser setup and controlled upstream responses as the stress suite, and runs
in all three CI browser engines. `DASHBOARD_CASE_FILTER` selects matching case names locally.

`tools/accessibility-tests.js` runs axe WCAG 2 A/AA and 2.1 A/AA checks at 320 and 1440 pixels in
both themes, including expanded forecast/model help, active warnings and unavailable observations.
`ACCESSIBILITY_REPORT` selects its JSON report. This includes accessible names matching visible
labels as well as contrast, landmarks and input labels; keyboard behavior has separate browser tests.

`tools/model-worker-tests.js` serves versioned assets over real local HTTP and verifies worker processing under the production CSP and both
constructor/startup failure fallbacks. Model bytes transfer to a same-origin worker for JSON parsing,
complete provenance/region validation and selection of one point. Only compact validated values
return to the UI. Each response is validated once, including when workers are unavailable; subsequent
renders recheck the original run/retrieval times and interval ends. At exactly 24 hours of source age
model values are withheld. Failed checks never reset source ages. Worker imports and the worker
descriptor use the same content hashes as page scripts, covered by asset and real HTTP-cache checks.

Run these scripts using the same `NODE_PATH`/`CHROMIUM_PATH` setup as the stress suite. Set
`WEATHER_BROWSER=firefox` or `webkit` to exercise those installed Playwright browsers (Firefox uses
`xvfb-run` on Linux). `MODEL_PROFILE_REPORT` saves the offline model timings; those measure individual
validation and cached freshness calls, not whole-page load time. On one local Node 24 run, the authentic
1.24/3.82 MB daily/hourly fixtures took about 63/170 ms per full validation, versus under 0.01 ms per
cached check. Selected payloads were 2,793/5,693 bytes; timings vary by machine and browser.

`node tools/feed-health.js /tmp/feed-health.json` checks keyless live points, daily/hourly forecasts,
KSUS observations, alerts, LSX discussion, AQI, UV, a river gauge, KLSX and precipitation-type radar products, map style,
SPC named layers, seven-day rainfall metadata and the deployed daily/hourly NBM JSON. NBM checks reuse
the dashboard's validators at the supported Lake St. Louis point: native provenance, units, quartiles,
coverage and the exact 24-hour source-age limit. Daily requires the published 18 native intervals;
hourly requires the complete 48-hour snapshot and matches all current rolling 24 UTC hours. These
checks are independent of NWS availability and do not require a comparison between unlike native
daily and NWS intervals. Stale, partial or malformed NBM fails its own check while healthy siblings
continue; legitimate empty alerts and zero values remain valid. It uses shared data contracts, normal
TLS, three concurrent requests, 20 seconds per request, a 5 MiB response limit and an 18-request total
budget (currently 16 requests). Source-age/schema failures are reported per feed without preventing
other checks. The read-only **Live feed health** workflow runs every six hours and
on manual dispatch, saves a JSON artifact and fails on an unusable feed. It never refreshes or publishes
NBM data. The workflow starts on the default branch after merge; ordinary PR tests use offline fixtures.

## Deploying

Cloudflare Pages, connected to this repo. Every push to `main` deploys.

| Setting | Value |
|---|---|
| Framework preset | None |
| Build command | *(empty)* |
| Build output directory | `/` |

There is nothing to build — Pages serves the repo root as-is.

[`_headers`](_headers) supplies the response headers, including a Content-Security-Policy whose
`connect-src` enumerates every origin the app fetches. Adding a feed means adding its origin there
too, or the fetch is blocked.

Three more root files are configuration rather than content, and Pages reads them by name:
[`404.html`](404.html) is the only thing giving an unmatched path a real 404 status (without it,
every wrong URL serves the whole dashboard at 200), [`robots.txt`](robots.txt) allows everything
and points at the sitemap, and [`sitemap.xml`](sitemap.xml) holds the one URL there is. The site's
URL is stated in four places — `rel=canonical`, `og:url`, the sitemap's `<loc>` and the `Sitemap:`
line — and `tools/check.py` fails if they stop agreeing; moving the site means changing
`SELF_ORIGIN` there and all four.

## Data sources

All feeds are keyless. The sources have different attribution and reuse terms; see [License](#license).

| Feed | Used for |
|---|---|
| `api.weather.gov` | Forecast, 24–72-hour views, grid event precipitation totals + gusts, station obs, active alerts, AFD + mesoscale discussion text, county zones |
| `opengeo.ncep.noaa.gov` (WMS) | KLSX super-resolution base reflectivity/velocity (default local view), storm-total and one-hour rain, hydrometeor classes; regional reflectivity mosaic and precipitation type; per-product scan times and station legends |
| `mapservices.weather.noaa.gov` | SPC convective outlooks and separate tornado/wind/hail probabilities; fire outlooks and mesoscale discussion polygons; watch county fills; WPC excessive rainfall, winter storm severity, QPF and probabilistic snow/ice (days 1–3, in season or with a WSSI impact); River Forecast Center QPE observed rainfall (24 hours, 3 and 7 days); CPC 6–10/8–14 day, hazards, and drought outlooks |
| `www.weather.gov` | NWS St. Louis Weather Story: the office's graphicast XML (titles, captions, valid times) and its graphics |
| `services5.arcgis.com` | Current U.S. Drought Monitor classification |
| `api.water.noaa.gov` (NWPS) | River gauge stages and crest forecasts |
| `data.rcc-acis.org` | 1991–2020 normals, daily records, rankings, dry streaks |
| Open-Meteo | Modeled air quality from Copernicus Atmosphere Monitoring Service (CAMS), labelled "modeled" on the page with AirNow linked for measured values; UV index; and the location geocoder using GeoNames data |
| `gibs.earthdata.nasa.gov` (WMTS) | GOES-19 ABI GeoColor satellite tiles, in the map's own projection |
| `mesonet.agron.iastate.edu` (Iowa Environmental Mesonet) | Local Storm Reports for the St. Louis office, requested only while the storm layout is on; airport METARs for the forecast area, requested only when the newest report from the NWS API is over 15 minutes old or missing. Each card shows the newer report and credits the relay |

Road conditions link to [MoDOT's Traveler Map](https://traveler.modot.org/map/) and [Getting Around Illinois](https://www.gettingaroundillinois.com/) (links only, nothing is fetched).

Basemap via OpenFreeMap: © OpenMapTiles, data from OpenStreetMap contributors.

Two icon sets, both MIT: sky conditions are [Meteocons](https://github.com/basmilius/weather-icons)
(© Bas Milius), loaded from a CDN; everything else is the inline `<svg id="sprite">` in
[`index.html`](index.html), whose interface and generic data glyphs are drawn from, or closely
after, [Feather](https://feathericons.com) (© 2013–2023 Cole Bemis), and whose weather-specific
glyphs are original to this project. Both licences ask that the copyright notice travel with the
work — hence the two names here and in the [licence table](#license) below, which the page footer
links.

## Design

Plain scripts load in dependency order: weather decisions, feed adapters, then the UI.
`FEEDS` supplies loader names, cadence, location scope, freshness limits, failure policy,
location reset targets and snapshot eligibility. Manual refresh, location refresh and the scheduler
derive their work from that registry.
The full design rationale — what each decision replaced, and why — lives in
[`DESIGN.md`](DESIGN.md). The invariants worth knowing before changing anything:

- **One icon language.** Every mark except the sky icons comes from the inline sprite, drawn with
  `ic("name")` so it inherits the colour and size of its label. One glyph per concept, no emoji;
  `tools/check.py` verifies every reference resolves and every symbol is used.
- **Severity is one ramp.** `alertLevel()` returns `emergency → warning → watch → advisory →
  statement` and sets `--lv` on the card; everything tinted reads that one variable. CAP severity
  can escalate an alert, but a watch stays a watch.
- **Location outranks severity.** `cardCmp()` ranks coverage above level, and coverage alone
  (`alertCoversMe()`) decides which section a card lands in. If `/points` fails, coverage fails
  **open**: nothing is ranked down and the list goes flat — a cluttered list beats a hidden warning.
- **Grouping is by event *and* coverage.** The same hazard can hold a card here and a card
  elsewhere; neither speaks for the other.
- **Colour is scarce.** Saturated colour means severity, links are blue; that is the whole budget.
  Type carries the hierarchy through the `--fs-*`/`--r-*`/`--sp-*` scales.
- **Quick navigation.** Alerts, Now, Radar, Hourly and 7-Day remain visible on a phone. More
  opens NWS, Rivers, Climate and Meteograms. Tap the town to change location or open saved places.
  The refresh button shows the most recent successful station check while it is current.
- **Local storm warnings.** A verified warning changes the Alerts shortcut to Warning. The
  banner shows the first NWS instruction paragraph. The storm bar shows the time remaining,
  how the location matched and a direct link to radar. Check the warning polygon for your
  address when using a representative town point.
- **Weather timeline.** Open the timeline in Next 24 hours for forecast changes and sun times in Central Time.
  The list identifies missing coverage. Hourly and daily model ranges explain how far apart
  the middle half of the temperature estimates are and flag ranges that span freezing.
- **The page is ordered by what a visitor came for.** Alerts and active mesoscale discussions,
  a short forecast when six consecutive hours and alert coverage are verified,
  then Now beside radar, then one Next 24 hours section (the hourly strip, then rain, wind and what to wear), then hourly beside the seven-day forecast, then
  NWS Key Messages beside the forecast discussion, then local context. Phones read the same order
  in one column, with the Next 24 hours above radar. Plain CSS grid places these bands; only the context pack is packed by script.
- **Calm context stays small.** When every river gauge is verified below action stage with no
  forecast reaching it, the gauges collapse to one line with the rows one tap away. A gauge at
  action stage or worse, or an elevated storm/flood/fire outlook, moves its card up to "Worth a
  look today" under radar until it calms down. Outages and loading states never count as calm. Climate vs Normal,
  Winter Guidance and Observed Rainfall follow the same rule: each closes to one line, and its heading row opens it.
- **A cell says Checking until its check fails.** Dropped outlook requests are tried once more. A good answer still
  inside its valid period stays on the card with the time it was read, and never counts as a current check.
- **Radar shares the first screen.** Its desktop viewport is a fixed height independent of
  everything else (400px through 1240px, 440px above); mobile keeps its existing sizing and
  fullscreen fills the viewport. On phones and tablets a verified calm forecast (no precipitation
  in the next six hours) shrinks it to 16:9 / 2:1; the storm layout zooms it to county scale. The same map and explored camera survive resizing;
  radar and satellite stack on one Leaflet map; the loop targets a 60-minute span, not a sweep
  count; and a dead tile layer is detected per layer so it can never read as clear skies.
  Local KLSX defaults to super-resolution reflectivity; the Layers menu also offers
  radial velocity, precipitation type, storm-total rain, one-hour rain and what the radar sees
  (hydrometeor classes). Each has its own key and a one-line note about its limits. Regional
  retains the multi-radar mosaic. The source/product preference is saved separately from layer visibility;
  switching discards the old radar pool and ignores late metadata while preserving the map,
  explored camera, satellite and warning shapes. A station outage is labeled and leaves Regional
  available explicitly. `tools/radar-product-tests.js` covers these transitions and failures.
- **Every loader owns its failure.** Each degrades to an official link or to silence; one dead
  NOAA service must never blank a sibling card. Per-feed labels distinguish validated checks,
  partial results, overdue checks and unavailable data. Source timestamps stay separate from
  check times. JSON requests time out after 20 seconds.
- **Weather uses Central Time.** Clocks, alert windows, briefings, UV, sunrise/sunset and climate
  dates use `America/Chicago`, regardless of the viewer’s timezone. Calendar-only NOAA/ACIS
  product dates retain their stated day; daylight-saving changes never shorten a climate day.
- **Location generations.** Every location-scoped fetch checks `fresh()` before writing to the
  DOM, so one town's numbers can never appear under another town's label.
- **Official message provenance.** NWS Key Messages preserves NWS St. Louis AFD wording.
  Messages whose stated time has passed move under “Earlier”; each group keeps NWS order. “Source and freshness” separates AFD product issuance from explicit section
  time, and identifies the current local NWS forecast fallback when messages cannot be verified.
- **Shareable locations.** The sticky navigation shows the selected town and opens search. Phones
  fold search and saved locations behind it. Favorites and river pins persist locally. Sharing
  defaults to a representative town point when available. Device and
  other exact points stay out of the address bar. The explicit exact-link action uses a URL
  fragment, which the browser reads without sending it to the dashboard host. Shared locations
  override a saved location after LSX validation. Open-Meteo air quality, UV, and model preview
  requests use two decimal places for exact points. Local warning polygons use the selected coordinates.
- **Refresh preserves interaction.** The hourly slider retains its forecast timestamp and focus;
  disclosures keep their open state. Risk explanations support touch and keyboard interaction.
- **Nothing unverified is printed.** Sample-size gates, missing-day checks, borrowed figures
  attributed by name. Suppression beats false precision.
- **Instant paint.** Return visits paint eligible forecast/context cards from a `localStorage`
  snapshot before live data refreshes. Each fragment keeps its original successful-check time;
  saving again does not renew its TTL. Alerts, current observations and short-fused discussions
  are fetched live. Saved labels persist until their own feed is verified or cleared. Reshaping
  a card’s DOM or freshness metadata means bumping `SNAP_KEY`.

Internal safety guards for optional model commentary share AQI category guidance with the air-quality
card. Poor air or unverified alert/air checks suppress favorable comfort assumptions. Missing hourly samples leave
real gaps on the time axis and cannot certify an all-day forecast. Daily and hourly endpoint
failures are isolated.

River rows require an observation timestamp no more than two hours old (configurable per gauge);
crest guidance also requires a forecast issuance within 48 hours. Unverified rows link to NWPS.
Climate comparisons carry forecast dates; tomorrow's high never ranks against today's records.
Calendar-bound climate data are retired at Central midnight and refreshed.

After an alert outage, unexpired last-verified alerts remain clearly marked as unverified and
expire on their original deadlines. The briefing and map follow the retained state. Map requests
time out after 20 seconds and failed initialization can be retried from the map or full refresh.

**Adding a card** means registering its lifecycle in `FEEDS`, marking validated outcomes with
`feedUpdate()`, adding its markup and masonry rank, and clearing any derived weather state on
location changes. Refresh, scheduling, reset markup and snapshot lists are generated from `FEEDS`;
the reasons are
in [`DESIGN.md`](DESIGN.md#adding-a-card-adding-a-loader).

## NBM model ranges

The seven-day and 24-hour forecasts can show an optional **NBM model range** (native NOAA P25–P75) beside
the official NWS values. It never changes an NWS forecast, headline or warning. `/?nbm=0` turns it off.
A scheduled job publishes one data commit in each six-hour window, or two when one of its two products failed
the first time. A small Cloudflare timer, set up by hand, starts it, with GitHub's own schedule as the backup.
Setting the repository variable `NBM_REFRESH_ENABLED` to `false` stops it.

See [NBM matching, extraction, publication and limits](docs/nbm.md).

## Known gaps

- The satellite follows a *scrub* but does not *animate*. A real satellite loop needs a preloaded
  parallel GOES stack, and the cost is in the tiles — see
  [`DESIGN.md`](DESIGN.md#the-satellite-follows-the-scrub-and-the-reason-it-does-not-follow-playback-is-bytes).
- The masonry positions cards absolutely after sorting by importance and height. `reorderMasonryDOM`
  re-syncs DOM order to visual order after each pack; it skips only if a card hosts an iframe
  (re-inserting reloads them), and nothing in the masonry does today.
- `saveSnapshot()` serialises synchronously on `visibilitychange`.

## Contributing

The scope is the LSX County Warning Area. A change that generalises the dashboard to an arbitrary
US location is a different project — most of what makes this one useful (the CWA's own zones, the
river gauges that matter here, `climStation()`'s search radius) is tuned to eastern Missouri and
southwest Illinois.

Static, logic and Chromium browser checks run on every pull request and must pass:

```bash
python3 tools/check.py        # HTML/CSS comments, JS syntax, CSP, icons, root files
node tools/logic-tests.js     # the functions that decide something
```

Adding a feed means adding its origin to `connect-src` in [`_headers`](_headers), or the fetch is
blocked in production and works fine locally — `tools/check.py` fails until you do. Anything that
only paints is reviewed by eye; there is no snapshot suite to update. Read
[`DESIGN.md`](DESIGN.md) before reshaping anything it names as load-bearing.

## License

[MIT](LICENSE) for everything original to this repository — [`index.html`](index.html), the scripts
in [`assets/`](assets) and [`tools/`](tools), and the weather-specific glyphs in the inline sprite.

Everything that came from somewhere else keeps its own terms. This table is the canonical credits
list — the page footer links here for the full list and displays Open-Meteo's CC BY attribution
with a licence link, plus credits for its CAMS air-quality and GeoNames location sources. Basemap
credits appear on each map. MIT's one condition is that the copyright
notice travels with the work, which this table and [`LICENSE`](LICENSE) satisfy now that the
repository is public:

| Component | Terms |
|---|---|
| [Meteocons](https://github.com/basmilius/weather-icons) sky icons | MIT, © Bas Milius |
| Interface & generic data glyphs, drawn from or after [Feather](https://feathericons.com) | MIT, © 2013–2023 Cole Bemis |
| [Barlow Condensed](https://github.com/jpt/barlow) heading face, self-hosted latin subset in `assets/fonts/` | [SIL OFL 1.1](assets/fonts/OFL-barlow-condensed.txt), © 2017 The Barlow Project Authors |
| [IBM Plex Mono](https://github.com/IBM/plex) numeral face, self-hosted latin subset in `assets/fonts/` | [SIL OFL 1.1](assets/fonts/OFL-ibm-plex-mono.txt), © 2017 IBM Corp. |
| [Leaflet](https://leafletjs.com) 1.9.4 | BSD-2-Clause |
| [MapLibre GL JS](https://maplibre.org/) 5.24.0 | BSD-3-Clause |
| [MapLibre GL Leaflet](https://github.com/maplibre/maplibre-gl-leaflet) 0.1.4 | ISC |
| NWS/NOAA feeds — `api.weather.gov`, NCEP, NWPS, SPC/WPC/CPC, NESDIS/GOES | Public domain, as U.S. government work |
| NASA GIBS GOES-19 ABI tiles | Public domain |
| [U.S. Drought Monitor](https://droughtmonitor.unl.edu/DmData/GISData.aspx) classifications | Credit NDMC, USDA, and NOAA when using the GIS data |
| [Open-Meteo](https://open-meteo.com/) air quality, UV & geocoding | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Copernicus Atmosphere Monitoring Service (CAMS)](https://atmosphere.copernicus.eu/) global atmospheric composition forecasts | Upstream air-quality data used by Open-Meteo; CAMS and Open-Meteo credited on the page. See [Open-Meteo's attribution guidance](https://open-meteo.com/en/docs/air-quality-api#citation). |
| [GeoNames](https://www.geonames.org/) location data | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); upstream data used by Open-Meteo's geocoder |
| [RCC-ACIS](https://www.rcc-acis.org/) normals, records & rankings | Open access |
| [OpenFreeMap](https://openfreemap.org/) basemap | Public keyless tiles; © OpenMapTiles, data from OpenStreetMap contributors. The public instance offers no SLA. |

**The warranty disclaimer is load-bearing, not boilerplate.** This is a weather page, and the `AS IS`
clause is the reason a fork is the forker's problem: a stale copy still serving last week's warnings
during a severe event is the failure this project can neither detect nor control. The footer line —
*not an official NWS product; during severe weather defer to official warnings and a NOAA Weather
Radio* — applies to every copy, and forks are asked to keep it intact.

## Official outlook sources

CPC leanings, drought periods and hazards periods open matching official products in a new tab.
See [the source inventory and interaction checks](docs/official-source-links.md).

## Redesign review

The specification-driven visual refresh is tracked in [the feature parity checklist](docs/redesign-parity.md).
Run `NODE_PATH=/path/to/test/node_modules CHROMIUM_PATH=/usr/bin/chromium node tools/redesign-tests.js`
for the additional phone/tablet/desktop checks in both themes. Set `REDESIGN_ARTIFACTS` to save
explicitly labeled fixture screenshots; these sample values and controlled map tiles are test-only.
The existing weather, seasonal and real-cache upgrade suites remain required.

## NWS Key Messages and current local fallback

The hero replaces generated Bottom Line advice with NWS St. Louis (LSX) `.KEY MESSAGES…`
text. This remains an LSX-only dashboard, with its existing location controls and boundaries.
Saved startup coordinates now pass the same live `/points` LSX membership check as shared links
and favorites. The known Lake St. Louis default stays active until that check succeeds, so outside,
unavailable or malformed membership cannot pair another office's local forecasts with LSX messages
and alerts. Unverified saved HTML is not restored; a newer selection supersedes a pending lookup.
The stored choice is retained for a later retry when verification is unavailable.
The LSX product list is sorted by issuance rather than assuming array order. Requests revalidate their HTTP cache, use location cancellation and generation
guards, and reject older overlapping refreshes. Product identity, timestamps, section termination and
bullet formatting must validate before official text is shown. Wrapped decimals, negative temperatures,
geographic qualifiers and source order within each group are preserved. Only whitespace and list markers are normalized.

The card names the regional office, links to its full discussion, and shows **AFD issued** and successful
check times. AFD issuance is not a Key Messages revision clock: aviation-only updates can carry the same
messages forward. An explicit section timestamp, with or without “Issued at”, is retained separately;
otherwise its revision time remains unknown. Messages are withheld after 18 hours of product/explicit
section age or one hour without a successful check. These conservative dashboard limits are not NWS
product expiration rules. The messages and detailed discussion are never restored from saved HTML.

**When a message is past.** `nwsMessageEnds()` in `weather-core.js` reads time ranges such as “12-4PM today”
or “6PM-3AM” in Central time and takes the latest end in the message. “Today” counts from the earliest recent
bulletin with the same words, so a reissue after midnight does not restart it. `loadAFD()` reads at most six earlier
bulletins from the last 24 hours, one at a time, only when a message has a readable time, and keeps them for later
checks. The messages appear without waiting for that. Open-ended or unclear wording, or history that cannot settle
the day, leaves the message in place. The one exception is a window that had already ended when the current bulletin
was issued. Past messages do not lead or count at the top of either view. Both full lists show them last, under
“Earlier”, with the official wording. If every message is past, the message lead is hidden.

Missing, stale, malformed or unavailable messages change the heading to **NWS Local Forecast**, with a
reason and a link for the selected coordinates. Fallback text is the current official daily period,
or independently verified current hourly period; source issuance must be within 12 hours and check
age within one hour. Saved, expired and unverified forecasts supply no fallback text. Generated
advice is never labeled NWS Key Messages. Local active warnings remain above the regional outlook
and take precedence; the regional bullets keep their geographic qualifiers.

The lower **NWS Forecast Details** card retains short-term/synopsis reasoning without repeating the
hero bullets. It starts folded behind its own heading row; the heading and **Full discussion** link stay visible. Multi-paragraph details show the first paragraph with a native **Read more** / **Show less**
disclosure for the rest; single-paragraph details stay fully visible. An unchanged refresh preserves
the disclosure's open state and keyboard focus. NWS Key Messages and its fallback remain independent of native daily/hourly NBM quartiles.
The former optional P10/P90 threshold commentary has been removed; quartiles do not inherit those tail heuristics. Stable disclosures preserve keyboard focus and open state; unchanged live-status
text is not rewritten on unrelated feed checks.

Sources: [LSX AFD](https://forecast.weather.gov/product.php?site=LSX&issuedby=LSX&product=AFD&format=CI&version=1&glossary=1)
and [NWS Central Region AFD section guidance](https://www.weather.gov/media/directives/010_pdfs/pd01005003c102023curr.pdf).
The authentic recorded October 8 afternoon/evening issuances test carried-forward messages at
October 9 01:04 UTC. Tests never refresh or publish NBM data.

Run `node tools/nws-message-tests.js` and
`NODE_PATH=<test dependencies>/node_modules CHROMIUM_PATH=<chromium> node tools/nws-message-browser-tests.js`.
The aggregate check workflow includes the parser suite and Chromium/Firefox/WebKit browser coverage.
Hosted verification uses `tools/nws-preview-tests.js`, default TLS and exact checkout-byte hashes,
including both NBM datasets, receipts and the publication manifest. It runs after each push to `main`
against the live site, without extraction, publication or schedule changes. Its only credential is the
workflow's own read-only `GITHUB_TOKEN`, used to ask GitHub whether Cloudflare finished the deployment. A rate
limit, outage or dropped connection there is retried for up to four minutes; an access denial stops at once
with the reason (`tools/hosted-deploy.js`). Saved LSX and outside points also exercise actual live membership/alert lookups.
Controlled missing-section checks are reported separately from live weather; expired static NBM
guidance is accepted only when correctly withheld, without rewriting its timestamps.
On the custom domain, Cloudflare can insert its JS-detection bootstrap into HTML. Comparison accepts
only the two captured bootstrap templates immediately before `</body>`. Each occurrence of the ray
ID must match the response header, and the decimal timestamp must use canonical base64 encoding.
All remaining application bytes must match the release exactly. Unknown scripts or changes fail. Assets and
NBM files remain raw-byte comparisons. The browser receives the original response, including the
Cloudflare script. Recorded hosted captures and negative controls run in `tools/hosted-html-tests.js`.

## Seven-day station records

Each forecast row includes observed calendar-date record high/low temperatures below the optional
NBM model range. Station/POR attribution and check times appear in **Record source & dates**, with
all tied years and usable-date counts in the expanded day. Forecast lows are overnight; records
refer to the row’s calendar date. Missing dates remain unavailable without affecting NWS or NBM.

See [daily record semantics, verification and source limitations](docs/daily-records.md).

```bash
node tools/daily-record-tests.js
NODE_PATH=/tmp/lsx-browser-tests/node_modules CHROMIUM_PATH=/usr/bin/chromium \
  node tools/daily-record-browser-tests.js
```
