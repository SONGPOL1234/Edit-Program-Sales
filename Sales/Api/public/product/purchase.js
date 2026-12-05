(async function () {
"use strict";
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const $ = id => document.getElementById(id);
const money = v => (+v || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const user = () => $("uName").value.trim();
$("uName").value = localStorage.getItem("status_user") || localStorage.getItem("quotation_user") || "";
async function api(path, body) {
  const r = await fetch("/api/product/" + path, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json", "X-User": encodeURIComponent(user()) }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || r.status);
  return j;
}
let D;
function draw() {
  $("asof").textContent = D.suggest.length + " รายการที่ควรสั่ง · " + D.orders.length + " ใบสั่ง";
  const sup = D.suppliers.map(s => `<option value="${esc(s.code)}">${esc(s.code)} ${esc(s.name)}</option>`).join("");
  $("main").innerHTML = `<div class="panel grid">
    <div><label>รหัสผู้ขาย</label><input id="sCode"></div>
    <div><label>ชื่อผู้ขาย</label><input id="sName"></div>
    <div><label>ระยะส่ง (วัน)</label><input id="sLead" type="number" value="14"></div>
    <div><button class="btn" id="bSup">บันทึกผู้ขาย</button></div>
    <div><label>สร้างใบสั่งจากรายการแนะนำ</label><select id="poSup">${sup}</select></div>
    <div><button class="btn primary" id="bPo">สร้างใบสั่ง</button></div>
  </div>
  <div class="panel" style="padding:0"><table><thead><tr><th>SKU</th><th>สินค้า</th><th>ผู้ขาย</th><th class="r">พร้อมขาย</th><th class="r">จุดสั่ง</th><th class="r">ควรสั่ง</th></tr></thead>
    <tbody>${D.suggest.map(s => `<tr><td>${esc(s.sku)}</td><td>${esc(s.name)}</td><td>${esc(s.supplierName)}</td><td class="r">${money(s.available)}</td><td class="r">${money(s.rop)}</td><td class="r">${money(s.suggest)}</td></tr>`).join("") || `<tr><td colspan="6" class="note">ไม่มีสินค้าที่ต่ำกว่าจุดสั่งซื้อและมีผู้ขาย</td></tr>`}</tbody></table></div>
  <div class="panel" style="padding:0"><table><thead><tr><th>ใบสั่ง</th><th>ผู้ขาย</th><th>สถานะ</th><th>บรรทัด</th><th></th></tr></thead>
    <tbody>${D.orders.map(o => `<tr><td>${esc(o.no)}</td><td>${esc(o.supplier)}</td><td>${esc(o.st)}</td><td>${o.lines.map(l => esc(l.sku) + " " + l.qty).join(", ")}</td>
      <td>${o.st !== "RECEIVED" && o.st !== "CANCEL" ? `<button class="btn" data-no="${esc(o.no)}">รับของทั้งใบ</button>` : ""}</td></tr>`).join("")}</tbody></table></div>`;
  $("bSup").onclick = () => run(() => api("supplier", { code: $("sCode").value, name: $("sName").value, lead: +$("sLead").value }));
  $("bPo").onclick = () => run(() => api("po", { supplier: $("poSup").value }));
  $("main").querySelectorAll("button[data-no]").forEach(b => b.onclick = () => {
    const o = D.orders.find(x => x.no === b.dataset.no);
    run(() => api("receive-po", { no: o.no, doc: o.no, lines: o.lines.filter(l => l.qty > l.received).map(l => ({ line: l.line, qty: l.qty - l.received, cost: l.cost })) }));
  });
}
async function run(fn) { try { await fn(); await reload(); } catch (e) { alert(e.message); } }
async function reload() { D = await api("purchase"); draw(); }
try { await reload(); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
