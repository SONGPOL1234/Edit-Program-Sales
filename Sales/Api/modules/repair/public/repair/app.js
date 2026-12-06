(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, fmtM = ListView.money;
const SHOP = { NONE: ["ยังไม่รับเครื่อง", "neutral"], RECV: ["รับเครื่อง", "info"], PART: ["รออะไหล่", "warning"], DONE: ["ซ่อมเสร็จ", "teal"], BACK: ["ส่งคืน", "success"], BILL: ["วางบิล", "violet"] };
const ORDER = ["NONE", "RECV", "PART", "DONE", "BACK", "BILL"];
$("stage").innerHTML = Object.entries(SHOP).filter(([k]) => k !== "NONE").map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join("");
const today = new Date().toISOString().slice(0, 10);
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
let rows = [];

async function post(url, body) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || "บันทึกไม่ได้");
  return j;
}
function qnCol() {
  return { k: "no", t: "QN", html: x => `<a href="../quotation/#qn=${encodeURIComponent(x.no)}"><b>${esc(x.no)}</b></a>` };
}
function stageBtn() {
  return { t: "", csv: false, sort: false, html: x => `<button class="btn sm" data-stage="${esc(x.no)}">สถานะงาน</button>` };
}
function baseCols(extra) {
  return [qnCol(),
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true },
    { k: "subject", t: "เรื่อง", wrap: true },
    { k: "shop", t: "สถานะงาน", type: "badge", tones: SHOP },
    ...(extra || []),
    { k: "due", t: "กำหนด", type: "date" }, { k: "amount", t: "มูลค่า", type: "money" }, { k: "sale", t: "Sale" }, stageBtn()];
}

ListView.tabs("tabs");
const dN = ListView.dialog("dlgN"), dS = ListView.dialog("dlgS");
const lv = ListView($("list"), {
  search: { ph: "QN ลูกค้า เรื่อง", keys: ["no", "cid", "cust", "subject", "po"] },
  selects: [{ k: "sale", label: "Sale", all: "ทุกคน" }, { k: "st", label: "สถานะใบ", all: "ทุกสถานะ", text: v => (ListView.QST[v] || [v])[0] }],
  dates: { k: "inq", label: "วันที่รับเรื่อง" },
  chips: { k: "shop", label: "สถานะงาน", tones: SHOP },
  quick: [{ t: "ใบร่าง", f: x => x.st === "DRAFT" }, { t: "เลยกำหนด", f: x => x.due && x.due < today && !["BACK", "BILL"].includes(x.shop) }, { t: "ในแล็บ", f: x => !x.onsite }, { t: "นอกสถานที่", f: x => !!x.onsite }],
  kpis: [
    { l: "ใบซ่อมทั้งหมด", tone: "brand", v: sum, money: true },
    { l: "ยังไม่รับเครื่อง", tone: "neutral", f: x => x.shop === "NONE", v: sum, money: true },
    { l: "กำลังซ่อม / รออะไหล่", tone: "warning", f: x => x.shop === "RECV" || x.shop === "PART", v: sum, money: true },
    { l: "ซ่อมเสร็จ รอส่งคืน", tone: "teal", f: x => x.shop === "DONE", v: sum, money: true },
    { l: "ส่งคืน / วางบิล", tone: "success", f: x => x.shop === "BACK" || x.shop === "BILL", v: sum, money: true },
  ],
  cols: [qnCol(),
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true }, { k: "subject", t: "เรื่อง", wrap: true },
    { k: "st", t: "สถานะใบ", html: x => ListView.qst(x.st, x.stText), csv: x => x.stText },
    { k: "shop", t: "สถานะงาน", type: "badge", tones: SHOP }, { k: "place", t: "ที่ซ่อม" },
    { k: "inq", t: "รับเรื่อง", type: "date" }, { k: "due", t: "กำหนด", type: "date" },
    { k: "amount", t: "มูลค่า", type: "money" }, { k: "sale", t: "Sale" }, stageBtn()],
  title: "งานซ่อม", unit: "ใบ", sum: "amount", csvName: "Repair", sort: { k: "inq", desc: true },
  actions: [{ t: "+ รับเรื่องซ่อม", cls: "primary", on: () => { $("cid").value = $("cname").value = ""; $("subj").value = "Repair Fee"; $("amt").value = 0; dN.open(); } }],
  onRow: x => { location.href = "../quotation/#qn=" + encodeURIComponent(x.no); },
});
const recent = ListView($("ovRecent"), {
  cols: [qnCol(), { k: "cust", t: "ลูกค้า", wrap: true }, { k: "shop", t: "สถานะงาน", type: "badge", tones: SHOP }, { k: "place", t: "ที่ซ่อม" }, { k: "inq", t: "รับเรื่อง", type: "date" }, { k: "amount", t: "มูลค่า", type: "money" }],
  title: "ใบล่าสุด", unit: "ใบ", empty: "ยังไม่มีใบซ่อม", csv: false, sort: { k: "inq", desc: true },
});
const SEND = { WAIT: ["รอส่ง", "warning"], SENT: ["อยู่ที่ผู้รับเหมา", "info"], REPAIR: ["กำลังซ่อม", "amber"], READY: ["พร้อมรับคืน", "teal"], BACK: ["รับคืนแล้ว", "success"] };
const hist = ListView($("histList"), {
  search: { ph: "QN ลูกค้า ช่าง", keys: ["no", "cust", "tech", "by"] },
  chips: { k: "shop", label: "สถานะงาน", tones: SHOP },
  cols: [qnCol(), { k: "cust", t: "ลูกค้า", wrap: true }, { k: "shop", t: "สถานะที่บันทึก", type: "badge", tones: SHOP },
    { k: "note", t: "หมายเหตุ", wrap: true }, { k: "tech", t: "ช่าง" }, { k: "by", t: "ผู้บันทึก" }, { k: "at", t: "เมื่อ", type: "date" }],
  title: "ประวัติการเปลี่ยนสถานะ", unit: "ครั้ง", csvName: "Repair_History", empty: "ยังไม่มีการบันทึกสถานะ",
  onRow: x => { const q = rows.find(r => r.no === x.no); if (q) showHist(q); },
});
const lab = ListView($("labList"), {
  search: { ph: "QN ลูกค้า เรื่อง", keys: ["no", "cid", "cust", "subject"] },
  chips: { k: "shop", tones: SHOP },
  cols: baseCols(),
  title: "ซ่อมในแล็บ", unit: "ใบ", sum: "amount", csvName: "Repair_Internal", empty: "ไม่มีใบซ่อมในแล็บ",
});
const site = ListView($("siteList"), {
  search: { ph: "QN ลูกค้า พื้นที่", keys: ["no", "cid", "cust", "onArea"] },
  cols: baseCols([{ k: "onDate", t: "วันออกไซต์", type: "date" }, { k: "onArea", t: "พื้นที่", wrap: true }]),
  title: "ซ่อมนอกสถานที่", unit: "ใบ", sum: "amount", csvName: "Repair_Onsite", empty: "ไม่มีใบที่มีวันหรือพื้นที่ออกไซต์",
});
const part = ListView($("partList"), {
  search: { ph: "QN ลูกค้า", keys: ["no", "cid", "cust"] },
  cols: baseCols([{ k: "shopNote", t: "หมายเหตุ", wrap: true }]),
  title: "รออะไหล่", unit: "ใบ", sum: "amount", csvName: "Repair_Parts", empty: "ไม่มีใบที่รออะไหล่",
});
const recv = ListView($("recvList"), {
  search: { ph: "QN ลูกค้า", keys: ["no", "cid", "cust"] },
  cols: baseCols([{ k: "shopNote", t: "หมายเหตุ", wrap: true }]),
  title: "รับเครื่องแล้ว", unit: "ใบ", sum: "amount", csvName: "Repair_Received", empty: "ไม่มีใบที่รับเครื่องแล้ว",
});
const queue = ListView($("queueList"), {
  search: { ph: "QN ลูกค้า ช่าง", keys: ["no", "cid", "cust", "tech"] },
  chips: { k: "shop", tones: SHOP },
  cols: baseCols([{ k: "tech", t: "ช่าง" }]),
  title: "คิวงานช่าง", unit: "ใบ", sum: "amount", csvName: "Repair_Queue", empty: "ไม่มีงานที่ช่างต้องทำ",
});
const sendLv = ListView($("sendList"), {
  search: { ph: "QN ผู้ขาย", keys: ["no", "cust", "supplierName"] },
  chips: { k: "st", label: "สถานะ", tones: SEND },
  cols: [qnCol(), { k: "cust", t: "ลูกค้า", wrap: true }, { k: "supplierName", t: "ผู้ขาย" }, { k: "sent", t: "วันที่ส่ง", type: "date" },
    { k: "st", t: "สถานะ", type: "badge", tones: SEND }, { k: "note", t: "หมายเหตุ", wrap: true },
    { t: "", csv: false, sort: false, html: x => x.st === "BACK" ? "" : `<button class="btn sm" data-ready="${x.id}">พร้อมรับคืน</button>` }],
  title: "ส่งผู้รับเหมา", unit: "งาน", csvName: "Repair_Send", empty: "ยังไม่มีการส่งผู้รับเหมา",
  actions: [{ t: "+ ส่งผู้รับเหมา", cls: "primary", on: openSend }],
});
const backLv = ListView($("backList"), {
  search: { ph: "QN ผู้ขาย", keys: ["no", "cust", "supplierName"] },
  cols: [qnCol(), { k: "cust", t: "ลูกค้า", wrap: true }, { k: "supplierName", t: "ผู้ขาย" }, { k: "sent", t: "วันที่ส่ง", type: "date" },
    { k: "st", t: "สถานะ", type: "badge", tones: SEND }, { k: "note", t: "หมายเหตุ", wrap: true },
    { t: "", csv: false, sort: false, html: x => `<button class="btn sm ok" data-back="${x.id}">รับคืน</button>` }],
  title: "รอรับคืนจากผู้รับเหมา", unit: "งาน", csvName: "Repair_Return", empty: "ไม่มีเครื่องที่อยู่ที่ผู้รับเหมา",
});
const dSend = ListView.dialog("dlgSend");

function prep(r) {
  if (!r.shop) r.shop = "NONE";
  r.onDate = r.onsite ? r.onsite.date || "" : "";
  r.onArea = r.onsite ? r.onsite.area || "" : "";
  r.place = r.onsite ? "นอกสถานที่" : "ในแล็บ";
  r.shopNote = r.shopNote || "";
  r.shopBy = r.shopBy || "";
  r.shopAt = r.shopAt || "";
  r.tech = r.tech || "";
  return r;
}
function showHist(r) {
  const at = ORDER.indexOf(r.shop);
  $("histTitle").textContent = "ลำดับสถานะ " + r.no;
  const steps = ORDER.map((k, i) => {
    const [name, tone] = SHOP[k];
    const mark = i < at ? "ผ่านแล้ว" : i === at ? "อยู่ขั้นนี้" : "ยังไม่ถึง";
    return `<span class="badge t-${i <= at ? tone : "neutral"}">${esc(name)} · ${mark}</span>`;
  }).join("");
  const note = r.shopNote ? `<p class="note">${esc(r.shopNote)}${r.shopBy ? " · " + esc(r.shopBy) : ""}${r.shopAt ? " · " + esc(r.shopAt) : ""}</p>` : "";
  $("histDetail").innerHTML = `<div class="steps">${steps}</div>` + note;
}
function paintBoard(list) {
  $("board").innerHTML = ORDER.map(k => {
    const [name, tone] = SHOP[k];
    const mine = list.filter(r => r.shop === k);
    const body = mine.length
      ? mine.slice(0, 8).map(r => `<tr><td><a href="../quotation/#qn=${encodeURIComponent(r.no)}"><b>${esc(r.no)}</b></a></td><td class="wrap">${esc(r.cust)}</td><td>${esc(r.due || "")}</td></tr>`).join("")
      : `<tr><td colspan="3" class="note">ไม่มีใบในขั้นนี้</td></tr>`;
    return `<div class="panel"><h3><span class="badge t-${tone}">${esc(name)}</span> ${mine.length}</h3><div class="gridwrap"><table class="grid"><thead><tr><th>QN</th><th>ลูกค้า</th><th>กำหนด</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
  }).join("");
}
function paint(list) {
  rows = list.map(prep);
  const open = rows.filter(r => r.shop !== "BACK" && r.shop !== "BILL");
  const amount = sum(rows);
  ListView.kpis($("ovK"), [
    { l: "ใบซ่อม", v: rows.length, s: "มูลค่า " + fmtM(amount) },
    { l: "ยังไม่ปิด", v: open.length, s: "ยังไม่ส่งคืนหรือวางบิล", tone: "warning" },
    { l: "ในแล็บ", v: rows.filter(r => !r.onsite).length, s: "ไม่มีวันออกไซต์", tone: "info" },
    { l: "นอกสถานที่", v: rows.filter(r => r.onsite).length, s: "มีวันหรือพื้นที่ออกไซต์", tone: "teal" },
  ]);
  $("asof").textContent = rows.length + " ใบ · เปิดอยู่ " + open.length;
  lv.set(rows);
  recent.set(rows.slice(0, 8));
  paintBoard(rows);
  queue.set(rows.filter(r => r.shop === "RECV" || r.shop === "PART" || r.shop === "DONE"));
  lab.set(rows.filter(r => !r.onsite));
  site.set(rows.filter(r => r.onsite));
  part.set(rows.filter(r => r.shop === "PART"));
  recv.set(rows.filter(r => r.shop === "RECV"));
  const shown = rows.find(r => r.shop !== "NONE");
  if (shown) showHist(shown);
}
function openStage(no) {
  const x = rows.find(r => r.no === no);
  if (!x) return;
  $("qn").value = x.no + " · " + x.cust;
  $("qn").dataset.no = x.no;
  $("stage").value = x.shop === "NONE" ? "RECV" : x.shop;
  $("tech").value = x.tech || "";
  $("note").value = x.shopNote || "";
  dS.open();
}
function openSend() {
  const openNo = new Set((sendLv.all() || []).filter(s => s.st !== "BACK").map(s => s.no));
  const choices = rows.filter(r => !openNo.has(r.no));
  $("sendQn").innerHTML = choices.map(r => `<option value="${esc(r.no)}">${esc(r.no)} ${esc(r.cust)}</option>`).join("");
  $("sendDate").value = today;
  $("sendNote").value = "";
  dSend.open();
}
let suppliers = [];
function paintExtra(logs, sent) {
  hist.set(logs);
  sendLv.set(sent);
  backLv.set(sent.filter(s => s.st !== "BACK"));
  if (logs[0]) { const q = rows.find(r => r.no === logs[0].no); if (q) showHist(q); }
}
async function load() {
  const [res, logRes, sendRes, supRes] = await Promise.all([
    fetch("/api/repair/requests"), fetch("/api/repair/stage-log"), fetch("/api/repair/sends"), fetch("/api/procurement/suppliers"),
  ]);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "โหลดไม่ได้");
  const logs = await logRes.json();
  const sent = await sendRes.json();
  const sup = await supRes.json();
  if (!logRes.ok) throw new Error(logs.error || "โหลดประวัติไม่ได้");
  if (!sendRes.ok) throw new Error(sent.error || "โหลดงานผู้รับเหมาไม่ได้");
  suppliers = sup.rows || [];
  $("sendSup").innerHTML = suppliers.map(s => `<option value="${esc(s.code)}">${esc(s.code)} ${esc(s.name)}</option>`).join("");
  paint(data.rows || []);
  paintExtra(logs.rows || [], sent.rows || []);
}
document.addEventListener("click", e => {
  const stage = e.target.closest("button[data-stage]");
  if (stage) { e.preventDefault(); openStage(stage.dataset.stage); return; }
  const ready = e.target.closest("button[data-ready]");
  if (ready) { e.preventDefault(); runSend(ready.dataset.ready, "READY"); return; }
  const back = e.target.closest("button[data-back]");
  if (back) { e.preventDefault(); runSend(back.dataset.back, "BACK"); }
});
async function runSend(id, status) {
  try { await post("/api/repair/send-status", { id: +id, status }); await load(); }
  catch (e) { alert(e.message); }
}
$("bStage").onclick = async () => {
  try { await post("/api/crm/repair-stage", { no: $("qn").dataset.no, stage: $("stage").value, note: $("note").value, tech: $("tech").value }); dS.close(); await load(); }
  catch (e) { dS.err(e.message); }
};
$("bSend").onclick = async () => {
  try {
    await post("/api/repair/send", { no: $("sendQn").value, supplier: $("sendSup").value, date: $("sendDate").value, note: $("sendNote").value });
    dSend.close(); await load();
  } catch (e) { dSend.err(e.message); }
};
$("bNew").onclick = async () => {
  try {
    const me = await window.authReady;
    await post("/api/quotation/save", { custId: $("cid").value, custName: $("cname").value, type: "Repair", subject: $("subj").value, amount: +$("amt").value || 0, sale: me.saleName || me.name, st: "DRAFT" });
    dN.close(); await load();
  } catch (e) { dN.err(e.message); }
};
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
