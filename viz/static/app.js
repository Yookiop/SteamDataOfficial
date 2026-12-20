/* =====================================================================
 * Steam-games visualisatie (viz/) - Backgrounds-stijl
 * ---------------------------------------------------------------------
 * - Leest data/games.csv (via fetch -> lokale server).
 * - TWEE GEANIMEERDE grafieken, elk met eigen Play/Restart/Duration en
 *   eigen MP4-export (`anims`, `makeAnim`, `bindAnimControls`):
 *   (1) Tijdlijn: "Amount of Steam games over time" - cumulatief aantal
 *       games (appids) tot elke releasedatum. Elke tick verschuift de
 *       tijdcursor en voegt de releases t/m die datum toe aan de lijn
 *       (tijdsverloop simulatie). De y-as schaalt DYNAMISCH mee met de
 *       teller in GROVE stappen (0..1000 → 10.000 → 50.000 → 150.000 →
 *       ...; `Y_STEPS`/`yCeil`) i.p.v. meteen 0..130.000.
 *   (2) Per jaar: "Games released per year" - één kolom per releasejaar
 *       met het totaal van dat jaar; de kolommen komen jaar na jaar
 *       tevoorschijn en de y-as zoomt VLOEIEND mee (`YEAR_Y_STEPS`/
 *       `yearYCeil` - fijnere stappen dan de tijdlijn, zodat de kolommen
 *       altijd een groot deel van de hoogte vullen). Het lopende jaar
 *       groeit mee met de cursor (aantal releases tot die datum) en de
 *       grote teller toont dat jaar + dat aantal.
 *   Bij een stapwissel ZOOMT de as ~1,2 s vloeiend (met crossfade van de
 *   oude/nieuwe gridlabels) i.p.v. een harde sprong. Aan het einde houdt
 *   elke animatie 10 s de eindstand vast (`END_PAUSE_MS`) voordat de
 *   cyclus opnieuw begint.
 * - De teller loopt VLOEIEND tussen twee releasedatums (`smoothCount`):
 *   in de vroege jaren is één release nog ~4% van de y-as, dus zonder die
 *   interpolatie "hapt" het begin van de animatie (zichtbare hops van
 *   ~20 px, terwijl er tussendoor niets beweegt). Op elke releasedatum is
 *   de waarde exact het cumulatieve aantal en op het eindframe het totaal.
 *   De per-jaar-as heeft daarnaast een vangnet: max(zoomwaarde, hoogste
 *   kolom * 1.03) — de as zoomt vertraagd, waardoor een kolom anders
 *   boven de plot uitsteekt en over de titel/kop heen getekend wordt.
 * - MP4-export: canvas.captureStream + MediaRecorder, download van een
 *   volledige cyclus (geen ffmpeg nodig, zoals Backgrounds).
 * - Filter: alleen releasedatums t/m vandaag (einddatum = vandaag).
 *   Placeholder-datums daarna (bv. 9998-01-01) vallen buiten BEIDE
 *   grafieken en de assen eindigen op vandaag.
 * ===================================================================== */

"use strict";

/* ---------- Kleuren ----------
 * Vast: donker thema. Per-grafiek kleuren (niet gedeeld):
 * chartColors.timeline (lijn/oppervlak/teller = line, stip = accent) en
 * chartColors.yearly (kolommen = color). Elke grafiek heeft eigen kleurkiezer(s). */
const C = {
  bg: "#0f1a26",                     // canvas-achtergrond
  grid: "rgba(199,213,224,0.08)",    // rasterlijnen
  axis: "rgba(199,213,224,0.30)",    // as-kader
  text: "#ffffff",                   // titels / labels (default WIT)
  muted: "#8ba2b6",                  // bijschriften (subtitel, datumlabel)
};

/* ---------- Layouts per grafiek (default / blackbars) ----------
 * default   = de bestaande 1600×900 over de volle breedte.
 * blackbars = de grafiek staat compact in een gecentreerde 9:16-kolom
 *             (506×900) met zwarte zijbalken eromheen — bedoeld om er
 *             YouTube Shorts van te knippen. Alle tekenfuncties lezen
 *             chartView.w / chartView.compact; charts.js krijgt CW/CH via
 *             setExtraChartViewport(). */
const CHART_W = 1600, CHART_H = 900;
const BLACKBAR_W = Math.round(CHART_H * 9 / 16);            // 506
const BLACKBAR_X = Math.round((CHART_W - BLACKBAR_W) / 2);  // 547
const chartView = { compact: false, w: CHART_W, h: CHART_H, x: 0 };

/* Kleuren per grafiek (NIET gedeeld): elke grafiek heeft eigen kleurkiezer(s). */
const chartColors = {
  timeline: { line: "#66c0f4", accent: "#e74c3c" },
  yearly:   { color: "#66c0f4" },
  featureAdoption: {},
  freeShare: { paid: "#5b3a8f", free: "#1f7f4d" },
  genreTreemap: { base: "#66c0f4" },
  priceDist: { bar: "#66c0f4" },
  priceTrend: { median: "#66c0f4", mean: "#f1c40f" },
  priceBands: {},
  priceReview: { dot: "#66c0f4" },
  reviewMix: { positive: "#2ecc71", mixed: "#f1c40f", negative: "#e74c3c" },
  topReviewed: { bar: "#66c0f4" },
  reviewTiers: { bar: "#66c0f4" },
  topPublishers: { bar: "#66c0f4" },
  publisherTimeline: { color: "#66c0f4" },
  topPlayers: { bar: "#66c0f4" },
  playersOverTime: { color: "#66c0f4" },
  playerLongTail: { zero: "#e74c3c", positive: "#66c0f4", unknown: "#8ba2b6" },
  releaseHeatmap: { low: "#193149", high: "#66c0f4" },
  milestones: { color: "#66c0f4" },
};

/* Stijl van de x-/y-aswaarden (ticklabels) + y-as-label (bv. Amount).
 * Instelbaar op de pagina en GEDEELD tussen de twee hoofdgrafieken.
 * Sinds 2026-12-20 default 26px bold Segoe UI (0,5 slag kleiner dan de
 * eerdere 28px), gelijk aan de extra grafieken in charts.js; de
 * jaar-labels op de x-as krijgen daar een kleinere, passend gemaakte maat
 * (zie drawTimeline/drawYearly).
 * Het y-as-label staat standaard UIT (vraag 2026-10-10): de grote teller
 * met zijn bijschrift ("Games released in <jaar>") zegt al genoeg. */
const axis = { size: 26, bold: true, color: C.text, yLabel: false };
function axisPixels(axisState) {
  return chartView.compact ? Math.max(10, Math.round(axisState.size * 0.62)) : axisState.size;
}
function axisFont() {
  return `${axis.bold ? 700 : 500} ${axisPixels(axis)}px 'Segoe UI', Arial, sans-serif`;
}

/* Jaar-tick-indices voor de x-as: normaal elk jaar, in blackbars elke 5 jaar
 * (+ het laatste jaar als dat ver genoeg van de vorige tick af ligt). */
function yearTickIndices(n, compact) {
  if (!compact) {
    const all = [];
    for (let i = 0; i < n; i++) all.push(i);
    return all;
  }
  const out = [];
  for (let i = 0; i < n; i += 5) out.push(i);
  const last = n - 1;
  if (out[out.length - 1] !== last && last - out[out.length - 1] >= 3) out.push(last);
  return out;
}

/* Gecentreerde compacte titel: 1 of 2 regels, lettergrootte krimpt tot hij
 * past. Tekent op de huidige ctx (in blackbars al naar de middenkolom geschoven). */
function drawCompactTitle(ctx, title) {
  const maxW = chartView.w - 36;
  let px = 24, lines = null;
  for (; px >= 14; px--) {
    ctx.font = `700 ${px}px 'Segoe UI', Arial, sans-serif`;
    const words = String(title).split(/\s+/);
    const rows = [];
    let cur = "";
    for (const w of words) {
      const test = cur ? cur + " " + w : w;
      if (!cur || ctx.measureText(test).width <= maxW) cur = test;
      else { rows.push(cur); cur = w; }
    }
    if (cur) rows.push(cur);
    if (rows.length <= 2 && rows.every((r) => ctx.measureText(r).width <= maxW)) { lines = rows; break; }
  }
  if (!lines) { px = 14; lines = [String(title)]; }
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = C.text;
  ctx.font = `700 ${px}px 'Segoe UI', Arial, sans-serif`;
  const cx = chartView.w / 2;
  if (lines.length === 1) ctx.fillText(lines[0], cx, 44);
  else { ctx.fillText(lines[0], cx, 31); ctx.fillText(lines[1], cx, 56); }
  ctx.restore();
}

/* Compacte jaar-voortgangsbalk (mini-tijdlijn zoals in de prijsverdeling):
 * track met marker, het lopende jaar erboven en eerste/laatste jaar eronder. */
function drawYearProgressBar(ctx, x0, pw, y, p, year, firstYear, lastYear) {
  const trackH = 5;
  const xCur = x0 + pw * Math.max(0, Math.min(1, p));
  ctx.save();
  ctx.fillStyle = "rgba(199,213,224,0.16)";
  ctx.fillRect(x0, y - trackH / 2, pw, trackH);
  if (xCur > x0 + 0.5) {
    ctx.fillStyle = "#66c0f4";
    ctx.fillRect(x0, y - trackH / 2, xCur - x0, trackH);
  }
  ctx.fillStyle = "#66c0f4";
  ctx.beginPath();
  ctx.moveTo(xCur, y - 1);
  ctx.lineTo(xCur - 7, y - 13);
  ctx.lineTo(xCur + 7, y - 13);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = C.text;
  ctx.font = "700 16px 'Segoe UI', Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(String(year), Math.min(Math.max(xCur, x0 + 20), x0 + pw - 20), y - 17);
  ctx.fillStyle = "#b7c8d8";
  ctx.font = "600 12px 'Segoe UI', Arial, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(String(firstYear), x0, y + 18);
  ctx.textAlign = "right";
  ctx.fillText(String(lastYear), x0 + pw, y + 18);
  ctx.restore();
}

/* Tekent één grafiek in de layout van `anim` ("default" of "blackbars").
 * In blackbars wordt de canvas zwart gevuld en tekent de grafiek in de
 * gecentreerde 9:16-kolom met virtuele breedte 506. */
function renderWithChartLayout(anim, canvas, drawFn) {
  if (anim.layout !== "blackbars") {
    /* Default-layout: exact de oude teken-sequentie (geen save/restore om de
     * draw heen) zodat bestaande renders pixel-identiek blijven. */
    chartView.compact = false;
    chartView.w = canvas.width;
    chartView.h = canvas.height;
    chartView.x = 0;
    if (window.setExtraChartViewport) window.setExtraChartViewport(canvas.width, canvas.height);
    drawFn();
    return;
  }
  const ctx = canvas.getContext("2d");
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(BLACKBAR_X, 0);
  ctx.beginPath();
  ctx.rect(0, 0, BLACKBAR_W, canvas.height);
  ctx.clip();
  chartView.compact = true;
  chartView.w = BLACKBAR_W;
  chartView.h = canvas.height;
  chartView.x = BLACKBAR_X;
  if (window.setExtraChartViewport) window.setExtraChartViewport(BLACKBAR_W, canvas.height);
  try {
    drawFn();
  } finally {
    if (window.setExtraChartViewport) window.setExtraChartViewport(CHART_W, CHART_H);
    chartView.compact = false;
    chartView.w = CHART_W;
    chartView.h = CHART_H;
    chartView.x = 0;
    ctx.restore();
  }
}

/* '#rrggbb' + alpha -> 'rgba(r,g,b,a)' (voor het oppervlak onder de lijn). */
function withAlpha(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

const MONTHS_FULL = ["January", "February", "March", "April", "May",
                     "June", "July", "August", "September", "October",
                     "November", "December"];

const el = {
  timeline: document.getElementById("timelineCanvas"),
  yearly: document.getElementById("yearlyCanvas"),
  lineColor: document.getElementById("lineColor"),
  accentColor: document.getElementById("accentColor"),
  yearlyColor: document.getElementById("yearlyColor"),
  axisSize: document.getElementById("axisSize"),
  axisSizeVal: document.getElementById("axisSizeVal"),
  axisBold: document.getElementById("axisBold"),
  axisColor: document.getElementById("axisColor"),
  axisYLabel: document.getElementById("axisYLabel"),
  yrAxisSize: document.getElementById("yrAxisSize"),
  yrAxisSizeVal: document.getElementById("yrAxisSizeVal"),
  yrBold: document.getElementById("yrBold"),
  yrAxisColor: document.getElementById("yrAxisColor"),
  yrYLabel: document.getElementById("yrYLabel"),
  dataInfo: document.getElementById("dataInfo"),
  timelineFoot: document.getElementById("timelineFoot"),
  yearlyFoot: document.getElementById("yearlyFoot"),
};
/* Alle kleurkiezers op de pagina (ook die van de extra grafieken in
 * charts.js), zodat setControlsDisabled ze in één keer kan blokkeren. */
const allColorInputs = [el.lineColor, el.accentColor, el.yearlyColor];

/* Bediening per animatie-grafiek; `el` hierboven bevat de gedeelde
 * stijlregelaars (kleuren van de grafieken + de as-instellingen). */
const animEl = {
  timeline: {
    playBtn: document.getElementById("playBtn"),
    restartBtn: document.getElementById("restartBtn"),
    durSlider: document.getElementById("durSlider"),
    durVal: document.getElementById("durVal"),
    exportBtn: document.getElementById("exportBtn"),
    exportStatus: document.getElementById("exportStatus"),
    recBadge: document.getElementById("recBadge"),
    layout: document.getElementById("timelineLayout"),
  },
  yearly: {
    playBtn: document.getElementById("yrPlayBtn"),
    restartBtn: document.getElementById("yrRestartBtn"),
    durSlider: document.getElementById("yrDurSlider"),
    durVal: document.getElementById("yrDurVal"),
    exportBtn: document.getElementById("yrExportBtn"),
    exportStatus: document.getElementById("yrExportStatus"),
    recBadge: document.getElementById("yrRecBadge"),
    layout: document.getElementById("yrLayout"),
  },
};

const state = {
  ready: false,
  gamesTotal: 0,          // totaal aantal regels in games.csv
  withDate: 0,            // aantal met geldige releasedatum t/m vandaag
  futureDated: 0,         // aantal met releasedatum NA vandaag (placeholder)
  todayMs: 0,             // UTC-middernacht van vandaag (eindgrens = vandaag)
  relTimes: [],           // unieke releasedatums (ms, oplopend)
  relCounts: [],          // cumulatief aantal t/m elke relTime
  yTrans: [],             // vloeiende y-as-overgangen tijdlijn: {p, from, to}
  yearlyTrans: [],        // idem voor de per-jaar-grafiek
  firstYear: 0, lastYear: 0,
  tMin: 0, tMax: 0,       // as-bereik (ms) — tMax = vandaag (einddatum-filter)
  yearly: [],             // [{year, count, cumBefore}] per releasejaar (leemtes = 0)
};

/* =====================================================================
 * Helpers
 * ===================================================================== */
function fmtInt(n) { return n.toLocaleString("en-US"); }

function niceStep(raw) {
  if (raw <= 0) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  let step;
  if (norm <= 1) step = 1;
  else if (norm <= 2) step = 2;
  else if (norm <= 5) step = 5;
  else step = 10;
  return step * mag;
}

/* Grove y-as-stappen voor de dynamische y-as (vraag 2026-09-27): na 1000
 * meteen naar 10.000, dan 50.000, 150.000, ... (de 100.000 wordt
 * overgeslagen) — bewust GROTE sprongen, zodat de y-labels niet steeds
 * verspringen (flikkeren). */
const Y_STEPS = [1000, 10000, 50000, 150000, 250000, 500000, 1000000];

/* Kleinste y-as-stap ≥ v (lijst hierboven; ver daarboven: verdubbelen). */
function yCeil(v) {
  for (const s of Y_STEPS) {
    if (v <= s + 1e-9) return s;
  }
  let s = Y_STEPS[Y_STEPS.length - 1];
  while (s < v) s *= 2;
  return s;
}

/* Duur van een vloeiende y-as-overgang (ms wall-time; onafhankelijk van de
 * Duration-slider). In dit venster zoomt de as soepel naar de volgende
 * stap i.p.v. een harde sprong. */
const Y_TRANS_MS = 1200;

/* Tickwaarden van een y-as met bovengrens ymax: 5 gelijke delen, zodat de
 * BOVENSTE tick altijd ymax zelf is (de gebruiker wil bv. 150.000 zien,
 * geen 140.000) en alle labels ronde getallen blijven (Y_STEPS zijn rond). */
function yTicks(ymax) {
  const step = ymax / 5;
  const out = [];
  for (let v = 0; v <= ymax + 1e-9; v += step) out.push(v);
  return out;
}

/* Fijnere y-as-stappen voor de per-jaar-grafiek. Daar liggen de waarden
 * (per jaar!) honderden keren lager dan de cumulatieve teller van de
 * tijdlijn, dus de grove Y_STEPS zouden de kolommen jarenlang in een
 * klein hoekje duwen (en aan het eind op 0..50.000 uitkomen). Deze
 * stappen houden de hoogste kolom steeds op ~60-95% van de as. */
const YEAR_Y_STEPS = [25, 50, 100, 200, 300, 500, 1000, 2000, 3000, 5000,
                      7500, 10000, 15000, 20000, 25000, 50000, 100000];

/* Kleinste per-jaar-stap ≥ v (lijst hierboven; ver daarboven: verdubbelen). */
function yearYCeil(v) {
  for (const s of YEAR_Y_STEPS) {
    if (v <= s + 1e-9) return s;
  }
  let s = YEAR_Y_STEPS[YEAR_Y_STEPS.length - 1];
  while (s < v) s *= 2;
  return s;
}

/* Stapwissels omzetten in een VLOEIENDE, aaneengesloten keten. Wissels die
 * dichter op elkaar liggen dan het zoomvenster worden samengevoegd (anders
 * zou de as aan het eind van het eerste venster alsnog een harde sprong
 * naar de volgende stap maken) en elke wissel begint bij de stap die op
 * dat moment echt geldt. */
function mergeYTrans(raw, transW) {
  const out = [];
  for (const tr of raw) {
    const last = out[out.length - 1];
    if (last && tr.p < last.p + transW) last.to = tr.to;
    else out.push({ p: tr.p, from: last ? last.to : tr.from, to: tr.to });
  }
  return out;
}

/* De y-as-overgang die op p geldt: de MEEST RECENTE stapwissel (de keten
 * hierboven is oplopend in p). */
function yTransitionAt(trans, p) {
  let tr = null;
  for (const t of trans) {
    if (t.p <= p) tr = t; else break;
  }
  return tr;
}

/* 'yyyy-mm-dd' -> ms sinds epoch (UTC-middernacht, geen TZ-shift). */
function dateToMs(s) {
  const p = s.split("-");
  return Date.UTC(+p[0], +p[1] - 1, +p[2]);
}
function fmtMonthYear(ms) {
  const d = new Date(ms);
  return `${MONTHS_FULL[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
}
/* 'yyyy-mm-dd' (UTC) - voor footers/bijschriften. */
function fmtDateISO(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

/* Eenvoudige RFC4180-achtige CSV-parser (aanhalingstekens + , in veld). */
function parseCSV(text) {
  text = text.replace(/^\uFEFF/, ""); // BOM weg
  const rows = [];
  let row = [], field = "", inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQ = false;
      } else field += ch;
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ",") {
      row.push(field); field = "";
    } else if (ch === "\n") {
      row.push(field); rows.push(row); row = []; field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim());
  return rows.slice(1)
    .filter((r) => r.some((c) => c.trim() !== ""))
    .map((r) => {
      const o = {};
      header.forEach((h, i) => { o[h] = (r[i] ?? "").trim(); });
      return o;
    });
}

function upperBound(arr, v) {
  let lo = 0, hi = arr.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (arr[m] <= v) lo = m + 1; else hi = m;
  }
  return lo;
}

/* Aantal games met een releasedatum t/m t (state.relTimes is oplopend).
 * Let op: de grafieken gebruiken de VLOEIENDE versie (smoothCount); deze
 * exacte telling blijft alleen staan als referentie/controle. */
function cumCount(t) {
  const i = upperBound(state.relTimes, t);
  return i > 0 ? state.relCounts[i - 1] : 0;
}

/* Vloeiende teller op tijdstip t: tussen twee opeenvolgende releasedatums
 * loopt het cumulatieve aantal gelijkmatig mee met de tijd i.p.v. per
 * release te springen. In de vroege jaren is één release ~4% van de y-as,
 * dus die sprongen zijn goed zichtbaar (het "happeren" van het begin);
 * later is één release minder dan een pixel. Op elke releasedatum is de
 * waarde exact het cumulatieve aantal, en na de laatste release blijft de
 * waarde staan — het eindframe toont dus exact het totaal. */
function smoothCount(t) {
  const ts = state.relTimes, cs = state.relCounts;
  const i = upperBound(ts, t);                 // # releases met tijd <= t
  if (i === 0) return 0;
  if (i >= ts.length) return cs[cs.length - 1];
  const t0 = ts[i - 1], t1 = ts[i];
  const f = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
  return cs[i - 1] + (cs[i] - cs[i - 1]) * f;
}

/* Kolomwaarden van de per-jaar-grafiek op tijdstip t: afgeronde jaren hun
 * totaal, het LOPENDE jaar alleen wat er tot t is uitgekomen (zo groeit die
 * kolom mee met de cursor). `max` = de hoogste kolom op dat moment, voor de
 * dynamische y-as; `total` = het cumulatieve aantal t/m t (de grote teller
 * in de kop toont dat totaal, niet meer het jaar). De waarde van het lopende
 * jaar komt uit smoothCount, dus de kolom groeit vloeiend i.p.v. met één
 * sprong per release. */
function yearValuesAt(t) {
  const rows = state.yearly;
  const cum = smoothCount(t);
  const curYear = new Date(t).getUTCFullYear();
  const vals = new Array(rows.length);
  let max = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    let v;
    if (r.year > curYear) v = 0;
    else if (r.year < curYear) v = r.count;
    else v = Math.max(0, Math.min(r.count, cum - r.cumBefore));
    vals[i] = v;
    if (v > max) max = v;
  }
  return { vals, max, curYear, total: cum };
}

/* =====================================================================
 * Data laden
 * ===================================================================== */
async function loadData() {
  try {
    const fetchText = (url) => fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${url.split("/").pop()}: HTTP ${r.status}`);
      return r.text();
    });
    /* games.csv is de hoofdtabel; de andere vier zijn de afgeleide tabellen
     * van jsonl_to_table.py voor de extra grafieken (charts.js). */
    const [gamesCsv, genresCsv, catsCsv, pubsCsv, extraCsv] = await Promise.all([
      fetchText("../data/games.csv"),
      fetchText("../data/game_genres.csv"),
      fetchText("../data/game_categories.csv"),
      fetchText("../data/game_publishers.csv"),
      fetchText("../data/games_extra_info.csv").catch((err) => {
        if (!String(err.message).includes("HTTP 404")) throw err;
        return "appid,last_seen_players,DataUpdatedAt\n";
      }),
    ]);

    const gamesRows = parseCSV(gamesCsv);

    // Games met geldige releasedatum t/m vandaag; tel per datum en per jaar.
    // Releasedatums NA vandaag zijn placeholder-datums van nog niet
    // uitgebrachte games (bv. 9998-01-01) en blijven buiten de grafieken.
    const now = new Date();
    state.todayMs = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    state.gamesTotal = gamesRows.length;
    const byDate = new Map(); // dateStr -> aantal
    const byYear = new Map(); // jaar -> aantal
    let withDate = 0;
    for (const g of gamesRows) {
      const d = g.release_date_fmt;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d || "")) continue;
      if (dateToMs(d) > state.todayMs) { state.futureDated++; continue; }
      withDate++;
      byDate.set(d, (byDate.get(d) || 0) + 1);
      const yr = +d.slice(0, 4);
      byYear.set(yr, (byYear.get(yr) || 0) + 1);
    }
    state.withDate = withDate;

    // Per-jaar-data: één rij per jaar (ook jaren zonder release = 0), zodat
    // de x-as van de kolomdiagram aaneengesloten blijft. `cumBefore` =
    // aantal releases vóór 1 januari van dat jaar (voor het lopende jaar).
    {
      const years = [...byYear.keys()];
      const y0 = Math.min(...years), y1 = Math.max(...years);
      state.yearly = [];
      for (let y = y0; y <= y1; y++) {
        state.yearly.push({ year: y, count: byYear.get(y) || 0, cumBefore: 0 });
      }
    }

    // Tijdlijn-data: unieke releasedatums + cumulatief.
    const times = [...byDate.keys()].map(dateToMs).sort((a, b) => a - b);
    const counts = [];
    {
      let acc = 0;
      const perMs = new Map();
      byDate.forEach((n, d) => perMs.set(dateToMs(d), n));
      for (const t of times) { acc += perMs.get(t); counts.push(acc); }
    }
    state.relTimes = times;
    state.relCounts = counts;
    state.firstYear = new Date(times[0]).getUTCFullYear();
    state.lastYear = new Date(state.todayMs).getUTCFullYear();
    // De grafiek begint bij de Steam-lancering (september 2003), dus geen
    // lege voorloop in 2002: start op 1 september van het eerste jaar (of
    // op de eerste releasedatum zelf als die eerder zou liggen).
    state.tMin = Math.min(Date.UTC(state.firstYear, 8, 1),
                          state.relTimes[0]);
    state.tMax = state.todayMs;   // eindgrens = vandaag (geen padding meer)

    // Cumulatief vóór elk jaar (relTimes is oplopend gesorteerd).
    for (const row of state.yearly) {
      const i = upperBound(times, Date.UTC(row.year, 0, 1) - 1);
      row.cumBefore = i > 0 ? counts[i - 1] : 0;
    }

    // Vloeiende y-as: op welke p verspringt de y-as-stap en van/naar welke
    // bovengrens. De grafiek zoomt daar ~1,2 s soepel naartoe (Y_TRANS_MS)
    // i.p.v. een harde sprong. De tijdlijn gebruikt de cumulatieve teller,
    // de per-jaar-grafiek de hoogste kolom op dat moment.
    const pOf = (t) => (t - state.tMin) / (state.tMax - state.tMin);
    state.yTrans = [];
    {
      let prevY = yCeil(0);
      for (let i = 0; i < times.length; i++) {
        const y = yCeil(counts[i] * 1.05);
        if (y !== prevY) {
          state.yTrans.push({ p: pOf(times[i]), from: prevY, to: y });
          prevY = y;
        }
      }
    }
    state.yearlyTrans = [];
    {
      let prevY = yearYCeil(0);
      for (const t of times) {
        const y = yearYCeil(yearValuesAt(t).max * 1.08);
        if (y !== prevY) {
          state.yearlyTrans.push({ p: pOf(t), from: prevY, to: y });
          prevY = y;
        }
      }
    }

    // Footers / koptekst.
    el.dataInfo.textContent =
      `${fmtInt(state.gamesTotal)} games from games.csv · ` +
      `${fmtInt(state.withDate)} with a release date up to today`;
    el.timelineFoot.textContent =
      `${fmtInt(state.withDate)} games with a release date up to today ` +
      `(${fmtDateISO(state.todayMs)}) · ` +
      (state.futureDated
        ? `${fmtInt(state.futureDated)} games dated after today excluded · `
        : "") +
      `${state.relTimes.length} unique release dates · ` +
      `animation from ${state.firstYear} to ${state.lastYear}`;
    const yrs = state.yearly;
    const yearTotal = yrs.reduce((a, b) => a + b.count, 0);
    // Drukste jaar van de VOLLEDIGE jaren (het eerste en het lopende jaar
    // zijn onvolledig en zouden het beeld scheef trekken).
    const full = yrs.slice(1, -1);
    const best = full.reduce((a, b) => (b.count > a.count ? b : a), full[0]);
    el.yearlyFoot.textContent =
      `Based on ${fmtInt(yearTotal)} releases up to today (${fmtDateISO(state.todayMs)}) · ` +
      `${yrs.length} years${best
        ? ` · busiest full year: ${best.year} with ${fmtInt(best.count)} releases`
        : ""} · the first year (${yrs[0].year}) and the current year ` +
      `(${yrs[yrs.length - 1].year}) are partial, so their columns keep growing ` +
      `until the animation reaches the end`;

    state.ready = true;
    drawTimeline(0);
    drawYearly(0);
    prepareExtraCharts(genresCsv, catsCsv, pubsCsv, extraCsv, gamesRows);
  } catch (err) {
    el.dataInfo.textContent = "❌ Failed to load";
    const box = document.createElement("div");
    box.className = "error-box";
    box.textContent =
      "Could not load the CSV data files (" + err.message + "). " +
      "Run python jsonl_to_table.py and open this page through a local web " +
      "server - fetch does not work from file://.";
    document.querySelector("main").prepend(box);
    console.error(err);
  }
}

/* =====================================================================
 * Tijdlijn-tekenen (per frame: p in [0,1) over de hele tijdsas)
 * ===================================================================== */
function drawTimeline(p) {
  if (chartView.compact) return drawTimelineCompact(p);
  const cv = el.timeline;
  const ctx = cv.getContext("2d");
  const W = cv.width, H = cv.height;
  const M = { l: 130, r: 70, t: 235, b: 90 };
  const x0 = M.l, y0 = M.t;
  const pw = W - M.l - M.r, ph = H - M.t - M.b;
  const st = state;
  const X = (t) => x0 + ((t - st.tMin) / (st.tMax - st.tMin)) * pw;

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);

  /* Titel */
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = C.text;
  ctx.font = "700 40px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("Amount of Steam games over time", W / 2, 58);

  /* Tijdcursor */
  const tCur = st.tMin + p * (st.tMax - st.tMin);
  const idx = upperBound(st.relTimes, tCur);   // # releases met tijd <= cursor
  const curCount = smoothCount(tCur);          // vloeiend (geen hops per release)

  /* Dynamische y-as: schaalt mee met de huidige teller in GROVE stappen
   * (Y_STEPS: 1000 → 10.000 → 50.000 → ...) met ~5% kopruimte; minimum
   * 0..1000, want het duurt ~7 jaar voor 1000 games. Bij een stapwissel
   * ZOOMT de as ~1,2 s vloeiend naar de nieuwe bovengrens (smoothstep)
   * i.p.v. een harde sprong. */
  const transW = Y_TRANS_MS / anims.timeline.durMs;   // vensterbreedte in p-eenheden
  const ySteps = mergeYTrans(st.yTrans, transW);
  const trans = yTransitionAt(ySteps, p);
  const transE = trans ? Math.min(1, (p - trans.p) / transW) : 0;
  /* Vóór de eerste wissel geldt de eerste (vaste) stap uit de keten — niet
   * de stap die de teller op dat moment zou vragen: die ligt bij een
   * vloeiende teller soms al één stap voor, waardoor de as zou springen en
   * de wissel daarna weer terugzoomen (zichtbare flikkering). */
  const zoomed = trans
    ? trans.from + (trans.to - trans.from) * (transE * transE * (3 - 2 * transE))
    : (ySteps.length ? ySteps[0].from : yCeil(curCount * 1.05));
  /* Vangnet: de as zakt nooit onder de teller (de teller groeit sneller dan
   * de as zoomt). max() blijft continu bij een stapwissel, dus geen sprong. */
  const ymax = Math.max(zoomed, curCount * 1.03);
  const Y = (v) => y0 + ph - (v / ymax) * ph;

  /* Y-grid + labels — tijdens een overgang cross-faden de tickwaarden van
   * de oude (1-e) en nieuwe (e) as; waarden die in beide sets zitten
   * blijven vol zichtbaar. Alle posities volgen de geïnterpoleerde
   * schaal Y, zodat de as als één geheel rustig uitzoomt. */
  const ticks = new Map();               // tickwaarde -> alpha
  if (trans) {
    const e = transE * transE * (3 - 2 * transE);
    for (const v of yTicks(trans.from)) ticks.set(v, 1 - e);
    for (const v of yTicks(trans.to)) {
      ticks.set(v, Math.min(1, (ticks.get(v) || 0) + e));
    }
  } else {
    for (const v of yTicks(ymax)) ticks.set(v, 1);
  }
  ctx.font = axisFont();
  ctx.textAlign = "right";
  /* Knippen: gridlijnen EXACT op het plot, maar de labels in de
   * linkerkolom met een marge boven de plot — zo blijft de bovenste tick
   * (bv. 150.000, hij hangt met zijn bovenkant boven de rand) volledig
   * zichtbaar en schuiven inkomende labels tijdens een zoom netjes vanaf
   * de rand naar binnen i.p.v. boven de grafiek te zweven. */
  const labelPad = axis.size + 8;      // ruimte voor het bovenste ticklabel
  const yShift = Math.round(axis.size * 0.35);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, pw, ph);                             // plot: gridlijnen
  ctx.rect(0, y0 - labelPad, x0, ph + labelPad + 24);   // labels links
  ctx.clip();
  for (const [v, a] of ticks) {
    if (a < 0.02) continue;              // vrijwel onzichtbaar = overslaan
    ctx.globalAlpha = a;
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, Y(v));
    ctx.lineTo(x0 + pw, Y(v));
    ctx.stroke();
    ctx.fillStyle = axis.color;
    ctx.fillText(fmtInt(v), x0 - 14, Y(v) + yShift);
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  /* X-as: elk jaar 2003..2026, gelijkmatig over de breedte (dezelfde
   * jaar-slot-stijl als de per-jaar-grafiek). De oude 2-jaars x-grid is
   * vervangen zodat alle jaartallen zichtbaar zijn. */
  const yStart = new Date(st.tMin).getUTCFullYear();
  const yEnd = new Date(st.tMax).getUTCFullYear();
  const nYears = yEnd - yStart + 1;
  const yearSlot = pw / nYears;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = axis.color;
  ctx.font = axisFont();
  const yearMaxW = ctx.measureText(String(yEnd)).width;
  const yearGap = Math.max(6, Math.round(axis.size * 0.5));
  let yearSize = axis.size;
  if (yearMaxW > yearSlot - yearGap) {
    yearSize = Math.max(10, Math.floor(axis.size * (yearSlot - yearGap) / yearMaxW));
  }
  ctx.font = `${axis.bold ? 700 : 500} ${yearSize}px 'Segoe UI', Arial, sans-serif`;
  for (let i = 0; i < nYears; i++) {
    ctx.fillText(String(yStart + i), x0 + yearSlot * (i + 0.5), y0 + ph + 38);
  }

  /* As-kader */
  ctx.strokeStyle = C.axis;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x0, y0); ctx.lineTo(x0, y0 + ph);
  ctx.lineTo(x0 + pw, y0 + ph);
  ctx.stroke();

  /* Lijn + oppervlak t/m de cursor */
  if (idx > 0) {
    // oppervlak
    ctx.beginPath();
    ctx.moveTo(x0, Y(0));
    for (let i = 0; i < idx; i++) {
      ctx.lineTo(X(st.relTimes[i]), Y(st.relCounts[i]));
    }
    ctx.lineTo(X(tCur), Y(curCount));
    ctx.lineTo(X(tCur), Y(0));
    ctx.closePath();
    ctx.fillStyle = withAlpha(chartColors.timeline.line, 0.22);
    ctx.fill();

    // lijn
    ctx.beginPath();
    ctx.moveTo(x0, Y(0));
    for (let i = 0; i < idx; i++) {
      ctx.lineTo(X(st.relTimes[i]), Y(st.relCounts[i]));
    }
    ctx.lineTo(X(tCur), Y(curCount));
    ctx.strokeStyle = chartColors.timeline.line;
    ctx.lineWidth = 4;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
  }

  /* Verticale huidige-tijd-lijn */
  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(X(tCur), Y(0));
  ctx.lineTo(X(tCur), Y(0) - ph);
  ctx.stroke();

  /* Kop-stip */
  ctx.beginPath();
  ctx.arc(X(tCur), Y(curCount), 9, 0, Math.PI * 2);
  ctx.fillStyle = chartColors.timeline.accent;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = C.bg;
  ctx.stroke();

  /* Grote teller + datum (in de kop boven de plot) */
  ctx.textAlign = "left";
  ctx.fillStyle = chartColors.timeline.line;
  ctx.font = "800 88px 'Segoe UI', Arial, sans-serif";
  ctx.fillText(fmtInt(Math.round(curCount)), x0, 168);
  ctx.font = "500 35px 'Segoe UI', Arial, sans-serif";
  ctx.fillStyle = C.muted;
  ctx.fillText("Games released up to " + fmtMonthYear(tCur), x0, 212);
}

/* =====================================================================
 * Per-jaar-grafiek (geanimeerd): één kolom per releasejaar met het totaal
 * van dat jaar. De cursor loopt over dezelfde tijdsas als de tijdlijn; elk
 * jaar komt tevoorschijn zodra de cursor het bereikt en het LOPENDE jaar
 * groeit mee. De y-as zoomt vloeiend mee (YEAR_Y_STEPS, ~1,2 s smoothstep)
 * zodat de vroege jaren groot in beeld staan i.p.v. onzichtbare streepjes.
 * ===================================================================== */
function drawYearly(p) {
  if (chartView.compact) return drawYearlyCompact(p);
  const cv = el.yearly;
  const ctx = cv.getContext("2d");
  const W = cv.width, H = cv.height;
  const M = { l: 130, r: 70, t: 235, b: 105 };
  const x0 = M.l, y0 = M.t;
  const pw = W - M.l - M.r, ph = H - M.t - M.b;
  const st = state;
  const rows = st.yearly;

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);

  /* Titel */
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = C.text;
  ctx.font = "700 40px 'Segoe UI', Arial, sans-serif";
  ctx.fillText("Games released per year", W / 2, 58);

  if (!rows.length) return;

  /* Kolomwaarden bij de cursor + de hoogste kolom (voor de y-as) */
  const tCur = st.tMin + p * (st.tMax - st.tMin);
  const { vals, max, total } = yearValuesAt(tCur);

  /* Dynamische y-as: kleinste per-jaar-stap ≥ hoogste kolom; bij een
   * stapwissel zoomt de as ~1,2 s vloeiend (smoothstep) i.p.v. een harde
   * sprong — zelfde aanpak als de tijdlijn, met eigen (fijnere) stappen
   * en 8% kopruimte zodat het getal boven de hoogste kolom vrij blijft
   * van de teller boven de grafiek. */
  const transW = Y_TRANS_MS / anims.yearly.durMs;
  const ySteps = mergeYTrans(st.yearlyTrans, transW);
  const trans = yTransitionAt(ySteps, p);
  const e = trans ? Math.min(1, (p - trans.p) / transW) : 0;
  /* Vóór de eerste wissel geldt de eerste (vaste) stap uit de keten — niet
   * de stap die de hoogste kolom op dat moment zou vragen: bij een vloeiende
   * kolom ligt die soms al één stap voor, waardoor de as zou springen en de
   * wissel daarna weer terugzoomen (zichtbare flikkering). */
  const zoomed = trans
    ? trans.from + (trans.to - trans.from) * (e * e * (3 - 2 * e))
    : (ySteps.length ? ySteps[0].from : yearYCeil(max * 1.08));
  /* Vangnet: tijdens een zoom loopt de as vertraagd mee (de kolommen groeien
   * sneller dan de as zoomt), waardoor een kolom anders boven de plot
   * uitsteekt en over de titel/kop heen getekend wordt. max() houdt de as
   * continu bij een stapwissel, dus geen sprong. */
  const ymax = Math.max(zoomed, max * 1.03);
  const Y = (v) => y0 + ph - (v / ymax) * ph;

  /* Y-as-label "Amount" (geroteerd) - verbergbaar met de Y-label-toggle */
  if (axis.yLabel) {
    ctx.save();
    ctx.translate(52, y0 + ph / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = axis.color;
    ctx.font = "700 30px 'Segoe UI', Arial, sans-serif";
    ctx.fillText("Amount", 0, 0);
    ctx.restore();
  }

  /* Y-grid + ticklabels (ronde stappen via niceStep; de as-bovengrens zelf
   * hoeft dus geen rond getal te zijn en het toplabel hoeft niet de
   * bovengrens te zijn). */
  const yStep = niceStep(ymax / 6);
  ctx.font = axisFont();
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  const yShift = Math.round(axis.size * 0.35);
  for (let v = 0; v <= ymax + 1e-9; v += yStep) {
    ctx.strokeStyle = C.grid;
    ctx.beginPath();
    ctx.moveTo(x0, Y(v));
    ctx.lineTo(x0 + pw, Y(v));
    ctx.stroke();
    ctx.fillStyle = axis.color;
    ctx.fillText(fmtInt(v), x0 - 14, Y(v) + yShift);
  }

  /* As-kader */
  ctx.strokeStyle = C.axis;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x0, y0 + ph);
  ctx.lineTo(x0 + pw, y0 + ph);
  ctx.stroke();

  /* Kolommen (chartColors.yearly.color) + het aantal erboven. De kolommen
   * staan dicht op elkaar, dus het getal krimpt mee tot het binnen de
   * kolombreedte past (alle getallen even groot, dus één meting vooraf).
   * Nog niet bereikte jaren (waarde 0) krijgen geen kolom en geen getal. */
  const n = rows.length;
  const slot = pw / n;
  const barW = slot * 0.62;
  const nums = vals.map((v) => fmtInt(Math.round(v)));
  let numSize = 26;
  ctx.font = `600 ${numSize}px 'Segoe UI', Arial, sans-serif`;
  let numW = Math.max(...nums.map((t) => ctx.measureText(t).width));
  const numMax = slot - 6;
  if (numW > numMax) {
    numSize = Math.max(12, Math.floor(numSize * numMax / numW));
    ctx.font = `600 ${numSize}px 'Segoe UI', Arial, sans-serif`;
    numW = Math.max(...nums.map((t) => ctx.measureText(t).width));
  }
  ctx.textAlign = "center";
  ctx.fillStyle = chartColors.yearly.color;
  for (let i = 0; i < n; i++) {
    if (vals[i] <= 0) continue;
    const cx = x0 + slot * (i + 0.5);
    ctx.fillRect(cx - barW / 2, Y(vals[i]), barW, y0 + ph - Y(vals[i]));
  }
  ctx.fillStyle = C.text;
  for (let i = 0; i < n; i++) {
    if (vals[i] <= 0) continue;
    ctx.fillText(nums[i], x0 + slot * (i + 0.5), Y(vals[i]) - 14);
  }

  /* Jaarlabels onder de as: ALTIJD één label per jaar. Bij een grote
   * Axis-grootte passen 24 jaartallen niet naast elkaar, dus krimpt alleen
   * deze labelrij mee (net als de getallen boven de kolommen) zodat elk
   * jaar er toch staat. */
  ctx.fillStyle = axis.color;
  ctx.font = axisFont();
  ctx.textAlign = "center";
  const lastYearText = String(rows[n - 1].year);
  const yearMaxW = ctx.measureText(lastYearText).width;
  const yearGap = Math.max(6, Math.round(axis.size * 0.5));
  if (yearMaxW > slot - yearGap) {
    const yearSize = Math.max(10, Math.floor(axis.size * (slot - yearGap) / yearMaxW));
    ctx.font = `${axis.bold ? 700 : 500} ${yearSize}px 'Segoe UI', Arial, sans-serif`;
  }
  for (let i = 0; i < n; i++) {
    ctx.fillText(String(rows[i].year), x0 + slot * (i + 0.5), y0 + ph + 38);
  }

  /* Grote teller (in de kop boven de plot): het TOTALE aantal games t/m de
   * cursor, zonder jaartal (vraag 2026-10-10) — het getal loopt mee van 0 tot
   * het eindtotaal en is daarmee duidelijk zonder dat er een jaar bij hoeft;
   * de verdeling per jaar zit al in de kolommen. */
  ctx.textAlign = "left";
  ctx.fillStyle = chartColors.yearly.color;
  ctx.font = "800 88px 'Segoe UI', Arial, sans-serif";
  ctx.fillText(fmtInt(Math.round(total)), x0, 168);
  ctx.font = "500 35px 'Segoe UI', Arial, sans-serif";
  ctx.fillStyle = C.muted;
  ctx.fillText("Total games released", x0, 212);
}

/* =====================================================================
 * Compacte (blackbars) varianten van de twee hoofdgrafieken
 * ---------------------------------------------------------------------
 * 506×900 in de gecentreerde 9:16-kolom: kleinere kop, jaarlabels elke
 * 5 jaar en (bij de per-jaar-grafiek) een mini-jaarbalk i.p.v. alle
 * getallen boven de kolommen. De animatie-/as-logica is gelijk aan de
 * default-versie hierboven; de default-code blijft ongewijzigd.
 * ===================================================================== */
function drawTimelineCompact(p) {
  const cv = el.timeline;
  const ctx = cv.getContext("2d");
  const W = chartView.w, H = chartView.h;
  const M = { l: 74, r: 22, t: 180, b: 74 };
  const x0 = M.l, y0 = M.t, pw = W - M.l - M.r, ph = H - M.t - M.b;
  const st = state;
  const X = (t) => x0 + ((t - st.tMin) / (st.tMax - st.tMin)) * pw;

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  drawCompactTitle(ctx, "Amount of Steam games over time");

  const tCur = st.tMin + p * (st.tMax - st.tMin);
  const idx = upperBound(st.relTimes, tCur);
  const curCount = smoothCount(tCur);

  const transW = Y_TRANS_MS / anims.timeline.durMs;
  const ySteps = mergeYTrans(st.yTrans, transW);
  const trans = yTransitionAt(ySteps, p);
  const transE = trans ? Math.min(1, (p - trans.p) / transW) : 0;
  const zoomed = trans
    ? trans.from + (trans.to - trans.from) * (transE * transE * (3 - 2 * transE))
    : (ySteps.length ? ySteps[0].from : yCeil(curCount * 1.05));
  const ymax = Math.max(zoomed, curCount * 1.03);
  const Y = (v) => y0 + ph - (v / ymax) * ph;

  const ticks = new Map();
  if (trans) {
    const e = transE * transE * (3 - 2 * transE);
    for (const v of yTicks(trans.from)) ticks.set(v, 1 - e);
    for (const v of yTicks(trans.to)) ticks.set(v, Math.min(1, (ticks.get(v) || 0) + e));
  } else {
    for (const v of yTicks(ymax)) ticks.set(v, 1);
  }
  const axPx = axisPixels(axis);
  ctx.font = `700 ${axPx}px 'Segoe UI', Arial, sans-serif`;
  ctx.textAlign = "right";
  const labelPad = axPx + 6;
  const yShift = Math.round(axPx * 0.35);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, pw, ph);
  ctx.rect(0, y0 - labelPad, x0, ph + labelPad + 18);
  ctx.clip();
  for (const [v, a] of ticks) {
    if (a < 0.02) continue;
    ctx.globalAlpha = a;
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, Y(v));
    ctx.lineTo(x0 + pw, Y(v));
    ctx.stroke();
    ctx.fillStyle = axis.color;
    ctx.fillText(fmtInt(v), x0 - 8, Y(v) + yShift);
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  const yStart = new Date(st.tMin).getUTCFullYear();
  const yEnd = new Date(st.tMax).getUTCFullYear();
  const nYears = yEnd - yStart + 1;
  const yearSlot = pw / nYears;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = axis.color;
  ctx.font = `${axis.bold ? 700 : 500} ${axPx}px 'Segoe UI', Arial, sans-serif`;
  for (const i of yearTickIndices(nYears, true)) {
    ctx.fillText(String(yStart + i), x0 + yearSlot * (i + 0.5), y0 + ph + 30);
  }

  ctx.strokeStyle = C.axis;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x0, y0 + ph);
  ctx.lineTo(x0 + pw, y0 + ph);
  ctx.stroke();

  if (idx > 0) {
    ctx.beginPath();
    ctx.moveTo(x0, Y(0));
    for (let i = 0; i < idx; i++) ctx.lineTo(X(st.relTimes[i]), Y(st.relCounts[i]));
    ctx.lineTo(X(tCur), Y(curCount));
    ctx.lineTo(X(tCur), Y(0));
    ctx.closePath();
    ctx.fillStyle = withAlpha(chartColors.timeline.line, 0.22);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(x0, Y(0));
    for (let i = 0; i < idx; i++) ctx.lineTo(X(st.relTimes[i]), Y(st.relCounts[i]));
    ctx.lineTo(X(tCur), Y(curCount));
    ctx.strokeStyle = chartColors.timeline.line;
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(X(tCur), Y(0));
  ctx.lineTo(X(tCur), Y(0) - ph);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(X(tCur), Y(curCount), 7, 0, Math.PI * 2);
  ctx.fillStyle = chartColors.timeline.accent;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = C.bg;
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = chartColors.timeline.line;
  ctx.font = "800 48px 'Segoe UI', Arial, sans-serif";
  ctx.fillText(fmtInt(Math.round(curCount)), x0, 112);
  ctx.font = "500 18px 'Segoe UI', Arial, sans-serif";
  ctx.fillStyle = C.muted;
  ctx.fillText("Games released up to " + fmtMonthYear(tCur), x0, 138);
}

function drawYearlyCompact(p) {
  const cv = el.yearly;
  const ctx = cv.getContext("2d");
  const W = chartView.w, H = chartView.h;
  const M = { l: 74, r: 22, t: 198, b: 74 };
  const x0 = M.l, y0 = M.t, pw = W - M.l - M.r, ph = H - M.t - M.b;
  const st = state;
  const rows = st.yearly;

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  drawCompactTitle(ctx, "Games released per year");
  if (!rows.length) return;

  const tCur = st.tMin + p * (st.tMax - st.tMin);
  const { vals, max, total } = yearValuesAt(tCur);
  const transW = Y_TRANS_MS / anims.yearly.durMs;
  const ySteps = mergeYTrans(st.yearlyTrans, transW);
  const trans = yTransitionAt(ySteps, p);
  const e = trans ? Math.min(1, (p - trans.p) / transW) : 0;
  const zoomed = trans
    ? trans.from + (trans.to - trans.from) * (e * e * (3 - 2 * e))
    : (ySteps.length ? ySteps[0].from : yearYCeil(max * 1.08));
  const ymax = Math.max(zoomed, max * 1.03);
  const Y = (v) => y0 + ph - (v / ymax) * ph;

  const axPx = axisPixels(axis);
  const yStep = niceStep(ymax / 6);
  ctx.font = `700 ${axPx}px 'Segoe UI', Arial, sans-serif`;
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  const yShift = Math.round(axPx * 0.35);
  for (let v = 0; v <= ymax + 1e-9; v += yStep) {
    ctx.strokeStyle = C.grid;
    ctx.beginPath();
    ctx.moveTo(x0, Y(v));
    ctx.lineTo(x0 + pw, Y(v));
    ctx.stroke();
    ctx.fillStyle = axis.color;
    ctx.fillText(fmtInt(v), x0 - 8, Y(v) + yShift);
  }

  ctx.strokeStyle = C.axis;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x0, y0 + ph);
  ctx.lineTo(x0 + pw, y0 + ph);
  ctx.stroke();

  const n = rows.length;
  const slot = pw / n;
  const barW = slot * 0.62;
  ctx.textAlign = "center";
  ctx.fillStyle = chartColors.yearly.color;
  for (let i = 0; i < n; i++) {
    if (vals[i] <= 0) continue;
    const cx = x0 + slot * (i + 0.5);
    ctx.fillRect(cx - barW / 2, Y(vals[i]), barW, y0 + ph - Y(vals[i]));
  }

  /* Alleen het getal van de lopende kolom (alle 24 getallen passen niet in
   * 506px); de y-as en de mini-jaarbalk dragen de rest van het verhaal. */
  const curYear = new Date(tCur).getUTCFullYear();
  const curIdx = Math.max(0, Math.min(n - 1, curYear - rows[0].year));
  if (vals[curIdx] > 0) {
    const cx = x0 + slot * (curIdx + 0.5);
    const txt = fmtInt(Math.round(vals[curIdx]));
    ctx.font = "700 14px 'Segoe UI', Arial, sans-serif";
    ctx.fillStyle = C.text;
    ctx.textAlign = cx > x0 + pw - 28 ? "right" : "center";
    ctx.fillText(txt, cx > x0 + pw - 28 ? x0 + pw : cx, Math.max(y0 + 16, Y(vals[curIdx]) - 8));
  }

  ctx.fillStyle = axis.color;
  ctx.textAlign = "center";
  ctx.font = `${axis.bold ? 700 : 500} ${axPx}px 'Segoe UI', Arial, sans-serif`;
  for (const i of yearTickIndices(n, true)) {
    ctx.fillText(String(rows[i].year), x0 + slot * (i + 0.5), y0 + ph + 30);
  }

  drawYearProgressBar(ctx, x0, pw, 166, p, curYear, rows[0].year, rows[n - 1].year);

  ctx.textAlign = "left";
  ctx.fillStyle = chartColors.yearly.color;
  ctx.font = "800 48px 'Segoe UI', Arial, sans-serif";
  ctx.fillText(fmtInt(Math.round(total)), x0, 104);
  ctx.font = "500 18px 'Segoe UI', Arial, sans-serif";
  ctx.fillStyle = C.muted;
  ctx.fillText("Total games released", x0, 128);
}

/* =====================================================================
 * Afspelen (per grafiek een eigen animatie)
 * ===================================================================== */

/* Elke animatie-grafiek heeft eigen playback-state, zodat Play/Restart/
 * Duration/Export per grafiek werken (`anims.timeline`, `anims.yearly`).
 * Let op: `anims` wordt ook door de tekenfuncties gebruikt voor de duur
 * van een y-as-overgang, dus hij staat hierboven niet in `state`. */
const anims = {
  timeline: makeAnim("timeline", el.timeline, drawTimeline,
                     "steam_games_released_timeline", animEl.timeline),
  yearly: makeAnim("yearly", el.yearly, drawYearly,
                   "steam_games_released_per_year", animEl.yearly),
};

function registerExtraChart(def, canvas, ui, axisTarget) {
  const anim = makeAnim(def.id, canvas, (p) => def.draw(p, canvas), def.fileBase, ui);
  anims[def.id] = anim;
  allColorInputs.push(...ui.colorInputs);
  if (ui.axisGroup) bindAxisGroup(ui.axisGroup, axisTarget);
  bindAnimControls(anim);
  return anim;
}

function makeAnim(name, canvas, draw, fileBase, ui) {
  const anim = {
    name, canvas, fileBase, ui,
    layout: "default",   // "default" | "blackbars" (per grafiek te wisselen)
    playing: false,
    elapsed: 0,          // ms "animatietijd" (1 cyclus = durMs + END_PAUSE_MS)
    durMs: 60000,
    p: 0,                // laatst getekende p (voor hertekenen bij stijlwijziging)
    lastTs: 0,
    recording: false,
    cancelExport: false,
    exportTimer: null,
    mediaRec: null,
    chunks: [],
  };
  anim.draw = (p) => renderWithChartLayout(anim, canvas, () => draw(p));
  return anim;
}

function anyRecording() {
  return Object.values(anims).some((a) => a.recording);
}

function setPlayUI(anim) {
  anim.ui.playBtn.textContent = anim.playing ? "⏸ Pause" : "▶ Play";
}

/* Pauze op het einde van de animatie: 10 s de eindstand vasthouden voordat
 * de volgende cyclus begint (volledige cyclus = durMs + END_PAUSE_MS). */
const END_PAUSE_MS = 10000;

function loop(ts) {
  for (const anim of Object.values(anims)) {
    if (state.ready && anim.playing) {
      if (!anim.lastTs) anim.lastTs = ts;
      const dt = ts - anim.lastTs;
      anim.elapsed += dt;
      const cycle = anim.durMs + END_PAUSE_MS;
      const et = anim.elapsed % cycle;                   // tijd in de cyclus
      const p = et >= anim.durMs ? 1 : et / anim.durMs;  // laatste 10 s: eindstand
      anim.p = p;
      anim.draw(p);
    }
    anim.lastTs = ts;
  }
  requestAnimationFrame(loop);
}

function redrawCharts() {
  if (!state.ready) return;
  for (const anim of Object.values(anims)) {
    if (!anim.playing) anim.draw(anim.p);
  }
}

/* Alle as-toolbars op de pagina (ook die van de extra grafieken in
 * charts.js) — syncAxisUI() spiegelt de gedeelde axis-instellingen naar elk
 * van hen. */
const axisGroups = [];

/* Koppel een as-config-regel (grootte/vet/kleur/y-label) aan een axis-state.
 * Standaard de gedeelde `axis` van de twee hoofgrafieken; de extra grafieken
 * geven hun eigen `extraAxis` mee zodat hun YouTube-vriendelijke defaults
 * (28px bold) los staan van de ongewijzigde hoofgrafieken. */
function bindAxisGroup(g, target) {
  const axisState = target || axis;
  g._axisTarget = axisState;
  axisGroups.push(g);
  g.size.addEventListener("input", () => {
    if (anyRecording()) return;
    axisState.size = +g.size.value;
    syncAxisUI();
    redrawCharts();
  });
  g.bold.addEventListener("change", () => {
    if (anyRecording()) return;
    axisState.bold = g.bold.checked;
    syncAxisUI();
    redrawCharts();
  });
  g.color.addEventListener("input", () => {
    if (anyRecording()) return;
    axisState.color = g.color.value;
    syncAxisUI();
    redrawCharts();
  });
  g.ylabel.addEventListener("change", () => {
    if (anyRecording()) return;
    axisState.yLabel = g.ylabel.checked;
    syncAxisUI();
    redrawCharts();
  });
}

/* Spiegel elke axis-state naar de regelaars die eraan gekoppeld zijn. */
function syncAxisUI() {
  for (const g of axisGroups) {
    const axisState = g._axisTarget || axis;
    g.size.value = axisState.size;
    if (g.sizeVal) g.sizeVal.value = axisState.size;
    g.bold.checked = axisState.bold;
    g.color.value = axisState.color;
    g.ylabel.checked = axisState.yLabel;
  }
}

/* Play/Restart/Duration/Export van één grafiek. */
function bindAnimControls(anim) {
  const ui = anim.ui;
  ui.playBtn.addEventListener("click", () => {
    if (anyRecording() || !state.ready) return;
    anim.playing = !anim.playing;
    anim.lastTs = 0;
    setPlayUI(anim);
  });
  ui.restartBtn.addEventListener("click", () => {
    if (anyRecording() || !state.ready) return;
    anim.elapsed = 0;
    anim.p = 0;
    if (!anim.playing) anim.draw(0);
    setPlayUI(anim);
  });
  ui.durSlider.addEventListener("input", () => {
    if (anyRecording()) return;
    anim.durMs = +ui.durSlider.value * 1000;
    ui.durVal.value = ui.durSlider.value;
    if (!anim.playing) anim.draw(anim.p);
  });
  ui.exportBtn.addEventListener("click", () => {
    if (anim.recording) stopExport(anim, true);  // knop = annuleren tijdens opname
    else startExport(anim);
  });
  if (ui.layout) {
    ui.layout.value = anim.layout;
    ui.layout.addEventListener("change", () => {
      if (anyRecording()) { ui.layout.value = anim.layout; return; }
      anim.layout = ui.layout.value === "blackbars" ? "blackbars" : "default";
      anim.draw(anim.p);
    });
  }
}

function bindControls() {
  el.lineColor.addEventListener("input", () => {
    if (anyRecording()) return;
    chartColors.timeline.line = el.lineColor.value;
    redrawCharts();
  });
  el.accentColor.addEventListener("input", () => {
    if (anyRecording()) return;
    chartColors.timeline.accent = el.accentColor.value;
    redrawCharts();
  });
  el.yearlyColor.addEventListener("input", () => {
    if (anyRecording()) return;
    chartColors.yearly.color = el.yearlyColor.value;
    anims.yearly.draw(anims.yearly.p);
  });
  bindAxisGroup({
    size: el.axisSize, sizeVal: el.axisSizeVal,
    bold: el.axisBold, color: el.axisColor, ylabel: el.axisYLabel,
  });
  bindAxisGroup({
    size: el.yrAxisSize, sizeVal: el.yrAxisSizeVal,
    bold: el.yrBold, color: el.yrAxisColor, ylabel: el.yrYLabel,
  });
  syncAxisUI();
  for (const anim of Object.values(anims)) bindAnimControls(anim);
}

function setControlsDisabled(disabled) {
  for (const inp of allColorInputs) inp.disabled = disabled;
  for (const g of axisGroups) {
    g.size.disabled = disabled;
    g.bold.disabled = disabled;
    g.color.disabled = disabled;
    g.ylabel.disabled = disabled;
  }
  for (const anim of Object.values(anims)) {
    const ui = anim.ui;
    ui.durSlider.disabled = disabled;
    ui.exportBtn.disabled = disabled;
    // De Stop-knop van de opnemende grafiek moet juist WEL klikbaar blijven.
    ui.playBtn.disabled = disabled;
    ui.restartBtn.disabled = disabled;
    if (ui.layout) ui.layout.disabled = disabled;
  }
  if (disabled) {
    for (const anim of Object.values(anims)) {
      if (anim.recording) anim.ui.exportBtn.disabled = false;
    }
  }
}

/* =====================================================================
 * MP4-export (MediaRecorder; geen ffmpeg nodig)
 * ===================================================================== */
function pickMime() {
  if (!window.MediaRecorder || !window.MediaRecorder.isTypeSupported) return "";
  const candidates = [
    "video/mp4;codecs=avc1.42E01E",
    "video/mp4;codecs=vp9",
    "video/mp4",
    "video/webm;codecs=vp9",
    "video/webm",
  ];
  for (const m of candidates) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return "";
}

function startExport(anim) {
  if (anyRecording() || !state.ready) return;
  const ui = anim.ui;
  let stream;
  try { stream = anim.canvas.captureStream(60); }
  catch (e) {
    ui.exportStatus.textContent = "❌ captureStream is not supported in this browser.";
    ui.exportStatus.hidden = false;
    return;
  }
  const mime = pickMime();
  if (!mime) {
    ui.exportStatus.textContent = "❌ MediaRecorder is not supported in this browser.";
    ui.exportStatus.hidden = false;
    return;
  }

  anim.recording = true;
  anim.cancelExport = false;
  anim.playing = true;      // zorg dat de animatie draait tijdens opname
  anim.elapsed = 0;
  anim.lastTs = 0;
  anim.chunks = [];
  setPlayUI(anim);

  try {
    anim.mediaRec = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: 12_000_000,
    });
  } catch (e) {
    anim.mediaRec = new MediaRecorder(stream);
  }
  const rec = anim.mediaRec;
  rec.ondataavailable = (ev) => {
    if (ev.data && ev.data.size) anim.chunks.push(ev.data);
  };
  rec.onstop = () => finalizeExport(anim);

  // UI: opname-modus (alle andere bediening op de pagina op slot)
  ui.recBadge.hidden = false;
  ui.exportBtn.textContent = "■ Stop (cancel MP4)";
  ui.exportBtn.classList.add("recording");
  ui.exportStatus.hidden = false;
  ui.exportStatus.textContent =
    `⏺ Recording… one full cycle (${ui.durSlider.value} s) — keep this tab visible.`;
  setControlsDisabled(true);

  rec.start(250);
  anim.exportTimer = setTimeout(() => stopExport(anim, false), anim.durMs + 500);
}

function stopExport(anim, abort) {
  if (!anim.recording) return;
  anim.cancelExport = abort;
  clearTimeout(anim.exportTimer);
  anim.exportTimer = null;
  if (anim.mediaRec && anim.mediaRec.state !== "inactive") {
    try { anim.mediaRec.stop(); } catch (e) { /* negeren */ }
  }
  // finalizeExport wordt via rec.onstop aangeroepen.
}

function finalizeExport(anim) {
  const ui = anim.ui;
  const wasCancelled = anim.cancelExport;
  const type = (anim.mediaRec && anim.mediaRec.mimeType) || "video/mp4";

  anim.recording = false;
  anim.cancelExport = false;
  anim.playing = false;
  anim.mediaRec = null;
  anim.lastTs = 0;

  // UI terugzetten
  ui.recBadge.hidden = true;
  ui.exportBtn.textContent = "⬇ Export MP4";
  ui.exportBtn.classList.remove("recording");
  setControlsDisabled(false);
  setPlayUI(anim);

  if (wasCancelled) {
    ui.exportStatus.textContent = "Export cancelled.";
    anim.chunks = [];
    return;
  }

  const blob = new Blob(anim.chunks, { type });
  anim.chunks = [];
  const ext = type.indexOf("mp4") >= 0 ? "mp4" : "webm";
  const name = anim.fileBase + (anim.layout === "blackbars" ? "_blackbars" : "") + "." + ext;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  ui.exportStatus.textContent = `✅ Downloaded: ${name} (${fmtInt(Math.round(blob.size / 1024))} kB).`;
}

/* =====================================================================
 * Start
 * ===================================================================== */
requestAnimationFrame(loop);
bindControls();
loadData();
