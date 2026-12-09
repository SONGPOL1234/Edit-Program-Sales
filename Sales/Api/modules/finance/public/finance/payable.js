(async function () {
"use strict";
const $ = id => document.getElementById(id);
const money = ListView.money;
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const ST = { OVER: ["เกินกำหนด", "danger"], SOON: ["ครบใน 7 วัน", "warning"], OPEN: ["ยังไม่ถึงกำหนด", "info"], PAID: ["จ่ายแล้ว", "success"] };
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const in7 = new Date(Date.now() + 7 * 864e5 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
let rows = [], cur = null;
const dlg = ListView.dialog("dlg");
const lv = ListView($("list"), {
  search: { ph: "ผู้ขาย PO เลขเอกสาร ใบแจ้งหนี้", keys: ["supplierName", "supplier", "po", "doc", "invoice", "ref"] },
  selects: [{ k: "supplierName", label: "ผู้ขาย", all: "ทุกผู้ขาย" }],
  dates: { k: "due", label: "ครบกำหนด" },
  chips: { k: "st", tones: ST, off: ["PAID"] },
  kpis: [
    { l: "ค้างจ่าย", tone: "warning", f: x => !x.isPaid, v: sum, money: true, s: rs => rs.length + " ใบ" },
    { l: "เกินกำหนด", tone: "danger", f: x => x.st === "OVER", v: sum, money: true, s: rs => rs.length + " ใบ" },
    { l: "ครบใน 7 วัน", tone: "amber", f: x => x.st === "SOON", v: sum, money: true, s: rs => rs.length + " ใบ" },
    { l: "จ่ายเดือนนี้", tone: "success", f: x => x.isPaid && (x.paid || "").slice(0, 7) === today.slice(0, 7), v: sum, money: true, s: rs => rs.length + " ใบ" },
  ],
  cols: [
    { k: "supplierName", t: "ผู้ขาย", wrap: true }, { k: "po", t: "ใบสั่ง", type: "key" }, { k: "doc", t: "เลขเอกสารรับ" },
    { k: "invoice", t: "ใบแจ้งหนี้ผู้ขาย" }, { k: "date", t: "วันรับ", type: "date" }, { k: "due", t: "ครบกำหนด", type: "date" },
    { k: "daysOver", t: "เกิน (วัน)", type: "num", html: x => x.daysOver ? `<span class="age late">${x.daysOver}</span>` : "" },
    { k: "amount", t: "ยอดสินค้า", type: "money" }, { k: "importCost", t: "ค่านำเข้า", type: "money" },
    { k: "paid", t: "วันจ่าย", type: "date" }, { k: "ref", t: "อ้างอิง" },
    { k: "st", t: "สถานะ", type: "badge", tones: ST },
  ],
  title: "ใบรับของที่เป็นเจ้าหนี้", unit: "ใบ", sum: "amount", csvName: "Supplier_Payable", sort: { k: "due" },
  empty: "ยังไม่มีการรับของตามใบสั่งซื้อ",
  onRow: x => open(x),
});
function open(x) {
  cur = x;
  $("dT").textContent = x.isPaid ? "แก้การจ่าย" : "บันทึกการจ่าย";
  $("pInfo").value = `${x.po} · ${x.doc || ""} · ${x.supplierName || x.supplier} · ${money(x.amount)}`;
  $("pInv").value = x.invoice || "";
  $("pDue").value = x.due || "";
  $("pPaid").value = x.paid || (x.isPaid ? "" : today);
  $("pRef").value = x.ref || "";
  $("pAmt").value = "";
  $("pPart").value = "";
  $("pWhy").value = "";
  dlg.open();
}
async function load() {
  rows = (await api("/api/account/payable")).rows;
  rows.forEach(x => { x.st = x.isPaid ? "PAID" : x.over ? "OVER" : (x.due && x.due <= in7) ? "SOON" : "OPEN"; });
  const open = rows.filter(x => !x.isPaid);
  $("asof").textContent = "ค้างจ่าย " + open.length + " ใบ · " + money(sum(open));
  lv.set(rows);
}
$("bSave").onclick = async () => {
  try {
    const body = { id: cur.id, invoice: $("pInv").value, due: $("pDue").value, paid: $("pPaid").value, ref: $("pRef").value, reason: $("pWhy").value };
    if ($("pAmt").value !== "") body.amount = +$("pAmt").value;
    if ($("pPart").value !== "") body.pay = +$("pPart").value;
    await api("/api/account/payable", body);
    dlg.close(); await load();
  } catch (e) { dlg.err(e.message); }
};
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
