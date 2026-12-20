(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const ST = { WAIT: ["รอ PO", "warning"], PARTIAL: ["ได้ PO บางส่วน", "teal"] };
const sumAmt = rs => rs.reduce((a, x) => a + x.amount, 0);
const touchCell = x => x.touches ? `${x.touches} ครั้ง<span class="age">ล่าสุด ${ListView.date(x.last)}</span>` : `<span class="badge t-danger">ไม่เคยติดตาม</span>`;
const dueCell = x => x.due ? `<span class="badge t-danger">ต้องตาม</span><span class="age">${esc(x.why)}</span>`
  : x.next ? `<span class="age">นัดไว้ ${ListView.date(x.next)}</span>` : "";
const list = ListView($("list"), {
  search: { ph: "QN ลูกค้า Sale", keys: ["no", "cid", "cust", "sale"] },
  selects: [{ k: "sale", label: "Sale", all: "ทุกคน" }, { k: "type", label: "ธุรกิจ", all: "ทุกประเภท" }],
  chips: { k: "st", label: "สถานะ", tones: ST },
  quick: [{ t: "ต้องตามวันนี้", f: x => x.due }, { t: "ไม่เคยติดตาม", f: x => !x.touches && x.age >= 3 }, { t: "เงียบเกิน 14 วัน", f: x => x.silent >= 14 },
    { t: "มูลค่า 50,000 ขึ้นไป", f: x => x.amount >= 50000 }],
  kpis: [
    { l: "รอ PO ทั้งหมด", tone: "brand", v: sumAmt, money: true, s: rs => rs.length + " ใบ" },
    { l: "ต้องตามวันนี้", tone: "danger", f: x => x.due, v: sumAmt, money: true, s: rs => rs.length + " ใบ" },
    { l: "ไม่เคยติดตาม", tone: "amber", f: x => !x.touches && x.age >= 3, v: sumAmt, money: true, s: rs => rs.length + " ใบ (ส่งเกิน 3 วัน)" },
    { l: "เงียบเกิน 14 วัน", tone: "warning", f: x => x.silent >= 14, v: sumAmt, money: true, s: rs => rs.length + " ใบ" },
    { l: "ติดต่อภายใน 3 วันหลังส่ง", tone: "success", f: x => x.quick != null,
      v: rs => rs.length ? Math.round(rs.filter(x => x.quick).length * 100 / rs.length) : 0, s: rs => "% จาก " + rs.length + " ใบ" },
  ],
  cols: [
    { k: "no", t: "QN", html: x => `<a href="../quotation-calibration/#qn=${encodeURIComponent(x.no)}"><b>${esc(x.no)}</b></a>` },
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true }, { k: "type", t: "ธุรกิจ" },
    { k: "st", t: "สถานะ", type: "badge", tones: ST },
    { k: "submit", t: "ส่งเมื่อ", type: "date" }, { k: "age", t: "ส่งมาแล้ว (วัน)", type: "num" },
    { k: "touches", t: "ติดตาม", html: touchCell, csv: x => x.touches },
    { k: "silent", t: "เงียบมา (วัน)", type: "num" },
    { k: "due", t: "ต้องทำ", sortBy: x => (x.due ? 1 : 0), html: dueCell, csv: x => x.due ? x.why : (x.next || "") },
    { k: "amount", t: "มูลค่า", type: "money" }, { k: "sale", t: "Sale" }],
  title: "ใบรอ PO", unit: "ใบ", sum: "amount", csvName: "Quote_FollowUp", empty: "ไม่มีใบที่รอ PO", sort: { k: "due", desc: true },
});
const by = ListView($("bySale"), {
  cols: [{ k: "sale", t: "Sale", type: "key" }, { k: "n", t: "ใบรอ PO", type: "num" }, { k: "amount", t: "มูลค่า", type: "money" },
    { k: "due", t: "ต้องตามวันนี้", type: "num", html: x => x.due ? `<span class="badge t-danger">${x.due}</span>` : "0", csv: x => x.due },
    { k: "dueAmt", t: "มูลค่าที่ต้องตาม", type: "money" }, { k: "never", t: "ไม่เคยติดตาม", type: "num" },
    { k: "quickPct", t: "ติดต่อใน 3 วัน (%)", type: "num", html: x => x.quickPct == null ? "–" : `<span class="badge t-${x.quickPct >= 80 ? "success" : x.quickPct >= 50 ? "warning" : "danger"}">${x.quickPct}%</span>`, csv: x => x.quickPct },
    { k: "avgTouches", t: "ติดตามเฉลี่ย (ครั้ง/ใบ)", type: "num" }],
  title: "ราย Sale", unit: "คน", csvName: "Quote_FollowUp_By_Sale", empty: "ไม่มีข้อมูล", sort: { k: "due", desc: true },
});
try {
  const r = await fetch("/api/quotation/followup-report");
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  list.set(d.rows || []); by.set(d.bySale || []);
  const due = (d.rows || []).filter(x => x.due).length;
  $("asof").textContent = (d.rows || []).length + " ใบรอ PO · ต้องตามวันนี้ " + due + " ใบ";
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
