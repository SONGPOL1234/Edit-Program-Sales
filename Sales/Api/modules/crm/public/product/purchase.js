(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const POST = { DRAFT: ["ร่าง", "neutral"], SENT: ["ส่งแล้ว", "info"], PARTIAL: ["รับบางส่วน", "amber"], RECEIVED: ["รับครบ", "success"], CANCEL: ["ยกเลิก", "neutral"] };
async function api(path, body) {
  const r = await fetch("/api/product/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || r.status);
  return j;
}
const dS = ListView.dialog("dlgS"), dP = ListView.dialog("dlgP");
ListView.tabs("tabs");
const sg = ListView($("sgList"), {
  search: { ph: "SKU สินค้า ผู้ขาย", keys: ["sku", "name", "supplierName"] },
  selects: [{ k: "supplierName", label: "ผู้ขาย", all: "ทุกผู้ขาย" }],
  kpis: [{ l: "ควรสั่ง", tone: "warning", s: rs => new Set(rs.map(x => x.supplier)).size + " ผู้ขาย" },
    { l: "มูลค่าที่ควรสั่ง (ทุน)", tone: "brand", v: rs => rs.reduce((a, x) => a + x.suggest * x.cost, 0), money: true }],
  cols: [{ k: "sku", t: "SKU", type: "key" }, { k: "name", t: "สินค้า", wrap: true }, { k: "supplierName", t: "ผู้ขาย" },
    { k: "available", t: "พร้อมขาย", type: "num" }, { k: "onOrder", t: "กำลังมา", type: "num" }, { k: "rop", t: "จุดสั่ง", type: "num" },
    { k: "suggest", t: "ควรสั่ง", type: "num", html: x => `<b>${ListView.num(x.suggest)}</b>` }, { k: "cost", t: "ทุน/หน่วย", type: "money" }],
  title: "สินค้าที่ต่ำกว่าจุดสั่งซื้อ", unit: "รายการ", csvName: "Purchase_Suggest", empty: "ไม่มีสินค้าที่ต่ำกว่าจุดสั่งซื้อและมีผู้ขาย",
  actions: [{ t: "+ ผู้ขาย", on: () => { $("sCode").value = $("sName").value = ""; dS.open(); } }, { t: "สร้างใบสั่ง", cls: "primary", on: () => dP.open() }],
});
const po = ListView($("poList"), {
  search: { ph: "เลขใบสั่ง ผู้ขาย SKU", keys: ["no", "supplier", "skus"] },
  selects: [{ k: "supplier", label: "ผู้ขาย", all: "ทุกผู้ขาย" }],
  chips: { k: "st", tones: POST, off: ["CANCEL"] },
  kpis: [{ l: "ใบสั่งทั้งหมด", tone: "brand" }, { l: "รอรับของ", tone: "warning", f: o => o.st !== "RECEIVED" && o.st !== "CANCEL" }, { l: "รับครบ", tone: "success", f: o => o.st === "RECEIVED" }],
  cols: [{ k: "no", t: "ใบสั่ง", type: "key" }, { k: "supplier", t: "ผู้ขาย" }, { k: "st", t: "สถานะ", type: "badge", tones: POST },
    { k: "skus", t: "บรรทัด", wrap: true }, { k: "amount", t: "มูลค่า", type: "money" },
    { t: "", csv: false, sort: false, html: o => o.st !== "RECEIVED" && o.st !== "CANCEL" ? `<button class="btn sm ok" data-no="${esc(o.no)}">รับของทั้งใบ</button>` : "" }],
  title: "ใบสั่งซื้อ", unit: "ใบ", sum: "amount", csvName: "Purchase_Orders", empty: "ยังไม่มีใบสั่ง",
});
let D;
async function reload() {
  D = await api("purchase");
  D.orders.forEach(o => { o.skus = o.lines.map(l => l.sku + " × " + l.qty).join(", "); o.amount = o.lines.reduce((a, l) => a + l.qty * (l.cost || 0), 0); });
  $("asof").textContent = D.suggest.length + " รายการที่ควรสั่ง · " + D.orders.length + " ใบสั่ง";
  $("poSup").innerHTML = D.suppliers.map(s => `<option value="${esc(s.code)}">${esc(s.code)} ${esc(s.name)}</option>`).join("");
  sg.set(D.suggest); po.set(D.orders);
}
async function run(dlg, fn) { try { await fn(); if (dlg) dlg.close(); await reload(); } catch (e) { if (dlg) dlg.err(e.message); else alert(e.message); } }
$("bSup").onclick = () => run(dS, () => api("supplier", { code: $("sCode").value, name: $("sName").value, lead: +$("sLead").value }));
$("bPo").onclick = () => run(dP, () => api("po", { supplier: $("poSup").value }));
$("poList").addEventListener("click", e => {
  const b = e.target.closest("button[data-no]");
  if (!b) return;
  const o = D.orders.find(x => x.no === b.dataset.no);
  run(null, () => api("receive-po", { no: o.no, doc: o.no, lines: o.lines.filter(l => l.qty > l.received).map(l => ({ line: l.line, qty: l.qty - l.received, cost: l.cost })) }));
});
try { await reload(); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
