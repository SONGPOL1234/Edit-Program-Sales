(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
async function api(path, body) {
  const r = await fetch("/api/training/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || r.status);
  return j;
}
const CST = { OPEN: ["เปิดรับ", "info"], FULL: ["เต็ม", "warning"], DONE: ["จบแล้ว", "success"], CLOSED: ["ปิด", "neutral"], CANCEL: ["ยกเลิก", "danger"] };
const TYPE = { P: ["Public", "info"], I: ["In-house", "violet"] };
const sum = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
const today = new Date().toISOString().slice(0, 10);
let D = { courses: [], classes: [], trainers: [], regs: [], attendees: [] };
const dCourse = ListView.dialog("dlgCourse"), dTrainer = ListView.dialog("dlgTrainer"), dClass = ListView.dialog("dlgClass"), dReg = ListView.dialog("dlgReg");
ListView.tabs("tabs");
const courses = ListView($("courseList"), {
  search: { ph: "รหัส ชื่อหลักสูตร", keys: ["code", "name"] },
  kpis: [{ l: "หลักสูตร", tone: "brand" }, { l: "รุ่นที่เปิด", tone: "info", v: () => D.classes.filter(c => c.st === "OPEN").length }, { l: "วิทยากร", tone: "violet", v: () => D.trainers.length }],
  cols: [{ k: "code", t: "รหัส", type: "key" }, { k: "name", t: "หลักสูตร", wrap: true }, { k: "hours", t: "ชม.", type: "num" },
    { k: "publicPrice", t: "ราคา/คน", type: "money" }, { k: "inhousePrice", t: "in-house/รุ่น", type: "money" },
    { k: "runs", t: "จำนวนรุ่น", type: "num" }],
  title: "หลักสูตร", unit: "หลักสูตร", csvName: "Courses", empty: "ยังไม่มีหลักสูตร", sort: { k: "code" },
  actions: [{ t: "+ วิทยากร", on: () => { $("tName").value = ""; dTrainer.open(); } }, { t: "+ หลักสูตร", cls: "primary", on: () => { ["cCode", "cName"].forEach(k => { $(k).value = ""; }); dCourse.open(); } }],
  onRow: c => { $("cCode").value = c.code; $("cName").value = c.name; $("cHours").value = c.hours; $("cPub").value = c.publicPrice; $("cIn").value = c.inhousePrice; dCourse.open(); },
});
const classes = ListView($("classList"), {
  search: { ph: "รุ่น หลักสูตร สถานที่", keys: ["no", "name", "venue"] },
  selects: [{ k: "type", label: "ชนิด", all: "ทุกชนิด", text: v => (TYPE[v] || [v])[0] }],
  dates: { k: "start", label: "วันเริ่ม" },
  chips: { k: "st", tones: CST, off: ["CANCEL"] },
  quick: [{ t: "ยังไม่ถึงวันอบรม", f: c => c.start >= today }, { t: "ที่นั่งเหลือ", f: c => c.seats > c.pax }],
  kpis: [
    { l: "รายได้ทุกรุ่น", tone: "brand", v: sum("revenue"), money: true },
    { l: "เปิดรับ", tone: "info", f: c => c.st === "OPEN", v: sum("revenue"), money: true },
    { l: "ผู้เข้าอบรม", tone: "success", v: sum("pax"), s: rs => "จากที่นั่ง " + sum("seats")(rs) },
    { l: "In-house", tone: "violet", f: c => c.type === "I", v: sum("revenue"), money: true },
  ],
  cols: [{ k: "no", t: "รุ่น", type: "key" }, { k: "start", t: "เริ่ม", type: "date" }, { k: "name", t: "หลักสูตร", wrap: true },
    { k: "type", t: "ชนิด", type: "badge", tones: TYPE }, { k: "seats", t: "ที่นั่ง", type: "num" }, { k: "pax", t: "ผู้เข้า", type: "num" },
    { k: "revenue", t: "รายได้", type: "money" }, { k: "st", t: "สถานะ", type: "badge", tones: CST }],
  title: "รุ่นอบรม", unit: "รุ่น", sum: "revenue", csvName: "Classes", empty: "ยังไม่มีรุ่น", sort: { k: "start", desc: true },
  actions: [{ t: "+ เปิดรุ่น", cls: "primary", on: () => { $("kStart").value = ""; $("kVenue").value = $("kCust").value = ""; dClass.open(); } }],
});
const regs = ListView($("regList"), {
  search: { ph: "รุ่น ลูกค้า", keys: ["classNo", "cid", "source"] },
  selects: [{ k: "classNo", label: "รุ่น", all: "ทุกรุ่น" }, { k: "source", label: "ที่มา", all: "ทุกที่มา" }],
  dates: { k: "date", label: "วันที่" },
  kpis: [{ l: "ยอดลงทะเบียน", tone: "brand", v: sum("amount"), money: true }, { l: "ผู้เข้า", tone: "success", v: sum("pax"), s: () => "คน" }],
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "classNo", t: "รุ่น", type: "key" }, { k: "cid", t: "ลูกค้า", type: "cust" },
    { k: "pax", t: "คน", type: "num" }, { k: "amount", t: "ยอด", type: "money" }, { k: "source", t: "ที่มา" }],
  title: "การลงทะเบียน", unit: "รายการ", sum: "amount", csvName: "Registrations", empty: "ยังไม่มีการลงทะเบียน", sort: { k: "date", desc: true },
  actions: [{ t: "+ ลงทะเบียน", cls: "primary", on: () => { $("rCust").value = $("rNames").value = $("rRefer").value = ""; dReg.open(); } }],
});
const att = ListView($("attList"), {
  search: { ph: "ชื่อ รุ่น", keys: ["name", "classNo", "cert"] },
  selects: [{ k: "classNo", label: "รุ่น", all: "ทุกรุ่น" }],
  quick: [{ t: "ยังไม่มีใบประกาศ", f: a => !a.cert }],
  kpis: [{ l: "ผู้เข้าอบรม", tone: "brand" }, { l: "ได้ใบประกาศแล้ว", tone: "success", f: a => a.cert }, { l: "ยังไม่มีใบประกาศ", tone: "warning", f: a => !a.cert }],
  cols: [{ k: "name", t: "ผู้เข้า", type: "key" }, { k: "classNo", t: "รุ่น" }, { k: "score", t: "คะแนน", type: "num" },
    { k: "cert", t: "ใบประกาศ", html: a => a.cert ? `<span class="badge t-success">${esc(a.cert)}</span>` : "" },
    { t: "", csv: false, sort: false, html: a => a.cert ? "" : `<button class="btn sm" data-a="${a.id}" data-c="${esc(a.classNo)}">เข้าอบรม 80 คะแนน</button>` }],
  title: "ผู้เข้าอบรม", unit: "คน", csvName: "Attendees", empty: "ยังไม่มีผู้เข้าอบรม",
});
const cal = ListView($("calList"), {
  dates: { k: "start", label: "วันเริ่ม" },
  quick: [{ t: "ตั้งแต่วันนี้", f: c => (c.end || c.start) >= today }],
  cols: [{ k: "start", t: "เริ่ม", type: "date" }, { k: "end", t: "จบ", type: "date" }, { k: "no", t: "รุ่น", type: "key" }, { k: "name", t: "หลักสูตร", wrap: true },
    { k: "venue", t: "สถานที่" }, { k: "free", t: "ที่นั่งว่าง", type: "num", html: c => c.free ? String(c.free) : `<span class="badge t-warning">เต็ม</span>` },
    { k: "st", t: "สถานะ", type: "badge", tones: CST }],
  title: "ปฏิทินอบรม", unit: "รุ่น", csvName: "Training_Calendar", empty: "ไม่มีรุ่นบนปฏิทิน", sort: { k: "start" },
});
async function reload() {
  D = await api("data");
  $("asof").textContent = D.courses.length + " หลักสูตร · " + D.classes.length + " รุ่น";
  D.courses.forEach(c => { c.runs = D.classes.filter(k => k.name === c.name).length; });
  D.classes.forEach(c => { c.free = Math.max(c.seats - c.pax, 0); });
  $("trainers").textContent = "วิทยากร: " + (D.trainers.map(t => t.name).join(", ") || "ยังไม่มี");
  $("kCourse").innerHTML = D.courses.map(c => `<option value="${c.id}">${esc(c.code)} ${esc(c.name)}</option>`).join("");
  $("kTrainer").innerHTML = `<option value="">ไม่ระบุ</option>` + D.trainers.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join("");
  $("rClass").innerHTML = D.classes.filter(c => c.st === "OPEN").map(c => `<option value="${esc(c.no)}">${esc(c.no)} ${esc(c.name)}</option>`).join("");
  courses.set(D.courses); classes.set(D.classes); regs.set(D.regs); att.set(D.attendees || []); cal.set(D.classes.filter(c => c.st !== "CANCEL"));
}
async function run(dlg, fn) { try { await fn(); if (dlg) dlg.close(); await reload(); } catch (e) { if (dlg) dlg.err(e.message); else alert(e.message); } }
$("bCourse").onclick = () => run(dCourse, () => api("course", { code: $("cCode").value, name: $("cName").value, hours: +$("cHours").value, publicPrice: +$("cPub").value, inhousePrice: +$("cIn").value }));
$("bTrainer").onclick = () => run(dTrainer, () => api("trainer", { name: $("tName").value }));
$("bClass").onclick = () => run(dClass, () => api("class", { courseId: +$("kCourse").value, type: $("kType").value, start: $("kStart").value, seats: +$("kSeats").value, trainerId: +$("kTrainer").value || null, venue: $("kVenue").value, customer: $("kCust").value }));
$("bReg").onclick = () => run(dReg, () => api("register", { classNo: $("rClass").value, customer: $("rCust").value, refer: $("rRefer").value, names: $("rNames").value.split(/\n|,/).map(name => ({ name: name.trim() })).filter(x => x.name) }));
$("attList").addEventListener("click", e => {
  const b = e.target.closest("button[data-a]");
  if (b) run(null, async () => { await api("result", { id: +b.dataset.a, attended: true, score: 80 }); await api("certificates", { classNo: b.dataset.c }); });
});
try { await reload(); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
