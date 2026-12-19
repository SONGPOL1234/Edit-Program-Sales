/* สถานะและการใช้ผู้ช่วยร่างอีเมล (GET /api/crm/insights/assistant-usage) */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const SRC = { llm: ["LLM", "indigo"], rules: ["กฎในระบบ", "neutral"], fallback: ["LLM ล้ม ใช้กฎ", "danger"] };
const lv = ListView($("list"), {
  search: { ph: "ผู้ใช้ ชนิด ข้อผิดพลาด", keys: ["user", "kind", "error"] },
  chips: { k: "source", label: "แหล่ง", tones: SRC },
  kpis: [
    { l: "ใช้ LLM", tone: "indigo", f: x => x.source === "llm", v: rs => rs.length, s: () => "ครั้ง (200 ล่าสุด)" },
    { l: "LLM ล้ม", tone: "danger", f: x => x.source === "fallback", v: rs => rs.length, s: () => "ครั้ง" },
  ],
  cols: [{ k: "at", t: "เมื่อ" }, { k: "user", t: "ผู้ใช้" }, { k: "kind", t: "ชนิด" },
    { k: "source", t: "แหล่ง", type: "badge", tones: SRC }, { k: "ms", t: "ms", type: "num" }, { k: "error", t: "ข้อผิดพลาด", wrap: true }],
  title: "การใช้ล่าสุด", unit: "ครั้ง", csvName: "Assistant_Usage", empty: "ยังไม่มีการใช้", sort: { k: "at", desc: true },
});
if (window.authReady) await authReady;
try {
  const r = await fetch("/api/crm/insights/assistant-usage");
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  if (!d.ready) { $("asof").textContent = "ยังไม่ได้ติดตั้ง Assistant_Log.sql"; return; }
  const by = Object.fromEntries(d.bySource.map(x => [x.source, x]));
  const tot = d.bySource.reduce((a, x) => a + x.n, 0);
  $("cfg").innerHTML = `<b>LLM :</b> ${d.configured ? `เปิด · ${esc(d.host)} · key ${d.keySet ? "ตั้งแล้ว" : "ไม่ได้ตั้ง"} · รอได้ ${d.timeoutMs} ms` : "ไม่ได้ตั้ง (ใช้ร่างจากกฎในระบบอย่างเดียว)"}
    <br><span class="note">30 วัน : ร่าง ${tot} ครั้ง · LLM ${(by.llm || {}).n || 0} (เฉลี่ย ${(by.llm || {}).avgMs || 0} ms) · LLM ล้ม ${(by.fallback || {}).n || 0} · กฎ ${(by.rules || {}).n || 0}</span>`;
  $("asof").textContent = d.configured ? "LLM เปิดอยู่" : "LLM ปิด";
  lv.set(d.rows);
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
