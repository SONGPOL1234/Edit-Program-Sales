(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = v => (+v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt = s => s ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : "";
$("uName").value = localStorage.getItem("quotation_user") || "";
async function load() {
  const u = $("uName").value.trim();
  try { localStorage.setItem("quotation_user", u); } catch (e) {}
  const r = await fetch("/api/crm/my-work" + (u ? "?user=" + encodeURIComponent(u) : ""));
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  $("asof").textContent = d.rows.length + " ใบ";
  $("tbody").innerHTML = d.rows.map(x => `<tr><td><a href="../quotation/#q=${encodeURIComponent(x.no)}">${esc(x.no)}</a></td>
    <td>${esc(x.cust)}</td><td>${esc(x.type)}</td><td>${esc(x.stText)}</td><td>${fmt(x.due)}</td><td>${fmt(x.next)}</td>
    <td class="r">${money(x.amount)}</td><td>${esc(x.sale)}</td></tr>`).join("")
    || `<tr><td colspan="8" class="note">ไม่มีใบที่ยังเปิดอยู่</td></tr>`;
}
$("uName").addEventListener("change", () => load().catch(e => { $("asof").textContent = e.message; }));
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
