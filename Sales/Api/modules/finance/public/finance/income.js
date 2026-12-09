(async function () {
"use strict";
const $ = id => document.getElementById(id);
const s = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
try {
  const res = await fetch("/api/account/income");
  const d = await res.json();
  if (!res.ok) throw new Error(d.error || res.status);
  $("asof").textContent = "รับเงินถึง " + window.fmtDate(d.asof);
  (d.months || []).forEach(x => { x.year = String(x.month).slice(0, 4); });
  ListView($("list"), {
    selects: [{ k: "year", label: "ปี", all: "ทุกปี" }],
    kpis: [
      { l: "เดือนนี้", tone: "success", v: () => d.thisMonth, money: true, s: () => "รับเงินในเดือนของวันนี้" },
      { l: "เดือนก่อน", tone: "brand", v: () => d.lastMonth, money: true, s: () => "เดือนปฏิทินก่อนหน้า" },
      { l: "ตั้งแต่ต้นปี", tone: "warning", v: () => d.ytd, money: true, s: () => (d.asof || "").slice(0, 4) },
      { l: "ในแล็บ (ตามตัวกรอง)", tone: "info", v: s("inLab"), money: true },
      { l: "นอกสถานที่", tone: "teal", v: s("onSite"), money: true },
      { l: "ซ่อม", tone: "violet", v: s("repair"), money: true },
      { l: "อบรม", tone: "amber", v: s("training"), money: true, s: () => "ตามวันรับเงินที่หน้าอบรม" },
      { l: "สินค้า", tone: "neutral", v: s("product"), money: true, s: () => "รายการรับเงินที่บันทึกในระบบ" },
    ],
    cols: [{ k: "month", t: "เดือน", type: "key" }, { k: "inLab", t: "ในแล็บ", type: "money" }, { k: "onSite", t: "นอกสถานที่", type: "money" },
      { k: "repair", t: "ซ่อม", type: "money" }, { k: "training", t: "อบรม", type: "money" }, { k: "product", t: "สินค้า", type: "money" },
      { k: "amount", t: "รวม", type: "money", html: x => `<b>${ListView.money(x.amount)}</b>` }, { k: "n", t: "รายการ", type: "num" }],
    title: "รายได้รายเดือน", unit: "เดือน", sum: "amount", csvName: "Income", sort: { k: "month", desc: true }, empty: "ยังไม่มีการรับเงิน", rows: d.months || [],
  });
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
