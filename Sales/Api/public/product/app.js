/* สินค้ากลุ่ม 2 : สต็อกผ่าน /api/product */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = v => (+v || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const fmtM = v => (+v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const USER_KEY = "status_user";
function userName() { return ($("uName") && $("uName").value.trim()) || localStorage.getItem("quotation_user") || ""; }
async function api(path, body) {
  const opt = body === undefined ? { headers: {} } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  opt.headers["X-User"] = encodeURIComponent(userName());
  let r;
  try { r = await fetch("/api/product/" + path, opt); }
  catch (e) { throw new Error("ติดต่อเซิร์ฟเวอร์ไม่ได้"); }
  const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok || j.ok === false) throw new Error(j.error || ("HTTP " + r.status));
  return j;
}
let busyN = 0;
const busy = on => { busyN += on ? 1 : -1; document.body.classList.toggle("busy", busyN > 0); };
$("uName").value = localStorage.getItem(USER_KEY) || localStorage.getItem("quotation_user") || "";
$("uName").addEventListener("change", () => { try { localStorage.setItem(USER_KEY, $("uName").value.trim()); } catch (e) {} });

let D;
async function reload() {
  D = await api("data");
  $("asof").textContent = "ข้อมูล ณ " + (D.asof || "") + " · " + D.products.length + " รายการ";
  draw();
}
function stockOf(p) {
  if (p.onHand <= 0) return "OUT";
  if (p.available + p.onOrder < p.rop) return "LOW";
  if (p.available < p.rop) return "INCOMING";
  return "OK";
}
const ST = { OK: "ปกติ", LOW: "ต่ำกว่าจุดสั่ง", INCOMING: "มีของกำลังมา", OUT: "หมด" };
function opts(list, val) { return list.map(p => `<option value="${p.id}" ${p.id === val ? "selected" : ""}>${esc(p.sku)} · ${esc(p.name)}</option>`).join(""); }
function catOpts() { return D.categories.map(c => `<option value="${c.id}">${esc(c.name)} (GP ขั้นต่ำ ${c.minGp}%)</option>`).join(""); }

function draw() {
  $("stock").innerHTML = `<div class="panel"><b>เพิ่ม / แก้สินค้า</b>
    <div class="grid" style="margin-top:8px">
      <div><label>รหัส SKU</label><input id="sku"></div>
      <div><label>ชื่อสินค้า</label><input id="name"></div>
      <div><label>หมวด</label><select id="cat">${catOpts()}</select></div>
      <div><label>ราคาขาย</label><input id="price" type="number" min="0" step="0.01" value="0"></div>
      <div><label>ยี่ห้อ</label><input id="brand"></div>
      <div><label>รุ่น</label><input id="model"></div>
      <div><label>หน่วย</label><input id="unit" value="ชิ้น"></div>
      <div><label>จุดสั่งซื้อ</label><input id="rop" type="number" min="0" step="1" value="0"></div>
    </div>
    <div style="margin-top:8px"><button class="btn primary" id="bSave">บันทึกสินค้า</button></div></div>
    <div class="panel" style="padding:0;overflow:auto"><table><thead><tr>
      <th>SKU</th><th>ชื่อ</th><th>หมวด</th><th class="r">คงเหลือ</th><th class="r">พร้อมขาย</th><th class="r">ทุนเฉลี่ย</th><th class="r">ราคา</th><th>สถานะ</th>
    </tr></thead><tbody>${D.products.map(p => `<tr><td><b>${esc(p.sku)}</b></td><td>${esc(p.name)}</td><td>${esc(p.category)}</td>
      <td class="r">${fmt(p.onHand)}</td><td class="r">${fmt(p.available)}</td><td class="r">${fmtM(p.cost)}</td><td class="r">${fmtM(p.price)}</td>
      <td><span class="badge ${stockOf(p)}">${ST[stockOf(p)]}</span></td></tr>`).join("")
      || `<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--muted)">ยังไม่มีสินค้า เพิ่มรายการด้านบนได้เลย</td></tr>`}
    </tbody></table></div>`;
  $("bSave").onclick = saveProduct;

  const plist = opts(D.products);
  $("move").innerHTML = `<div class="panel grid">
    <div><label>สินค้า</label><select id="mProd">${plist}</select></div>
    <div><label>จำนวน</label><input id="mQty" type="number" step="0.01" value="1"></div>
    <div><label>ต้นทุน/หน่วย (รับเข้า)</label><input id="mCost" type="number" step="0.01" value="0"></div>
    <div><label>ราคาขาย (จ่ายออก)</label><input id="mPrice" type="number" step="0.01" value="0"></div>
    <div><label>เลขเอกสาร / Invoice</label><input id="mDoc"></div>
    <div><label>รหัสลูกค้า (จ่ายออก)</label><input id="mCust" placeholder="เช่น C00118"></div>
    <div style="grid-column:span 2"><label>หมายเหตุ (ปรับยอดต้องใส่)</label><input id="mNote"></div>
    <div><button class="btn primary" id="bIn">รับเข้า</button></div>
    <div><button class="btn" id="bOut">จ่ายออก / ขาย</button></div>
    <div><button class="btn" id="bAdj">ปรับยอด</button></div>
  </div>`;
  $("bIn").onclick = () => run("receive", { id: +$("mProd").value, qty: +$("mQty").value, cost: +$("mCost").value, doc: $("mDoc").value, note: $("mNote").value });
  $("bOut").onclick = () => run("issue", { id: +$("mProd").value, qty: +$("mQty").value, price: +$("mPrice").value, invoice: $("mDoc").value, customer: $("mCust").value, sale: userName() });
  $("bAdj").onclick = () => run("adjust", { id: +$("mProd").value, qty: +$("mQty").value, note: $("mNote").value });

  $("gp").innerHTML = `<div class="panel grid">
    <div><label>สินค้า</label><select id="gProd">${plist}</select></div>
    <div><label>ราคาที่จะเสนอ</label><input id="gPrice" type="number" step="0.01" value="0"></div>
    <div><label>จำนวน</label><input id="gQty" type="number" step="0.01" value="1"></div>
    <div style="align-self:end"><button class="btn primary" id="bGp">ตรวจ GP</button></div>
  </div><div class="panel" id="gOut">ผลจะแสดงที่นี่</div>`;
  $("bGp").onclick = checkGp;

  const MT = { GR: "รับเข้า", IS: "จ่ายออก", ADJ: "ปรับยอด" };
  $("hist").innerHTML = `<div class="panel" style="padding:0;overflow:auto"><table><thead><tr>
    <th>วันที่</th><th>ประเภท</th><th>SKU</th><th class="r">จำนวน</th><th class="r">ทุน</th><th>เอกสาร</th><th>ลูกค้า</th><th>หมายเหตุ</th><th>ผู้บันทึก</th>
  </tr></thead><tbody>${D.moves.map(m => `<tr><td>${esc(m.date)}</td><td>${MT[m.type] || esc(m.type)}</td><td>${esc(m.sku)}</td>
    <td class="r">${fmt(m.qty)}</td><td class="r">${fmtM(m.cost)}</td><td>${esc(m.doc)}</td><td>${esc(m.customer)}</td><td>${esc(m.note)}</td><td>${esc(m.by)}</td></tr>`).join("")
    || `<tr><td colspan="9" style="padding:20px;color:var(--muted)">ยังไม่มีความเคลื่อนไหว</td></tr>`}</tbody></table></div>`;
}
async function saveProduct() {
  busy(true);
  try {
    await api("product", { sku: $("sku").value, name: $("name").value, categoryId: +$("cat").value, brand: $("brand").value, model: $("model").value, unit: $("unit").value, price: +$("price").value, rop: +$("rop").value });
    await reload();
  } catch (e) { alert(e.message); }
  finally { busy(false); }
}
async function run(path, body) {
  busy(true);
  try { await api(path, body); await reload(); }
  catch (e) { alert(e.message); }
  finally { busy(false); }
}
async function checkGp() {
  busy(true);
  try {
    const g = await api("gp", { id: +$("gProd").value, price: +$("gPrice").value, qty: +$("gQty").value });
    $("gOut").innerHTML = `<b>${esc(g.sku)}</b> ${esc(g.name)} · ทุน ${fmtM(g.cost)} · GP ${g.gp == null ? "-" : g.gp + "%"} · เกณฑ์ ${g.minGp}% · ราคาต่ำสุดที่ไม่ต้องอนุมัติ ${fmtM(g.floor)}<br>
      ${g.needApproval ? "<b>ต้องขออนุมัติ</b> เพราะต่ำกว่าเกณฑ์" : "ผ่านเกณฑ์ GP"} · พร้อมขาย ${fmt(g.available)}${g.short ? " · สต็อกไม่พอ" : ""}`;
  } catch (e) { alert(e.message); }
  finally { busy(false); }
}
document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => {
  document.querySelectorAll(".tabs button").forEach(x => x.classList.toggle("on", x === b));
  ["stock", "move", "gp", "hist"].forEach(id => $(id).style.display = b.dataset.t === id ? "" : "none");
});
try { await reload(); }
catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
