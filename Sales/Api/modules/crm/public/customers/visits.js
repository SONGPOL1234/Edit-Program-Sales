(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
const GEO = { NEAR: ["อยู่ที่ลูกค้า", "success"], FAR: ["ห่างจากลูกค้า", "danger"], NOCUST: ["ลูกค้ายังไม่มีพิกัด", "neutral"], NONE: ["ไม่ได้เช็กอิน", "warning"] };
const iso = d => d.toISOString().slice(0, 10);
const lv = ListView($("list"), {
  head: `<div><label for="from">ตั้งแต่</label><input type="date" id="from" value="${iso(new Date(Date.now() - 30 * 864e5))}"></div>
    <div><label for="to">ถึง</label><input type="date" id="to" value="${iso(new Date())}"></div>`,
  search: { ph: "ลูกค้า เรื่อง ผู้ติดต่อ", keys: ["cid", "cust", "subject", "contact"] },
  selects: [{ k: "sale", label: "Sale", all: "ทุกคน" }],
  chips: { k: "geoSt", label: "เช็กอิน", tones: GEO },
  kpis: [{ l: "เข้าพบทั้งหมด", tone: "brand", s: rs => new Set(rs.map(x => x.cid)).size + " ลูกค้า" },
    ...Object.entries(GEO).map(([k, v]) => ({ l: v[0], tone: v[1], f: x => x.geoSt === k })),
    { l: "มีรูปประกอบ", tone: "teal", f: x => x.photo }],
  cols: [{ k: "date", t: "วันที่", type: "date" },
    { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true },
    { k: "subject", t: "เรื่อง", wrap: true, html: x => `${esc(x.subject)}${x.contact ? `<span class="age">${esc(x.contact)}</span>` : ""}`, csv: x => x.subject },
    { k: "geoSt", t: "เช็กอิน", type: "badge", tones: GEO },
    { k: "dist", t: "ระยะ (ม.)", type: "num", html: x => x.dist == null ? "" : x.dist.toLocaleString("en-US") + (x.acc ? `<span class="age">แม่น ±${x.acc} ม.</span>` : ""), csv: x => x.dist },
    { k: "photo", t: "รูป", sortBy: x => (x.photo ? 1 : 0), csv: x => (x.photo ? "มี" : ""), html: x => x.photo ? `<a href="/api/crm/activity/photo?id=${x.id}" target="_blank" rel="noopener">ดูรูป</a>` : "" },
    { k: "sale", t: "Sale" }, { k: "at", t: "บันทึกเมื่อ" }],
  title: "การเข้าพบ", unit: "ครั้ง", csvName: "Customer_Visits", empty: "ไม่มีการเข้าพบในช่วงนี้", sort: { k: "date", desc: true },
});
async function load() {
  const r = await fetch(`/api/crm/visits?from=${$("from").value}&to=${$("to").value}`);
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  lv.set(d.rows || []);
  $("asof").textContent = (d.rows || []).length + " ครั้ง · " + (d.rows || []).filter(x => x.checkin).length + " เช็กอิน";
}
const reload = () => load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
$("from").addEventListener("change", reload); $("to").addEventListener("change", reload);
reload();
})();
