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
const GROUP = { G2: "กลุ่ม 2", AD: "Admin กลุ่ม 1", A2: "Admin กลุ่ม 2" };
let pack = { topics: [], people: [], rows: [] };
const dlg = ListView.dialog("dlg");
const nowY = new Date().getFullYear();
$("year").innerHTML = [nowY, nowY - 1].map(y => `<option value="${y}">${y}</option>`).join("");
const topic = code => pack.topics.find(t => t.code === code);
const lv = ListView($("list"), {
  search: { ph: "ชื่อ อ้างอิง หมายเหตุ", keys: ["sale", "topic", "ref", "note"] },
  selects: [{ k: "topic", label: "หัวข้อ", all: "ทุกหัวข้อ" }],
  dates: { k: "date", label: "วันที่" },
  chips: { k: "result", tones: { OK: ["ครบ", "success"], MISS: ["ไม่ครบ", "danger"], RET: ["คืนสินค้า", "warning"] } },
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "topic", t: "หัวข้อ" }, { k: "sale", t: "ชื่อ", wrap: true },
    { k: "result", t: "ผล", type: "badge", tones: { OK: ["ครบ", "success"], MISS: ["ไม่ครบ", "danger"], RET: ["คืนสินค้า", "warning"] } },
    { k: "ref", t: "อ้างอิง" }, { k: "note", t: "หมายเหตุ", wrap: true },
    { t: "", csv: false, sort: false, html: x => `<button class="btn sm danger" data-id="${x.id}">ยกเลิก</button>` }],
  title: "เหตุการณ์ที่บันทึก", unit: "รายการ", csvName: "Kpi_Events", empty: "ยังไม่มีรายการในปีนี้", sort: { k: "date", desc: true },
  actions: [{ t: "+ บันทึกเหตุการณ์", cls: "primary", on: openNew }],
});
function fillPeople() {
  const t = topic($("code").value);
  const names = pack.people.filter(p => t && t.groups.includes(p.group));
  $("sale").innerHTML = names.map(p => `<option value="${esc(p.name)}">${esc(p.name)} · ${esc(GROUP[p.group] || p.group)}</option>`).join("") || `<option value="">ไม่มีชื่อในกลุ่มนี้</option>`;
  const returns = t && t.code === "RTN_RATE";
  $("passBox").hidden = !!returns;
  $("passed").innerHTML = t ? `<option value="1">${esc(t.pass)}</option>${t.fail ? `<option value="0">${esc(t.fail)}</option>` : ""}` : "";
  $("hint").textContent = t ? t.hint : "";
}
function openNew() {
  $("date").value = new Date().toISOString().slice(0, 10);
  $("ref").value = "";
  $("note").value = "";
  fillPeople();
  dlg.open();
}
async function load() {
  pack = await api("/api/kpi/process-log?year=" + $("year").value);
  if (!$("code").options.length) {
    $("code").innerHTML = pack.topics.filter(t => !t.auto).map(t => `<option value="${esc(t.code)}">${esc(t.name)}</option>`).join("");
    $("code").onchange = fillPeople;
  }
  const name = new Map(pack.topics.map(t => [t.code, t.name]));
  pack.rows.forEach(x => {
    x.topic = name.get(x.code) || x.code;
    x.result = x.code === "RTN_RATE" ? "RET" : x.passed ? "OK" : "MISS";
  });
  $("asof").textContent = "ปี " + pack.year + " · " + pack.rows.length + " รายการ";
  lv.set(pack.rows);
}
$("year").onchange = () => load().catch(e => { $("asof").textContent = e.message; });
$("bSave").onclick = async () => {
  try {
    await api("/api/kpi/process-log", {
      code: $("code").value, date: $("date").value, sale: $("sale").value,
      passed: $("passed").value !== "0", ref: $("ref").value, note: $("note").value,
    });
    dlg.close();
    await load();
  } catch (e) { dlg.err(e.message); }
};
$("list").addEventListener("click", async e => {
  const b = e.target.closest("button[data-id]");
  if (!b) return;
  const reason = prompt("เหตุผลที่ยกเลิกรายการนี้");
  if (!reason || !reason.trim()) return;
  try { await api("/api/kpi/process-log/remove", { id: +b.dataset.id, reason: reason.trim() }); await load(); } catch (err) { alert(err.message); }
});
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
