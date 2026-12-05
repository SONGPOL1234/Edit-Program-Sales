(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = v => (+v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const G1 = new Set(["Calibration"]);
try {
  const r = await fetch("/api/crm/overview");
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  const g1 = d.types.filter(x => G1.has(x.type));
  const g2 = d.types.filter(x => !G1.has(x.type));
  const sum = (list, k) => list.reduce((a, x) => a + x[k], 0);
  $("asof").textContent = "ข้อมูล ณ " + (d.asof || "") + " · ใบที่ยังเปิด " + d.openQuote + " · งาน Recall ที่ค้าง " + d.dueRecall;
  $("kpis").innerHTML = [
    ["กลุ่ม 1 เปิดอยู่", money(sum(g1, "openAmt")), sum(g1, "openN") + " ใบ", "k-wait"],
    ["กลุ่ม 1 ได้งาน", money(sum(g1, "wonAmt")), sum(g1, "wonN") + " ใบ", "k-ok"],
    ["กลุ่ม 2 เปิดอยู่", money(sum(g2, "openAmt")), sum(g2, "openN") + " ใบ", "k-wait"],
    ["กลุ่ม 2 ได้งาน", money(sum(g2, "wonAmt")), sum(g2, "wonN") + " ใบ", "k-ok"],
  ].map(([l, v, s, c]) => `<div class="kpi ${c}"><div class="l">${esc(l)}</div><div class="v">${esc(v)}</div><div class="s">${esc(s)}</div></div>`).join("");
  $("tbody").innerHTML = d.types.map(x => `<tr><td>${esc(x.type)} <span class="note">${G1.has(x.type) ? "กลุ่ม 1" : "กลุ่ม 2"}</span></td>
    <td class="r">${x.openN}</td><td class="r">${money(x.openAmt)}</td><td class="r">${x.wonN}</td><td class="r">${money(x.wonAmt)}</td></tr>`).join("");
  const months = d.forecast || [];
  $("forecast").innerHTML = months.map(x => `<tr><td>${esc(x.month)}</td><td class="r">${x.n}</td><td class="r">${money(x.amount)}</td></tr>`).join("")
    || `<tr><td colspan="3" class="note">ยังไม่มีรายการที่ใส่วันที่คาดว่าจะได้ PO</td></tr>`;
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
