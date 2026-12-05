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
  const referred = d.rows.filter(x => x.mine === "REFER").length;
  $("asof").textContent = d.rows.length + " ใบ" + (referred ? " · ส่งต่อ " + referred : "");
  $("tbody").innerHTML = d.rows.map(x => `<tr><td><a href="../quotation/#qn=${encodeURIComponent(x.no)}">${esc(x.no)}</a></td>
    <td>${esc(x.cust)}</td><td>${esc(x.type)}</td><td>${esc(x.stText)}</td><td>${x.mine === "REFER" ? "อีกกลุ่มส่งมา" : "ดูแลเอง"}</td><td>${fmt(x.due)}</td><td>${fmt(x.next)}</td>
    <td class="r">${money(x.amount)}</td><td>${esc(x.sale)}${x.refer && x.mine !== "REFER" ? "<br><span class=\"note\">ผู้แนะนำ " + esc(x.refer) + "</span>" : ""}</td></tr>`).join("")
    || `<tr><td colspan="9" class="note">ไม่มีใบที่ยังเปิดอยู่</td></tr>`;
  $("train").innerHTML = (d.training || []).map(x => `<tr><td>${esc(x.classNo)}</td><td>${esc(x.course)}</td><td>${esc(x.cid)}</td><td>${fmt(x.start)}</td><td class="r">${money(x.amount)}</td></tr>`).join("")
    || `<tr><td colspan="5" class="note">${u ? "ไม่มีรุ่นที่ชื่อนี้เป็นผู้แนะนำ" : "ใส่ชื่อ Sale เพื่อดูอบรมที่ส่งต่อ"}</td></tr>`;
}
$("uName").addEventListener("change", () => load().catch(e => { $("asof").textContent = e.message; }));
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
