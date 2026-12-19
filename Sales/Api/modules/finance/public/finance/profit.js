(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const money = ListView.money;
const BAND = { UP: ["ดีกว่าประมาณ", "success"], DOWN: ["ต่ำกว่าประมาณ", "danger"], SAME: ["ใกล้เคียง", "neutral"], NA: ["ยังไม่มีจริง", "warning"] };

const lv = ListView($("list"), {
  search: { ph: "QN ลูกค้า Sale", keys: ["no", "cust", "cid", "sale"] },
  selects: [{ k: "type", label: "ธุรกิจ", all: "ทุกประเภท" }, { k: "sale", label: "Sale", all: "ทุกคน" }],
  chips: { k: "band", label: "ผลเทียบ", tones: BAND },
  kpis: [
    { l: "ใบที่ได้งาน", tone: "brand" },
    { l: "มีต้นทุนจริง", tone: "info", f: x => x.hasActual },
    { l: "GP ประมาณการ", tone: "teal", v: rs => rs.reduce((s, x) => s + (+x.estGP || 0), 0), money: true },
    { l: "ผลต่าง GP (งานที่มีจริง)", tone: "amber", v: rs => rs.filter(x => x.hasActual).reduce((s, x) => s + (+x.varGP || 0), 0), money: true },
  ],
  cols: [
    { k: "no", t: "QN", html: x => `<a href="../quotation-calibration/#qn=${encodeURIComponent(x.no)}"><b>${esc(x.no)}</b></a>` },
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true },
    { k: "type", t: "ธุรกิจ" },
    { k: "estSales", t: "ยอด", type: "money" },
    { k: "estCost", t: "ต้นทุนประมาณ", type: "money" },
    { k: "estGP", t: "GP ประมาณ", type: "money" },
    { k: "estGPPct", t: "GP%", type: "num" },
    { k: "actCost", t: "ต้นทุนจริง", type: "money", html: x => x.hasActual ? money(x.actCost) : `<span class="age">—</span>` },
    { k: "actGP", t: "GP จริง", type: "money", html: x => x.hasActual ? money(x.actGP) : `<span class="age">—</span>` },
    { k: "varGP", t: "ผลต่าง", type: "money", html: x => x.hasActual ? `<span class="${x.varGP < 0 ? "age late" : ""}">${money(x.varGP)}</span>` : "" },
    { k: "band", t: "", type: "badge", tones: BAND },
    { k: "sale", t: "Sale" },
  ],
  title: "กำไรต่องาน", unit: "ใบ", csvName: "Profit_Estimate_vs_Actual", sort: { k: "varGP" },
  empty: "ยังไม่มีใบที่ได้งานพร้อมต้นทุนประมาณการ",
});

const r = await fetch("/api/account/profit");
const d = await r.json();
if (!r.ok) { $("asof").textContent = "โหลดไม่ได้: " + (d.error || r.status); return; }
const s = d.summary || {};
$("asof").textContent = (s.jobs || 0) + " ใบ · มีจริง " + (s.withActual || 0)
  + " · สินค้า GP " + money((s.product || {}).gp)
  + " · ซ่อมขาดต้นทุนจริง " + ((s.repair || {}).missing || 0);
$("kpis").innerHTML = `
  <div class="kpi" style="--k:var(--brand)"><div class="l">GP ประมาณการรวม</div><div class="v">${money(s.estGP)}</div></div>
  <div class="kpi" style="--k:var(--success)"><div class="l">GP จริง (งานที่มี)</div><div class="v">${money(s.actGP)}</div></div>
  <div class="kpi" style="--k:var(--amber)"><div class="l">ผลต่าง</div><div class="v">${money(s.varGP)}</div></div>
  <div class="kpi" style="--k:var(--teal)"><div class="l">กำไรสินค้าตัดขาย</div><div class="v">${money((s.product || {}).gp)}</div></div>`;
(d.rows || []).forEach(x => {
  if (!x.hasActual) x.band = "NA";
  else if (Math.abs(x.varGP || 0) < 1) x.band = "SAME";
  else x.band = x.varGP > 0 ? "UP" : "DOWN";
});
lv.set(d.rows || []);

function paintGroup(id, rows, labelKey) {
  ListView($(id === "grp" ? "grp" : id), {
    cols: [
      { k: "key", t: labelKey, html: x => x.name ? `<span class="cid">${esc(x.key)}</span> ${esc(x.name)}` : esc(x.key) },
      { k: "n", t: "ใบ", type: "num" },
      { k: "estSales", t: "ยอด", type: "money" },
      { k: "estGP", t: "GP ประมาณ", type: "money" },
      { k: "estGPPct", t: "GP%", type: "num" },
      { k: "actN", t: "มีจริง", type: "num" },
      { k: "actGP", t: "GP จริง", type: "money" },
      { k: "varGP", t: "ผลต่าง", type: "money", html: x => x.actN ? `<span class="${x.varGP < 0 ? "age late" : ""}">${money(x.varGP)}</span>` : "—" },
    ],
    title: "สรุปตาม" + labelKey, unit: "กลุ่ม", sum: "estGP", csvName: "Profit_By_" + labelKey,
    empty: "ยังไม่มีข้อมูล", rows,
  });
}
const groups = {
  cust: () => paintGroup("grp", d.byCustomer || [], "ลูกค้า"),
  type: () => paintGroup("grp", d.byType || [], "ประเภท"),
  sale: () => paintGroup("grp", d.bySale || [], "Sale"),
};
$("tabs").onclick = e => {
  const b = e.target.closest("[data-tab]");
  if (!b) return;
  [...$("tabs").children].forEach(x => x.classList.toggle("on", x === b));
  const tab = b.dataset.tab;
  if (tab === "jobs") {
    $("list").hidden = false;
    $("grp").hidden = true;
  } else {
    $("list").hidden = true;
    $("grp").hidden = false;
    $("grp").innerHTML = "";
    groups[tab]();
  }
};
})();
