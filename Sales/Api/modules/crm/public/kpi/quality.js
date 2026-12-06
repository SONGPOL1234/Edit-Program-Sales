(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const today = new Date().toISOString().slice(0, 10);
async function api(path, body) {
  const r = await fetch("/api/crm/" + path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const CST = { OPEN: ["เปิด", "warning"], INVEST: ["กำลังสอบสวน", "info"], CLOSED: ["ปิดแล้ว", "success"], CANCEL: ["ยกเลิก", "neutral"] };
const SCORE = { 5: ["5 ดีมาก", "success"], 4: ["4 ดี", "teal"], 3: ["3 พอใช้", "amber"], 2: ["2 ควรปรับ", "warning"], 1: ["1 ไม่พอใจ", "danger"] };
const avg = rs => rs.length ? Math.round(rs.reduce((a, x) => a + (+x.overall || 0), 0) / rs.length * 100) / 100 : "-";
const dS = ListView.dialog("dlgS"), dC = ListView.dialog("dlgC");
ListView.tabs("tabs");
const sv = ListView($("svList"), {
  search: { ph: "ลูกค้า ความเห็น", keys: ["cid", "comment"] },
  selects: [{ k: "channel", label: "ช่องทาง", all: "ทุกช่องทาง" }],
  dates: { k: "date", label: "วันที่" },
  chips: { k: "overall", label: "คะแนน", tones: SCORE },
  kpis: [
    { l: "แบบสอบถาม", tone: "brand", s: rs => "คะแนนเฉลี่ย " + avg(rs) },
    { l: "พอใจ (4-5)", tone: "success", f: x => x.overall >= 4 },
    { l: "ปานกลาง (3)", tone: "amber", f: x => x.overall === 3 },
    { l: "ไม่พอใจ (1-2)", tone: "danger", f: x => x.overall <= 2 },
  ],
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "cid", t: "ลูกค้า", type: "cust" }, { k: "overall", t: "คะแนน", type: "badge", tones: SCORE },
    { k: "channel", t: "ช่องทาง" }, { k: "comment", t: "ความเห็น", wrap: true }],
  title: "แบบสอบถาม", unit: "ชุด", csvName: "CSAT", empty: "ยังไม่มีแบบสอบถาม", sort: { k: "date", desc: true },
  actions: [{ t: "+ บันทึกแบบสอบถาม", cls: "primary", on: () => { $("sDate").value = today; $("sCid").value = $("sNote").value = ""; $("sScore").value = 5; dS.open(); } }],
});
const cp = ListView($("cpList"), {
  search: { ph: "ลูกค้า เรื่อง สาเหตุ", keys: ["cid", "text", "cause", "categoryText"] },
  selects: [{ k: "categoryText", label: "หมวด", all: "ทุกหมวด" }],
  dates: { k: "date", label: "วันที่รับเรื่อง" },
  chips: { k: "status", tones: CST, off: ["CANCEL"] },
  kpis: [
    { l: "ข้อร้องเรียนทั้งหมด", tone: "brand" },
    { l: "ยังเปิด", tone: "warning", f: x => x.status === "OPEN" || x.status === "INVEST" },
    { l: "ปิดแล้ว", tone: "success", f: x => x.status === "CLOSED" },
  ],
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "cid", t: "ลูกค้า", type: "cust" }, { k: "categoryText", t: "หมวด" },
    { k: "status", t: "สถานะ", type: "badge", tones: CST }, { k: "text", t: "เรื่อง", wrap: true },
    { k: "cause", t: "สาเหตุ / ปิดเรื่อง", html: x => (x.status === "OPEN" || x.status === "INVEST")
      ? `<div class="inline"><input data-cause="${x.id}" placeholder="สาเหตุ" value="${esc(x.cause)}"><button class="btn sm ok" data-close="${x.id}">ปิดเรื่อง</button></div>` : esc(x.cause) }],
  title: "ข้อร้องเรียน", unit: "เรื่อง", csvName: "Complaints", empty: "ยังไม่มีข้อร้องเรียน", sort: { k: "date", desc: true },
  actions: [{ t: "+ รับเรื่อง", cls: "primary", on: () => { $("cDate").value = today; $("cCid").value = $("cText").value = ""; dC.open(); } }],
});
async function load() {
  const d = await api("quality");
  $("asof").textContent = d.surveys.length + " แบบสอบถาม · " + d.complaints.length + " ข้อร้องเรียน";
  $("cCat").innerHTML = d.categories.map(x => `<option value="${esc(x.code)}">${esc(x.text)}</option>`).join("");
  sv.set(d.surveys); cp.set(d.complaints);
}
$("cpList").addEventListener("click", async e => {
  const b = e.target.closest("button[data-close]");
  if (!b) return;
  const cause = (document.querySelector(`input[data-cause="${b.dataset.close}"]`) || {}).value || "";
  try { await api("complaint", { id: +b.dataset.close, status: "CLOSED", cause }); await load(); } catch (err) { alert(err.message); }
});
$("bSurvey").onclick = async () => {
  try { await api("csat", { date: $("sDate").value, cid: $("sCid").value.trim(), overall: +$("sScore").value, channel: $("sCh").value, comment: $("sNote").value }); dS.close(); await load(); }
  catch (e) { dS.err(e.message); }
};
$("bComp").onclick = async () => {
  try { await api("complaint", { date: $("cDate").value, cid: $("cCid").value.trim(), category: $("cCat").value, text: $("cText").value, status: "OPEN" }); dC.close(); await load(); }
  catch (e) { dC.err(e.message); }
};
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
