(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, money = ListView.money;
let D;
try {
  const r = await fetch("/api/account/collect");
  D = await r.json();
  if (!r.ok) throw new Error(D.error || r.status);
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; return; }
const sum = (rs, k = "amount") => rs.reduce((a, x) => a + (+x[k] || 0), 0);
$("asof").textContent = "ข้อมูล ณ " + ListView.date(D.asof) + " · เกณฑ์ " + D.payDays + " วันเมื่อลูกค้าไม่มีเทอม";
ListView.tabs("tabs");
const thisMonth = String(D.asof || "").slice(0, 7);
D.receipts.forEach(x => { x.month = String(x.date || "").slice(0, 7); });
ListView($("rvList"), {
  search: { ph: "เลข RV ลูกค้า", keys: ["rv", "cust", "cid"] },
  selects: [{ k: "month", label: "เดือน", all: "ทุกเดือน" }],
  dates: { k: "date", label: "วันที่รับ" },
  kpis: [
    { l: "รับชำระแล้ว", tone: "success", v: rs => sum(rs), money: true, s: rs => rs.length + " ใบ RV" },
    { l: "เดือนนี้", tone: "brand", f: x => x.month === thisMonth, v: rs => sum(rs), money: true, s: rs => rs.length + " ใบ RV" },
  ],
  cols: [{ k: "rv", t: "เลข RV / ใบเสร็จ", type: "key" }, { k: "biz", t: "ธุรกิจ", type: "badge", tones: { CAL: ["สอบเทียบ / ซ่อม", "info"], TRN: ["อบรม", "amber"] } }, { k: "date", t: "วันที่", type: "date" }, { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true },
    { k: "invoices", t: "ใบแจ้งหนี้", type: "num" }, { k: "amount", t: "ยอด", type: "money" }],
  title: "ใบรับชำระ / ใบกำกับภาษี", unit: "ใบ", sum: "amount", csvName: "Receipts", sort: { k: "date", desc: true }, empty: "ยังไม่มีเลข RV", rows: D.receipts,
});
D.credit.forEach(x => { x.limitSt = x.limit == null ? "NONE" : x.open > x.limit ? "OVER" : "OK"; });
const LIM = { OK: ["ภายในวงเงิน", "success"], OVER: ["เกินวงเงิน", "danger"], NONE: ["ยังไม่กำหนด", "neutral"] };
const dlg = ListView.dialog("dlg");
ListView($("crList"), {
  search: { ph: "ลูกค้า", keys: ["cid", "name", "term"] },
  selects: [{ k: "term", label: "เทอม", all: "ทุกเทอม" }],
  chips: { k: "limitSt", label: "วงเงิน", tones: LIM },
  quick: [{ t: "มีหนี้เกินกำหนด", f: x => x.over > 0 }],
  kpis: [
    { l: "หนี้คงค้าง", tone: "warning", v: rs => sum(rs, "open"), money: true, s: rs => rs.length + " ราย" },
    { l: "เกินกำหนด", tone: "danger", f: x => x.over > 0, v: rs => sum(rs, "over"), money: true, s: rs => rs.length + " ราย" },
    { l: "เกินวงเงิน", tone: "violet", f: x => x.limitSt === "OVER", v: rs => sum(rs, "open"), money: true, s: rs => rs.length + " ราย" },
  ],
  cols: [{ k: "cid", t: "ลูกค้า", type: "cust", name: "name", wrap: true }, { k: "term", t: "เทอม" }, { k: "days", t: "วัน", type: "num", html: x => String(x.days == null ? D.payDays : x.days) },
    { k: "limit", t: "วงเงิน", type: "money" }, { k: "limitSt", t: "", type: "badge", tones: LIM }, { k: "open", t: "คงค้าง", type: "money" },
    { k: "over", t: "เกินกำหนด", type: "money", html: x => x.over ? `<b style="color:var(--danger)">${money(x.over)}</b>` : "" }, { k: "due", t: "ครบกำหนดถัดไป", type: "date" },
    { t: "", csv: false, sort: false, html: x => `<button class="btn sm" data-lim="${esc(x.cid)}">วงเงิน</button>` }],
  title: "เครดิตลูกค้า", unit: "ราย", sum: "open", sumText: "คงค้าง", csvName: "Customer_Credit", sort: { k: "open", desc: true }, rows: D.credit,
  actions: [{ t: "+ ตั้งวงเงิน", cls: "primary", on: () => { $("ccid").value = $("clim").value = ""; dlg.open(); } }],
});
$("crList").addEventListener("click", e => {
  const b = e.target.closest("button[data-lim]");
  if (!b) return;
  const x = D.credit.find(c => c.cid === b.dataset.lim);
  $("ccid").value = x.cid; $("clim").value = x.limit == null ? "" : x.limit; dlg.open();
});
$("bLim").onclick = async () => {
  const raw = $("clim").value.trim();
  const r = await fetch("/api/account/credit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cid: $("ccid").value, limit: raw === "" ? null : +raw }) });
  const j = await r.json();
  if (!r.ok) { dlg.err(j.error || "บันทึกไม่ได้"); return; }
  location.hash = "credit"; location.reload();
};
const AGE = { CURRENT: ["ยังไม่ถึงกำหนด", "success"], A30: ["เกิน 1–30 วัน", "warning"], A60: ["เกิน 31–60 วัน", "amber"], A90: ["เกิน 61–90 วัน", "danger"], A90P: ["เกิน 90 วัน", "danger"] };
const ageBy = Object.fromEntries((D.aging || []).map(x => [x.bucket, x]));
const band = d => d <= 0 ? "CURRENT" : d <= 30 ? "A30" : d <= 60 ? "A60" : d <= 90 ? "A90" : "A90P";
const RES = { PROMISE: ["นัดจ่าย", "info"], NOANSWER: ["ติดต่อไม่ได้", "warning"], DISPUTE: ["ลูกค้าโต้แย้ง", "danger"], PAIDCLAIM: ["แจ้งว่าจ่ายแล้ว", "teal"], OTHER: ["อื่น ๆ", "neutral"] };
const today = D.asof;
(D.chase || []).forEach(x => { x.band = band(x.days); x.broken = !!x.promise && x.promise < today; });
const lastCell = x => x.last
  ? `${ListView.date(x.last)} <span class="badge t-${(RES[x.result] || RES.OTHER)[1]}">${esc((RES[x.result] || RES.OTHER)[0])}</span><span class="age">${x.contacts} ครั้ง · ${esc(x.by)}</span>`
  : `<span class="age late">ยังไม่เคยทวง</span>`;
const promiseCell = x => !x.promise ? "" : ListView.date(x.promise)
  + (x.broken ? `<span class="age late">เลยวันนัด</span>` : x.promise === today ? `<span class="badge t-amber">วันนี้</span>` : "")
  + (x.promiseAmt != null ? `<span class="age">${money(x.promiseAmt)}</span>` : "");
ListView($("agList"), {
  url: true,   /* ลิงก์จากสรุปรายสัปดาห์ : ?chip=A30,A60&quick=เลยวันนัดจ่าย#aging */
  search: { ph: "ใบแจ้งหนี้ ลูกค้า Sale", keys: ["invoice", "cust", "cid", "sale"] },
  selects: [{ k: "sale", label: "Sale", all: "ทุกคน" }],
  chips: { k: "band", label: "อายุหนี้", tones: AGE },
  quick: [{ t: "ยังไม่เคยทวง", f: x => !x.last }, { t: "เลยวันนัดจ่าย", f: x => x.broken }, { t: "ลูกค้าโต้แย้ง", f: x => x.result === "DISPUTE" }],
  onRow: x => window.CollectLog.open(x.invoice, { onSaved: () => { location.hash = "aging"; location.reload(); } }),
  kpis: Object.entries(AGE).map(([k, v]) => ({ l: v[0], tone: v[1], f: k === "CURRENT" ? null : x => x.band === k, v: () => (ageBy[k] || { amount: 0 }).amount, money: true, s: () => (ageBy[k] || { n: 0 }).n + " ใบ" })),
  cols: [{ k: "invoice", t: "ใบแจ้งหนี้", type: "key" }, { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true }, { k: "due", t: "ครบกำหนด", type: "date" },
    { k: "days", t: "เกิน (วัน)", type: "num" }, { k: "band", t: "อายุหนี้", type: "badge", tones: AGE }, { k: "amount", t: "ยอด", type: "money" },
    { k: "sale", t: "Sale" },
    { k: "last", t: "ทวงล่าสุด", wrap: true, csv: x => x.last ? x.last + " " + (RES[x.result] || RES.OTHER)[0] : "", html: lastCell },
    { k: "promise", t: "นัดจ่าย", type: "date", html: promiseCell },
    { t: "", csv: false, sort: false, html: x => `<button class="btn sm" data-letter="${esc(x.invoice)}">จดหมาย</button>` }],
  title: "ใบที่ต้องทวง (คลิกเพื่อบันทึกการทวง)", unit: "ใบ", sum: "amount", csvName: "AR_Aging", sort: { k: "days", desc: true }, empty: "ไม่มีใบที่เกินกำหนด", rows: D.chase || [],
});
$("agList").addEventListener("click", async e => {
  const b = e.target.closest("button[data-letter]");
  if (!b) return;
  e.stopPropagation();
  const r = await fetch("/api/account/collect-letter", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ invoice: b.dataset.letter }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { alert(j.error || r.status); return; }
  const w = window.open("", "_blank");
  if (w) { w.document.write("<pre style='font:16px sans-serif;white-space:pre-wrap'>" + j.text.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])) + "</pre>"); w.print(); }
});
const BK = { OVER: ["เกินกำหนดแล้ว", "danger"], D30: ["ภายใน 30 วัน", "warning"], D60: ["31–60 วัน", "info"], LATER: ["หลังจากนั้น", "brand"] };
const fc = Object.keys(BK).map(k => Object.assign({ bucket: k, n: 0, amount: 0 }, (D.forecast || []).find(x => x.bucket === k) || {}));
ListView($("fcList"), {
  kpis: Object.entries(BK).map(([k, v]) => ({ l: v[0], tone: v[1], f: x => x.bucket === k, v: rs => sum(rs), money: true, s: rs => sum(rs, "n") + " ใบ" })),
  cols: [{ k: "bucket", t: "ช่วง", type: "badge", tones: BK }, { k: "n", t: "จำนวนใบ", type: "num" }, { k: "amount", t: "ยอดที่คาดว่าจะได้รับ", type: "money" }],
  title: "พยากรณ์รับเงิน", unit: "ช่วง", sum: "amount", csvName: "Cash_Forecast", rows: fc,
});
const byMonth = {};
D.receipts.forEach(x => { const m = x.month || "ไม่ทราบเดือน"; byMonth[m] = (byMonth[m] || 0) + x.amount; });
const out = {}; (D.outflows || []).forEach(x => { out[x.month] = x.amount; });
const cash = [...new Set([...Object.keys(byMonth), ...Object.keys(out)])].map(m => ({ month: m, inn: byMonth[m] || 0, out: out[m] || 0 }));
cash.forEach(x => { x.net = Math.round((x.inn - x.out) * 100) / 100; x.year = x.month.slice(0, 4); });
ListView($("cashList"), {
  selects: [{ k: "year", label: "ปี", all: "ทุกปี" }],
  quick: [{ t: "เดือนที่ติดลบ", f: x => x.net < 0 }],
  kpis: [{ l: "เงินเข้า", tone: "success", v: rs => sum(rs, "inn"), money: true }, { l: "เงินออก", tone: "danger", v: rs => sum(rs, "out"), money: true },
    { l: "สุทธิ", tone: "brand", v: rs => sum(rs, "net"), money: true }],
  cols: [{ k: "month", t: "เดือน", type: "key" }, { k: "inn", t: "เงินเข้า", type: "money" }, { k: "out", t: "เงินออก", type: "money" },
    { k: "net", t: "สุทธิ", type: "money", html: x => `<b style="color:var(--${x.net < 0 ? "danger" : "success"})">${money(x.net)}</b>` }],
  title: "เงินเข้าออกรายเดือน", unit: "เดือน", sum: "net", sumText: "สุทธิ", csvName: "Cash_Monthly", sort: { k: "month", desc: true }, empty: "ยังไม่มีเลข RV หรือรายจ่าย", rows: cash,
});

/* เงินสดล่วงหน้า : ยอดเปิดบัญชี + รับคาด - จ่ายคาด แยก 30/60/90 วัน */
const cf = await fetch("/api/account/cashflow").then(r => r.json()).catch(() => ({}));
$("cfList").innerHTML =
  `<div class="kpis">` +
  `<div class="kpi"><div class="l">ยอดเปิดบัญชี</div><div class="v" style="color:var(--brand)">${money(cf.opening || 0)}</div><div class="s">เดินบัญชีทั้งหมด</div></div>` +
  (cf.overdueIn ? `<div class="kpi"><div class="l">เลยกำหนดค้างรับ</div><div class="v" style="color:var(--danger)">${money(cf.overdueIn)}</div><div class="s">ควรเร่งทวง</div></div>` : "") +
  (cf.overdueOut ? `<div class="kpi"><div class="l">เลยกำหนดค้างจ่าย</div><div class="v" style="color:var(--warning)">${money(cf.overdueOut)}</div><div class="s">เจ้าหนี้ที่เลยกำหนด</div></div>` : "") +
  `</div><div id="cfRows"></div>`;
ListView($("cfRows"), {
  kpis: [{ l: "สุทธิ 90 วัน", tone: "brand", f: x => x.days === 90, v: () => ((cf.horizons || []).find(x => x.days === 90) || { net: 0 }).net, money: true },
    { l: "ปิด 90 วัน", tone: "success", f: () => false, v: () => ((cf.horizons || []).find(x => x.days === 90) || { closing: 0 }).closing, money: true }],
  cols: [{ k: "label", t: "ช่วงเวลา", type: "key" }, { k: "inflow", t: "รับคาด", type: "money" }, { k: "outflow", t: "จ่ายคาด", type: "money" },
    { k: "net", t: "สุทธิ", type: "money", html: x => `<b style="color:var(--${x.net < 0 ? "danger" : "success"})">${money(x.net)}</b>` },
    { k: "closing", t: "ยอดปิดสะสม", type: "money", html: x => `<b style="color:var(--${x.closing < 0 ? "danger" : "success"})">${money(x.closing)}</b>` }],
  title: "พยากรณ์เงินสดล่วงหน้า", unit: "ช่วง", sum: "inflow", csvName: "Cash_Flow_Forecast", rows: cf.horizons || [],
});

/* วงเงินที่ถูกระงับอัตโนมัติ (Credit_Control.sql) */
async function loadHold() {
  const j = await fetch("/api/account/credit-hold").then(r => r.json()).catch(() => ({}));
  $("chList").innerHTML = "";
  if (!j.ready) { $("chList").innerHTML = `<p class="note">ยังไม่ได้ติดตั้ง Credit_Control.sql (ตาราง v_Cus_CreditHold)</p>`; return; }
  ListView($("chList"), {
    search: { ph: "ลูกค้า", keys: ["cid", "name"] },
    kpis: [
      { l: "ถูกระงับ", tone: "danger", v: rs => rs.length, s: () => "ราย" },
      { l: "หนี้คงค้าง", tone: "warning", v: rs => sum(rs, "open"), money: true },
      { l: "เกินกำหนด", tone: "violet", v: rs => sum(rs, "over"), money: true },
    ],
    cols: [{ k: "cid", t: "ลูกค้า", type: "cust", name: "name", wrap: true }, { k: "limit", t: "วงเงิน", type: "money" },
      { k: "open", t: "คงค้าง", type: "money" }, { k: "over", t: "เกินกำหนด", type: "money" }, { k: "reason", t: "เหตุผล", wrap: true }],
    title: "ลูกค้าที่ถูกระงับวงเงินเครดิต", unit: "ราย", sum: "open", sumText: "คงค้าง", csvName: "Credit_Hold", sort: { k: "over", desc: true }, empty: "ไม่มีลูกค้าถูกระงับวงเงิน", rows: j.rows || [],
    actions: [{ t: "ประเมินใหม่ทันที", on: refreshHold }],
  });
}
async function refreshHold() {
  try {
    const p = await fetch("/api/account/credit-hold/refresh", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ preview: true }) }).then(r => r.json());
    const s = p.preview
      ? `จะระงับเพิ่ม ${(p.rows || []).filter(x => !x.holdNow && x.holdNext).length} ราย · ปลด ${(p.rows || []).filter(x => x.holdNow && !x.holdNext).length} ราย`
      : `ระงับเพิ่ม ${p.NewHold} · ปลด ${p.NewRelease} · รวมถูกระงับ ${p.TotalHold} ราย`;
    if (p.preview) {
      const detail = (p.rows || []).slice(0, 20).map(x => (x.holdNext ? "ระงับ" : "ปลด") + "  " + (x.name || x.cid) + (x.reasonNext ? " — " + x.reasonNext : "")).join("\n");
      if (!confirm(s + (detail ? "\n\n" + detail : "") + "\n\nบันทึกเลยหรือไม่?")) return;
    }
    const r = await fetch("/api/account/credit-hold/refresh", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) }).then(r => r.json());
    alert(`ระงับเพิ่ม ${r.NewHold} · ปลด ${r.NewRelease} · รวมถูกระงับ ${r.TotalHold} ราย`);
  } catch (e) { alert(e.message || "เกิดข้อผิดพลาด"); }
  await loadHold();
}
loadHold();
})();
