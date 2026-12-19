(function () {
"use strict";
const $ = id => document.getElementById(id);
const LEVEL = { error: ["error", "danger"], warn: ["warn", "warning"], info: ["info", "info"] };

const lv = ListView($("list"), {
  search: { ph: "ข้อความ requestId path", keys: ["msg", "error", "ref", "requestId", "path"] },
  chips: { k: "level", tones: LEVEL },
  cols: [
    { k: "at", t: "เวลา", type: "date" },
    { k: "level", t: "ระดับ", type: "badge", tones: LEVEL },
    { k: "requestId", t: "requestId" },
    { k: "path", t: "เส้นทาง" },
    { k: "msg", t: "ข้อความ", wrap: true },
    { k: "error", t: "รายละเอียด", wrap: true },
  ],
  title: "บันทึกล่าสุด", unit: "บรรทัด", csvName: "Server_Log", empty: "ไม่มี log", limit: 500,
});

const dep = ListView($("dep"), {
  cols: [{ k: "key", t: "เส้นทาง" }, { k: "n", t: "ครั้ง", type: "num" }, { k: "last", t: "ล่าสุด", type: "date" },
    { k: "user", t: "ผู้เรียกล่าสุด" }, { k: "agent", t: "โปรแกรม", wrap: true }, { k: "successor", t: "ใช้แทน" }],
  title: "เส้นทางเก่า", unit: "เส้นทาง", csvName: "Deprecated_Calls", empty: "ไม่มีการเรียกเส้นทางเก่าตั้งแต่เปิดเซิร์ฟเวอร์", sort: { k: "n", desc: true },
});
fetch("/api/logs/deprecated").then(r => r.json()).then(d => {
  dep.set(d.rows || []);
  document.getElementById("depNote").textContent = "นับตั้งแต่เปิดเซิร์ฟเวอร์ " + String(d.since || "").replace("T", " ").slice(0, 16)
    + " · เลิกใช้ " + (d.sunset || "") + " · ถ้ายังมีการเรียก ให้ย้ายโปรแกรมนั้นไปเส้นใหม่ก่อนวันเลิกใช้ (log ที่ kind = deprecated เก็บข้ามการเปิดใหม่)";
}).catch(() => {});

function loadStats() {
  return fetch("/api/logs/stats?window=15").then(r => r.json()).catch(() => ({ ok: false, errors: 0, warnings: 0, alert: false }));
}

function paintStats(s) {
  const el = $("alertBox");
  if (!s || s.ok === false) { el.innerHTML = ""; return; }
  if (s.alert) {
    el.innerHTML = `<div class="panel" style="border-color:var(--danger)"><b style="color:var(--danger)">⚠ error rate สูงผิดปกติ</b>`
      + ` — ${s.errors} ครั้งใน ${s.windowMin} นาทีล่าสุด (ช่วงก่อนหน้า ${s.prevErrors} ครั้ง)${s.warnings ? ` · warn ${s.warnings} ครั้ง` : ""}</div>`;
  } else {
    el.innerHTML = `<div class="panel"><b style="color:var(--ok,var(--success))">ปกติ</b>`
      + ` — ${s.errors} ครั้งใน ${s.windowMin} นาทีล่าสุด (ช่วงก่อนหน้า ${s.prevErrors} ครั้ง)${s.warnings ? ` · warn ${s.warnings} ครั้ง` : ""}</div>`;
  }
}

function load() {
  const p = new URLSearchParams();
  if ($("level").value) p.set("level", $("level").value);
  if ($("minutes").value) p.set("minutes", $("minutes").value);
  if ($("q").value.trim()) p.set("q", $("q").value.trim());
  p.set("limit", "500");
  $("asof").textContent = "กำลังโหลด…";
  return Promise.all([
    loadStats(),
    fetch("/api/logs?" + p.toString()).then(r => r.json()).catch(() => ({ ok: true, rows: [] })),
  ]).then(([stats, d]) => {
    paintStats(stats);
    $("asof").textContent = (d.rows || []).length + " บรรทัด";
    lv.set(d.rows || []);
  });
}

$("go").onclick = load;
$("q").addEventListener("keydown", e => { if (e.key === "Enter") load(); });
authReady.then(load).catch(() => {});
})();