(async function () {
"use strict";
const $ = id => document.getElementById(id);
const ST = { ACTIVE: ["ใช้งาน", "success"], SOON: ["ใกล้ครบ 60 วัน", "warning"], EXPIRED: ["หมดอายุ", "danger"], CLOSED: ["ปิดแล้ว", "neutral"] };
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const today = new Date().toISOString().slice(0, 10);
const in60 = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
const dlg = ListView.dialog("dlg");
let ROWS = [], editId = null;
/* เปิดหน้าต่างสัญญา : x = แก้สัญญาที่ยังใช้งาน (เปลี่ยนลูกค้าไม่ได้) */
function openDlg(x) {
  editId = x ? x.id : null;
  $("dTitle").textContent = x ? "แก้สัญญา" : "สัญญารายปีใหม่";
  $("cid").value = x ? x.cid : ""; $("cid").disabled = !!x;
  ["title", "start", "end", "next", "note"].forEach(k => { $(k).value = x ? x[k] || "" : ""; });
  $("amt").value = x ? x.amount : 0;
  dlg.open();
}
const lv = ListView($("list"), {
  search: { ph: "ลูกค้า สัญญา หมายเหตุ", keys: ["cid", "name", "title", "note"] },
  dates: { k: "end", label: "สิ้นสุด" },
  chips: { k: "st", tones: ST, off: ["CLOSED"] },
  quick: [{ t: "รอบใบเสนอราคาใน 30 วัน", f: x => x.active && x.next && x.next <= new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10) }],
  kpis: [
    { l: "สัญญาที่ใช้อยู่", tone: "brand", f: x => x.active, v: sum, money: true },
    { l: "ใกล้ครบใน 60 วัน", tone: "warning", f: x => x.st === "SOON", v: sum, money: true },
    { l: "หมดอายุ ยังไม่ปิด", tone: "danger", f: x => x.st === "EXPIRED", v: sum, money: true },
    { l: "ปิดแล้ว", tone: "neutral", f: x => !x.active, v: sum, money: true },
  ],
  cols: [
    { k: "cid", t: "ลูกค้า", type: "cust", name: "name" }, { k: "title", t: "สัญญา", wrap: true, html: x => `${ListView.esc(x.title)}<span class="age">${ListView.esc(x.note || "")}</span>` },
    { k: "start", t: "เริ่ม", type: "date" }, { k: "end", t: "สิ้นสุด", type: "date" }, { k: "next", t: "รอบใบเสนอราคา", type: "date" },
    { k: "amount", t: "มูลค่า", type: "money" }, { k: "st", t: "สถานะ", type: "badge", tones: ST },
    { t: "", csv: false, sort: false, html: x => x.active ? `<button class="btn sm primary" data-quote="${x.id}">เปิดใบ</button> <button class="btn sm" data-edit="${x.id}">แก้</button> <button class="btn sm danger" data-end="${x.id}">ปิดสัญญา</button>` : "" },
  ],
  title: "สัญญารายปี", unit: "สัญญา", sum: "amount", csvName: "Contracts", empty: "ยังไม่มีสัญญา", sort: { k: "end" },
  actions: [{ t: "+ สัญญาใหม่", cls: "primary", on: () => openDlg(null) }],
});
async function load() {
  const d = await api("/api/crm/contracts");
  d.rows.forEach(x => { x.st = !x.active ? "CLOSED" : x.end && x.end < today ? "EXPIRED" : x.end && x.end <= in60 ? "SOON" : "ACTIVE"; });
  const soon = d.rows.filter(x => x.st === "SOON").length;
  $("asof").textContent = d.rows.filter(x => x.active).length + " สัญญาที่ใช้อยู่" + (soon ? " · ใกล้ครบ " + soon : "");
  ROWS = d.rows; lv.set(d.rows);
}
$("bSave").onclick = async () => {
  try {
    await api("/api/crm/contract", { id: editId, cid: $("cid").value, title: $("title").value, start: $("start").value, end: $("end").value, amount: +$("amt").value || 0, next: $("next").value, note: $("note").value });
    dlg.close(); await load();
  } catch (e) { dlg.err(e.message); }
};
$("list").addEventListener("click", async e => {
  const qn = e.target.closest("button[data-quote]");
  if (qn) {
    const x = ROWS.find(r => r.id === +qn.dataset.quote);
    if (!x || !confirm("เปิดใบร่างสอบเทียบจากสัญญา " + x.title + " ?")) return;
    try {
      const r = await api("/api/quotation/from-contract", { id: x.id });
      location.href = "../quotation-calibration/#qn=" + encodeURIComponent(r.no);
    } catch (err) { alert(err.message); }
    return;
  }
  const ed = e.target.closest("button[data-edit]");
  if (ed) { const x = ROWS.find(r => r.id === +ed.dataset.edit); if (x) openDlg(x); return; }
  const b = e.target.closest("button[data-end]");
  if (!b || !confirm("ปิดสัญญานี้?")) return;
  try { await api("/api/crm/contract-end", { id: +b.dataset.end }); await load(); } catch (err) { alert(err.message); }
});
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
