(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
async function api(path, body) {
  const r = await fetch("/api/procurement" + path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || r.status);
  return j;
}
function table(cols, rows) {
  if (!rows.length) return `<p class="note">ไม่มีรายการ</p>`;
  return `<div class="gridwrap"><table class="grid"><thead><tr>${cols.map(c => `<th>${esc(c.t)}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${cols.map(c => `<td>${c.html ? c.html(r) : esc(r[c.k])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function poLink(no) {
  return no ? `<a href="../product/purchase.html#po&no=${encodeURIComponent(no)}"><b>${esc(no)}</b></a>` : "";
}
async function load() {
  const d = await api("/today");
  $("asof").textContent = (d.wait || []).length + " รออนุมัติ · " + (d.lateRows || []).length + " เลยกำหนด · " + (d.due || []).length + " เจ้าหนี้ใกล้ครบ · " + (d.holds || []).length + " รออนุมัติราคา";
  $("wait").innerHTML = table([
    { t: "ใบสั่ง", html: r => poLink(r.no) }, { t: "ผู้ขาย", k: "supplier" }, { t: "วันที่", k: "date" },
  ], d.wait || []);
  $("late").innerHTML = table([
    { t: "ใบสั่ง", html: r => poLink(r.no) }, { t: "ผู้ขาย", k: "supplier" }, { t: "นัดส่ง", k: "eta" }, { t: "เกิน (วัน)", k: "daysLate" },
  ], d.lateRows || []);
  $("demand").innerHTML = table([
    { t: "สินค้า", k: "sku" }, { t: "ชื่อ", k: "name" }, { t: "จำนวน", k: "qty" }, { t: "ลูกค้า", k: "cust" },
  ], d.demand || []);
  $("due").innerHTML = table([
    { t: "ใบสั่ง", html: r => poLink(r.no) }, { t: "ผู้ขาย", k: "supplierName" }, { t: "ชนิด", k: "kind" }, { t: "ครบกำหนด", k: "due" }, { t: "เกิน", k: "daysOver" },
  ], d.due || []);
  $("hold").innerHTML = table([
    { t: "ใบสั่ง", html: r => poLink(r.no) }, { t: "เอกสาร", k: "doc" }, { t: "ผู้ขาย", k: "supplier" },
    { t: "", html: r => `<button class="btn" data-hold="${r.id}">อนุมัติส่วนต่าง</button>` },
  ], d.holds || []);
  $("pr").innerHTML = table([
    { t: "รายการ", k: "desc" }, { t: "จำนวน", k: "qty" }, { t: "ใบเสนอราคา", k: "qn" }, { t: "ผู้ขอ", k: "by" },
    { t: "", html: r => r.product ? `<button class="btn" data-pr="${r.id}">เปิดใบสั่ง</button>` : "" },
  ], d.requests || []);
}
$("hold").onclick = async e => {
  const id = e.target && e.target.dataset && e.target.dataset.hold;
  if (!id) return;
  try { await api("/receipt-approve", { id: +id }); await load(); }
  catch (err) { alert(err.message); }
};
$("pr").onclick = async e => {
  const id = e.target && e.target.dataset && e.target.dataset.pr;
  if (!id) return;
  try { const r = await api("/pr/take", { id: +id }); location.href = "../product/purchase.html#po&no=" + encodeURIComponent(r.no || ""); }
  catch (err) { $("pErr").textContent = err.message; }
};
$("bPr").onclick = async () => {
  $("pErr").textContent = "";
  try {
    const body = { desc: $("pDesc").value, qty: +$("pQty").value || 0, qn: $("pQn").value, need: $("pNeed").value };
    if ($("pId").value) body.id = +$("pId").value;
    await api("/pr", body);
    $("pDesc").value = "";
    await load();
  } catch (err) { $("pErr").textContent = err.message; }
};
load().catch(e => { $("asof").textContent = e.message; });
})();
