(async function () {
"use strict";
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const $ = id => document.getElementById(id);
const ST = { P: "รออนุมัติ", A: "อนุมัติ", R: "ปฏิเสธ" };
const user = () => $("uName").value.trim();
$("uName").value = localStorage.getItem("status_user") || "";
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
  const pending = D.queue.filter(x => x.st === "P");
  $("asof").textContent = pending.length + " รายการรออนุมัติ";
  $("main").innerHTML = `<div class="panel grid">
    <div><label>รหัสสินค้า (ProductId)</label><input id="pid" type="number"></div>
    <div><label>ราคาที่ขอ</label><input id="price" type="number"></div>
    <div><label>เหตุผล</label><input id="reason"></div>
    <div><button class="btn primary" id="bAsk">ส่งขออนุมัติ</button></div>
  </div>
  <div class="panel" style="padding:0"><table><thead><tr><th>SKU</th><th>ราคา</th><th class="r">GP%</th><th class="r">เกณฑ์</th><th>สถานะ</th><th>เหตุผล</th><th></th></tr></thead>
    <tbody>${D.queue.map(x => `<tr><td>${esc(x.sku)}</td><td class="r">${x.price}</td><td class="r">${x.gp}</td><td class="r">${x.minGp}</td><td>${ST[x.st] || esc(x.st)}</td><td>${esc(x.reason)}</td>
      <td>${x.st === "P" ? `<button class="btn" data-id="${x.id}" data-d="A">อนุมัติ</button> <button class="btn" data-id="${x.id}" data-d="R">ปฏิเสธ</button>` : esc(x.approvedBy || "")}</td></tr>`).join("")
      || `<tr><td colspan="7" class="note">ยังไม่มีคำขอ</td></tr>`}</tbody></table></div>
  <p class="note">ขายที่เกิดแล้วและกำไรต่ำกว่าเกณฑ์ ${D.low.length} รายการ</p>`;
  $("bAsk").onclick = () => run(() => api("gp-request", { id: +$("pid").value, price: +$("price").value, reason: $("reason").value }));
  $("main").querySelectorAll("button[data-d]").forEach(b => b.onclick = () => run(() => api("gp-decide", { id: +b.dataset.id, decision: b.dataset.d })));
}
async function run(fn) { try { await fn(); await reload(); } catch (e) { alert(e.message); } }
async function reload() { D = await api("gp-queue"); draw(); }
try { await reload(); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
