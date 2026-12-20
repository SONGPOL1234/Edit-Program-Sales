/* แดชบอร์ดขายของผู้จัดการ โครงเดียวกับ Sales_Dashboard ใช้ข้อมูลจาก /api/kpi/sales-dashboard */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const LV = window.ListView, esc = LV.esc, money = LV.money, num = LV.num, fmtD = LV.date;
const DAY = 864e5;
const MONTH_TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const iso = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const addDays = (s, n) => { const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + n); return iso(d); };
const days = (a, b) => Math.round((new Date(b + "T00:00:00") - new Date(a + "T00:00:00")) / DAY);
const monLabel = ym => MONTH_TH[+ym.slice(5, 7) - 1] + " " + ((+ym.slice(0, 4) + 543) % 100);
const fmtM = v => money(v);
const fmtN = v => num(v);
const fmtK = v => v >= 1e6 ? (v / 1e6).toFixed(1) + "M" : v >= 1000 ? Math.round(v / 1000) + "k" : String(Math.round(v));
const wonSt = s => s === "PO" || s === "JOB" || s === "INV";
const TGT_LS = "salesdash_target_v1";
const TGT_DEF = { cal: [20, 5, 10], biz: [0, 10, 10, 20, 0] };
let D = null, Q = [], ASOF = "", selSale = "", group = "", feeOnly = null, preset = 2, sortK = "sent", sortDesc = true, lastRows = [], lastQ = [];
const FEE_LABEL = ["Calibration Fee", "Repair Fee", "Training Fee", "Product Sale", "Rental"];
const GROUP_NAME = { "": "รวม", G1: "Sales กลุ่ม 1 · Calibration Fee", G2: "Sales กลุ่ม 2 · Product Sale, Repair Fee, Training Fee", R: "Rental" };
function feeName(i) { return FEE_LABEL[i] || ""; }
function feeOn(i) {
  if (feeOnly != null) return i === feeOnly;
  if (group === "G1") return i === 0;
  if (group === "G2") return i === 1 || i === 2 || i === 3;
  if (group === "R") return i === 4;
  return true;
}
function inGroup(q) { return feeOn(q.fee || 0); }
function feeOrder() { return (group === "G2" ? [3, 1, 2] : group === "G1" ? [0] : group === "R" ? [4] : [0, 3, 1, 2, 4]).filter(feeOn); }
let TGT = JSON.parse(JSON.stringify(TGT_DEF));
try {
  const t = JSON.parse(localStorage.getItem(TGT_LS) || "null");
  if (t && t.cal && t.biz) { TGT = t; while (TGT.biz.length < 5) TGT.biz.push(0); }
} catch (e) { /* ใช้ค่าเริ่มต้น */ }

const PRESETS = [
  ["เดือนนี้", () => [ASOF.slice(0, 8) + "01", ASOF]],
  ["3 เดือน", () => [addDays(ASOF, -90), ASOF]],
  ["ตั้งแต่ ส.ค.", () => [ASOF.slice(0, 4) + "-08-01", ASOF]],
  ["ปีนี้", () => [ASOF.slice(0, 4) + "-01-01", ASOF]],
  ["ปีก่อน", () => [(+ASOF.slice(0, 4) - 1) + "-01-01", (+ASOF.slice(0, 4) - 1) + "-12-31"]],
  ["12 เดือน", () => [addDays(ASOF, -365), ASOF]],
];
function sel(ignoreSale) {
  const a = $("fFrom").value, b = $("fTo").value, src = $("fSrc").value;
  return Q.filter(q => inGroup(q) && q.sub && (!a || q.sub >= a) && (!b || q.sub <= b) && (!src || q.src === src) && (ignoreSale || !selSale || q.sale === selSale));
}
function agg(arr) {
  const o = { sent: arr.length, val: 0, won: 0, wonVal: 0, lost: 0, lostVal: 0, wait: 0, waitVal: 0, wait14: 0, fuDue: 0, toPO: [], reasons: {} };
  arr.forEach(q => {
    o.val += q.amount;
    if (q.won) { o.won++; o.wonVal += q.order || q.amount; if (q.toPO != null) o.toPO.push(q.toPO); }
    else if (q.st === "LOST") { o.lost++; o.lostVal += q.amount; const k = q.lost || "OTHER"; o.reasons[k] = (o.reasons[k] || 0) + 1; }
    else if (q.st === "WAIT") { o.wait++; o.waitVal += q.amount; if (q.age > 14) o.wait14++; if (q.fuDue) o.fuDue++; }
  });
  o.rate = (o.won + o.lost) ? o.won / (o.won + o.lost) : null;
  o.avg = o.toPO.length ? o.toPO.reduce((s, x) => s + x, 0) / o.toPO.length : null;
  o.med = o.toPO.length ? o.toPO.slice().sort((x, y) => x - y)[Math.floor(o.toPO.length / 2)] : null;
  return o;
}
const pct = r => r == null ? "-" : Math.round(r * 100) + "%";
const toneOf = r => r == null ? "neutral" : r >= 0.7 ? "success" : r >= 0.5 ? "warning" : "danger";
const reasonText = k => (D.reasons && D.reasons[k]) || (k === "OTHER" ? "อื่น ๆ" : k || "ไม่ระบุเหตุผล");

function paintPresets() {
  $("presets").innerHTML = PRESETS.map((p, i) => `<button type="button" class="btn${i === preset ? " on" : ""}" data-p="${i}">${p[0]}</button>`).join("");
}
function applyPreset() {
  const [a, b] = PRESETS[preset][1]();
  $("fFrom").value = a; $("fTo").value = b; paintPresets();
}

function priorRange(from, to) {
  if (from === ASOF.slice(0, 4) + "-01-01" && to === ASOF) return [(+ASOF.slice(0, 4) - 1) + "-01-01", (+ASOF.slice(0, 4) - 1) + ASOF.slice(4)];
  if (from === ASOF.slice(0, 8) + "01" && to === ASOF) {
    const end = new Date(ASOF + "T00:00:00");
    const prevEnd = new Date(end.getFullYear(), end.getMonth(), 0);
    const day = Math.min(end.getDate(), prevEnd.getDate());
    const prevTo = new Date(prevEnd.getFullYear(), prevEnd.getMonth(), day);
    return [iso(new Date(prevEnd.getFullYear(), prevEnd.getMonth(), 1)), iso(prevTo)];
  }
  const len = days(from, to);
  const prevTo = addDays(from, -1);
  return [addDays(prevTo, -len), prevTo];
}
function feeStats(from, to, fee) {
  const sent = Q.filter(q => (q.fee || 0) === fee && q.sub && q.sub >= from && q.sub <= to);
  const won = sent.filter(q => q.won).length;
  const lost = sent.filter(q => q.st === "LOST").length;
  const po = Q.filter(q => (q.fee || 0) === fee && q.won && q.po && q.po >= from && q.po <= to);
  return {
    sent: sent.reduce((s, q) => s + q.amount, 0),
    wonAmt: po.reduce((s, q) => s + (q.order || q.amount), 0),
    rate: (won + lost) ? won / (won + lost) : null,
  };
}
function delta(now, prev, goodUp) {
  if (now == null || prev == null) return "";
  if (prev === 0) return now ? `<span class="flat">ไม่มีฐานช่วงก่อน</span>` : `<span class="flat">เท่าช่วงก่อน</span>`;
  const p = (now - prev) / Math.abs(prev) * 100;
  if (Math.abs(p) < 0.5) return `<span class="flat">เท่าช่วงก่อน</span>`;
  const up = p > 0;
  return `<span class="${(goodUp ? up : !up) ? "up" : "dn"}">${up ? "▲" : "▼"} ${Math.abs(p).toFixed(0)}%</span>`;
}
function renderFeeStrip() {
  const from = $("fFrom").value, to = $("fTo").value;
  if (!from || !to || !Q.length) { $("feeStrip").innerHTML = ""; return; }
  const [pf, pt] = priorRange(from, to);
  const fees = [[0, "Calibration Fee"], [3, "Product Sale"], [1, "Repair Fee"], [2, "Training Fee"], [4, "Rental"]];
  $("feeStrip").innerHTML = fees.map(([i, name]) => {
    const a = feeStats(from, to, i), b = feeStats(pf, pt, i);
    return `<button type="button" class="kpi${feeOnly === i ? " on" : ""}" data-fee="${i}" style="--k:var(--brand)"><div class="l">${esc(name)}</div><div class="v">${fmtM(a.wonAmt)} ${delta(a.wonAmt, b.wonAmt, true)}</div><div class="s">ส่ง ${fmtM(a.sent)} · อัตรา ${pct(a.rate)} ${delta(a.rate, b.rate, true)}</div></button>`;
  }).join("");
}
function syncGroupButtons() {
  $("gDash").querySelectorAll("button").forEach(x => {
    let on = false;
    if (feeOnly == null) on = x.dataset.g === group;
    else if (feeOnly === 0) on = x.dataset.g === "G1";
    else if (feeOnly === 4) on = x.dataset.g === "R";
    x.classList.toggle("on", on);
  });
}
function render() {
  renderFeeStrip();
  const all = sel(true), rows = sel(false), T = agg(rows);
  $("tiles").innerHTML = [
    ["QN ที่ส่ง", fmtN(T.sent) + " ใบ", "มูลค่า " + fmtM(T.val) + " ฿", "brand"],
    ["อัตราได้ PO", pct(T.rate), "ได้ " + fmtN(T.won) + " · ไม่ได้ " + fmtN(T.lost) + " ใบ", toneOf(T.rate)],
    ["มูลค่าได้ PO", fmtM(T.wonVal) + " ฿", fmtN(T.won) + " ใบ", "success"],
    ["มูลค่ารอ PO", fmtM(T.waitVal) + " ฿", fmtN(T.wait) + " ใบ · เกิน 14 วัน " + fmtN(T.wait14), "warning"],
    ["เวลาเฉลี่ย ส่ง QN → ได้ PO", T.avg == null ? "-" : T.avg.toFixed(1) + " วัน", T.med == null ? "" : "มัธยฐาน " + T.med + " วัน", "info"],
    ["ต้องติดตามวันนี้", fmtN(T.fuDue) + " ใบ", "ครบ 3 / 7 / 14 / 30 วัน หรือถึงวันนัด", T.fuDue ? "danger" : "neutral"],
    ["มูลค่าที่ไม่ได้งาน", fmtM(T.lostVal) + " ฿", fmtN(T.lost) + " ใบ", "danger"],
  ].map(t => `<div class="kpi" style="--k:var(--${t[3]})"><div class="l"><i class="dot" style="--c:var(--${t[3]})"></i>${t[0]}</div><div class="v">${t[1]}</div><div class="s">${t[2]}</div></div>`).join("");

  const by = new Map();
  all.forEach(q => { const k = q.sale || "(ไม่ระบุ)"; if (!by.has(k)) by.set(k, []); by.get(k).push(q); });
  lastRows = [...by.entries()].map(([s, a]) => Object.assign({ sale: s }, agg(a)));
  const COLS = [["sale", "Sale"], ["sent", "QN ที่ส่ง", "r"], ["val", "มูลค่าเสนอ (฿)", "r"], ["won", "ได้ PO", "r"], ["wonVal", "มูลค่าได้ (฿)", "r"], ["rate", "อัตราได้ PO", "r"],
    ["wait", "รอ PO", "r"], ["waitVal", "มูลค่ารอ PO (฿)", "r"], ["wait14", "รอเกิน 14 วัน", "r"], ["avg", "เฉลี่ยถึง PO (วัน)", "r"], ["fuDue", "ต้องติดตาม", "r"], ["lost", "ไม่ได้งาน", "r"], ["topLost", "เหตุผลหลัก"]];
  lastRows.forEach(r => { const t = Object.entries(r.reasons).sort((a, b) => b[1] - a[1])[0]; r.topLost = t ? reasonText(t[0]) : ""; });
  lastRows.sort((a, b) => {
    let x = a[sortK], y = b[sortK]; if (x == null) x = -1; if (y == null) y = -1;
    const c = typeof x === "string" ? x.localeCompare(y, "th") : x - y; return sortDesc ? -c : c;
  });
  const cell = (r, k) => k === "sale" ? esc(r.sale) : k === "rate"
    ? `<div class="rate">${pct(r.rate)}<span class="meter"><i style="width:${(r.rate || 0) * 100}%;background:var(--${toneOf(r.rate)})"></i></span></div>`
    : k === "avg" ? (r.avg == null ? "-" : r.avg.toFixed(1)) : k === "topLost" ? esc(r.topLost)
    : ["val", "wonVal", "waitVal"].includes(k) ? fmtM(r[k])
    : (k === "wait14" || k === "fuDue") && r[k] ? `<span class="warn">${fmtN(r[k])}</span>` : fmtN(r[k] || 0);
  const tb = $("tSale");
  tb.tHead.innerHTML = "<tr>" + COLS.map(c => `<th class="${c[2] || ""}${c[0] === sortK ? " sorted" + (sortDesc ? " desc" : "") : ""}" data-k="${c[0]}">${c[1]}</th>`).join("") + "</tr>";
  tb.tBodies[0].innerHTML = lastRows.map(r => `<tr data-s="${esc(r.sale)}" class="${r.sale === selSale ? "sel" : ""}">` + COLS.map(c => `<td class="${c[2] || ""}">${cell(r, c[0])}</td>`).join("") + "</tr>").join("");
  const A = Object.assign({ sale: "รวมทุกคน", topLost: "" }, agg(all));
  tb.tFoot.innerHTML = "<tr>" + COLS.map(c => `<td class="${c[2] || ""}">${cell(A, c[0])}</td>`).join("") + "</tr>";

  lastQ = rows; drawChart(rows);
  const waitAll = Q.filter(q => inGroup(q) && q.st === "WAIT" && q.sub && (!$("fSrc").value || q.src === $("fSrc").value));
  const ag = new Map();
  waitAll.forEach(q => {
    const k = q.sale || "(ไม่ระบุ)"; if (!ag.has(k)) ag.set(k, [0, 0, 0, 0, 0]);
    const a = ag.get(k), b = q.age <= 7 ? 0 : q.age <= 14 ? 1 : q.age <= 30 ? 2 : 3;
    a[b] += q.amount; a[4] += q.amount;
  });
  const agMax = Math.max(1, ...[...ag.values()].map(a => a[4]));
  const AC = ["var(--info)", "var(--warning)", "var(--amber)", "var(--danger)"];
  const bands = ["0–7", "8–14", "15–30", "เกิน 30"];
  $("aging").innerHTML = [...ag.entries()].sort((a, b) => b[1][4] - a[1][4]).map(([s, a]) => `<div class="hb"><span title="${esc(s)}">${esc(s)}</span>
    <div class="stack" style="width:${Math.max(4, a[4] / agMax * 100)}%">${a.slice(0, 4).map((v, i) => v ? `<i style="flex:${v};--c:${AC[i]}" title="${bands[i]} วัน: ${fmtM(v)} ฿"></i>` : "").join("")}</div>
    <span class="n">${fmtM(a[4])} ฿</span></div>`).join("") || `<p class="note">ไม่มีใบรอ PO</p>`;
  const R = Object.entries(T.reasons).sort((a, b) => b[1] - a[1]), rMax = Math.max(1, ...R.map(r => r[1]));
  $("lost").innerHTML = R.map(([k, n]) => `<div class="hb"><span>${esc(reasonText(k))}</span><div><i class="lostbar" style="--w:${n / rMax * 100}%"></i></div><span class="n">${n} ใบ · ${T.lost ? Math.round(n * 100 / T.lost) : 0}%</span></div>`).join("")
    || `<p class="note">ไม่มีใบที่ไม่ได้งานในช่วงนี้</p>`;
  const top = rows.filter(q => q.st === "WAIT").sort((a, b) => b.amount - a.amount).slice(0, 15);
  $("tTop").tBodies[0].innerHTML = top.map(q => `<tr data-qn="${esc(q.no)}" data-fee="${q.fee}"><td><b>${esc(q.no)}</b></td><td>${esc(q.cust)}</td><td>${esc(q.sale)}</td><td>${fmtD(q.sub)}</td><td class="r${q.age > 14 ? " warn" : ""}">${q.age}</td><td>${q.last ? fmtD(q.last) : (q.fuDue ? '<span class="warn">ยังไม่ติดตาม</span>' : "")}</td><td class="r">${fmtM(q.amount)}</td></tr>`).join("")
    || `<tr><td colspan="7" class="note">ไม่มีใบรอ PO ในช่วงนี้</td></tr>`;
  renderTgt();
  renderRep();
}

function drawChart(rows) {
  const svg = $("chart"), W = svg.clientWidth || 900, H = 280, m = { l: 56, r: 44, t: 12, b: 28 };
  const by = new Map();
  rows.forEach(q => {
    const k = q.sub.slice(0, 7); if (!by.has(k)) by.set(k, { won: 0, wait: 0, lost: 0, nw: 0, nl: 0 });
    const o = by.get(k);
    if (q.won) { o.won += q.amount; o.nw++; }
    else if (q.st === "LOST") { o.lost += q.amount; o.nl++; }
    else if (q.st === "WAIT") o.wait += q.amount;
  });
  const ks = [...by.keys()].sort();
  if (!ks.length) { svg.innerHTML = ""; return; }
  const max = Math.max(...ks.map(k => { const o = by.get(k); return o.won + o.wait + o.lost; })) || 1;
  const iw = W - m.l - m.r, ih = H - m.t - m.b, bw = Math.min(46, iw / ks.length * 0.62);
  const x = i => m.l + iw * (i + 0.5) / ks.length, y = v => m.t + ih - v / max * ih;
  let g = "";
  for (let i = 0; i <= 4; i++) {
    const yy = y(max * i / 4);
    g += `<line x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}" stroke="var(--line-soft)"/>`;
    g += `<text x="${m.l - 6}" y="${yy + 4}" text-anchor="end" font-size="10" fill="var(--muted)">${fmtK(max * i / 4)}</text>`;
    g += `<text x="${W - m.r + 6}" y="${m.t + ih - ih * i / 4 + 4}" font-size="10" fill="var(--muted)">${i * 25}%</text>`;
  }
  const step = Math.ceil(ks.length / 14);
  ks.forEach((k, i) => {
    const o = by.get(k); let base = 0;
    [["won", "var(--success)"], ["wait", "var(--warning)"], ["lost", "var(--danger)"]].forEach(([f, c]) => {
      if (!o[f]) return; const h = o[f] / max * ih;
      g += `<rect x="${x(i) - bw / 2}" y="${y(base + o[f])}" width="${bw}" height="${Math.max(1, h - 1)}" fill="${c}"/>`;
      base += o[f];
    });
    g += `<rect x="${x(i) - iw / ks.length / 2}" y="${m.t}" width="${iw / ks.length}" height="${ih}" fill="transparent" data-i="${i}"/>`;
    if (i % step === 0) g += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="10" fill="var(--text-2)">${monLabel(k)}</text>`;
  });
  const pts = ks.map((k, i) => { const o = by.get(k); return (o.nw + o.nl) ? [x(i), m.t + ih - (o.nw / (o.nw + o.nl)) * ih] : null; }).filter(Boolean);
  g += `<polyline points="${pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="var(--brand)" stroke-width="2"/>`;
  g += pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="var(--brand)"/>`).join("");
  svg.innerHTML = g;
  const tip = $("tip");
  svg.onmousemove = e => {
    const r = e.target.closest && e.target.closest("rect[data-i]");
    if (!r) { tip.style.display = "none"; return; }
    const k = ks[+r.dataset.i], o = by.get(k), rate = (o.nw + o.nl) ? Math.round(o.nw / (o.nw + o.nl) * 100) : null;
    tip.innerHTML = `<b>${monLabel(k)}</b><div class="row"><span>ได้ PO</span><span>${fmtM(o.won)} ฿ (${o.nw})</span></div><div class="row"><span>รอ PO</span><span>${fmtM(o.wait)} ฿</span></div><div class="row"><span>ไม่ได้งาน</span><span>${fmtM(o.lost)} ฿ (${o.nl})</span></div><div class="row"><span>อัตราได้ PO</span><span>${rate == null ? "-" : rate + "%"}</span></div>`;
    tip.style.display = "block";
    const bx = svg.getBoundingClientRect(); let lx = e.clientX - bx.left + 12; if (lx > bx.width - 210) lx -= 230;
    tip.style.left = lx + "px"; tip.style.top = (e.clientY - bx.top + 10) + "px";
  };
  svg.onmouseleave = () => { tip.style.display = "none"; };
}

function rateOf(fee, ch) { return fee === 0 ? TGT.cal[ch] || 0 : TGT.biz[fee] || 0; }
function drawTgtRates() {
  const inp = (k, i, v) => `<input class="rin" type="number" data-k="${k}" data-i="${i}" value="${v}">%`;
  const bits = feeOrder().map(i => i === 0
    ? `<span class="bz"><b>Calibration Fee</b> User ${inp("cal", 0, TGT.cal[0])} Broker ${inp("cal", 1, TGT.cal[1])} Freelance ${inp("cal", 2, TGT.cal[2])}</span>`
    : `<span class="bz"><b>${esc(FEE_LABEL[i])}</b> ${inp("biz", i, TGT.biz[i] || 0)}</span>`);
  $("tgtRates").innerHTML = bits.join("") + `<button type="button" class="btn" id="tgtReset">ค่าเริ่มต้น</button>`;
  $("tgtRates").querySelectorAll("input").forEach(x => x.onchange = () => {
    TGT[x.dataset.k][+x.dataset.i] = +x.value || 0;
    try { localStorage.setItem(TGT_LS, JSON.stringify(TGT)); } catch (e) { /* ไม่บันทึกในเบราว์เซอร์ได้ */ }
    renderTgt();
  });
  $("tgtReset").onclick = () => {
    TGT = JSON.parse(JSON.stringify(TGT_DEF));
    try { localStorage.removeItem(TGT_LS); } catch (e) { /* ไม่เป็นไร */ }
    drawTgtRates(); renderTgt();
  };
}
function renderTgt() {
  const Y = +ASOF.slice(0, 4), by = new Map(), src = $("fSrc").value;
  const doy = days(Y + "-01-01", ASOF) + 1, frac = doy / ((Y % 4 === 0) ? 366 : 365);
  const get = s => { if (!by.has(s)) by.set(s, { sale: s, base: 0, tgt: 0, act: 0, b: [0, 0, 0, 0, 0], t: [0, 0, 0, 0, 0], a: [0, 0, 0, 0, 0] }); return by.get(s); };
  Q.forEach(q => {
    if (!inGroup(q) || !q.won || !q.po || (src && q.src !== src)) return;
    const y = +q.po.slice(0, 4), v = q.order || q.amount, o = get(q.sale || "(ไม่ระบุ)"), f = q.fee || 0, t = v * (1 + rateOf(f, q.ch) / 100);
    if (y === Y - 1) { o.base += v; o.tgt += t; o.b[f] += v; o.t[f] += t; }
    else if (y === Y && q.po <= ASOF) { o.act += v; o.a[f] += v; }
  });
  let rows = [...by.values()].filter(r => r.base || r.act).sort((a, b) => b.tgt - a.tgt);
  if (selSale) rows = rows.filter(r => r.sale === selSale);
  const T = rows.reduce((t, r) => {
    ["base", "tgt", "act"].forEach(k => { t[k] += r[k]; });
    [0, 1, 2, 3, 4].forEach(i => { t.b[i] += r.b[i]; t.t[i] += r.t[i]; t.a[i] += r.a[i]; });
    return t;
  }, { sale: "รวม", base: 0, tgt: 0, act: 0, b: [0, 0, 0, 0, 0], t: [0, 0, 0, 0, 0], a: [0, 0, 0, 0, 0] });
  const pc = (a, b) => b ? a / b : null;
  const prog = r => {
    const p = pc(r.act, r.tgt);
    const col = p == null ? "var(--neutral)" : p >= frac ? "var(--success)" : p >= frac * 0.8 ? "var(--warning)" : "var(--danger)";
    return `<div class="prog">${p == null ? "-" : Math.round(p * 100) + "%"}<div class="track"><i class="fill" style="width:${Math.min(100, (p || 0) * 100)}%;--c:${col}"></i><i class="mark" style="left:${frac * 100}%" title="ควรถึง ${Math.round(frac * 100)}% ณ วันนี้"></i></div></div>`;
  };
  const bz = r => feeOrder().map(i => (r.t[i] || r.a[i]) ? `${FEE_LABEL[i]} ${fmtK(r.a[i])}/${fmtK(r.t[i])}` : "").filter(Boolean).join(" · ");
  const row = (r, ft) => `<tr ${ft ? "" : `data-s="${esc(r.sale)}"`}><td>${esc(r.sale)}</td><td class="r">${fmtM(r.base)}</td><td class="r"><b>${fmtM(r.tgt)}</b></td><td class="r">${r.base ? "+" + ((r.tgt / r.base - 1) * 100).toFixed(1) + "%" : "-"}</td>
    <td class="r">${fmtM(r.tgt * frac)}</td><td class="r">${fmtM(r.act)}</td><td>${prog(r)}</td><td class="r${r.tgt && r.act / frac < r.tgt ? " warn" : ""}">${fmtM(frac ? r.act / frac : 0)}</td><td class="bz">${esc(bz(r))}</td></tr>`;
  $("tgtTbl").innerHTML = `<table class="grid"><thead><tr><th>Sale</th><th class="r">ยอด ${Y - 1} (฿)</th><th class="r">เป้า ${Y} (฿)</th><th class="r">เติบโต</th><th class="r">เป้าถึงวันนี้ (฿)</th><th class="r">ทำได้ ${Y} (฿)</th><th class="r">% ของเป้าทั้งปี</th><th class="r">คาดการณ์ทั้งปี (฿)</th><th>แยกธุรกิจ ทำได้/เป้า</th></tr></thead>
    <tbody>${rows.map(r => row(r)).join("") || `<tr><td colspan="9" class="note">ไม่มีข้อมูล</td></tr>`}</tbody><tfoot>${row(T, true)}</tfoot></table>`;
  const body = $("tgtTbl").querySelector("tbody");
  if (body) body.onclick = e => { const tr = e.target.closest("tr[data-s]"); if (!tr) return; selSale = selSale === tr.dataset.s ? "" : tr.dataset.s; $("fSale").value = selSale; render(); };
  const chB = [0, 0, 0];
  Q.forEach(q => { if (inGroup(q) && q.won && q.po && +q.po.slice(0, 4) === Y - 1 && (q.fee || 0) === 0 && (!selSale || q.sale === selSale)) chB[q.ch || 0] += q.order || q.amount; });
  const head = group === "G2"
    ? "เป้า = ยอดปีก่อน × (1 + อัตราเติบโต) ของ Product Sale, Repair Fee และ Training Fee · นับยอดตามวันที่ได้ PO"
    : group === "G1"
      ? "เป้า = ยอดปีก่อน × (1 + อัตราเติบโต) ของ Calibration Fee แยกช่องทางลูกค้า · นับยอดตามวันที่ได้ PO"
      : group === "R"
        ? "เป้า = ยอดปีก่อน × (1 + อัตราเติบโต) ของ Rental · นับยอดตามวันที่ได้ PO"
        : "เป้า = ยอดปีก่อน × (1 + อัตราเติบโต) ทุกค่าบริการ · นับยอดตามวันที่ได้ PO";
  $("tgtHead").textContent = head;
  $("tgtNote").innerHTML = `เส้นในแถบ = สัดส่วนที่ควรทำได้ ณ ${fmtD(ASOF)} (${Math.round(frac * 100)}% ของปี) · คาดการณ์ทั้งปี = ทำได้ ÷ สัดส่วนวันที่ผ่านไป`
    + (feeOn(0) ? ` · ฐาน Calibration Fee ปี ${Y - 1}: User ${fmtM(chB[0])} · Broker ${fmtM(chB[1])} · Freelance ${fmtM(chB[2])} ฿` : "")
    + `<br>อัตราเติบโตเก็บในเบราว์เซอร์นี้` + (feeOn(0) ? " ช่องทางมาจากประเภทลูกค้า User / Broker / Freelance" : "");
}

const RT = [["po", "PO"], ["sale", "Sale"], ["cal", "Calibration Section"], ["prod", "แยกธุรกิจ"], ["date", "Date Summary"], ["cust", "ลูกค้า (Grand Total)"], ["mon", "เทียบรายเดือน"]];
let rTab = "po", rLast = { H: [], R: [], name: "" };
function wonRows(from, to, ignoreSale) {
  const inv = $("rBasis").value === "inv", src = $("fSrc").value;
  return Q.filter(q => {
    if (!q.won) return false;
    const d = inv ? q.inv : q.po; if (!d) return false;
    return inGroup(q) && (!from || d >= from) && (!to || d <= to) && (!src || q.src === src) && (ignoreSale || !selSale || q.sale === selSale);
  }).map(q => Object.assign({}, q, { rDate: inv ? q.inv : q.po, rVal: q.order || q.amount }));
}
function splits(q) {
  if (q.fee) return [];
  if (q.secs && q.secs.length) {
    const sum = q.secs.reduce((s, x) => s + x[1], 0) || 1;
    return q.secs.map(([k, v]) => [k, q.rVal * v / sum]);
  }
  return [[9, q.rVal]];
}
function renderRep() {
  const a = $("fFrom").value, b = $("fTo").value, rows = wonRows(a, b), tot = rows.reduce((s, q) => s + q.rVal, 0);
  const inv = $("rBasis").value === "inv", dl = inv ? "วันที่ Invoice" : "วันที่ PO";
  $("rOrdW").hidden = !["sale", "cust", "cal", "prod"].includes(rTab);
  const byName = $("rOrd").value === "name";
  const grp = keyF => {
    const m = new Map();
    rows.forEach(q => { const k = keyF(q); if (k == null || k === "") return; const o = m.get(k) || { k, n: 0, v: 0, c: new Set() }; o.n++; o.v += q.rVal; o.c.add(q.cid); m.set(k, o); });
    return [...m.values()];
  };
  const sortG = g => g.sort((x, y) => byName ? String(x.k).localeCompare(String(y.k), "th") : y.v - x.v);
  const bar = (v, max) => `<i class="lostbar" style="--w:${Math.max(2, v / (max || 1) * 120)}px;--c:var(--info);background:var(--info);display:inline-block;vertical-align:middle;margin-right:6px"></i>`;
  let H = [], R = [], body = "", foot = "";
  if (rTab === "po") {
    const L = rows.slice().sort((x, y) => x.rDate < y.rDate ? -1 : x.rDate > y.rDate ? 1 : 0);
    H = [dl, "Quo. No.", "PO No.", "Invoice No.", "Customer ID", "ลูกค้า", "Sale", "ธุรกิจ", "มูลค่า (฿)"];
    R = L.map(q => [fmtD(q.rDate), q.no, q.poNo, q.invNo, q.cid, q.cust, q.sale, feeName(q.fee), q.rVal]);
    body = L.map(q => `<tr data-qn="${esc(q.no)}" data-fee="${q.fee}"><td>${fmtD(q.rDate)}</td><td><b>${esc(q.no)}</b></td><td>${esc(q.poNo)}</td><td>${esc(q.invNo)}</td><td>${esc(q.cid)}</td><td>${esc(q.cust)}</td><td>${esc(q.sale)}</td><td>${esc(feeName(q.fee))}</td><td class="r">${fmtM(q.rVal)}</td></tr>`).join("");
    foot = `<tr><td colspan="8">รวม ${fmtN(L.length)} รายการ</td><td class="r">${fmtM(tot)}</td></tr>`;
  } else if (rTab === "sale") {
    const g = sortG(grp(q => q.sale || "(ไม่ระบุ)")), mx = Math.max(...g.map(x => x.v), 1);
    H = ["Sale", "จำนวน PO", "จำนวนลูกค้า", "มูลค่า (฿)", "สัดส่วน", "เฉลี่ย/PO (฿)"];
    R = g.map(x => [x.k, x.n, x.c.size, x.v, tot ? (x.v / tot * 100).toFixed(1) + "%" : "", Math.round(x.v / x.n)]);
    body = g.map(x => `<tr><td>${esc(x.k)}</td><td class="r">${fmtN(x.n)}</td><td class="r">${fmtN(x.c.size)}</td><td class="r">${bar(x.v, mx)}${fmtM(x.v)}</td><td class="r">${tot ? (x.v / tot * 100).toFixed(1) : 0}%</td><td class="r">${fmtM(x.v / x.n)}</td></tr>`).join("");
    foot = `<tr><td>รวม</td><td class="r">${fmtN(rows.length)}</td><td class="r">${fmtN(new Set(rows.map(q => q.cid)).size)}</td><td class="r">${fmtM(tot)}</td><td class="r">100%</td><td class="r">${fmtM(rows.length ? tot / rows.length : 0)}</td></tr>`;
  } else if (rTab === "cal") {
    const m = new Map();
    rows.forEach(q => { splits(q).forEach(([k, v]) => { const o = m.get(k) || { k, v: 0, n: 0, c: new Set() }; o.v += v; o.n++; o.c.add(q.cid); m.set(k, o); }); });
    const g = sortG([...m.values()]), t = g.reduce((s, x) => s + x.v, 0), mx = Math.max(...g.map(x => x.v), 1);
    H = ["Calibration Section", "จำนวน QN", "จำนวนลูกค้า", "มูลค่า (฿)", "สัดส่วน"];
    R = g.map(x => [D.secs[x.k] || "อื่น ๆ", x.n, x.c.size, Math.round(x.v * 100) / 100, t ? (x.v / t * 100).toFixed(1) + "%" : ""]);
    body = g.map(x => `<tr><td>${esc(D.secs[x.k] || "อื่น ๆ")}</td><td class="r">${fmtN(x.n)}</td><td class="r">${fmtN(x.c.size)}</td><td class="r">${bar(x.v, mx)}${fmtM(x.v)}</td><td class="r">${t ? (x.v / t * 100).toFixed(1) : 0}%</td></tr>`).join("");
    foot = `<tr><td>รวมงานสอบเทียบ</td><td></td><td></td><td class="r">${fmtM(t)}</td><td class="r">100%</td></tr>`;
  } else if (rTab === "prod") {
    const g = sortG(grp(q => feeName(q.fee))), mx = Math.max(...g.map(x => x.v), 1);
    H = ["ธุรกิจ", "จำนวน PO", "จำนวนลูกค้า", "มูลค่า (฿)", "สัดส่วน"];
    R = g.map(x => [x.k, x.n, x.c.size, x.v, tot ? (x.v / tot * 100).toFixed(1) + "%" : ""]);
    body = g.map(x => `<tr><td>${esc(x.k)}</td><td class="r">${fmtN(x.n)}</td><td class="r">${fmtN(x.c.size)}</td><td class="r">${bar(x.v, mx)}${fmtM(x.v)}</td><td class="r">${tot ? (x.v / tot * 100).toFixed(1) : 0}%</td></tr>`).join("");
    foot = `<tr><td>รวม</td><td class="r">${fmtN(rows.length)}</td><td></td><td class="r">${fmtM(tot)}</td><td class="r">100%</td></tr>`;
  } else if (rTab === "date") {
    const g = grp(q => q.rDate).sort((x, y) => x.k < y.k ? -1 : 1), mx = Math.max(...g.map(x => x.v), 1); let cum = 0;
    H = [dl, "จำนวน PO", "จำนวนลูกค้า", "มูลค่า (฿)", "ยอดสะสม (฿)"];
    R = g.map(x => { cum += x.v; return [fmtD(x.k), x.n, x.c.size, x.v, cum]; });
    body = R.map(r => `<tr><td>${r[0]}</td><td class="r">${fmtN(r[1])}</td><td class="r">${fmtN(r[2])}</td><td class="r">${bar(r[3], mx)}${fmtM(r[3])}</td><td class="r">${fmtM(r[4])}</td></tr>`).join("");
    foot = `<tr><td>รวม ${g.length} วัน</td><td class="r">${fmtN(rows.length)}</td><td></td><td class="r">${fmtM(tot)}</td><td></td></tr>`;
  } else if (rTab === "cust") {
    const g = sortG(grp(q => q.cid)), mx = Math.max(...g.map(x => x.v), 1); let cum = 0;
    H = ["อันดับ", "Customer ID", "ลูกค้า", "Sale", "จำนวน PO", "มูลค่า (฿)", "สัดส่วน", "สะสม"];
    R = g.map((x, i) => {
      cum += x.v;
      const hit = rows.find(q => q.cid === x.k) || {};
      const sale = [...new Set(rows.filter(q => q.cid === x.k).map(q => q.sale))].join(", ");
      return [i + 1, x.k, hit.cust || "", sale, x.n, x.v, tot ? (x.v / tot * 100).toFixed(1) + "%" : "", tot ? Math.round(cum / tot * 1000) / 10 + "%" : ""];
    });
    if (byName) R.sort((x, y) => String(x[2]).localeCompare(String(y[2]), "th"));
    body = R.map(r => `<tr><td class="r">${r[0]}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td><td class="r">${fmtN(r[4])}</td><td class="r">${bar(r[5], mx)}${fmtM(r[5])}</td><td class="r">${r[6]}</td><td class="r">${byName ? "" : r[7]}</td></tr>`).join("");
    foot = `<tr><td></td><td colspan="3">รวม ${fmtN(g.length)} ลูกค้า</td><td class="r">${fmtN(rows.length)}</td><td class="r">${fmtM(tot)}</td><td class="r">100%</td><td></td></tr>`;
  } else if (rTab === "mon") {
    const all = wonRows("", "", false), m = new Map();
    all.forEach(q => { const k = q.rDate.slice(0, 7); const o = m.get(k) || { v: 0, n: 0 }; o.v += q.rVal; o.n++; m.set(k, o); });
    const ks = [...m.keys()].filter(k => (!a || k >= a.slice(0, 7)) && (!b || k <= b.slice(0, 7))).sort();
    const mx = Math.max(...ks.map(k => m.get(k).v), 1);
    const prevM = k => { let [y, mo] = k.split("-").map(Number); mo--; if (!mo) { mo = 12; y--; } return y + "-" + String(mo).padStart(2, "0"); };
    const prevY = k => (+k.slice(0, 4) - 1) + k.slice(4);
    const chg = (v, p) => p ? (v - p) / p * 100 : null;
    const f = c => c == null ? "-" : `<span class="${c >= 0 ? "up" : "dn"}">${c >= 0 ? "▲" : "▼"} ${Math.abs(c).toFixed(0)}%</span>`;
    H = ["เดือน", "จำนวน PO", "มูลค่า (฿)", "เดือนก่อน (฿)", "เทียบเดือนก่อน", "เดือนเดียวกันปีก่อน (฿)", "เทียบปีก่อน"];
    R = ks.map(k => { const o = m.get(k), pm = (m.get(prevM(k)) || {}).v || 0, py = (m.get(prevY(k)) || {}).v || 0; return [monLabel(k), o.n, o.v, pm, chg(o.v, pm), py, chg(o.v, py)]; });
    body = R.map(r => `<tr><td>${r[0]}</td><td class="r">${fmtN(r[1])}</td><td class="r">${bar(r[2], mx)}${fmtM(r[2])}</td><td class="r">${fmtM(r[3])}</td><td class="r">${f(r[4])}</td><td class="r">${fmtM(r[5])}</td><td class="r">${f(r[6])}</td></tr>`).join("");
    R = R.map(r => [r[0], r[1], r[2], r[3], r[4] == null ? "" : r[4].toFixed(1) + "%", r[5], r[6] == null ? "" : r[6].toFixed(1) + "%"]);
    foot = `<tr><td>รวม</td><td class="r">${fmtN(rows.length)}</td><td class="r">${fmtM(tot)}</td><td colspan="4"></td></tr>`;
  }
  $("rTbl").innerHTML = `<table class="grid"><thead><tr>${H.map(h => `<th class="${/฿|จำนวน|สัดส่วน|สะสม|อันดับ|เทียบ/.test(h) ? "r" : ""}">${h}</th>`).join("")}</tr></thead><tbody>${body || `<tr><td colspan="${H.length}" class="note">ไม่มีรายการในช่วงนี้</td></tr>`}</tbody><tfoot>${foot}</tfoot></table>`;
  $("rInfo").textContent = `${feeOnly != null ? feeName(feeOnly) : (GROUP_NAME[group] || "รวม")} · ${fmtD(a)} – ${fmtD(b)}${selSale ? " · " + selSale : ""} · ${fmtN(rows.length)} รายการ · รวม ${fmtM(tot)} ฿`;
  rLast = { H, R, name: { po: "PO", sale: "Sale", cal: "Calibration_Section", prod: "Business", date: "Date_Summary", cust: "Customer", mon: "Monthly" }[rTab] };
}
function csvOf(H, R, name) {
  const csv = "\uFEFF" + [H].concat(R).map(r => r.map(v => { v = typeof v === "number" ? String(Math.round(v * 100) / 100) : String(v ?? ""); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(",")).join("\r\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = name; a.click();
}
function openQn(no, fee) {
  location.href = (fee === 0 || fee === "0" ? "../quotation-calibration/#qn=" : "../quotation/#qn=") + encodeURIComponent(no);
}

const VIEW = { dash: "แดชบอร์ดขาย", kpi: "KPI sales", acc: "KPI account" };
function showView(v) {
  if (!VIEW[v]) v = "dash";
  $("vDash").hidden = v !== "dash";
  $("vKpi").hidden = v !== "kpi";
  $("vAcc").hidden = v !== "acc";
  ["btnQn", "btnPdf", "btnCsv"].forEach(id => { $(id).style.display = v === "dash" ? "" : "none"; });
  document.querySelector("header h1").textContent = VIEW[v];
  document.title = VIEW[v];
  if (v === "kpi" && window.loadScorecard) window.loadScorecard();
  else if (v === "acc" && window.loadAccountKpi) window.loadAccountKpi();
  else if (v === "dash" && lastQ) drawChart(lastQ);
}
showView(new URLSearchParams(location.search).get("v"));
function paintSales() {
  const sales = [...new Set(Q.filter(inGroup).map(q => q.sale))].filter(Boolean).sort((a, b) => a.localeCompare(b, "th"));
  if (selSale && !sales.includes(selSale)) selSale = "";
  $("fSale").innerHTML = `<option value="">ทุกคน</option>` + sales.map(s => `<option${s === selSale ? " selected" : ""}>${esc(s)}</option>`).join("");
}
function paintRepTabs() {
  const tabs = RT.filter(t => t[0] !== "cal" || ((group === "" || group === "G1") && (feeOnly == null || feeOnly === 0)));
  if (!tabs.some(t => t[0] === rTab)) rTab = tabs[0][0];
  $("rTabs").innerHTML = tabs.map(t => `<button type="button" class="btn${t[0] === rTab ? " on" : ""}" data-t="${t[0]}">${t[1]}</button>`).join("");
}
$("gDash").onclick = e => {
  const b = e.target.closest("[data-g]"); if (!b) return;
  if (b.dataset.g === group && feeOnly == null) return;
  group = b.dataset.g;
  feeOnly = null;
  syncGroupButtons();
  paintSales();
  drawTgtRates();
  paintRepTabs();
  render();
};
$("feeStrip").onclick = e => {
  const b = e.target.closest("[data-fee]"); if (!b) return;
  const i = +b.dataset.fee;
  feeOnly = feeOnly === i ? null : i;
  if (feeOnly === 0) group = "G1";
  else if (feeOnly === 4) group = "R";
  else group = "";
  syncGroupButtons();
  paintSales();
  drawTgtRates();
  paintRepTabs();
  render();
};
$("presets").onclick = e => { const b = e.target.closest("[data-p]"); if (!b) return; preset = +b.dataset.p; applyPreset(); render(); };
["fFrom", "fTo"].forEach(id => $(id).onchange = () => {
  preset = -1; paintPresets();
  const from = $("fFrom").value, to = $("fTo").value;
  if (D && D.from && (from < D.from || to > D.to)) location.search = "?from=" + from + "&to=" + to;
  else render();
});
$("fSale").onchange = () => { selSale = $("fSale").value; render(); };
$("fSrc").onchange = render;
$("tSale").tHead.onclick = e => { const th = e.target.closest("th"); if (!th) return; const k = th.dataset.k; if (sortK === k) sortDesc = !sortDesc; else { sortK = k; sortDesc = k !== "sale"; } render(); };
$("tSale").tBodies[0].onclick = e => { const tr = e.target.closest("tr[data-s]"); if (!tr) return; selSale = selSale === tr.dataset.s ? "" : tr.dataset.s; $("fSale").value = selSale; render(); };
$("tTop").tBodies[0].onclick = e => { const tr = e.target.closest("tr[data-qn]"); if (tr) openQn(tr.dataset.qn, tr.dataset.fee); };
const dashQs = new URLSearchParams(location.search);
const g0 = dashQs.get("g");
const feeQ = dashQs.get("fee");
if (g0 === "G1" || g0 === "G2" || g0 === "R") group = g0;
if (/^[0-4]$/.test(feeQ || "")) feeOnly = +feeQ;
syncGroupButtons();
paintRepTabs();
$("rTabs").onclick = e => { const b = e.target.closest("[data-t]"); if (!b) return; rTab = b.dataset.t; $("rTabs").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); renderRep(); };
$("rBasis").onchange = renderRep; $("rOrd").onchange = renderRep;
$("rTbl").onclick = e => { const tr = e.target.closest("tr[data-qn]"); if (tr) openQn(tr.dataset.qn, tr.dataset.fee); };
$("btnPdf").onclick = () => window.print();
$("btnCsv").onclick = () => csvOf(["Sale", "QN Sent", "Quoted Value", "PO Won", "Won Value", "Win Rate %", "Waiting PO", "Waiting Value", "Waiting >14d", "Avg Days to PO", "Follow-up Due", "Lost", "Top Lost Reason"],
  lastRows.map(r => [r.sale, r.sent, r.val, r.won, r.wonVal, r.rate == null ? "" : Math.round(r.rate * 100), r.wait, r.waitVal, r.wait14, r.avg == null ? "" : +r.avg.toFixed(1), r.fuDue, r.lost, r.topLost]),
  `Sales_Dashboard_${$("fFrom").value}_${$("fTo").value}.csv`);
$("rCsv").onclick = () => csvOf(rLast.H, rLast.R, `Sales_Report_${rLast.name}_${$("fFrom").value}_${$("fTo").value}.csv`);
window.addEventListener("resize", () => { if (!$("vDash").hidden) drawChart(lastQ); });

await window.authReady;
try {
  const r = await fetch("/api/kpi/sales-dashboard" + location.search);
  D = await r.json();
  if (!r.ok || D.ok === false) throw new Error(D.error || r.status);
  ASOF = D.asof;
  const FU = [3, 7, 14, 30];
  Q = (D.quotes || []).map(q => {
    q.won = wonSt(q.st);
    q.toPO = q.won && q.sub && q.po ? Math.max(0, days(q.sub, q.po)) : null;
    q.age = q.st === "WAIT" && q.sub ? days(q.sub, ASOF) : null;
    if (q.age != null) {
      const lv = FU.filter(d => q.age >= d).pop() || 0;
      /* กติกาเดียวกับ v_Qt_FollowState : q.last รวมการติดต่อลูกค้าที่อ้าง QN · q.next = วันนัดของบันทึกล่าสุด */
      const nextDue = !!q.next && q.next <= ASOF && (!q.last || q.last < q.next);
      q.fuDue = nextDue || (!(q.next && q.next > ASOF) && !!lv && (!q.last || q.last < addDays(q.sub, lv)));
    }
    return q;
  });
  $("asof").textContent = "ข้อมูล ณ " + fmtD(ASOF);
  paintSales();
  drawTgtRates();
  const qFrom = dashQs.get("from"), qTo = dashQs.get("to");
  if (/^\d{4}-\d{2}-\d{2}$/.test(qFrom || "") && /^\d{4}-\d{2}-\d{2}$/.test(qTo || "")) {
    $("fFrom").value = qFrom; $("fTo").value = qTo; preset = -1; paintPresets();
  } else applyPreset();
  render();
  $("foot").textContent = "แสดงใบตั้งแต่ " + (D.from || "") + " ถึง " + (D.to || "") + " · รวมคือทุกค่าบริการ · Sales กลุ่ม 1 คือ Calibration Fee · Sales กลุ่ม 2 คือ Product Sale, Repair Fee และ Training Fee · Rental แยกเป็นปุ่มของตัวเองและยังนับอยู่ในรวม · อัตราได้ PO = ได้งาน ÷ (ได้งาน + ไม่ได้งาน) ไม่นับใบที่ยังรอ · ได้งานคือได้ PO บางส่วน ได้ PO รับงาน หรือวางบิลแล้ว · มูลค่าได้ใช้ยอด PO ถ้ามี ไม่งั้นใช้ยอดในใบ · แผนกสอบเทียบใช้ตารางจับคู่คำในชื่อเครื่องมือก่อน ถ้าไม่ตรงจึงเดาจากชื่อ และรายการที่จัดไม่ได้ไปอยู่ที่ อื่น ๆ";
} catch (e) {
  $("err").textContent = e.message;
  $("asof").textContent = "โหลดไม่ได้";
}
})();
