(async function () {
"use strict";
const $ = id => document.getElementById(id);
const ST = { PO: ["ได้ PO ยังไม่ลงทะเบียน", "danger"], QUOTE: ["เสนอราคา", "neutral"], REG: ["ลงทะเบียนแล้ว", "success"] };
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
const lv = ListView($("list"), {
  search: { ph: "เลขใบ ลูกค้า โครงการ", keys: ["qn", "cust", "cid", "project", "po"] },
  selects: [{ k: "sale", label: "Sale", all: "ทุกคน" }],
  dates: { k: "date", label: "วันที่เสนอ" },
  chips: { k: "status", tones: ST },
  kpis: [
    { l: "ได้ PO ยังไม่ลงทะเบียน", tone: "danger", f: x => x.status === "PO", v: sum, money: true },
    { l: "ลงทะเบียนแล้ว", tone: "success", f: x => x.status === "REG", v: sum, money: true },
  ],
  cols: [
    { k: "qn", t: "ใบเสนอราคา", type: "key" }, { k: "date", t: "วันที่เสนอ", type: "date" },
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true }, { k: "project", t: "โครงการ", wrap: true }, { k: "sale", t: "Sale" },
    { k: "amount", t: "ยอดเสนอ", type: "money" }, { k: "po", t: "PO" }, { k: "poDate", t: "วันที่ PO", type: "date" },
    { k: "status", t: "สถานะ", type: "badge", tones: ST },
  ],
  title: "ใบเสนอราคาค่าอบรม (โปรแกรมเดิม)", unit: "ใบ", sum: "amount", csvName: "Training_Quotation_CalLAB", empty: "ไม่มีใบเสนอราคาค่าอบรมเดิม", sort: { k: "date", desc: true },
});
if (window.authReady) await authReady;
try {
  const r = await fetch("/api/training/legacy-quotes");
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  const po = j.rows.filter(x => x.status === "PO");
  $("asof").textContent = j.rows.length + " ใบ · ได้ PO ยังไม่ลงทะเบียน " + po.length + " ใบ";
  lv.set(j.rows);
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
