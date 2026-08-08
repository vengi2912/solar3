/* ---------------------------------------------------------------
   Rooftop Solar Estimator
   - Parses a KML building footprint
   - Computes usable roof area and panel count
   - Pulls long-term-average solar irradiance & temperature from
     the free NASA POWER climatology API (no key required)
   - Estimates daily/monthly/annual energy yield and system cost
   ------------------------------------------------------------- */

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DAYS_IN_MONTH = [31,28,31,30,31,30,31,31,30,31,30,31];

// Safe number formatter — never throws, shows "—" for non-finite values
function fmt(n, d=1){
  return Number.isFinite(n) ? n.toFixed(d) : "—";
}
function fmtInt(n){
  return Number.isFinite(n) ? Math.round(n).toLocaleString() : "—";
}

let state = {
  footprintAreaM2: null,
  polygons: [],
  climatology: null,
  results: null,
};

let map, footprintLayer;

function initMap(){
  map = L.map('map', {zoomControl:true, attributionControl:false}).setView([20,0], 2);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:21}).addTo(map);
}
initMap();

// ---------- KML parsing ----------
function parseKML(text){
  const xml = new DOMParser().parseFromString(text, "text/xml");
  if (xml.getElementsByTagName("parsererror").length > 0){
    throw new Error("This file isn't valid KML/XML (it may be corrupted or not actually a KML file)");
  }
  const coordEls = xml.getElementsByTagName("coordinates");
  const polygons = [];
  for (const el of coordEls){
    const raw = el.textContent.trim();
    if (!raw) continue;
    const pts = raw.split(/\s+/).map(triplet => {
      const [lon, lat] = triplet.split(",").map(Number);
      return [lon, lat];
    }).filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (pts.length >= 3) polygons.push(pts);
  }
  return polygons;
}

// Equirectangular projection centered on the polygon, then shoelace area (m^2)
function polygonAreaM2(pts){
  const lat0 = pts.reduce((s,p)=>s+p[1],0)/pts.length;
  const R = 6371000;
  const toXY = ([lon,lat]) => {
    const x = (lon - pts[0][0]) * Math.PI/180 * R * Math.cos(lat0*Math.PI/180);
    const y = (lat - lat0) * Math.PI/180 * R;
    return [x,y];
  };
  const xy = pts.map(toXY);
  let area = 0;
  for (let i=0;i<xy.length;i++){
    const [x1,y1] = xy[i];
    const [x2,y2] = xy[(i+1)%xy.length];
    area += x1*y2 - x2*y1;
  }
  return Math.abs(area/2);
}

function polygonToLatLngs(pts){
  return pts.map(([lon,lat]) => [lat,lon]);
}

// Reads a .kml (plain XML) or .kmz (zipped KML) file and returns the raw KML text.
async function readKmlOrKmzText(file){
  const name = file.name.toLowerCase();
  const isKmz = name.endsWith('.kmz') ||
    file.type === 'application/vnd.google-earth.kmz';

  if (!isKmz){
    return await file.text();
  }

  if (typeof JSZip === 'undefined'){
    throw new Error("KMZ support library failed to load — check your internet connection and reload the page");
  }
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const kmlEntryName = Object.keys(zip.files).find(n => n.toLowerCase().endsWith('.kml'));
  if (!kmlEntryName){
    throw new Error("This .kmz file doesn't contain a .kml document inside it");
  }
  return await zip.files[kmlEntryName].async('string');
}

document.getElementById('kmlFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  const hintEl = document.getElementById('kmlHint');
  if (!file) return;

  hintEl.textContent = "Reading " + file.name + "…";
  hintEl.style.color = "";

  try{
    const text = await readKmlOrKmzText(file);
    const polygons = parseKML(text);

    if (polygons.length === 0){
      hintEl.textContent = "No polygon/shape found in " + file.name + " — in Google Earth, use the Polygon (not Placemark/Point) tool to outline the roof, then Save Place As → KML or KMZ.";
      hintEl.style.color = "#E8654B";
      return;
    }

    state.polygons = polygons;
    const totalArea = polygons.reduce((s,p)=>s+polygonAreaM2(p),0);
    state.footprintAreaM2 = totalArea;

    document.getElementById('areaReadout').textContent =
      `Footprint area — ${totalArea.toFixed(1)} m² (${(totalArea*10.764).toFixed(0)} sq ft) across ${polygons.length} polygon(s)`;

    if (footprintLayer) map.removeLayer(footprintLayer);
    footprintLayer = L.layerGroup(polygons.map(p => L.polygon(polygonToLatLngs(p), {color:'#E8A33D', weight:2, fillColor:'#3FB8AF', fillOpacity:0.25})));
    footprintLayer.addTo(map);
    const bounds = footprintLayer.getBounds();
    map.fitBounds(bounds, {padding:[20,20]});

    // Autofill lat/lon from footprint centroid — always overwrite, so the KML is the source of truth
    const center = bounds.getCenter();
    document.getElementById('lat').value = center.lat.toFixed(6);
    document.getElementById('lon').value = center.lng.toFixed(6);
    hintEl.style.color = "#3FB8AF";
    hintEl.textContent = `✓ Lat/long auto-filled from ${file.name}: ${center.lat.toFixed(6)}, ${center.lng.toFixed(6)}`;

    checkReady();
  }catch(err){
    hintEl.style.color = "#E8654B";
    hintEl.textContent = "Couldn't read " + file.name + ": " + err.message;
  }
});

['lat','lon'].forEach(id => document.getElementById(id).addEventListener('input', checkReady));

function checkReady(){
  const lat = document.getElementById('lat').value;
  const lon = document.getElementById('lon').value;
  const ready = lat !== "" && lon !== "" && state.footprintAreaM2;
  document.getElementById('runBtn').disabled = !ready;
}

document.getElementById('packing').addEventListener('input', e => {
  document.getElementById('packingVal').textContent = Math.round(e.target.value*100) + "%";
});
document.getElementById('prBase').addEventListener('input', e => {
  document.getElementById('prVal').textContent = Math.round(e.target.value*100) + "%";
});

// ---------- Multi-source climate data fetch (with automatic fallback) ----------
// Tries NASA POWER first, falls back to Open-Meteo, then PVGIS (JRC) —
// all free, keyless, public APIs. Whichever responds with valid data wins.

function monthlyIsValid(monthly){
  return Array.isArray(monthly) && monthly.length === 12 &&
    monthly.every(m => Number.isFinite(m.ghi) && Number.isFinite(m.temp) && m.ghi > 0);
}

async function fetchFromNASAPower(lat, lon){
  const url = `https://power.larc.nasa.gov/api/temporal/climatology/point?parameters=ALLSKY_SFC_SW_DWN,T2M&community=RE&longitude=${lon}&latitude=${lat}&format=JSON`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("NASA POWER HTTP " + res.status);
  const json = await res.json();
  const params = json && json.properties && json.properties.parameter;
  if (!params || !params.ALLSKY_SFC_SW_DWN || !params.T2M) throw new Error("NASA POWER returned an unexpected response shape");
  const ghi = params.ALLSKY_SFC_SW_DWN, temp = params.T2M;
  const monthly = MONTHS.map((m, i) => {
    const key = String(i+1).padStart(2,"0");
    return { month: m, ghi: ghi[key], temp: temp[key] };
  });
  if (!monthlyIsValid(monthly)) throw new Error("NASA POWER data incomplete for this location");
  return { monthly, source: "NASA POWER (multi-year climatology)" };
}

async function fetchFromOpenMeteo(lat, lon){
  const endYear = 2025, startYear = 2016; // ~10-year historical window
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${startYear}-01-01&end_date=${endYear}-12-31&daily=shortwave_radiation_sum,temperature_2m_mean&timezone=auto`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Open-Meteo HTTP " + res.status);
  const json = await res.json();
  const daily = json && json.daily;
  if (!daily || !daily.time || !daily.shortwave_radiation_sum) throw new Error("Open-Meteo returned an unexpected response shape");

  const sums = Array.from({length:12}, ()=>({ghiTotal:0, tempTotal:0, count:0}));
  daily.time.forEach((dateStr, i) => {
    const monthIdx = parseInt(dateStr.slice(5,7), 10) - 1;
    const radMJ = daily.shortwave_radiation_sum[i];   // MJ/m²/day
    const t = daily.temperature_2m_mean[i];            // °C
    if (Number.isFinite(radMJ) && Number.isFinite(t) && monthIdx >= 0 && monthIdx < 12){
      sums[monthIdx].ghiTotal += radMJ / 3.6; // MJ/m2 -> kWh/m2
      sums[monthIdx].tempTotal += t;
      sums[monthIdx].count++;
    }
  });
  const monthly = MONTHS.map((m, i) => ({
    month: m,
    ghi: sums[i].count ? sums[i].ghiTotal / sums[i].count : NaN,
    temp: sums[i].count ? sums[i].tempTotal / sums[i].count : NaN,
  }));
  if (!monthlyIsValid(monthly)) throw new Error("Open-Meteo data incomplete for this location");
  return { monthly, source: `Open-Meteo (${startYear}–${endYear} daily archive average)` };
}

async function fetchFromPVGIS(lat, lon){
  // JRC PVGIS "solar atlas" — monthly average daily irradiation on a horizontal surface.
  // Covers roughly 60°S–60°N. No temperature data, so T2M-style default (25°C) is used.
  const url = `https://re.jrc.ec.europa.eu/api/v5_2/MRcalc?lat=${lat}&lon=${lon}&horirrad=1&outputformat=json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("PVGIS HTTP " + res.status);
  const json = await res.json();
  const rows = json && json.outputs && json.outputs.monthly;
  if (!Array.isArray(rows) || rows.length === 0) throw new Error("PVGIS returned an unexpected response shape");
  // Average each calendar month across all available years in the response
  const sums = Array.from({length:12}, ()=>({total:0, count:0}));
  rows.forEach(r => {
    const idx = (r.month|0) - 1;
    const val = r["H(h)_m"]; // MJ/m2/day average for that month
    if (idx >= 0 && idx < 12 && Number.isFinite(val)){
      sums[idx].total += val / 3.6; // MJ/m2 -> kWh/m2
      sums[idx].count++;
    }
  });
  const monthly = MONTHS.map((m, i) => ({
    month: m,
    ghi: sums[i].count ? sums[i].total / sums[i].count : NaN,
    temp: 25, // PVGIS MRcalc doesn't return temperature; use a neutral default
  }));
  if (!monthlyIsValid(monthly)) throw new Error("PVGIS data incomplete for this location");
  return { monthly, source: "PVGIS solar atlas (JRC, monthly avg, temp. defaulted to 25°C)" };
}

async function fetchClimatology(lat, lon){
  const attempts = [
    ["NASA POWER", fetchFromNASAPower],
    ["Open-Meteo", fetchFromOpenMeteo],
    ["PVGIS", fetchFromPVGIS],
  ];
  const errors = [];
  for (const [name, fn] of attempts){
    try{
      return await fn(lat, lon);
    }catch(err){
      errors.push(`${name}: ${err.message}`);
    }
  }
  throw new Error("All climate data sources failed — " + errors.join(" | "));
}

// ---------- Core computation ----------
function computeResults(areaM2, monthlyClimatology, dataSource, params){
  const { panelW, panelArea, packing, prBase, costPerWatt, tariff } = params;
  const usableArea = areaM2 * packing;
  const numPanels = Math.floor(usableArea / panelArea);
  const capacityKW = numPanels * panelW / 1000;

  const tempCoeff = -0.0035; // per °C, typical crystalline silicon
  const rows = monthlyClimatology.map((m, i) => {
    const cellTemp = m.temp + 20; // rough NOCT-based estimate above ambient
    const tempFactor = 1 + tempCoeff * (cellTemp - 25);
    const pr = Math.max(0.4, prBase * tempFactor);
    const dailyKWh = capacityKW * m.ghi * pr;
    const monthlyKWh = dailyKWh * DAYS_IN_MONTH[i];
    return { month: m.month, ghi: m.ghi, temp: m.temp, pr, dailyKWh, monthlyKWh };
  });

  const annualKWh = rows.reduce((s,r)=>s+r.monthlyKWh, 0);
  const avgDailyKWh = annualKWh / 365;
  const avgMonthlyKWh = annualKWh / 12;
  const systemCost = capacityKW * 1000 * costPerWatt;
  const annualSavings = annualKWh * tariff;
  const paybackYears = annualSavings > 0 ? systemCost / annualSavings : null;

  const avgPeakSunHours = monthlyClimatology.reduce((s,m)=>s+m.ghi,0) / monthlyClimatology.length;
  const best = rows.reduce((a,b)=> b.monthlyKWh > a.monthlyKWh ? b : a);
  const worst = rows.reduce((a,b)=> b.monthlyKWh < a.monthlyKWh ? b : a);

  // Environmental impact (typical grid-average factors, adjustable at the source)
  const gridEmissionFactor = 0.71; // kg CO2 per kWh, global grid average ballpark
  const co2AvoidedKg = annualKWh * gridEmissionFactor;
  const treesEquivalent = co2AvoidedKg / 21; // ~21 kg CO2 absorbed per mature tree per year
  const carKmOffset = co2AvoidedKg / 0.12; // ~0.12 kg CO2 per km for an average passenger car

  return { usableArea, numPanels, capacityKW, rows, annualKWh, avgDailyKWh, avgMonthlyKWh,
    systemCost, annualSavings, paybackYears, avgPeakSunHours, best, worst,
    co2AvoidedKg, treesEquivalent, carKmOffset, dataSource, params };
}

// ---------- Rendering ----------
let monthlyChart, climateChart;

function renderResults(r){
  document.getElementById('results-panel').hidden = false;

  document.getElementById('hAnnual').textContent = fmtInt(r.annualKWh) + " kWh / year";
  document.getElementById('hAnnualSub').textContent =
    `${fmt(r.capacityKW,2)} kW system · ${r.numPanels} panels · ${fmt(r.avgDailyKWh,1)} kWh/day average · data: ${r.dataSource}`;

  document.getElementById('mPanels').textContent = r.numPanels.toLocaleString();
  document.getElementById('mCapacity').textContent = fmt(r.capacityKW,2) + " kW";
  document.getElementById('mUsable').textContent = fmt(r.usableArea,0) + " m²";

  document.getElementById('mDaily').textContent = fmt(r.avgDailyKWh,1) + " kWh";
  document.getElementById('mMonthly').textContent = fmtInt(r.avgMonthlyKWh) + " kWh";
  document.getElementById('mPeakSun').textContent = fmt(r.avgPeakSunHours,2) + " hrs";
  document.getElementById('mBest').textContent = `${r.best.month} · ${fmtInt(r.best.monthlyKWh)} kWh`;
  document.getElementById('mWorst').textContent = `${r.worst.month} · ${fmtInt(r.worst.monthlyKWh)} kWh`;

  document.getElementById('mCost').textContent = "$" + fmtInt(r.systemCost);
  document.getElementById('mSavings').textContent = "$" + fmtInt(r.annualSavings);
  document.getElementById('mPayback').textContent = r.paybackYears ? fmt(r.paybackYears,1) + " yrs" : "—";

  document.getElementById('mCO2').textContent = fmtInt(r.co2AvoidedKg) + " kg";
  document.getElementById('mTrees').textContent = "≈ " + fmtInt(r.treesEquivalent);
  document.getElementById('mCar').textContent = fmtInt(r.carKmOffset) + " km";

  const ctx1 = document.getElementById('monthlyChart');
  if (monthlyChart) monthlyChart.destroy();
  monthlyChart = new Chart(ctx1, {
    type:'bar',
    data:{
      labels: r.rows.map(x=>x.month),
      datasets:[{ label:'Energy (kWh)', data:r.rows.map(x=>Math.round(x.monthlyKWh)), backgroundColor:'#E8A33D', borderRadius:4 }]
    },
    options:{ plugins:{legend:{display:false}}, scales:{ x:{ticks:{color:'#8A97AC'}, grid:{color:'#233047'}}, y:{ticks:{color:'#8A97AC'}, grid:{color:'#233047'}} } }
  });

  const ctx2 = document.getElementById('climateChart');
  if (climateChart) climateChart.destroy();
  climateChart = new Chart(ctx2, {
    data:{
      labels: r.rows.map(x=>x.month),
      datasets:[
        { type:'bar', label:'Irradiance (kWh/m²/day)', data:r.rows.map(x=>x.ghi), backgroundColor:'#3FB8AF', borderRadius:4, yAxisID:'y' },
        { type:'line', label:'Avg. temp (°C)', data:r.rows.map(x=>x.temp), borderColor:'#E8654B', backgroundColor:'#E8654B', yAxisID:'y1', tension:0.3 }
      ]
    },
    options:{
      plugins:{legend:{labels:{color:'#EAF0F6'}}},
      scales:{
        x:{ticks:{color:'#8A97AC'}, grid:{color:'#233047'}},
        y:{position:'left', ticks:{color:'#8A97AC'}, grid:{color:'#233047'}},
        y1:{position:'right', ticks:{color:'#8A97AC'}, grid:{display:false}}
      }
    }
  });

  const table = document.getElementById('monthlyTable');
  table.innerHTML = `<tr><th>Month</th><th>Irradiance (kWh/m²/day)</th><th>Avg temp (°C)</th><th>PR</th><th>Daily (kWh)</th><th>Monthly (kWh)</th></tr>` +
    r.rows.map(x => `<tr><td>${x.month}</td><td>${fmt(x.ghi,2)}</td><td>${fmt(x.temp,1)}</td><td>${Number.isFinite(x.pr)?(x.pr*100).toFixed(0):"—"}%</td><td>${fmt(x.dailyKWh,1)}</td><td>${fmtInt(x.monthlyKWh)}</td></tr>`).join("");

  document.getElementById('disclaimer').textContent =
    `Estimate based on ${r.dataSource}. Assumes ${(r.params.packing*100).toFixed(0)}% of the footprint usable for panels, ${r.params.panelW}W / ${r.params.panelArea}m² panels, and a ${(r.params.prBase*100).toFixed(0)}% base performance ratio adjusted for ambient temperature. Costs are user-supplied planning estimates, not a quote.`;
}

// ---------- Run ----------
document.getElementById('runBtn').addEventListener('click', async () => {
  const statusEl = document.getElementById('statusMsg');
  const btn = document.getElementById('runBtn');
  btn.disabled = true;
  statusEl.textContent = "Fetching solar irradiance & temperature data (NASA POWER → Open-Meteo → PVGIS fallback chain)…";

  const lat = parseFloat(document.getElementById('lat').value);
  const lon = parseFloat(document.getElementById('lon').value);
  const params = {
    panelW: parseFloat(document.getElementById('panelW').value),
    panelArea: parseFloat(document.getElementById('panelArea').value),
    packing: parseFloat(document.getElementById('packing').value),
    prBase: parseFloat(document.getElementById('prBase').value),
    costPerWatt: parseFloat(document.getElementById('costPerWatt').value),
    tariff: parseFloat(document.getElementById('tariff').value),
  };
  const actualPanelsVal = parseFloat(document.getElementById('actualPanels').value);
  const actualAnnualVal = parseFloat(document.getElementById('actualAnnualKWh').value);

  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !state.footprintAreaM2){
    statusEl.textContent = "Missing latitude/longitude or footprint area — please check your inputs.";
    btn.disabled = false;
    return;
  }

  try{
    const clim = await fetchClimatology(lat, lon);
    state.climatology = clim;
    const results = computeResults(state.footprintAreaM2, clim.monthly, clim.source, params);
    state.results = results;
    renderResults(results);
    renderComparison(results, actualPanelsVal, actualAnnualVal, params.panelW);
    statusEl.textContent = `Done — data source: ${clim.source}. Scroll down for the full breakdown and report download.`;
  }catch(err){
    statusEl.textContent = "Error: " + err.message + ". If this keeps happening, your network may be blocking these APIs — try a different network or check your browser's site settings.";
  }finally{
    btn.disabled = false;
  }
});

function renderComparison(r, actualPanels, actualAnnualKWh, panelW){
  const card = document.getElementById('compareCard');
  if (!actualPanels || actualPanels <= 0){ card.hidden = true; return; }
  card.hidden = false;

  const actualCapKW = actualPanels * panelW / 1000;
  const estYield = r.capacityKW > 0 ? r.annualKWh / r.capacityKW : NaN;
  const actYield = (actualAnnualKWh > 0 && actualCapKW > 0) ? actualAnnualKWh / actualCapKW : null;

  document.getElementById('cEstPanels').textContent = r.numPanels.toLocaleString();
  document.getElementById('cEstCap').textContent = fmt(r.capacityKW,2);
  document.getElementById('cEstAnnual').textContent = fmtInt(r.annualKWh);
  document.getElementById('cEstYield').textContent = fmt(estYield,0);

  document.getElementById('cActPanels').textContent = actualPanels.toLocaleString();
  document.getElementById('cActCap').textContent = fmt(actualCapKW,2);
  document.getElementById('cActAnnual').textContent = actualAnnualKWh > 0 ? fmtInt(actualAnnualKWh) : "—";
  document.getElementById('cActYield').textContent = actYield ? fmt(actYield,0) : "—";

  const panelDiffPct = ((r.numPanels - actualPanels) / actualPanels * 100);
  let msg = `The model's panel-count estimate is ${fmt(Math.abs(panelDiffPct),0)}% ${panelDiffPct >= 0 ? "higher" : "lower"} than the actual installed count — real installations usually leave extra margin for walkways, shading, vents, and mounting-frame setbacks that a flat-footprint model doesn't see.`;
  if (actYield && Number.isFinite(estYield)){
    const yieldDiffPct = ((estYield - actYield) / actYield * 100);
    msg += ` Specific yield: model predicts ${fmt(estYield,0)} kWh/kWp/yr vs ${fmt(actYield,0)} kWh/kWp/yr actual (${yieldDiffPct >= 0 ? "+" : ""}${fmt(yieldDiffPct,0)}%) — differences come from real-world shading, orientation/tilt, panel degradation, inverter downtime, and the specific weather of the monitored year vs. the long-term climate average used here.`;
  }
  document.getElementById('compareDelta').textContent = msg;
}

// ---------- Exports ----------
document.getElementById('downloadCsv').addEventListener('click', () => {
  const r = state.results;
  if (!r) return;
  let csv = "Month,Irradiance (kWh/m2/day),Avg Temp (C),Performance Ratio,Daily Energy (kWh),Monthly Energy (kWh)\n";
  r.rows.forEach(x => {
    csv += `${x.month},${fmt(x.ghi,3)},${fmt(x.temp,2)},${Number.isFinite(x.pr)?x.pr.toFixed(3):""},${fmt(x.dailyKWh,2)},${fmt(x.monthlyKWh,1)}\n`;
  });
  csv += `\nData source,${r.dataSource}\nFootprint area (m2),${fmt(state.footprintAreaM2,1)}\nUsable area (m2),${fmt(r.usableArea,1)}\nPanel count,${r.numPanels}\nSystem capacity (kW),${fmt(r.capacityKW,2)}\nAnnual energy (kWh),${fmt(r.annualKWh,0)}\nEstimated system cost ($),${fmt(r.systemCost,0)}\nSimple payback (years),${r.paybackYears ? fmt(r.paybackYears,1) : "n/a"}\n`;
  const blob = new Blob([csv], {type:'text/csv'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = "solar_estimate_monthly.csv";
  a.click();
});

document.getElementById('downloadPdf').addEventListener('click', () => {
  const r = state.results;
  if (!r) return;
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();
  const lat = document.getElementById('lat').value, lon = document.getElementById('lon').value;
  let y = 18;
  doc.setFontSize(16); doc.text("Rooftop Solar Feasibility Report", 14, y); y+=8;
  doc.setFontSize(10); doc.text(`Site: ${lat}, ${lon}`, 14, y); y+=6;
  doc.text(`Generated: ${new Date().toLocaleString()}`, 14, y); y+=10;

  doc.setFontSize(12); doc.text("Roof & System", 14, y); y+=7;
  doc.setFontSize(10);
  const lines = [
    `Footprint area: ${fmt(state.footprintAreaM2,1)} m²`,
    `Usable roof area (${(r.params.packing*100).toFixed(0)}%): ${fmt(r.usableArea,1)} m²`,
    `Panel spec: ${r.params.panelW} W, ${r.params.panelArea} m² each`,
    `Panels installable: ${r.numPanels}`,
    `System capacity: ${fmt(r.capacityKW,2)} kW`,
  ];
  lines.forEach(l => { doc.text(l, 14, y); y+=6; });
  y+=4;

  doc.setFontSize(12); doc.text("Energy Yield", 14, y); y+=7;
  doc.setFontSize(9); doc.text(`Data source: ${r.dataSource}`, 14, y); y+=6;
  doc.setFontSize(10);
  doc.text(`Average daily output: ${fmt(r.avgDailyKWh,1)} kWh/day`, 14, y); y+=6;
  doc.text(`Annual output: ${fmtInt(r.annualKWh)} kWh/year`, 14, y); y+=8;

  doc.setFontSize(9);
  doc.text("Month   GHI(kWh/m2/d)  Temp(C)  PR    Daily(kWh)  Monthly(kWh)", 14, y); y+=5;
  r.rows.forEach(x=>{
    doc.text(`${x.month.padEnd(7)} ${fmt(x.ghi,2).padStart(10)}   ${fmt(x.temp,1).padStart(6)}  ${(Number.isFinite(x.pr)?(x.pr*100).toFixed(0):"—").padStart(3)}%  ${fmt(x.dailyKWh,1).padStart(9)}   ${fmtInt(x.monthlyKWh).padStart(8)}`, 14, y);
    y+=5;
  });
  y+=6;

  doc.setFontSize(12); doc.text("Cost Estimate", 14, y); y+=7;
  doc.setFontSize(10);
  doc.text(`Installed cost: $${r.params.costPerWatt.toFixed(2)}/W  →  Total: $${fmtInt(r.systemCost)}`, 14, y); y+=6;
  doc.text(`Electricity tariff: $${r.params.tariff.toFixed(2)}/kWh  →  Annual savings: $${fmtInt(r.annualSavings)}`, 14, y); y+=6;
  doc.text(`Simple payback: ${r.paybackYears ? fmt(r.paybackYears,1)+" years" : "n/a"}`, 14, y); y+=10;

  doc.setFontSize(12); doc.text("Environmental Impact", 14, y); y+=7;
  doc.setFontSize(10);
  doc.text(`CO2 avoided: ${fmtInt(r.co2AvoidedKg)} kg/year  (~${fmtInt(r.treesEquivalent)} trees, ~${fmtInt(r.carKmOffset)} car-km)`, 14, y); y+=6;
  doc.text(`Best month: ${r.best.month} (${fmtInt(r.best.monthlyKWh)} kWh)   Weakest month: ${r.worst.month} (${fmtInt(r.worst.monthlyKWh)} kWh)`, 14, y); y+=10;

  doc.setFontSize(8);
  doc.text(`Data source: ${r.dataSource}. All figures are free, public, keyless APIs.`, 14, y); y+=4;
  doc.text("Panel count and yield are engineering estimates from a 2D footprint; verify with a site survey", 14, y); y+=4;
  doc.text("and a licensed installer before purchase. Costs are planning-level, not a quote.", 14, y);

  doc.save("solar_feasibility_report.pdf");
});
