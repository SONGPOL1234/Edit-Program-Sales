(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const fmtM = ListView.money;
const fmtN = n => (+n || 0).toLocaleString("en-US");
const SEG = {
  "ต้องดูแล": ["ต้องดูแล", "danger"],
  "มีงานเปิด": ["มีงานเปิด", "warning"],
  "ใช้งาน": ["ใช้งาน", "success"],
  "ยังเงียบ": ["ยังเงียบ", "neutral"],
};
const URG = {
  "สูง": ["สูง", "danger"],
  "ปานกลาง": ["ปานกลาง", "warning"],
  "ใกล้ถึง": ["ใกล้ถึง", "amber"],
  "ยังไม่ถึง": ["ยังไม่ถึง", "neutral"],
};
const CHURN = {
  "หลุดหาย": ["หลุดหาย", "danger"],
  "ลดลง": ["ลดลง", "warning"],
  "โตขึ้น": ["โตขึ้น", "success"],
  "คงเดิม": ["คงเดิม", "neutral"],
};
const WB = { "ตามกลับ": ["ตามกลับ", "violet"], "เงียบ": ["เงียบ", "neutral"] };

function paintKpis(s) {
  $("kpis").innerHTML = [
    kpi("ลูกค้าต้องดูแล", s.riskCust, "danger", "คะแนนต่ำกว่า 60"),
    kpi("ใบรอติดตาม PO", s.followDue, "warning", "ส่งแล้วอย่างน้อย 7 วัน"),
    kpi("Recall น่าติดตาม", s.recallHot, "violet", "โอกาสสูงและยังไม่มีใบ"),
    kpi("พยากรณ์ได้งาน", s.expected == null ? "–" : fmtM(s.expected), "teal",
      s.winRate == null ? "ยังไม่มีอัตราได้งาน" : "จากไปป์ไลน์ × อัตราได้งาน " + s.winRate + "%"),
  ].join("");
}
function kpi(l, v, tone, s) {
  return `<div class="kpi" style="--k:var(--${tone})"><div class="l">${esc(l)}</div><div class="v">${typeof v === "number" ? fmtN(v) : esc(v)}</div><div class="s">${esc(s)}</div></div>`;
}

function paintTips(tips) {
  if (!tips.length) {
    $("tips").innerHTML = `<div class="empty">ยังไม่มีคำแนะนำในขอบเขตของคุณ</div>`;
    return;
  }
  $("tips").innerHTML = tips.map((x, i) => {
    const acts = (x.actions || []).map(a => {
      if (a.href) return `<a class="btn" href="${esc(a.href)}">${esc(a.label)}</a>`;
      if (a.draft) return `<button type="button" class="btn" data-draft="${i}" data-kind="${esc(a.draft)}">${esc(a.label)}</button>`;
      if (a.portal) return `<button type="button" class="btn" data-portal="${i}">${esc(a.label)}</button>`;
      return "";
    }).join(" ");
    return `<div class="tip ${esc(x.tone || "")}" data-i="${i}">
      <a href="${esc(x.href || "#")}"><b>${esc(x.title)}</b><span class="note">${esc(x.detail || "")}</span></a>
      <div class="tip-actions" style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px">${acts}</div>
      <pre class="note draft" id="draft-${i}" hidden style="white-space:pre-wrap;margin-top:8px"></pre>
    </div>`;
  }).join("");
  $("tips")._tips = tips;
}

$("tips").addEventListener("click", async e => {
  const draftBtn = e.target.closest("[data-draft]");
  const portalBtn = e.target.closest("[data-portal]");
  const tips = $("tips")._tips || [];
  if (draftBtn) {
    e.preventDefault();
    const i = +draftBtn.dataset.draft;
    const tip = tips[i];
    const box = $("draft-" + i);
    if (!tip || !box) return;
    box.hidden = false;
    box.textContent = "กำลังร่าง…";
    try {
      const r = await fetch("/api/crm/insights/draft", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: draftBtn.dataset.kind, tip }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || r.status);
      box.textContent = "เรื่อง: " + (j.subject || "") + "\n\n" + (j.body || "")
        + (j.source === "llm" ? "\n\n— ปรับด้วย LLM —" : j.source === "fallback" ? "\n\n— LLM ตอบไม่ได้ ใช้ร่างจากกฎในระบบ —" : "\n\n— จากกฎในระบบ —");
    } catch (err) { box.textContent = err.message; }
    return;
  }
  if (portalBtn) {
    e.preventDefault();
    const tip = tips[+portalBtn.dataset.portal];
    if (!tip || !tip.no) return;
    portalBtn.disabled = true;
    try {
      const r = await fetch("/api/crm/portal-link", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ qn: tip.no, purpose: "QUOTE", days: 14, notify: true }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || r.status);
      const box = $("draft-" + portalBtn.dataset.portal);
      box.hidden = false;
      box.textContent = "ลิงก์พอร์ทัล: " + (j.href || "") + (j.notify && j.notify.to ? "\nแจ้งอีเมล " + j.notify.to : "");
      if (j.href && navigator.clipboard) navigator.clipboard.writeText(j.href.startsWith("http") ? j.href : location.origin + j.href).catch(() => {});
    } catch (err) { alert(err.message); }
    finally { portalBtn.disabled = false; }
  }
});

function paintHealth(rows) {
  ListView($("health"), {
    search: { ph: "รหัส · ชื่อลูกค้า · Sale", keys: ["cid", "name", "sale"] },
    chips: { k: "segment", label: "สุขภาพ", tones: SEG },
    kpis: [
      { l: "ต้องดูแล", tone: "danger", f: x => x.segment === "ต้องดูแล" },
      { l: "มีงานเปิด", tone: "warning", f: x => x.segment === "มีงานเปิด" },
      { l: "คะแนนเฉลี่ย", tone: "info", v: rs => rs.length ? Math.round(rs.reduce((a, x) => a + x.score, 0) / rs.length) : 0 },
    ],
    cols: [
      { k: "cid", t: "ลูกค้า", type: "cust", name: "name" },
      { k: "segment", t: "สุขภาพ", type: "badge", tones: SEG },
      { k: "score", t: "คะแนน", type: "num" },
      { k: "winRate", t: "ได้งาน %", type: "num" },
      { k: "openAmt", t: "ใบเปิด", type: "money" },
      { k: "openAr", t: "หนี้ค้าง", type: "money" },
      { k: "overAr", t: "หนี้เกิน", type: "money" },
      { k: "late", t: "Recall เลย", type: "num" },
      { k: "sale", t: "Sale", type: "text" },
    ],
    title: "สุขภาพลูกค้า", unit: "ราย", csvName: "Customer_Health",
    rows, onRow: r => { location.href = r.href; },
  });
}

function paintForecast(fc) {
  const box = $("forecast");
  const gap = fc.targetGap == null ? "ยังไม่มีเป้าเดือนนี้"
    : (fc.targetGap > 0 ? "ขาดเป้าอีก " + fmtM(fc.targetGap) : "ถึง/เกินเป้าแล้ว (+" + fmtM(-fc.targetGap) + ")");
  box.innerHTML = `<div class="panel" style="margin-bottom:12px">
    <h2>สรุปพยากรณ์</h2>
    <p class="note">ใบรอ PO ${fmtN(fc.openN)} ใบ · มูลค่า ${fmtM(fc.openAmt)}
      · อัตราได้งาน 12 เดือน ${fc.winRate == null ? "–" : fc.winRate + "%"}
      · คาดได้ประมาณ <b>${fc.expected == null ? "–" : fmtM(fc.expected)}</b>
      · รวมตามเดือนที่คาด ${fmtM(fc.totalForecast)}</p>
    <p class="note">เดือนนี้ได้แล้ว ${fmtM(fc.wonMonth || 0)}
      · เป้า ${fc.targetMonth == null ? "–" : fmtM(fc.targetMonth)}
      · รวมคาด (ได้แล้ว+ไปป์ไลน์) ${fmtM(fc.projected || 0)}
      · <b>${esc(gap)}</b></p>
  </div>
  <div id="fcMonth"></div><div id="fcSale" style="margin-top:12px"></div>`;
  ListView($("fcMonth"), {
    kpis: [{ l: "ตามเดือนที่คาดได้ PO", tone: "teal", v: s => s.reduce((a, x) => a + (+x.amount || 0), 0), money: true }],
    cols: [
      { k: "month", t: "เดือน", type: "key" },
      { k: "n", t: "จำนวนใบ", type: "num" },
      { k: "amount", t: "มูลค่า", type: "money" },
    ],
    title: "ตามเดือน", unit: "เดือน", sum: "amount", csvName: "Sales_Forecast_Month",
    empty: "ยังไม่มีรายการที่ใส่วันที่คาดว่าจะได้ PO", rows: fc.months || [],
  });
  ListView($("fcSale"), {
    cols: [
      { k: "sale", t: "Sale", type: "key" },
      { k: "n", t: "จำนวนใบ", type: "num" },
      { k: "amount", t: "มูลค่า", type: "money" },
    ],
    title: "ตามผู้ขาย", unit: "คน", sum: "amount", csvName: "Sales_Forecast_Sale",
    empty: "ยังไม่มีข้อมูล", rows: fc.bySale || [],
  });
}

function paintRecall(rows) {
  ListView($("recall"), {
    search: { ph: "CalID · ลูกค้า · รุ่น", keys: ["calid", "cust", "cid", "model", "desc"] },
    chips: { k: "urgency", label: "ความเร่ง", tones: URG },
    kpis: [
      { l: "โอกาสสูง (≥55%)", tone: "violet", f: x => x.chance >= 55 && !x.quoted },
      { l: "เลยกำหนด", tone: "danger", f: x => x.age >= 0 },
      { l: "มูลค่าคาดการณ์", tone: "teal", v: rs => rs.filter(x => !x.quoted).reduce((a, x) => a + (+x.price || 0) * (+x.chance || 0) / 100, 0), money: true },
    ],
    cols: [
      { k: "calid", t: "CalID", type: "key" },
      { k: "cid", t: "ลูกค้า", type: "cust", name: "cust" },
      { k: "due", t: "ครบกำหนด", type: "date" },
      { k: "urgency", t: "เร่ง", type: "badge", tones: URG },
      { k: "chance", t: "โอกาส %", type: "num" },
      { k: "winRate", t: "ได้งานลูกค้า %", type: "num" },
      { k: "price", t: "ราคาครั้งก่อน", type: "money" },
      { k: "sale", t: "Sale", type: "text" },
    ],
    title: "Predictive Recall", unit: "เครื่อง", csvName: "Predictive_Recall",
    rows, onRow: r => { location.href = r.href; },
  });
}

function paintSeasonal(s) {
  const box = $("seasonal");
  if (!s.seasonal || !s.seasonal.length) { box.innerHTML = `<div class="empty">ยังไม่มีข้อมูล</div>`; return; }
  const bars = s.seasonal.map(x => {
    const pct = Math.max(3, Math.min(100, x.index));
    return `<div style="display:grid;grid-template-columns:40px 1fr 150px;gap:8px;align-items:center;padding:3px 0">
      <span class="note" style="font-size:12px">${esc(x.label)}</span>
      <span style="height:14px;background:var(--panel);border:1px solid var(--line);border-radius:7px;overflow:hidden;display:block">
        <i style="display:block;height:100%;width:${pct}%;background:${x.index >= 100 ? "var(--success)" : "var(--brand)"}"></i>
      </span>
      <span class="note" style="font-size:12px;text-align:right">${fmtM(x.avg)} · ${x.index}%</span>
    </div>`;
  }).join("");
  box.innerHTML = `<div class="kpis">
      ${kpi("คาด " + (s.nextLabel || "เดือนหน้า"), s.nextMonth == null ? "–" : fmtM(s.nextMonth), "teal", "จากค่าเฉลี่ยฤดูกาล 3 ปี")}
      ${kpi("เดือนพีค", (s.peak.label || "") + " " + fmtM(s.peak.avg), "success", "เฉลี่ยสูงสุดในรอบปี")}
      ${kpi("เดือนเงียบ", (s.trough.label || "") + " " + fmtM(s.trough.avg), "warning", "เฉลี่ยต่ำสุดในรอบปี")}
      ${kpi("ช่วงข้อมูล", "36 เดือน", "info", "ถึง " + (s.asof || ""))}
    </div>
    <div class="panel" style="margin-bottom:12px"><h3>ดัชนีฤดูกาลรายเดือน (เฉลี่ย 3 ปี)</h3>${bars}</div>
    <div id="seasonalList"></div>`;
  ListView($("seasonalList"), {
    cols: [
      { k: "month", t: "เดือน", type: "key" },
      { k: "amt", t: "รายได้ (ออกใบ)", type: "money" },
    ],
    title: "รายได้รายเดือน 36 เดือน", unit: "เดือน", sum: "amt", csvName: "Seasonal_Revenue",
    rows: s.series || [], sort: { k: "month", desc: true }, empty: "ยังไม่มีข้อมูล",
  });
}

function paintChurn(d) {
  const rows = (d.rows || []).map(x => Object.assign({}, x, { wb: x.winback ? "ตามกลับ" : "เงียบ" }));
  ListView($("churn"), {
    search: { ph: "รหัส · ชื่อลูกค้า · Sale", keys: ["cid", "name", "sale"] },
    chips: { k: "statusLbl", label: "สถานะ", tones: CHURN },
    kpis: [
      { l: "หลุดหาย", tone: "danger", f: x => x.status === "churn" },
      { l: "ลดลง", tone: "warning", f: x => x.status === "decline" },
      { l: "พร้อมตามกลับ", tone: "violet", f: x => x.winback },
      { l: "มูลค่าเสี่ยง", tone: "teal", v: rs => rs.filter(x => x.status === "churn" || x.status === "decline").reduce((a, x) => a + (+x.prevAmt || 0), 0), money: true },
    ],
    cols: [
      { k: "cid", t: "ลูกค้า", type: "cust", name: "name" },
      { k: "statusLbl", t: "สถานะ", type: "badge", tones: CHURN },
      { k: "wb", t: "แอ็กชัน", type: "badge", tones: WB },
      { k: "last", t: "ใช้งานล่าสุด", type: "date" },
      { k: "days", t: "เงียบ (วัน)", type: "num" },
      { k: "amt12", t: "12 เดือนล่าสุด", type: "money" },
      { k: "prevAmt", t: "12 เดือนก่อน", type: "money" },
      { k: "sale", t: "Sale", type: "text" },
    ],
    title: "Churn / Win-back", unit: "ราย", csvName: "Customer_Churn",
    rows, onRow: r => { location.href = r.href; },
  });
}

function paintCrosssell(d) {
  const rows = (d.rows || []).map(x => ({
    cid: x.cid, name: x.name, sale: x.sale, total: x.total, href: x.href,
    cal: x.amounts.CAL, prd: x.amounts.PRD, trn: x.amounts.TRN,
    recos: x.recs.map(r => r.label).join(" + "),
  }));
  ListView($("crosssell"), {
    search: { ph: "รหัส · ชื่อลูกค้า · Sale", keys: ["cid", "name", "sale"] },
    kpis: [
      { l: "ลูกค้ามีโอกาส", tone: "teal", v: () => d.summary ? d.summary.n : 0 },
      { l: "รายการแนะนำ", tone: "violet", v: () => d.summary ? d.summary.opps : 0 },
      { l: "มูลค่าลูกค้า", tone: "info", v: rs => rs.reduce((a, x) => a + (+x.total || 0), 0), money: true },
    ],
    cols: [
      { k: "cid", t: "ลูกค้า", type: "cust", name: "name" },
      { k: "recos", t: "แนะนำ", type: "text" },
      { k: "cal", t: "สอบเทียบ", type: "money" },
      { k: "prd", t: "ขายสินค้า", type: "money" },
      { k: "trn", t: "อบรม", type: "money" },
      { k: "total", t: "รวม 12 เดือน", type: "money" },
      { k: "sale", t: "Sale", type: "text" },
    ],
    title: "Cross-sell Opportunities", unit: "ราย", csvName: "Cross_Sell",
    rows, onRow: r => { location.href = r.href; },
  });
}

const TABS = ["tips", "health", "forecast", "recall", "seasonal", "churn", "crosssell"];
const LOADERS = {
  seasonal: async () => { const j = await (await fetch("/api/crm/insights/seasonal")).json(); if (!j.series) throw new Error(j.error || "ไม่มีข้อมูล"); paintSeasonal(j); },
  churn: async () => { const j = await (await fetch("/api/crm/insights/churn")).json(); if (!j.rows) throw new Error(j.error || "ไม่มีข้อมูล"); paintChurn(j); },
  crosssell: async () => { const j = await (await fetch("/api/crm/insights/crosssell")).json(); if (!j.rows) throw new Error(j.error || "ไม่มีข้อมูล"); paintCrosssell(j); },
};
const LOADED = {};
$("tabs").onclick = e => {
  const b = e.target.closest("[data-tab]");
  if (!b) return;
  [...$("tabs").children].forEach(x => x.classList.toggle("on", x === b));
  TABS.forEach(id => { $("sec-" + id).classList.toggle("on", id === b.dataset.tab); });
  const id = b.dataset.tab;
  if (LOADERS[id] && !LOADED[id]) {
    LOADED[id] = true;
    LOADERS[id]().catch(err => { $("sec-" + id).innerHTML = `<div class="empty" style="color:var(--danger)">โหลดไม่ได้: ${esc(err.message)}</div>`; });
  }
};

try {
  $("asof").textContent = "กำลังโหลด…";
  const r = await fetch("/api/crm/insights");
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  $("asof").textContent = (d.sale ? d.sale + " · " : "") + (d.seeAll ? "เห็นทั้งหมด" : "ตามขอบเขต");
  paintKpis(d.summary || {});
  paintTips(d.tips || []);
  paintHealth(d.health || []);
  paintForecast(d.forecast || {});
  paintRecall(d.recall || []);
} catch (e) {
  $("asof").textContent = "";
  $("tips").innerHTML = `<div class="empty" style="color:var(--danger)">โหลดไม่ได้: ${esc(e.message)}</div>`;
}
})();
