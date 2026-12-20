/* =====================================================================
 * Steam-games visualization - additional charts (categories 1-5)
 * ---------------------------------------------------------------------
 * All charts below appear UNDER the two existing main charts
 * (Amount of Steam games over time / Games released per year) en zijn
 * grouped by topic:
 *   1. Composition - what kind of games come out?
 *   2. Price
 *   3. Reception & makers
 *   4. Players & the long tail
 *   5. Season & calendar
 * They use the same animation machinery as the main charts
 * (makeAnim/bindAnimControls in app.js): each card has its own
 * Play/Restart/Duration, color pickers, shared axis controls and MP4 export.
 * Cards are built dynamically (buildExtraCharts) in the existing <main>.
 * Data: games.csv + game_genres.csv + game_categories.csv +
 * game_publishers.csv + games_extra_info.csv (allemaal lokaal gegenereerd
 * by jsonl_to_table.py). Only release dates up to today are included.
 * ===================================================================== */

(function () {
"use strict";

/* Virtuele tekenbreedte/-hoogte van de actieve layout. In de default-layout
 * 1600×900; in blackbars 506×900 (de gecentreerde 9:16-kolom). app.js zet
 * deze vóór elke draw via setExtraChartViewport. */
let CW = 1600, CH = 900;
window.setExtraChartViewport = (w, h) => { CW = w; CH = h; };

const XPAL = ["#66c0f4", "#2ecc71", "#f1c40f", "#e74c3c", "#9b59b6",
              "#1abc9c", "#e67e22", "#e84393", "#95a5a6", "#3498db",
              "#f39c12", "#7f8c8d"];

/* Secondary copy colour: brighter than C.muted so subtitles and notes stay
 * legible after YouTube compression. */
const X_SOFT = "#b7c8d8";
const X_LEGEND_TEXT = "#e9f1f8";

/* The extra charts have their own axis defaults, tuned for 1080p video
 * frames: larger bold Segoe UI tick labels. Since 2026-12-20 both groups
 * use the same 26px bold default; they keep separate control rows/state so
 * the main charts' axis settings remain independent. */
const extraAxis = { size: 26, bold: true, color: C.text, yLabel: false };
function xAxisPx() {
  return chartView.compact
    ? Math.max(10, Math.round(extraAxis.size * 0.62))
    : extraAxis.size;
}
function xAxisFont() {
  return `${extraAxis.bold ? 700 : 500} ${xAxisPx()}px 'Segoe UI', Arial, sans-serif`;
}
/* Left plot margin, with room for the rotated y-axis label when enabled. */
function xPlotLeft(base) {
  if (chartView.compact) return Math.max(54, Math.round(base * 0.5)) + (extraAxis.yLabel ? 30 : 0);
  return Math.max(120, base) + (extraAxis.yLabel ? 48 : 0);
}
/* Right plot margin; compact in blackbars. */
function xPlotRight(base) {
  return chartView.compact ? Math.max(16, Math.round(base * 0.5)) : base;
}

/* Round tick values for a vertical axis that use most of the plot height:
 * step = niceStep(max / targetTicks), top = next multiple of that step. */
function xNiceScale(maxVal, targetTicks, headroom) {
  targetTicks = targetTicks || 5;
  headroom = headroom || 1.05;
  const raw = Math.max(1e-9, maxVal) * headroom;
  const step = niceStep(raw / targetTicks);
  const ymax = step * Math.ceil(raw / step - 1e-9);
  const ticks = [];
  const count = Math.round(ymax / step);
  for (let i = 0; i <= count; i++) ticks.push(i * step);
  return { ymax, step, ticks };
}

/* Data van de extra grafieken (gevuld door prepareExtraCharts) + afgeleide
 * data per grafiek in D (gevuld door elke def.prepare). */
const X = {
  ready: false,
  years: [], firstYear: 0, lastYear: 0,
  games: [],              // geldige games (release t/m vandaag) met afgeleide velden
  byAppid: new Map(),
  genres: new Map(),      // appid -> [genre]
  cats: new Map(),        // appid -> [category]
  pubs: new Map(),        // appid -> [publisher]
  snaps: new Map(),       // appid -> [{t, p}] (op tijd gesorteerd)
  today: "",
};
const D = {};

/* =====================================================================
 * Helpers
 * ===================================================================== */
function xEase(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }

function xNum(s) {
  if (s === undefined || s === null) return null;
  s = String(s).trim();
  if (!s) return null;
  const v = Number(s.replace(/[$,]/g, ""));
  return Number.isFinite(v) ? v : null;
}

const MONTHS_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function xFitText(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(s + "…").width > maxW) s = s.slice(0, -1);
  return s + "…";
}

/* Grootste lettergrootte (tussen startPx en minPx) waarin alle teksten in
 * maxW passen; gebruikt voor labels in de compacte blackbars-layout. */
function xFitFont(ctx, texts, maxW, startPx, minPx, weight) {
  let px = startPx;
  const list = Array.isArray(texts) ? texts : [texts];
  for (; px > minPx; px--) {
    ctx.font = `${weight || 700} ${px}px 'Segoe UI', Arial, sans-serif`;
    if (Math.max(...list.map((t) => ctx.measureText(t).width)) <= maxW) break;
  }
  return px;
}

/* Compacte noot (max. maxLines regels); de default-layout gebruikt dit niet. */
function drawWrappedNote(ctx, text, x, y, maxW, maxLines, px) {
  ctx.save();
  ctx.font = `600 ${px}px 'Segoe UI', Arial, sans-serif`;
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const test = cur ? cur + " " + w : w;
    if (!cur || ctx.measureText(test).width <= maxW) cur = test;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  let out = lines;
  if (lines.length > maxLines) {
    out = lines.slice(0, maxLines);
    out[maxLines - 1] = xFitText(ctx, out[maxLines - 1] + " " + lines.slice(maxLines).join(" "), maxW);
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = X_SOFT;
  for (let i = 0; i < out.length; i++) ctx.fillText(out[i], x, y + i * Math.round(px * 1.32));
  ctx.restore();
}

function xRoundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function xBgTitle(ctx, title) {
  ctx.clearRect(0, 0, CW, CH);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, CW, CH);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = C.text;
  if (chartView.compact) {
    drawCompactTitle(ctx, title);
    return;
  }
  ctx.font = "700 40px 'Segoe UI', Arial, sans-serif";
  ctx.fillText(title, CW / 2, 58);
}

/* Legenda onder de titel. items: [{label, color}]. Grote, heldere labels
 * (bold Segoe UI) die automatisch in gebalanceerde rijen omslaan als ze niet
 * naast elkaar passen. Geeft de y van de onderrand terug. */
function xLegend(ctx, items, y, size, maxW) {
  if (!items.length) return y || 108;
  y = y || 108;
  size = size || 23;
  maxW = maxW || CW - 80;
  if (chartView.compact) {
    y = Math.min(y, 98);
    size = Math.min(size, 16);
    maxW = Math.min(maxW, CW - 40);
  }
  ctx.save();
  ctx.font = `700 ${size}px 'Segoe UI', Arial, sans-serif`;
  const sw = Math.round(size * 0.95);
  const swGap = Math.round(size * 0.55);
  const pad = Math.round(size * 1.25);
  const widths = items.map((it) => sw + swGap + ctx.measureText(it.label).width);
  const rowWidth = (idxs) => idxs.reduce((sum, i) => sum + widths[i], 0) + pad * (idxs.length - 1);
  const greedy = [];
  let cur = [];
  for (let i = 0; i < items.length; i++) {
    const test = cur.concat(i);
    if (cur.length && rowWidth(test) > maxW) { greedy.push(cur); cur = [i]; }
    else cur.push(i);
  }
  if (cur.length) greedy.push(cur);
  let rows = greedy;
  if (greedy.length > 1) {
    const split = (limit) => {
      const out = [];
      let row = [];
      for (let i = 0; i < items.length; i++) {
        const test = row.concat(i);
        if (row.length && rowWidth(test) > limit) { out.push(row); row = [i]; }
        else row.push(i);
      }
      if (row.length) out.push(row);
      return out.length <= greedy.length ? out : null;
    };
    let lo = Math.max(...widths), hi = maxW;
    for (let k = 0; k < 24; k++) {
      const mid = (lo + hi) / 2;
      if (split(mid)) hi = mid; else lo = mid;
    }
    rows = split(hi) || greedy;
  }
  const rowH = Math.round(size * 1.5);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (let r = 0; r < rows.length; r++) {
    const cy = y + r * rowH;
    let x = (CW - rowWidth(rows[r])) / 2;
    for (const i of rows[r]) {
      ctx.fillStyle = items[i].color;
      xRoundRect(ctx, x, cy - sw / 2, sw, sw, Math.max(2, Math.round(sw * 0.18)));
      ctx.fill();
      ctx.fillStyle = X_LEGEND_TEXT;
      ctx.fillText(items[i].label, x + sw + swGap, cy + 1);
      x += widths[i] + pad;
    }
  }
  ctx.restore();
  return y + (rows.length - 1) * rowH + sw / 2;
}

/* Horizontale gridlijnen + y-ticklabels (labels links, met marge boven de
 * plot zodat het bovenste label niet afgekapt wordt - zelfde truc als in
 * de hoofdg grafieken). Geeft de Y-schaalfunctie terug. */
function xGridY(ctx, x0, y0, pw, ph, ymax, ticks, fmt) {
  const Y = (v) => y0 + ph - (v / ymax) * ph;
  const axPx = xAxisPx();
  const labelPad = axPx + 8;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, pw, ph);
  ctx.rect(0, y0 - labelPad, x0, ph + labelPad + 24);
  ctx.clip();
  ctx.font = xAxisFont();
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  const yShift = Math.round(axPx * 0.35);
  for (const v of ticks) {
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, Y(v));
    ctx.lineTo(x0 + pw, Y(v));
    ctx.stroke();
    ctx.fillStyle = extraAxis.color;
    ctx.fillText(fmt(v), x0 - (chartView.compact ? 8 : 14), Y(v) + yShift);
  }
  ctx.restore();
  return Y;
}

function xFrame(ctx, x0, y0, pw, ph) {
  ctx.strokeStyle = C.axis;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x0, y0 + ph);
  ctx.lineTo(x0 + pw, y0 + ph);
  ctx.stroke();
}

function xYLabel(ctx, text, y0, ph) {
  if (!extraAxis.yLabel) return;
  ctx.save();
  if (chartView.compact) {
    ctx.translate(14, y0 + ph / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = extraAxis.color;
    ctx.font = "700 18px 'Segoe UI', Arial, sans-serif";
    ctx.fillText(text, 0, 0);
    ctx.restore();
    return;
  }
  ctx.translate(40, y0 + ph / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = extraAxis.color;
  ctx.font = "700 34px 'Segoe UI', Arial, sans-serif";
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/* Jaarlabels onder kolommen (één slot per jaar, altijd 2003..2026). Het
 * lettertype krimpt alleen als nodig; de krimp houdt rekening met een
 * ruime marge tussen de jaartallen (gap = 0,5 × de basisgrootte), zodat
 * 24 jaartallen op één rij niet als een dichte blok tekst ogen. */
function xYearLabelsSlot(ctx, x0, yBase, pw, n) {
  const compact = chartView.compact;
  const slot = pw / n;
  const axPx = xAxisPx();
  ctx.font = xAxisFont();
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const maxW = ctx.measureText(String(X.lastYear)).width;
  const gap = Math.max(6, Math.round(extraAxis.size * 0.5));
  const idxs = yearTickIndices(n, compact);
  if (!compact && maxW > slot - gap) {
    const size = Math.max(10, Math.floor(extraAxis.size * (slot - gap) / maxW));
    ctx.font = `${extraAxis.bold ? 700 : 500} ${size}px 'Segoe UI', Arial, sans-serif`;
  } else if (compact) {
    const minStep = (idxs.length > 1 ? Math.min(...idxs.slice(1).map((v, i) => v - idxs[i])) : 1) * slot;
    if (maxW > minStep - gap) {
      const size = Math.max(10, Math.floor(axPx * (minStep - gap) / maxW));
      ctx.font = `${extraAxis.bold ? 700 : 500} ${size}px 'Segoe UI', Arial, sans-serif`;
    }
  }
  ctx.fillStyle = extraAxis.color;
  for (const i of idxs) {
    ctx.fillText(String(X.firstYear + i), x0 + slot * (i + 0.5), yBase);
  }
}

/* Jaarlabels op jaarlijkse punten (x = i/(n-1) * pw): toont ALTIJD elk jaar
 * 2003..2026 (geen overgeslagen jaren meer, dus ook geen gat tussen 2023 en
 * 2026); de fontgrootte krimpt passend mee met de beschikbare ruimte en
 * houdt dezelfde ruime tussenruimte aan als de slot-labels. */
function xYearLabelsSpread(ctx, x0, yBase, pw) {
  const n = X.years.length;
  if (n < 2) return;
  const compact = chartView.compact;
  const step = pw / (n - 1);
  const axPx = xAxisPx();
  ctx.font = xAxisFont();
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = extraAxis.color;
  const maxW = ctx.measureText(String(X.lastYear)).width;
  const gap = Math.max(6, Math.round(extraAxis.size * 0.5));
  const idxs = yearTickIndices(n, compact);
  if (!compact && maxW > step - gap) {
    const size = Math.max(10, Math.floor(extraAxis.size * (step - gap) / maxW));
    ctx.font = `${extraAxis.bold ? 700 : 500} ${size}px 'Segoe UI', Arial, sans-serif`;
  } else if (compact) {
    const minGapPx = (idxs.length > 1 ? Math.min(...idxs.slice(1).map((v, i) => v - idxs[i])) : 1) * step;
    if (maxW > minGapPx - gap) {
      const size = Math.max(10, Math.floor(axPx * (minGapPx - gap) / maxW));
      ctx.font = `${extraAxis.bold ? 700 : 500} ${size}px 'Segoe UI', Arial, sans-serif`;
    }
  }
  for (const i of idxs) {
    ctx.fillText(String(X.firstYear + i), x0 + (i / (n - 1)) * pw, yBase);
  }
}

/* Uniforme jaarcursor: p=0 -> begin eerste jaar, p=1 -> eind laatste jaar.
 * (De jaar-grafieken hieronder gebruiken deze i.p.v. de tijdas van de
 * hoofdg grafieken; elke jaar krijgt evenveel animatietijd.) */
function xYearCursor(p) {
  const n = X.lastYear - X.firstYear + 1;
  const f = X.firstYear + Math.max(0, Math.min(1, p)) * n;
  const yi = Math.min(f, X.lastYear + 1 - 1e-6);
  const year = Math.floor(yi);
  return { year, frac: yi - year, n };
}

function xHasCat(g, name) {
  const a = X.cats.get(g.appid);
  return !!a && a.indexOf(name) >= 0;
}
function xHasGenre(g, name) {
  const a = X.genres.get(g.appid);
  return !!a && a.indexOf(name) >= 0;
}

/* Gedeelde horizontale-balkengrafiek (toplijsten): rijen met label links,
 * balk + waarde rechts; de balken groeien met p (ease). */
function xHBars(p, cv, o) {
  const ctx = cv.getContext("2d");
  xBgTitle(ctx, o.title);
  if (!X.ready) return;
  const rows = o.rows;
  const n = rows.length;
  if (!n) return;
  const M = { l: o.labelW || 430, r: 150, t: 180, b: 90 };
  const x0 = M.l, y0 = M.t, pw = CW - M.l - M.r, ph = CH - M.t - M.b;
  const maxV = Math.max(...rows.map((r) => r.value), 1);
  const e = xEase(p);
  const rowH = ph / n;
  const barH = Math.min(rowH * 0.66, 46);
  const labelFont = Math.min(Math.max(12, extraAxis.size), Math.floor(rowH * 0.62));
  const color = o.color;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, CW, CH);
  ctx.clip();

  for (let i = 0; i < n; i++) {
    const r = rows[i];
    const cy = y0 + rowH * (i + 0.5);
    const bw = (r.value / maxV) * pw * e;

    ctx.font = `700 ${labelFont}px 'Segoe UI', Arial, sans-serif`;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillStyle = C.text;
    ctx.fillText(xFitText(ctx, r.label, x0 - 26), x0 - 16, cy + 1);

    ctx.fillStyle = r.color || color;
    xRoundRect(ctx, x0, cy - barH / 2, Math.max(0, bw), barH, 6);
    ctx.fill();

    ctx.textAlign = "left";
    ctx.fillStyle = C.text;
    const shown = o.valueFmt ? o.valueFmt(r.value * e) : fmtInt(Math.round(r.value * e));
    ctx.fillText(shown, x0 + bw + 12, cy + 1);
  }
  ctx.restore();

  xFrame(ctx, x0, y0, pw, ph);
  if (o.axisNote) {
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = C.muted;
    ctx.font = "500 20px 'Segoe UI', Arial, sans-serif";
    ctx.fillText(o.axisNote, x0, y0 + ph + 34);
  }
}

window.prepareExtraCharts = prepareExtraCharts;

/* =====================================================================
 * Data laden (aangeroepen door loadData in app.js na games.csv)
 * ===================================================================== */
function prepareExtraCharts(genresCsv, catsCsv, pubsCsv, extraCsv, gamesRows) {
  try {
    X.years = state.yearly.map((r) => r.year);
    X.firstYear = X.years[0];
    X.lastYear = X.years[X.years.length - 1];
    X.today = fmtDateISO(state.todayMs);
    X.games = [];
    X.byAppid = new Map();

    for (const g of gamesRows) {
      const d = g.release_date_fmt || "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      if (dateToMs(d) > state.todayMs) continue;
      const month = +d.slice(5, 7);
      if (month < 1 || month > 12) continue;
      const rec = {
        appid: String(g.appid),
        name: g.name || "",
        year: +d.slice(0, 4),
        month,
        isFree: g.is_free === "True",
        price: g.price_currency === "USD" ? xNum(g.price_initial_fmt) : null,
        score: g.review_score === "" ? null : +g.review_score,
        scoreDesc: g.review_score_desc || "",
        positive: xNum(g.review_positive),
        negative: xNum(g.review_negative),
        total: xNum(g.review_total),
        players: xNum(g.last_seen_players),
        avgPlayers: xNum(g.average_players),
      };
      if (!Number.isFinite(rec.year) || rec.year < X.firstYear || rec.year > X.lastYear) continue;
      const releaseDay = +d.slice(8, 10);
      const releaseMs = Date.UTC(rec.year, month - 1, releaseDay);
      if (new Date(releaseMs).toISOString().slice(0, 10) !== d || releaseMs > state.todayMs) continue;
      rec.day = releaseDay;
      X.games.push(rec);
      X.byAppid.set(rec.appid, rec);
    }

    const loadMap = (csv, col, target) => {
      for (const r of parseCSV(csv)) {
        if (!X.byAppid.has(r.appid)) continue;
        const v = r[col];
        if (!v) continue;
        let arr = target.get(r.appid);
        if (!arr) { arr = []; target.set(r.appid, arr); }
        arr.push(v);
      }
    };
    X.genres = new Map();
    X.cats = new Map();
    X.pubs = new Map();
    loadMap(genresCsv, "genres", X.genres);
    loadMap(catsCsv, "categories", X.cats);
    loadMap(pubsCsv, "publishers", X.pubs);

    // Momentopnames van spelersaantallen (voor "Players over time").
    X.snaps = new Map();
    for (const r of parseCSV(extraCsv)) {
      if (!X.byAppid.has(String(r.appid))) continue;
      const p = xNum(r.last_seen_players);
      const t = Date.parse(r.DataUpdatedAt || "");
      if (p === null || !Number.isFinite(t)) continue;
      let arr = X.snaps.get(String(r.appid));
      if (!arr) { arr = []; X.snaps.set(String(r.appid), arr); }
      arr.push({ t, p });
    }
    for (const arr of X.snaps.values()) arr.sort((a, b) => a.t - b.t);

    if (!X.years.length || !X.games.length) throw new Error("No valid dated games were found.");
    for (const def of CHARTS) {
      if (def.prepare) def.prepare();
    }
    prepReviews();
    prepTopPublishers();
    prepPlayers();
    prepCalendar();
    buildExtraCharts();
    X.ready = true;
    for (const def of CHARTS) {
      if (def._footEl) def._footEl.textContent = def.foot ? def.foot() : "";
    }
    redrawCharts();
  } catch (err) {
    console.error(err);
    const main = document.querySelector("main");
    const error = document.createElement("div");
    error.className = "error-box";
    error.textContent = "Could not prepare additional charts: " + err.message;
    main.prepend(error);
    for (const def of CHARTS) {
      if (def._footEl) def._footEl.textContent = "❌ Failed to prepare data: " + err.message;
    }
  }
}

/* =====================================================================
 * Categorie 1 - Samenstelling: wat voor games komen er uit?
 * ===================================================================== */

/* Genre charts count every listed genre, except the 100% stack which uses
 * each game's first-listed genre so its yearly shares sum to 100%. */
function prepGenreShare() {
  const totals = new Map(), perYear = new Map();
  for (const g of X.games) {
    const genre = (X.genres.get(g.appid) || [])[0] || "Other";
    totals.set(genre, (totals.get(genre) || 0) + 1);
    let year = perYear.get(g.year);
    if (!year) { year = new Map(); perYear.set(g.year, year); }
    year.set(genre, (year.get(genre) || 0) + 1);
  }
  const top = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name]) => name);
  const names = [...top, "Other"];
  const def = CHARTS.find((chart) => chart.id === "genreShare");
  def.colors = names.map((label, i) => ({ key: `series${i}`, label, def: XPAL[i] }));
  for (const color of def.colors) chartColors.genreShare[color.key] = color.def;
  const values = X.years.map((year) => {
    const counts = perYear.get(year) || new Map();
    const total = state.yearly[year - X.firstYear]?.count || 0;
    const named = top.map((name) => counts.get(name) || 0);
    const other = Math.max(0, total - named.reduce((sum, count) => sum + count, 0));
    return total ? [...named, other].map((count) => count * 100 / total) : new Array(top.length + 1).fill(0);
  });
  D.genreShare = { names, values };
}

function prepGenreRace() {
  const totals = new Map();
  for (const g of X.games) {
    for (const genre of X.genres.get(g.appid) || []) {
      totals.set(genre, (totals.get(genre) || 0) + 1);
    }
  }
  const genres = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name]) => name);
  const times = new Map(genres.map((genre) => [genre, []]));
  for (const g of X.games) {
    const t = Date.UTC(g.year, g.month - 1, g.day);
    for (const genre of X.genres.get(g.appid) || []) {
      const arr = times.get(genre);
      if (arr) arr.push(t);
    }
  }
  for (const arr of times.values()) arr.sort((a, b) => a - b);
  D.genreRace = { genres, times };
}

/* Vloeiende cumulatieve telling op tijdstip t voor een oplopende lijst
 * releasedata: tussen twee opeenvolgende releases loopt de teller gelijkmatig
 * mee (zelfde idee als smoothCount in app.js), zodat de balken doorlopend
 * groeien i.p.v. per jaar te springen. */
function xCumAt(arr, t) {
  const i = xCountLE(arr, t);
  if (i === 0) return 0;
  if (i >= arr.length) return arr.length;
  const t0 = arr[i - 1], t1 = arr[i];
  const f = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
  return i + f;
}

/* Feature adoption per year (Steam categories). */
const X_FEATURES = [
  { label: "Steam Achievements", color: XPAL[0], test: (g) => xHasCat(g, "Steam Achievements") },
  { label: "Steam Cloud", color: XPAL[1], test: (g) => xHasCat(g, "Steam Cloud") },
  { label: "Full controller support", color: XPAL[2], test: (g) => xHasCat(g, "Full controller support") },
  { label: "Co-op (any)", color: XPAL[3], test: (g) => xHasCat(g, "Co-op") || xHasCat(g, "Online Co-op") || xHasCat(g, "Shared/Split Screen Co-op") },
  { label: "DualSense support", color: XPAL[4], test: (g) => xHasCat(g, "DualSense Controller Support") },
  { label: "Early Access", color: XPAL[5], test: (g) => xHasCat(g, "Early Access") || xHasGenre(g, "Early Access") },
];
function prepFeatureAdoption() {
  const yrTotal = new Map(state.yearly.map((r) => [r.year, r.count]));
  const perYear = new Map();
  for (const g of X.games) {
    let arr = perYear.get(g.year);
    if (!arr) { arr = new Array(X_FEATURES.length).fill(0); perYear.set(g.year, arr); }
    for (let i = 0; i < X_FEATURES.length; i++) {
      if (X_FEATURES[i].test(g)) arr[i]++;
    }
  }
  const values = X.years.map((y) => {
    const arr = perYear.get(y) || new Array(X_FEATURES.length).fill(0);
    const n = yrTotal.get(y) || 0;
    return arr.map((c) => (n ? (c * 100) / n : 0));
  });
  D.featureAdoption = { values };
}

/* Free-to-play share per year (paid/free stacked columns). */
function prepFreeShare() {
  const yrTotal = new Map(state.yearly.map((r) => [r.year, r.count]));
  const yrFree = new Map();
  for (const g of X.games) {
    if (g.isFree) yrFree.set(g.year, (yrFree.get(g.year) || 0) + 1);
  }
  const values = X.years.map((y) => {
    const n = yrTotal.get(y) || 0;
    const f = yrFree.get(y) || 0;
    return { free: n ? (f * 100) / n : 0, n, f };
  });
  D.freeShare = { values };
}

/* Genre treemap (squarified). */
function xSquarify(items, x, y, w, h) {
  const out = [];
  const total = items.reduce((s, it) => s + it.value, 0) || 1;
  const scale = (w * h) / total;
  let rest = items.slice();
  let cx = x, cy = y, cw = w, ch = h;

  const worst = (row, len) => {
    let sum = 0, mx = 0, mn = Infinity;
    for (const it of row) { const a = it.value * scale; sum += a; if (a > mx) mx = a; if (a < mn) mn = a; }
    if (sum <= 0) return Infinity;
    const s2 = sum * sum, l2 = len * len;
    return Math.max((l2 * mx) / s2, s2 / (l2 * mn));
  };
  while (rest.length) {
    // De rij loopt langs de KORTE zijde van de resterende rechthoek en de
    // rij-dikte gaat langs de lange zijde. (Eerder stond dit omgekeerd: de
    // tegels van een rij lagen dan op dezelfde plek en overlapten elkaar.)
    const vertical = cw >= ch;
    const shortSide = vertical ? ch : cw;
    let row = [rest[0]];
    rest = rest.slice(1);
    while (rest.length) {
      const cand = row.concat(rest[0]);
      if (worst(cand, shortSide) <= worst(row, shortSide)) {
        row = cand;
        rest = rest.slice(1);
      } else break;
    }
    const rowSum = row.reduce((s, it) => s + it.value, 0) * scale;
    const thick = rowSum / shortSide;
    let pos = vertical ? cy : cx;
    for (const it of row) {
      const len = (it.value * scale) / thick;
      if (vertical) out.push({ ...it, x: cx, y: pos, w: thick, h: len });
      else out.push({ ...it, x: pos, y: cy, w: len, h: thick });
      pos += len;
    }
    if (vertical) { cx += thick; cw -= thick; }
    else { cy += thick; ch -= thick; }
  }
  return out;
}
function prepGenreTreemap() {
  const counts = new Map();
  for (const g of X.games) {
    for (const gen of X.genres.get(g.appid) || []) {
      counts.set(gen, (counts.get(gen) || 0) + 1);
    }
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const TOPN = 12;
  const top = sorted.slice(0, TOPN);
  const restSum = sorted.slice(TOPN).reduce((s, e) => s + e[1], 0);
  if (restSum > 0) top.push(["Other", restSum]);
  const treemapChart = CHARTS.find((chart) => chart.id === "genreTreemap");
  treemapChart.title = `Genre treemap - top ${Math.min(TOPN, sorted.length)} genres + Other`;
  D.genreTreemap = {
    items: top.map((e) => ({ label: e[0], value: e[1] })),
    total: sorted.reduce((s, e) => s + e[1], 0),
  };
}

/* =====================================================================
 * Categorie 2 - Prijs
 * ===================================================================== */
const X_PRICE_BANDS = [
  { label: "< $5", max: 5, color: "#1abc9c" },
  { label: "$5 - $9.99", max: 10, color: "#66c0f4" },
  { label: "$10 - $19.99", max: 20, color: "#f1c40f" },
  { label: "$20 - $39.99", max: 40, color: "#e67e22" },
  { label: "$40+", max: Infinity, color: "#e74c3c" },
];
function xPriceBand(p) {
  for (let i = 0; i < X_PRICE_BANDS.length; i++) {
    if (p < X_PRICE_BANDS[i].max) return i;
  }
  return X_PRICE_BANDS.length - 1;
}

/* Aantal elementen in oplopende arr met arr[i] <= t (binaire zoekactie). */
function xCountLE(arr, t) {
  let lo = 0, hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/* Dynamische, ronde bovengrens voor de prijsverdeling-y-as (minimaal 10,
 * zodat de ticklabels altijd hele getallen blijven). */
function xPriceYCeil(maxNow) {
  const raw = Math.max(10, maxNow * 1.08);
  const step = niceStep(raw / 5);
  return step * Math.ceil(raw / step - 1e-9);
}

/* 2.1 Prijsverdeling (USD lijstprijs, voor korting), cumulatief over releasedatum. */
function prepPriceDist() {
  const bandTimes = X_PRICE_BANDS.map(() => []);
  for (const g of X.games) {
    if (g.price === null) continue;
    bandTimes[xPriceBand(g.price)].push(Date.UTC(g.year, g.month - 1, g.day));
  }
  for (const arr of bandTimes) arr.sort((a, b) => a - b);
  const counts = bandTimes.map((arr) => arr.length);
  const n = counts.reduce((sum, c) => sum + c, 0);
  /* Stapwissels voor de dynamische y-as vooraf bepalen (zelfde idee als de
   * per-jaar-grafiek): de as groeit mee met de hoogste cumulatieve balk. */
  const priceMaxAt = (t) => {
    let m = 0;
    for (const arr of bandTimes) {
      const c = xCountLE(arr, t);
      if (c > m) m = c;
    }
    return m;
  };
  const priceTrans = [];
  let prevY = xPriceYCeil(0);
  for (let i = 1; i <= 1000; i++) {
    const p = i / 1000;
    const t = state.tMin + p * (state.tMax - state.tMin);
    const y = xPriceYCeil(priceMaxAt(t));
    if (y !== prevY) {
      priceTrans.push({ p, from: prevY, to: y });
      prevY = y;
    }
  }
  D.priceDist = { counts, n, bandTimes, priceTrans };
}

/* 2.2 Mediaan- en gemiddelde lijstprijs per releasejaar. */
function prepPriceTrend() {
  const byYear = new Map();
  for (const g of X.games) {
    if (g.price === null) continue;
    let arr = byYear.get(g.year);
    if (!arr) { arr = []; byYear.set(g.year, arr); }
    arr.push(g.price);
  }
  const median = [], mean = [], count = [];
  for (const y of X.years) {
    const a = (byYear.get(y) || []).slice().sort((x, z) => x - z);
    count.push(a.length);
    if (!a.length) { median.push(null); mean.push(null); continue; }
    const mid = a.length >> 1;
    median.push(a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2);
    mean.push(a.reduce((s, v) => s + v, 0) / a.length);
  }
  D.priceTrend = { median, mean, count };
}

/* 2.3 Prijsbanden door de tijd (aandeel van de betaalde releases per jaar). */
function prepPriceBands() {
  const perYear = new Map();
  for (const g of X.games) {
    if (g.price === null) continue;
    let arr = perYear.get(g.year);
    if (!arr) { arr = new Array(X_PRICE_BANDS.length).fill(0); perYear.set(g.year, arr); }
    arr[xPriceBand(g.price)]++;
  }
  const values = X.years.map((y) => {
    const arr = perYear.get(y) || new Array(X_PRICE_BANDS.length).fill(0);
    const n = arr.reduce((s, v) => s + v, 0);
    return arr.map((c) => (n ? (c * 100) / n : 0));
  });
  D.priceBands = { values };
}

/* 2.4 Prijs vs. aandeel positieve reviews (scatter; punten verschijnen
 * als de prijs-sweep van links naar rechts loopt). */
function prepPriceReview() {
  const pts = [];
  let excluded = 0;
  for (const g of X.games) {
    if (g.price === null || g.total === null || g.total < 10) continue;
    if (g.positive === null || g.negative === null) continue;
    if (g.positive + g.negative <= 0) continue;
    if (g.price > 60) { excluded++; continue; }
    pts.push({
      x: g.price,
      y: (g.positive / (g.positive + g.negative)) * 100,
      r: g.total,
    });
  }
  D.priceReview = { pts, excluded };
}

function xTopRows(entries, limit, valueName) {
  return [...entries].sort((a, b) => b[1] - a[1]).slice(0, limit)
    .map(([label, value]) => ({ label, [valueName || "value"]: value }));
}

function xRankedGames(selector, limit) {
  return xTopRows(X.games.filter((g) => Number.isFinite(selector(g)) && selector(g) > 0)
    .map((g) => [`${g.name || `App ${g.appid}`} [${g.appid}]`, selector(g)]), limit);
}

function xLineChart(ctx, series, opts) {
  const n = X.years.length;
  const compact = chartView.compact;
  const legendBottom = xLegend(ctx, series.map((s) => ({ label: s.name, color: s.color })), 108, 23);
  const M = compact
    ? { l: xPlotLeft(120), r: xPlotRight(60), t: Math.ceil(legendBottom) + 70, b: 70 }
    : { l: xPlotLeft(120), r: 60, t: Math.max(164, Math.ceil(legendBottom) + 26), b: 90 };
  const x0 = M.l, y0 = M.t, pw = CW - M.l - M.r, ph = CH - M.t - M.b;
  const max = Math.max(1, ...series.flatMap((s) => s.values.filter(Number.isFinite)));
  let ymax, ticks;
  if (opts.percent) {
    ymax = 100;
    ticks = [0, 20, 40, 60, 80, 100];
  } else {
    const scale = xNiceScale(max, 5, 1.05);
    ymax = scale.ymax;
    ticks = scale.ticks;
  }
  const cur = xYearCursor(opts.p);
  const pos = (cur.year - X.firstYear) + cur.frac;
  const xc = x0 + Math.min(1, pos / (n - 1)) * pw;
  if (compact) drawYearProgressBar(ctx, x0, pw, y0 - 28, opts.p, cur.year, X.firstYear, X.lastYear);
  xYLabel(ctx, opts.yLabel, y0, ph);
  const Y = xGridY(ctx, x0, y0, pw, ph, ymax, ticks,
    (v) => opts.percent ? Math.round(v) + "%" : opts.format(v));
  xFrame(ctx, x0, y0, pw, ph);
  xYearLabelsSpread(ctx, x0, y0 + ph + (compact ? 30 : 40), pw);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, Math.max(0, xc - x0), ph);
  ctx.clip();
  for (const s of series) {
    ctx.beginPath();
    let active = false;
    for (let i = 0; i < n; i++) {
      const v = s.values[i];
      if (!Number.isFinite(v)) { active = false; continue; }
      const x = x0 + (i / (n - 1)) * pw;
      if (!active) { ctx.moveTo(x, Y(v)); active = true; }
      else ctx.lineTo(x, Y(v));
    }
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 4;
    ctx.lineJoin = "round";
    ctx.stroke();
    for (let i = 0; i < n; i++) {
      const v = s.values[i], x = x0 + (i / (n - 1)) * pw;
      if (x > xc + 1 || !Number.isFinite(v)) continue;
      ctx.beginPath(); ctx.arc(x, Y(v), 5, 0, Math.PI * 2);
      ctx.fillStyle = s.color; ctx.fill();
    }
  }
  ctx.restore();
}

function xDrawCategoryBars(ctx, rows, color, valueFmt, title, note, opts) {
  opts = opts || {};
  const labels = rows.map((r) => (valueFmt ? valueFmt(r.value) : fmtInt(Math.round(r.value))));
  const fontAt = (px) => `700 ${px}px 'Segoe UI', Arial, sans-serif`;
  const noteText = note || title || "";

  if (chartView.compact) {
    /* Compact: label + waarde boven de balk, balk over de volle kolombreedte. */
    const top = opts.top !== undefined ? opts.top : 108;
    const bottom = 66;
    const x0 = 18, pw = CW - 36, y0 = top, ph = CH - top - bottom;
    const rowH = ph / Math.max(1, rows.length);
    const labelPx = Math.max(11, Math.min(16, Math.floor(rowH * 0.42)));
    const barH = Math.max(6, Math.min(15, Math.floor(rowH * 0.32)));
    const max = Math.max(1, ...rows.map((r) => r.value));
    rows.forEach((r, i) => {
      const cy = y0 + rowH * i;
      const baseY = cy + labelPx + 2;
      ctx.font = fontAt(labelPx);
      ctx.textBaseline = "alphabetic";
      ctx.textAlign = "right";
      ctx.fillStyle = C.text;
      const valW = ctx.measureText(labels[i]).width;
      ctx.fillText(labels[i], x0 + pw, baseY);
      ctx.textAlign = "left";
      ctx.fillStyle = C.text;
      ctx.fillText(xFitText(ctx, r.label, Math.max(40, pw - valW - 12)), x0, baseY);
      ctx.fillStyle = r.color || color;
      xRoundRect(ctx, x0, baseY + 4, Math.max(0, (r.value / max) * pw), barH, Math.min(5, barH / 2));
      ctx.fill();
    });
    if (noteText) drawWrappedNote(ctx, noteText, x0, y0 + ph + 22, pw, 2, 13);
    return { x0, y0, pw, ph, rowH };
  }

  const top = opts.top || 140;
  const bottom = opts.bottom || 86;
  const labelCap = opts.labelCap || 700;
  const ph = CH - top - bottom;
  const rowH = ph / Math.max(1, rows.length);
  const labelPx = Math.min(32, Math.max(20, Math.floor(rowH * 0.82)));
  ctx.save();
  ctx.font = fontAt(labelPx);
  const maxLabelW = Math.max(...rows.map((r) => ctx.measureText(r.label).width));
  const maxValueW = Math.max(...labels.map((t) => ctx.measureText(t).width));
  ctx.restore();
  const labelW = Math.min(Math.max(320, Math.ceil(maxLabelW) + 46), labelCap);
  const rightW = Math.min(Math.max(110, Math.ceil(maxValueW) + 34), 360);
  const x0 = labelW, y0 = top, pw = CW - labelW - rightW;
  const max = Math.max(1, ...rows.map((r) => r.value));
  const barH = Math.min(56, Math.max(10, rowH * 0.62));
  ctx.save();
  ctx.beginPath(); ctx.rect(0, y0, CW, ph); ctx.clip();
  rows.forEach((r, i) => {
    const cy = y0 + rowH * (i + 0.5);
    const width = (r.value / max) * pw;
    ctx.textAlign = "right"; ctx.textBaseline = "middle";
    ctx.fillStyle = C.text;
    ctx.font = fontAt(labelPx);
    ctx.fillText(xFitText(ctx, r.label, x0 - 28), x0 - 18, cy + 1);
    ctx.fillStyle = r.color || color;
    xRoundRect(ctx, x0, cy - barH / 2, width, barH, Math.min(8, barH * 0.25)); ctx.fill();
    ctx.textAlign = "left"; ctx.fillStyle = C.text;
    ctx.font = fontAt(labelPx);
    ctx.fillText(labels[i], x0 + width + 12, cy + 1);
  });
  ctx.restore();
  xFrame(ctx, x0, y0, pw, ph);
  if (noteText) {
    let notePx = 22;
    ctx.font = `600 ${notePx}px 'Segoe UI', Arial, sans-serif`;
    let noteW = ctx.measureText(noteText).width;
    const maxNoteW = CW - 80;
    if (noteW > maxNoteW) {
      notePx = Math.max(14, Math.floor(notePx * maxNoteW / noteW));
      ctx.font = `600 ${notePx}px 'Segoe UI', Arial, sans-serif`;
      noteW = ctx.measureText(noteText).width;
    }
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillStyle = X_SOFT;
    ctx.fillText(noteText, Math.min(x0, CW - 40 - noteW), y0 + ph + 38);
  }
  return { x0, y0, pw, ph, rowH };
}

function prepReviews() {
  const byYear = new Map();
  const tiers = new Map();
  for (const g of X.games) {
    const tier = g.scoreDesc || "Unknown";
    tiers.set(tier, (tiers.get(tier) || 0) + 1);
    if (g.total === null || g.total <= 0 || g.positive === null || g.negative === null) continue;
    let r = byYear.get(g.year);
    if (!r) { r = { positive: 0, mixed: 0, negative: 0, votes: 0 }; byYear.set(g.year, r); }
    const votes = g.positive + g.negative;
    r.votes += votes;
    const ratio = g.positive / votes;
    r[ratio >= 0.7 ? "positive" : ratio >= 0.4 ? "mixed" : "negative"] += votes;
  }
  D.reviewMix = X.years.map((y) => {
    const r = byYear.get(y) || { positive: 0, mixed: 0, negative: 0, votes: 0 };
    return r.votes ? { positive: r.positive * 100 / r.votes, mixed: r.mixed * 100 / r.votes, negative: r.negative * 100 / r.votes } : null;
  });
  D.reviewTiers = [...tiers.entries()].sort((a, b) => b[1] - a[1]);
}

function prepTopPublishers() {
  const totals = new Map(), yearly = new Map();
  for (const g of X.games) {
    for (const pub of X.pubs.get(g.appid) || []) {
      totals.set(pub, (totals.get(pub) || 0) + 1);
      let row = yearly.get(g.year);
      if (!row) { row = new Map(); yearly.set(g.year, row); }
      row.set(pub, (row.get(pub) || 0) + 1);
    }
  }
  D.topPublishers = xTopRows(totals, 20);
  D.publisherShare = {
    publishers: xTopRows(totals, 8).map((r) => r.label), yearly,
    unique: totals.size,
  };
  const pubDef = CHARTS.find((chart) => chart.id === "publisherTimeline");
  if (pubDef) pubDef.colors = D.publisherShare.publishers.map((name, i) => ({ key: `series${i}`, label: name, def: XPAL[i] }));
}

function prepPlayers() {
  D.topPlayers = xRankedGames((g) => g.players, 15);
  D.avgPlayers = xRankedGames((g) => g.avgPlayers, 15);
  const counts = { zero: 0, positive: 0, unknown: 0 };
  for (const g of X.games) {
    if (g.players === null) counts.unknown++;
    else if (g.players <= 0) counts.zero++;
    else counts.positive++;
  }
  D.playerTail = counts;
  D.playersOverTime = [...X.snaps.entries()].map(([appid, arr]) => ({
    appid, name: X.byAppid.get(appid).name, snaps: arr,
  })).filter((g) => g.snaps.length >= 2)
    .sort((a, b) => b.snaps.length - a.snaps.length).slice(0, 8);
  const otDef = CHARTS.find((chart) => chart.id === "playersOverTime");
  if (otDef) otDef.colors = D.playersOverTime.map((g, i) => ({ key: `series${i}`, label: g.name, def: XPAL[i] }));
}

function prepCalendar() {
  const monthCounts = new Array(12).fill(0);
  const heat = new Map();
  for (const g of X.games) {
    monthCounts[g.month - 1]++;
    heat.set(`${g.year}-${g.month}`, (heat.get(`${g.year}-${g.month}`) || 0) + 1);
  }

  D.monthCounts = monthCounts;
  D.monthHeat = heat;
  const ordered = X.games.slice().sort((a, b) =>
    a.year - b.year || a.month - b.month || a.day - b.day || a.appid.localeCompare(b.appid));
  D.milestones = [10000, 50000, 100000].map((target) => {
    const g = ordered[target - 1];
    return g ? { target, label: g.name, date: `${g.year}-${String(g.month).padStart(2, "0")}-${String(g.day).padStart(2, "0")}` } : null;
  }).filter(Boolean);
}

function xRegisterDefs() {
  for (const def of CHARTS) {
    const canvas = document.getElementById(`${def.id}Canvas`);
    const controls = document.getElementById(`${def.id}Controls`);
    if (!canvas || !controls) throw new Error(`Missing chart elements for ${def.id}`);
    const colorInputs = [];
    const colors = document.createElement("span");
    colors.className = "colors";
    for (const color of def.colors || []) {
      const label = document.createElement("label");
      label.className = "color";
      label.textContent = color.label;
      const input = document.createElement("input");
      input.type = "color";
      input.value = color.def;
      input.title = `Color for ${color.label}`;
      input.addEventListener("input", () => {
        chartColors[def.id][color.key] = input.value;
        anims[def.id].draw(anims[def.id].p);
      });
      label.appendChild(input); colors.appendChild(label); colorInputs.push(input);
    }
    controls.insertBefore(colors, controls.querySelector(".axisgroup"));
    if (def.useAxis === false) controls.querySelector(".axisgroup").hidden = true;
    const axisGroup = {
      size: controls.querySelector('[data-control="axis-size"]'),
      sizeVal: controls.querySelector('[data-control="axis-size-value"]'),
      bold: controls.querySelector('[data-control="axis-bold"]'),
      color: controls.querySelector('[data-control="axis-color"]'),
      ylabel: controls.querySelector('[data-control="axis-ylabel"]'),
    };
    registerExtraChart(def, canvas, {
      playBtn: controls.querySelector('[data-control="play"]'),
      restartBtn: controls.querySelector('[data-control="restart"]'),
      durSlider: controls.querySelector('[data-control="duration"]'),
      durVal: controls.querySelector('[data-control="duration-value"]'),
      exportBtn: controls.querySelector('[data-control="export"]'),
      exportStatus: controls.querySelector('[data-control="status"]'),
      recBadge: controls.querySelector('[data-control="badge"]'),
      layout: controls.querySelector('[data-control="layout"]'),
      colorInputs, axisGroup,
    }, extraAxis);
    controls.querySelector('[data-control="duration"]').addEventListener("input", (event) => {
      const slider = event.currentTarget;
      controls.querySelector('[data-control="duration-value"]').value = slider.value;
    });
  }
}

function buildExtraCharts() {
  const groups = [
    { title: "1. Composition: what kinds of games are released?", description: "Genre shares, genre rankings, Steam features and free-to-play releases." },
    { title: "2. Price", description: "Current listed prices are not necessarily launch prices; amounts are USD." },
    { title: "3. Reception & publishers", description: "Review and player metrics are snapshots collected at different times." },
    { title: "4. Players & the long tail", description: "Player counts are observations during data fetches, not simultaneous live counts." },
    { title: "5. Season & calendar", description: "Release dates are filtered to today; 2003 and the current year are partial." },
  ];
  const main = document.querySelector("main");
  const sections = groups.map((group) => {
    const section = document.createElement("section");
    section.className = "chart-category";
    section.innerHTML = `<div class="category-head"><h2>${group.title}</h2><p>${group.description}</p></div>`;
    main.appendChild(section);
    return section;
  });
  for (const def of CHARTS) {
    const playbackHidden = def.animated === false ? " hidden" : "";
    const card = document.createElement("article");
    card.className = "card";
    card.innerHTML = `    <div class="card-head"><h2>${def.title}</h2><span data-control="badge" class="badge" hidden>⏺ Recording…</span></div>
      <div class="controls chart-controls" id="${def.id}Controls">
        <button data-control="play" class="btn" title="Play / pause"${playbackHidden}>▶ Play</button>
        <button data-control="restart" class="btn" title="Restart from the beginning"${playbackHidden}>⟲ Restart</button>
        <label class="dur"${playbackHidden}>Duration <input data-control="duration" type="range" min="10" max="120" step="5" value="60"><output data-control="duration-value">60</output> s</label>
        <label class="layout" title="Default = full 16:9 frame; Blackbars = compact centered 9:16 column with black side bars for YouTube Shorts">Layout
          <select data-control="layout">
            <option value="default">Default</option>
            <option value="blackbars">Blackbars (9:16)</option>
          </select>
        </label>
        <span class="axisgroup" title="X/Y axis values of the extra charts: size, bold, color and the y-axis label"><label class="as-size">Axis <input data-control="axis-size" type="range" min="10" max="44" step="1" value="${extraAxis.size}"><output data-control="axis-size-value">${extraAxis.size}</output></label>
          <label class="tick">Bold <input data-control="axis-bold" type="checkbox"${extraAxis.bold ? " checked" : ""}></label>
          <label class="color">Color <input data-control="axis-color" type="color" value="${extraAxis.color}"></label>
          <label class="tick">Y label <input data-control="axis-ylabel" type="checkbox"${extraAxis.yLabel ? " checked" : ""}></label></span>
        <button data-control="export" class="btn primary">⬇ Export MP4</button><span data-control="status" class="status" hidden></span>
      </div>
      <div class="canvas-wrap"><canvas id="${def.id}Canvas" width="${CW}" height="${CH}"></canvas></div>
      <p class="foot" data-foot>Loading…</p><p class="hint">${def.hint}</p>`;
    sections[def.category].appendChild(card);
    def._footEl = card.querySelector("[data-foot]");
  }
  xRegisterDefs();
  for (const def of CHARTS) {
    def._footEl.textContent = def.foot ? def.foot() : "";
  }
  for (const anim of Object.values(anims)) anim.draw(anim.p);
}

function xDrawReviewMix(p, cv) {
  const ctx = cv.getContext("2d"); xBgTitle(ctx, "Review mix by release year (share of review votes)");
  if (!X.ready || !D.reviewMix) return;
  const series = ["positive", "mixed", "negative"].map((name) => ({
    name: name[0].toUpperCase() + name.slice(1),
    color: chartColors.reviewMix[name],
    values: D.reviewMix.map((r) => r ? r[name] : null),
  }));
  xLineChart(ctx, series, { p, percent: true, yLabel: "Share of votes", format: fmtInt });
}

function xDrawReviewTiers(p, cv) {
  const ctx = cv.getContext("2d"); xBgTitle(ctx, "Review score tiers (snapshot)");
  if (!X.ready) return;
  const order = ["Overwhelmingly Positive", "Very Positive", "Positive", "Mostly Positive", "Mixed", "Mostly Negative", "Negative", "Very Negative", "Overwhelmingly Negative", "No user reviews"];
  const counts = new Map(D.reviewTiers || []);
  const rows = [...order.filter((name) => counts.has(name)), ...[...counts.keys()].filter((name) => !order.includes(name))]
    .map((label) => ({ label, value: counts.get(label) }));
  xDrawCategoryBars(ctx, rows, chartColors.reviewTiers.bar, fmtInt, "", "Games by current Steam review description; snapshot values");
}

function xDrawPublisherTimeline(p, cv) {
  const d = D.publisherShare;
  const ctx = cv.getContext("2d"); xBgTitle(ctx, "Top publishers by release year");
  if (!X.ready || !d) return;
  const series = d.publishers.map((name, i) => ({
    name,
    color: chartColors.publisherTimeline[`series${i}`] || XPAL[i],
    values: X.years.map((y) => d.yearly.get(y)?.get(name) || 0),
  }));
  xLineChart(ctx, series, { p, yLabel: "Games", percent: false, format: (v) => fmtInt(Math.round(v)) });
}

function xDrawPlayersOverTime(p, cv) {
  const ctx = cv.getContext("2d");
  xBgTitle(ctx, "Player-count snapshots over time (selected games)");
  if (!X.ready || !D.playersOverTime) return;
  const compact = chartView.compact;
  const d = D.playersOverTime;
  if (!d.length) {
    ctx.fillStyle = X_SOFT; ctx.font = `600 ${compact ? 18 : 28}px 'Segoe UI', Arial, sans-serif`; ctx.textAlign = "center";
    ctx.fillText("No games have multiple player snapshots in this dataset.", CW / 2, 260);
    return;
  }
  const all = d.flatMap((g) => g.snaps.map((s) => s.p));
  const max = Math.max(1, ...all);
  const start = Math.min(...d.flatMap((g) => g.snaps.map((s) => s.t)));
  const end = Math.max(...d.flatMap((g) => g.snaps.map((s) => s.t)));
  if (!Number.isFinite(start) || !Number.isFinite(end)) return;
  const colors = d.map((g, i) => chartColors.playersOverTime[`series${i}`] || XPAL[i]);
  const legendBottom = xLegend(ctx, d.map((g, i) => ({ label: g.name, color: colors[i] })), 108, 22);
  const M = compact
    ? { l: xPlotLeft(140), r: xPlotRight(70), t: Math.ceil(legendBottom) + 24, b: 88 }
    : { l: xPlotLeft(140), r: 70, t: Math.max(164, Math.ceil(legendBottom) + 26), b: 102 };
  const x0 = M.l, y0 = M.t, pw = CW - M.l - M.r, ph = CH - M.t - M.b;
  const scale = xNiceScale(max, 5, 1.05);
  const Y = xGridY(ctx, x0, y0, pw, ph, scale.ymax, scale.ticks, (v) => fmtInt(Math.round(v)));
  const span = Math.max(1, end - start);
  const tx = (t) => x0 + ((t - start) / span) * pw;
  // Vaste datum-ticklijnen op de x-as: fetch-tijd, niet release-tijd.
  ctx.font = xAxisFont();
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const startYear = new Date(start).getUTCFullYear();
  const tickN = compact ? 3 : 6;
  for (let i = 0; i <= tickN; i++) {
    const t = start + span * i / tickN;
    const x = tx(t);
    ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y0 + ph); ctx.stroke();
    const dt = new Date(t);
    const label = `${dt.getUTCDate()} ${MONTHS_FULL[dt.getUTCMonth()].slice(0, 3)}${(i === 0 || dt.getUTCFullYear() !== startYear) ? " " + dt.getUTCFullYear() : ""}`;
    ctx.fillStyle = extraAxis.color;
    ctx.fillText(label, x, y0 + ph + (compact ? 30 : 40));
  }
  xFrame(ctx, x0, y0, pw, ph);
  const latestT = start + span * xEase(p);
  for (let i = 0; i < d.length; i++) {
    const samples = d[i].snaps.filter((s) => s.t <= latestT);
    if (!samples.length) continue;
    const stride = Math.max(1, Math.ceil(samples.length / 4000));
    ctx.beginPath();
    let started = false;
    for (let j = 0; j < samples.length; j += stride) {
      const s = samples[j];
      if (!started) { ctx.moveTo(tx(s.t), Y(s.p)); started = true; } else ctx.lineTo(tx(s.t), Y(s.p));
    }
    if (started && (samples.length - 1) % stride !== 0) {
      const last = samples[samples.length - 1];
      ctx.lineTo(tx(last.t), Y(last.p));
    }
    ctx.strokeStyle = colors[i]; ctx.lineWidth = 4; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.stroke();
    if (samples.length <= 60) {
      ctx.fillStyle = colors[i];
      for (const s of samples) { ctx.beginPath(); ctx.arc(tx(s.t), Y(s.p), 4, 0, Math.PI * 2); ctx.fill(); }
    }
  }
  const noteTxt = `Fetch dates (UTC) from ${fmtDateISO(start)} to ${fmtDateISO(end)} · snapshots are unevenly spaced`;
  if (compact) {
    drawWrappedNote(ctx, noteTxt, x0, y0 + ph + 48, pw, 2, 13);
  } else {
    ctx.fillStyle = X_SOFT; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.font = "600 22px 'Segoe UI', Arial, sans-serif";
    ctx.fillText(noteTxt, x0, y0 + ph + 78);
  }
}

function xDrawPlayerTail(p, cv) {
  const ctx = cv.getContext("2d"); xBgTitle(ctx, "The long tail: games by latest player-count availability");
  if (!X.ready || !D.playerTail) return;
  const rows = [
    { label: "0 players at last fetch", value: D.playerTail.zero, color: chartColors.playerLongTail.zero },
    { label: "1+ players at last fetch", value: D.playerTail.positive, color: chartColors.playerLongTail.positive },
    { label: "No player count", value: D.playerTail.unknown, color: chartColors.playerLongTail.unknown },
  ];
  xDrawCategoryBars(ctx, rows, "", (v) => `${fmtInt(v)} (${(v * 100 / X.games.length).toFixed(1)}%)`, "", "A zero count is a fetch-time observation, not proof nobody ever played the game.");
}

function xDrawHeatmap(p, cv) {
  const ctx = cv.getContext("2d"); xBgTitle(ctx, "Steam game releases by year and month");
  if (!X.ready || !D.monthHeat) return;
  const compact = chartView.compact;
  const n = X.years.length;
  ctx.font = xAxisFont();
  const x0 = compact
    ? Math.ceil(ctx.measureText(String(X.lastYear)).width) + 20
    : Math.max(110, Math.ceil(ctx.measureText(String(X.lastYear)).width) + 46);
  const cw = (CW - x0 - (compact ? 12 : 60)) / 12;
  const y0 = compact ? 104 : 150;
  const ch = compact
    ? Math.min(30, (CH - y0 - 92) / n)
    : Math.min(36, (CH - y0 - 112) / n);
  const max = Math.max(1, ...D.monthHeat.values());
  const monthPx = compact
    ? Math.max(10, Math.min(14, Math.round(extraAxis.size * 0.5)))
    : Math.max(16, Math.min(26, extraAxis.size - 4));
  ctx.fillStyle = extraAxis.color;
  ctx.font = `${extraAxis.bold ? 700 : 500} ${monthPx}px 'Segoe UI', Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  for (let m = 1; m <= 12; m++) {
    ctx.fillText(MONTHS_FULL[m - 1].slice(0, 3), x0 + (m - 0.5) * cw, y0 - (compact ? 12 : 16));
  }
  ctx.font = xAxisFont();
  ctx.textAlign = "right";
  const yShift = Math.round(xAxisPx() * 0.35);
  for (let yi = 0; yi < n; yi++) {
    const y = X.years[yi];
    ctx.fillStyle = extraAxis.color;
    ctx.fillText(String(y), x0 - (compact ? 6 : 14), y0 + yi * ch + ch / 2 + yShift);
    for (let m = 1; m <= 12; m++) {
      const v = D.monthHeat.get(`${y}-${m}`) || 0;
      const alpha = 0.1 + (v / max) * 0.9;
      ctx.fillStyle = withAlpha(chartColors.releaseHeatmap.high, alpha);
      ctx.fillRect(x0 + (m - 1) * cw + 2, y0 + yi * ch + 1, cw - 4, Math.max(1, ch - 2));
    }
  }
  const noteTxt = "Brighter cells represent more releases; the first and current years are partial.";
  if (compact) {
    drawWrappedNote(ctx, noteTxt, x0, y0 + n * ch + 28, CW - x0 - 12, 2, 12);
  } else {
    ctx.fillStyle = X_SOFT; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.font = "600 22px 'Segoe UI', Arial, sans-serif";
    ctx.fillText(noteTxt, x0, y0 + n * ch + 40);
  }
}

function xDrawMilestones(p, cv) {
  const ctx = cv.getContext("2d"); xBgTitle(ctx, "Steam catalog milestones");
  if (!X.ready || !D.milestones) return;
  const rows = D.milestones.map((m) => ({ label: `${fmtInt(m.target)}th game · ${m.date} · ${m.label}`, value: m.target }));
  const noteTxt = `Based on ${fmtInt(X.games.length)} released games with valid dates up to ${X.today}.`;
  if (chartView.compact) {
    ctx.fillStyle = C.text; ctx.font = "800 24px 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.fillText(`${fmtInt(X.games.length)} games in this catalog`, 18, 96);
    xDrawCategoryBars(ctx, rows, chartColors.milestones.color, (v) => fmtInt(v), "", noteTxt, { top: 126 });
    return;
  }
  const layout = xDrawCategoryBars(ctx, rows, chartColors.milestones.color, (v) => fmtInt(v), "", noteTxt, { top: 176, labelCap: 900 });
  ctx.fillStyle = C.text; ctx.font = "800 46px 'Segoe UI', Arial, sans-serif"; ctx.textAlign = "left";
  ctx.fillText(`${fmtInt(X.games.length)} games in this catalog`, layout.x0, 136);
}

/* =====================================================================
 * Grafiekdefinities + tekenfuncties
 * ===================================================================== */

const CHARTS = [];

/* ---- 1.3 Feature adoption per year ---------------------------------- */
CHARTS.push({
  id: "featureAdoption", category: 0,
  title: "Feature adoption per year (% of releases)",
  fileBase: "steam_feature_adoption_per_year",
  colors: X_FEATURES.map((f) => ({ key: f.label, label: f.label, def: f.color })),
  hint: "Share of each year's releases that Steam lists with the category. Co-op counts Co-op, Online Co-op and Shared/Split Screen Co-op.",
  prepare: prepFeatureAdoption,
  foot() {
    if (!D.featureAdoption) return "";
    return "Share of the releases of that year (up to " + X.today + ") · Steam categories (Early Access also via genre) · 2026 is partial";
  },
  draw(p, cv) {
    const ctx = cv.getContext("2d");
    xBgTitle(ctx, this.title);
    if (!X.ready || !D.featureAdoption) return;
    const d = D.featureAdoption;
    const n = X.years.length;
    const compact = chartView.compact;
    const legendBottom = xLegend(ctx, X_FEATURES.map((f, i) => ({ label: f.label, color: chartColors.featureAdoption[f.label] })), 108, 23);
    const M = compact
      ? { l: xPlotLeft(120), r: xPlotRight(60), t: Math.ceil(legendBottom) + 70, b: 70 }
      : { l: xPlotLeft(120), r: 60, t: Math.max(164, Math.ceil(legendBottom) + 26), b: 90 };
    const x0 = M.l, y0 = M.t, pw = CW - M.l - M.r, ph = CH - M.t - M.b;
    const cur = xYearCursor(p);
    const curPos = (cur.year - X.firstYear) + cur.frac;
    const xc = x0 + Math.min(1, curPos / (n - 1)) * pw;

    if (compact) drawYearProgressBar(ctx, x0, pw, y0 - 28, p, cur.year, X.firstYear, X.lastYear);
    xYLabel(ctx, "% of releases", y0, ph);

    const maxV = Math.max(...d.values.flat(), 1);
    const ymax = Math.min(100, niceStep(maxV * 1.15));
    const ticks = [];
    for (let v = 0; v <= ymax + 1e-9; v += ymax / 5) ticks.push(v);
    const Y = xGridY(ctx, x0, y0, pw, ph, ymax, ticks, (v) => Math.round(v) + "%");
    xFrame(ctx, x0, y0, pw, ph);
    xYearLabelsSpread(ctx, x0, y0 + ph + (compact ? 30 : 40), pw);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, Math.max(0, xc - x0), ph);
    ctx.clip();
    for (let s = 0; s < X_FEATURES.length; s++) {
      const col = chartColors.featureAdoption[X_FEATURES[s].label];
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = x0 + (i / (n - 1)) * pw;
        const y = Y(d.values[i][s]);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();
      for (let i = 0; i < n; i++) {
        const x = x0 + (i / (n - 1)) * pw;
        if (x > xc + 1) break;
        ctx.beginPath();
        ctx.arc(x, Y(d.values[i][s]), 5, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
      }
    }
    ctx.restore();
  },
});

/* ---- 2. Free-to-play share per year --------------------------------- */
CHARTS.push({
  id: "freeShare", category: 0,
  title: "Free-to-play share of releases per year",
  fileBase: "steam_f2p_share_per_year",
  colors: [
    { key: "paid", label: "Paid", def: "#5b3a8f" },
    { key: "free", label: "Free", def: "#1f7f4d" },
  ],
  hint: "Each column is 100% of that year's releases, split into paid and free-to-play; the paid and free shares are shown as percentages on the bars. The year in the top-left shows the year the cursor is in.",
  prepare: prepFreeShare,
  foot() {
    if (!D.freeShare) return "";
    return "100% stacked per release year up to " + X.today + " · 2026 is partial · first year (2003) is partial";
  },
  draw(p, cv) {
    const ctx = cv.getContext("2d");
    xBgTitle(ctx, this.title);
    if (!X.ready || !D.freeShare) return;
    const d = D.freeShare;
    const n = X.years.length;
    const compact = chartView.compact;
    const M = compact
      ? { l: xPlotLeft(120), r: xPlotRight(50), t: 204, b: 74 }
      : { l: xPlotLeft(120), r: 50, t: 226, b: 100 };
    const x0 = M.l, y0 = M.t, pw = CW - M.l - M.r, ph = CH - M.t - M.b;
    const slot = pw / n;
    const barW = slot * (compact ? 0.7 : 0.62);
    const cur = xYearCursor(p);
    const curIdx = cur.year - X.firstYear;

    xLegend(ctx, [
      { label: "Paid", color: chartColors.freeShare.paid },
      { label: "Free-to-play", color: chartColors.freeShare.free },
    ], 108, 23);
    xYLabel(ctx, "Share of releases", y0, ph);

    const Y = xGridY(ctx, x0, y0, pw, ph, 100, [0, 25, 50, 75, 100], (v) => v + "%");
    xFrame(ctx, x0, y0, pw, ph);
    xYearLabelsSlot(ctx, x0, y0 + ph + (compact ? 30 : 40), pw, n);

    const freePct = d.values.map((v) => Math.round(v.free));
    const freeLabels = freePct.map((v) => v + "%");
    const paidLabels = freePct.map((v) => (100 - v) + "%");
    let pctPx = 22;
    const fitPct = () => {
      ctx.font = `700 ${pctPx}px 'Segoe UI', Arial, sans-serif`;
      const w = Math.max(...freeLabels.map((t) => ctx.measureText(t).width));
      return w <= slot - 2;
    };
    while (pctPx > 12 && !fitPct()) pctPx--;
    const pctFont = `700 ${pctPx}px 'Segoe UI', Arial, sans-serif`;
    const pctPad = 6;

    for (let i = 0; i < n; i++) {
      if (i > curIdx) break;
      const grow = i === curIdx ? xEase(cur.frac) : 1;
      const v = d.values[i];
      const cx = x0 + slot * (i + 0.5);
      const freeH = (v.free / 100) * ph * grow;
      const paidH = ((100 - v.free) / 100) * ph * grow;
      const base = y0 + ph;
      ctx.fillStyle = chartColors.freeShare.paid;
      ctx.fillRect(cx - barW / 2, base - paidH, barW, paidH);
      ctx.fillStyle = chartColors.freeShare.free;
      ctx.fillRect(cx - barW / 2, base - paidH - freeH, barW, freeH);
      if (!compact && grow > 0.55) {
        ctx.font = pctFont;
        ctx.textAlign = "center";
        ctx.fillStyle = C.text;
        if (paidH >= pctPx + pctPad * 2) {
          ctx.textBaseline = "middle";
          ctx.fillText(paidLabels[i], cx, base - paidH / 2 + 1);
        }
        if (freeH >= pctPx + pctPad * 2) {
          ctx.textBaseline = "middle";
          ctx.fillText(freeLabels[i], cx, base - paidH - freeH / 2 + 1);
        } else if (v.free > 0) {
          ctx.textBaseline = "alphabetic";
          ctx.fillText(freeLabels[i], cx, base - paidH - freeH - 8);
        }
      }
    }

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = C.text;
    if (compact) {
      ctx.font = "800 52px 'Segoe UI', Arial, sans-serif";
      ctx.fillText(String(cur.year), x0, 158);
      const curV = d.values[curIdx] || { free: 0 };
      const paid = Math.round(100 - curV.free);
      const free = Math.round(curV.free);
      ctx.font = "700 16px 'Segoe UI', Arial, sans-serif";
      ctx.fillText(`Paid ${paid}% · Free-to-play ${free}%`, x0, 182);
    } else {
      ctx.font = "800 88px 'Segoe UI', Arial, sans-serif";
      ctx.fillText(String(cur.year), x0, 168);
    }
  },
});

/* ---- 2.1 Price distribution ----------------------------------------- */
CHARTS.push({
  id: "priceDist", category: 1,
  title: "Price distribution (USD list price)",
  fileBase: "steam_price_distribution",
  colors: [{ key: "bar", label: "Color", def: "#66c0f4" }],
  hint: "Cumulative price distribution of paid USD games released from 2003 through today; list price before discount (price_initial_fmt) at fetch time; free games and non-USD prices are excluded.",
  prepare: prepPriceDist,
  foot() {
    if (!D.priceDist) return "";
    return fmtInt(D.priceDist.n) + " paid USD games up to " + X.today + " · cumulative by release date · list price at fetch time, not launch price";
  },
  draw(p, cv) {
    const ctx = cv.getContext("2d");
    xBgTitle(ctx, this.title);
    if (!X.ready || !D.priceDist) return;
    const d = D.priceDist;
    const n = d.counts.length;
    const compact = chartView.compact;
    const M = compact
      ? { l: xPlotLeft(130), r: xPlotRight(60), t: 140, b: 76 }
      : { l: xPlotLeft(130), r: 60, t: 170, b: 100 };
    const x0 = M.l, y0 = M.t, pw = CW - M.l - M.r, ph = CH - M.t - M.b;
    const slot = pw / n;
    const barW = Math.min(slot * 0.55, 190);
    const tCur = state.tMin + p * (state.tMax - state.tMin);
    const cur = d.bandTimes.map((arr) => xCountLE(arr, tCur));
    const totalCur = cur.reduce((sum, v) => sum + v, 0);
    const maxNow = Math.max(0, ...cur);

    /* Mini-tijdlijn 2003..lastYear i.p.v. de grote maand-jaar-kop: een dunne
     * voortgangsbalk met jaar-tics, een pijltje en alleen het lopende JAAR
     * erboven (geen maand). Zo valt de kop niet constant op tijdens de
     * animatie terwijl je wel ziet waar de cursor zit. */
    const trackY = compact ? 100 : 116, trackH = compact ? 5 : 6;
    const trackL = x0, trackR = x0 + pw;
    const curYear = new Date(tCur).getUTCFullYear();
    const xCur = trackL + (trackR - trackL) * p;
    const nYears = X.lastYear - X.firstYear;
    ctx.save();
    ctx.fillStyle = "rgba(199,213,224,0.16)";
    xRoundRect(ctx, trackL, trackY - trackH / 2, trackR - trackL, trackH, trackH / 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(199,213,224,0.22)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= nYears; i++) {
      const tx = trackL + (i / nYears) * (trackR - trackL);
      ctx.beginPath();
      ctx.moveTo(tx, trackY + trackH / 2 + 2);
      ctx.lineTo(tx, trackY + trackH / 2 + (compact ? 5 : 7));
      ctx.stroke();
    }
    ctx.fillStyle = chartColors.priceDist.bar;
    if (xCur > trackL + 0.5) {
      xRoundRect(ctx, trackL, trackY - trackH / 2, xCur - trackL, trackH, trackH / 2);
      ctx.fill();
    }
    const mk = compact ? 7 : 10, mh = compact ? 12 : 18;
    ctx.beginPath();
    ctx.moveTo(xCur, trackY - 1);
    ctx.lineTo(xCur - mk, trackY - mh);
    ctx.lineTo(xCur + mk, trackY - mh);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.text;
    ctx.font = compact ? "700 16px 'Segoe UI', Arial, sans-serif" : "700 24px 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(String(curYear), Math.min(Math.max(xCur, trackL + (compact ? 18 : 26)), trackR - (compact ? 18 : 26)), trackY - (compact ? 16 : 24));
    ctx.fillStyle = X_SOFT;
    ctx.font = compact ? "700 12px 'Segoe UI', Arial, sans-serif" : "700 20px 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(String(X.firstYear), trackL, trackY + (compact ? 18 : 30));
    ctx.textAlign = "right";
    ctx.fillText(String(X.lastYear), trackR, trackY + (compact ? 18 : 30));
    ctx.restore();

    /* Dynamische y-as: zoomt vloeiend mee met de hoogste cumulatieve balk
     * (zelfde aanpak als de per-jaar-grafiek), zodat de balken in de vroege
     * jaren ook duidelijk zichtbaar groeien. */
    const transW = Y_TRANS_MS / (anims.priceDist?.durMs || 30000);
    const ySteps = mergeYTrans(d.priceTrans, transW);
    const trans = yTransitionAt(ySteps, p);
    const e = trans ? Math.min(1, Math.max(0, (p - trans.p) / transW)) : 0;
    const zoomed = p >= 1
      ? (ySteps.length ? ySteps[ySteps.length - 1].to : xPriceYCeil(maxNow))
      : (trans ? trans.from + (trans.to - trans.from) * (e * e * (3 - 2 * e))
               : (ySteps.length ? ySteps[0].from : xPriceYCeil(maxNow)));
    const ymax = Math.max(zoomed, maxNow * 1.03);
    const yStep = niceStep(ymax / 6);
    const ticks = [];
    for (let v = 0; v <= ymax + 1e-9; v += yStep) ticks.push(v);

    xYLabel(ctx, "Games", y0, ph);
    xGridY(ctx, x0, y0, pw, ph, ymax, ticks, (v) => fmtInt(Math.round(v)));
    xFrame(ctx, x0, y0, pw, ph);

    const slotW = slot - 4;
    const cntPx = compact ? xFitFont(ctx, cur.map((v) => fmtInt(v)), slotW, 18, 9, 700) : 30;
    const pctPx = compact ? xFitFont(ctx, cur.map((v) => (totalCur ? (v * 100) / totalCur : 0).toFixed(1) + "%"), slotW, 13, 8, 600) : 22;
    const bandPx = compact ? xFitFont(ctx, X_PRICE_BANDS.map((b) => b.label), slotW, 13, 8, extraAxis.bold ? 700 : 500) : 0;
    for (let i = 0; i < n; i++) {
      const cx = x0 + slot * (i + 0.5);
      const h = (cur[i] / ymax) * ph;
      ctx.fillStyle = chartColors.priceDist.bar;
      xRoundRect(ctx, cx - barW / 2, y0 + ph - h, barW, h, 8);
      ctx.fill();
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = C.text;
      ctx.font = `700 ${cntPx}px 'Segoe UI', Arial, sans-serif`;
      ctx.fillText(fmtInt(cur[i]), cx, y0 + ph - h - (compact ? 10 : 18));
      ctx.fillStyle = X_SOFT;
      ctx.font = `600 ${pctPx}px 'Segoe UI', Arial, sans-serif`;
      ctx.fillText((totalCur ? (cur[i] * 100) / totalCur : 0).toFixed(1) + "%", cx, y0 + ph - h - (compact ? 28 : 52));
      ctx.fillStyle = extraAxis.color;
      ctx.font = compact ? `${extraAxis.bold ? 700 : 500} ${bandPx}px 'Segoe UI', Arial, sans-serif` : xAxisFont();
      ctx.fillText(X_PRICE_BANDS[i].label, cx, y0 + ph + (compact ? 30 : 42));
    }
  },
});

/* ---- 2.2 Median & average price per year ---------------------------- */
CHARTS.push({
  id: "priceTrend", category: 1,
  title: "Median & average list price per release year",
  fileBase: "steam_price_trend_per_year",
  colors: [
    { key: "median", label: "Median", def: "#66c0f4" },
    { key: "mean", label: "Average", def: "#f1c40f" },
  ],
  hint: "List price at fetch time (not the launch price) of paid USD games, grouped by release year. Early years have very few games.",
  prepare: prepPriceTrend,
  foot() {
    if (!D.priceTrend) return "";
    return "Paid USD games with a USD list price · price at fetch time, not at release · early years have few games (e.g. 2003: " +
      fmtInt(D.priceTrend.count[0]) + ", 2004: " + fmtInt(D.priceTrend.count[1]) + ")";
  },
  draw(p, cv) {
    const ctx = cv.getContext("2d");
    xBgTitle(ctx, this.title);
    if (!X.ready || !D.priceTrend) return;
    const d = D.priceTrend;
    const n = X.years.length;
    const compact = chartView.compact;
    const legendBottom = xLegend(ctx, [
      { label: "Median", color: chartColors.priceTrend.median },
      { label: "Average", color: chartColors.priceTrend.mean },
    ], 108, 23);
    const M = compact
      ? { l: xPlotLeft(130), r: xPlotRight(60), t: Math.ceil(legendBottom) + 70, b: 70 }
      : { l: xPlotLeft(130), r: 60, t: Math.max(164, Math.ceil(legendBottom) + 26), b: 90 };
    const x0 = M.l, y0 = M.t, pw = CW - M.l - M.r, ph = CH - M.t - M.b;
    const cur = xYearCursor(p);
    const curPos = (cur.year - X.firstYear) + cur.frac;
    const xc = x0 + Math.min(1, curPos / (n - 1)) * pw;
    if (compact) drawYearProgressBar(ctx, x0, pw, y0 - 28, p, cur.year, X.firstYear, X.lastYear);
    const maxV = Math.max(...d.median.filter((v) => v !== null), ...d.mean.filter((v) => v !== null), 1);
    const scale = xNiceScale(maxV, 5, 1.05);
    const ymax = scale.ymax;
    const ticks = scale.ticks;

    xYLabel(ctx, "USD list price", y0, ph);

    const Y = xGridY(ctx, x0, y0, pw, ph, ymax, ticks,
      (v) => "$" + (Math.abs(v - Math.round(v)) < 1e-6 ? Math.round(v) : v.toFixed(1)));
    xFrame(ctx, x0, y0, pw, ph);
    xYearLabelsSpread(ctx, x0, y0 + ph + (compact ? 30 : 40), pw);

    const drawLine = (arr, col) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, y0, Math.max(0, xc - x0), ph);
      ctx.clip();
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < n; i++) {
        if (arr[i] === null) { started = false; continue; }
        const x = x0 + (i / (n - 1)) * pw;
        const y = Y(arr[i]);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();
      for (let i = 0; i < n; i++) {
        const x = x0 + (i / (n - 1)) * pw;
        if (x > xc + 1 || arr[i] === null) continue;
        ctx.beginPath();
        ctx.arc(x, Y(arr[i]), 5, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
      }
      ctx.restore();
    };
    drawLine(d.median, chartColors.priceTrend.median);
    drawLine(d.mean, chartColors.priceTrend.mean);
  },
});

/* ---- 2.3 Price bands over time -------------------------------------- */
CHARTS.push({
  id: "priceBands", category: 1,
  title: "Price bands over time (share of paid releases)",
  fileBase: "steam_price_bands_over_time",
  colors: X_PRICE_BANDS.map((b) => ({ key: b.label, label: b.label, def: b.color })),
  hint: "Each year is 100% of that year's paid USD games, split by list price band (price at fetch time).",
  prepare: prepPriceBands,
  foot() {
    if (!D.priceBands) return "";
    return "Paid USD games · list price at fetch time, not at release · 100% stacked per release year · 2026 is partial";
  },
  draw(p, cv) {
    const ctx = cv.getContext("2d");
    xBgTitle(ctx, this.title);
    if (!X.ready || !D.priceBands) return;
    const d = D.priceBands;
    const n = X.years.length;
    const compact = chartView.compact;
    const legendBottom = xLegend(ctx, X_PRICE_BANDS.map((b) => ({ label: b.label, color: chartColors.priceBands[b.label] })), 108, 23);
    const M = compact
      ? { l: xPlotLeft(120), r: xPlotRight(60), t: Math.ceil(legendBottom) + 70, b: 70 }
      : { l: xPlotLeft(120), r: 60, t: Math.max(164, Math.ceil(legendBottom) + 26), b: 90 };
    const x0 = M.l, y0 = M.t, pw = CW - M.l - M.r, ph = CH - M.t - M.b;
    const cur = xYearCursor(p);
    const curPos = (cur.year - X.firstYear) + cur.frac;
    const xc = x0 + Math.min(1, curPos / (n - 1)) * pw;
    if (compact) drawYearProgressBar(ctx, x0, pw, y0 - 28, p, cur.year, X.firstYear, X.lastYear);

    xYLabel(ctx, "Share of paid releases", y0, ph);
    const Y = xGridY(ctx, x0, y0, pw, ph, 100, [0, 25, 50, 75, 100], (v) => v + "%");
    xFrame(ctx, x0, y0, pw, ph);
    xYearLabelsSpread(ctx, x0, y0 + ph + (compact ? 30 : 40), pw);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, Math.max(0, xc - x0), ph);
    ctx.clip();
    const xs = X.years.map((_, i) => x0 + (i / (n - 1)) * pw);
    const cum = new Array(n).fill(0);
    for (let s = 0; s < X_PRICE_BANDS.length; s++) {
      const lo = cum.slice();
      const hi = cum.map((v, i) => v + d.values[i][s]);
      ctx.beginPath();
      ctx.moveTo(xs[0], Y(lo[0]));
      for (let i = 0; i < n; i++) ctx.lineTo(xs[i], Y(lo[i]));
      for (let i = n - 1; i >= 0; i--) ctx.lineTo(xs[i], Y(hi[i]));
      ctx.closePath();
      ctx.fillStyle = chartColors.priceBands[X_PRICE_BANDS[s].label];
      ctx.globalAlpha = 0.92;
      ctx.fill();
      ctx.globalAlpha = 1;
      for (let i = 0; i < n; i++) cum[i] = hi[i];
    }
    ctx.restore();
  },
});

/* ---- 2.4 Price vs positive reviews (scatter) ------------------------ */
CHARTS.push({
  id: "priceReview", category: 1,
  title: "Price vs positive reviews (games with 10+ reviews)",
  fileBase: "steam_price_vs_reviews",
  colors: [{ key: "dot", label: "Color", def: "#66c0f4" }],
  hint: "Each dot is a game with a USD list price and at least 10 reviews. The cloud fills in as the price sweep moves from $0 to $60; bigger dots = more reviews.",
  prepare: prepPriceReview,
  foot() {
    if (!D.priceReview) return "";
    return fmtInt(D.priceReview.pts.length) + " games with 10+ reviews · y = positive share of review votes · " +
      fmtInt(D.priceReview.excluded) + " games above $60 excluded · price at fetch time";
  },
  draw(p, cv) {
    const ctx = cv.getContext("2d");
    xBgTitle(ctx, this.title);
    if (!X.ready || !D.priceReview) return;
    const d = D.priceReview;
    const compact = chartView.compact;
    const M = compact
      ? { l: xPlotLeft(120), r: xPlotRight(60), t: 120, b: 74 }
      : { l: xPlotLeft(120), r: 60, t: 164, b: 90 };
    const x0 = M.l, y0 = M.t, pw = CW - M.l - M.r, ph = CH - M.t - M.b;
    const xMax = 60;

    xYLabel(ctx, "Positive review share", y0, ph);
    const Y = xGridY(ctx, x0, y0, pw, ph, 100, [0, 20, 40, 60, 80, 100], (v) => v + "%");
    xFrame(ctx, x0, y0, pw, ph);
    // x-as: $0..$60
    ctx.font = xAxisFont();
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    for (let v = 0; v <= xMax + 1e-9; v += 10) {
      const x = x0 + (v / xMax) * pw;
      ctx.strokeStyle = C.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y0);
      ctx.lineTo(x, y0 + ph);
      ctx.stroke();
      ctx.fillStyle = extraAxis.color;
      ctx.fillText("$" + v, x, y0 + ph + (compact ? 30 : 40));
    }

    // Punten vooraf in een offscreen canvas (65k dots anders elke frame te zwaar).
    const col = chartColors.priceReview.dot;
    const geo = `${x0},${y0},${pw},${ph}`;
    if (!this._buf || this._buf._color !== col || this._buf._geo !== geo) {
      const buf = document.createElement("canvas");
      buf.width = CW;
      buf.height = CH;
      const b = buf.getContext("2d");
      b.fillStyle = col;
      for (const pt of d.pts) {
        const x = x0 + (pt.x / xMax) * pw;
        const y = Y(pt.y);
        const r = 1.6 + Math.min(4.2, Math.log10(Math.max(10, pt.r)) * 1.05);
        b.globalAlpha = 0.5;
        b.beginPath();
        b.arc(x, y, r, 0, Math.PI * 2);
        b.fill();
      }
      buf._color = col;
      buf._geo = geo;
      this._buf = buf;
    }

    const sweepX = x0 + xEase(p) * pw;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, Math.max(0, sweepX - x0), ph);
    ctx.clip();
    ctx.drawImage(this._buf, 0, 0);
    ctx.restore();

    if (p > 0 && p < 1) {
      ctx.strokeStyle = "rgba(255,255,255,0.25)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sweepX, y0);
      ctx.lineTo(sweepX, y0 + ph);
      ctx.stroke();
      const txt = "up to $" + Math.round(((sweepX - x0) / pw) * xMax);
      ctx.fillStyle = X_SOFT;
      ctx.font = compact ? "600 14px 'Segoe UI', Arial, sans-serif" : "600 24px 'Segoe UI', Arial, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      if (compact) ctx.fillText(txt, Math.min(sweepX + 6, x0 + pw - ctx.measureText(txt).width - 2), y0 - 8);
      else ctx.fillText(txt, Math.min(sweepX + 10, x0 + pw - 150), y0 - 14);
    }
  },
});

/* __MORE_CHARTS__ */

CHARTS.push(
  {
    id: "genreShare", category: 0, title: "Genre share per year (primary genre)", fileBase: "steam_genre_share_per_year",
    colors: Array.from({ length: 9 }, (_, i) => ({ key: `series${i}`, label: `Genre ${i + 1}`, def: XPAL[i] })),
    hint: "Each release counts once under its first Steam genre (primary genre); the stack is 100% of that year's valid releases.",
    prepare: prepGenreShare, foot: () => `Primary genre (first listed) · ${fmtInt(X.games.length)} valid releases through ${X.today} · first and current years are partial.`,
    draw(p, cv) {
      const ctx = cv.getContext("2d"); xBgTitle(ctx, this.title);
      if (!X.ready || !D.genreShare) return;
      const n = X.years.length;
      const compact = chartView.compact;
      const legendBottom = xLegend(ctx, D.genreShare.names.map((name, i) => ({ label: name, color: chartColors.genreShare[`series${i}`] })), 108, 23);
      const M = compact
        ? { l: xPlotLeft(120), r: xPlotRight(60), t: Math.ceil(legendBottom) + 70, b: 70 }
        : { l: xPlotLeft(120), r: 60, t: Math.max(164, Math.ceil(legendBottom) + 26), b: 90 };
      const x0 = M.l, y0 = M.t, pw = CW - M.l - M.r, ph = CH - M.t - M.b;
      const cur = xYearCursor(p), cursorX = x0 + Math.min(1, ((cur.year - X.firstYear) + cur.frac) / n) * pw;
      if (compact) drawYearProgressBar(ctx, x0, pw, y0 - 28, p, cur.year, X.firstYear, X.lastYear);
      xYLabel(ctx, "Share of releases", y0, ph);
      const Y = xGridY(ctx, x0, y0, pw, ph, 100, [0, 25, 50, 75, 100], (v) => v + "%");
      xFrame(ctx, x0, y0, pw, ph); xYearLabelsSlot(ctx, x0, y0 + ph + (compact ? 30 : 40), pw, n);
      ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, Math.max(0, cursorX - x0), ph); ctx.clip();
      const xs = X.years.map((_, i) => x0 + (i + 0.5) * pw / n), cumulative = new Array(n).fill(0);
      for (let series = 0; series < D.genreShare.names.length; series++) {
        const lower = cumulative.slice(), upper = cumulative.map((value, i) => value + D.genreShare.values[i][series]);
        ctx.beginPath(); ctx.moveTo(xs[0], Y(lower[0]));
        for (let i = 0; i < n; i++) ctx.lineTo(xs[i], Y(lower[i]));
        for (let i = n - 1; i >= 0; i--) ctx.lineTo(xs[i], Y(upper[i]));
        ctx.closePath(); ctx.fillStyle = chartColors.genreShare[`series${series}`]; ctx.globalAlpha = 0.88; ctx.fill(); ctx.globalAlpha = 1;
        for (let i = 0; i < n; i++) cumulative[i] = upper[i];
      }
      ctx.restore();
    },
  },
  {
    id: "genreRace", category: 0, title: "Genre bar race - cumulative games released", fileBase: "steam_genre_bar_race",
    colors: [{ key: "bar", label: "Color", def: "#66c0f4" }],
    hint: "Cumulative releases per genre from 2003 through the current year; a game can count for every genre Steam lists for it.",
    prepare: prepGenreRace, foot: () => `Cumulative counts from ${X.firstYear} through ${X.today}; games can count in several genres · top 12 overall · ${fmtInt(X.games.length)} releases.`,
    draw(p, cv) {
      const ctx = cv.getContext("2d"); xBgTitle(ctx, this.title);
      if (!X.ready || !D.genreRace) return;
      const topN = 10;
      const cur = xYearCursor(p), year = cur.year, frac = cur.frac;
      const yearStart = Date.UTC(year, 0, 1), nextStart = Date.UTC(year + 1, 0, 1);
      const tCur = Math.min(nextStart - 1, yearStart + frac * (nextStart - yearStart));
      const values = new Map(), startVals = new Map(), endVals = new Map();
      for (const genre of D.genreRace.genres) {
        const arr = D.genreRace.times.get(genre);
        values.set(genre, xCumAt(arr, tCur));
        startVals.set(genre, xCountLE(arr, yearStart - 1));
        endVals.set(genre, xCountLE(arr, nextStart - 1));
      }
      const ranks = (map) => new Map(D.genreRace.genres.slice().sort((a, b) => (map.get(b) || 0) - (map.get(a) || 0)).map((g, i) => [g, i]));
      const ra = ranks(startVals), rb = ranks(endVals);
      const rows = D.genreRace.genres.map((genre) => ({
        genre,
        value: values.get(genre),
        pos: Math.min(topN, ra.get(genre)) * (1 - frac) + Math.min(topN, rb.get(genre)) * frac,
      }));
      const shown = rows.filter((row) => row.pos < topN - 0.02).sort((a, b) => a.pos - b.pos);
      if (chartView.compact) {
        /* Compact: naam + waarde boven de balk, balk over de volle breedte. */
        const x0 = 18, pw = CW - 36, y0 = 154, ph = CH - y0 - 36;
        const rowH = ph / topN;
        const max = Math.max(1, ...rows.map((row) => row.value));
        ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
        ctx.fillStyle = C.text; ctx.font = "800 48px 'Segoe UI', Arial, sans-serif";
        ctx.fillText(String(year), x0, 112);
        ctx.fillStyle = X_SOFT; ctx.font = "600 14px 'Segoe UI', Arial, sans-serif";
        ctx.fillText(`games released per genre since ${X.firstYear}`, x0, 132);
        ctx.save(); ctx.beginPath(); ctx.rect(0, y0, CW, ph); ctx.clip();
        for (const row of shown) {
          const cy = y0 + rowH * (row.pos + 0.5);
          const width = row.value / max * pw;
          const valueTxt = fmtInt(Math.round(row.value));
          ctx.textBaseline = "alphabetic";
          ctx.font = "700 15px 'Segoe UI', Arial, sans-serif";
          ctx.fillStyle = C.text;
          ctx.textAlign = "right";
          ctx.fillText(valueTxt, x0 + pw, cy - 8);
          const valW = ctx.measureText(valueTxt).width;
          ctx.textAlign = "left";
          ctx.fillText(xFitText(ctx, row.genre, Math.max(30, pw - valW - 10)), x0, cy - 8);
          const barH = Math.min(20, Math.max(8, rowH * 0.36));
          ctx.fillStyle = chartColors.genreRace.bar;
          ctx.globalAlpha = 0.9;
          xRoundRect(ctx, x0, cy - 2, width, barH, 5);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        ctx.restore();
        return;
      }
      const M = { l: 390, r: 170, t: 250, b: 80 }, x0 = M.l, y0 = M.t, pw = CW - M.l - M.r, ph = CH - M.t - M.b;
      const max = Math.max(1, ...rows.map((row) => row.value)), rowH = ph / topN;
      ctx.textAlign = "left"; ctx.fillStyle = C.text; ctx.font = "800 76px 'Segoe UI', Arial, sans-serif"; ctx.fillText(String(year), x0, 185);
      ctx.fillStyle = X_SOFT; ctx.font = "600 30px 'Segoe UI', Arial, sans-serif"; ctx.fillText(`games released per genre since ${X.firstYear}`, x0, 222);
      ctx.save(); ctx.beginPath(); ctx.rect(0, y0, CW, ph); ctx.clip();
      for (const row of shown) {
        const cy = y0 + rowH * (row.pos + 0.5), width = row.value / max * pw;
        ctx.fillStyle = chartColors.genreRace.bar; ctx.globalAlpha = 0.9; xRoundRect(ctx, x0, cy - rowH * 0.31, width, rowH * 0.62, 7); ctx.fill(); ctx.globalAlpha = 1;
        ctx.font = `700 ${Math.min(32, Math.floor(rowH * 0.56))}px 'Segoe UI', Arial, sans-serif`; ctx.textBaseline = "middle"; ctx.textAlign = "right"; ctx.fillStyle = C.text; ctx.fillText(xFitText(ctx, row.genre, x0 - 24), x0 - 16, cy + 1);
        ctx.textAlign = "left"; ctx.fillText(fmtInt(Math.round(row.value)), x0 + width + 12, cy + 1);
      }
      ctx.restore();
    },
  },
  {
    id: "reviewMix", category: 2, title: "Review mix by release year", fileBase: "steam_review_mix_by_year",
    colors: ["positive", "mixed", "negative"].map((key) => ({ key, label: key[0].toUpperCase() + key.slice(1), def: chartColors.reviewMix[key] })),
    hint: "Review votes grouped by each game's positive-share tier. Older games have had longer to accumulate reviews; recent-year data is not directly comparable.",
    prepare() {}, foot: () => "Snapshot vote totals aggregated by release year; positive >=70%, mixed 40-70%, negative <40%; not a time series of ratings",
    draw: xDrawReviewMix,
  },
  {
    id: "topReviewed", category: 2, animated: false, title: "Most-reviewed games (current snapshot)", fileBase: "steam_most_reviewed_games",
    colors: [{ key: "bar", label: "Color", def: chartColors.topReviewed.bar }],
    hint: "Top games by total review votes. Counts are snapshots and older games had more time to accumulate reviews.",
    prepare() {}, foot: () => "Review totals when the game data was fetched; not a historical series.",
    draw(p, cv) { const ctx = cv.getContext("2d"); xBgTitle(ctx, this.title); if (X.ready) xDrawCategoryBars(ctx, xRankedGames((g) => g.total, 15), chartColors.topReviewed.bar, fmtInt, "", "Current review-total snapshot; age affects totals."); },
  },
  {
    id: "reviewTiers", category: 2, animated: false, title: "Games by Steam review tier", fileBase: "steam_review_tiers",
    colors: [{ key: "bar", label: "Color", def: chartColors.reviewTiers.bar }],
    hint: "Distribution of games across Steam's review-summary descriptions, including games with no user reviews.",
    prepare() {}, foot: () => "Review summary descriptions at fetch time; games without a review description are omitted.", draw: xDrawReviewTiers,
  },
  {
    id: "topPublishers", category: 2, animated: false, title: "Top publishers by number of games", fileBase: "steam_top_publishers",
    colors: [{ key: "bar", label: "Color", def: chartColors.topPublishers.bar }],
    hint: "Top 20 publishers by catalog entries. One game can list multiple publishers.",
    prepare() {}, foot: () => `${fmtInt(D.publisherShare?.unique || 0)} unique publisher names in the catalog; the distribution has a long tail.`,
    draw(p, cv) { const ctx = cv.getContext("2d"); xBgTitle(ctx, this.title); if (X.ready) xDrawCategoryBars(ctx, D.topPublishers || [], chartColors.topPublishers.bar, fmtInt, "", "A game can have more than one publisher."); },
  },
  {
    id: "publisherTimeline", category: 2, title: "Top publishers by release year", fileBase: "steam_top_publishers_by_year",
    colors: Array.from({ length: 8 }, (_, i) => ({ key: `series${i}`, label: `Publisher ${i + 1}`, def: XPAL[i] })),
    hint: "Release counts per year for the eight most common publisher names; a game can count for more than one publisher.",
    prepare() {}, foot: () => `Top publishers across ${fmtInt(D.publisherShare?.unique || 0)} unique publisher names; first and current years are partial.`, draw: xDrawPublisherTimeline,
  },
  {
    id: "topPlayers", category: 3, animated: false, title: "Most players at last fetch", fileBase: "steam_players_last_fetch",
    colors: [{ key: "bar", label: "Color", def: chartColors.topPlayers.bar }],
    hint: "Top 15 games by last_seen_players from the master data. Fetches happen at different times, so this is not a simultaneous live ranking.",
    prepare() {}, foot: () => "Player counts are measured during each game's fetch; observations are not simultaneous.",
    draw(p, cv) { const ctx = cv.getContext("2d"); xBgTitle(ctx, this.title); if (X.ready) xDrawCategoryBars(ctx, xRankedGames((g) => g.players, 15), chartColors.topPlayers.bar, fmtInt, "", "Last recorded player-count value during fetch."); },
  },
  {
    id: "avgPlayers", category: 3, animated: false, title: "Most players by average snapshot count", fileBase: "steam_average_players",
    colors: [{ key: "bar", label: "Color", def: "#66c0f4" }],
    hint: "Games ranked by average_players across available player-count snapshots; coverage and fetch dates differ by game.",
    prepare() {}, foot: () => "Average of available snapshots; games have different numbers and dates of observations.",
    draw(p, cv) { const ctx = cv.getContext("2d"); xBgTitle(ctx, this.title); if (X.ready) xDrawCategoryBars(ctx, xRankedGames((g) => g.avgPlayers, 15), chartColors.avgPlayers.bar, (v) => v.toLocaleString("en-US", { maximumFractionDigits: 2 }), "", "Average of available fetch-time observations."); },
  },
  {
    id: "playersOverTime", category: 3, title: "Player-count snapshots over time", fileBase: "steam_player_snapshots_over_time",
    colors: Array.from({ length: 8 }, (_, i) => ({ key: `series${i}`, label: `Series ${i + 1}`, def: XPAL[i] })),
    hint: "Selected games with at least two recorded observations, ordered by snapshot count. The x-axis is fetch time, not release time.",
    prepare() {}, foot: () => `${fmtInt(D.playersOverTime?.length || 0)} selected games; irregular snapshots between the first and last fetch, not continuous history.`,
    draw: xDrawPlayersOverTime,
  },
  {
    id: "playerLongTail", category: 3, animated: false, title: "Long tail: latest player-count availability", fileBase: "steam_player_count_long_tail",
    colors: ["zero", "positive", "unknown"].map((key) => ({ key, label: key, def: chartColors.playerLongTail[key] })),
    hint: "Counts distinguish zero at last fetch, a positive value, and no recorded value. Zero does not mean nobody ever played the game.",
    prepare() {}, foot: () => "One latest master snapshot per game; values may be from different fetch dates.", draw: xDrawPlayerTail,
  },
  {
    id: "releaseHeatmap", category: 4, animated: false, title: "Release calendar heatmap (year x month)", fileBase: "steam_release_calendar_heatmap",
    colors: [{ key: "high", label: "High", def: chartColors.releaseHeatmap.high }],
    hint: "Release counts by calendar year and month. The 2003 Steam launch year and current year are partial.",
    prepare() {}, foot: () => `${fmtInt(X.games.length)} valid release dates through ${X.today}; future and invalid dates are excluded.`, draw: xDrawHeatmap,
  },
  {
    id: "monthTotals", category: 4, animated: false, title: "Releases by month of year", fileBase: "steam_releases_by_month",
    colors: [{ key: "bar", label: "Color", def: "#66c0f4" }],
    hint: "Total valid release dates grouped by calendar month across all years; year lengths and catalog coverage vary.",
    prepare() {}, foot: () => "All valid released games up to today; 2003 and the current year are partial.",
    draw(p, cv) { const ctx = cv.getContext("2d"); xBgTitle(ctx, this.title); if (X.ready) xDrawCategoryBars(ctx, MONTHS_FULL.map((label, i) => ({ label, value: D.monthCounts[i] })), chartColors.monthTotals.bar, fmtInt, "", "Total releases by month across all years."); },
  },
  {
    id: "milestones", category: 4, animated: false, title: "Catalog milestones", fileBase: "steam_catalog_milestones",
    colors: [{ key: "color", label: "Color", def: chartColors.milestones.color }],
    hint: "Dates when the 10,000th, 50,000th and 100,000th validly dated game in this dataset was released.",
    prepare() {}, foot: () => `Milestones depend on the catalog's available games and valid release dates up to ${X.today}.`, draw: xDrawMilestones,
  },
  {
    id: "genreTreemap", category: 0, title: "Genre treemap - games per genre", fileBase: "steam_genre_treemap",
    colors: [{ key: "base", label: "Color", def: "#66c0f4" }],
    hint: "A game counts for every genre Steam lists for it. Tiles appear largest first; the top 12 genres + Other are shown.",
    useAxis: false, prepare: prepGenreTreemap,
    foot: () => `${fmtInt(X.games.length)} valid releases through ${X.today} · games can count in several genres · top 12 + Other.`,
    draw(p, cv) {
      const ctx = cv.getContext("2d"); xBgTitle(ctx, this.title);
      if (!X.ready || !D.genreTreemap) return;
      const box = chartView.compact
        ? { x0: 14, y0: 104, pw: CW - 28, ph: CH - 104 - 36 }
        : { x0: 110, y0: 150, pw: CW - 170, ph: CH - 220 };
      const tiles = xSquarify(D.genreTreemap.items, box.x0, box.y0, box.pw, box.ph);
      const max = tiles[0]?.value || 1, ease = xEase(p);
      for (let i = 0; i < tiles.length; i++) {
        const tile = tiles[i], alpha = Math.max(0, Math.min(1, (ease - (0.02 + i / tiles.length * 0.9)) / 0.08));
        if (alpha <= 0) continue;
        ctx.globalAlpha = alpha; ctx.fillStyle = withAlpha(chartColors.genreTreemap.base, 0.28 + 0.62 * Math.sqrt(tile.value / max));
        ctx.fillRect(tile.x + 1.5, tile.y + 1.5, Math.max(0, tile.w - 3), Math.max(0, tile.h - 3));
        if (tile.w > 44 && tile.h > 28) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(tile.x + 2, tile.y + 2, tile.w - 4, tile.h - 4);
          ctx.clip();
          const pad = Math.min(9, Math.max(4, Math.round(tile.w * 0.05)));
          const tx = tile.x + pad;
          const maxTextW = Math.max(24, tile.w - pad - 6);
          const setFont = (px) => { ctx.font = `700 ${px}px 'Segoe UI', Arial, sans-serif`; };
          ctx.fillStyle = C.text; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
          const size = Math.min(40, Math.max(13, Math.floor(Math.min(tile.h * 0.26, tile.w * 0.18))));
          setFont(size);
          const vSize = Math.max(12, Math.round(size * 0.66));
          if (ctx.measureText(tile.label).width <= maxTextW) {
            ctx.fillText(tile.label, tx, tile.y + size + 7);
            if (tile.h > size + 36) {
              setFont(vSize);
              ctx.fillText(fmtInt(tile.value), tx, tile.y + size + vSize + 16);
            }
          } else {
            const words = tile.label.split(/\s+/);
            let two = null;
            if (words.length > 1) {
              for (let px = Math.min(20, Math.max(11, Math.floor(tile.h * 0.34))); px >= 11 && !two; px--) {
                setFont(px);
                let best = null;
                for (let k = 1; k < words.length; k++) {
                  const a = words.slice(0, k).join(" "), b = words.slice(k).join(" ");
                  const w = Math.max(ctx.measureText(a).width, ctx.measureText(b).width);
                  if (w <= maxTextW && (!best || w < best.w)) best = { a, b, w: w, px: px };
                }
                if (best) two = best;
              }
            }
            if (two) {
              setFont(two.px);
              ctx.fillText(two.a, tx, tile.y + two.px + 5);
              ctx.fillText(two.b, tx, tile.y + two.px * 2 + 9);
              if (tile.h > two.px * 2 + 34) {
                const tv = Math.max(12, Math.round(two.px * 0.66));
                setFont(tv);
                ctx.fillText(fmtInt(tile.value), tx, tile.y + two.px * 2 + 9 + tv + 8);
              }
            } else {
              setFont(size);
              let small = size;
              while (small > 11 && ctx.measureText(tile.label).width > maxTextW) {
                small--;
                setFont(small);
              }
              ctx.fillText(xFitText(ctx, tile.label, maxTextW), tx, tile.y + small + 7);
            }
          }
          ctx.restore();
        }
        ctx.globalAlpha = 1;
      }
    },
  }
);

for (const def of CHARTS) {
  if (!chartColors[def.id]) chartColors[def.id] = {};
  for (const color of def.colors || []) chartColors[def.id][color.key] = color.def;
}

})();
