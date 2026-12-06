(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, fmt = ListView.num, fmtM = ListView.money;
const POST = { DRAFT: ["ร่าง", "neutral"], SENT: ["ส่งแล้ว", "info"], PARTIAL: ["รับบางส่วน", "amber"], RECEIVED: ["รับครบ", "success"], CANCEL: ["ยกเลิก", "neutral"] };
async function api(path, body) {
  const r = await fetch("/api/product/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || r.status);
  return j;
}
const dS = ListView.dialog("dlgS"), dP = ListView.dialog("dlgP"), dR = ListView.dialog("dlgR");
const qtyOf = new Map();
ListView.tabs("tabs");
const sg = ListView($("sgList"), {
  search: { ph: "SKU สินค้า ผู้ขาย", keys: ["sku", "name", "supplierName"] },
  selects: [{ k: "supplierName", label: "ผู้ขาย", all: "ทุกผู้ขาย" }],
  kpis: [{ l: "ควรสั่ง", tone: "warning", s: rs => new Set(rs.map(x => x.supplier)).size + " ผู้ขาย" },
    { l: "มูลค่าที่ควรสั่ง (ทุน)", tone: "brand", v: rs => rs.reduce((a, x) => a + x.suggest * x.cost, 0), money: true }],
  cols: [{ k: "sku", t: "SKU", type: "key" }, { k: "name", t: "สินค้า", wrap: true }, { k: "supplierName", t: "ผู้ขาย" },
    { k: "available", t: "พร้อมขาย", type: "num" }, { k: "onOrder", t: "กำลังมา", type: "num" }, { k: "rop", t: "จุดสั่ง", type: "num" },
    { k: "suggest", t: "จำนวนที่จะสั่ง", type: "num", html: x => `<input class="qty" type="number" min="0" step="1" data-q="${x.id}" value="${qtyOf.has(x.id) ? qtyOf.get(x.id) : x.suggest}">` },
    { k: "cost", t: "ทุน/หน่วย", type: "money" }],
  title: "สินค้าที่ต่ำกว่าจุดสั่งซื้อ", unit: "รายการ", csvName: "Purchase_Suggest", empty: "ไม่มีสินค้าที่ต่ำกว่าจุดสั่งซื้อและมีผู้ขาย",
  actions: [{ t: "+ ผู้ขาย", on: () => { $("sCode").value = $("sName").value = ""; dS.open(); } }, { t: "สร้างใบสั่ง", cls: "primary", on: () => dP.open() }],
});
const po = ListView($("poList"), {
  search: { ph: "เลขใบสั่ง ผู้ขาย SKU", keys: ["no", "supplier", "skus"] },
  selects: [{ k: "supplier", label: "ผู้ขาย", all: "ทุกผู้ขาย" }],
  chips: { k: "st", tones: POST, off: ["CANCEL"] },
  kpis: [{ l: "ใบสั่งทั้งหมด", tone: "brand" }, { l: "รอรับของ", tone: "warning", f: o => o.st !== "RECEIVED" && o.st !== "CANCEL" }, { l: "รับครบ", tone: "success", f: o => o.st === "RECEIVED" }],
  cols: [{ k: "no", t: "ใบสั่ง", type: "key" }, { k: "supplier", t: "ผู้ขาย" }, { k: "st", t: "สถานะ", type: "badge", tones: POST },
    { k: "skus", t: "บรรทัด", wrap: true }, { k: "amount", t: "มูลค่า", type: "money" },
    { t: "", csv: false, sort: false, html: o => o.st !== "RECEIVED" && o.st !== "CANCEL" ? `<button class="btn sm ok" data-no="${esc(o.no)}">รับของ</button>` : "" }],
  title: "ใบสั่งซื้อ", unit: "ใบ", sum: "amount", csvName: "Purchase_Orders", empty: "ยังไม่มีใบสั่ง",
});
let D, recv = [];
function paintReceipts() {
  const rows = D.receipts || [];
  $("lcSum").innerHTML = rows.length ? `<div class="gridwrap"><table class="grid"><thead><tr><th>วันที่</th><th>ใบสั่ง</th><th>ผู้ขาย</th><th class="r">อัตรา</th><th class="r">สินค้า</th><th class="r">ขนส่ง</th><th class="r">ประกัน</th><th class="r">พิธีการ</th><th class="r">อื่น</th><th class="r">ภาษี</th><th class="r">ต้นทุนรวม</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.date || "")}</td><td>${esc(r.no)}</td><td>${esc(r.supplier || "")}</td><td class="r">${fmt(r.fx)}</td><td class="r">${fmtM(r.goods)}</td><td class="r">${fmtM(r.freight)}</td><td class="r">${fmtM(r.insurance)}</td><td class="r">${fmtM(r.clearance)}</td><td class="r">${fmtM(r.other)}</td><td class="r">${fmtM(r.duty)}</td><td class="r">${fmtM(r.landed)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="note">ยังไม่มีการรับของ ค่าขนส่ง ประกัน พิธีการ และภาษีจะถูกบันทึกตอนกดรับของ</p>`;
}
function readRecv() {
  return recv.map(l => {
    const q = document.querySelector(`#rLines input[data-qty="${l.line}"]`);
    const d = document.querySelector(`#rLines input[data-duty="${l.line}"]`);
    return { line: l.line, sku: l.sku, cost: l.cost, left: l.left, qty: q ? +q.value || 0 : l.left, duty: d ? +d.value || 0 : l.duty };
  }).filter(l => l.qty > 0);
}
function preview() {
  const fx = Math.max(0, +$("rFx").value || 1) || 1;
  const ch = (+$("rFr").value || 0) + (+$("rIn").value || 0) + (+$("rCl").value || 0) + (+$("rOt").value || 0);
  const rows = readRecv().map(l => ({ ...l, thb: l.qty * l.cost * fx }));
  const tot = rows.reduce((a, l) => a + l.thb, 0);
  rows.forEach(l => { l.dutyAmt = l.thb * l.duty / 100; l.share = tot > 0 ? ch * l.thb / tot : 0; l.unit = l.qty > 0 ? (l.thb + l.share + l.dutyAmt) / l.qty : l.cost; });
  $("rSum").textContent = rows.length
    ? "ต้นทุนต่อหน่วยหลังรับเข้า: " + rows.map(l => l.sku + " " + fmtM(l.unit)).join(" · ") + " · รวม " + fmtM(rows.reduce((a, l) => a + l.qty * l.unit, 0))
    : "ระบุจำนวนที่รับอย่างน้อยหนึ่งบรรทัด";
}
function openRecv(o) {
  recv = o.lines.filter(l => l.qty > l.received).map(l => ({ line: l.line, sku: l.sku, cost: l.cost, left: Math.round((l.qty - l.received) * 100) / 100, duty: l.duty || 0 }));
  $("rTitle").textContent = "รับของ " + o.no;
  $("rDoc").value = o.no;
  $("rFx").value = 1; ["rFr", "rIn", "rCl", "rOt"].forEach(id => { $(id).value = 0; });
  $("rLines").innerHTML = recv.length ? recv.map(l => `<div class="rline"><div><label>${esc(l.sku)} ค้าง ${fmt(l.left)} ราคา ${fmtM(l.cost)}</label></div><div><label>จำนวนรับ</label><input data-qty="${l.line}" type="number" min="0" max="${l.left}" step="0.01" value="${l.left}"></div><div><label>ภาษี %</label><input data-duty="${l.line}" class="duty" type="number" min="0" max="100" step="0.01" value="${l.duty}"></div><div></div></div>`).join("") : `<p class="note">รับครบแล้ว</p>`;
  preview();
  dR.open();
}
async function reload() {
  D = await api("purchase");
  qtyOf.clear();
  D.orders.forEach(o => { o.skus = o.lines.map(l => l.sku + " × " + l.qty).join(", "); o.amount = o.lines.reduce((a, l) => a + l.qty * (l.cost || 0), 0); });
  $("asof").textContent = D.suggest.length + " รายการที่ควรสั่ง · " + D.orders.length + " ใบสั่ง";
  $("poSup").innerHTML = D.suppliers.map(s => `<option value="${esc(s.code)}">${esc(s.code)} ${esc(s.name)}</option>`).join("");
  sg.set(D.suggest); po.set(D.orders); paintReceipts();
}
async function run(dlg, fn) { try { await fn(); if (dlg) dlg.close(); await reload(); } catch (e) { if (dlg) dlg.err(e.message); else alert(e.message); } }
$("sgList").addEventListener("input", e => {
  const el = e.target.closest("input[data-q]");
  if (el) qtyOf.set(+el.dataset.q, +el.value || 0);
});
$("bSup").onclick = () => run(dS, () => api("supplier", { code: $("sCode").value, name: $("sName").value, lead: +$("sLead").value }));
$("bPo").onclick = () => run(dP, () => {
  const code = $("poSup").value;
  const lines = D.suggest.filter(x => x.supplier === code).map(x => ({ id: x.id, qty: qtyOf.has(x.id) ? qtyOf.get(x.id) : x.suggest })).filter(x => x.qty > 0);
  return api("po", { supplier: code, lines });
});
$("poList").addEventListener("click", e => {
  const b = e.target.closest("button[data-no]");
  if (!b) return;
  const o = D.orders.find(x => x.no === b.dataset.no);
  if (o) openRecv(o);
});
$("rLines").addEventListener("input", preview);
["rFx", "rFr", "rIn", "rCl", "rOt"].forEach(id => $(id).addEventListener("input", preview));
$("rOk").onclick = () => run(dR, () => {
  const o = D.orders.find(x => x.no === $("rTitle").textContent.replace("รับของ ", ""));
  const lines = readRecv();
  if (!o || !lines.length) throw new Error("ระบุจำนวนที่รับ");
  return api("receive-po", {
    no: o.no, doc: $("rDoc").value, fx: +$("rFx").value || 1,
    freight: +$("rFr").value || 0, insurance: +$("rIn").value || 0, clearance: +$("rCl").value || 0, other: +$("rOt").value || 0,
    lines: lines.map(l => ({ line: l.line, qty: l.qty, cost: l.cost, duty: l.duty })),
  });
});
try { await reload(); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
