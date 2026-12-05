(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = v => (+v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt = s => s ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : "";
const user = () => localStorage.getItem("quotation_user") || "";
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json", "X-User": encodeURIComponent(user()) }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
async function load() {
  const d = await api("/api/crm/contracts");
  const today = new Date().toISOString().slice(0, 10);
  const soon = d.rows.filter(x => x.active && x.end && x.end <= new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10)).length;
  $("asof").textContent = d.rows.filter(x => x.active).length + " สัญญาที่ใช้อยู่" + (soon ? " · ใกล้ครบ " + soon : "");
  $("tbody").innerHTML = d.rows.map(x => `<tr><td>${esc(x.name)}<br><span class="note">${esc(x.cid)}</span></td><td>${esc(x.title)}<br><span class="note">${esc(x.note || "")}</span></td>
    <td>${fmt(x.start)}</td><td>${fmt(x.end)}</td><td>${fmt(x.next)}</td><td class="r">${money(x.amount)}</td>
    <td>${x.active ? (x.end < today ? "หมดอายุ" : "ใช้งาน") : "ปิดแล้ว"}</td>
    <td>${x.active ? `<button class="btn" data-id="${x.id}">ปิดสัญญา</button>` : ""}</td></tr>`).join("")
    || `<tr><td colspan="8" class="note">ยังไม่มีสัญญา</td></tr>`;
}
$("bSave").onclick = async () => {
  try {
    await api("/api/crm/contract", { cid: $("cid").value, title: $("title").value, start: $("start").value, end: $("end").value, amount: +$("amt").value || 0, next: $("next").value, note: $("note").value });
    await load();
  } catch (e) { alert(e.message); }
};
$("tbody").onclick = async e => {
  const b = e.target.closest("button[data-id]");
  if (!b) return;
  try { await api("/api/crm/contract-end", { id: +b.dataset.id }); await load(); } catch (err) { alert(err.message); }
};
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
