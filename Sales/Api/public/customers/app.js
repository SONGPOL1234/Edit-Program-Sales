(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = v => (+v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
let rows = [];
const r = await fetch("/api/crm/customers");
const d = await r.json();
if (!r.ok) { $("asof").textContent = d.error || "โหลดไม่ได้"; return; }
rows = d.rows;
$("asof").textContent = rows.length.toLocaleString() + " ราย";
function draw() {
  const q = $("q").value.trim().toUpperCase();
  const list = rows.filter(x => !q || (x.cid + " " + x.name).toUpperCase().includes(q)).slice(0, 300);
  $("tbody").innerHTML = list.map(x => `<tr data-cid="${esc(x.cid)}"><td>${esc(x.cid)}</td><td>${esc(x.name)}</td><td>${esc(x.type)}</td>
    <td class="r">${x.quotes}</td><td class="r">${money(x.openAmt)}</td></tr>`).join("");
}
async function open(cid) {
  const res = await fetch("/api/crm/customer?cid=" + encodeURIComponent(cid));
  const j = await res.json();
  if (!res.ok) { $("detail").textContent = j.error || "โหลดไม่ได้"; return; }
  const c = j.customer;
  $("detail").innerHTML = `<b>${esc(c.name)}</b> <span class="note">${esc(c.cid)}</span>
    <p>${esc(c.phone || "")} ${esc(c.email || "")} ${c.days != null ? "· เทอม " + c.days + " วัน" : ""} ${c.limit != null ? "· วงเงิน " + money(c.limit) : ""}</p>
    <p><b>ผู้ติดต่อ</b></p><ul>${j.contacts.map(x => `<li>${esc(x.name)} ${esc(x.phone || "")}</li>`).join("") || "<li>ไม่มี</li>"}</ul>
    <p><b>ใบเสนอราคา</b></p><ul>${j.quotes.map(x => `<li><a href="../quotation/">${esc(x.no)}</a> ${esc(x.type)} ${esc(x.st)} ${money(x.amount)}</li>`).join("") || "<li>ไม่มี</li>"}</ul>
    <p><b>ใบแจ้งหนี้สอบเทียบ</b></p><ul>${j.invoices.map(x => `<li><a href="../account/#inv=${encodeURIComponent(x.no)}">${esc(x.no)}</a> ${money(x.amount)} ${x.paid === x.items ? "รับแล้ว" : "ค้าง"}</li>`).join("") || "<li>ไม่มี</li>"}</ul>`;
}
$("q").addEventListener("input", draw);
$("tbody").addEventListener("click", e => { const tr = e.target.closest("tr[data-cid]"); if (tr) open(tr.dataset.cid); });
draw();
const cid = new URLSearchParams(location.hash.slice(1)).get("cid");
if (cid) { $("q").value = cid; draw(); open(cid); }
})();
