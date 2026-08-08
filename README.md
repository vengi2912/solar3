# Rooftop Solar Estimator

A free, static web app that takes a **building footprint (KML, from Google Earth)** and a **latitude/longitude**, and estimates:

- how many solar panels fit on the roof
- daily / monthly / annual energy production (kWh)
- system cost and simple payback period
- a downloadable PDF report and CSV of monthly data

It runs entirely in the browser — no backend, no API keys, no build step. All solar irradiance and temperature data comes from **NASA POWER**, a free public climate API.

## How it works

1. **Get a footprint from Google Earth**
   - Open Google Earth (web or desktop) → find the building → use the Polygon tool to trace the roof outline.
   - Right-click the shape → *Save Place As* → save as `.kml`.
2. **Open the app** (`index.html`) in a browser, or the hosted GitHub Pages link once deployed.
3. Enter the building's **latitude/longitude** (auto-filled from the KML centroid if left blank) and upload the **KML file**. The footprint is drawn on the map and its area computed.
4. Adjust panel spec, usable-roof %, performance ratio, and cost assumptions if needed (sensible defaults are pre-filled).
5. Click **Run estimate**. The app calls the NASA POWER climatology endpoint for that exact lat/lon (falling back to Open-Meteo, then PVGIS, automatically if it's unreachable — see below), computes monthly and annual yield, and renders charts, a data table, and a meter-style summary.
6. Download a **PDF report** or **CSV** for sharing.

## Data source & reliability

The app pulls solar irradiance and temperature from **three free, keyless public APIs, tried in order** — if one is unavailable (rate-limited, blocked by a network/firewall, or temporarily down), it automatically falls back to the next:

1. **NASA POWER** — `power.larc.nasa.gov`, multi-year (typically 1984–present) climatological monthly averages
2. **Open-Meteo** — `archive-api.open-meteo.com`, 10 years of daily historical data (2016–2025), aggregated into monthly averages client-side
3. **PVGIS (JRC solar atlas)** — `re.jrc.ec.europa.eu`, Europe's public solar radiation database, which also covers Africa, Asia, and the Americas roughly between 60°S–60°N (temperature isn't provided by this source, so a neutral 25°C default is used only as a last resort)

Whichever source responds with valid data is used, and the app tells you which one it was (shown under the results headline and in the PDF/CSV export). If **all three** fail — e.g. you're on a network that blocks outbound API calls entirely — the app shows a clear error instead of silently producing blank/NaN results.

## Latitude & longitude from KML

Uploading a KML **or KMZ** always auto-fills the latitude/longitude fields from the footprint's centroid — you don't need to type coordinates separately when you already have a footprint file. You can still edit them manually afterward if you want to nudge the exact point used for the climate lookup.

**KMZ support**: Google Earth often saves rooftop traces as `.kmz` (a zipped `.kml`) rather than plain `.kml`. The app detects and unzips `.kmz` files automatically (via JSZip, loaded from a CDN) before parsing — no manual unzipping needed. `sample-footprint.kmz` is included so you can test this directly.

If a KML/KMZ upload doesn't produce coordinates, the app now shows a specific reason instead of failing silently — e.g. "no polygon found" (you may have used a Point/Placemark pin instead of the Polygon tool) or a file-read error (e.g. a corrupted download).

## Comparing against a real/actual installed system

If the roof already has solar (or you want to sanity-check the model before trusting it), fill in **"Compare with actual system"** in the input panel:

- Actual panels installed
- Actual annual generation (kWh) — from a monitored year, inverter app, or utility bills

Re-run the estimate and a comparison card appears showing the model's prediction side-by-side with the real numbers, plus a plain-language note on why they typically differ (setbacks, shading, orientation, degradation, weather-year variance).

**No real building handy?** Two demo options are included:
- `demo-existing-solar.kml` + `demo-actual-system.md` — an illustrative, representative example (not a specific verified building)
- `demo-real-building-CIAL.kml` + `demo-real-building-CIAL.md` — a **real building**: the Cochin International Airport arrival-terminal rooftop, Kerala's first grid-connected rooftop solar plant (2013), with real sourced specs (100 kWp, 400×250Wp panels) and a real published average daily generation figure

## Methodology / assumptions

| Step | Method |
|---|---|
| Footprint area | KML polygon reprojected to local meters (equirectangular approximation) and measured with the shoelace formula |
| Usable roof area | `footprint area × usable-roof factor` (default 65%, accounts for setbacks, walkways, vents, orientation losses) |
| Panel count | `floor(usable area ÷ panel area)` — default panel: 550 W, 2.58 m² |
| System capacity | `panels × panel wattage` |
| Solar resource | NASA POWER `ALLSKY_SFC_SW_DWN` (kWh/m²/day) monthly **climatology** — an average over the entire multi-year satellite/reanalysis record available for that point (typically 1984–present) |
| Temperature derate | Ambient temperature (NASA POWER `T2M`) is used to estimate cell temperature and apply a −0.35%/°C crystalline-silicon temperature coefficient on top of a configurable base performance ratio (default 78%, covering inverter, wiring, and soiling losses) |
| Energy yield | `capacity (kW) × daily irradiance (kWh/m²) × performance ratio`, summed by month/year |
| Cost | User-supplied $/W installed cost (industry ballpark default: $0.80/W) × capacity in watts |
| Payback | `system cost ÷ (annual kWh × electricity tariff)` |

This is a **planning-level engineering estimate**, not a substitute for a site survey, shading analysis, or a quote from a licensed installer. It assumes a flat, fully sun-exposed, south/equator-facing roof; it does not model shading, roof pitch, azimuth, or obstructions from the KML geometry alone.

## Data source

- **NASA POWER** (`power.larc.nasa.gov`) — free, public, no API key required, no rate-limit key needed for reasonable use. This app calls the `temporal/climatology/point` endpoint, which returns long-term monthly averages of solar irradiance and temperature for any latitude/longitude on Earth.

## Running locally

No install needed — it's plain HTML/CSS/JS:

```bash
# from the project folder
python3 -m http.server 8000
# then open http://localhost:8000
```

Or just open `index.html` directly in a browser (the NASA POWER API supports CORS, so it works without a server too, though some browsers restrict local file `fetch` — a local server is safest).

## Deploying to GitHub Pages

```bash
git init
git add .
git commit -m "Rooftop solar estimator"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

Then in the repo: **Settings → Pages → Source → Deploy from branch → main / (root)**. Your app will be live at:

```
https://<your-username>.github.io/<your-repo>/
```

## Project structure

```
solar-estimator/
├── index.html                     # page structure & inputs
├── style.css                      # dashboard styling
├── app.js                         # KML/KMZ parsing, multi-source climate fetch, energy/cost model, comparison, charts, PDF/CSV export
├── sample-footprint.kml           # basic test footprint (plain KML)
├── sample-footprint.kmz           # same footprint, zipped (tests KMZ auto-unzip support)
├── demo-existing-solar.kml        # illustrative demo footprint
├── demo-actual-system.md          # illustrative actual-installation figures
├── demo-real-building-CIAL.kml    # REAL building: CIAL airport rooftop solar (approximate footprint, real location)
├── demo-real-building-CIAL.md     # sourced real specs & generation data for the CIAL plant
└── README.md
```

## Customizing

- Change default panel wattage/size in `index.html` (`#panelW`, `#panelArea`) to match a specific panel datasheet.
- Adjust the temperature coefficient or base performance ratio in `app.js` (`computeResults`) for a specific panel technology (thin-film, bifacial, etc.).
- Swap the tariff/cost-per-watt defaults for your local currency and market.
