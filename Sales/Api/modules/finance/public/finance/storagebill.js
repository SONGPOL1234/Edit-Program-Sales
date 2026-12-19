(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, money = ListView.money;
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const ST = { DUE: ["ต้องเรียกเก็บ", "danger"], HOLD: ["รอส่งคืน", "warning"], BILLED: ["เรียกเก็บแล้ว", "success"] };
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
const mgr = () => window.AUTH && AUTH.can("ADMIN", "SALES_MGR", "GM", "MD");
const dlg = ListView.dialog("dlg");
let cur = null;
const lv = ListView($("list"), {
  search: { ph: "เลขใบงาน ลูกค้า เลขใบแจ้งหนี้", keys: ["qn", "name", "cid", "billedInv", "jobInvoice"] },
  dates: { k: "backDate", label: "วันส่งคืน" },
  chips: { k: "status", tones: ST, off: ["BILLED"] },
  kpis: [
    { l: "ต้องเรียกเก็บ", tone: "danger", f: x => x.status === "DUE", v: sum, money: true },
    { l: "รอส่งคืน", tone: "warning", f: x => x.status === "HOLD", v: sum, money: true, s: () => "ค่าฝากอาจเพิ่มอีก" },
    { l: "เรียกเก็บแล้ว", tone: "success", f: x => x.status === "BILLED", v: sum, money: true },
  ],
  cols: [{ k: "qn", t: "ใบงานซ่อม", type: "key" }, { k: "cid", t: "ลูกค้า", type: "cust", name: "name", wrap: true },
    { k: "sale", t: "Sale" }, { k: "months", t: "รอบ 30 วัน", type: "num" }, { k: "amount", t: "ค่าฝาก", type: "money" },
    { k: "backDate", t: "วันส่งคืน", type: "date" }, { k: "jobInvoice", t: "Invoice งานซ่อม" },
    { k: "billedInv", t: "ใบแจ้งหนี้ค่าฝาก", html: x => x.billedInv ? `${esc(x.billedInv)} <span class="note">${esc(x.billedBy || "")}</span>` : "" },
    { k: "status", t: "สถานะ", type: "badge", tones: ST },
    { t: "", csv: false, sort: false, html: x => !x.billedInv
      ? `<button class="btn sm primary" data-qn="${esc(x.qn)}">บันทึกเลข</button>`
      : mgr() ? `<button class="btn sm" data-qn="${esc(x.qn)}">แก้ / ล้าง</button>` : "" }],
  title: "ค่าฝากเครื่อง", unit: "งาน", sum: "amount", csvName: "Storage_To_Bill", empty: "ไม่มีค่าฝากค้าง", sort: { k: "backDate" },
});
let rows = [];
async function load() {
  rows = (await api("/api/account/storage-bill")).rows;
  const due = rows.filter(x => x.status === "DUE");
  $("asof").textContent = due.length + " งานต้องเรียกเก็บ · " + money(sum(due)) + " บาท";
  lv.set(rows);
}
$("list").addEventListener("click", e => {
  const b = e.target.closest("button[data-qn]");
  if (!b) return;
  cur = rows.find(x => x.qn === b.dataset.qn);
  if (!cur) return;
  $("dT").textContent = (cur.billedInv ? "แก้เลขใบแจ้งหนี้ " : "บันทึกเลขใบแจ้งหนี้ ") + cur.qn;
  $("dInfo").textContent = (cur.name || cur.cid || "") + " · ค่าฝาก " + money(cur.amount) + " บาท (" + cur.months + " รอบ)";
  $("dInv").value = cur.billedInv || "";
  $("dWhy").value = "";
  $("dWhyW").hidden = !cur.billedInv;
  $("dClear").hidden = !cur.billedInv;
  dlg.open();
});
async function save(invoice) {
  try { await api("/api/account/storage-bill", { qn: cur.qn, invoice, reason: $("dWhy").value }); dlg.close(); await load(); }
  catch (e) { dlg.err(e.message); }
}
$("dSave").onclick = () => save($("dInv").value.trim());
$("dClear").onclick = () => save("");
if (window.authReady) await authReady;
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
