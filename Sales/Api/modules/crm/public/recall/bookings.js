/* ลูกค้าขอนัดรอบสอบเทียบจากพอร์ทัล : Sale เห็นเฉพาะลูกค้าตัวเอง (GET/POST /api/recall/bookings, /booking) */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const ST = { NEW: ["รอติดต่อ", "amber"], CONFIRMED: ["ยืนยันแล้ว", "indigo"], DONE: ["เสร็จ", "success"], CANCELLED: ["ยกเลิก", "neutral"] };
const MODE = { PICKUP: "ไปรับเครื่อง", DROPOFF: "ลูกค้านำมาส่ง", ONSITE: "สอบเทียบที่หน้างาน" };
const NEXT = { NEW: ["CONFIRMED", "CANCELLED"], CONFIRMED: ["CONFIRMED", "DONE", "CANCELLED"] };
const NEXT_T = { CONFIRMED: "ยืนยัน / เลื่อนวันนัด", DONE: "ปิดงาน", CANCELLED: "ยกเลิก" };
const dlg = ListView.dialog("dlg");
let cur = null;

const lv = ListView($("list"), {
  search: { ph: "เลขที่ ลูกค้า ผู้ติดต่อ CalID…", keys: ["id", "cid", "cust", "contact", "phone", "calids", "sale"] },
  chips: { k: "status", label: "สถานะ", tones: ST, off: ["DONE", "CANCELLED"] },
  kpis: [
    { l: "รอติดต่อ", tone: "amber", f: x => x.status === "NEW", v: rs => rs.length, s: rs => rs.reduce((a, x) => a + x.items, 0) + " เครื่อง" },
    { l: "ยืนยันแล้ว", tone: "indigo", f: x => x.status === "CONFIRMED", v: rs => rs.length, s: () => "คำขอ" },
  ],
  cols: [{ k: "id", t: "เลขที่", type: "key", html: x => "#" + x.id }, { k: "created", t: "ขอเมื่อ" },
    { k: "cid", t: "ลูกค้า", html: x => `<a href="../customers/#cid=${encodeURIComponent(x.cid)}">${esc(x.cid)}</a> ${esc(x.cust)}` },
    { k: "sale", t: "Sale" }, { k: "prefer", t: "วันที่สะดวก", type: "date" }, { k: "mode", t: "วิธีส่ง", html: x => esc(MODE[x.mode] || x.mode) },
    { k: "items", t: "เครื่อง", type: "num" }, { k: "calids", t: "CalID" },
    { k: "contact", t: "ผู้ติดต่อ", html: x => esc(x.contact) + (x.phone ? ` <a href="tel:${esc(x.phone)}">${esc(x.phone)}</a>` : "") },
    { k: "note", t: "หมายเหตุลูกค้า" },
    { k: "status", t: "สถานะ", type: "badge", tones: ST }, { k: "confirm", t: "วันนัด", type: "date" }, { k: "staffNote", t: "บันทึก" }, { k: "by", t: "ผู้ตอบ" },
    { t: "", csv: false, sort: false, html: x => NEXT[x.status] ? `<button class="btn sm" data-id="${x.id}">ตอบ</button>` : "" }],
  title: "คำขอนัด", unit: "คำขอ", csvName: "Portal_Booking", empty: "ยังไม่มีลูกค้าขอนัด", sort: { k: "id", desc: true },
});
async function load() {
  const d = await api("/api/recall/bookings");
  lv.set(d.rows);
  const n = d.rows.filter(x => x.status === "NEW").length;
  $("asof").textContent = n ? "รอติดต่อ " + n + " คำขอ" : "ไม่มีคำขอค้าง";
  const id = Number(new URLSearchParams(location.hash.slice(1)).get("id"));
  const hit = id && d.rows.find(x => x.id === id);
  if (hit && NEXT[hit.status]) open(hit);
}
function open(x) {
  cur = x;
  $("dT").textContent = "คำขอนัด #" + x.id + " · " + x.cid + " " + x.cust;
  $("dInfo").textContent = `${x.items} เครื่อง (${x.calids}) · สะดวก ${x.prefer} · ${MODE[x.mode] || x.mode} · ${x.contact} ${x.phone}${x.note ? " · " + x.note : ""}`;
  $("dSt").innerHTML = NEXT[x.status].map(s => `<option value="${s}">${NEXT_T[s]}</option>`).join("");
  $("dDate").value = x.confirm || x.prefer;
  $("dNote").value = "";
  dlg.open();
}
$("list").addEventListener("click", e => {
  const b = e.target.closest("button[data-id]");
  if (b) open(lv.shown().find(x => x.id === Number(b.dataset.id)));
});
$("dSave").onclick = async () => {
  try {
    await api("/api/recall/booking", { id: cur.id, status: $("dSt").value, date: $("dDate").value, note: $("dNote").value });
    dlg.close(); history.replaceState(null, "", location.pathname); await load();
  } catch (e) { dlg.err(e.message); }
};
if (window.authReady) await authReady;
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
