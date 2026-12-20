(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const money = ListView.money;
const TREND = { UP: ["ขาขึ้น", "success"], DOWN: ["ขาลง", "danger"], FLAT: ["คงที่", "neutral"] };

function toneLabel(x) { return x ? (TREND[x.trend] || ["", "neutral"])[0] : "ข้อมูลน้อย"; }
function toneCls(x) { return x ? (TREND[x.trend] || ["", "neutral"])[1] : "neutral"; }

/* กราฟเส้นน้ำหนักเบา (SVG ล้วน ไม่มี dependency) : จุดจริง + ค่าพยากรณ์ขีดเส้นประ */
function spark(id, series, fore, color) {
  const el = $(id);
  const n = series.length;
  if (!n) { el.innerHTML = `<p class="note">ยังไม่มีข้อมูล</p>`; return; }
  const W = 100, H = 40, PAD = 2;
  const vals = series.map(s => s.amt);
  let max = Math.max(...vals, 1);
  if (fore) max = Math.max(max, fore.next);
  max *= 1.15;
  const x = i => PAD + (i / Math.max(n, 1)) * (W - PAD * 2);
  const y = v => H - PAD - (v / max) * (H - PAD * 2);
  const pts = vals.map((v, i) => `${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
  const fc = color || "var(--brand)";
  let extra = "";
  if (fore) {
    extra = `<line x1="${x(n - 1)}" y1="${y(vals[n - 1])}" x2="${x(n)}" y2="${y(fore.next)}"
      stroke="${fc}" stroke-width="0.7" stroke-dasharray="1.6 1.2"/>
      <circle cx="${x(n)}" cy="${y(fore.next)}" r="1.1" fill="${fc}"/>`;
  }
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img"
      style="width:100%;height:150px;display:block">
    <polyline points="${pts}" fill="none" stroke="${fc}" stroke-width="1" stroke-linejoin="round" stroke-linecap="round"/>
    ${extra}
  </svg>
  <div class="muted" style="display:flex;justify-content:space-between;font-size:12px"><span>${esc(series[0].month)}</span><span>${esc(series[n - 1].month)}</span></div>`;
}

try {
  const r = await fetch("/api/account/insights");
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  $("asof").textContent = "ข้อมูลถึง " + window.fmtDate(d.asof);
  const rev = d.revenue || {}, col = d.collections || {}, ov = d.overdue || {};
  $("kpis").innerHTML = `
    <div class="kpi" style="--k:var(--brand)"><div class="l">พยากรณ์รายได้เดือนถัดไป</div><div class="v">${money(rev.next)}</div><div class="s ${toneCls(rev)}">${toneLabel(rev)}</div></div>
    <div class="kpi" style="--k:var(--teal)"><div class="l">พยากรณ์รับเงินเดือนถัดไป</div><div class="v">${money(col.next)}</div><div class="s ${toneCls(col)}">${toneLabel(col)}</div></div>
    <div class="kpi" style="--k:var(--info)"><div class="l">DSO (ระยะเวลาเก็บหนี้)</div><div class="v">${d.dso == null ? "—" : (Math.round(d.dso * 10) / 10) + " วัน"}</div><div class="s">จากหนี้คงค้าง / ยอดเฉลี่ย 90 วัน</div></div>
    <div class="kpi" style="--k:var(--warning)"><div class="l">หนี้คงค้าง</div><div class="v">${money(ov.open)}</div></div>
    <div class="kpi" style="--k:var(--danger)"><div class="l">เกินกำหนด</div><div class="v">${money(ov.now)}</div><div class="s">เลย 30 วัน: ${money(ov.deep)}</div></div>`;

  spark("chart-rev", rev.months || [], rev.trend ? rev : null, "var(--brand)");
  spark("chart-col", col.months || [], col.trend ? col : null, "var(--teal)");

  const rows = (rev.months || []).map((m, i) => ({
    month: m.month,
    revenue: m.amt,
    collections: (col.months || [])[i] ? (col.months || [])[i].amt : 0,
  }));
  rows.forEach(x => { x.year = String(x.month).slice(0, 4); });
  ListView($("list"), {
    selects: [{ k: "year", label: "ปี", all: "ทุกปี" }],
    cols: [{ k: "month", t: "เดือน", type: "key" }, { k: "revenue", t: "รายได้ (ออกใบ)", type: "money" },
      { k: "collections", t: "รับเงินจริง", type: "money" }, { k: "gap", t: "ต่าง", type: "money", html: x => `<span class="${x.revenue - x.collections > 0 ? "age late" : ""}">${money(x.revenue - x.collections)}</span>` }],
    title: "รายได้และรับเงินรายเดือน", unit: "เดือน", sum: "revenue", sumText: "รายได้รวม", sort: { k: "month", desc: true }, csvName: "Financial_Insights", empty: "ยังไม่มีข้อมูล", rows,
  });
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();