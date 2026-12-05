(async function () {
"use strict";
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const $ = id => document.getElementById(id);
const ST = { C: "ติดต่อแล้ว", O: "ได้สั่ง", X: "ไม่สั่งแล้ว" };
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
  $("asof").textContent = D.rows.length + " รายการ";
  $("main").innerHTML = `<div class="panel" style="padding:0"><table><thead><tr>
    <th>ลูกค้า</th><th>SKU</th><th>ซื้อล่าสุด</th><th>ครบรอบ</th><th class="r">อีก (วัน)</th><th>ติดตาม</th><th></th>
  </tr></thead><tbody>${D.rows.map(x => `<tr><td>${esc(x.cid)}</td><td>${esc(x.sku)}</td><td>${esc(x.last)}</td><td>${esc(x.due)}</td><td class="r">${x.days}</td><td>${ST[x.follow] || ""}</td>
    <td><button class="btn" data-i="${esc(x.cid)}|${x.id}|${esc(x.last)}">ติดต่อแล้ว</button></td></tr>`).join("")
    || `<tr><td colspan="7" class="note">ยังไม่มีลูกค้าที่ถึงรอบ สินค้าต้องมีรอบใช้งานและมีการขายแล้ว</td></tr>`}</tbody></table></div>`;
  $("main").querySelectorAll("button[data-i]").forEach(b => b.onclick = () => {
    const [customer, id, last] = b.dataset.i.split("|");
    run(() => api("reorder", { customer, id: +id, last, status: "C" }));
  });
}
async function run(fn) { try { await fn(); await reload(); } catch (e) { alert(e.message); } }
async function reload() { D = await api("reorder"); draw(); }
try { await reload(); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
