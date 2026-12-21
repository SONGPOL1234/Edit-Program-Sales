(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const money = ListView.money;
const CO = "บริษัท โปรเฟสชั่นแนล แคริเบรชั่น แอนด์ เซอร์วิสเซส จำกัด";
const CAT = ["มิติ", "ความดัน", "อุณหภูมิ", "มวล", "ไฟฟ้า", "ทั่วไป"];
const MO = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
async function api(path, body) {
  const r = await fetch("/api/training/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || r.status);
  return j;
}
const CST = { OPEN: ["เปิดรับ", "info"], FULL: ["เต็ม", "warning"], DONE: ["จบแล้ว", "success"], CLOSED: ["ปิด", "neutral"], CANCEL: ["ยกเลิก", "danger"] };
const TYPE = { P: ["Public", "info"], I: ["In-house", "violet"] };
const TR = { I: ["ภายใน", "info"], E: ["ภายนอก", "violet"] };
const ACT = { ON: ["ใช้งาน", "success"], OFF: ["ปิดใช้งาน", "neutral"] };
const CERT = { VALID: ["ใช้ได้", "success"], SOON: ["ใกล้หมด", "warning"], EXPIRED: ["หมดอายุ", "danger"], PENDING: ["ยังไม่ได้รับ", "info"], FAIL: ["ไม่ผ่าน", "danger"], ABSENT: ["ขาด", "neutral"] };
const LEAD = { A: ["A สอบเทียบเยอะ", "info"], B: ["B ทบทวนใบประกาศ", "warning"], C: ["C ต่อยอดหลักสูตร", "violet"], D: ["D จากแบบประเมิน", "teal"] };
const FOLLOW = { NEW: ["ยังไม่ติดตาม", "neutral"], C: ["ติดต่อแล้ว", "info"], Q: ["เสนอราคา", "amber"], W: ["ได้สมัคร", "success"], X: ["ไม่สนใจ", "neutral"] };
const PAY = { DUE: ["ยังไม่วางบิล", "warning"], INV: ["วางบิลแล้ว", "amber"], PAID: ["รับเงินแล้ว", "success"] };
const SRC = { TEAM: "ทีมอบรม", SALE: "Sale สอบเทียบ", WEB: "เว็บ" };
const WARN = { NOT_APPROVED: "ยังไม่ได้อนุมัติหลักสูตร", QUAL_EXPIRED: "คุณสมบัติหมดอายุ", CONFLICT: "ตารางสอนชน" };
const sum = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
const today = new Date().toISOString().slice(0, 10);
const addDays = (iso, n) => { const [y, m, d] = iso.split("-").map(Number); const dt = new Date(y, m - 1, d + n); const p = x => String(x).padStart(2, "0"); return dt.getFullYear() + "-" + p(dt.getMonth() + 1) + "-" + p(dt.getDate()); };
const soon = addDays(today, 90);
const badge = (map, k) => { const x = map[k] || [k || "", "neutral"]; return k == null || k === "" ? "" : `<span class="badge t-${x[1]}">${esc(x[0])}</span>`; };
let D = { courses: [], classes: [], trainers: [], regs: [], attendees: [], leads: [], evals: [], unpaid: [], settings: { pass: 60, growth: 10, warnDays: 90 } };
let viewNo = null, histCid = null;
/* สิทธิ์ (ฝั่งเซิร์ฟเวอร์ตรวจซ้ำทุกครั้ง) : แก้ข้อมูลอบรม = เจ้าหน้าที่ / ผู้จัดการ · ลงทะเบียน = Sale ด้วย
   วางบิล รับเงิน = บัญชี / ผู้จัดการ · เป้าทีม = ผู้จัดการ · Sale ไม่เห็นต้นทุน กำไร ค่าวิทยากร */
const U = await window.authReady;
const MGR = ["SALES_MGR", "GM", "MD"];
const can = (...r) => U.roles.includes("ADMIN") || U.roles.some(x => r.includes(x));
const P = {
  edit: can("STAFF", ...MGR), reg: can("SALE", "STAFF", ...MGR), pay: can("ACCOUNT", ...MGR), target: can(...MGR),
  cost: can("ACCOUNT", ...MGR) || !U.roles.includes("SALE"), collect: can("SALE", "ACCOUNT", ...MGR),
};
const dPay = ListView.dialog("dlgPay");
const dCourse = ListView.dialog("dlgCourse"), dTrainer = ListView.dialog("dlgTrainer"), dClass = ListView.dialog("dlgClass");
const dView = ListView.dialog("dlgView"), dEval = ListView.dialog("dlgEval"), dReg = ListView.dialog("dlgReg");
const dHist = ListView.dialog("dlgHist"), dLead = ListView.dialog("dlgLead"), dRegEdit = ListView.dialog("dlgRegEdit");
const DISC = { P: ["รออนุมัติส่วนลด", "warning"], A: ["ลดราคาแล้ว", "success"], R: ["ไม่อนุมัติส่วนลด", "danger"], X: ["ถอนคำขอส่วนลด", "neutral"] };
/* แท็บที่ไม่มีสิทธิ์ เอาออกก่อนเริ่มแท็บ (เปิดจากลิงก์ #cost ก็กลับไปภาพรวม) */
if (!P.cost) document.querySelector('#tabs [data-t="cost"]').remove();
if (!P.target) document.querySelector('#tabs [data-t="goal"]').remove();
/* เจ้าหน้าที่ดูตารางและใบประกาศ  Sale ดูการลงทะเบียนและลูกค้าเป้าหมาย  ผู้จัดการเห็นครบ */
const tabKeep = can(...MGR) ? null
  : (can("STAFF") && U.roles.includes("SALE")) ? ["ov", "klass", "cal", "att", "reg", "lead", "hist", "trainer", "eval", "pay", "exp", "warn", "course"]
  : U.roles.includes("SALE") ? ["ov", "reg", "lead", "hist", "exp"]
  : can("STAFF") ? ["ov", "klass", "cal", "course", "att", "trainer", "eval", "warn"]
  : can("ACCOUNT") ? ["ov", "pay", "reg"] : ["ov"];
if (tabKeep) document.querySelectorAll("#tabs button").forEach(b => { if (!tabKeep.includes(b.dataset.t)) b.remove(); });
const saleOnly = U.roles.includes("SALE") && !can("STAFF", ...MGR);
ListView.tabs("tabs", t => { if (t === "goal") loadGoal(); });

function grid(el, heads, rows) {
  el.innerHTML = `<thead><tr>${heads.map(h => `<th${h.r ? ' class="r"' : ""}>${esc(h.t)}</th>`).join("")}</tr></thead><tbody>${rows.length ? rows.join("") : `<tr><td class="note" colspan="${heads.length}">ไม่มีรายการ</td></tr>`}</tbody>`;
}
function warnLabels(c) {
  const out = [];
  (c.warns || []).forEach(w => out.push((WARN[w.type] || w.type) + (w.other ? " " + w.other : "")));
  if (c.lowFill) out.push("ที่นั่งยังไม่ถึงครึ่งใน 21 วัน");
  return [...new Set(out)];
}
function companies() {
  const m = new Map();
  D.attendees.forEach(a => {
    const key = a.cid || "";
    if (!m.has(key)) m.set(key, { cid: a.cid, cust: a.cust || a.cid, people: 0, valid: 0, soon: 0, expired: 0, rows: [] });
    const g = m.get(key);
    g.people++;
    if (a.certSt === "VALID" || a.certSt === "SOON") g.valid++;
    if (a.certSt === "SOON") g.soon++;
    if (a.certSt === "EXPIRED") g.expired++;
    g.rows.push(a);
  });
  return [...m.values()];
}
function printDoc(title, body, landscape) {
  const w = window.open("", "_blank");
  if (!w) { alert("เบราว์เซอร์บล็อกหน้าต่างพิมพ์"); return; }
  w.document.open();
  w.document.write(`<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>${esc(title)}</title><link rel="stylesheet" href="/shared/sales.css"><style>@page{size:A4 ${landscape ? "landscape" : "portrait"};margin:12mm}body{background:var(--panel)}.cert{border:3px double var(--brand);text-align:center;padding:24px;margin:0 0 12px;break-after:page}</style></head><body>${body}</body></html>`);
  w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch (e) { /* หน้าต่างถูกปิดก่อนพิมพ์ */ } }, 400);
}
function certHtml(a) {
  return `<div class="cert"><p>${esc(CO)}</p><h2>ใบประกาศนียบัตร</h2><p>Certificate of Training</p><p>ขอมอบใบประกาศนียบัตรนี้ให้ไว้เพื่อแสดงว่า</p><h2>${esc(a.name)}</h2><p>${esc(a.cust || a.cid || "")}</p><p>ได้ผ่านการอบรม ${esc(a.code || "")} ${esc(a.course || "")}</p><p>${a.hours || ""} ชั่วโมง · วันที่ ${esc(ListView.date(a.start))} · เลขที่ ${esc(a.cert)} · หมดอายุ ${esc(ListView.date(a.expire))}</p><p>ตรวจใบประกาศ ${esc(location.origin + "/training/cert.html?no=" + encodeURIComponent(a.cert || ""))}</p></div>`;
}
function peopleOf(no) { return D.attendees.filter(a => a.classNo === no); }

const courses = ListView($("courseList"), {
  search: { ph: "รหัส ชื่อหลักสูตร", keys: ["code", "name", "categoryName"] },
  chips: { k: "st", tones: ACT },
  kpis: [{ l: "หลักสูตร", tone: "brand", v: () => D.courses.filter(c => c.active).length }, { l: "รุ่นที่เปิด", tone: "info", v: () => D.classes.filter(c => c.st === "OPEN").length }, { l: "วิทยากร", tone: "violet", v: () => D.trainers.filter(t => t.active).length }],
  cols: [{ k: "code", t: "รหัส", type: "key" }, { k: "name", t: "หลักสูตร", wrap: true }, { k: "categoryName", t: "เกี่ยวกับเครื่องมือ" },
    { k: "hours", t: "ชม.", type: "num" }, { k: "publicPrice", t: "ราคา/คน", type: "money" }, { k: "inhousePrice", t: "in-house/รุ่น", type: "money" },
    { k: "seats", t: "ที่นั่ง", type: "num" }, { k: "validYears", t: "อายุใบประกาศ (ปี)", type: "num" }, { k: "nextCode", t: "ต่อจาก" },
    { k: "runs12", t: "รอบ 12 ด.", type: "num" }, { k: "pax12", t: "ผู้เรียน 12 ด.", type: "num" }, { k: "revenue12", t: "รายได้ 12 ด.", type: "money" },
    { k: "st", t: "สถานะ", type: "badge", tones: ACT }],
  title: "หลักสูตร", unit: "หลักสูตร", csvName: "Courses", empty: "ยังไม่มีหลักสูตร", sort: { k: "code" },
  actions: P.edit ? [{ t: "+ วิทยากร", on: () => openTrainer(null) }, { t: "+ หลักสูตร", cls: "primary", on: () => openCourse(null) }] : [],
  onRow: openCourse,
});
const qualHtml = t => t.quals.length ? t.quals.map(q => {
  const mark = !q.expire ? "" : q.expire < today ? `<span class="badge t-danger">หมดอายุ</span>` : q.expire <= soon ? `<span class="badge t-warning">ใกล้หมด</span>` : `<span class="badge t-success">ถึง ${esc(q.expire)}</span>`;
  return `${esc(q.name)} ${mark}`;
}).join("<br>") : `<span class="badge t-danger">ไม่มีหลักฐาน</span>`;
const trainers = ListView($("trainerList"), {
  search: { ph: "ชื่อ โทร อีเมล", keys: ["name", "phone", "email", "expertise"] },
  selects: [{ k: "type", label: "ประเภท", all: "ทุกประเภท", text: v => (TR[v] || [v])[0] }],
  chips: { k: "st", tones: ACT },
  quick: [
    { t: "คุณสมบัติหมดอายุหรือใกล้หมด", f: t => t.quals.some(q => q.expire && q.expire <= soon) },
    { t: "ไม่มีหลักฐาน", f: t => !t.quals.length },
  ],
  kpis: [
    { l: "ใช้งาน", tone: "success", f: t => t.active },
    { l: "ภายนอก", tone: "violet", f: t => t.type === "E" },
    { l: "หลักฐานต้องดู", tone: "warning", f: t => t.quals.some(q => q.expire && q.expire <= soon) },
    { l: "ไม่มีหลักฐาน", tone: "danger", f: t => t.active && !t.quals.length },
  ],
  cols: [
    { k: "name", t: "วิทยากร", type: "name", sub: "contact" },
    { k: "type", t: "ประเภท", type: "badge", tones: TR },
    ...(P.cost ? [{ k: "fee", t: "ค่าตอบแทน/วัน", type: "money" }] : []),
    { k: "courseText", t: "หลักสูตรที่สอนได้", wrap: true },
    { t: "คุณสมบัติ", wrap: true, html: qualHtml, csv: t => t.quals.map(q => q.name + (q.expire ? " (" + q.expire + ")" : "")).join("; "), sortBy: t => t.quals.length },
    { k: "classes12", t: "รอบ 12 ด.", type: "num" },
    { k: "hours12", t: "ชั่วโมง", type: "num" },
    { k: "score", t: "คะแนน", type: "num" },
    { k: "revenue12", t: "รายได้", type: "money" },
    { k: "upcoming", t: "รอบที่จะสอน", type: "num" },
    { k: "st", t: "สถานะ", type: "badge", tones: ACT },
  ],
  title: "ทะเบียนวิทยากร", unit: "คน", csvName: "Trainers", empty: "ยังไม่มีวิทยากร", sort: { k: "name" },
  actions: P.edit ? [{ t: "+ ลงทะเบียนวิทยากร", cls: "primary", on: () => openTrainer(null) }] : [],
  onRow: openTrainer,
});
const classes = ListView($("classList"), {
  search: { ph: "รุ่น หลักสูตร สถานที่ วิทยากร", keys: ["no", "name", "venue", "trainer"] },
  selects: [{ k: "type", label: "ชนิด", all: "ทุกชนิด", text: v => (TYPE[v] || [v])[0] }],
  dates: { k: "start", label: "วันเริ่ม" },
  chips: { k: "st", tones: CST, off: ["CANCEL"] },
  quick: [{ t: "ยังไม่ถึงวันอบรม", f: c => c.start >= today }, { t: "ที่นั่งเหลือ", f: c => c.seats > c.pax }, { t: "มีคำเตือน", f: c => warnLabels(c).length }],
  kpis: [
    { l: "รายได้ทุกรุ่น", tone: "brand", v: sum("revenue"), money: true },
    { l: "เปิดรับ", tone: "info", f: c => c.st === "OPEN", v: sum("revenue"), money: true },
    { l: "ผู้เข้าอบรม", tone: "success", v: sum("pax"), s: rs => "จากที่นั่ง " + sum("seats")(rs) },
    { l: "In-house", tone: "violet", f: c => c.type === "I", v: sum("revenue"), money: true },
  ],
  cols: [{ k: "no", t: "รุ่น", type: "key" }, { k: "start", t: "เริ่ม", type: "date" }, { k: "name", t: "หลักสูตร", wrap: true },
    { k: "type", t: "ชนิด", type: "badge", tones: TYPE }, { k: "trainer", t: "วิทยากร" }, { k: "seats", t: "ที่นั่ง", type: "num" }, { k: "pax", t: "ผู้เข้า", type: "num" },
    { k: "revenue", t: "รายได้", type: "money" }, { t: "เตือน", wrap: true, html: c => warnLabels(c).map(w => `<span class="badge t-warning">${esc(w)}</span>`).join(" "), csv: c => warnLabels(c).join(", ") },
    { k: "st", t: "สถานะ", type: "badge", tones: CST }],
  title: "ตารางอบรม", unit: "รุ่น", sum: "revenue", csvName: "Classes", empty: "ยังไม่มีรุ่น", sort: { k: "start", desc: true },
  actions: P.edit ? [{ t: "+ เปิดรุ่น", cls: "primary", on: () => openNewClass() }] : [],
  onRow: openClass,
});
const regs = ListView($("regList"), {
  search: { ph: "รุ่น ลูกค้า", keys: ["classNo", "cid", "cust", "source"] },
  selects: [{ k: "classNo", label: "รุ่น", all: "ทุกรุ่น" }, { k: "source", label: "ที่มา", all: "ทุกที่มา", text: v => SRC[v] || v }],
  dates: { k: "date", label: "วันที่" },
  chips: { k: "pay", tones: PAY },
  kpis: [{ l: "ยอดลงทะเบียน", tone: "brand", v: sum("amount"), money: true }, { l: "ผู้เข้า", tone: "success", v: sum("pax"), s: () => "คน" }, { l: "ยังไม่ได้รับเงิน", tone: "warning", f: g => g.pay !== "PAID", v: sum("amount"), money: true }],
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "classNo", t: "รุ่น", type: "key" }, { k: "cid", t: "ลูกค้า", type: "cust", name: "cust" },
    { k: "pax", t: "คน", type: "num" }, { k: "amount", t: "ยอด", type: "money" }, { k: "sourceName", t: "ที่มา" }, { k: "pay", t: "ชำระ", type: "badge", tones: PAY },
    { k: "invoice", t: "ใบแจ้งหนี้", html: g => g.invoice ? `${esc(g.invoice)}<span class="age">${esc(ListView.date(g.invDate))}</span>` : "" },
    { k: "receipt", t: "ใบเสร็จ", html: g => g.paidDate ? `${esc(g.receipt || "-")}<span class="age">${esc(ListView.date(g.paidDate))}</span>` : "" },
    { t: "", csv: false, sort: false, html: payBtn }],
  title: "การลงทะเบียน", unit: "รายการ", sum: "amount", csvName: "Registrations", empty: "ยังไม่มีการลงทะเบียน", sort: { k: "date", desc: true },
  actions: P.reg ? [{ t: "+ ลงทะเบียน", cls: "primary", on: () => openReg() }] : [],
});
const att = ListView($("attList"), {
  search: { ph: "ชื่อ บริษัท เลขใบประกาศ", keys: ["name", "cust", "cid", "cert", "classNo", "course"] },
  selects: [{ k: "classNo", label: "รุ่น", all: "ทุกรุ่น" }, { k: "code", label: "หลักสูตร", all: "ทุกหลักสูตร" }],
  chips: { k: "certSt", label: "สถานะใบประกาศ", tones: CERT },
  quick: [{ t: "ใกล้หมดอายุ", f: a => a.certSt === "SOON" }, { t: "หมดอายุแล้ว", f: a => a.certSt === "EXPIRED" }, { t: "ยังไม่ได้รับ", f: a => !a.cert }],
  kpis: [{ l: "ผู้เข้าอบรม", tone: "brand" }, { l: "ใบประกาศใช้ได้", tone: "success", f: a => a.certSt === "VALID" || a.certSt === "SOON" }, { l: "ใกล้หมดหรือหมดแล้ว", tone: "warning", f: a => a.certSt === "SOON" || a.certSt === "EXPIRED" }],
  cols: [{ k: "name", t: "ชื่อ", type: "key" }, { k: "position", t: "ตำแหน่ง" }, { k: "cid", t: "บริษัท", type: "cust", name: "cust" },
    { k: "course", t: "หลักสูตร", wrap: true }, { k: "start", t: "วันที่", type: "date" }, { k: "classNo", t: "รุ่น" },
    { k: "score", t: "คะแนน", type: "num" }, { k: "cert", t: "เลขใบประกาศ" }, { k: "expire", t: "หมดอายุ", type: "date" },
    { k: "certSt", t: "สถานะ", type: "badge", tones: CERT },
    { t: "", csv: false, sort: false, html: a => a.cert ? `<button class="btn sm" type="button" data-print="${a.id}">พิมพ์</button>` : "" }],
  title: "ผู้เรียน / ใบประกาศ", unit: "คน", csvName: "Trainees", empty: "ยังไม่มีผู้เข้าอบรม", sort: { k: "start", desc: true }, limit: 1000,
  onRow: a => openClass(D.classes.find(c => c.no === a.classNo)),
  /* ติ๊กหลายคนแล้วส่งใบประกาศทางอีเมลพร้อมกัน (เฉพาะคนที่มีเลขใบประกาศ) */
  select: P.edit ? { can: a => !!a.cert, actions: [{ t: "ส่งใบประกาศทางอีเมล", cls: "primary", on: mailCerts }] } : null,
});
async function mailCerts(rows, btn) {
  if (!rows.length || !confirm(`ส่งอีเมลใบประกาศถึงผู้เรียน ${rows.length} คน ?\nระบบส่งไปที่อีเมลของผู้เรียนแต่ละคน คนที่ไม่มีอีเมลจะข้าม`)) return;
  btn.disabled = true;
  try {
    const j = await api("cert-mail-bulk", { ids: rows.map(a => a.id) });
    const miss = j.rows.filter(x => !x.mailed).map(x => (rows.find(a => a.id === x.id) || {}).name + " : " + x.error);
    alert(`ส่งแล้ว ${j.mailed} จาก ${j.total} คน` + (miss.length ? "\n\nส่งไม่ได้\n" + miss.slice(0, 20).join("\n") + (miss.length > 20 ? "\n…" : "") : ""));
    att.clearPicked();
  } catch (e) { alert(e.message); } finally { btn.disabled = false; }
}
const INT = { IH: ["สนใจ In-house", "violet"], CAL: ["สนใจสอบเทียบ", "teal"] };
const evalLv = ListView($("evalList"), {
  search: { ph: "ชื่อ บริษัท รุ่น", keys: ["name", "cust", "classNo", "course"] },
  chips: { k: "interest", label: "สนใจเพิ่ม", tones: INT },
  cols: [{ k: "name", t: "ชื่อ", type: "key" }, { k: "cust", t: "บริษัท", wrap: true }, { k: "course", t: "หลักสูตร", wrap: true },
    { k: "classNo", t: "รุ่น" }, { k: "content", t: "เนื้อหา", type: "num" }, { k: "trainer", t: "วิทยากร", type: "num" },
    { k: "venue", t: "สถานที่", type: "num" }, { k: "interest", t: "สนใจ", type: "badge", tones: INT }, { k: "comment", t: "ความเห็น", wrap: true }],
  title: "แบบประเมินหลังอบรม", unit: "ชุด", csvName: "Training_Eval", empty: "ยังไม่มีแบบประเมิน",
  onRow: x => openClass(D.classes.find(c => c.no === x.classNo)),
});
function payBtn(g) {
  if (!P.pay) return "";
  const [t, cls] = g.pay === "DUE" ? ["วางบิล", ""] : g.pay === "INV" ? ["รับเงิน", " ok"] : ["แก้ไข", ""];
  return `<button class="btn sm${cls}" type="button" data-pay="${g.id}">${t}</button>`;
}
const collectBtn = g => P.collect && g.openNo ? `<button class="btn sm" type="button" data-collect="${esc(g.openNo)}">ทวง</button>` : "";
const overHtml = g => g.over ? `<span class="badge t-danger">${g.daysOver} วัน</span>` : (g.due ? `<span class="badge t-success">ยังไม่ถึง</span>` : "");
const payLv = ListView($("payList"), {
  search: { ph: "รุ่น ลูกค้า", keys: ["classNo", "cid", "cust", "course"] },
  chips: { k: "pay", tones: PAY },
  cols: [{ k: "start", t: "วันอบรม", type: "date" }, { k: "classNo", t: "รุ่น", type: "key" }, { k: "course", t: "หลักสูตร", wrap: true },
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust" }, { k: "amount", t: "ยอด", type: "money" }, { k: "pay", t: "ชำระ", type: "badge", tones: PAY },
    { k: "invoice", t: "ใบแจ้งหนี้" }, { k: "due", t: "ครบกำหนด", type: "date" },
    { k: "daysOver", t: "เกินกำหนด", type: "num", html: overHtml },
    { k: "last", t: "ทวงล่าสุด", type: "date", html: g => g.promise ? `<span class="badge t-info">นัดจ่าย ${esc(ListView.date(g.promise))}</span>` : esc(ListView.date(g.last)) },
    { t: "", csv: false, sort: false, html: g => payBtn(g) + " " + collectBtn(g) }],
  quick: [{ t: "เกินกำหนด", f: g => g.over }, { t: "ยังไม่วางบิล", f: g => g.pay === "DUE" }],
  kpis: [{ l: "ค้างชำระ", tone: "warning", v: sum("amount"), money: true }, { l: "เกินกำหนด", tone: "danger", f: g => g.over, v: sum("amount"), money: true }, { l: "ยังไม่วางบิล", tone: "amber", f: g => g.pay === "DUE", v: sum("amount"), money: true }],
  title: "ค้างชำระ", unit: "รายการ", sum: "amount", csvName: "Training_Unpaid", empty: "ไม่มีรายการค้างชำระ", sort: { k: "start" },
  onRow: g => openClass(D.classes.find(c => c.no === g.classNo)),
});
const expLv = ListView($("expList"), {
  search: { ph: "ชื่อ บริษัท เลขใบประกาศ", keys: ["name", "cust", "cert", "course"] },
  chips: { k: "certSt", label: "สถานะ", tones: CERT },
  cols: [{ k: "name", t: "ชื่อ", type: "key" }, { k: "cid", t: "บริษัท", type: "cust", name: "cust" }, { k: "course", t: "หลักสูตร", wrap: true },
    { k: "cert", t: "เลขใบประกาศ" }, { k: "expire", t: "หมดอายุ", type: "date" }, { k: "certSt", t: "สถานะ", type: "badge", tones: CERT }],
  title: "ใบประกาศใกล้หมดหรือหมดแล้ว", unit: "ใบ", csvName: "Training_CertDue", empty: "ไม่มีใบประกาศใกล้หมดหรือหมดอายุ", sort: { k: "expire" },
  onRow: a => openClass(D.classes.find(c => c.no === a.classNo)),
});
const warnLv = ListView($("warnList"), {
  search: { ph: "รุ่น หลักสูตร วิทยากร", keys: ["no", "name", "trainer", "warnText"] },
  cols: [{ k: "start", t: "เริ่ม", type: "date" }, { k: "no", t: "รุ่น", type: "key" }, { k: "name", t: "หลักสูตร", wrap: true },
    { k: "trainer", t: "วิทยากร" }, { k: "pax", t: "ผู้เข้า", type: "num" }, { k: "seats", t: "ที่นั่ง", type: "num" },
    { k: "warnText", t: "เตือน", wrap: true }, { k: "st", t: "สถานะ", type: "badge", tones: CST }],
  title: "คำเตือนวิทยากรและความคุ้มทุน", unit: "รุ่น", csvName: "Training_Warn", empty: "ไม่มีรุ่นที่ต้องเตือน", sort: { k: "start" },
  onRow: openClass,
});
const costLv = ListView($("costList"), {
  search: { ph: "รุ่น หลักสูตร", keys: ["no", "name", "trainer"] },
  cols: [{ k: "start", t: "เริ่ม", type: "date" }, { k: "no", t: "รุ่น", type: "key" }, { k: "name", t: "หลักสูตร", wrap: true },
    { k: "revenue", t: "รายได้", type: "money" }, { k: "cost", t: "ต้นทุน", type: "money" }, { k: "profit", t: "กำไร", type: "money" },
    { k: "breakEven", t: "คุ้มทุนที่คน", type: "num" }, { k: "pax", t: "ผู้เข้า", type: "num" }, { k: "st", t: "สถานะ", type: "badge", tones: CST }],
  title: "ต้นทุนและกำไรต่อรุ่น", unit: "รุ่น", sum: "profit", csvName: "Training_Cost", empty: "ยังไม่มีรุ่น", sort: { k: "start", desc: true },
  onRow: openClass,
});
const cal = ListView($("calList"), {
  dates: { k: "start", label: "วันเริ่ม" },
  quick: [{ t: "ตั้งแต่วันนี้", f: c => (c.end || c.start) >= today }],
  cols: [{ k: "start", t: "เริ่ม", type: "date" }, { k: "end", t: "จบ", type: "date" }, { k: "no", t: "รุ่น", type: "key" }, { k: "name", t: "หลักสูตร", wrap: true },
    { k: "venue", t: "สถานที่" }, { k: "free", t: "ที่นั่งว่าง", type: "num", html: c => c.free ? String(c.free) : `<span class="badge t-warning">เต็ม</span>` },
    { k: "st", t: "สถานะ", type: "badge", tones: CST }],
  title: "ปฏิทินอบรม", unit: "รุ่น", csvName: "Training_Calendar", empty: "ไม่มีรุ่นบนปฏิทิน", sort: { k: "start" },
  onRow: openClass,
});
const hist = ListView($("histList"), {
  search: { ph: "รหัส ชื่อบริษัท", keys: ["cid", "cust"] },
  kpis: [{ l: "บริษัท", tone: "brand" }, { l: "ใบประกาศใช้ได้", tone: "success", v: sum("valid") }, { l: "ใกล้หมด", tone: "warning", v: sum("soon") }, { l: "หมดอายุ", tone: "danger", v: sum("expired") }],
  cols: [{ k: "cid", t: "รหัส", type: "cust" }, { k: "cust", t: "บริษัท", wrap: true }, { k: "people", t: "คน-ครั้ง", type: "num" },
    { k: "valid", t: "ใบประกาศใช้ได้", type: "num" }, { k: "soon", t: "ใกล้หมด", type: "num" }, { k: "expired", t: "หมดอายุ", type: "num" }],
  title: "ประวัติอบรมลูกค้า", unit: "บริษัท", csvName: "Training_Customers", empty: "ยังไม่มีประวัติอบรม", sort: { k: "people", desc: true },
  onRow: g => openHist(g.cid),
});
const leads = ListView($("leadList"), {
  search: { ph: "ลูกค้า หลักสูตร เหตุผล", keys: ["cid", "cust", "course", "reason"] },
  selects: [{ k: "type", label: "ประเภทโอกาส", all: "ทุกประเภท", text: v => (LEAD[v] || [v])[0] }],
  chips: { k: "st", label: "การติดตาม", tones: FOLLOW },
  quick: [{ t: "ยังไม่ติดตาม", f: l => l.st === "NEW" }],
  kpis: [
    { l: "ทั้งหมด", tone: "brand" },
    { l: "A สอบเทียบ", tone: "info", f: l => l.type === "A" },
    { l: "B ทบทวน", tone: "warning", f: l => l.type === "B" },
    { l: "C ต่อยอด", tone: "violet", f: l => l.type === "C" },
    { l: "D แบบประเมิน", tone: "teal", f: l => l.type === "D" },
  ],
  cols: [{ k: "type", t: "กลุ่ม", type: "badge", tones: LEAD }, { k: "cid", t: "ลูกค้า", type: "cust", name: "cust" },
    { k: "courseText", t: "หลักสูตร", wrap: true }, { k: "reason", t: "เหตุผล", wrap: true }, { k: "score", t: "คะแนน", type: "num" },
    { k: "st", t: "ติดตาม", type: "badge", tones: FOLLOW }],
  title: "ลูกค้าเป้าหมาย", unit: "โอกาส", csvName: "Training_Leads", empty: "ยังไม่มีลูกค้าเป้าหมาย", sort: { k: "score", desc: true }, limit: 1000,
  onRow: openLead,
});

function renderOv() {
  const up = D.classes.filter(c => c.st !== "CANCEL" && c.end >= today).sort((a, b) => a.start.localeCompare(b.start));
  const exp = D.attendees.filter(a => a.certSt === "SOON" || a.certSt === "EXPIRED");
  const byCo = new Map();
  exp.forEach(a => {
    const k = a.cid || "";
    if (!byCo.has(k)) byCo.set(k, { cid: a.cid, cust: a.cust || a.cid, soon: 0, expired: 0, nearest: "" });
    const g = byCo.get(k);
    if (a.certSt === "SOON") g.soon++; else g.expired++;
    if (a.expire && (!g.nearest || a.expire < g.nearest)) g.nearest = a.expire;
  });
  const openLeads = D.leads.filter(l => l.st === "NEW").length;
  $("ovK").innerHTML = [
    ["รอบที่จะถึง", up.length, "รุ่น", "info", "klass"],
    ["ค้างชำระ", money(D.unpaid.reduce((a, x) => a + x.amount, 0)), D.unpaid.length + " รายการ", "warning", ""],
    ["ใบประกาศต้องดู", exp.length, "คน", exp.length ? "warning" : "success", "att"],
    ["เป้าหมายยังไม่ติดตาม", openLeads, "จาก " + D.leads.length + " โอกาส", "violet", "lead"],
  ].map(([l, v, s, tone, go]) => `<div class="kpi" ${go ? `data-go="${go}"` : ""} style="--k:var(--${tone})"><div class="l">${esc(l)}</div><div class="v">${typeof v === "number" ? ListView.num(v) : v}</div><div class="s">${esc(s)}</div></div>`).join("");
  grid($("ovUp"), [{ t: "เริ่ม" }, { t: "รุ่น" }, { t: "หลักสูตร" }, { t: "ชนิด" }, { t: "วิทยากร" }, { t: "ผู้เข้า", r: true }, { t: "เตือน" }],
    up.map(c => `<tr data-open="${esc(c.no)}"><td>${esc(ListView.date(c.start))}</td><td><b>${esc(c.no)}</b></td><td>${esc(c.name)}</td><td>${badge(TYPE, c.type)}</td><td>${esc(c.trainer || "")}</td><td class="r">${c.pax}/${c.seats}</td><td>${warnLabels(c).map(w => `<span class="badge t-warning">${esc(w)}</span>`).join(" ")}</td></tr>`));
  grid($("ovPay"), [{ t: "รุ่น" }, { t: "ลูกค้า" }, { t: "ใบแจ้งหนี้" }, { t: "ยอด", r: true }, { t: "เกินกำหนด" }, { t: "" }],
    D.unpaid.slice().sort((a, b) => (b.daysOver ?? -1e9) - (a.daysOver ?? -1e9)).map(g => `<tr><td>${esc(g.classNo)}</td><td><span class="cid">${esc(g.cid)}</span> ${esc(g.cust || "")}</td><td>${g.invoice ? esc(g.invoice) : badge(PAY, g.pay)}</td><td class="r">${money(g.amount)}</td><td>${overHtml(g)}</td><td>${payBtn(g)} ${collectBtn(g)}</td></tr>`));
  grid($("ovExp"), [{ t: "บริษัท" }, { t: "ใกล้หมด", r: true }, { t: "หมดแล้ว", r: true }, { t: "ใกล้สุด" }],
    [...byCo.values()].sort((a, b) => (a.nearest || "9").localeCompare(b.nearest || "9")).map(g => `<tr data-go="hist" data-cid="${esc(g.cid)}"><td><span class="cid">${esc(g.cid)}</span> ${esc(g.cust || "")}</td><td class="r">${g.soon}</td><td class="r">${g.expired}</td><td>${esc(ListView.date(g.nearest))}</td></tr>`));
  const watch = D.classes.filter(c => c.st === "OPEN" && c.end >= today && (warnLabels(c).length || (c.breakEven != null && c.pax < c.breakEven)));
  grid($("ovWarn"), [{ t: "รุ่น" }, { t: "วันเริ่ม" }, { t: "วิทยากร" }, { t: "เตือน" }, { t: "คุ้มทุน" }],
    watch.map(c => `<tr data-open="${esc(c.no)}"><td><b>${esc(c.no)}</b></td><td>${esc(ListView.date(c.start))}</td><td>${esc(c.trainer || "")}</td><td>${esc(warnLabels(c).join(", "))}</td><td>${c.breakEven == null ? "" : c.pax + " / " + c.breakEven + " คน"}</td></tr>`));
}
function histBody(g) {
  const by = new Map();
  g.rows.forEach(a => {
    const k = a.code || a.course;
    if (!by.has(k)) by.set(k, { name: (a.code ? a.code + " " : "") + (a.course || ""), n: 0, v: 0, hours: a.hours, last: "" });
    const b = by.get(k);
    b.n++;
    if (a.certSt === "VALID" || a.certSt === "SOON") b.v++;
    if (a.start > b.last) b.last = a.start;
  });
  const lines = g.rows.slice().sort((a, b) => (a.name || "").localeCompare(b.name || "", "th") || (a.start || "").localeCompare(b.start || ""));
  return `<div class="kpis"><div class="kpi" style="--k:var(--brand)"><div class="l">คน-ครั้ง</div><div class="v">${g.people}</div></div><div class="kpi" style="--k:var(--success)"><div class="l">ใบประกาศใช้ได้</div><div class="v">${g.valid}</div></div><div class="kpi" style="--k:var(--warning)"><div class="l">ใกล้หมด</div><div class="v">${g.soon}</div></div><div class="kpi" style="--k:var(--danger)"><div class="l">หมดอายุ</div><div class="v">${g.expired}</div></div></div>
    <h3>สรุปตามหลักสูตร</h3><table class="grid"><thead><tr><th>หลักสูตร</th><th class="r">ชม.</th><th class="r">คน-ครั้ง</th><th class="r">ใบประกาศใช้ได้</th><th>อบรมล่าสุด</th></tr></thead><tbody>${[...by.values()].map(b => `<tr><td>${esc(b.name)}</td><td class="r">${b.hours || ""}</td><td class="r">${b.n}</td><td class="r">${b.v}</td><td>${esc(ListView.date(b.last))}</td></tr>`).join("") || `<tr><td class="note" colspan="5">ไม่มีรายการ</td></tr>`}</tbody></table>
    <h3>รายชื่อผู้เข้าอบรม</h3><table class="grid"><thead><tr><th>ชื่อ</th><th>ตำแหน่ง</th><th>หลักสูตร</th><th>วันที่</th><th class="r">คะแนน</th><th>เลขใบประกาศ</th><th>หมดอายุ</th><th>สถานะ</th></tr></thead><tbody>${lines.map(a => `<tr><td>${esc(a.name)}</td><td>${esc(a.position || "")}</td><td>${esc(a.course || "")}</td><td>${esc(ListView.date(a.start))}</td><td class="r">${a.score ?? ""}</td><td>${esc(a.cert || "")}</td><td>${esc(ListView.date(a.expire))}</td><td>${badge(CERT, a.certSt)}</td></tr>`).join("") || `<tr><td class="note" colspan="8">ไม่มีรายการ</td></tr>`}</tbody></table>`;
}
function openHist(cid) {
  histCid = cid;
  const g = companies().find(x => x.cid === cid) || { cid, cust: cid, people: 0, valid: 0, soon: 0, expired: 0, rows: [] };
  $("hiHead").textContent = (g.cust || cid || "ลูกค้า") + " · ประวัติการฝึกอบรม";
  $("hiBody").innerHTML = histBody(g);
  dHist.open();
}
function openLead(l) {
  $("ldType").value = l.type;
  $("ldCid").value = l.cid || "";
  $("ldCourse").value = l.courseId == null ? "" : l.courseId;
  $("ldWho").textContent = `${(LEAD[l.type] || [l.type])[0]} · ${l.cid || ""} ${l.cust || ""} · ${l.courseText || ""} · ${l.reason || ""}`;
  $("ldSt").value = l.follow && FOLLOW[l.follow] ? l.follow : "C";
  $("ldNote").value = l.note || "";
  dLead.err("");
  dLead.open();
}
function fillYears() {
  if ($("gYear").options.length) return;
  const y = new Date().getFullYear();
  $("gYear").innerHTML = [y - 1, y, y + 1].map(n => `<option value="${n}"${n === y ? " selected" : ""}>${n}</option>`).join("");
}
async function loadGoal() {
  fillYears();
  try {
    $("gErr").textContent = "";
    const j = await api("targets?year=" + encodeURIComponent($("gYear").value));
    $("gPct").value = j.pct;
    const months = Array.from({ length: 12 }, (_, i) => j.months.find(m => m.mo === i + 1) || { target: 0, delivered: 0, booked: 0, fromSale: 0 });
    const delivered = months.reduce((a, m) => a + m.delivered, 0);
    const booked = months.reduce((a, m) => a + m.booked, 0);
    const target = months.reduce((a, m) => a + m.target, 0);
    const fromSale = months.reduce((a, m) => a + m.fromSale, 0);
    ListView.kpis($("gK"), [
      { l: "เป้าทั้งปี", v: target, money: true, tone: "brand" },
      { l: "เกิดแล้ว", v: delivered, money: true, tone: "success" },
      { l: "จองล่วงหน้า", v: booked, money: true, tone: "violet" },
      { l: "จาก Sale สอบเทียบ", v: fromSale, money: true, tone: "info" },
    ]);
    const max = Math.max(1, ...months.map(m => m.delivered + m.booked));
    $("gBars").innerHTML = months.map((m, i) => {
      const h = Math.round((m.delivered + m.booked) / max * 100);
      return `<div class="bar" title="เป้า ${money(m.target)}"><div class="col" style="height:${h}%"><span class="book" style="flex:${m.booked}"></span><span class="got" style="flex:${m.delivered}"></span></div><div class="m">${MO[i]}</div><div class="n">${m.target ? money(m.target) : ""}</div></div>`;
    }).join("");
    const srcMap = new Map(j.sources.map(s => [s.source, s.revenue]));
    grid($("gSrc"), [{ t: "ที่มา" }, { t: "รายได้", r: true }], ["SALE", "TEAM", "WEB"].map(k => `<tr><td>${esc(SRC[k])}</td><td class="r">${money(srcMap.get(k) || 0)}</td></tr>`));
    grid($("gCo"), [{ t: "หลักสูตร" }, { t: "รอบ", r: true }, { t: "ผู้เรียน", r: true }, { t: "เต็ม %", r: true }, { t: "ผ่าน %", r: true }, { t: "คะแนน", r: true }, { t: "รายได้", r: true }, { t: "ต้นทุน", r: true }, { t: "กำไร", r: true }],
      j.courses.map(c => `<tr><td>${esc(c.code)} ${esc(c.name)}</td><td class="r">${c.classes}</td><td class="r">${c.pax}</td><td class="r">${c.seats ? Math.round(c.pax / c.seats * 100) : 0}</td><td class="r">${c.attended ? Math.round(c.passed / c.attended * 100) : ""}</td><td class="r">${c.avg == null ? "" : c.avg.toFixed(1)}</td><td class="r">${money(c.revenue)}</td><td class="r">${money(c.cost)}</td><td class="r">${money(c.profit)}</td></tr>`));
  } catch (e) { $("gErr").textContent = e.message; }
}
function openClass(c) {
  if (!c) return;
  viewNo = c.no;
  $("cvHead").textContent = `${c.no} · ${c.code || ""} ${c.name}`;
  const labels = warnLabels(c);
  const rows = peopleOf(c.no);
  const pays = D.regs.filter(g => g.classNo === c.no);
  $("cvBody").innerHTML = `<p>${esc(ListView.date(c.start))} – ${esc(ListView.date(c.end))} · ${c.days} วัน · ${esc(c.trainer || "ยังไม่ระบุวิทยากร")} · ${esc(c.venue || "-")} · ${badge(TYPE, c.type)} ${badge(CST, c.st)}</p>
    ${labels.length ? `<p>${labels.map(w => `<span class="badge t-warning">${esc(w)}</span>`).join(" ")}</p>` : ""}
    ${P.cost ? `<p>รายได้ ${money(c.revenue)} · ต้นทุน ${money(c.cost)} · กำไร ${money(c.profit)}${c.breakEven != null ? ` · คุ้มทุนที่ ${c.breakEven} คน (ตอนนี้ ${c.pax} คน)` : ""}</p>
    <div class="form" id="zCost">
      <div><label>ค่าวิทยากร</label><input id="zTrainer" type="number" min="0" step="0.01" value="${c.costTrainer}"></div>
      <div><label>ค่าสถานที่</label><input id="zVenue" type="number" min="0" step="0.01" value="${c.costVenue}"></div>
      <div><label>อาหาร/คน/วัน</label><input id="zFood" type="number" min="0" step="0.01" value="${c.costFood}"></div>
      <div><label>เอกสาร/คน</label><input id="zDoc" type="number" min="0" step="0.01" value="${c.costDoc}"></div>
      <div><label>อื่น ๆ</label><input id="zOther" type="number" min="0" step="0.01" value="${c.costOther}"></div>
    </div>` : `<p>รายได้ ${money(c.revenue)} · ผู้เข้า ${c.pax}/${c.seats} คน</p>`}
    <h3>ผู้เข้าอบรม</h3>
    <table class="grid"><thead><tr><th>ชื่อ</th><th>ตำแหน่ง</th><th>บริษัท</th><th>การเข้า</th><th>คะแนน</th><th>ใบประกาศ</th><th></th></tr></thead><tbody>${rows.map(a => `<tr data-id="${a.id}" data-name="${esc(a.name)}" data-cust="${esc(a.cust || "")}"><td>${esc(a.name)}</td><td><input data-pos value="${esc(a.position || "")}"></td><td>${esc(a.cust || a.cid || "")}</td><td><select data-att><option value=""${a.attended == null ? " selected" : ""}>ยังไม่บันทึก</option><option value="1"${a.attended === true ? " selected" : ""}>มา</option><option value="0"${a.attended === false ? " selected" : ""}>ขาด</option></select></td><td><input data-score type="number" min="0" max="100" step="0.1" value="${a.score ?? ""}" style="width:80px"></td><td>${a.cert ? `<span class="badge t-success">${esc(a.cert)}</span>` : ""}</td><td>${P.edit ? `<button class="btn sm" type="button" data-ev="${a.id}">ประเมิน</button> <button class="btn sm" type="button" data-rename="${a.id}">เปลี่ยนชื่อ</button> <button class="btn sm" type="button" data-move="${a.id}">ย้ายรุ่น</button> <button class="btn sm danger" type="button" data-drop="${a.id}">ถอนตัว</button>${a.cert ? ` <button class="btn sm danger" type="button" data-void="${a.id}">ยกเลิกใบประกาศ</button> <button class="btn sm" type="button" data-mail="${a.id}">ส่งอีเมล</button>` : ""}` : ""}</td></tr>`).join("") || `<tr><td class="note" colspan="7">ยังไม่มีผู้สมัคร</td></tr>`}</tbody></table>
    <p class="note">เกณฑ์ผ่าน: เข้าอบรมอย่างน้อย ${D.settings.attend || 80}% ของจำนวนวัน และคะแนนตั้งแต่ ${D.settings.pass} ขึ้นไป ออกใบประกาศได้เมื่ออบรมจบและเช็คชื่อครบ รุ่นที่จบแล้วแก้ผลหรือชื่อได้เฉพาะคนที่ยกเลิกใบประกาศ แล้วกดออกใบประกาศใหม่ ใบที่วางบิลแล้วยอดล็อก ต้องล้างการวางบิลก่อนย้ายรุ่น ถอนตัว หรือขอส่วนลด ถอนตัวก่อน ${D.settings.cancelDays || 7} วันได้เงินคืนเต็ม</p>
    ${c.days > 1 ? `<h3>เข้าเรียนรายวัน</h3><div id="dayBox" class="note">กำลังโหลด…</div>` : ""}
    <h3>การชำระเงิน</h3>
    <table class="grid"><thead><tr><th>ลูกค้า</th><th class="r">คน</th><th class="r">ยอด</th><th>สถานะ</th><th>ใบแจ้งหนี้</th><th>ใบเสร็จ</th><th></th></tr></thead><tbody>${pays.map(g => `<tr><td><span class="cid">${esc(g.cid)}</span> ${esc(g.cust || "")}</td><td class="r">${g.pax}</td><td class="r">${money(g.amount)}</td><td>${badge(PAY, g.pay)}</td><td>${g.invoice ? esc(g.invoice) + " · " + esc(ListView.date(g.invDate)) : ""}</td><td>${g.paidDate ? esc(g.receipt || "-") + " · " + esc(ListView.date(g.paidDate)) : ""}</td><td>${regBtns(g)}</td></tr>`).join("") || `<tr><td class="note" colspan="7">ยังไม่มีการลงทะเบียน</td></tr>`}</tbody></table>`;
  $("cvBody").querySelectorAll(P.edit ? "x" : "input, select").forEach(x => { x.disabled = true; });
  dView.err("");
  dView.open();
  if (c.days > 1) loadDays(c).catch(e => { const box = $("dayBox"); if (box) box.textContent = e.message; });
}
async function loadDays(c) {
  const box = $("dayBox");
  if (!box) return;
  const j = await api("attendance?classNo=" + encodeURIComponent(c.no));
  const mark = new Set((j.rows || []).filter(r => r.present).map(r => r.id + ":" + r.day));
  const people = peopleOf(c.no);
  box.innerHTML = `<table class="grid"><thead><tr><th>ชื่อ</th>${Array.from({ length: c.days }, (_, i) => `<th>วันที่ ${i + 1}</th>`).join("")}</tr></thead><tbody>${people.map(a => `<tr data-dayrow="${a.id}"><td>${esc(a.name)}</td>${Array.from({ length: c.days }, (_, i) => `<td><input type="checkbox" data-day="${i + 1}"${mark.has(a.id + ":" + (i + 1)) ? " checked" : ""}></td>`).join("")}</tr>`).join("")}</tbody></table><button class="btn" type="button" id="bDays">บันทึกเข้าเรียนวันนี้</button>`;
  $("bDays").onclick = () => saveDays(c);
}
async function saveDays(c) {
  const day = +prompt("บันทึกวันที่ลำดับที่ (1 ถึง " + c.days + ")", "1");
  if (!day) return;
  const rows = [...$("dayBox").querySelectorAll("tr[data-dayrow]")].map(tr => ({ id: +tr.dataset.dayrow, present: !!tr.querySelector(`[data-day="${day}"]`)?.checked }));
  try { await api("attendance", { classNo: c.no, day, rows }); await reload(); const x = D.classes.find(k => k.no === c.no); if (x) openClass(x); }
  catch (e) { dView.err(e.message); }
}
function currentClass() { return D.classes.find(c => c.no === viewNo); }
function sheetRows() {
  return [...$("cvBody").querySelectorAll("tr[data-id]")].map(tr => ({
    name: tr.dataset.name, cust: tr.dataset.cust, position: tr.querySelector("[data-pos]").value, score: tr.querySelector("[data-score]").value,
  }));
}
function classWarn() {
  const id = +$("kTrainer").value;
  const courseId = +$("kCourse").value;
  const start = $("kStart").value;
  const trainer = D.trainers.find(t => t.id === id);
  const msgs = [];
  if (trainer && courseId && !trainer.courses.some(c => c.id === courseId)) msgs.push("วิทยากรคนนี้ยังไม่ได้รับอนุมัติให้สอนหลักสูตรนี้");
  if (trainer && start && trainer.quals.some(q => q.expire && q.expire < start)) msgs.push("คุณสมบัติหมดอายุก่อนวันอบรม");
  if (trainer && start) {
    const end = addDays(start, Math.max(1, +$("kDays").value || 1) - 1);
    D.classes.filter(c => c.trainerId === id && c.st !== "CANCEL" && c.start <= end && start <= c.end).forEach(c => msgs.push("ตารางชนกับรุ่น " + c.no));
  }
  $("kWarn").textContent = msgs.join(" · ");
}
function openNewClass() {
  $("kNo").value = "";
  $("kStart").value = ""; $("kVenue").value = $("kCust").value = ""; $("kDays").value = "1"; $("kPrice").value = ""; $("kWarn").textContent = "";
  if (!(D.courses.find(x => x.id === +$("kCourse").value) || {}).active) {
    const first = D.courses.find(x => x.active);
    $("kCourse").value = first ? String(first.id) : "";
  }
  const c = D.courses.find(x => x.id === +$("kCourse").value);
  if (c) { $("kSeats").value = c.seats; $("kPrice").value = $("kType").value === "I" ? c.inhousePrice : c.publicPrice; }
  classWarn();
  dClass.open();
}
function openEditClass(c) {
  $("kNo").value = c.no;
  $("kCourse").value = c.courseId;
  $("kType").value = c.type;
  $("kStart").value = c.start;
  $("kDays").value = c.days;
  $("kSeats").value = c.seats;
  $("kPrice").value = c.price;
  $("kTrainer").value = c.trainerId || "";
  $("kVenue").value = c.venue || "";
  $("kCust").value = c.cid || "";
  classWarn();
  dClass.open();
}
async function openReg() {
  $("rCust").value = $("rNames").value = ""; $("rSource").value = saleOnly ? "SALE" : "TEAM";
  $("rOverBox").hidden = !P.target;
  $("rOver").checked = false;
  if (saleOnly) $("rReferBox").hidden = true;
  else {
    $("rReferBox").hidden = false;
    if ($("rRefer").options.length < 2) {
      const boot = await api("data?part=boot");
      $("rRefer").innerHTML = `<option value="">ไม่ระบุ</option>` + (boot.sales || []).map(n => `<option>${esc(n)}</option>`).join("");
    }
    $("rRefer").value = "";
  }
  dReg.open();
}
function fillCat() {
  if (!$("cCat").options.length) $("cCat").innerHTML = CAT.map((name, i) => `<option value="${i}">${esc(name)}</option>`).join("");
}
function openCourse(c) {
  fillCat();
  $("coHead").textContent = c ? "แก้หลักสูตร" : "เพิ่มหลักสูตร";
  $("cCode").value = c ? c.code : "";
  $("cCode").readOnly = !!c;
  $("cName").value = c ? c.name : "";
  $("cHours").value = c ? c.hours : 6;
  $("cPub").value = c ? c.publicPrice : 0;
  $("cIn").value = c ? c.inhousePrice : 0;
  $("cSeats").value = c ? c.seats : 25;
  $("cValid").value = c ? c.validYears : 3;
  $("cCat").value = String(c ? c.category : 5);
  $("cActive").checked = c ? c.active : true;
  $("cNext").innerHTML = `<option value="">ไม่มี</option>` + D.courses.filter(x => (!c || x.id !== c.id) && (x.active || (c && x.id === c.nextId))).map(x => `<option value="${x.id}">${esc(x.code)} ${esc(x.name)}</option>`).join("");
  $("cNext").value = c && c.nextId ? String(c.nextId) : "";
  dCourse.err("");
  dCourse.open();
}
function trainerHist(id) {
  const rows = D.classes.filter(c => c.trainerId === id).sort((a, b) => String(b.start).localeCompare(String(a.start)));
  if (!rows.length) return `<p class="note">ยังไม่มีประวัติการสอน</p>`;
  return `<h3>ประวัติการสอน</h3><div class="gridwrap" style="max-height:220px"><table class="grid"><thead><tr><th>วันที่</th><th>รุ่น</th><th>หลักสูตร</th><th class="r">ผู้เรียน</th><th class="r">คะแนนวิทยากร</th><th>สถานะ</th></tr></thead><tbody>${rows.map(c => {
    const ev = D.evals.filter(e => peopleOf(c.no).some(a => a.id === e.id));
    const avg = ev.length ? ev.reduce((s, e) => s + e.trainer, 0) / ev.length : null;
    return `<tr><td>${esc(ListView.date(c.start))}</td><td>${esc(c.no)}</td><td>${esc(c.code)} ${esc(c.name)}</td><td class="r">${c.pax}</td><td class="r">${avg == null ? "" : avg.toFixed(2)}</td><td>${badge(CST, c.st)}</td></tr>`;
  }).join("")}</tbody></table></div>`;
}
function openTrainer(t) {
  $("trHead").textContent = t ? "แก้ทะเบียนวิทยากร" : "ลงทะเบียนวิทยากร";
  $("trId").value = t ? t.id : "";
  $("tName").value = t ? t.name : "";
  $("tType").value = t ? t.type : "I";
  $("tFee").value = t && t.fee != null ? t.fee : "";
  $("tPhone").value = t ? t.phone || "" : "";
  $("tEmail").value = t ? t.email || "" : "";
  $("tExp").value = t ? t.expertise || "" : "";
  $("tActive").checked = t ? t.active : true;
  renderCourses(t ? t.courses.map(c => c.id) : []);
  renderQuals(t ? t.quals : []);
  $("trHist").innerHTML = t ? trainerHist(t.id) : "";
  $("tStaffQ").value = "";
  staffBox(t ? t.techId : null);
  dTrainer.err("");
  dTrainer.open();
}
/* วิทยากรภายใน : ผูกพนักงานในโปรแกรมเดิม แล้วแสดงประวัติอบรม / การศึกษาเดิมเป็นหลักฐานคุณสมบัติ (อ่านอย่างเดียว) */
async function staffBox(sel) {
  $("tStaffBox").hidden = $("tType").value !== "I";
  if ($("tStaffBox").hidden) return;
  const id = sel === undefined ? $("tStaff").value : sel;
  try {
    const rows = (await api("staff?q=" + encodeURIComponent($("tStaffQ").value.trim()))).rows;
    if (id && !rows.some(r => r.techId === id)) rows.unshift({ techId: id, name: id });
    $("tStaff").innerHTML = `<option value="">ไม่ผูก</option>` + rows.map(r => `<option value="${esc(r.techId)}">${esc(r.techId + " " + (r.name || "") + (r.position ? " · " + r.position : "") + (r.courses ? " · อบรม " + r.courses + " หลักสูตร " + r.hours + " ชม." : ""))}</option>`).join("");
    $("tStaff").value = id || "";
  } catch (e) { $("tStaff").innerHTML = `<option value="${esc(id || "")}">${esc(id || "ไม่ผูก")}</option>`; dTrainer.err("โหลดรายชื่อพนักงานไม่ได้: " + e.message); }
  staffHist();
}
async function staffHist() {
  const id = $("tStaff").value, box = $("tStaffHist");
  if (!id) { box.innerHTML = ""; return; }
  try {
    const h = await api("staff/" + encodeURIComponent(id) + "/history");
    const tr = h.training.length ? `<div class="gridwrap"><table class="grid"><thead><tr><th>วันที่</th><th>หลักสูตร</th><th>สถาบัน / ผู้สอน</th><th class="r">ชม.</th></tr></thead><tbody>`
      + h.training.map(x => `<tr><td>${esc(ListView.date(x.date))}</td><td>${esc(x.course || "")}</td><td>${esc([x.institution, x.instructor].filter(Boolean).join(" · "))}</td><td class="r">${x.hours || ""}</td></tr>`).join("") + `</tbody></table></div>` : `<p class="note">ไม่มีประวัติอบรมในโปรแกรมเดิม</p>`;
    const ed = h.education.length ? `<div class="gridwrap"><table class="grid"><thead><tr><th>วุฒิ / สาขา</th><th>สถาบัน</th><th>ผล</th><th>ปีที่จบ</th></tr></thead><tbody>`
      + h.education.map(x => `<tr><td>${esc([x.course, x.dept].filter(Boolean).join(" · "))}</td><td>${esc(x.institution || "")}</td><td>${esc(x.grade || "")}</td><td>${esc(x.year || "")}</td></tr>`).join("") + `</tbody></table></div>` : `<p class="note">ไม่มีประวัติการศึกษาในโปรแกรมเดิม</p>`;
    box.innerHTML = `<p class="lmeta">ประวัติอบรมจากโปรแกรมเดิม (${h.training.length})</p>${tr}<p class="lmeta">การศึกษาจากโปรแกรมเดิม (${h.education.length})</p>${ed}`;
  } catch (e) { box.innerHTML = `<p class="note">อ่านประวัติไม่ได้: ${esc(e.message)}</p>`; }
}
$("tType").addEventListener("change", () => staffBox());
$("bStaff").onclick = () => staffBox();
$("tStaffQ").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); staffBox(); } });
$("tStaff").addEventListener("change", () => {
  const o = $("tStaff").selectedOptions[0];
  if (o && o.value && !$("tName").value.trim()) $("tName").value = o.textContent.split(" · ")[0].slice(o.value.length + 1).trim();
  staffHist();
});
function qualRow(q) {
  const row = document.createElement("div");
  row.className = "qrow";
  row.innerHTML = `<div><label>คุณสมบัติ</label><input data-n value="${esc(q.name || "")}"></div><div><label>เลขที่เอกสาร</label><input data-e value="${esc(q.evidence || "")}"></div><div><label>หมดอายุ</label><input data-x type="date" value="${esc(q.expire || "")}"></div><button class="btn" type="button" data-del>ลบ</button>`;
  row.querySelector("[data-del]").onclick = () => row.remove();
  return row;
}
function renderQuals(list) { $("qRows").replaceChildren(...(list.length ? list : [{}]).map(qualRow)); }
function renderCourses(ids) {
  const have = new Set(ids);
  $("cChecks").innerHTML = D.courses.length ? D.courses.filter(c => c.active || have.has(c.id)).map(c => `<label><input type="checkbox" value="${c.id}"${have.has(c.id) ? " checked" : ""}> ${esc(c.code)} ${esc(c.name)}</label>`).join("") : `<span class="note">ยังไม่มีหลักสูตร</span>`;
}
async function reload() {
  D = await api("data");
  D.settings = D.settings || { pass: 60, growth: 10, warnDays: 90 };
  $("asof").textContent = D.courses.length + " หลักสูตร · " + D.trainers.length + " วิทยากร · " + D.classes.length + " รุ่น · " + D.leads.length + " เป้าหมาย";
  D.classes.forEach(c => { c.free = Math.max(c.seats - c.pax, 0); });
  D.trainers.forEach(t => {
    t.st = t.active ? "ON" : "OFF";
    t.contact = [t.phone, t.email].filter(Boolean).join(" ");
    t.courseText = t.courses.map(c => c.code).join(", ");
  });
  D.regs.forEach(g => { g.pay = g.pay || "DUE"; g.sourceName = SRC[g.source] || g.source || ""; });
  D.unpaid.forEach(g => { g.pay = g.pay || "DUE"; });
  D.leads.forEach(l => { l.st = l.follow || "NEW"; l.courseText = [l.code, l.course].filter(Boolean).join(" ") || "ยังไม่มีหลักสูตรในหมวดนี้"; });
  D.courses.forEach(c => { c.st = c.active ? "ON" : "OFF"; });
  /* หลักสูตรที่เลิกใช้ : เลือกเปิดรุ่นใหม่ไม่ได้ แต่ยังแสดงในรุ่นเดิม */
  $("kCourse").innerHTML = D.courses.map(c => `<option value="${c.id}"${c.active ? "" : " disabled"}>${esc(c.code)} ${esc(c.name)}${c.active ? "" : " (เลิกใช้)"}</option>`).join("");
  $("kTrainer").innerHTML = `<option value="">ไม่ระบุ</option>` + D.trainers.filter(t => t.active).map(t => `<option value="${t.id}">${esc(t.name)} (${t.type === "E" ? "ภายนอก" : "ภายใน"})</option>`).join("");
  $("rClass").innerHTML = D.classes.filter(c => c.st === "OPEN").map(c => `<option value="${esc(c.no)}">${esc(c.no)} ${esc(c.name)}</option>`).join("");
  courses.set(D.courses); trainers.set(D.trainers); classes.set(D.classes); regs.set(D.regs);
  att.set(D.attendees || []); cal.set(D.classes.filter(c => c.st !== "CANCEL")); hist.set(companies()); leads.set(D.leads);
  const byAtt = new Map((D.attendees || []).map(a => [a.id, a]));
  evalLv.set((D.evals || []).map(e => { const a = byAtt.get(e.id) || {}; return { ...e, name: a.name || "", cust: a.cust || "", course: a.course || "", classNo: a.classNo || "" }; }));
  payLv.set(D.unpaid || []);
  expLv.set((D.attendees || []).filter(a => a.certSt === "SOON" || a.certSt === "EXPIRED"));
  warnLv.set(D.classes.filter(c => c.lowFill || (c.warns && c.warns.length)).map(c => ({ ...c, warnText: warnLabels(c).join(", ") })));
  costLv.set(D.classes);
  renderOv();
  if (!$("gPct").value) $("gPct").value = D.settings.growth;
}
async function run(dlg, fn) { try { await fn(); if (dlg) dlg.close(); await reload(); } catch (e) { if (dlg) dlg.err(e.message); else alert(e.message); } }
/* วางบิล / รับเงิน : วางบิลต้องมีเลขและวันที่ใบแจ้งหนี้ (ใบนี้จะเข้าลูกหนี้ของบัญชีและนับเครดิตเทอม) รับเงินต้องมีวันรับเงิน */
/* ปุ่มของใบลงทะเบียน : ยอดล็อกเมื่อวางบิลแล้ว (ส่วนลด เพิ่มคน ยกเลิกใบ ทำได้เฉพาะใบที่ยังไม่วางบิลของรุ่นที่ยังเปิด) */
function regBtns(g) {
  const open = g.pay === "DUE" && g.classSt === "OPEN";
  const b = (k, t, cls = "") => `<button class="btn sm${cls}" type="button" data-${k}="${g.id}">${esc(t)}</button>`;
  return [payBtn(g),
    g.discount ? badge(DISC, g.discount) : "",
    P.reg && open && g.discount !== "P" ? b("disc", "ขอส่วนลด") : "",
    P.target && g.discount === "P" ? b("okdisc", "อนุมัติ " + money(g.ask)) : "",
    P.reg && g.discount === "P" ? b("nodisc", P.target ? "ไม่อนุมัติ" : "ถอนคำขอ", " danger") : "",
    P.reg && open ? b("regadd", "เพิ่มคน") : "",
    P.edit && g.classSt !== "CANCEL" ? b("regedit", "แก้ใบ") : "",
    P.edit && open && g.pax ? b("regcancel", "ยกเลิกใบ", " danger") : "",
  ].filter(Boolean).join(" ");
}
async function openRegEdit(id) {
  const g = D.regs.find(x => x.id === id);
  if (!g) return;
  if ($("reRefer").options.length < 2) {
    const boot = await api("data?part=boot");
    $("reRefer").innerHTML = `<option value="">ไม่ระบุ</option>` + (boot.sales || []).map(n => `<option>${esc(n)}</option>`).join("");
  }
  $("reId").value = id;
  $("reInfo").innerHTML = `รุ่น ${esc(g.classNo)} · ${g.pax} คน · ยอด <b>${money(g.amount)}</b> บาท · ${badge(PAY, g.pay)}`;
  $("reCust").value = g.cid || "";
  $("reCust").disabled = g.pay !== "DUE";
  $("reSource").value = g.source || "TEAM";
  if (g.refer && ![...$("reRefer").options].some(o => o.value === g.refer)) $("reRefer").insertAdjacentHTML("beforeend", `<option>${esc(g.refer)}</option>`);
  $("reRefer").value = g.refer || "";
  $("reWhy").value = "";
  dRegEdit.err("");
  dRegEdit.open();
}
$("bRegEdit").onclick = async () => {
  const no = viewNo;
  const g = D.regs.find(x => x.id === +$("reId").value) || {};
  try {
    await api("reg-edit", { id: +$("reId").value, customer: $("reCust").disabled ? "" : $("reCust").value.trim(), source: $("reSource").value,
      ...($("reRefer").value !== (g.refer || "") ? { refer: $("reRefer").value } : {}), reason: $("reWhy").value });
    dRegEdit.close();
    await reload();
    const c = D.classes.find(x => x.no === no); if (c) openClass(c);
  } catch (e) { dRegEdit.err(e.message); }
};
function openPay(id) {
  const g = D.regs.find(x => x.id === id) || D.unpaid.find(x => x.id === id);
  if (!g) return;
  $("pyId").value = id;
  $("pyInfo").innerHTML = `<b>${esc(g.cust || g.cid)}</b> <span class="cid">${esc(g.cid)}</span> · รุ่น ${esc(g.classNo)} · ยอด <b>${money(g.amount)}</b> บาท`;
  $("pySt").value = g.pay === "DUE" || !g.pay ? "INV" : "PAID";
  $("pyInv").value = g.invoice || "";
  $("pyInvDate").value = g.invDate || (g.pay === "DUE" ? today : "");
  $("pyPaid").value = g.paidDate || (g.pay === "INV" ? today : "");
  $("pyRec").value = g.receipt || "";
  $("pyVat").value = g.vat || 0; $("pyWht").value = g.wht || 0; $("pyGot").value = 0; $("pyCert").value = "";
  $("pyId").dataset.was = g.pay || "DUE";
  $("pyWhy").value = "";
  syncPay();
  dPay.err("");
  dPay.open();
}
function syncPay() {
  const st = $("pySt").value;
  $("pyInv").disabled = $("pyInvDate").disabled = st === "";
  $("pyPaid").disabled = $("pyRec").disabled = st !== "PAID";
  const was = $("pyId").dataset.was;
  $("pyWhyBox").hidden = !((was === "PAID" && st !== "PAID") || (was === "INV" && st === ""));
}
$("pySt").onchange = syncPay;
$("bPay").onclick = async () => {
  const no = viewNo, open = dView.el.classList.contains("show");
  try {
    const st = $("pySt").value;
    await api("pay", { id: +$("pyId").value, status: st, invoice: $("pyInv").value, invoiceDate: $("pyInvDate").value,
      paidDate: st === "PAID" || +$("pyGot").value > 0 ? $("pyPaid").value : "", receipt: st === "PAID" || +$("pyGot").value > 0 ? $("pyRec").value : "",
      vat: +$("pyVat").value || 0, wht: +$("pyWht").value || 0, received: +$("pyGot").value || 0, cert: $("pyCert").value,
      reason: $("pyWhyBox").hidden ? "" : $("pyWhy").value });
    dPay.close();
    await reload();
    if (open) { const c = D.classes.find(x => x.no === no); if (c) openClass(c); }
  } catch (e) { dPay.err(e.message); }
};
$("bCourse").onclick = () => run(dCourse, () => api("course", {
  code: $("cCode").value, name: $("cName").value, hours: +$("cHours").value, publicPrice: +$("cPub").value, inhousePrice: +$("cIn").value,
  seats: +$("cSeats").value, category: +$("cCat").value, validYears: +$("cValid").value, nextId: $("cNext").value ? +$("cNext").value : null,
  active: $("cActive").checked,
}));
$("bQual").onclick = () => $("qRows").append(qualRow({}));
$("bTrainer").onclick = () => run(dTrainer, () => api("trainer", {
  id: +$("trId").value || undefined,
  name: $("tName").value, type: $("tType").value, fee: $("tFee").value === "" ? null : +$("tFee").value,
  phone: $("tPhone").value, email: $("tEmail").value, expertise: $("tExp").value, active: $("tActive").checked, techId: $("tType").value === "I" ? $("tStaff").value : "",
  courses: [...$("cChecks").querySelectorAll("input:checked")].map(x => +x.value),
  quals: [...$("qRows").querySelectorAll(".qrow")].map(row => ({ name: row.querySelector("[data-n]").value, evidence: row.querySelector("[data-e]").value, expire: row.querySelector("[data-x]").value })).filter(q => q.name.trim()),
}));
$("bClass").onclick = () => run(dClass, () => $("kNo").value
  ? api("class-save", { classNo: $("kNo").value, start: $("kStart").value, days: +$("kDays").value || 1, seats: +$("kSeats").value, price: +$("kPrice").value, trainerId: +$("kTrainer").value || null, venue: $("kVenue").value })
  : api("class", {
    courseId: +$("kCourse").value, type: $("kType").value, start: $("kStart").value, days: +$("kDays").value || 1,
    seats: +$("kSeats").value, price: +$("kPrice").value || null, trainerId: +$("kTrainer").value || null, venue: $("kVenue").value, customer: $("kCust").value,
  }));
$("bReg").onclick = () => run(dReg, () => api("register", {
  classNo: $("rClass").value, customer: $("rCust").value, source: $("rSource").value, refer: saleOnly ? "" : $("rRefer").value, allowOverdue: P.target && $("rOver").checked,
  names: $("rNames").value.split(/\n/).map(name => ({ name: name.trim() })).filter(x => x.name),
}));
$("bEditClass").onclick = () => { const c = currentClass(); if (c) openEditClass(c); };
$("bCancelClass").onclick = async () => {
  const reason = prompt("เหตุผลที่ยกเลิกรุ่น ผู้เรียน Public จะถูกย้ายไปรุ่นถัดไปถ้าที่นั่งพอ");
  if (!reason) return;
  try {
    const j = await api("class-cancel", { classNo: viewNo, reason });
    alert("ย้ายผู้เรียน " + (j.moved || 0) + " คน" + (j.next ? " ไป " + j.next : "") + " คงไว้ " + (j.left || 0) + " คน");
    dView.close();
    await reload();
  } catch (e) { dView.err(e.message); }
};
/* QR ให้ผู้เรียนสแกนเช็กชื่อเอง (ลิงก์เดียวกับแบบประเมิน เช็กได้เฉพาะวันอบรม) */
const dQr = ListView.dialog("dlgQr", { draft: false });
$("bCheckinQr").onclick = async () => {
  try {
    const j = await api("checkin-qr", { classNo: viewNo });
    $("qrHead").textContent = "QR เช็กชื่อ · " + viewNo;
    $("qrBox").innerHTML = j.svg;
    const url = location.origin + j.href;
    $("qrLink").href = url; $("qrLink").textContent = url;
    dQr.open();
  } catch (e) { dView.err(e.message); }
};
$("bQrPrint").onclick = () => {
  const w = window.open("", "_blank"); if (!w) return;
  w.document.write(`<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>QR เช็กชื่อ</title><link rel="stylesheet" href="/shared/sales.css"></head><body><main style="text-align:center"><h1>สแกนเพื่อเช็กชื่อเข้าอบรม</h1><p>${esc($("qrHead").textContent)}</p><div style="width:320px;margin:0 auto">${$("qrBox").innerHTML}</div><p class="note">${esc($("qrLink").textContent)}</p></main><script>setTimeout(()=>print(),300)<\/script></body></html>`);
  w.document.close();
};
$("bEvalLink").onclick = async () => {
  try {
    const j = await api("eval-link", { classNo: viewNo });
    prompt("ให้ผู้เรียนเปิดลิงก์นี้", location.origin + j.href);
  } catch (e) { dView.err(e.message); }
};
["kCourse", "kTrainer", "kStart", "kDays"].forEach(id => $(id).addEventListener("change", classWarn));
$("kDays").addEventListener("input", classWarn);
$("bSaveClass").onclick = async () => {
  const no = viewNo;
  try {
    const rows = [...$("cvBody").querySelectorAll("tr[data-id]")].map(tr => ({
      id: +tr.dataset.id, attended: tr.querySelector("[data-att]").value, score: tr.querySelector("[data-score]").value, position: tr.querySelector("[data-pos]").value,
    }));
    if (rows.length) await api("results", { classNo: no, rows });
    const c0 = currentClass() || {};
    const z = id => $(id) ? +$(id).value || 0 : 0;
    const cost = { trainer: z("zTrainer"), venue: z("zVenue"), food: z("zFood"), doc: z("zDoc"), other: z("zOther") };
    const changed = !!$("zTrainer") && (cost.trainer !== c0.costTrainer || cost.venue !== c0.costVenue || cost.food !== c0.costFood || cost.doc !== c0.costDoc || cost.other !== c0.costOther);
    let reason = "";
    if (changed && c0.st !== "OPEN") { reason = prompt("รุ่นนี้" + (c0.st === "DONE" ? "จบ" : "ยกเลิก") + "แล้ว เหตุผลที่แก้ต้นทุน"); if (!reason) return; }
    if (changed) await api("class-cost", { classNo: no, ...cost, reason });
    await reload();
    const c = D.classes.find(x => x.no === no);
    if (c) openClass(c);
  } catch (e) { dView.err(e.message); }
};
$("bIssue").onclick = async () => {
  try {
    await api("certificates", { classNo: viewNo });
    await reload();
    const c = D.classes.find(x => x.no === viewNo);
    if (c) openClass(c);
  } catch (e) { dView.err(e.message); }
};
$("bSign").onclick = () => {
  const c = currentClass();
  if (!c) return;
  const days = c.days || 1;
  const head = Array.from({ length: days }, (_, i) => `<th>วันที่ ${i + 1}<br>เช้า / บ่าย</th>`).join("");
  const body = sheetRows().map((a, i) => `<tr><td>${i + 1}</td><td>${esc(a.name)}</td><td>${esc(a.position)}</td><td>${esc(a.cust)}</td>${Array.from({ length: days }, () => "<td></td>").join("")}<td>${esc(a.score)}</td></tr>`).join("");
  printDoc("ใบลงชื่อ " + c.no, `<h2>ใบลงชื่อผู้เข้าอบรม</h2><p>${esc(CO)}</p><p>${esc(c.code)} ${esc(c.name)} · ${esc(c.no)} · ${esc(ListView.date(c.start))} · ${esc(c.trainer || "")}</p><table class="grid"><thead><tr><th>#</th><th>ชื่อ-สกุล</th><th>ตำแหน่ง</th><th>บริษัท</th>${head}<th>คะแนน</th></tr></thead><tbody>${body}</tbody></table>`);
};
$("bCerts").onclick = () => {
  const list = peopleOf(viewNo).filter(a => a.cert);
  if (!list.length) { dView.err("ยังไม่มีผู้ได้รับใบประกาศ"); return; }
  dView.err("");
  printDoc("ใบประกาศ " + viewNo, list.map(certHtml).join(""), true);
};
$("cvBody").addEventListener("click", async e => {
  const rg = e.target.closest("[data-nodisc],[data-regadd],[data-regedit],[data-regcancel]");
  if (rg) {
    try {
      if (rg.dataset.regedit) { await openRegEdit(+rg.dataset.regedit); return; }
      if (rg.dataset.nodisc) { const reason = prompt(P.target ? "เหตุผลที่ไม่อนุมัติส่วนลด" : "เหตุผลที่ถอนคำขอส่วนลด"); if (!reason) return; await api("discount-reject", { id: +rg.dataset.nodisc, reason }); }
      else if (rg.dataset.regadd) {
        const names = (prompt("ชื่อผู้เข้าที่เพิ่ม (หลายคนคั่นด้วย ,)") || "").split(",").map(name => ({ name: name.trim() })).filter(x => x.name);
        if (!names.length) return;
        await api("reg-add", { id: +rg.dataset.regadd, names });
      } else {
        const reason = prompt("เหตุผลที่ยกเลิกทั้งใบ (ถอนก่อนเริ่ม " + (D.settings.cancelDays || 7) + " วันไม่คิดเงิน)");
        if (!reason) return;
        await api("reg-cancel", { id: +rg.dataset.regcancel, reason });
      }
      await reload(); const c = D.classes.find(x => x.no === viewNo); if (c) openClass(c);
    } catch (err) { dView.err(err.message); }
    return;
  }
  const disc = e.target.closest("[data-disc],[data-okdisc]");
  if (disc) {
    try {
      if (disc.dataset.okdisc) await api("discount-approve", { id: +disc.dataset.okdisc });
      else {
        const amount = prompt("ยอดหลังลด ต้องน้อยกว่าราคาตามรุ่น");
        const reason = prompt("เหตุผลส่วนลด");
        if (amount == null || !reason) return;
        await api("discount", { id: +disc.dataset.disc, amount: +amount, reason });
      }
      await reload(); const c = D.classes.find(x => x.no === viewNo); if (c) openClass(c);
    } catch (err) { dView.err(err.message); }
    return;
  }
  const act = e.target.closest("[data-rename],[data-move],[data-drop],[data-void],[data-mail]");
  if (act) {
    const id = +(act.dataset.rename || act.dataset.move || act.dataset.drop || act.dataset.void || act.dataset.mail);
    try {
      if (act.dataset.mail) { const j = await api("cert-mail", { id }); alert(j.mailed ? "ส่งอีเมลแล้ว" : "ยังไม่ได้ตั้งค่าอีเมล ระบบจึงยังไม่ส่ง"); return; }
      if (act.dataset.void) { const reason = prompt("เหตุผลที่ยกเลิกใบประกาศ"); if (!reason) return; await api("void-cert", { id, reason }); }
      else if (act.dataset.drop) { const reason = prompt("เหตุผลที่ถอนตัว"); if (!reason) return; await api("attendee", { id, action: "CANCEL", reason }); }
      else if (act.dataset.move) { const toClass = prompt("เลขรุ่นปลายทาง หลักสูตรเดียวกัน"); const reason = prompt("เหตุผลที่ย้าย"); if (!toClass || !reason) return; await api("attendee", { id, action: "MOVE", toClass, reason }); }
      else { const name = prompt("ชื่อผู้เรียนคนใหม่"); const reason = prompt("เหตุผลที่เปลี่ยนชื่อ"); if (!name || !reason) return; await api("attendee", { id, action: "NAME", name, reason }); }
      await reload(); const c = D.classes.find(x => x.no === viewNo); if (c) openClass(c);
    } catch (err) { dView.err(err.message); }
    return;
  }
  const b = e.target.closest("[data-ev]");
  if (!b) return;
  const id = +b.dataset.ev;
  const a = D.attendees.find(x => x.id === id);
  const ev = D.evals.find(x => x.id === id);
  $("evHead").textContent = "แบบประเมิน · " + (a ? a.name : "");
  $("evId").value = id;
  $("evContent").value = ev ? ev.content : 5;
  $("evTrainer").value = ev ? ev.trainer : 5;
  $("evVenue").value = ev ? ev.venue : 5;
  $("evInterest").value = ev ? ev.interest : "";
  $("evComment").value = ev ? ev.comment || "" : "";
  dEval.err("");
  dEval.open();
});
$("bEval").onclick = async () => {
  const no = viewNo;
  try {
    await api("evaluation", { id: +$("evId").value, content: +$("evContent").value, trainer: +$("evTrainer").value, venue: +$("evVenue").value, interest: $("evInterest").value, comment: $("evComment").value });
    dEval.close();
    const open = dView.el.classList.contains("show");
    await reload();
    if (open) { const c = D.classes.find(x => x.no === no); if (c) openClass(c); }
  } catch (e) { dEval.err(e.message); }
};
$("bHistPrint").onclick = () => {
  const g = companies().find(x => x.cid === histCid);
  if (!g) return;
  printDoc("ประวัติอบรม " + (g.cid || ""), `<h2>ประวัติการฝึกอบรมของพนักงาน</h2><p>${esc(CO)}</p><p><b>${esc(g.cid || "")}</b> ${esc(g.cust || "")} · ${g.people} รายการ · ใบประกาศใช้ได้ ${g.valid} ใบ</p>${histBody(g)}<p class="note">เอกสารนี้ออกจากระบบบันทึกการฝึกอบรม ตรวจสอบเลขใบประกาศได้ที่ฝ่ายฝึกอบรม</p>`);
};
$("bLead").onclick = () => {
  if ($("ldCourse").value === "") { dLead.err("ยังไม่มีหลักสูตรในหมวดเครื่องมือของลูกค้านี้"); return; }
  run(dLead, () => api("lead", {
    type: $("ldType").value, customer: $("ldCid").value, courseId: Number($("ldCourse").value), status: $("ldSt").value, note: $("ldNote").value,
  }));
};
$("gYear").addEventListener("change", loadGoal);
$("bGoal").onclick = async () => {
  try { $("gErr").textContent = ""; await api("target", { pct: +$("gPct").value }); await loadGoal(); }
  catch (e) { $("gErr").textContent = e.message; }
};
document.body.addEventListener("click", async e => {
  const print = e.target.closest("[data-print]");
  if (print) {
    const a = D.attendees.find(x => x.id === +print.dataset.print);
    if (a) printDoc("ใบประกาศ " + a.cert, certHtml(a), true);
    return;
  }
  const pay = e.target.closest("[data-pay]");
  if (pay) { openPay(+pay.dataset.pay); return; }
  const col = e.target.closest("[data-collect]");
  if (col) { CollectLog.open(col.dataset.collect, { onSaved: () => reload().catch(err => alert(err.message)) }); return; }
  const go = e.target.closest("[data-go]");
  if (go) {
    const cid = go.dataset.cid;
    location.hash = go.dataset.go;
    if (cid) openHist(cid);
  }
  const tr = e.target.closest("tr[data-open]");
  if (tr && !e.target.closest("button,a,input,select")) openClass(D.classes.find(c => c.no === tr.dataset.open));
});
const hide = el => { if (el) el.style.display = "none"; };
if (!P.edit) ["bSaveClass", "bIssue", "bEval", "bEditClass", "bCancelClass", "bEvalLink", "bCheckinQr"].forEach(id => hide($(id)));
if (!P.reg) hide($("bLead"));
try {
  await reload();
  const cid = new URLSearchParams(location.search).get("cid");
  if (cid && location.hash.replace("#", "").split("&")[0] === "hist") openHist(cid);
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
