(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const KIND = { QUOTE: ["ใบเสนอราคา", "info"], RECALL: ["Recall", "violet"], CONTRACT: ["สัญญา", "teal"], INVOICE: ["ใบแจ้งหนี้", "danger"], REPAIR: ["งานซ่อม", "amber"], STOCK: ["ของเข้าแล้ว", "success"], ETA: ["รอของเข้า", "warning"], ACTIVITY: ["นัดติดต่อ", "indigo"], TRAIN: ["อบรม", "teal"] };
const MINE = { OWN: ["ดูแลเอง", "info"], REFER: ["อีกกลุ่มส่งมา", "violet"] };
const href = x => x.kind === "QUOTE" || x.kind === "REPAIR" || x.kind === "STOCK" || x.kind === "ETA" ? `../quotation/#qn=${encodeURIComponent(x.title)}` : x.kind === "RECALL" ? "../recall/" : x.kind === "TRAIN" ? "../training/#lead" : x.kind === "INVOICE" ? "#due" : "../customers/contracts.html";
const today = new Date().toISOString().slice(0, 10);
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
/* วันยืนราคา : Due Date ของใบ  ใบที่ไม่มี (ใบเก่าจาก CalLAB) ประมาณจากวันส่ง + 30 วัน */
const in7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
const soon = x => x.valid && x.valid >= today && x.valid <= in7;
const daysTo = s => Math.round((new Date(s) - new Date(today)) / 864e5);
const validCell = x => {
  const v = x.valid || x.due; if (!v) return "";
  const est = x.valid && x.validEst ? `<span class="age">ประมาณ (ส่ง + 30 วัน)</span>` : "";
  if (!x.valid) return ListView.date(v);
  const d = daysTo(x.valid);
  return `${ListView.date(x.valid)}${d < 0 ? `<span class="age late">หมดอายุแล้ว ${-d} วัน</span>` : d <= 7 ? `<span class="badge t-amber">อีก ${d} วัน</span>` : ""}${est}`;
};
let sugLoaded = false;
ListView.tabs("tabs", t => { if (t === "sug" && !sugLoaded) queueMicrotask(loadSug); });   /* รอให้ตารางแนะนำ (ด้านล่าง) สร้างเสร็จก่อน */
const SUG = { OPENED: ["ลูกค้าเปิดดูใบ", "indigo"], WINBACK: ["ดึงลูกค้ากลับ", "danger"], RECALL: ["Recall", "violet"], ACCOUNT: ["ลูกค้าหลัก", "amber"], CROSS: ["ขายเพิ่ม", "teal"] };
const priTone = p => p >= 900 ? "danger" : p >= 500 ? "amber" : p >= 200 ? "warning" : "neutral";
const priCell = x => x.pri == null ? "" : `<span class="badge t-${priTone(x.pri)}" title="คะแนนเร่งด่วน ${x.pri}">${x.pri >= 900 ? "ด่วนมาก" : x.pri >= 500 ? "ด่วน" : x.pri >= 200 ? "ควรทำ" : "ปกติ"}</span>`;
const due = ListView($("dueList"), {
  search: { ph: "เรื่อง ลูกค้า เหตุ", keys: ["title", "who", "why"] },
  selects: [{ k: "sale", label: "Sale", all: "ทุกคน" }],
  chips: { k: "kind", label: "ชนิด", tones: KIND },
  kpis: [{ l: "งานที่ถึงกำหนด", tone: "brand" }, ...Object.entries(KIND).map(([k, v]) => ({ l: v[0], tone: v[1], f: x => x.kind === k }))],
  cols: [{ k: "pri", t: "สำคัญ", sortBy: x => x.pri || 0, html: priCell, csv: x => x.pri },
    { k: "when", t: "เมื่อ", type: "date", html: x => `<span class="${x.when < today ? "age late" : ""}">${ListView.date(x.when)}</span>` },
    { k: "kind", t: "ชนิด", type: "badge", tones: KIND }, { k: "title", t: "เรื่อง", html: x => x.kind === "INVOICE" ? `<a href="#due" data-inv="${esc(x.title)}" title="บันทึกการทวง"><b>${esc(x.title)}</b></a>`
      : x.kind === "ACTIVITY" ? `<a href="#due" data-follow="${esc(x.title)}" data-id="${x.act || ""}" title="บันทึกผลการติดต่อ"><b>${esc(x.title)}</b></a>`
      : `<a href="${href(x)}"><b>${esc(x.title)}</b></a>` },
    { k: "who", t: "ลูกค้า", wrap: true }, { k: "why", t: "เหตุ", wrap: true }, { k: "sale", t: "Sale" }],
  title: "วันนี้ต้องทำ", unit: "งาน", csvName: "My_Work_Due", empty: "ไม่มีงานที่ถึงกำหนด", sort: { k: "pri", desc: true },
});
const open = ListView($("openList"), {
  search: { ph: "QN ลูกค้า Sale", keys: ["no", "cid", "cust", "sale", "refer"] },
  selects: [{ k: "type", label: "ธุรกิจ", all: "ทุกประเภท" }, { k: "sale", label: "Sale", all: "ทุกคน" }],
  chips: { k: "st", tones: ListView.QST },
  quick: [{ t: "ถึงนัดติดตาม", f: x => x.next && x.next <= today }, { t: "ราคาใกล้หมดอายุ (7 วัน)", f: soon },
    { t: "ราคาหมดอายุแล้ว", f: x => x.valid && x.valid < today }, { t: "อีกกลุ่มส่งมา", f: x => x.mine === "REFER" },
    { t: "มูลค่าสูง + เร่งด่วน", f: x => (x.pri || 0) >= 500 }],
  kpis: [
    { l: "ใบที่ยังเปิด", tone: "brand", v: sum, money: true },
    { l: "รอ PO", tone: "warning", f: x => x.st === "WAIT_PO", v: sum, money: true },
    { l: "ร่าง (ยังไม่ส่ง)", tone: "neutral", f: x => x.st === "DRAFT", v: sum, money: true },
    { l: "ถึงนัดติดตาม", tone: "danger", f: x => x.next && x.next <= today, v: sum, money: true },
    { l: "ราคาใกล้หมดอายุ (7 วัน)", tone: "amber", f: soon, v: sum, money: true },
    { l: "อีกกลุ่มส่งมา", tone: "violet", f: x => x.mine === "REFER", v: sum, money: true },
  ],
  cols: [{ k: "pri", t: "สำคัญ", sortBy: x => x.pri || 0, html: priCell, csv: x => x.pri },
    { k: "no", t: "QN", html: x => `<a href="../quotation/#qn=${encodeURIComponent(x.no)}"><b>${esc(x.no)}</b></a>` },
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true }, { k: "type", t: "ธุรกิจ" },
    { k: "st", t: "สถานะ", html: x => ListView.qst(x.st, x.stText), csv: x => x.stText },
    { k: "mine", t: "ที่มา", type: "badge", tones: MINE },
    { k: "valid", t: "ยืนราคาถึง", sortBy: x => x.valid || x.due, csv: x => x.valid || x.due, html: validCell },
    { k: "next", t: "นัดติดตาม", type: "date", html: x => x.next ? `<span class="${x.next <= today ? "badge t-danger" : ""}">${ListView.date(x.next)}</span>` : "" },
    { k: "amount", t: "มูลค่า", type: "money" },
    { k: "sale", t: "Sale", html: x => esc(x.sale) + (x.refer && x.mine !== "REFER" ? `<span class="age">ผู้แนะนำ ${esc(x.refer)}</span>` : "") }],
  title: "ใบที่ยังเปิด", unit: "ใบ", sum: "amount", csvName: "My_Work_Open", empty: "ไม่มีใบที่ยังเปิดอยู่", sort: { k: "pri", desc: true },
});
const train = ListView($("trainList"), {
  search: { ph: "รุ่น หลักสูตร ลูกค้า", keys: ["classNo", "course", "cid"] },
  kpis: [{ l: "รุ่นที่ส่งต่อมา", tone: "brand", v: sum, money: true }],
  cols: [{ k: "classNo", t: "รุ่น", type: "key" }, { k: "course", t: "หลักสูตร", wrap: true }, { k: "cid", t: "ลูกค้า", type: "cust" },
    { k: "start", t: "วันเริ่ม", type: "date" }, { k: "amount", t: "ยอด", type: "money" }],
  title: "อบรมที่ส่งต่อมา", unit: "รุ่น", sum: "amount", csvName: "My_Work_Training", empty: "ไม่มีรุ่นที่เป็นผู้แนะนำ", sort: { k: "start", desc: true },
});
const sug = ListView($("sugList"), {
  search: { ph: "ลูกค้า เหตุผล", keys: ["cid", "cust", "title", "why"] },
  selects: [{ k: "sale", label: "Sale", all: "ทุกคน" }],
  chips: { k: "kind", label: "ชนิด", tones: SUG },
  kpis: [{ l: "มูลค่าที่คาดว่าได้", tone: "brand", v: rs => rs.reduce((a, x) => a + x.value, 0), money: true, s: rs => rs.length + " ลูกค้า" },
    ...Object.entries(SUG).map(([k, v]) => ({ l: v[0], tone: v[1], f: x => x.kind === k, v: rs => rs.reduce((a, x) => a + x.value, 0), money: true, s: rs => rs.length + " ลูกค้า" }))],
  cols: [{ k: "kind", t: "ชนิด", type: "badge", tones: SUG },
    { k: "cid", t: "ลูกค้า", wrap: true, html: x => `<a href="../customers/#cid=${encodeURIComponent(x.cid)}"><b>${esc(x.cust || x.cid)}</b></a><span class="age">${esc(x.cid)}</span>`, csv: x => x.cid + " " + (x.cust || "") },
    { k: "title", t: "เรื่อง", wrap: true, html: x => `<b>${esc(x.title)}</b><span class="age">${esc(x.why)}</span>`, csv: x => x.title + " · " + x.why },
    { k: "value", t: "มูลค่าที่คาด", type: "money" }, { k: "sale", t: "Sale" },
    { t: "ทำต่อ", csv: x => x.action, html: x => `<button class="btn sm primary" data-sug-log="${esc(x.cid)}" data-qn="${esc(x.qn || "")}" title="${esc(x.action)}">บันทึกการติดต่อ</button>
      <select class="sm" data-skip="${esc(x.kind)}|${esc(x.ref || x.cid)}" aria-label="ข้ามรายการนี้"><option value="">ข้าม…</option><option value="7">7 วัน</option><option value="30">30 วัน</option><option value="90">90 วัน</option></select>` }],
  title: "แนะนำให้ติดต่อ", unit: "ลูกค้า", sum: "value", sumText: "มูลค่าที่คาด", csvName: "My_Work_Suggest", empty: "ไม่มีงานแนะนำ", sort: { k: "value", desc: true },
});
async function loadSug() {
  sugLoaded = true;
  try {
    const r = await fetch("/api/crm/my-work/suggest");
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.status);
    sug.set(d.rows || []);
  } catch (e) { sugLoaded = false; $("sugList").insertAdjacentHTML("afterbegin", `<p class="note">โหลดงานแนะนำไม่ได้: ${esc(e.message)}</p>`); }
}
$("sugList").addEventListener("click", e => {
  const b = e.target.closest("[data-sug-log]"); if (!b) return;
  window.ActivityLog.open(b.dataset.sugLog, { qn: b.dataset.qn || undefined, onSaved: () => { load(); if (b.dataset.qn) loadSug(); } });
});
$("sugList").addEventListener("change", async e => {
  const s = e.target.closest("[data-skip]"); if (!s || !s.value) return;
  const [kind, ref] = s.dataset.skip.split("|");
  const r = await fetch("/api/crm/suggest-dismiss", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, ref, days: Number(s.value) }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { alert(d.error || "ข้ามไม่ได้"); s.value = ""; return; }
  loadSug();
});
/* ใบแจ้งหนี้ : คลิกเพื่อบันทึกการทวง (ลูกค้านัดจ่ายแล้ว ใบจะหายจากรายการจนถึงวันนัด)
   นัดติดต่อ : คลิกเพื่อบันทึกผล บันทึกแล้วนัดเดิมปิดและหายจากรายการ */
$("dueList").addEventListener("click", e => {
  const a = e.target.closest("[data-inv]"), c = e.target.closest("[data-follow]"); if (!a && !c) return;
  e.preventDefault();
  if (a) window.CollectLog.open(a.dataset.inv, { onSaved: () => load() });
  else window.ActivityLog.open(c.dataset.follow, { closeId: Number(c.dataset.id) || null, onSaved: () => load() });
});
const loadGap = async () => {
  const r = await fetch("/api/kpi/mine");
  if (r.status === 403 || r.status === 401) return;
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !(d.lines || []).length) return;
  const person = (d.people || [])[0];
  const score = person && person.score != null ? person.score.toFixed(1) : "–";
  const gaps = (d.gaps || []).map(x => x.text).join(" · ");
  $("kpiGap").hidden = false;
  $("kpiText").textContent = (d.closed ? "ปิดแล้ว · " : "") + "คะแนน " + score + (person && person.grade ? " เกรด " + person.grade : "") + (gaps ? " · " + gaps : " · ถึงเป้าในหัวข้อที่มีน้ำหนัก");
};
const load = async () => { try {
  loadGap();
  const r = await fetch("/api/crm/my-work");
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  const referred = d.rows.filter(x => x.mine === "REFER").length;
  $("asof").textContent = (d.user ? d.user + " · " : "ทุกคน · ") + (d.due || []).length + " งานวันนี้ · " + d.rows.length + " ใบ" + (referred ? " · ส่งต่อ " + referred : "");
  d.rows.forEach(x => { if (x.mine !== "REFER") x.mine = "OWN"; });
  due.set(d.due || []); open.set(d.rows); train.set(d.training || []);
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; } };
load();
})();
