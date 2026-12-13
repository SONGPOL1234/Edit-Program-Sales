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
  const G = { G1: ["กลุ่ม 1", "info"], G2: ["กลุ่ม 2", "violet"] };
  ListView($("list"), {
    search: { ph: "QN Sale ลูกค้า", keys: ["no", "sale", "cid"] },
    selects: [{ k: "group", label: "กลุ่ม", all: "ทุกกลุ่ม", text: v => (G[v] || [v])[0] }, { k: "sale", label: "Sale", all: "ทุกคน" }],
    dates: { k: "submit", label: "ส่งเมื่อ" },
    quick: [{ t: "ใน 90 วัน", f: x => x.current }, { t: "เกิน 90 วัน", f: x => !x.current }, { t: "เกิน 180 วัน", f: x => x.age > 180 }],
    kpis: [
      { l: "รอ PO ทั้งหมด", tone: "brand", v: rs => rs.reduce((a, x) => a + x.amount, 0), money: true },
      ...d.groups.map(g => ({ l: g.group + " รอ PO", tone: g.group === "G1" ? "info" : "violet", f: x => x.group === g.group, v: rs => rs.reduce((a, x) => a + x.amount, 0), money: true })),
      { l: "ใน 90 วัน", tone: "success", f: x => x.current, v: rs => rs.reduce((a, x) => a + x.amount, 0), money: true },
      { l: "ค้างเกิน 90 วัน", tone: "danger", f: x => !x.current, v: rs => rs.reduce((a, x) => a + x.amount, 0), money: true },
    ],
    cols: [
      { k: "no", t: "QN", type: "key" }, { k: "group", t: "กลุ่ม", type: "badge", tones: G }, { k: "sale", t: "Sale" },
      { k: "cid", t: "ลูกค้า", type: "cust" }, { k: "submit", t: "ส่งเมื่อ", type: "date" },
      { k: "age", t: "อายุ (วัน)", type: "num" }, { k: "amount", t: "มูลค่า", type: "money" },
      { k: "current", t: "ใน 90 วัน", type: "bool" },
    ],
    title: "ใบที่รอ PO", unit: "ใบ", sum: "amount", csvName: "KPI_Pipeline", sort: { k: "age", desc: true },
    rows: d.rows,
  });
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
