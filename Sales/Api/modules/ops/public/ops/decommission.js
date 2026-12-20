(async function () {
"use strict";
/* รายงานปิดระบบ CalLAB : gate ความพร้อมหยุด sync + เช็กลิสต์ปิดระบบตามลำดับ */
const $ = id => document.getElementById(id);
const LV = ListView;

/* gate ที่เป็นตัวกั้น (ต้องเป็น 0 ถึงจะปิดได้) ส่วน SYNC_LAST เป็นหลักฐานอย่างเดียว */
const BLOCKERS = ["QUALITY_GAP", "DOC_CLASH", "DOC_LEGACY", "SYNC_RECENT"];
const GNAME = {
  QUALITY_GAP: "ช่องว่างคุณภาพข้อมูล", DOC_CLASH: "เลขเอกสารชน", DOC_LEGACY: "เอกสารยังออกในโปรแกรมเดิม",
  SYNC_RECENT: "CalLAB เขียนใน 7 วัน", SYNC_LAST: "เขียนล่าสุดเมื่อ",
};
const PHASE = {
  "1": "ขั้นที่ 1 — หยุดฝั่งจ่าย / การเงิน",
  "2": "ขั้นที่ 2 — หยุดฝั่งขาย / งานสอบเทียบ",
  "3": "ขั้นที่ 3 — ปิดเครื่องเดิม",
};

const gates = ListView($("gates"), {
  cols: [
    { k: "title", t: "gate", type: "key" },
    { k: "nhtml", t: "ค่า", html: x => x.hot ? `<span class="badge t-danger">${x.n}</span>` : `<span class="badge t-success">0</span>` },
    { k: "state", t: "สถานะ", type: "badge", tones: { OK: ["ผ่าน", "success"], GAP: ["ต้องทำ", "danger"], INFO: ["หลักฐาน", "neutral"] } },
    { k: "detail", t: "ความหมาย", wrap: true },
  ],
  title: "gate การปิดระบบ", unit: "รายการ", csvName: "CalLAB_Decommission", empty: "ยังไม่ได้ติดตั้ง CalLAB_Decommission.sql", sort: { k: "n", desc: true },
});

async function load() {
  const r = await fetch("/api/ops/decommission");
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.status);
  $("asof").textContent = "ณ " + LV.date(String(j.at || "").slice(0, 10));

  const ready = j.verdict === "READY";
  $("verdict").innerHTML = `<b>${ready ? "พร้อมปิดระบบ CalLAB" : "ยังปิดระบบ CalLAB ไม่ได้"}</b>`
    + `<span class="badge t-${ready ? "success" : "danger"}">${ready ? "READY" : "มี gate ค้าง"}</span>`
    + (ready ? `<span>ไม่มีช่องว่างข้อมูล เอกสารเลขไม่ชน และ sync หยุดแล้ว</span>`
      : `<span>ยังค้าง ${(j.blockers || []).map(b => GNAME[b] || b).join(" · ")}</span>`);

  const s = j.summary || {};
  LV.kpis($("sum"), [
    { l: "ช่องว่างคุณภาพข้อมูล", v: s.qualityGap, s: "ชุดตรวจที่ยังไม่ผ่าน", tone: s.qualityGap ? "danger" : "success" },
    { l: "เลขเอกสารชน", v: s.docClash, s: "ชนิด (ต้องเป็น 0)", tone: s.docClash ? "danger" : "success" },
    { l: "เอกสารยังออกในโปรแกรมเดิม", v: s.docLegacy, s: "ชนิด (30 วัน)", tone: s.docLegacy ? "warning" : "success" },
    { l: "CalLAB เขียนใน 7 วัน", v: s.syncRecent, s: "ใบ (ต้องเป็น 0)", tone: s.syncRecent ? "danger" : "success" },
    { l: "เขียนล่าสุดเมื่อ", v: s.syncLastDays == null ? "—" : (s.syncLastDays === 0 ? "วันนี้" : s.syncLastDays + " วันที่แล้ว"), s: "ยิ่งนานยิ่งมั่นใจ", tone: s.syncLastDays == null ? "neutral" : "info" },
  ]);

  /* gate แต่ละตัว : คำนวณสถานะสำหรับแสดง */
  const rows = (j.gates || []).map(x => {
    const blocker = BLOCKERS.includes(x.code);
    const state = blocker ? (x.n ? "GAP" : "OK") : "INFO";
    return { ...x, state, hot: blocker && x.n > 0, nhtml: x.n };
  });
  /* SYNC_LAST : N = วันที่ผ่านมา ไม่ใช่ตัวกั้น ไม่นับเป็นจำนวน */
  const last = rows.find(x => x.code === "SYNC_LAST");
  if (last) { last.nhtml = last.n == null ? "—" : (last.n + " วัน"); last.n = last.n == null ? 9999 : last.n; }
  gates.set(rows);

  renderSteps(j.steps || [], j.gates || []);
}

function renderSteps(steps, gates) {
  const gateN = Object.fromEntries(gates.map(g => [g.code, g.n]));
  let html = "", lastPhase = "";
  for (const st of steps) {
    if (st.phase !== lastPhase) {
      lastPhase = st.phase;
      html += `<div class="phead"><h3>${PHASE[st.phase] || st.phase}</h3></div>`;
    }
    const g = st.gate ? `<span class="g">${gateBadge(st.gate, gateN[st.gate])}</span>` : "";
    html += `<div class="step p${st.phase}"><span class="n">${st.seq}</span><div class="b"><b>${LV.esc(st.title)}</b><span>${LV.esc(st.detail)}</span></div>${g}</div>`;
  }
  $("steps").innerHTML = html;
}

function gateBadge(code, n) {
  if (n == null) return `<span class="badge t-neutral">${LV.esc(GNAME[code] || code)}</span>`;
  return n === 0
    ? `<span class="badge t-success">${LV.esc(GNAME[code] || code)} ผ่าน</span>`
    : `<span class="badge t-danger">${LV.esc(GNAME[code] || code)} ค้าง ${n}</span>`;
}

$("bPrint").onclick = () => print();
load().catch(e => { $("err").textContent = "โหลดไม่ได้: " + e.message; $("asof").textContent = ""; });
})();