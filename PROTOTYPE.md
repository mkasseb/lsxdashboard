# LSX combined dashboard prototype

This local prototype starts from mkasseb/lsxdashboard at `cccfad928336d6a0205e72eade2b8923cc693af1`. It does not change the deployed dashboard.

## Explore the prototype

Open the separate **LSX-Prototype.html** file in a browser to try a fixed Lake St. Louis example. The file includes recorded September 30, 2026 observations and forecasts, synthetic test feeds, and a schematic radar loop. It does not fetch weather. Location search, live map layers and some supplementary feeds are unavailable in the demo. Its settings reset on reload. External links open real websites.

1. Choose **2 PM–7 PM**, select **5 PM** and then **Compare days**. Switch between precipitation, temperature and wind. Escape or the close button returns to the dashboard.
2. Try **Station details** or switch to Detailed under **View** to see the full observation panel.
3. Choose **Simulate warning** to inject a sample alert. Check the selected town point, end time, instructions and radar timestamp. **End simulation** skips the usual post-warning hold to return to your chosen view.

## Run the integrated version

From the extracted source folder, start the existing static app with `python3 -m http.server 8787 --bind 127.0.0.1` and visit [the prototype](http://localhost:8787/?prototype=1). This version uses the dashboard's actual feed loaders and maps. Its automatic storm layout depends on received alerts. It contains no demo alert controls. The included model files reflect the baseline commit and expire according to the normal source checks.

The query flag selects Essential on a fresh visit. A saved preference wins. Use **View → Essential → Save view** to switch. The ordinary route retains the original Detailed default.

## Implementation

- The Essential view keeps the station observation separate from the forecast headline. A six-hour strip requires contiguous periods and a fresh hourly feed. The second block appears when all twelve hours are available.
- Compare days pairs remaining hours today with the same Central clock hours tomorrow. It omits ambiguous and unmatched hours. Missing individual values display a dash. The selected hour follows metric changes. Forecast refreshes retain a still-valid choice.
- A covering warning closes the comparison and activates the existing storm layout. A single verified polygon warning keeps the NWS instructions and a compact coverage reminder. Ambiguous coverage, multiple warnings, and outages retain the longer status message.
- Saved views, the original full hourly forecasts and the warning decision logic remain in use.

## Checks

The new `node tools/day-planner-tests.js` uses the browser setup documented in README.md. It covers selection, station details, warning interruption, stale data, missing values and the Central spring clock change. Run `python3 tools/check.py` to verify local asset hashes and syntax.
