(async function () {
"use strict";
/* รายงานความพร้อมย้ายข้อมูลจาก CalLAB : คุณภาพข้อมูลหลัง sync + ความพร้อมเอกสารบัญชี */
const $ = id => document.getElementById(id);
const LV = ListView;

const WHO = { CALLAB: ["โปรแกรมเดิม", "neutral"], SALES: ["ระบบนี้", "indigo"] };
const DREADY = {
  CLASH: ["เลขชน", "danger"], MOVED: ["ย้ายแล้ว", "success"], USED: ["ยังใช้ในโปรแกรมเดิม", "amber"],
  READY: ["พร้อมย้าย", "indigo"], NA: ["ยังย้ายไม่ได้", "neutral"],
};
const QREADY = { OK: ["ผ่าน", "success"], GAP: ["ยังไม่ผ่าน", "danger"] };

const quality = ListView($("quality"), {
  chips: { k: "tone", label: "สถานะ", tones: QREADY },
  kpis: [
    { l: "ผ่าน", tone: "success", f: x => x.ready },
    { l: "ยังไม่ผ่าน", tone: "danger", f: x => !x.ready },
  ],
  cols: [
    { k: "title", t: "ตรวจ", type: "key" },
    { k: "area", t: "กลุ่ม" },
    { k: "n", t: "ที่ยังไม่ผ่าน", type: "num", html: x => x.n ? `<span class="badge t-danger">${x.n}</span>` : "0" },
    { k: "tone", t: "สถานะ", type: "badge", tones: QREADY },
  ],
  title: "ชุดตรวจคุณภาพข้อมูล", unit: "รายการ", csvName: "CalLAB_Quality", empty: "ยังไม่ได้ติดตั้ง CalLAB_Readiness.sql", sort: { k: "n", desc: true },
});

const docs = ListView($("docs"), {
  chips: { k: "ready", label: "ความพร้อม", tones: DREADY },
  kpis: [
    { l: "ย้ายแล้ว", tone: "success", f: x => x.ready === "MOVED" },
    { l: "พร้อมย้าย", tone: "indigo", f: x => x.ready === "READY" },
    { l: "ยังใช้ในโปรแกรมเดิม", tone: "amber", f: x => x.ready === "USED" },
    { l: "เลขชน", tone: "danger", f: x => x.ready === "CLASH" },
  ],
  cols: [
    { k: "kind", t: "ชนิด", type: "key" },
    { k: "name", t: "เอกสาร" },
    { k: "issuer", t: "ผู้ออก", type: "badge", tones: WHO },
    { k: "ready", t: "ความพร้อม", type: "badge", tones: DREADY },
    { k: "legacyLast", t: "ใบล่าสุดในโปรแกรมเดิม", type: "date" },
    { k: "legacy30", t: "เดิม 30 วัน", type: "num" },
    { k: "legacy365", t: "เดิม 1 ปี", type: "num" },
    { k: "newN", t: "ระบบนี้ออกแล้ว", type: "num" },
    { k: "legacyAfter", t: "เดิมออกหลังวันเริ่ม", type: "num", html: x => x.legacyAfter ? `<span class="badge t-danger">${x.legacyAfter}</span>` : "" },
  ],
  title: "เอกสารบัญชี", unit: "ชนิด", csvName: "CalLAB_DocReadiness", empty: "ยังไม่ได้ติดตั้ง Account_Issue.sql", sort: { k: "kind" },
});

async function load() {
  const r = await fetch("/api/ops/calreadiness");
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.status);
  $("asof").textContent = "ณ " + LV.date(String(j.at || "").slice(0, 10));
  const ready = j.verdict === "READY";
  $("verdict").innerHTML = `<b>${ready ? "พร้อมย้ายข้อมูล" : "ยังไม่พร้อมย้ายข้อมูล"}</b>`
    + `<span class="badge t-${ready ? "success" : "danger"}">${ready ? "READY" : "มี gap"}</span>`
    + (ready ? `<span>ไม่มี mapping/field ว่าง และไม่มีเลขชุดชนกัน</span>`
      : `<span>ยังมี ตรวจคุณภาพ ${j.qualitySummary.gap} ข้อ และ/หรือ เลขชน ${j.docSummary.clash} ชนิด</span>`);
  LV.kpis($("sum"), [
    { l: "ชุดตรวจคุณภาพผ่าน", v: j.qualitySummary.ok, s: "จาก " + j.qualitySummary.total + " ข้อ", tone: j.qualitySummary.gap ? "warning" : "success" },
    { l: "gap คุณภาพข้อมูล", v: j.qualitySummary.gap, s: "รายการทั้งหมด", tone: j.qualitySummary.gap ? "danger" : "success" },
    { l: "เอกสารพร้อม/ย้ายแล้ว", v: j.docSummary.ready + j.docSummary.moved, s: "จาก " + j.docSummary.total + " ชนิด", tone: "brand" },
    { l: "เลขชนที่ต้องแก้", v: j.docSummary.clash, s: "ชนิด (ต้องเป็น 0)", tone: j.docSummary.clash ? "danger" : "success" },
  ]);
  quality.set(j.quality.map(x => ({ ...x, tone: x.ready ? "OK" : "GAP" })));
  docs.set(j.docs);
}

$("bPrint").onclick = () => print();
load().catch(e => { $("err").textContent = "โหลดไม่ได้: " + e.message; $("asof").textContent = ""; });
})();