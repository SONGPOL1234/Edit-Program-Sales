(function () {
"use strict";
const $ = id => document.getElementById(id);
const ST = { PENDING: ["รอส่ง", "warning"], FAILED: ["ล้มเหลว", "danger"], SENT: ["ส่งแล้ว", "success"] };

const lv = ListView($("list"), {
  search: { ph: "ประเภท เลขอ้างอิง ข้อผิดพลาด", keys: ["type", "ref", "lastError"] },
  chips: { k: "status", tones: ST },
  cols: [
    { k: "id", t: "#", type: "num" },
    { k: "type", t: "ประเภท", type: "key" },
    { k: "ref", t: "เลขอ้างอิง" },
    { k: "status", t: "สถานะ", type: "badge", tones: ST },
    { k: "attempts", t: "ครั้ง", type: "num" },
    { k: "nextTry", t: "ลองใหม่เมื่อ", type: "date" },
    { k: "created", t: "สร้างเมื่อ", type: "date" },
    { k: "lastError", t: "ข้อผิดพลาดล่าสุด", wrap: true },
    { t: "", csv: false, sort: false, html: r => r.status === "SENT" ? "" : `<button type="button" class="btn sm" data-retry="${r.id}">รีไดรฟ์</button>` },
  ],
  title: "งานทั้งหมด", unit: "รายการ", csvName: "Outbox", empty: "ไม่มีงาน",
  sort: { k: "id", desc: true }, limit: 500,
  actions: [
    { t: "รีไดรฟ์ทุก FAILED", on: () => retry({ all: true, status: "FAILED" }) },
    { t: "รีเฟรช", on: () => load() },
  ],
  onRow: r => openRow(r),
});

function retry(body) {
  return fetch("/api/outbox/retry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then(r => r.json()).then(j => {
      if (j.ok === false) throw new Error(j.error || "ล้มเหลว");
      return j;
    });
}

function load() {
  return fetch("/api/outbox?top=500").then(r => r.json()).then(d => {
    if (d.ready === false) {
      $("asof").textContent = "ยังไม่ได้ติดตั้ง Outbox.sql";
      $("sum").innerHTML = "";
      lv.set([]);
      return;
    }
    const s = d.sum;
    $("asof").textContent = "รอส่ง " + s.pending + " · ค้าง " + s.stuck + " · ล้มเหลว " + s.failed + " · ส่งแล้ว " + s.sent;
    ListView.kpis($("sum"), [
      { l: "รอส่ง", v: s.pending, tone: "warning" },
      { l: "ค้างรอส่ง (ถึงเวลายังไม่ส่ง)", v: s.stuck, tone: s.stuck ? "danger" : "success" },
      { l: "ล้มเหลว", v: s.failed, tone: s.failed ? "danger" : "success" },
      { l: "ส่งแล้ว", v: s.sent, tone: "brand" },
    ]);
    lv.set(d.rows || []);
  });
}

const dlg = ListView.dialog("dlg");
let current = null;
function openRow(r) {
  current = r;
  $("dErr").textContent = "";
  let text = r.payload || "";
  try { text = JSON.stringify(JSON.parse(text), null, 2); } catch (_) { /* แสดงตามเดิม */ }
  const err = r.lastError ? `\n\n— ข้อผิดพลาด —\n${r.lastError}` : "";
  $("detail").textContent = (r.type ? "ประเภท: " + r.type + (r.ref ? " · อ้างอิง: " + r.ref : "") + "\n\n" : "") + text + err;
  $("dRetry").style.display = r.status === "SENT" ? "none" : "";
  dlg.open();
}

$("list").addEventListener("click", e => {
  const b = e.target.closest("[data-retry]");
  if (!b) return;
  e.preventDefault();
  dlg.err("");
  retry({ ids: [Number(b.dataset.retry)] }).then(() => load()).catch(err => dlg.err(err.message));
});
$("dRetry").onclick = () => {
  if (!current) return;
  dlg.err("");
  retry({ ids: [current.id] }).then(() => { dlg.close(); return load(); }).catch(err => dlg.err(err.message));
};

authReady.then(load).catch(() => {});
})();