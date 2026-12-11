(async function () {
"use strict";
const $ = id => document.getElementById(id);
const G = { G1: ["กลุ่ม 1", "info"], G2: ["กลุ่ม 2", "violet"] };
const s = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
try {
  const r = await fetch("/api/crm/overview");
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  d.types.forEach(x => { x.group = x.type === "Calibration" ? "G1" : "G2"; x.rate = x.openN + x.wonN ? Math.round(x.wonN / (x.openN + x.wonN) * 1000) / 10 : null; });
  $("asof").textContent = "ข้อมูล ณ " + window.fmtDate(d.asof) + " · ใบที่ยังเปิด " + d.openQuote + " · งาน Recall ที่ค้าง " + d.dueRecall;
  ListView($("typeList"), {
    selects: [{ k: "group", label: "กลุ่ม", all: "ทุกกลุ่ม", text: v => G[v][0] }],
    kpis: [
      { l: "กลุ่ม 1 เปิดอยู่", tone: "warning", f: x => x.group === "G1", v: s("openAmt"), money: true, s: rs => s("openN")(rs) + " ใบ" },
      { l: "กลุ่ม 1 ได้งาน", tone: "success", f: x => x.group === "G1", v: s("wonAmt"), money: true, s: rs => s("wonN")(rs) + " ใบ" },
      { l: "กลุ่ม 2 เปิดอยู่", tone: "warning", f: x => x.group === "G2", v: s("openAmt"), money: true, s: rs => s("openN")(rs) + " ใบ" },
      { l: "กลุ่ม 2 ได้งาน", tone: "success", f: x => x.group === "G2", v: s("wonAmt"), money: true, s: rs => s("wonN")(rs) + " ใบ" },
      { l: "Recall ที่ค้าง", tone: "violet", v: () => d.dueRecall, s: () => "งาน" },
    ],
    cols: [{ k: "type", t: "ธุรกิจ", type: "key" }, { k: "group", t: "กลุ่ม", type: "badge", tones: G },
      { k: "openN", t: "ใบที่ยังเปิด", type: "num" }, { k: "openAmt", t: "มูลค่าที่เปิด", type: "money" },
      { k: "wonN", t: "ได้งาน", type: "num" }, { k: "wonAmt", t: "มูลค่าได้งาน", type: "money" }, { k: "rate", t: "อัตราได้งาน %", type: "num" }],
    title: "แยกประเภทธุรกิจ", unit: "ประเภท", sum: "openAmt", sumText: "มูลค่าที่เปิด", csvName: "Sales_Overview", rows: d.types,
  });
  ListView($("fcList"), {
    kpis: [{ l: "คาดว่าจะได้ PO", tone: "teal", v: s("amount"), money: true, s: rs => s("n")(rs) + " ใบ" }],
    cols: [{ k: "month", t: "เดือน", type: "key" }, { k: "n", t: "จำนวนใบ", type: "num" }, { k: "amount", t: "มูลค่า", type: "money" }],
    title: "ตามเดือนที่คาด", unit: "เดือน", sum: "amount", csvName: "PO_Forecast", sort: { k: "month" },
    empty: "ยังไม่มีรายการที่ใส่วันที่คาดว่าจะได้ PO", rows: d.forecast || [],
  });
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
