(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, fmt = ListView.num, fmtM = ListView.money, fdate = ListView.date;
const POST = {
  DRAFT: ["ร่าง", "neutral"], WAITAPP: ["รออนุมัติ", "warning"], APPROVED: ["อนุมัติแล้ว", "teal"], SENT: ["ส่งแล้ว", "info"],
  PARTIAL: ["รับบางส่วน", "amber"], RECEIVED: ["รับครบ", "success"], CLOSED: ["ปิดยอดค้าง", "neutral"], CANCEL: ["ยกเลิก", "neutral"],
};
const LEVEL = ["ไม่เกินวงเงิน อนุมัติอัตโนมัติ", "ผู้จัดการอนุมัติ", "GM / MD อนุมัติ"];
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
async function call(url, body) {
  const r = await fetch(url, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || r.status);
  return j;
}
const api = (path, body) => call("/api/product/" + path, body);
const pro = (path, body) => call("/api/procurement/" + path, body);

const U = await window.authReady.catch(() => ({ roles: [] }));
const has = (...r) => (U.roles || []).some(x => r.includes(x));
const MGR = ["SALES_MGR", "GM", "MD"];
const can = {
  buy: has("STAFF", "ADMIN", ...MGR),
  approve: has(...MGR),
  top: has("GM", "MD"),
  recv: has("STAFF", "ACCOUNT", "ADMIN", ...MGR),
};

const dS = ListView.dialog("dlgS"), dP = ListView.dialog("dlgP"), dR = ListView.dialog("dlgR"), dD = ListView.dialog("dlgD");
const qtyOf = new Map();
const tabs = ListView.tabs("tabs");
const URG = { 1: ["ด่วน ลูกค้ารอ", "danger"], 0: ["ต่ำกว่าจุดสั่ง", "warning"] };
const sg = ListView($("sgList"), {
  search: { ph: "SKU สินค้า ผู้ขาย", keys: ["sku", "name", "supplierName"] },
  selects: [{ k: "supplierName", label: "ผู้ขาย", all: "ทุกผู้ขาย" }],
  chips: { k: "urg", label: "ความเร่ง", tones: URG },
  kpis: [{ l: "ควรสั่ง", tone: "warning", s: rs => new Set(rs.map(x => x.supplier)).size + " ผู้ขาย" },
    { l: "ด่วน ลูกค้ารอของ", tone: "danger", f: x => x.urgent, s: rs => "ขาด " + fmt(rs.reduce((a, x) => a + x.short, 0)) + " หน่วย" },
    { l: "มูลค่าที่ควรสั่ง (ทุน)", tone: "brand", v: rs => rs.reduce((a, x) => a + x.suggest * x.cost, 0), money: true }],
  cols: [{ k: "sku", t: "SKU", type: "key" }, { k: "name", t: "สินค้า", wrap: true }, { k: "supplierName", t: "ผู้ขาย" },
    { k: "urg", t: "", type: "badge", tones: URG },
    { k: "available", t: "พร้อมขาย", type: "num" }, { k: "onOrder", t: "กำลังมา", type: "num" },
    { k: "demand", t: "ลูกค้ารอ", type: "num", html: x => x.demand ? `<b>${fmt(x.demand)}</b> <span class="count">${x.quotes} ใบ</span>` : "" },
    { k: "rop", t: "จุดสั่ง", type: "num" },
    { k: "suggest", t: "จำนวนที่จะสั่ง", type: "num", html: x => `<input class="qty" type="number" min="0" step="1" data-q="${x.id}" value="${qtyOf.has(x.id) ? qtyOf.get(x.id) : x.suggest}"${can.buy ? "" : " disabled"}>` },
    { k: "cost", t: "ทุน/หน่วย", type: "money" }],
  title: "สินค้าที่ต้องสั่ง", unit: "รายการ", csvName: "Purchase_Suggest", empty: "ไม่มีสินค้าที่ต่ำกว่าจุดสั่งซื้อหรือขาดส่งลูกค้า",
  sort: { k: "urg", desc: true },
  actions: can.buy ? [{ t: "สร้างใบสั่ง", cls: "primary", on: () => dP.open() }] : [],
});
const po = ListView($("poList"), {
  search: { ph: "เลขใบสั่ง ผู้ขาย SKU", keys: ["no", "supplier", "supplierName", "skus"] },
  selects: [{ k: "supplierName", label: "ผู้ขาย", all: "ทุกผู้ขาย" }],
  dates: { k: "date", label: "วันที่สั่ง" },
  chips: { k: "st", tones: POST, off: ["CANCEL"] },
  quick: [{ t: "เลยกำหนดส่ง", f: o => o.late }, { t: "รอฉันอนุมัติ", f: o => o.st === "WAITAPP" && can.approve && o.by !== U.name }],
  kpis: [{ l: "รออนุมัติ", tone: "warning", f: o => o.st === "WAITAPP", v: rs => rs.reduce((a, o) => a + o.amountThb, 0), money: true, s: rs => rs.length + " ใบ" },
    { l: "รอรับของ", tone: "info", f: o => o.st === "SENT" || o.st === "PARTIAL", v: rs => rs.reduce((a, o) => a + o.amountThb, 0), money: true, s: rs => rs.length + " ใบ" },
    { l: "เลยกำหนดส่ง", tone: "danger", f: o => o.late, s: rs => rs.length ? "ช้าสุด " + Math.max(...rs.map(o => o.daysLate)) + " วัน" : "ไม่มี" },
    { l: "รับครบ", tone: "success", f: o => o.st === "RECEIVED" }],
  cols: [{ k: "no", t: "ใบสั่ง", type: "key" }, { k: "supplierName", t: "ผู้ขาย", wrap: true }, { k: "date", t: "วันที่สั่ง", type: "date" },
    { k: "eta", t: "นัดส่ง", type: "date", html: o => esc(fdate(o.eta || "")) + (o.late ? ` <span class="age late">ช้า ${o.daysLate} วัน</span>` : "") },
    { k: "st", t: "สถานะ", type: "badge", tones: POST },
    { k: "skus", t: "บรรทัด", wrap: true }, { k: "amountThb", t: "มูลค่า (บาท)", type: "money" }],
  title: "ใบสั่งซื้อ", unit: "ใบ", sum: "amountThb", csvName: "Purchase_Orders", empty: "ยังไม่มีใบสั่ง", sort: { k: "no", desc: true },
  onRow: o => openPo(o.no),
});
const dm = ListView($("dmList"), {
  search: { ph: "QN ลูกค้า SKU", keys: ["no", "cust", "sku", "name", "desc"] },
  selects: [{ k: "sale", label: "Sale", all: "ทุกคน" }],
  chips: { k: "rd", tones: { Y: ["พร้อมส่ง", "success"], N: ["ของไม่พอ", "danger"] } },
  kpis: [{ l: "ลูกค้ารอของ", tone: "brand", s: rs => new Set(rs.map(x => x.no || x.sale)).size + " ใบ" },
    { l: "ของไม่พอ", tone: "danger", f: x => !x.ready }, { l: "พร้อมส่ง ออก Invoice ได้", tone: "success", f: x => x.ready }],
  cols: [{ k: "no", t: "QN", html: x => x.no ? `<a href="../quotation/#qn=${encodeURIComponent(x.no)}"><b>${esc(x.no)}</b></a>` : "" },
    { k: "cust", t: "ลูกค้า", wrap: true }, { k: "sale", t: "Sale" }, { k: "poDate", t: "วันที่ลูกค้าส่ง PO", type: "date" },
    { k: "sku", t: "SKU", type: "key" }, { k: "name", t: "สินค้า", wrap: true }, { k: "qty", t: "จำนวน", type: "num" },
    { k: "available", t: "พร้อมขาย", type: "num" }, { k: "onOrder", t: "กำลังมา", type: "num" },
    { k: "rd", t: "", type: "badge", tones: { Y: ["พร้อมส่ง", "success"], N: ["ของไม่พอ", "danger"] } }],
  title: "ใบเสนอราคาสินค้าที่ได้ PO แล้ว ยังไม่ออก Invoice", unit: "บรรทัด", csvName: "Waiting_Customers", sort: { k: "poDate" },
  empty: "ไม่มีลูกค้ารอของ (หรือชื่อสินค้าในใบเสนอราคายังไม่ได้จับคู่กับ SKU)",
  onRow: x => {
    if (!can.buy || !x.id || !x.supplier || x.ready) return;
    if (!confirm("สร้างใบสั่งร่าง " + (x.sku || x.name || "") + " จำนวน " + x.qty + (x.no ? " ผูก " + x.no : "") + " ?")) return;
    run(null, () => pro("demand-order", { id: x.id, supplier: x.supplier, qty: x.qty, qn: x.no }));
  },
});
const sup = ListView($("supList"), {
  search: { ph: "รหัส ชื่อ ผู้ติดต่อ", keys: ["code", "name", "contact", "tel", "email"] },
  chips: { k: "act", tones: { Y: ["ใช้งาน", "success"], N: ["ปิดใช้งาน", "neutral"] }, off: ["N"] },
  cols: [{ k: "code", t: "รหัส", type: "key" }, { k: "name", t: "ชื่อผู้ขาย", wrap: true }, { k: "taxId", t: "เลขผู้เสียภาษี" },
    { k: "contact", t: "ผู้ติดต่อ" }, { k: "tel", t: "โทร" }, { k: "email", t: "อีเมล" },
    { k: "lead", t: "ระยะส่ง (วัน)", type: "num" }, { k: "payDays", t: "เครดิต (วัน)", type: "num" }, { k: "term", t: "เงื่อนไขชำระ" },
    { k: "act", t: "", type: "badge", tones: { Y: ["ใช้งาน", "success"], N: ["ปิดใช้งาน", "neutral"] } }],
  title: "ทะเบียนผู้ขาย", unit: "ราย", csvName: "Suppliers", sort: { k: "code" },
  actions: can.buy ? [{ t: "+ ผู้ขาย", cls: "primary", on: () => openSup(null) }] : [],
  onRow: s => openSup(s),
});

let D, recv = [], cur = null, recvNo = null, costVar = 5;
function paintReceipts() {
  const rows = D.receipts || [];
  $("lcSum").innerHTML = rows.length ? `<div class="gridwrap"><table class="grid"><thead><tr><th>วันที่</th><th>ใบสั่ง</th><th>เอกสาร</th><th>ผู้ขาย</th><th class="r">อัตรา</th><th class="r">สินค้า</th><th class="r">ขนส่ง</th><th class="r">ประกัน</th><th class="r">พิธีการ</th><th class="r">อื่น</th><th class="r">ภาษี</th><th class="r">ต้นทุนรวม</th><th>ครบกำหนดจ่าย</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(fdate(r.date || ""))}</td><td>${esc(r.no)}</td><td>${esc(r.doc || "")}</td><td>${esc(r.supplier || "")}</td><td class="r">${fmt(r.fx)}</td><td class="r">${fmtM(r.goods)}</td><td class="r">${fmtM(r.freight)}</td><td class="r">${fmtM(r.insurance)}</td><td class="r">${fmtM(r.clearance)}</td><td class="r">${fmtM(r.other)}</td><td class="r">${fmtM(r.duty)}</td><td class="r">${fmtM(r.landed)}</td><td>${r.paid ? "จ่ายแล้ว " + esc(fdate(r.paid)) : esc(fdate(r.due || ""))}</td></tr>`).join("")}</tbody></table></div>` : `<p class="note">ยังไม่มีการรับของ ค่าขนส่ง ประกัน พิธีการ และภาษีจะถูกบันทึกตอนกดรับของ</p>`;
}

/* ---------- ผู้ขาย ---------- */
function openSup(s) {
  const v = s || { lead: 14, payDays: 30, active: true };
  $("sCode").value = v.code || ""; $("sCode").disabled = !!s;
  $("sName").value = v.name || ""; $("sTax").value = v.taxId || ""; $("sContact").value = v.contact || "";
  $("sTel").value = v.tel || ""; $("sEmail").value = v.email || ""; $("sAddr").value = v.address || "";
  $("sLead").value = v.lead; $("sPay").value = v.payDays; $("sTerm").value = v.term || ""; $("sActive").value = v.active ? "1" : "0";
  $("bSup").hidden = !can.buy;
  dS.open();
}
$("bSup").onclick = () => run(dS, () => api("supplier", {
  code: $("sCode").value, name: $("sName").value, lead: $("sLead").value, taxId: $("sTax").value, contact: $("sContact").value,
  tel: $("sTel").value, email: $("sEmail").value, address: $("sAddr").value, payDays: $("sPay").value, term: $("sTerm").value,
  active: $("sActive").value === "1",
}));

/* ---------- ใบสั่ง ---------- */
const fact = (l, v) => v ? `<div><label>${esc(l)}</label><b>${v}</b></div>` : "";
function paintLines(o, edit) {
  const lines = o.lines;
  $("dLines").innerHTML = `<div class="gridwrap"><table class="grid"><thead><tr><th>#</th><th>SKU</th><th>สินค้า</th><th class="r">จำนวน</th><th class="r">ราคาสั่ง (${esc(o.currency)})</th><th class="r">รับแล้ว</th><th class="r">ราคารับจริง</th><th class="r">รวม</th></tr></thead><tbody>${lines.map(l => `<tr>
    <td>${l.line}</td><td>${esc(l.sku)}</td><td>${esc(l.name || "")}</td>
    <td class="r">${edit ? `<input class="qty" type="number" min="0" step="0.01" data-lq="${l.id}" value="${l.qty}">` : fmt(l.qty)}</td>
    <td class="r">${edit ? `<input class="cost" type="number" min="0" step="0.0001" data-lc="${l.id}" value="${l.orderCost}">` : fmtM(l.orderCost)}</td>
    <td class="r">${fmt(l.received)}</td>
    <td class="r">${l.received ? fmtM(l.cost) + (l.cost !== l.orderCost ? ` <span class="count">${l.cost > l.orderCost ? "+" : ""}${fmt((l.cost - l.orderCost) / (l.orderCost || 1) * 100)}%</span>` : "") : ""}</td>
    <td class="r">${fmtM(l.qty * l.orderCost)}</td></tr>`).join("")}</tbody></table></div>`;
}
function readLines() {
  return cur.lines.map(l => {
    const q = document.querySelector(`#dLines input[data-lq="${l.id}"]`);
    const c = document.querySelector(`#dLines input[data-lc="${l.id}"]`);
    return { id: l.id, qty: q ? +q.value || 0 : l.qty, cost: c ? (c.value === "" ? null : +c.value) : l.orderCost };
  }).filter(l => l.qty > 0);
}
function openPo(no) {
  const o = D.orders.find(x => x.no === no);
  if (!o) return;
  cur = o;
  const edit = o.st === "DRAFT" && can.buy;
  $("dTitle").textContent = "ใบสั่งซื้อ " + o.no;
  const [stText, tone] = POST[o.st] || [o.st, "neutral"];
  $("dBadge").innerHTML = `<span class="badge t-${tone}">${esc(stText)}</span>`;
  $("dFacts").innerHTML = [
    fact("ผู้ขาย", esc(o.supplier + " " + (o.supplierName || ""))), fact("วันที่สั่ง", esc(fdate(o.date))),
    fact("นัดส่ง", esc(fdate(o.eta || "")) + (o.late ? ` <span class="age late">ช้า ${o.daysLate} วัน</span>` : "")),
    fact("มูลค่า", fmtM(o.amount) + " " + esc(o.currency) + (o.currency !== "THB" ? " ≈ " + fmtM(o.amountThb) + " บาท" : "")),
    fact("ผู้สร้าง", esc(o.by || "")),
    fact("ระดับอนุมัติ", o.level == null ? "" : esc(LEVEL[o.level] || "")),
    fact("อนุมัติ", o.approved1 ? esc(o.approved1) + (o.approved1At ? " " + esc(fdate(o.approved1At)) : "") : ""),
    fact("อนุมัติขั้น 2", o.approved2 ? esc(o.approved2) + " " + esc(fdate(o.approved2At || "")) : ""),
    fact("ส่งผู้ขาย", o.sent ? esc(fdate(o.sent)) + " " + esc(o.sentBy || "") : ""),
    fact("รับของ", o.receipts ? o.receipts + " ครั้ง ล่าสุด " + esc(fdate(o.lastReceipt || "")) : ""),
    fact("ตีกลับ", o.st === "DRAFT" && o.reject ? esc(o.reject) : ""),
    fact("เหตุผลยกเลิก", o.cancel ? esc(o.cancel) + " (" + esc(o.cancelBy || "") + ")" : ""),
    fact("หมายเหตุ", o.remark ? esc(o.remark) : ""),
  ].join("");
  $("dForm").hidden = !edit;
  $("dEta").value = o.eta || ""; $("dCur").value = o.currency || "THB"; $("dFx").value = o.fx || 1; $("dRemark").value = o.remark || "";
  paintLines(o, edit);
  const s = D.settings || {};
  const waitTop = o.st === "WAITAPP" && o.level === 2 && o.approved1;
  $("dHint").textContent = o.st === "DRAFT"
    ? `ส่งอนุมัติ : ไม่เกิน ${fmtM(s.approve1)} บาท อนุมัติอัตโนมัติ · เกินต้องผู้จัดการ · เกิน ${fmtM(s.approve2)} บาท ต้อง GM / MD · ผู้สร้างอนุมัติเองไม่ได้`
    : o.st === "WAITAPP" ? (waitTop ? "ผู้จัดการอนุมัติแล้ว รอ GM / MD" : "รอ" + (LEVEL[o.level] || "อนุมัติ"))
    : o.st === "APPROVED" ? "อนุมัติแล้ว พิมพ์ใบสั่งส่งผู้ขาย แล้วกด «ส่งผู้ขายแล้ว» เพื่อเริ่มนับวันนัดส่ง"
    : o.st === "SENT" || o.st === "PARTIAL" ? "รับของได้ไม่เกินยอดค้าง ถ้าผู้ขายส่งเกินให้ยกเลิกแล้วออกใบใหม่" : "";
  const show = (id, on) => { $(id).hidden = !on; };
  show("dSave", edit); show("dSubmit", edit);
  const mine = o.by && o.by === U.name;
  show("dApprove", o.st === "WAITAPP" && can.approve && !mine && !(o.level === 2 && !can.top && o.approved1));
  show("dReject", o.st === "WAITAPP" && can.approve && !mine);
  show("dSend", o.st === "APPROVED" && can.buy);
  show("dRecv", (o.st === "SENT" || o.st === "PARTIAL") && can.recv);
  show("dCancel", !["RECEIVED", "CANCEL"].includes(o.st) && can.buy);
  dD.open();
}
const reopen = async () => { const no = cur && cur.no; await reload(); if (no) openPo(no); };
async function act(fn) { try { dD.err(""); await fn(); await reopen(); } catch (e) { dD.err(e.message); } }
const head = () => ({ no: cur.no, eta: $("dEta").value, currency: $("dCur").value, fx: $("dFx").value, remark: $("dRemark").value, lines: readLines() });
$("dSave").onclick = () => act(() => pro("purchase-orders/save", head()));
$("dSubmit").onclick = () => act(async () => { await pro("purchase-orders/save", head()); await pro("purchase-orders/submit", { no: cur.no }); });
$("dApprove").onclick = () => act(() => pro("purchase-orders/approve", { no: cur.no, approve: true }));
$("dReject").onclick = () => {
  const note = prompt("เหตุผลที่ตีกลับ");
  if (note == null) return;
  act(() => pro("purchase-orders/approve", { no: cur.no, approve: false, note }));
};
$("dSend").onclick = () => act(() => pro("purchase-orders/send", { no: cur.no, date: today() }));
$("dCancel").onclick = () => {
  const reason = prompt(cur.st === "PARTIAL" ? "เหตุผลที่ปิดยอดค้าง (ของที่รับแล้วยังอยู่ ใบจะเป็นปิดยอดค้าง)" : "เหตุผลที่ยกเลิก");
  if (reason == null) return;
  act(() => pro("purchase-orders/cancel", { no: cur.no, reason }));
};
function unpaidReceipt() {
  return (D.receipts || []).find(r => r.no === cur.no && !r.paid);
}
$("dVoid").onclick = () => {
  const last = unpaidReceipt();
  if (!last) return alert("ไม่มีใบรับที่ยังไม่จ่าย");
  const reason = prompt("เหตุผลยกเลิกใบรับ " + (last.doc || last.id) + " กลับสต็อกและต้นทุน");
  if (!reason) return;
  act(() => pro("receipt-void", { id: last.id, reason }));
};
$("dBack").onclick = () => {
  const last = unpaidReceipt();
  if (!last) return alert("ไม่มีใบรับที่ยังไม่จ่าย");
  const qty = prompt("จำนวนที่คืนผู้ขาย จากใบ " + (last.doc || last.id) + " บรรทัด 1");
  if (!qty) return;
  const reason = prompt("เหตุผลใบลดหนี้");
  if (!reason) return;
  act(() => pro("receipt-return", { id: last.id, line: 1, qty: +qty, reason }));
};
$("dPrint").onclick = () => window.open("po-print.html?no=" + encodeURIComponent(cur.no), "_blank");
$("dRecv").onclick = () => { dD.close(); openRecv(cur); };

/* ---------- รับของ ---------- */
function readRecv() {
  return recv.map(l => {
    const q = document.querySelector(`#rLines input[data-qty="${l.line}"]`);
    const d = document.querySelector(`#rLines input[data-duty="${l.line}"]`);
    const c = document.querySelector(`#rLines input[data-cost="${l.line}"]`);
    return { line: l.line, sku: l.sku, cost: c ? +c.value || 0 : l.cost, order: l.order || 0, left: l.left, qty: q ? +q.value || 0 : l.left, duty: d ? +d.value || 0 : l.duty };
  }).filter(l => l.qty > 0);
}
function preview() {
  const fx = Math.max(0, +$("rFx").value || 1) || 1;
  const ch = (+$("rFr").value || 0) + (+$("rIn").value || 0) + (+$("rCl").value || 0) + (+$("rOt").value || 0);
  const rows = readRecv().map(l => ({ ...l, thb: l.qty * l.cost * fx }));
  const tot = rows.reduce((a, l) => a + l.thb, 0);
  rows.forEach(l => { l.dutyAmt = l.thb * l.duty / 100; l.share = tot > 0 ? ch * l.thb / tot : 0; l.unit = l.qty > 0 ? (l.thb + l.share + l.dutyAmt) / l.qty : l.cost; });
  const over = rows.filter(l => l.qty > l.left);
  const hot = rows.filter(l => l.order > 0 && Math.abs(l.cost - l.order) * 100 > l.order * costVar);
  $("rSum").textContent = over.length ? "รับเกินยอดค้าง: " + over.map(l => l.sku).join(", ")
    : rows.length ? "ต้นทุนต่อหน่วยหลังรับเข้า: " + rows.map(l => l.sku + " " + fmtM(l.unit)).join(" · ") + " · รวม " + fmtM(rows.reduce((a, l) => a + l.qty * l.unit, 0))
      + (hot.length ? " · ราคาต่างจากใบสั่งเกิน " + costVar + "% จะค้างรอผู้จัดการ ยังไม่เข้าสต็อก" : "")
    : "ระบุจำนวนที่รับอย่างน้อยหนึ่งบรรทัด";
}
function openRecv(o) {
  recvNo = o.no;
  recv = o.lines.filter(l => l.qty > l.received).map(l => ({ line: l.line, sku: l.sku, cost: l.orderCost, order: l.orderCost || 0, left: Math.round((l.qty - l.received) * 100) / 100, duty: l.duty || 0 }));
  $("rTitle").textContent = "รับของ " + o.no;
  $("rDate").value = today(); $("rDate").max = today(); $("rDate").min = o.date;
  $("rDoc").value = ""; $("rInv").value = "";
  $("rFx").value = o.fx || 1; ["rFr", "rIn", "rCl", "rOt", "rVat", "rWht"].forEach(id => { $(id).value = 0; });
  ["rFrWho", "rDuWho", "rClWho"].forEach(id => { $(id).value = ""; });
  $("rLines").innerHTML = recv.length ? recv.map(l => `<div class="rline"><div><label>${esc(l.sku)} ค้าง ${fmt(l.left)}</label></div><div><label>จำนวนรับ</label><input data-qty="${l.line}" type="number" min="0" max="${l.left}" step="0.01" value="${l.left}"></div><div><label>ราคาจริง/หน่วย</label><input data-cost="${l.line}" type="number" min="0" step="0.0001" value="${l.cost}"></div><div><label>ภาษี %</label><input data-duty="${l.line}" class="duty" type="number" min="0" max="100" step="0.01" value="${l.duty}"></div></div>`).join("") : `<p class="note">รับครบแล้ว</p>`;
  preview();
  dR.open();
}
$("rLines").addEventListener("input", preview);
["rFx", "rFr", "rIn", "rCl", "rOt", "rVat", "rWht"].forEach(id => $(id).addEventListener("input", preview));
$("rOk").onclick = () => run(dR, async () => {
  const lines = readRecv();
  if (!recvNo || !lines.length) throw new Error("ระบุจำนวนที่รับ");
  const r = await api("receive-po", {
    no: recvNo, doc: $("rDoc").value, date: $("rDate").value, invoice: $("rInv").value, fx: +$("rFx").value || 1,
    freight: +$("rFr").value || 0, insurance: +$("rIn").value || 0, clearance: +$("rCl").value || 0, other: +$("rOt").value || 0,
    vat: +$("rVat").value || 0, wht: +$("rWht").value || 0,
    freightPayee: $("rFrWho").value, dutyPayee: $("rDuWho").value, clearPayee: $("rClWho").value,
    lines: lines.map(l => ({ line: l.line, qty: l.qty, cost: l.cost, duty: l.duty })),
  });
  if (r.hold) alert("ราคาต่างจากใบสั่งเกิน " + costVar + "% รายการค้างรอผู้จัดการ ยังไม่เข้าสต็อกและยังไม่คิดต้นทุนเฉลี่ย");
});

async function reload() {
  const [p, d] = await Promise.all([api("purchase"), pro("demand").catch(() => ({ rows: [], unmapped: 0 }))]);
  D = p;
  costVar = (p.settings && p.settings.costVar) || 5;
  qtyOf.clear();
  D.orders.forEach(o => { o.skus = o.lines.map(l => l.sku + " × " + fmt(l.qty)).join(", "); });
  D.suggest.forEach(x => { x.urg = x.urgent ? 1 : 0; });
  d.rows.forEach(x => { x.rd = x.ready ? "Y" : "N"; });
  D.allSuppliers.forEach(s => { s.act = s.active ? "Y" : "N"; });
  const late = D.orders.filter(o => o.late).length, wait = D.orders.filter(o => o.st === "WAITAPP").length;
  $("asof").textContent = D.suggest.length + " รายการที่ควรสั่ง · " + D.orders.length + " ใบสั่ง" + (wait ? " · รออนุมัติ " + wait : "") + (late ? " · เลยกำหนดส่ง " + late : "");
  $("poSup").innerHTML = D.suppliers.map(s => `<option value="${esc(s.code)}">${esc(s.code)} ${esc(s.name)}</option>`).join("");
  $("dmNote").textContent = d.unmapped ? `ยังมี ${d.unmapped} บรรทัดที่ลูกค้าส่ง PO แล้วแต่ชื่อสินค้ายังไม่จับคู่กับ SKU (Pd_ProductAlias) จึงไม่นับเป็นความต้องการ` : "";
  sg.set(D.suggest); po.set(D.orders); dm.set(d.rows); sup.set(D.allSuppliers); paintReceipts();
}
async function run(dlg, fn) { try { await fn(); if (dlg) dlg.close(); await reload(); } catch (e) { if (dlg) dlg.err(e.message); else alert(e.message); } }
$("sgList").addEventListener("input", e => {
  const el = e.target.closest("input[data-q]");
  if (el) qtyOf.set(+el.dataset.q, +el.value || 0);
});
$("bPo").onclick = () => run(dP, async () => {
  const code = $("poSup").value;
  const lines = D.suggest.filter(x => x.supplier === code).map(x => ({ id: x.id, qty: qtyOf.has(x.id) ? qtyOf.get(x.id) : x.suggest })).filter(x => x.qty > 0);
  const r = await api("po", { supplier: code, lines });
  cur = { no: r.no };
  history.replaceState(null, "", "#po");
  tabs.show("po");
  setTimeout(() => openPo(r.no), 0);
});
try {
  await reload();
  const m = location.hash.match(/no=([^&]+)/);
  if (m) openPo(decodeURIComponent(m[1]));
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
