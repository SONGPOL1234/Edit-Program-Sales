/* รายงานบริหาร A1–A5 ดึงจาก /api/kpi/analytics endpoints */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const LV = window.ListView, esc = LV.esc, money = LV.money, num = LV.num;
const MONTH_TH = ["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."];
const ymLabel = ym => { const p = String(ym).split("-"); return MONTH_TH[+p[1] - 1] + " " + ((+p[0] + 543) % 100); };

async function get(url) {
  const r = await fetch(url, { headers: { Accept: "application/json" } });
  let j; try { j = await r.json(); } catch (e) { throw new Error("HTTP " + r.status); }
  if (!r.ok || !j.ok) throw new Error(j.error || ("HTTP " + r.status));
  return j;
}

/* ตารางอย่างง่าย คอลัมน์ {t, r, v(r), h(r), money, num} พร้อมปุ่ม Export CSV */
const csvCache = {};
const CSV_NAMES = { a1Buckets: "AR_Age_Buckets", a1Biz: "AR_By_Business", a2Stages: "Pipeline_Stages", a3Tbl: "Sales_Monthly",
  a4Stage: "Repair_By_Stage", a4Tech: "Repair_By_Tech", a5Repeat: "Repeat_Customers", a5Churn: "Churn_Customers" };
function rCsv(c, r) {
  let v;
  if (c.v) v = c.v(r);
  else if (c.k != null) v = r[c.k];
  else if (c.h) v = String(c.h(r)).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  else v = "";
  return v == null || v === "" ? "" : v;
}
function rTable(id, cols, rows) {
  csvCache[id] = { cols, rows };
  const th = cols.map(c => `<th class="${c.r ? "r" : ""}">${esc(c.t)}</th>`).join("");
  const cell = (c, r) => {
    if (c.h) return c.h(r);
    const v = c.v ? c.v(r) : r[c.k];
    if (c.money) return v == null || v === "" ? "" : money(v);
    if (c.num) return v == null || v === "" ? "" : num(v);
    return esc(v);
  };
  const body = rows.length
    ? rows.map(r => `<tr>${cols.map(c => `<td class="${c.r ? "r" : ""}">${cell(c, r)}</td>`).join("")}</tr>`).join("")
    : `<tr><td colspan="${cols.length}" class="note">ไม่มีข้อมูล</td></tr>`;
  $(id).innerHTML = `<div class="tblbar"><button type="button" class="btn sm" data-csv="${id}">Export Excel (CSV)</button></div>`
    + `<table class="grid"><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>`;
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-csv]");
  if (!b) return;
  const d = csvCache[b.dataset.csv];
  if (!d) return;
  const csv = v => { v = String(v == null ? "" : v); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const text = "\ufeff" + [d.cols.map(c => csv(c.t))].concat(d.rows.map(r => d.cols.map(c => csv(rCsv(c, r))))).map(r => r.join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  a.download = (CSV_NAMES[b.dataset.csv] || b.dataset.csv) + "_" + new Date().toISOString().slice(0, 10) + ".csv";
  a.click();
});

function svg(w, h, inner) { return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${inner}</svg>`; }

/* A1 อายุลูกหนี้ */
async function a1() {
  const d = await get("/api/kpi/ar-trend");
  LV.kpis($("a1Cards"), [
    { l: "ยอดลูกหนี้คงค้าง", v: d.open.amount, money: true, tone: "brand", s: d.open.n + " ใบ" },
    { l: "เกินกำหนด", v: d.over.amount, money: true, tone: "danger", s: d.over.n + " ใบ" },
    { l: "DSO (วัน)", v: d.dso == null ? "–" : d.dso, num: true, tone: d.dso > 60 ? "danger" : "success", s: "ค้าง ÷ เฉลี่ยขาย 90 วัน" },
  ]);
  rTable("a1Buckets",
    [{ t: "ช่วงอายุ", v: r => r.label }, { t: "ใบ", r: true, num: true, v: r => r.n }, { t: "ยอด (฿)", r: true, money: true, v: r => r.amount }],
    d.buckets);
  rTable("a1Biz",
    [{ t: "ธุรกิจ", v: r => r.biz || "(ไม่ระบุ)" }, { t: "ใบ", r: true, num: true, v: r => r.n }, { t: "เกินกำหนด", r: true, num: true, v: r => r.over }, { t: "ยอด (฿)", r: true, money: true, v: r => r.amount }],
    d.byBiz);
  drawTrend(d.trend);
}

function drawTrend(pts) {
  const el = $("a1Trend");
  if (!pts || pts.length < 2) { el.innerHTML = `<p class="note">ยังไม่มี snapshot รายวัน (Ac_ArDay) พอสำหรับวาดแนวโน้ม</p>`; return; }
  const W = 960, H = 220, P = 6;
  const max = Math.max(...pts.map(p => p.open), 1);
  const x = i => P + (i / (pts.length - 1)) * (W - 2 * P);
  const y = v => H - P - (v / max) * (H - 2 * P);
  const lines = [];
  for (let k = 0; k < 2; k++) {
    const key = k === 0 ? "open" : "over";
    lines.push(pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(" "));
  }
  el.innerHTML = svg(W, H,
    `<line x1="${P}" y1="${H - P}" x2="${W - P}" y2="${H - P}" stroke="var(--line)"/>
     <path d="${lines[0]}" fill="none" stroke="var(--brand)" stroke-width="2"/>
     <path d="${lines[1]}" fill="none" stroke="var(--danger)" stroke-width="2"/>`)
    + `<div class="legend" style="margin-top:4px"><span><i class="dot" style="--c:var(--brand)"></i>ยอดคงค้าง</span><span><i class="dot" style="--c:var(--danger)"></i>เกินกำหนด</span></div>`
    + `<p class="note">จาก ${esc(pts[0].asof)} ถึง ${esc(pts[pts.length - 1].asof)}</p>`;
}

/* A2 โอกาสขาย */
async function a2() {
  const d = await get("/api/kpi/pipeline-funnel");
  LV.kpis($("a2Cards"), [
    { l: "อัตราปิดการขาย", v: d.winRate == null ? "–" : d.winRate + "%", tone: "brand", s: "ชนะ ÷ (ชนะ + เสีย)" },
    { l: "ชนะ", v: d.won.n, num: true, tone: "success", s: money(d.won.amount) },
    { l: "เสีย", v: d.lost.n, num: true, tone: "danger", s: money(d.lost.amount) },
    { l: "Weighted รวม", v: d.stages.reduce((s, x) => s + x.weighted, 0), money: true, tone: "info", s: "มูลค่าถ่วงน้ำหนัก" },
  ]);
  drawFunnel(d.stages);
  rTable("a2Stages",
    [{ t: "สถานะ", v: r => r.text }, { t: "ใบ", r: true, num: true, v: r => r.n }, { t: "มูลค่า", r: true, money: true, v: r => r.amount }, { t: "Weighted", r: true, money: true, v: r => r.weighted }],
    d.stages);
}

function drawFunnel(stages) {
  const max = Math.max(...stages.map(s => s.amount), 1);
  $("a2Funnel").innerHTML = stages.map(s => {
    const pct = Math.max((s.amount / max) * 100, 1.5);
    return `<div class="fn-row"><div class="fn-label">${esc(s.text)}</div><div class="fn-bar"><i style="--c:var(--brand);width:${pct.toFixed(1)}%"></i></div><div class="fn-val">${money(s.amount)} · ${num(s.n)}</div></div>`;
  }).join("");
}

/* A3 ยอดขายรายเดือน */
async function a3() {
  const d = await get("/api/kpi/sales-timeseries");
  const t = d.totals;
  LV.kpis($("a3Cards"), [
    { l: "เป้ารวม", v: t.target, money: true, tone: "muted", s: "24 เดือน" },
    { l: "Booking", v: t.booking, money: true, tone: "brand", s: Math.round(t.booking / (t.target || 1) * 100) + "% ของเป้า" },
    { l: "Invoice", v: t.invoice, money: true, tone: "info", s: Math.round(t.invoice / (t.target || 1) * 100) + "% ของเป้า" },
  ]);
  drawMonths(d.months);
  rTable("a3Tbl",
    [{ t: "เดือน", v: r => ymLabel(r.key) }, { t: "เป้า", r: true, money: true, v: r => r.target }, { t: "Booking", r: true, money: true, v: r => r.booking }, { t: "Invoice", r: true, money: true, v: r => r.invoice }, { t: "Booking/เป้า", r: true, v: r => r.target ? Math.round(r.booking / r.target * 100) + "%" : "–" }],
    d.months.slice().reverse());
}

function drawMonths(months) {
  const W = 960, H = 260, P = 8, BW = 8, GAP = 3;
  const max = Math.max(1, ...months.map(m => Math.max(m.booking, m.invoice, m.target)));
  const n = months.length;
  const gw = (W - 2 * P) / n;
  const y = v => H - P - (v / max) * (H - 2 * P - 16);
  const bars = [];
  months.forEach((m, i) => {
    const cx = P + gw * i;
    const xs = [cx, cx + BW + GAP, cx + (BW + GAP) * 2];
    const items = [["target", "var(--muted)"], ["booking", "var(--brand)"], ["invoice", "var(--info)"]];
    items.forEach(([k, c], j) => {
      const v = m[k] || 0;
      const h = Math.max(v > 0 ? 1 : 0, y(v) - (H - P));
      bars.push(`<rect x="${(xs[j]).toFixed(1)}" y="${(H - P - h).toFixed(1)}" width="${BW}" height="${Math.max(h, 0).toFixed(1)}" fill="${c}"/>`);
    });
    if (n <= 24) bars.push(`<text x="${(cx + (BW + GAP) * 1.5).toFixed(1)}" y="${H - 2}" text-anchor="middle" font-size="9" fill="var(--text-2)">${ymLabel(m.key)}</text>`);
  });
  $("a3Chart").innerHTML = svg(W, H, `<line x1="${P}" y1="${H - P}" x2="${W - P}" y2="${H - P}" stroke="var(--line)"/>${bars.join("")}`);
}

/* A4 ซ่อม */
async function a4() {
  const d = await get("/api/kpi/repair-sla");
  LV.kpis($("a4Cards"), [
    { l: "งานทั้งหมด", v: d.total, num: true, tone: "brand" },
    { l: "เปิดค้าง", v: d.open, num: true, tone: "warning" },
    { l: "เปิดค้างและเลย SLA", v: d.late, num: true, tone: "danger" },
    { l: "Turnaround เฉลี่ย (วัน)", v: d.avgTat == null ? "–" : d.avgTat, num: true, tone: "info", s: d.done + " งานส่งคืนแล้ว" },
  ]);
  rTable("a4Stage",
    [{ t: "ขั้นตอน", v: r => r.text }, { t: "เปิด", r: true, num: true, v: r => r.open }, { t: "เลย SLA", r: true, num: true, v: r => r.late }],
    d.byStage);
  rTable("a4Tech",
    [{ t: "ช่าง", v: r => r.tech }, { t: "เสร็จ", r: true, num: true, v: r => r.done }, { t: "เปิด", r: true, num: true, v: r => r.open }, { t: "เลย SLA", r: true, num: true, v: r => r.late }, { t: "ชม.แรงงาน", r: true, num: true, v: r => r.hours }, { t: "เฉลี่ย (วัน)", r: true, num: true, v: r => r.avgTat }],
    d.byTech);
}

/* A5 ซื้อซ้ำ / churn */
async function a5() {
  const d = await get("/api/kpi/repeat-churn");
  LV.kpis($("a5Cards"), [
    { l: "ลูกค้ากลุ่ม 24 เดือน", v: d.active, num: true, tone: "brand" },
    { l: "ซื้อซ้ำ", v: d.repeat, num: true, tone: "success", s: d.repeatRate == null ? "" : d.repeatRate + "%" },
    { l: "Churn (เงียบ ≥ 12 เดือน)", v: d.churn, num: true, tone: "danger" },
  ]);
  rTable("a5Repeat",
    [{ t: "ลูกค้า", v: r => r.name }, { t: "ครั้ง", r: true, num: true, v: r => r.n }, { t: "รวม (฿)", r: true, money: true, v: r => r.total }, { t: "ล่าสุด", r: true, v: r => r.last }],
    d.topRepeat);
  rTable("a5Churn",
    [{ t: "ลูกค้า", v: r => r.name }, { t: "ครั้ง", r: true, num: true, v: r => r.n }, { t: "รวม (฿)", r: true, money: true, v: r => r.total }, { t: "ล่าสุด", r: true, v: r => r.last }],
    d.churnList);
}

async function load() {
  const jobs = [
    ["a1", a1], ["a2", a2], ["a3", a3], ["a4", a4], ["a5", a5],
  ];
  const rs = await Promise.allSettled(jobs.map(([, fn]) => fn()));
  const fails = [];
  jobs.forEach(([k], i) => { if (rs[i].status === "fulfilled") return; fails.push(`${k}: ${rs[i].reason && rs[i].reason.message}`); });
  const asof = $("asof");
  if (fails.length) {
    asof.textContent = "บางส่วนโหลดไม่สำเร็จ";
    $("err").textContent = "โหลดไม่สำเร็จ: " + fails.join(" · ");
  } else {
    asof.textContent = "ข้อมูลล่าสุด " + new Date().toLocaleDateString("th-TH", { year: "numeric", month: "short", day: "numeric" });
  }
}
$("asof").textContent = "กำลังโหลด…";
load();
})();