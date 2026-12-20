/* หน้างานซ่อม : /api/repair (modules/repair)  ขั้นงาน เวลาค้าง ต้นทุนจริง ประวัติเครื่อง
   สิทธิ์ (เซิร์ฟเวอร์ตรวจซ้ำ) : บันทึกขั้นงาน ส่ง / รับคืน / ยกเลิกงานผู้รับเหมา อะไหล่ = เจ้าหน้าที่และผู้จัดการ  ตั้งค่างานซ่อม = ผู้จัดการ
   Sale เห็นเฉพาะลูกค้าตัวเอง */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, fmtM = ListView.money;
const SHOP = {
  NONE: ["ยังไม่รับเครื่อง", "neutral"], RECV: ["รับเครื่อง", "info"], CHECK: ["ตรวจเช็ค", "info"], QUOTE: ["รอลูกค้าอนุมัติ", "amber"],
  FIX: ["กำลังซ่อม", "indigo"], PART: ["รออะไหล่ / ผู้รับเหมา", "warning"], DONE: ["ซ่อมเสร็จ", "teal"], BACK: ["ส่งคืน", "success"],
  BILL: ["วางบิล", "violet"], CANCEL: ["แพ้งาน / ยกเลิก", "neutral"],
};
const ORDER = ["NONE", "RECV", "CHECK", "QUOTE", "FIX", "PART", "DONE", "BACK", "BILL"];
const RANK = { NONE: 0, RECV: 1, CHECK: 2, QUOTE: 3, FIX: 4, PART: 4, DONE: 5, BACK: 6, BILL: 7 };
const NEED_OK = ["FIX", "PART", "DONE", "BILL"];
const NEED_TECH = ["RECV", "CHECK", "QUOTE", "FIX", "PART", "DONE"];
const SEND = { WAIT: ["รอส่ง", "warning"], SENT: ["อยู่ที่ผู้รับเหมา", "info"], REPAIR: ["กำลังซ่อม", "amber"], READY: ["พร้อมรับคืน", "teal"], BACK: ["รับคืนแล้ว", "success"], CANCEL: ["ยกเลิกแล้ว", "neutral"] };
const SEND_OPEN = st => !["BACK", "CANCEL"].includes(st);
const HIST = { DEVICE: "ข้อมูลเครื่อง", INTAKE: "ข้อมูลรับเครื่อง", HOURS: "ชั่วโมงช่าง", PHOTO: "รูปเครื่อง", SIGN: "ลายเซ็น", PRICE: "ราคา", STORAGE: "ค่าฝาก", STORBILL: "ใบแจ้งหนี้ค่าฝาก", COST: "ค่าผู้รับเหมา", CANCEL: "ยกเลิกงานส่ง", EDIT: "ตั้งค่า" };
const WAR = { EXPIRING: ["ใกล้หมด", "warning"], EXPIRED: ["หมดประกัน", "danger"] };
const today = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
let rows = [], limits = {}, curCost = null, curJob = null;

const U = await window.authReady;
const can = (...r) => U.roles.includes("ADMIN") || U.roles.some(x => r.includes(x));
const P = { edit: can("STAFF", "SALES_MGR", "GM", "MD"), mgr: can("SALES_MGR", "GM", "MD") };
$("stage").innerHTML = ORDER.filter(k => k !== "NONE").map(k => `<option value="${k}">${esc(SHOP[k][0])}</option>`).join("");

async function post(url, body) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok) throw new Error(j.error || "บันทึกไม่ได้");
  return j;
}
async function get(url) {
  const r = await fetch(url);
  const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok) throw new Error(j.error || "โหลดไม่ได้");
  return j;
}
const badge = (map, k) => { const [l, tone] = map[k] || [k || "", "neutral"]; return `<span class="badge t-${tone}">${esc(l)}</span>`; };
/* ขั้นงาน + ค้างกี่วัน (เกินเกณฑ์เป็นสีแดง) + ซ่อมซ้ำในประกัน */
function stageHtml(x) {
  let h = badge(SHOP, x.shop);
  if (x.open && x.stageDays != null && x.shop !== "NONE") h += x.late ? ` <span class="badge t-danger">${x.stageDays} วัน</span>` : `<span class="age">${x.stageDays} วัน</span>`;
  if (x.repeatOf) h += ` <span class="badge t-danger" title="ส่งคืนครั้งก่อน ${esc(ListView.date(x.repeatBack))}">ซ่อมซ้ำ ${esc(x.repeatOf)}</span>`;
  return h;
}
const deviceText = x => [x.model, x.serial && "S/N " + x.serial, x.calid].filter(Boolean).join(" · ");
const warState = x => x.state === "EXPIRED" ? `<span class="badge t-danger">หมด ${Math.abs(x.daysLeft)} วัน</span>`
  : x.state === "EXPIRING" ? `<span class="badge t-warning">เหลือ ${x.daysLeft} วัน</span>` : "";
const qnCol = () => ({ k: "no", t: "QN", html: x => `<a href="../quotation/#qn=${encodeURIComponent(x.no)}"><b>${esc(x.no)}</b></a>` });
const stageCol = () => ({ k: "shop", t: "สถานะงาน", html: stageHtml, csv: x => SHOP[x.shop][0] + (x.stageDays != null ? ` (${x.stageDays} วัน)` : ""), sortBy: x => RANK[x.shop] ?? 9 });
const deviceCol = () => ({ k: "device", t: "เครื่อง", wrap: true, html: x => esc(x.device) || `<span class="note">${esc(x.subject || "")}</span>` });
const returnCol = () => ({ k: "returnDue", t: "นัดส่งคืน", type: "date", html: x => x.returnDue ? (x.returnLate ? `<span class="badge t-danger">${esc(ListView.date(x.returnDue))}</span>` : esc(ListView.date(x.returnDue))) : "" });
function btnCol() {
  return { t: "", csv: false, sort: false, html: x => (P.edit ? `<button class="btn sm" data-stage="${esc(x.no)}">สถานะงาน</button> ` : "")
    + `<button class="btn sm" data-cost="${esc(x.no)}">ต้นทุน</button>` };
}
function baseCols(extra) {
  return [qnCol(), { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true }, deviceCol(), stageCol(), ...(extra || []),
    returnCol(), { k: "amount", t: "มูลค่า", type: "money" }, { k: "sale", t: "Sale" }, btnCol()];
}

ListView.tabs("tabs", t => { if (t === "rep") loadReport(); if (t === "war") loadWarranty(); });
const dSet = ListView.dialog("dlgSet"), dN = ListView.dialog("dlgN"), dS = ListView.dialog("dlgS"), dSend = ListView.dialog("dlgSend"), dCost = ListView.dialog("dlgCost"), dA = ListView.dialog("dlgA");
const lateF = x => x.open && x.late;
const lv = ListView($("list"), {
  search: { ph: "QN ลูกค้า เรื่อง เครื่อง S/N", keys: ["no", "cid", "cust", "subject", "po", "device", "tech"] },
  selects: [{ k: "sale", label: "Sale", all: "ทุกคน" }, { k: "st", label: "สถานะใบ", all: "ทุกสถานะ", text: v => (ListView.QST[v] || [v])[0] }],
  dates: { k: "inq", label: "วันที่รับเรื่อง" },
  chips: { k: "shop", label: "สถานะงาน", tones: SHOP, off: ["CANCEL"] },
  quick: [
    { t: "งานเปิด", f: x => x.open }, { t: "ค้างเกินเกณฑ์", f: lateF }, { t: "เลยวันนัดส่งคืน", f: x => x.returnLate },
    { t: "ซ่อมซ้ำในประกัน", f: x => !!x.repeatOf }, { t: "ในแล็บ", f: x => !x.onsite }, { t: "นอกสถานที่", f: x => !!x.onsite },
    { t: "รับเครื่อง", f: x => x.shop === "RECV" }, { t: "รออะไหล่", f: x => x.shop === "PART" },
    { t: "คิวช่าง", f: x => x.open && ["RECV", "CHECK", "FIX", "PART", "DONE"].includes(x.shop) },
    { t: "ค้างไม่มารับ 30 วัน", f: x => x.shop === "DONE" && (x.stageDays || 0) >= 30 },
  ],
  kpis: [
    { l: "ใบซ่อมทั้งหมด", tone: "brand", v: sum, money: true },
    { l: "งานเปิด", tone: "info", f: x => x.open, v: sum, money: true },
    { l: "ค้างเกินเกณฑ์", tone: "danger", f: lateF },
    { l: "รอลูกค้าอนุมัติ", tone: "amber", f: x => x.shop === "QUOTE", v: sum, money: true },
    { l: "ซ่อมเสร็จ รอส่งคืน", tone: "teal", f: x => x.shop === "DONE", v: sum, money: true },
  ],
  cols: [qnCol(), { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true }, deviceCol(),
    { k: "st", t: "สถานะใบ", html: x => ListView.qst(x.st, x.stText), csv: x => x.stText }, stageCol(),
    { k: "tech", t: "ช่าง" }, { k: "inq", t: "รับเรื่อง", type: "date" }, returnCol(),
    { k: "amount", t: "มูลค่า", type: "money" },
    { k: "actualGP", t: "กำไรจริง", type: "money", html: x => x.hasActual ? fmtM(x.actualGP) : "" }, { k: "sale", t: "Sale" }, btnCol()],
  title: "งานซ่อม", unit: "ใบ", sum: "amount", csvName: "Repair", sort: { k: "inq", desc: true },
  actions: [{ t: "+ รับเรื่องซ่อม", cls: "primary", on: () => { $("cid").value = $("cname").value = ""; $("subj").value = "Repair Fee"; $("amt").value = 0; dN.open(); } },
    ...(P.mgr ? [{ t: "ตั้งค่างานซ่อม", on: openSetting }] : [])],
});
const lateLv = ListView($("lateList"), {
  search: { ph: "QN ลูกค้า ช่าง", keys: ["no", "cust", "tech", "device"] },
  chips: { k: "shop", label: "ขั้น", tones: SHOP },
  cols: baseCols([{ k: "stageLimit", t: "เกณฑ์ (วัน)", type: "num" }, { k: "tech", t: "ช่าง" }]),
  title: "ค้างเกินเกณฑ์", unit: "ใบ", sum: "amount", csvName: "Repair_Late", empty: "ไม่มีงานค้างเกินเกณฑ์", sort: { k: "stageDays", desc: true },
});
const recent = ListView($("ovRecent"), {
  cols: [qnCol(), { k: "cust", t: "ลูกค้า", wrap: true }, stageCol(), { k: "place", t: "ที่ซ่อม" }, { k: "inq", t: "รับเรื่อง", type: "date" }, { k: "amount", t: "มูลค่า", type: "money" }],
  title: "ใบล่าสุด", unit: "ใบ", empty: "ยังไม่มีใบซ่อม", csv: false, sort: { k: "inq", desc: true },
});
const hist = ListView($("histList"), {
  search: { ph: "QN ลูกค้า ช่าง", keys: ["no", "cust", "tech", "by", "note"] },
  chips: { k: "shop", label: "สถานะงาน", tones: SHOP },
  cols: [qnCol(), { k: "cust", t: "ลูกค้า", wrap: true }, { k: "shop", t: "สถานะที่บันทึก", type: "badge", tones: SHOP },
    { k: "note", t: "หมายเหตุ", wrap: true }, { k: "tech", t: "ช่าง" }, { k: "by", t: "ผู้บันทึก" }, { k: "at", t: "เมื่อ", type: "date" }],
  title: "ประวัติการเปลี่ยนสถานะ", unit: "ครั้ง", csvName: "Repair_History", empty: "ยังไม่มีการบันทึกสถานะ",
  onRow: x => { const q = rows.find(r => r.no === x.no); if (q) showHist(q); },
});
const lab = ListView($("labList"), { search: { ph: "QN ลูกค้า เรื่อง", keys: ["no", "cid", "cust", "subject", "device"] }, chips: { k: "shop", tones: SHOP, off: ["CANCEL", "BILL"] },
  cols: baseCols(), title: "ซ่อมในแล็บ", unit: "ใบ", sum: "amount", csvName: "Repair_Internal", empty: "ไม่มีใบซ่อมในแล็บ" });
const site = ListView($("siteList"), { search: { ph: "QN ลูกค้า พื้นที่", keys: ["no", "cid", "cust", "onArea"] },
  cols: baseCols([{ k: "onDate", t: "วันออกไซต์", type: "date" }, { k: "onArea", t: "พื้นที่", wrap: true }]),
  title: "ซ่อมนอกสถานที่", unit: "ใบ", sum: "amount", csvName: "Repair_Onsite", empty: "ไม่มีใบที่มีวันหรือพื้นที่ออกไซต์" });
const part = ListView($("partList"), { search: { ph: "QN ลูกค้า", keys: ["no", "cid", "cust"] }, cols: baseCols([{ k: "shopNote", t: "หมายเหตุ", wrap: true }]),
  title: "รออะไหล่ / อยู่ที่ผู้รับเหมา", unit: "ใบ", sum: "amount", csvName: "Repair_Parts", empty: "ไม่มีใบที่รออะไหล่" });
const recv = ListView($("recvList"), { search: { ph: "QN ลูกค้า", keys: ["no", "cid", "cust"] }, chips: { k: "shop", tones: SHOP },
  cols: baseCols([{ k: "shopNote", t: "หมายเหตุ", wrap: true }]),
  title: "รับเครื่องแล้ว รอตรวจ / รออนุมัติ", unit: "ใบ", sum: "amount", csvName: "Repair_Received", empty: "ไม่มีใบที่รอตรวจหรือรออนุมัติ" });
const queue = ListView($("queueList"), { search: { ph: "QN ลูกค้า ช่าง", keys: ["no", "cid", "cust", "tech"] }, chips: { k: "shop", tones: SHOP },
  selects: [{ k: "tech", label: "ช่าง", all: "ทุกคน" }],
  cols: baseCols([{ k: "tech", t: "ช่าง" }]), title: "คิวงานช่าง", unit: "ใบ", sum: "amount", csvName: "Repair_Queue", empty: "ไม่มีงานที่ช่างต้องทำ" });
const sendCols = extra => [qnCol(), { k: "cust", t: "ลูกค้า", wrap: true }, { k: "supplierName", t: "ผู้ขาย" }, { k: "sent", t: "วันที่ส่ง", type: "date" },
  { k: "days", t: "วัน", type: "num" }, { k: "st", t: "สถานะ", type: "badge", tones: SEND }, { k: "cost", t: "ค่าซ่อม", type: "money", html: x => x.cost == null ? `<span class="note">ยังไม่ใส่</span>` : fmtM(x.cost) },
  { k: "note", t: "หมายเหตุ", wrap: true }, extra];
const sendLv = ListView($("sendList"), {
  search: { ph: "QN ผู้ขาย", keys: ["no", "cust", "supplierName"] }, chips: { k: "st", label: "สถานะ", tones: SEND },
  cols: sendCols({ t: "", csv: false, sort: false, html: x => (P.edit && SEND_OPEN(x.st) && x.st !== "READY" ? `<button class="btn sm" data-ready="${x.id}">พร้อมรับคืน</button> ` : "") + (P.edit && SEND_OPEN(x.st) ? `<button class="btn sm ok" data-back="${x.id}">รับคืน</button> <button class="btn sm danger" data-scancel="${x.id}">ยกเลิกงานส่ง</button> ` : "") + `<button class="btn sm" data-cost="${esc(x.no)}">ค่าซ่อม</button>` + (x.po ? `<span class="note">${esc(x.po)}</span>` : "") }),
  title: "ส่งผู้รับเหมา", unit: "งาน", sum: "cost", csvName: "Repair_Send", empty: "ยังไม่มีการส่งผู้รับเหมา",
  actions: P.edit ? [{ t: "+ ส่งผู้รับเหมา", cls: "primary", on: openSend }] : [],
});
const backLv = ListView($("backList"), {
  search: { ph: "QN ผู้ขาย", keys: ["no", "cust", "supplierName"] },
  cols: sendCols({ t: "", csv: false, sort: false, html: x => P.edit ? `<button class="btn sm ok" data-back="${x.id}">รับคืน</button>` : "" }),
  title: "รอรับคืนจากผู้รับเหมา", unit: "งาน", csvName: "Repair_Return", empty: "ไม่มีเครื่องที่อยู่ที่ผู้รับเหมา",
});
const warLv = ListView($("warList"), {
  search: { ph: "QN ลูกค้า เครื่อง S/N", keys: ["no", "cid", "cust", "device", "model", "serial"] },
  selects: [{ k: "sale", label: "Sale", all: "ทุกคน" }],
  chips: { k: "state", label: "สถานะประกัน", tones: WAR },
  quick: [{ t: "หมดประกันแล้ว", f: x => x.state === "EXPIRED" }, { t: "ใกล้หมด 30 วัน", f: x => x.state === "EXPIRING" }],
  cols: [qnCol(), { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true }, deviceCol(),
    { k: "back", t: "ส่งคืน", type: "date" }, { k: "end", t: "หมดประกัน", type: "date" },
    { k: "state", t: "สถานะ", html: warState, csv: x => WAR[x.state] ? WAR[x.state][0] : "", sortBy: x => x.daysLeft ?? 0 },
    { k: "amount", t: "มูลค่าซ่อม", type: "money" }, { k: "sale", t: "Sale" }],
  title: "ประกันงานซ่อม", unit: "ใบ", sum: "amount", csvName: "Repair_Warranty", sort: { k: "end", desc: false },
  empty: "ไม่มีงานซ่อมที่ประกันใกล้หมดหรือหมดอายุใน 12 เดือนที่ผ่านมา",
});

function prep(r) {
  r.onDate = r.onsite ? r.onsite.date || "" : "";
  r.onArea = r.onsite ? r.onsite.area || "" : "";
  r.place = r.onsite ? "นอกสถานที่" : "ในแล็บ";
  r.device = deviceText(r);
  ["shopNote", "shopBy", "shopAt", "tech"].forEach(k => { r[k] = r[k] || ""; });
  return r;
}
function showHist(r) {
  const at = RANK[r.shop] ?? -1;
  $("histTitle").textContent = "ลำดับสถานะ " + r.no + (r.device ? " · " + r.device : "");
  const steps = ORDER.filter(k => k !== "PART" || r.shop === "PART").map(k => {
    const [name, tone] = SHOP[k];
    const i = RANK[k];
    const mark = i < at ? "ผ่านแล้ว" : k === r.shop || (i === at && r.shop !== "PART") ? "อยู่ขั้นนี้" : "ยังไม่ถึง";
    return `<span class="badge t-${i <= at ? tone : "neutral"}">${esc(name)} · ${mark}</span>`;
  }).join("");
  const facts = [r.received && "รับเครื่อง " + ListView.date(r.received), r.back && "ส่งคืน " + ListView.date(r.back), r.tat != null && "เวลาซ่อม " + r.tat + " วัน", r.tech && "ช่าง " + r.tech].filter(Boolean).join(" · ");
  const note = r.shopNote ? `<p class="note">${esc(r.shopNote)}${r.shopBy ? " · " + esc(r.shopBy) : ""}${r.shopAt ? " · " + esc(r.shopAt) : ""}</p>` : "";
  $("histDetail").innerHTML = `<div class="steps">${steps}</div>` + (facts ? `<p>${esc(facts)}</p>` : "") + note;
}
function paintBoard(list) {
  $("board").innerHTML = ORDER.map(k => {
    const [name, tone] = SHOP[k];
    const mine = list.filter(r => r.shop === k).sort((a, b) => (b.stageDays || 0) - (a.stageDays || 0));
    const late = mine.filter(r => r.late).length;
    const body = mine.length
      ? mine.slice(0, 8).map(r => `<tr><td><a href="../quotation/#qn=${encodeURIComponent(r.no)}"><b>${esc(r.no)}</b></a></td><td class="wrap">${esc(r.cust)}</td><td class="r">${r.stageDays == null ? "" : r.late ? `<span class="badge t-danger">${r.stageDays}</span>` : r.stageDays}</td></tr>`).join("")
      : `<tr><td colspan="3" class="note">ไม่มีใบในขั้นนี้</td></tr>`;
    return `<div class="panel"><h3><span class="badge t-${tone}">${esc(name)}</span> ${mine.length}${late ? ` <span class="badge t-danger">เกินเกณฑ์ ${late}</span>` : ""}${limits[k] && k !== "BILL" ? `<span class="age">เกณฑ์ ${limits[k]} วัน</span>` : ""}</h3><div class="gridwrap"><table class="grid"><thead><tr><th>QN</th><th>ลูกค้า</th><th class="r">วัน</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
  }).join("");
}
function paint(list) {
  rows = list.map(prep);
  const open = rows.filter(r => r.open);
  ListView.kpis($("ovK"), [
    { l: "ใบซ่อม", v: rows.length, s: "มูลค่า " + fmtM(sum(rows)) },
    { l: "งานเปิด", v: open.length, s: "ยังไม่ส่งคืน ไม่วางบิล ไม่ยกเลิก", tone: "info" },
    { l: "ค้างเกินเกณฑ์", v: open.filter(r => r.late).length, s: "เทียบเกณฑ์วันของแต่ละขั้น", tone: "danger" },
    { l: "เลยวันนัดส่งคืน", v: rows.filter(r => r.returnLate).length, s: "ยังไม่ส่งคืนลูกค้า", tone: "warning" },
    { l: "ซ่อมซ้ำในประกัน", v: rows.filter(r => r.repeatOf).length, s: `เครื่องเดิมกลับมาภายใน ${limits.warranty || 90} วัน`, tone: "violet" },
  ]);
  $("asof").textContent = rows.length + " ใบ · เปิดอยู่ " + open.length + " · ค้างเกินเกณฑ์ " + open.filter(r => r.late).length;
  lv.set(rows);
  lateLv.set(open.filter(r => r.late));
  recent.set(rows.slice(0, 8));
  paintBoard(rows);
  queue.set(rows.filter(r => ["RECV", "CHECK", "FIX", "PART", "DONE"].includes(r.shop)));
  lab.set(rows.filter(r => !r.onsite));
  site.set(rows.filter(r => r.onsite));
  part.set(rows.filter(r => r.shop === "PART"));
  recv.set(rows.filter(r => ["RECV", "CHECK", "QUOTE"].includes(r.shop)));
  const shown = rows.find(r => r.recorded);
  if (shown) showHist(shown);
  renderToday(rows);
}
function renderToday(list) {
  const quote = list.filter(x => x.shop === "QUOTE");
  const done = list.filter(x => x.shop === "DONE");
  const row = x => `<tr><td><b>${esc(x.no)}</b></td><td class="wrap">${esc(x.cust)}</td><td>${stageHtml(x)}</td><td>${esc(x.tech || "")}</td></tr>`;
  ListView.kpis($("todayK"), [
    { l: "รออนุมัติราคา", v: quote.length, tone: "amber" },
    { l: "ซ่อมเสร็จรอรับ", v: done.length, tone: "teal" },
    { l: "ค้างไม่มารับ 30 วัน", v: done.filter(x => (x.stageDays || 0) >= 30).length, tone: "danger" },
    { l: "ค้างเกินเกณฑ์", v: list.filter(x => x.open && x.late).length, tone: "warning" },
  ]);
  $("todayQuote").innerHTML = `<table class="grid"><tbody>${quote.slice(0, 12).map(row).join("") || `<tr><td class="note">ไม่มีใบที่รออนุมัติ</td></tr>`}</tbody></table>`;
  $("todayDone").innerHTML = `<table class="grid"><tbody>${done.slice(0, 12).map(row).join("") || `<tr><td class="note">ไม่มีเครื่องที่ซ่อมเสร็จแล้วยังไม่รับ</td></tr>`}</tbody></table>`;
}

/* ---------- สถานะงาน ---------- */
function stageHint() {
  const x = rows.find(r => r.no === $("qn").dataset.no);
  const st = $("stage").value;
  const msgs = [];
  if (x && NEED_OK.includes(st) && !x.approved) msgs.push("ลูกค้ายังไม่อนุมัติราคา (ยังไม่ได้ PO / รับงาน) บันทึกขั้นนี้ไม่ได้");
  if (x && ["LOST", "CANCELLED"].includes(x.st) && st !== "BACK") msgs.push("ใบนี้แพ้งาน / ยกเลิกแล้ว บันทึกได้เฉพาะส่งคืน");
  if (x && x.recorded && (RANK[st] ?? 0) < (RANK[x.shop] ?? 0)) msgs.push("ถอยสถานะ ต้องใส่เหตุผลในหมายเหตุ");
  if (NEED_TECH.includes(st)) msgs.push("ขั้นนี้ต้องมีชื่อช่าง");
  if (x && (RANK[st] ?? 0) > (RANK[x.shop] ?? 0) + 1) msgs.push("ข้ามขั้นไม่ได้");
  if (st === "RECV" && !$("sSerial").value && !$("sCalid").value) msgs.push("ต้องมี S/N หรือ Cal. ID");
  if (st === "BACK" && x && x.openSend) msgs.push("ยังมีเครื่องอยู่ที่ผู้รับเหมา");
  if (st === "BILL") msgs.push("วางบิลได้เมื่อออก Invoice แล้ว");
  if (x && x.repeatOf && ["QUOTE", "FIX", "PART", "DONE"].includes(st) && !$("sWar").value && !x.warranty) msgs.push("ซ่อมซ้ำต้องเลือกซ่อมฟรีหรือคิดเงิน");
  $("stHint").textContent = msgs.join(" · ");
}
function fileData(input) {
  const f = input.files && input.files[0];
  if (!f) return null;
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(new Error("อ่านรูปไม่ได้"));
    r.readAsDataURL(f);
  });
}
function openStage(no) {
  const x = rows.find(r => r.no === no);
  if (!x) return;
  $("qn").value = x.no + " · " + x.cust;
  $("qn").dataset.no = x.no;
  const next = { NONE: "RECV", RECV: "CHECK", CHECK: "QUOTE", QUOTE: "FIX", CANCEL: "BACK" }[x.shop];
  $("stage").value = next && (next !== "FIX" || x.approved) ? next : (SHOP[x.shop] && x.shop !== "NONE" && x.shop !== "CANCEL" ? x.shop : "RECV");
  $("tech").value = x.tech || "";
  $("note").value = "";
  $("sModel").value = x.model || ""; $("sSerial").value = x.serial || ""; $("sCalid").value = x.calid || ""; $("sReturn").value = x.returnDue || "";
  $("sReceived").value = x.received || "";
  $("sSymptom").value = x.symptom || ""; $("sAcc").value = x.accessories || ""; $("sCond").value = x.condition || "";
  $("sSender").value = x.sender || ""; $("sPhotoNote").value = x.photoNote || ""; $("sWar").value = x.warranty || ""; $("sWarWhy").value = x.warrantyReason || "";
  $("sPhoto").value = ""; $("sSign").value = "";
  $("bTech").href = "tech.html?no=" + encodeURIComponent(x.no);
  $("sNow").textContent = (x.recorded ? `ตอนนี้ : ${SHOP[x.shop][0]}${x.stageDays != null ? " " + x.stageDays + " วัน" : ""}${x.shopNote ? " · " + x.shopNote : ""}` : "ยังไม่เคยบันทึกสถานะงาน")
    + (x.storageCharge ? (x.storageBilledInv
      ? ` · ค่าฝากเครื่อง ${fmtM(x.storageCharge)} (${x.storageMonths} รอบ 30 วัน) เรียกเก็บแล้วในใบ ${x.storageBilledInv}`
      : ` · ค่าฝากเครื่องต้องเรียกเก็บเพิ่ม ${fmtM(x.storageCharge)} (${x.storageMonths} รอบ 30 วัน) บัญชีติดตามที่หน้า ค่าฝากเครื่องรอเรียกเก็บ`) : "");
  $("sInst").textContent = "กำลังหาประวัติเครื่อง…";
  stageHint();
  dS.err("");
  dS.open();
  get("/api/repair/instrument?no=" + encodeURIComponent(x.no)).then(j => {
    $("sInst").textContent = (j.rows || []).length ? "ทะเบียนเครื่องมือ: " + j.rows.map(r => [r.calid, r.model, r.serial, r.cert].filter(Boolean).join(" ")).join(" · ") : "ไม่พบเครื่องนี้ในทะเบียนสอบเทียบ";
  }).catch(() => { $("sInst").textContent = ""; });
}
$("stage").onchange = stageHint;
$("bStage").onclick = async () => {
  try {
    const no = $("qn").dataset.no;
    const body = { no, stage: $("stage").value, note: $("note").value, tech: $("tech").value,
      model: $("sModel").value, serial: $("sSerial").value, calid: $("sCalid").value, returnDue: $("sReturn").value, received: $("sReceived").value,
      symptom: $("sSymptom").value, accessories: $("sAcc").value, condition: $("sCond").value, photoNote: $("sPhotoNote").value, sender: $("sSender").value };
    if ($("sWar").value) { body.warranty = $("sWar").value; body.warrantyReason = $("sWarWhy").value; }
    await post("/api/repair/stage", body);
    /* แนบรูปหลังบันทึกขั้นงาน (ต้องรับเครื่องแล้ว) รูปใหม่ไม่ทับรูปเดิม */
    for (const [input, kind] of [[$("sPhoto"), "photo"], [$("sSign"), "sign"]]) {
      const data = await fileData(input);
      if (data) await post("/api/repair/photo", { no, kind, data });
    }
    dS.close(); await load();
  } catch (e) { dS.err(e.message); }
};
$("bAssessOpen").onclick = () => { $("aFound").value = ""; $("aLabor").value = "0"; $("aFee").value = "0"; dA.err(""); dA.open(); };
$("bAssess").onclick = async () => {
  try {
    const x = rows.find(r => r.no === $("qn").dataset.no);
    await post("/api/repair/assess", { no: $("qn").dataset.no, kind: $("aKind").value, found: $("aFound").value, labor: $("aLabor").value, fee: $("aFee").value, warranty: $("sWar").value, warrantyReason: $("sWarWhy").value });
    dA.close(); dS.close(); await load();
    if (x) openStage(x.no);
  } catch (e) { dA.err(e.message); }
};
$("bCal").onclick = async () => {
  try {
    const j = await post("/api/repair/cal-quote", { no: $("qn").dataset.no });
    location.href = "../quotation/#qn=" + encodeURIComponent(j.no);
  } catch (e) { dS.err(e.message); }
};
$("bStore").onclick = async () => {
  try {
    const no = $("qn").dataset.no;
    await post("/api/repair/storage", { no });
    await load(); openStage(no);
  } catch (e) { dS.err(e.message); }
};

/* ---------- ต้นทุนจริง ---------- */
async function openCost(no) {
  curCost = no;
  $("cTitle").textContent = "ต้นทุนจริง " + no;
  $("cBody").innerHTML = `<p class="note">กำลังโหลด…</p>`;
  $("cAdd").hidden = !P.edit;
  ["pDesc", "pQty", "pUnit"].forEach(id => { $(id).value = id === "pQty" ? "1" : ""; });
  dCost.err("");
  dCost.open();
  try { drawCost(await get("/api/repair/costs?no=" + encodeURIComponent(no))); }
  catch (e) { dCost.err(e.message); }
}
function histText(h) {
  let old;
  try { old = Object.entries(JSON.parse(h.old || "{}")).map(([k, v]) => k + " " + (v ?? "-")).join(" · "); } catch (_) { old = h.old || ""; }
  return old;
}
function drawCost(c) {
  const j = c.job;
  curJob = j;
  $("pHours").value = j.hours ?? "";
  const live = c.sends.filter(s => s.st !== "CANCEL");
  const partSum = c.parts.reduce((a, p) => a + p.amount, 0), sendSum = live.reduce((a, s) => a + (s.cost || 0), 0);
  const cost = partSum + sendSum + (j.laborCost || 0);
  const income = j.amount + (j.storageCharge || 0);
  const histRows = (c.hist || []).map(h => `<tr><td>${esc(h.at)}</td><td>${esc(HIST[h.action] || h.action)}${h.tbl === "SEND" ? " #" + esc(h.row) : ""}</td><td class="wrap">${esc(histText(h))}</td><td class="wrap">${esc(h.reason || "")}</td><td>${esc(h.by || "")}</td></tr>`).join("");
  $("cBody").innerHTML = `<p class="hint"><b>${esc(j.cust || "")}</b> · ${esc(deviceText(j) || j.subject || "")} · ราคาเสนอ <b>${fmtM(j.amount)}</b>${j.storageCharge ? ` · ค่าฝากเครื่องต้องเรียกเก็บเพิ่ม <b>${fmtM(j.storageCharge)}</b>` : ""} · ${j.hasActual ? `ต้นทุนจริง <b>${fmtM(cost)}</b> · กำไร <b>${fmtM(income - cost)}</b>${income ? ` (${Math.round((income - cost) / income * 100)}%)` : ""}` : "ยังไม่บันทึกต้นทุนจริง"}</p>
    <h3>ค่าผู้รับเหมา</h3><table class="grid"><thead><tr><th>ผู้ขาย</th><th>ส่ง</th><th>สถานะ</th><th class="r">ค่าซ่อม</th><th></th></tr></thead><tbody>${c.sends.map(s => `<tr><td>${esc(s.supplierName)}</td><td>${esc(ListView.date(s.sent))}</td><td>${badge(SEND, s.st)}</td><td class="r">${P.edit && s.st !== "CANCEL" ? `<input type="number" min="0" step="0.01" data-scost="${s.id}" data-sst="${esc(s.st)}" value="${s.cost ?? ""}" style="width:120px">` : (s.cost == null ? "" : fmtM(s.cost))}</td><td>${P.edit && s.st !== "CANCEL" ? `<button class="btn sm" data-ssave="${s.id}">บันทึก</button>` : ""}${P.edit && SEND_OPEN(s.st) ? ` <button class="btn sm danger" data-scancel="${s.id}">ยกเลิก</button>` : ""}</td></tr>`).join("") || `<tr><td class="note" colspan="5">ไม่ได้ส่งผู้รับเหมา</td></tr>`}</tbody></table>
    <h3>อะไหล่ / ค่าใช้จ่ายอื่น</h3><table class="grid"><thead><tr><th>รายการ</th><th class="r">จำนวน</th><th class="r">ต่อหน่วย</th><th class="r">รวม</th><th>ผู้บันทึก</th><th></th></tr></thead><tbody>${c.parts.map(p => `<tr><td>${esc(p.desc)}</td><td class="r">${p.qty}</td><td class="r">${fmtM(p.unit)}</td><td class="r">${fmtM(p.amount)}</td><td>${esc(p.by || "")} ${esc(ListView.date(p.at))}</td><td>${P.edit ? `<button class="btn sm" data-pdel="${p.id}">ยกเลิก</button>` : ""}</td></tr>`).join("") || `<tr><td class="note" colspan="6">ยังไม่มีรายการ</td></tr>`}</tbody></table>
    ${histRows ? `<h3>ประวัติการแก้</h3><table class="grid"><thead><tr><th>เมื่อ</th><th>รายการ</th><th>ค่าเดิม</th><th>เหตุผล</th><th>ผู้แก้</th></tr></thead><tbody>${histRows}</tbody></table>` : ""}`;
}
async function cancelSend(id) {
  const reason = prompt("เหตุผลที่ยกเลิกงานส่งผู้รับเหมา (ใบสั่งร่างที่ระบบเปิดให้จะถูกยกเลิกด้วย)");
  if (!reason) return false;
  await post("/api/repair/send-cancel", { id: +id, reason });
  return true;
}
$("cBody").addEventListener("click", async e => {
  const del = e.target.closest("[data-pdel]"), save = e.target.closest("[data-ssave]"), cancel = e.target.closest("[data-scancel]");
  try {
    if (del) {
      const reason = prompt("เหตุผลที่ยกเลิกรายการนี้");
      if (!reason) return;
      await post("/api/repair/part-delete", { id: +del.dataset.pdel, reason });
    }
    else if (save) {
      const inp = $("cBody").querySelector(`[data-scost="${save.dataset.ssave}"]`);
      await post("/api/repair/send-status", { id: +save.dataset.ssave, status: inp.dataset.sst, cost: inp.value });
    }
    else if (cancel) { if (!(await cancelSend(cancel.dataset.scancel))) return; }
    else return;
    drawCost(await get("/api/repair/costs?no=" + encodeURIComponent(curCost)));
    load();
  } catch (err) { dCost.err(err.message); }
});
$("bHours").onclick = async () => {
  try {
    const v = $("pHours").value;
    let reason = "";
    if (curJob && curJob.hours != null && +v !== curJob.hours) reason = prompt("เหตุผลที่แก้ชั่วโมงช่าง (เก็บค่าเดิมในประวัติ)") || "";
    await post("/api/repair/hours", { no: curCost, hours: v, reason });
    drawCost(await get("/api/repair/costs?no=" + encodeURIComponent(curCost)));
    load();
  } catch (e) { dCost.err(e.message); }
};
$("bPart").onclick = async () => {
  try {
    await post("/api/repair/part", { no: curCost, desc: $("pDesc").value, qty: $("pQty").value, unit: $("pUnit").value, product: $("pProduct").value });
    $("pDesc").value = ""; $("pUnit").value = ""; $("pQty").value = "1"; dCost.err("");
    drawCost(await get("/api/repair/costs?no=" + encodeURIComponent(curCost)));
    load();
  } catch (e) { dCost.err(e.message); }
};

/* ---------- ผู้รับเหมา ---------- */
function openSend() {
  const busy = new Set((sendLv.all() || []).filter(s => SEND_OPEN(s.st)).map(s => s.no));
  const choices = rows.filter(r => r.approved && ["FIX", "PART"].includes(r.shop) && !busy.has(r.no));
  $("sendQn").innerHTML = choices.map(r => `<option value="${esc(r.no)}">${esc(r.no)} ${esc(r.cust)}</option>`).join("");
  $("sendHint").textContent = choices.length ? "" : "ไม่มีใบที่ส่งได้ : ต้องได้ PO แล้วและอยู่ขั้นกำลังซ่อมหรือรออะไหล่";
  $("sendDate").value = today; $("sendNote").value = ""; $("sendCost").value = ""; $("sendPo").value = "";
  dSend.err("");
  dSend.open();
}
async function runSend(id, status) {
  try { await post("/api/repair/send-status", { id: +id, status }); await load(); }
  catch (e) { alert(e.message); }
}
$("bSend").onclick = async () => {
  try {
    await post("/api/repair/send", { no: $("sendQn").value, supplier: $("sendSup").value, date: $("sendDate").value, note: $("sendNote").value, cost: $("sendCost").value, po: $("sendPo").value });
    dSend.close(); await load();
  } catch (e) { dSend.err(e.message); }
};

/* ---------- รายงานเวลาซ่อม ---------- */
async function loadReport() {
  try {
    const j = await get("/api/repair/report");
    const done = j.months.reduce((a, m) => a + m.n, 0);
    const avg = done ? j.months.reduce((a, m) => a + m.avgTat * m.n, 0) / done : null;
    ListView.kpis($("repK"), [
      { l: "ส่งคืนใน 12 เดือน", v: done, s: "ใบ", tone: "brand" },
      { l: "เวลาซ่อมเฉลี่ย", v: avg == null ? "-" : avg.toFixed(1) + " วัน", s: "รับเครื่องถึงส่งคืน", tone: "info" },
      { l: "ซ่อมซ้ำในประกัน", v: j.months.reduce((a, m) => a + m.repeat, 0), s: `ภายใน ${j.limits.warranty} วันหลังส่งคืน`, tone: "danger" },
      { l: "งานเปิดค้างเกินเกณฑ์", v: j.techs.reduce((a, t) => a + t.late, 0), s: "ทุกช่าง", tone: "warning" },
    ]);
    const max = Math.max(1, ...j.months.map(m => m.avgTat || 0));
    $("repBars").innerHTML = j.months.length ? j.months.map(m => `<div class="bar" title="${esc(m.month)} · ${m.n} ใบ · เฉลี่ย ${m.avgTat} วัน · นานสุด ${m.maxTat} วัน"><div class="v">${m.avgTat}</div><div class="col" style="height:${Math.round((m.avgTat || 0) / max * 100)}%"></div><div class="m">${esc(m.month.slice(5))}/${esc(m.month.slice(2, 4))}</div><div class="m">${m.n} ใบ</div></div>`).join("") : `<p class="note">ยังไม่มีงานที่ส่งคืนใน 12 เดือน</p>`;
    $("repMonth").innerHTML = `<thead><tr><th>เดือน</th><th class="r">ใบ</th><th class="r">เฉลี่ย (วัน)</th><th class="r">นานสุด</th><th class="r">ซ่อมซ้ำ</th><th class="r">ยอด</th><th class="r">ต้นทุนจริง</th></tr></thead><tbody>${j.months.map(m => `<tr><td>${esc(m.month)}</td><td class="r">${m.n}</td><td class="r">${m.avgTat}</td><td class="r">${m.maxTat}</td><td class="r">${m.repeat}</td><td class="r">${fmtM(m.sales)}</td><td class="r">${fmtM(m.cost)}</td></tr>`).join("") || `<tr><td class="note" colspan="7">ไม่มีรายการ</td></tr>`}</tbody>`;
    $("repModel").innerHTML = `<thead><tr><th>รุ่น</th><th class="r">เข้าซ่อม</th><th class="r">ซ่อมซ้ำ</th><th class="r">ยังเปิด</th><th class="r">เวลาซ่อมเฉลี่ย</th><th class="r">ต้นทุนเฉลี่ย</th><th class="r">ฟรีในประกัน</th><th>อาการล่าสุด</th></tr></thead><tbody>${(j.models || []).map(m => `<tr><td><b>${esc(m.model)}</b></td><td class="r">${m.n}</td><td class="r">${m.repeat ? `<span class="badge t-danger">${m.repeat}</span>` : 0}</td><td class="r">${m.open}</td><td class="r">${m.avgTat ?? ""}</td><td class="r">${m.avgCost == null ? "" : fmtM(m.avgCost)}</td><td class="r">${m.free}</td><td class="wrap">${esc(m.symptom)}</td></tr>`).join("") || `<tr><td class="note" colspan="8">ไม่มีรายการ</td></tr>`}</tbody>`;
    $("repTech").innerHTML = `<thead><tr><th>ช่าง</th><th class="r">ส่งคืน 12 ด.</th><th class="r">เฉลี่ย (วัน)</th><th class="r">งานเปิด</th><th class="r">ค้างเกินเกณฑ์</th><th class="r">ซ่อมซ้ำ</th><th class="r">ฟรีในประกัน</th><th class="r">คิดเงิน</th></tr></thead><tbody>${j.techs.map(t => `<tr><td>${esc(t.tech)}</td><td class="r">${t.done}</td><td class="r">${t.avgTat ?? ""}</td><td class="r">${t.open}</td><td class="r">${t.late ? `<span class="badge t-danger">${t.late}</span>` : 0}</td><td class="r">${t.repeat}</td><td class="r">${t.free || 0}</td><td class="r">${t.charge || 0}</td></tr>`).join("") || `<tr><td class="note" colspan="8">ไม่มีรายการ</td></tr>`}</tbody>`;
    $("repErr").textContent = "";
  } catch (e) { $("repErr").textContent = e.message; }
}

/* ---------- ประกันงานซ่อม ---------- */
async function loadWarranty() {
  try {
    const j = await get("/api/repair/warranty");
    const rows = (j.rows || []).map(r => { r.device = deviceText(r); return r; });
    ListView.kpis($("warK"), [
      { l: "หมดประกันแล้ว", v: j.expired, s: "เกินระยะประกันซ่อมซ้ำ", tone: "danger" },
      { l: "ใกล้หมด 30 วัน", v: j.expiring, s: "เตือนก่อนหมดประกัน", tone: "warning" },
      { l: "ระยะประกัน", v: (limits.warranty || 90) + " วัน", s: "นับจากวันส่งคืนเครื่อง", tone: "info" },
    ]);
    warLv.set(rows);
  } catch (e) { ListView.kpis($("warK"), [{ l: "โหลดไม่ได้", v: e.message, tone: "danger" }]); warLv.set([]); }
}

let suppliers = [];
async function load() {
  const [data, logs, sent, set] = await Promise.all([get("/api/repair/requests"), get("/api/repair/stage-log"), get("/api/repair/sends"), get("/api/repair/settings")]);
  limits = set.limits || {};
  if (P.edit && !suppliers.length) {
    const sup = await get("/api/procurement/suppliers").catch(() => ({ rows: [] }));
    suppliers = sup.rows || [];
    $("sendSup").innerHTML = suppliers.map(s => `<option value="${esc(s.code)}">${esc(s.code)} ${esc(s.name)}</option>`).join("");
  }
  if (P.edit && !$("pProduct").dataset.ready) {
    const [tech, prod] = await Promise.all([get("/api/repair/techs").catch(() => ({ rows: [] })), get("/api/repair/products").catch(() => ({ rows: [] }))]);
    $("techList").innerHTML = (tech.rows || []).map(n => `<option value="${esc(n)}"></option>`).join("");
    $("pProduct").insertAdjacentHTML("beforeend", (prod.rows || []).map(p => `<option value="${p.id}">${esc(p.sku)} ${esc(p.name)} คงเหลือ ${p.onHand}</option>`).join(""));
    $("pProduct").dataset.ready = "1";
  }
  paint(data.rows || []);
  hist.set(logs.rows || []);
  sendLv.set(sent.rows || []);
  backLv.set((sent.rows || []).filter(s => SEND_OPEN(s.st)));
}
document.addEventListener("click", e => {
  const b = e.target.closest("button[data-stage],button[data-cost],button[data-ready],button[data-back],button[data-scancel]");
  if (b && b.dataset.scancel && b.closest("#cBody")) return;
  if (!b) return;
  e.preventDefault();
  if (b.dataset.stage) openStage(b.dataset.stage);
  else if (b.dataset.cost) openCost(b.dataset.cost);
  else if (b.dataset.ready) runSend(b.dataset.ready, "READY");
  else if (b.dataset.back) runSend(b.dataset.back, "BACK");
  else if (b.dataset.scancel) cancelSend(b.dataset.scancel).then(done => done && load()).catch(err => alert(err.message));
});

/* ---------- ตั้งค่างานซ่อม (ผู้จัดการ) ---------- */
const SET_KEYS = ["RECV", "CHECK", "QUOTE", "FIX", "PART", "DONE", "BACK", "warranty", "laborRate", "storageFee"];
function openSetting() {
  SET_KEYS.forEach(k => { $("g" + k).value = limits[k] ?? ""; });
  $("gWhy").value = "";
  dSet.err("");
  dSet.open();
}
$("bSet").onclick = async () => {
  try {
    const body = { reason: $("gWhy").value };
    SET_KEYS.forEach(k => { body[k] = $("g" + k).value; });
    const j = await post("/api/repair/settings", body);
    limits = j.limits || limits;
    dSet.close(); await load();
  } catch (e) { dSet.err(e.message); }
};
$("bNew").onclick = async () => {
  try {
    await post("/api/quotation/save", { custId: $("cid").value, custName: $("cname").value, type: "Repair", subject: $("subj").value, amount: +$("amt").value || 0, sale: U.saleName || U.name, st: "DRAFT" });
    dN.close(); await load();
  } catch (e) { dN.err(e.message); }
};
try {
  await load();
  const cid = new URLSearchParams(location.search).get("cid");
  const box = cid && $("list").querySelector('[data-lv="q"]');
  if (box) { box.value = cid; box.dispatchEvent(new Event("input", { bubbles: true })); }
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
