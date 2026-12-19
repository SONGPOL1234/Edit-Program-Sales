/* ทะเบียนเครื่องให้เช่าและตารางว่าง (GET /api/rental/units, /calendar · POST /unit = เจ้าหน้าที่ ผู้จัดการ) */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const { esc, money } = ListView;
/* วันที่จาก SQL DATE มากับเวลา 00:00Z : ตัดเหลือวัน */
const fd = s => ListView.date(s ? String(s).slice(0, 10) : "");
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const iso = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const TODAY = iso(new Date());
const ST = { AVAILABLE: ["ว่าง", "success"], OUT: ["ออกอยู่", "info"], MAINT: ["ซ่อม / สอบเทียบ", "warning"], RETIRED: ["เลิกใช้", "neutral"] };
const dlg = ListView.dialog("dlg");
let can = {}, cur = null;

const lv = ListView($("list"), {
  search: { ph: "รหัส ชื่อ รุ่น S/N CalID…", keys: ["UnitCode", "Description", "Manufacturer", "Model", "SerialNo", "CalID", "CurContract", "CurCustomerName"] },
  chips: { k: "Status", label: "สถานะ", tones: ST, off: ["RETIRED"] },
  kpis: [
    { l: "ว่าง", tone: "success", f: x => x.Status === "AVAILABLE", v: rs => rs.length, s: rs => rs.filter(x => x.NextBooking).length + " มีจองถัดไป" },
    { l: "ออกอยู่", tone: "info", f: x => x.Status === "OUT", v: rs => rs.length, s: rs => "มัดจำรวม " + money(rs.reduce((a, x) => a + x.Deposit, 0)) },
    { l: "ใบรับรองใกล้หมด", tone: "warning", f: x => x.Status !== "RETIRED" && (x.CalDays == null || x.CalDays <= 30), v: rs => rs.length, s: () => "ภายใน 30 วัน" },
    { l: "ใช้งานเฉลี่ย 365 วัน", tone: "indigo", f: x => x.Status !== "RETIRED", v: rs => rs.length ? (rs.reduce((a, x) => a + x.Util365, 0) / rs.length).toFixed(1) + "%" : "-", s: rs => rs.length + " เครื่อง" },
  ],
  cols: [
    { k: "UnitCode", t: "รหัส", type: "key" },
    { k: "Description", t: "เครื่อง", html: x => esc(x.Description) + ` <span class="lmeta">${esc([x.Manufacturer, x.Model].filter(Boolean).join(" "))}</span>` },
    { k: "SerialNo", t: "S/N" }, { k: "CalID", t: "CalID" },
    { k: "Status", t: "สถานะ", type: "badge", tones: ST },
    { k: "CalDue", t: "ใบรับรองหมด", type: "date", html: x => (x.CalDays != null && x.CalDays <= 30 ? `<span class="badge t-${x.CalDays < 0 ? "danger" : "amber"}">${esc(fd(x.CalDue))}</span>` : esc(fd(x.CalDue)) || `<span class="badge t-danger">ไม่มี</span>`) },
    { k: "DayRate", t: "รายวัน", type: "money" }, { k: "MonthRate", t: "รายเดือน", type: "money" }, { k: "Deposit", t: "มัดจำ", type: "money" },
    { k: "CurContract", t: "สัญญาปัจจุบัน", html: x => x.CurContract ? `<a href="./#no=${encodeURIComponent(x.CurContract)}">${esc(x.CurContract)}</a> ${esc(x.CurCustomerName || "")}` : "" },
    { k: "CurEnd", t: "กำหนดคืน", type: "date" }, { k: "NextBooking", t: "จองถัดไป", type: "date" },
    { k: "Util365", t: "ใช้งาน %", type: "num" }, { k: "Note", t: "หมายเหตุ" },
  ],
  title: "เครื่องให้เช่า", unit: "เครื่อง", csvName: "Rental_Units", empty: "ยังไม่มีเครื่องให้เช่า",
  sort: { k: "UnitCode", desc: false }, onRow: x => edit(x),
  actions: [{ t: "+ เพิ่มเครื่อง", cls: "primary", id: "aNew", on: () => edit(null) }],
});

/* ปุ่มเพิ่มแสดงหลังรู้สิทธิ์ (summary.can) */
if ($("aNew")) $("aNew").hidden = true;

async function load() {
  const [s, d] = await Promise.all([api("/api/rental/summary"), api("/api/rental/units?all=1")]);
  can = s.can || {};
  if ($("aNew")) $("aNew").hidden = !can.desk;
  lv.set(d.rows);
  $("asof").textContent = `ว่าง ${s.UnitsAvail} · ออก ${s.UnitsOut} · ซ่อม ${s.UnitsMaint}` + (s.CalSoon ? ` · ใบรับรองใกล้หมด ${s.CalSoon}` : "");
}
const F = { fCode: "UnitCode", fDesc: "Description", fMfr: "Manufacturer", fModel: "Model", fSn: "SerialNo", fCal: "CalID", fDay: "DayRate", fMonth: "MonthRate", fDep: "Deposit", fNote: "Note" };
function edit(x) {
  if (!can.desk) return;
  cur = x;
  $("dT").textContent = x ? "แก้เครื่อง " + x.UnitCode : "เพิ่มเครื่องให้เช่า";
  Object.keys(F).forEach(k => { $(k).value = x && x[F[k]] != null ? x[F[k]] : ""; });
  $("fDue").value = x && x.CalDue ? String(x.CalDue).slice(0, 10) : "";
  const out = x && x.Status === "OUT";
  $("fStatus").innerHTML = out ? `<option value="">ออกอยู่ (เปลี่ยนได้เมื่อคืนแล้ว)</option>`
    : `<option value="AVAILABLE">ว่าง</option><option value="MAINT">ซ่อม / สอบเทียบ</option><option value="RETIRED">เลิกใช้</option>`;
  $("fStatus").disabled = out;
  if (!out) $("fStatus").value = x ? x.Status : "AVAILABLE";
  dlg.open();
}
$("fSave").onclick = async () => {
  try {
    await api("/api/rental/unit", {
      id: cur && cur.UnitId, code: $("fCode").value, description: $("fDesc").value, manufacturer: $("fMfr").value, model: $("fModel").value,
      serial: $("fSn").value, calId: $("fCal").value, dayRate: $("fDay").value, monthRate: $("fMonth").value, deposit: $("fDep").value,
      calDue: $("fDue").value, status: $("fStatus").value || null, note: $("fNote").value,
    });
    dlg.close(); await load();
  } catch (e) { dlg.err(e.message); }
};

/* ---------- ตารางว่าง ---------- */
async function grid() {
  const from = $("cFrom").value || TODAY;
  const n = Number($("cDays").value);
  const to = addDays(from, n - 1);
  const d = await api(`/api/rental/calendar?from=${from}&to=${to}`);
  const days = Array.from({ length: n }, (_, i) => addDays(from, i));
  const we = s => [0, 6].includes(new Date(s + "T00:00:00Z").getUTCDay());
  const head = `<thead><tr><th class="u">เครื่อง</th>${days.map(s => `<th class="${s === TODAY ? "today" : we(s) ? "we" : ""}" title="${esc(fd(s))}">${Number(s.slice(8))}</th>`).join("")}</tr></thead>`;
  const by = {};
  d.spans.forEach(x => { (by[x.UnitId] = by[x.UnitId] || []).push(x); });
  const body = d.units.map(u => {
    const cells = days.map(s => {
      const sp = (by[u.UnitId] || []).find(x => {
        const end = x.ReturnedAt ? String(x.ReturnedAt).slice(0, 10) : (x.Status === "OUT" && x.EndDate < TODAY ? TODAY : String(x.EndDate).slice(0, 10));
        return String(x.StartDate).slice(0, 10) <= s && s <= end;
      });
      let cls = "", tip = "";
      if (sp) {
        const late = sp.Status === "OUT" && s > String(sp.EndDate).slice(0, 10);
        cls = !sp.ContractNo ? "x" : sp.ReturnedAt || sp.Status === "RETURNED" ? "r" : late ? "l" : sp.Status === "OUT" ? "o" : "b";
        tip = sp.ContractNo ? `${sp.ContractNo} ${sp.CustomerName || ""}` : "ติดสัญญาลูกค้าอื่น";
      } else if (u.Status === "MAINT") { cls = "m"; tip = "ซ่อม / สอบเทียบ"; }
      else if (!u.CalDue || String(u.CalDue).slice(0, 10) < s) { cls = "c"; tip = "ใบรับรองหมด"; }
      else if (we(s)) cls = "we";
      const inner = sp && sp.ContractNo ? `<a href="./#no=${encodeURIComponent(sp.ContractNo)}" aria-label="${esc(tip)}"></a>` : "";
      return `<td class="${cls}"${tip ? ` title="${esc(fd(s) + " · " + tip)}"` : ""}>${inner}</td>`;
    }).join("");
    return `<tr><td class="u"><b>${esc(u.UnitCode)}</b> ${esc(u.Description)}</td>${cells}</tr>`;
  }).join("");
  $("grid").innerHTML = head + `<tbody>${body || `<tr><td class="u">ยังไม่มีเครื่อง</td></tr>`}</tbody>`;
}
$("cFrom").addEventListener("change", () => grid().catch(e => { $("asof").textContent = e.message; }));
$("cDays").addEventListener("change", () => grid().catch(e => { $("asof").textContent = e.message; }));
let gridDone = false;
ListView.tabs("tabs", t => { if (t === "cal" && !gridDone) { gridDone = true; $("cFrom").value = TODAY; grid().catch(e => { $("asof").textContent = e.message; }); } });

if (window.authReady) await authReady;
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
