/* สินค้ากลุ่ม 2 : สต็อกผ่าน /api/product */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, fmt = ListView.num, fmtM = ListView.money;
async function api(path, body) {
  const opt = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  let r;
  try { r = await fetch("/api/product/" + path, opt); } catch (e) { throw new Error("ติดต่อเซิร์ฟเวอร์ไม่ได้"); }
  const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok || j.ok === false) throw new Error(j.error || ("HTTP " + r.status));
  return j;
}
const ST = { OK: ["ปกติ", "success"], INCOMING: ["มีของกำลังมา", "info"], LOW: ["ต่ำกว่าจุดสั่ง", "warning"], OUT: ["หมด", "danger"] };
const MT = { GR: ["รับเข้า", "success"], IS: ["จ่ายออก", "info"], ADJ: ["ปรับยอด", "amber"] };
const stockOf = p => p.onHand <= 0 ? "OUT" : p.available + p.onOrder < p.rop ? "LOW" : p.available < p.rop ? "INCOMING" : "OK";
const val = rs => rs.reduce((a, p) => a + p.onHand * p.cost, 0);
const dP = ListView.dialog("dlgP"), dM = ListView.dialog("dlgM"), dG = ListView.dialog("dlgG");
let D = { products: [], moves: [], sales: [], categories: [] };
ListView.tabs("tabs");
const stock = ListView($("stockList"), {
  search: { ph: "SKU ชื่อ ยี่ห้อ รุ่น", keys: ["sku", "name", "brand", "model"] },
  selects: [{ k: "category", label: "หมวด", all: "ทุกหมวด" }, { k: "brand", label: "ยี่ห้อ", all: "ทุกยี่ห้อ" }],
  chips: { k: "st", label: "สต็อก", tones: ST },
  kpis: [
    { l: "มูลค่าสต็อก (ทุน)", tone: "brand", v: val, money: true },
    { l: "ปกติ", tone: "success", f: p => p.st === "OK" },
    { l: "มีของกำลังมา", tone: "info", f: p => p.st === "INCOMING" },
    { l: "ต่ำกว่าจุดสั่ง", tone: "warning", f: p => p.st === "LOW" },
    { l: "หมด", tone: "danger", f: p => p.st === "OUT" },
  ],
  cols: [{ k: "sku", t: "SKU", type: "key" }, { k: "name", t: "ชื่อ", wrap: true, html: p => `${esc(p.name)}<span class="age">${esc([p.brand, p.model].filter(Boolean).join(" · "))}</span>` },
    { k: "category", t: "หมวด" }, { k: "onHand", t: "คงเหลือ", type: "num" }, { k: "available", t: "พร้อมขาย", type: "num" },
    { k: "onOrder", t: "กำลังมา", type: "num" }, { k: "rop", t: "จุดสั่ง", type: "num" }, { k: "cost", t: "ทุนเฉลี่ย", type: "money" },
    { k: "price", t: "ราคา", type: "money" }, { k: "st", t: "สถานะ", type: "badge", tones: ST },
    { t: "", csv: false, sort: false, html: p => `<button class="btn sm" data-mv="${p.id}">รับ / จ่าย</button> <button class="btn sm" data-gp="${p.id}">GP</button>` }],
  title: "สินค้า", unit: "รายการ", csvName: "Stock", empty: "ยังไม่มีสินค้า กด + สินค้า เพื่อเพิ่ม", sort: { k: "sku" },
  actions: [{ t: "ตรวจ GP", on: () => openGp() }, { t: "รับ / จ่าย / ปรับ", on: () => openMove() }, { t: "+ สินค้า", cls: "primary", on: () => openProduct() }],
  onRow: p => openProduct(p),
});
const hist = ListView($("histList"), {
  search: { ph: "SKU เอกสาร ลูกค้า หมายเหตุ", keys: ["sku", "doc", "customer", "note", "by"] },
  selects: [{ k: "sku", label: "SKU", all: "ทุกรายการ" }],
  dates: { k: "date", label: "วันที่" },
  chips: { k: "type", label: "ประเภท", tones: MT },
  kpis: Object.entries(MT).map(([k, v]) => ({ l: v[0], tone: v[1], f: m => m.type === k, v: rs => rs.reduce((a, m) => a + Math.abs(m.qty), 0), s: rs => rs.length + " ครั้ง" })),
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "type", t: "ประเภท", type: "badge", tones: MT }, { k: "sku", t: "SKU", type: "key" },
    { k: "qty", t: "จำนวน", type: "num" }, { k: "cost", t: "ทุน", type: "money" }, { k: "doc", t: "เอกสาร" }, { k: "customer", t: "ลูกค้า", type: "cust" },
    { k: "note", t: "หมายเหตุ", wrap: true }, { k: "by", t: "ผู้บันทึก" }],
  title: "ความเคลื่อนไหว", unit: "รายการ", csvName: "Stock_Moves", empty: "ยังไม่มีความเคลื่อนไหว", sort: { k: "date", desc: true },
});
const sold = ListView($("soldList"), {
  search: { ph: "Invoice QN SKU ลูกค้า", keys: ["invoice", "qn", "sku", "customer", "sale"] },
  selects: [{ k: "sale", label: "Sale", all: "ทุกคน" }],
  dates: { k: "date", label: "วันที่" },
  kpis: [{ l: "ยอดขาย", tone: "brand", v: rs => rs.reduce((a, s) => a + s.qty * s.price, 0), money: true, s: rs => rs.length + " บรรทัด" }],
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "invoice", t: "Invoice", type: "key" }, { k: "qn", t: "QN" }, { k: "customer", t: "ลูกค้า", type: "cust" },
    { k: "sku", t: "SKU" }, { k: "qty", t: "จำนวน", type: "num" }, { k: "price", t: "ราคา/หน่วย", type: "money" },
    { k: "total", t: "ยอด", type: "money" }, { k: "sale", t: "Sale" }],
  title: "ขายสินค้า", unit: "บรรทัด", sum: "total", csvName: "Product_Sales", empty: "ยังไม่มีการขาย", sort: { k: "date", desc: true },
});
async function reload() {
  D = await api("data");
  D.products.forEach(p => { p.st = stockOf(p); });
  (D.sales || []).forEach(s => { s.total = Math.round(s.qty * s.price * 100) / 100; });
  $("asof").textContent = "ข้อมูล ณ " + (D.asof || "") + " · " + D.products.length + " รายการ";
  $("cat").innerHTML = D.categories.map(c => `<option value="${c.id}">${esc(c.name)} (GP ขั้นต่ำ ${c.minGp}%)</option>`).join("");
  const opts = D.products.map(p => `<option value="${p.id}">${esc(p.sku)} · ${esc(p.name)}</option>`).join("");
  $("mProd").innerHTML = opts; $("gProd").innerHTML = opts;
  stock.set(D.products); hist.set(D.moves); sold.set(D.sales || []);
}
function openProduct(p) {
  $("sku").value = p ? p.sku : ""; $("sku").disabled = !!p; $("name").value = p ? p.name : ""; $("brand").value = p ? p.brand || "" : "";
  $("model").value = p ? p.model || "" : ""; $("unit").value = p ? p.unit : "ชิ้น"; $("price").value = p ? p.price : 0; $("rop").value = p ? p.rop : 0;
  if (p) $("cat").value = p.categoryId;
  dP.open();
}
function openMove(id) { if (id) $("mProd").value = id; ["mDoc", "mCust", "mNote"].forEach(k => { $(k).value = ""; }); $("mQty").value = 1; dM.open(); }
function openGp(id) { if (id) { $("gProd").value = id; const p = D.products.find(x => x.id === +id); if (p) $("gPrice").value = p.price; } $("gOut").innerHTML = ""; dG.open(); }
$("stockList").addEventListener("click", e => {
  const m = e.target.closest("button[data-mv]"), g = e.target.closest("button[data-gp]");
  if (m) openMove(m.dataset.mv); if (g) openGp(g.dataset.gp);
});
async function run(dlg, fn) {
  document.body.classList.add("busy");
  try { await fn(); dlg.close(); await reload(); } catch (e) { dlg.err(e.message); } finally { document.body.classList.remove("busy"); }
}
$("bSave").onclick = () => run(dP, () => api("product", { sku: $("sku").value, name: $("name").value, categoryId: +$("cat").value, brand: $("brand").value, model: $("model").value, unit: $("unit").value, price: +$("price").value, rop: +$("rop").value }));
$("bIn").onclick = () => run(dM, () => api("receive", { id: +$("mProd").value, qty: +$("mQty").value, cost: +$("mCost").value, doc: $("mDoc").value, note: $("mNote").value }));
$("bOut").onclick = () => run(dM, async () => { const me = await window.authReady; return api("issue", { id: +$("mProd").value, qty: +$("mQty").value, price: +$("mPrice").value, invoice: $("mDoc").value, customer: $("mCust").value, sale: me.saleName || me.name }); });
$("bAdj").onclick = () => run(dM, () => api("adjust", { id: +$("mProd").value, qty: +$("mQty").value, note: $("mNote").value }));
$("bGp").onclick = async () => {
  try {
    dG.err("");
    const g = await api("gp", { id: +$("gProd").value, price: +$("gPrice").value, qty: +$("gQty").value });
    ListView.kpis($("gOut"), [
      { l: "GP", v: g.gp == null ? "-" : g.gp + "%", s: "เกณฑ์ " + g.minGp + "%", tone: g.needApproval ? "danger" : "success" },
      { l: "ทุน", v: g.cost, money: true, tone: "brand" },
      { l: "ราคาต่ำสุดไม่ต้องอนุมัติ", v: g.floor, money: true, tone: "info" },
      { l: "พร้อมขาย", v: g.available, s: g.short ? "สต็อกไม่พอ" : "", tone: g.short ? "warning" : "teal" },
    ]);
    $("gOut").insertAdjacentHTML("afterend", "");
    $("gOut").insertAdjacentHTML("beforeend", `<div class="hint ${g.needApproval ? "danger" : "info"}" style="grid-column:1/-1;margin:0">${g.needApproval ? `<b>ต้องขออนุมัติ</b> เพราะต่ำกว่าเกณฑ์ ส่งคำขอได้ที่ <a href="gp.html">อนุมัติ GP</a>` : "ผ่านเกณฑ์ GP"}</div>`);
  } catch (e) { dG.err(e.message); }
};
try { await reload(); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
