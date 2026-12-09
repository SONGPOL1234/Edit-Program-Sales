(async function () {
"use strict";
const $ = id => document.getElementById(id);
const s = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
try {
  const r = await fetch("/api/account/tax");
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  $("asof").textContent = "อัตรา " + d.vatRate + "%";
  d.rows.forEach(x => { x.year = String(x.month).slice(0, 4); x.total = Math.round((x.amount + x.vat) * 100) / 100; });
  ListView($("list"), {
    selects: [{ k: "year", label: "ปี", all: "ทุกปี" }],
    kpis: [
      { l: "ฐานภาษี", tone: "brand", v: s("amount"), money: true, s: rs => rs.length + " เดือน" },
      { l: "ภาษีขาย", tone: "warning", v: s("vat"), money: true, s: () => "คำนวณ " + d.vatRate + "%" },
      { l: "รวมภาษี", tone: "teal", v: s("total"), money: true, s: rs => s("n")(rs) + " ใบ" },
    ],
    cols: [{ k: "month", t: "เดือน", type: "key" }, { k: "n", t: "จำนวนใบ", type: "num" },
      { k: "cal", t: "สอบเทียบ", type: "money" }, { k: "prd", t: "สินค้า", type: "money" }, { k: "trn", t: "อบรม", type: "money" },
      { k: "amount", t: "ฐานภาษี", type: "money" }, { k: "vat", t: "ภาษีขาย", type: "money" }, { k: "total", t: "รวมภาษี", type: "money" }],
    title: "ภาษีขายรายเดือน", unit: "เดือน", sum: "vat", sumText: "ภาษีขาย", csvName: "Sales_VAT", sort: { k: "month", desc: true },
    empty: "ยังไม่มีใบแจ้งหนี้", rows: d.rows,
  });
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
