# Real building demo: CIAL Arrival Terminal rooftop solar plant

This is a **real, verifiable building with a real rooftop solar installation** — not a hypothetical example. Use it to test the app's "Compare with actual system" feature against genuine published numbers.

## The building
- **What**: International Arrival Terminal Block, Cochin International Airport (CIAL), Kerala, India
- **Where**: Nedumbassery, Kochi, Kerala — approx. `10.1524°N, 76.4018°E`
- **Significance**: Kerala's first grid-connected rooftop solar plant, and the pilot project that led CIAL to eventually become the world's first fully solar-powered airport in 2015

## The real solar plant (sourced facts)
| Detail | Value | Source |
|---|---|---|
| Capacity | 100 kWp | CIAL Infrastructures / Thapas Energy / ICAO Environmental Report 2016 |
| Panels | 400 × 250 Wp polycrystalline modules | Vikram Solar (EPC contractor) |
| Inverters | 5 × 20 kW string inverters (Refu-sol) | ICAO Environmental Report 2016 |
| Mounting | RCC rooftop, hot-dip galvanized structures | Thapas Energy |
| Commissioned | March–April 2013 | Multiple sources (CIAL, Down To Earth) |
| **Average daily generation** | **~400 units (kWh)/day** | CIAL Infrastructures Limited (esunsolar.in) — used to run the terminal's rooftop AC plant |

From that published daily average:
- **Monthly generation ≈ 400 × 30 ≈ 12,000 kWh/month**
- **Annual generation ≈ 400 × 365 ≈ 146,000 kWh/year**
- **Specific yield ≈ 1,460 kWh/kWp/year** — right in the expected range for coastal Kerala (typically 1,400–1,600 kWh/kWp/year)

## About the KML footprint

`demo-real-building-CIAL.kml` is an **approximate rectangle (~1,000 m²)**, sized to roughly match a 400-panel, 100 kWp installation at typical rooftop packing density — it is *not* traced from survey or satellite imagery of the actual terminal roof. The location (coordinates) is real and correct; the exact polygon shape is a stand-in.

**To get the real outline:** open Google Earth at `10.1524°N, 76.4018°E`, find the arrival terminal roof, and trace it yourself with the Polygon tool — then replace this KML with your traced one for a precise comparison.

## How to run the comparison

1. Upload `demo-real-building-CIAL.kml` (or your own traced version of the same roof).
2. Set panel spec to match the real plant for a fair comparison: **Panel wattage = 250 W**, **Panel size ≈ 1.61 m²** (typical for a 250Wp polycrystalline module of that era).
3. Click **Run estimate** once to see the model's own prediction.
4. Fill in **Compare with actual system**:
   - Actual panels installed: `400`
   - Actual annual generation (kWh): `146000`
5. Click **Run estimate** again — the comparison card shows the model vs. the real, published performance of this actual airport building.

## Sources
- CIAL Infrastructures Limited, project page (esunsolar.in)
- Thapas Energy, CIAL project listing
- ICAO Environmental Report 2016, Chapter 4 (Cochin International Airport case study)
- Down To Earth, "Cochin Airport: Powered by the sun"
