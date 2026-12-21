/* สินค้ากลุ่ม 2 : สต็อกผ่าน /api/product */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, fmt = ListView.num, fmtM = ListView.money;
/* รับ / จ่าย / ปรับยอด และเพิ่มสินค้า : เจ้าหน้าที่ ผู้จัดการ ผู้ดูแลระบบ (ตรงกับสิทธิ์ใน server.js) */
const AU = await window.authReady.catch(() => ({ roles: [] }));
const CAN_STOCK = (AU.roles || []).some(r => ["STAFF", "SALES_MGR", "GM", "MD", "ADMIN"].includes(r));
/* ขอซื้อได้ตามสิทธิ์ของหน้าจัดซื้อ (procurement/perm.js ASK) */
const CAN_PR = (AU.roles || []).some(r => ["SALE", "STAFF", "TECH", "ACCOUNT", "SALES_MGR", "GM", "MD", "ADMIN"].includes(r));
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
  search: { ph: "SKU ชื่อ ยี่ห้อ รุ่น", keys: ["sku", "name", "brand", "model"], scan: true },
  selects: [{ k: "category", label: "หมวด", all: "ทุกหมวด" }, { k: "supplierName", label: "ผู้ขาย", all: "ทุกผู้ขาย" }, { k: "brand", label: "ยี่ห้อ", all: "ทุกยี่ห้อ" }],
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
    { k: "onOrder", t: "กำลังมา", type: "num", html: p => fmt(p.onOrder) + (p.openPr > 0 ? `<span class="age">ขอซื้อค้าง ${fmt(p.openPr)}</span>` : "") }, { k: "rop", t: "จุดสั่ง", type: "num" }, { k: "cost", t: "ทุนเฉลี่ย", type: "money" },
    { k: "price", t: "ราคา", type: "money" }, { k: "st", t: "สถานะ", type: "badge", tones: ST },
    { t: "", csv: false, sort: false, html: p => `<button class="btn sm" data-mv="${p.id}">รับ / จ่าย</button> <button class="btn sm" data-gp="${p.id}">GP</button>` }],
  title: "สินค้า", unit: "รายการ", csvName: "Stock", empty: "ยังไม่มีสินค้า กด + สินค้า เพื่อเพิ่ม", sort: { k: "sku" },
  actions: [{ t: "ตรวจ GP", on: () => openGp() }].concat(CAN_STOCK ? [{ t: "รับ / จ่าย / ปรับ", on: () => openMove() }, { t: "+ สินค้า", cls: "primary", on: () => openProduct() }] : []),
  onRow: p => openProduct(p),
  /* ติ๊กสินค้าที่ต่ำกว่าจุดสั่ง (ยังไม่มีใบขอซื้อค้าง) แล้วออกใบขอซื้อพร้อมกัน */
  select: CAN_PR ? { can: lowNoPr, actions: [{ t: "ขอซื้อที่เลือก", cls: "primary", on: openPr }] } : null,
});
function lowNoPr(p) { return p.active && (p.st === "LOW" || p.st === "OUT") && !(p.openPr > 0); }
const suggestQty = p => Math.max(1, Math.ceil(p.rop * 2 - p.available - p.onOrder));
let prRows = [];
const dPr = ListView.dialog("dlgPr", { draft: false });
function openPr(rows) {
  prRows = rows.filter(lowNoPr);
  if (!prRows.length) { alert("เลือกสินค้าที่ต่ำกว่าจุดสั่งและยังไม่มีใบขอซื้อค้าง"); return; }
  $("prNeed").value = ymdShift(D.asof || new Date().toLocaleDateString("sv-SE"), 14);
  $("prRows").innerHTML = prRows.map((p, i) => `<tr><td><b>${esc(p.sku)}</b></td><td class="wrap">${esc(p.name)}</td><td class="r">${fmt(p.available)}</td><td class="r">${fmt(p.onOrder)}</td><td class="r">${fmt(p.rop)}</td>
    <td class="r"><input type="number" min="1" step="1" style="width:80px" data-prq="${i}" value="${suggestQty(p)}"></td><td class="r" data-pre="${i}">${fmtM(suggestQty(p) * p.cost)}</td></tr>`).join("");
  dPr.open();
}
$("prRows").addEventListener("input", e => {
  const i = e.target.dataset.prq; if (i == null) return;
  $("prRows").querySelector(`[data-pre="${i}"]`).textContent = fmtM((+e.target.value || 0) * prRows[+i].cost);
});
$("bPr").onclick = async () => {
  const btn = $("bPr"); dPr.err(""); btn.disabled = true;
  const done = [], fail = [];
  try {
    for (const [i, p] of prRows.entries()) {
      const qty = +$("prRows").querySelector(`[data-prq="${i}"]`).value;
      if (!(qty > 0)) { fail.push(p.sku + " : จำนวนต้องมากกว่า 0"); continue; }
      try {
        const r = await fetch("/api/procurement/pr", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: p.id, qty, need: $("prNeed").value, desc: `${p.sku} ${p.name} (ต่ำกว่าจุดสั่ง ${fmt(p.rop)})`.slice(0, 200), est: Math.round(qty * p.cost * 100) / 100 }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.ok === false) throw new Error(j.error || r.status);
        done.push(p.sku);
      } catch (err) { fail.push(p.sku + " : " + err.message); }
    }
    if (fail.length) dPr.err("ส่งไม่ได้ " + fail.length + " รายการ : " + fail.join(" · "));
    else dPr.close();
    if (done.length) { alert("ออกใบขอซื้อแล้ว " + done.length + " รายการ ดูได้ที่หน้าจัดซื้อ"); stock.clearPicked(); await reload(); }
  } finally { btn.disabled = false; }
};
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
const MO = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
function ymdShift(iso, days) {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  const dt = new Date(y || 2000, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  return dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
}
function monthKeys(iso) {
  const [y, m] = String(iso || "").split("-").map(Number);
  const out = [];
  for (let i = 11; i >= 0; i--) {
    const dt = new Date(y || 2000, (m || 1) - 1 - i, 1);
    out.push(dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0"));
  }
  return out;
}
function hbars(rows) {
  if (!rows.length) return `<p class="note">ยังไม่มีข้อมูล</p>`;
  const max = Math.max(1, ...rows.map(r => r.v));
  return rows.map(r => `<div class="hbar"><span>${esc(r.t)}</span><span class="track"><i style="width:${Math.max(0, r.v) / max * 100}%"></i></span><b>${fmtM(r.v)}</b></div>`).join("");
}
function renderOv() {
  const keys = monthKeys(D.asof);
  const by = new Map((D.months || []).map(m => [m.ym, m]));
  const series = keys.map(k => by.get(k) || { sales: 0, gp: 0 });
  const max = Math.max(1, ...series.map(m => Math.max(m.sales, Math.max(0, m.gp))));
  const bars = keys.map((k, i) => {
    const m = series[i];
    const sh = Math.max(0, m.sales) / max * 100, gh = Math.max(0, m.gp) / max * 100;
    const label = MO[(+k.slice(5)) - 1] || k;
    return `<div class="b" title="${esc(k)} ขาย ${fmtM(m.sales)} กำไร ${fmtM(m.gp)}"><div class="pair"><span class="sl" style="height:${sh}%"></span><span class="gp" style="height:${gh}%"></span></div><div class="m">${label}</div></div>`;
  }).join("");
  const cats = new Map();
  for (const p of D.products) cats.set(p.category, (cats.get(p.category) || 0) + p.onHand * p.cost);
  const catRows = [...cats.entries()].map(([t, v]) => ({ t, v })).sort((a, b) => b.v - a.v);
  const top = (D.top || []).map(x => ({ t: x.sku + " " + x.name, v: x.amt }));
  const cut = ymdShift(D.asof, -180);
  const slow = D.products.filter(p => p.onHand > 0 && (!p.lastSale || p.lastSale < cut))
    .sort((a, b) => b.onHand * b.cost - a.onHand * a.cost).slice(0, 12);
  const slowHtml = slow.length ? `<div class="gridwrap"><table class="grid"><thead><tr><th>SKU</th><th>สินค้า</th><th>ขายล่าสุด</th><th class="r">คงเหลือ</th><th class="r">มูลค่าทุน</th></tr></thead><tbody>${slow.map(p => `<tr><td>${esc(p.sku)}</td><td class="wrap">${esc(p.name)}</td><td>${esc(p.lastSale || "ไม่เคยขาย")}</td><td class="r">${fmt(p.onHand)}</td><td class="r">${fmtM(p.onHand * p.cost)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="note">ไม่มีสินค้าค้างสต็อกที่ไม่ได้ขายใน 180 วัน</p>`;
  $("ovBody").innerHTML = `<div class="panel"><div class="lg"><span><i class="sl"></i>ยอดขาย</span><span><i class="gp"></i>กำไรขั้นต้น</span></div><div class="bars">${bars}</div><p class="note">12 เดือนล่าสุด รวมทุกรายการขาย</p></div>
    <div class="ov"><div class="panel"><h2>ขายดี 12 เดือน</h2>${hbars(top)}</div><div class="panel"><h2>มูลค่าสต็อกตามหมวด</h2>${hbars(catRows)}</div></div>
    <div class="panel"><h2>สต็อกไม่เคลื่อนไหว</h2><p class="note">คงเหลือมากกว่า 0 และไม่ได้ขายตั้งแต่ ${esc(cut)} หรือไม่เคยขาย</p>${slowHtml}</div>`;
}
async function reload() {
  D = await api("data");
  const names = new Map((D.suppliers || []).map(s => [s.code, s.name]));
  D.products.forEach(p => { p.st = stockOf(p); p.supplierName = names.get(p.supplier) || ""; });
  (D.sales || []).forEach(s => { s.total = Math.round(s.qty * s.price * 100) / 100; });
  $("asof").textContent = "ข้อมูล ณ " + window.fmtDate(D.asof) + " · " + D.products.length + " รายการ";
  $("cat").innerHTML = D.categories.map(c => `<option value="${c.id}">${esc(c.name)} (GP ขั้นต่ำ ${c.minGp}%)</option>`).join("");
  $("sup").innerHTML = `<option value="">ไม่ระบุ</option>` + (D.suppliers || []).map(s => `<option value="${esc(s.code)}">${esc(s.name)}</option>`).join("");
  const opts = D.products.map(p => `<option value="${p.id}">${esc(p.sku)} · ${esc(p.name)}</option>`).join("");
  $("mProd").innerHTML = opts; $("gProd").innerHTML = opts;
  renderOv();
  stock.set(D.products); hist.set(D.moves); sold.set(D.sales || []);
}
function openProduct(p) {
  $("sku").value = p ? p.sku : ""; $("sku").disabled = !!p; $("name").value = p ? p.name : ""; $("brand").value = p ? p.brand || "" : "";
  $("model").value = p ? p.model || "" : ""; $("unit").value = p ? p.unit : "ชิ้น"; $("price").value = p ? p.price : 0; $("rop").value = p ? p.rop : 0;
  $("cycle").value = p ? p.cycle || 0 : 0;
  if (p && p.supplier && ![...$("sup").options].some(o => o.value === p.supplier)) $("sup").insertAdjacentHTML("beforeend", `<option value="${esc(p.supplier)}">${esc(p.supplier)}</option>`);
  $("sup").value = p && p.supplier ? p.supplier : "";
  if (p) $("cat").value = p.categoryId;
  dP.open();
}
function openMove(id) { if (id) $("mProd").value = id; ["mDoc", "mCust", "mNote"].forEach(k => { $(k).value = ""; }); $("mQty").value = 1; dM.open(); }
function openGp(id) { if (id) { $("gProd").value = id; const p = D.products.find(x => x.id === +id); if (p) $("gPrice").value = p.price; } $("gDisc").value = 0; $("gOut").innerHTML = ""; dG.open(); }
$("stockList").addEventListener("click", e => {
  const m = e.target.closest("button[data-mv]"), g = e.target.closest("button[data-gp]");
  if (m) openMove(m.dataset.mv); if (g) openGp(g.dataset.gp);
});
async function run(dlg, fn) {
  document.body.classList.add("busy");
  try { await fn(); dlg.close(); await reload(); } catch (e) { dlg.err(e.message); } finally { document.body.classList.remove("busy"); }
}
$("bSave").onclick = () => run(dP, () => api("product", { sku: $("sku").value, name: $("name").value, categoryId: +$("cat").value, brand: $("brand").value, model: $("model").value, unit: $("unit").value, supplier: $("sup").value, cycle: +$("cycle").value, price: +$("price").value, rop: +$("rop").value }));
$("bIn").onclick = () => run(dM, () => api("receive", { id: +$("mProd").value, qty: +$("mQty").value, cost: +$("mCost").value, doc: $("mDoc").value, note: $("mNote").value }));
$("bOut").onclick = () => run(dM, async () => { const me = await window.authReady; return api("issue", { id: +$("mProd").value, qty: +$("mQty").value, price: +$("mPrice").value, invoice: $("mDoc").value, customer: $("mCust").value, sale: me.saleName || me.name }); });
$("bAdj").onclick = () => run(dM, () => api("adjust", { id: +$("mProd").value, qty: +$("mQty").value, note: $("mNote").value }));
$("bGp").onclick = async () => {
  try {
    dG.err("");
    const disc = Math.min(100, Math.max(0, +$("gDisc").value || 0));
    const net = Math.round(+$("gPrice").value * (1 - disc / 100) * 100) / 100;
    const g = await api("gp", { id: +$("gProd").value, price: net, qty: +$("gQty").value });
    ListView.kpis($("gOut"), [
      { l: "GP", v: g.gp == null ? "-" : g.gp + "%", s: "เกณฑ์ " + g.minGp + "%", tone: g.needApproval ? "danger" : "success" },
      { l: "ทุน", v: g.cost, money: true, tone: "brand" },
      { l: "ราคาต่ำสุดไม่ต้องอนุมัติ", v: g.floor, money: true, tone: "info" },
      { l: "พร้อมขาย", v: g.available, s: g.short ? "สต็อกไม่พอ" : "", tone: g.short ? "warning" : "teal" },
    ]);
    $("gOut").insertAdjacentHTML("afterend", "");
    $("gOut").insertAdjacentHTML("beforeend", `<div class="hint ${g.needApproval ? "danger" : "info"}" style="grid-column:1/-1;margin:0">${disc ? `ราคาสุทธิหลังส่วนลด ${fmtM(net)} · ` : ""}${g.needApproval ? `<b>ต้องขออนุมัติ</b> เพราะต่ำกว่าเกณฑ์ ส่งคำขอได้ที่ <a href="gp.html">อนุมัติ GP</a>` : "ผ่านเกณฑ์ GP"}</div>`);
  } catch (e) { dG.err(e.message); }
};
try { await reload(); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
