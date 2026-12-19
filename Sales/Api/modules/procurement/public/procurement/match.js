/* จับคู่สามทาง ใบสั่ง ↔ ใบรับ ↔ ใบแจ้งหนี้ผู้ขาย (GET /api/procurement/three-way : บัญชี ผู้จัดการ) */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const { esc, money } = ListView;
const ST = { AMOUNT: ["ยอดใบแจ้งหนี้ไม่ตรง", "danger"], PRICE: ["ราคาต่างจากใบสั่ง", "warning"], NO_INV: ["ยังไม่มีใบแจ้งหนี้", "amber"], OK: ["ตรงกัน", "success"] };
let mode = "";

const lv = ListView($("list"), {
  search: { ph: "ใบสั่ง ผู้ขาย เลขรับ ใบแจ้งหนี้…", keys: ["VendorPONo", "SupplierCode", "SupplierName", "DocNo", "SupInvoiceNo"] },
  selects: [{ k: "SupplierName", label: "ผู้ขาย", all: "ทุกราย" }],
  dates: { k: "ReceiptDate", label: "วันรับ" },
  chips: { k: "MatchStatus", label: "ผลจับคู่", tones: ST },
  kpis: [
    { l: "ยอดใบแจ้งหนี้ไม่ตรง", tone: "danger", f: x => x.MatchStatus === "AMOUNT", v: rs => rs.length, s: rs => "ต่างรวม " + money(rs.reduce((a, x) => a + (x.InvVar || 0), 0)) },
    { l: "ราคาต่างจากใบสั่ง", tone: "warning", f: x => x.MatchStatus === "PRICE", v: rs => rs.length, s: rs => rs.reduce((a, x) => a + x.PriceLines, 0) + " บรรทัด" },
    { l: "ยังไม่มีใบแจ้งหนี้", tone: "amber", f: x => x.MatchStatus === "NO_INV", v: rs => rs.reduce((a, x) => a + x.Expect, 0), money: true, s: rs => rs.length + " ใบรับ" },
    { l: "ตรงกัน", tone: "success", f: x => x.MatchStatus === "OK", v: rs => rs.length, s: () => "พร้อมจ่าย" },
  ],
  cols: [
    { k: "VendorPONo", t: "ใบสั่ง", type: "key", html: x => `<a href="purchase.html#po">${esc(x.VendorPONo)}</a>` },
    { k: "SupplierName", t: "ผู้ขาย", html: x => esc(x.SupplierName || x.SupplierCode) },
    { k: "ReceiptDate", t: "วันรับ", type: "date" }, { k: "DocNo", t: "เลขรับ" },
    { k: "MatchStatus", t: "ผลจับคู่", type: "badge", tones: ST },
    { k: "PoAmt", t: "ตามใบสั่ง", type: "money", html: x => money(x.PoAmt) + (x.Currency && x.Currency !== "THB" ? ` <span class="lmeta">${esc(x.Currency)}</span>` : "") },
    { k: "RecAmt", t: "รับจริง", type: "money" },
    { k: "PriceVarPct", t: "ราคาต่าง %", type: "num", html: x => x.PriceLines ? `<span class="badge t-warning">${x.PriceVarPct > 0 ? "+" : ""}${x.PriceVarPct}%</span>` : "" },
    { k: "Expect", t: "ควรเรียกเก็บ (บาท)", type: "money" },
    { k: "SupInvoiceNo", t: "ใบแจ้งหนี้" }, { k: "InvoiceAmt", t: "ยอดใบแจ้งหนี้", type: "money" },
    { k: "InvVar", t: "ต่าง (บาท)", type: "money", html: x => x.InvVar == null ? "" : Math.abs(x.InvVar) > 1 ? `<span class="badge t-danger">${money(x.InvVar)}</span>` : money(x.InvVar) },
    { k: "DueDate", t: "ครบกำหนด", type: "date" }, { k: "PaidDate", t: "จ่ายแล้ว", type: "date" },
    { k: "PoOpenQty", t: "ค้างส่ง", type: "num" },
  ],
  title: "ใบรับของ", unit: "ใบ", sum: "Expect", csvName: "Three_Way_Match", empty: "ไม่มีใบรับของ",
  sort: { k: "ReceiptDate", desc: true },
});

async function load() {
  const r = await fetch("/api/procurement/three-way" + (mode ? "?status=" + mode : ""));
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  lv.set(d.rows);
  const bad = d.rows.filter(x => x.MatchStatus === "AMOUNT" || x.MatchStatus === "PRICE").length;
  $("asof").textContent = bad ? bad + " ใบควรตรวจก่อนจ่าย" : "ไม่มีใบที่ต่าง";
}
$("tabs").addEventListener("click", e => {
  const b = e.target.closest("button[data-st]");
  if (!b) return;
  mode = b.dataset.st;
  $("tabs").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
  load().catch(err => { $("asof").textContent = "โหลดไม่ได้: " + err.message; });
});
if (window.authReady) await authReady;
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
