(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = v => (+v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const user = () => localStorage.getItem("quotation_user") || "";
let rows = [];
const res = await fetch("/api/crm/repair");
const data = await res.json();
if (!res.ok) { $("asof").textContent = data.error || "โหลดไม่ได้"; return; }
rows = data.rows;
$("asof").textContent = rows.length + " ใบ";
const SHOP = [["RECV", "รับเครื่อง"], ["PART", "รออะไหล่"], ["DONE", "ซ่อมเสร็จ"], ["BACK", "ส่งคืน"], ["BILL", "วางบิล"]];
const shopText = code => (SHOP.find(x => x[0] === code) || [])[1] || "ยังไม่รับเครื่อง";
function table(list) {
  return `<table><thead><tr><th>QN</th><th>ลูกค้า</th><th>เรื่อง</th><th>สถานะใบ</th><th>สถานะงาน</th><th>กำหนด</th><th class="r">มูลค่า</th><th>Sale</th></tr></thead><tbody>`
    + (list.map(x => `<tr><td><a href="../quotation/#qn=${encodeURIComponent(x.no)}">${esc(x.no)}</a></td><td>${esc(x.cust)}</td><td>${esc(x.subject)}</td><td>${esc(x.stText)}</td><td>${esc(shopText(x.shop))}</td><td>${esc(x.due)}</td><td class="r">${money(x.amount)}</td><td>${esc(x.sale)}</td></tr>`).join("")
      || `<tr><td colspan="8" class="note">ไม่มีรายการ</td></tr>`) + `</tbody></table>`;
}
function draw() {
  $("job").innerHTML = `<div class="panel grid">
    <div><label>รหัสลูกค้า</label><input id="cid"></div>
    <div><label>ชื่อลูกค้า</label><input id="cname"></div>
    <div><label>อาการ / เรื่อง</label><input id="subj" value="Repair Fee"></div>
    <div><label>ราคาเสนอ</label><input id="amt" type="number" value="0"></div>
    <div><button class="btn primary" id="bNew">เปิดใบร่าง</button></div>
  </div><div class="panel" style="padding:0">${table(rows.filter(x => x.st === "DRAFT"))}</div>`;
  $("bNew").onclick = create;
  $("quote").innerHTML = `<div class="panel" style="padding:0">${table(rows)}</div>`;
  const counts = {};
  rows.forEach(x => { const k = shopText(x.shop); counts[k] = (counts[k] || 0) + 1; });
  $("status").innerHTML = `<div class="panel grid">
    <div><label>ใบซ่อม</label><select id="qn">${rows.map(x => `<option value="${esc(x.no)}">${esc(x.no)} · ${esc(x.cust)}</option>`).join("")}</select></div>
    <div><label>สถานะงาน</label><select id="stage">${SHOP.map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>
    <div><label>หมายเหตุ</label><input id="note"></div>
    <div><button class="btn primary" id="bStage">บันทึกสถานะ</button></div>
  </div><div class="kpis">${Object.entries(counts).map(([k, v]) => `<div class="kpi"><div class="l">${esc(k)}</div><div class="v">${v}</div></div>`).join("")}</div>
    <div class="panel" style="padding:0">${table(rows)}</div>`;
  $("bStage").onclick = saveStage;
}
async function saveStage() {
  const r = await fetch("/api/crm/repair-stage", { method: "POST", headers: { "Content-Type": "application/json", "X-User": encodeURIComponent(user()) }, body: JSON.stringify({ no: $("qn").value, stage: $("stage").value, note: $("note").value }) });
  const j = await r.json();
  if (!r.ok) { alert(j.error || "บันทึกไม่ได้"); return; }
  location.reload();
}
async function create() {
  const body = { custId: $("cid").value, custName: $("cname").value, type: "Repair", subject: $("subj").value, amount: +$("amt").value || 0, sale: user(), st: "DRAFT" };
  const r = await fetch("/api/quotation/save", { method: "POST", headers: { "Content-Type": "application/json", "X-User": encodeURIComponent(user()) }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) { alert(j.error || "บันทึกไม่ได้"); return; }
  location.reload();
}
document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => {
  document.querySelectorAll(".tabs button").forEach(x => x.classList.toggle("on", x === b));
  ["job", "quote", "status"].forEach(id => $(id).style.display = b.dataset.t === id ? "" : "none");
});
draw();
})();
