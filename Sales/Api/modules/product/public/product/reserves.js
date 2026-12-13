(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
ListView.tabs("tabs");

const rows = ListView($("rowList"), {
  search: { ph: "QN SKU ลูกค้า", keys: ["no", "sku", "cust", "cid", "po"] },
  selects: [{ k: "sale", label: "Sale", all: "ทุกคน" }],
  quick: [{ t: "สต็อกไม่พอหลังจอง", f: x => x.short }],
  kpis: [
    { l: "รายการจอง", tone: "brand" },
    { l: "จำนวนชิ้น", tone: "info", v: rs => rs.reduce((s, x) => s + (+x.qty || 0), 0) },
    { l: "สต็อกไม่พอ", tone: "danger", f: x => x.short },
  ],
  cols: [
    { k: "no", t: "QN", html: x => `<a href="../quotation-calibration/#qn=${encodeURIComponent(x.no)}"><b>${esc(x.no)}</b></a>` },
    { k: "line", t: "#", type: "num" },
    { k: "sku", t: "SKU", type: "key" },
    { k: "name", t: "สินค้า", wrap: true },
    { k: "qty", t: "จอง", type: "num" },
    { k: "available", t: "พร้อมขาย", type: "num", html: x => `<span class="${x.short ? "age late" : ""}">${ListView.num(x.available)}</span>` },
    { k: "po", t: "PO" },
    { k: "poDate", t: "วัน PO", type: "date" },
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true },
    { k: "sale", t: "Sale" },
  ],
  title: "จองจาก PO ลูกค้า", unit: "รายการ", csvName: "Stock_Reserves", empty: "ยังไม่มีการจองจาก PO", sort: { k: "poDate" },
});

const prods = ListView($("prodList"), {
  search: { ph: "SKU ชื่อ", keys: ["sku", "name"] },
  cols: [
    { k: "sku", t: "SKU", type: "key" },
    { k: "name", t: "สินค้า", wrap: true },
    { k: "onHand", t: "คงเหลือ", type: "num" },
    { k: "reserved", t: "จอง", type: "num" },
    { k: "available", t: "พร้อมขาย", type: "num" },
  ],
  title: "SKU ที่มียอดจอง", unit: "รายการ", csvName: "Stock_Reserved_SKU", empty: "ยังไม่มี SKU ที่จอง", sort: { k: "reserved", desc: true },
});

async function load() {
  const r = await fetch("/api/product/reserves");
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  $("asof").textContent = (d.rows || []).length + " รายการ · " + (d.products || []).length + " SKU";
  rows.set(d.rows || []);
  prods.set(d.products || []);
}

$("bSync").onclick = async () => {
  $("syncMsg").textContent = "กำลังซิงก์…";
  try {
    const r = await fetch("/api/product/reserve-sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.status);
    $("syncMsg").textContent = "อัปเดต " + d.updated + " รายการ · จองรวม " + d.reservedTotal;
    await load();
  } catch (e) {
    $("syncMsg").textContent = e.message;
  }
};

try { await load(); }
catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
