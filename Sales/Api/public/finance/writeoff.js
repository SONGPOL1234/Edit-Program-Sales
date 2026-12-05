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
let open = [];
async function load() {
  const [ar, wo] = await Promise.all([api("/api/account/data"), api("/api/account/writeoff")]);
  const F = {}; ar.fields.forEach((f, i) => F[f] = i);
  const proposed = new Set(wo.rows.filter(x => x.status === "P").map(x => x.invoice));
  open = ar.rows.filter(r => r[F.Status] === "OPEN" && !proposed.has(r[F.InvoiceNo])).map(r => ({
    no: r[F.InvoiceNo], name: r[F.CustomerName], amount: r[F.Amount],
  }));
  $("inv").innerHTML = open.map(x => `<option value="${esc(x.no)}">${esc(x.no)} · ${esc(x.name)} · ${money(x.amount)}</option>`).join("")
    || `<option value="">ไม่มีใบที่เสนอได้</option>`;
  $("asof").textContent = wo.rows.filter(x => x.status === "P").length + " คำขอที่ยังไม่ยกเลิก · ใบที่เสนอได้ " + open.length;
  $("tbody").innerHTML = wo.rows.map(x => `<tr><td>${esc(x.invoice)}</td><td>${esc(x.name)}<br><span class="note">${esc(x.cid)}</span></td><td class="r">${money(x.amount)}</td><td>${esc(x.reason)}</td><td>${fmt(x.date)}</td><td>${x.status === "P" ? "เสนอแล้ว" : "ยกเลิก"}</td><td>${x.status === "P" ? `<button class="btn" data-id="${x.id}">ยกเลิกคำขอ</button>` : ""}</td></tr>`).join("")
    || `<tr><td colspan="7" class="note">ยังไม่มีคำขอ</td></tr>`;
}
$("bSave").onclick = async () => {
  try {
    await api("/api/account/writeoff", { invoice: $("inv").value, reason: $("reason").value });
    $("reason").value = "";
    await load();
  } catch (e) { alert(e.message); }
};
$("tbody").onclick = async e => {
  const b = e.target.closest("button[data-id]");
  if (!b) return;
  try { await api("/api/account/writeoff-cancel", { id: +b.dataset.id }); await load(); } catch (err) { alert(err.message); }
};
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
