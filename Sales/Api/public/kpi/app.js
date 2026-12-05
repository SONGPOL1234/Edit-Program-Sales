(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = v => (+v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
try {
  const r = await fetch("/api/crm/kpi");
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  $("asof").textContent = d.rows.length + " ใบที่แสดง";
  $("kpis").innerHTML = d.groups.map(g => `<div class="kpi ${g.group === "G1" ? "k-amt" : "k-rc"}"><div class="l">${esc(g.group)} รอ PO</div><div class="v">${money(g.amt)}</div><div class="s">${g.n} ใบ · ใน 90 วัน ${g.currentN}</div></div>`).join("");
  $("tbody").innerHTML = d.rows.map(x => `<tr><td>${esc(x.no)}</td><td>${esc(x.group)}</td><td>${esc(x.sale)}</td><td>${esc(x.cid)}</td><td>${esc(x.submit)}</td><td class="r">${x.age}</td><td class="r">${money(x.amount)}</td><td>${x.current ? "ใช่" : ""}</td></tr>`).join("");
  const s = await fetch("/api/crm/scorecard");
  const sc = await s.json();
  if (!s.ok) throw new Error(sc.error || s.status);
  if (!sc.allowed) {
    $("score").innerHTML = `<p class="note">${esc(sc.error || "ไม่มีสิทธิ์ดูคะแนนรายคน")}</p>`;
  } else {
    $("score").innerHTML = `<table><thead><tr><th>Sale</th><th>กลุ่ม</th><th class="r">คะแนน</th><th class="r">น้ำหนักที่ใช้</th><th>เกรด</th></tr></thead><tbody>`
      + (sc.people.map(p => `<tr><td>${esc(p.sale)}</td><td>${esc(p.group)}</td><td class="r">${p.score == null ? "" : p.score}</td><td class="r">${p.weight == null ? "" : p.weight}</td><td>${esc(p.grade)}</td></tr>`).join("")
        || `<tr><td colspan="5" class="note">ไม่มีคะแนนในช่วงนี้</td></tr>`) + `</tbody></table>`;
  }
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
