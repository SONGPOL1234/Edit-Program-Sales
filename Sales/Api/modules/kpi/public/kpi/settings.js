(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const DEPT = ["Electrical", "Dimension", "Pressure", "Temperature", "Mass", "Force & Torque", "Chemical", "Optical", "Time & Frequency", "อื่น ๆ"];
let pack = null;
await window.authReady;
$("year").value = new Date().getFullYear();
$("wYear").value = $("year").value;

async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const CAT = { FINANCE: "การเงิน", CUSTOMER: "ลูกค้า", PROCESS: "กระบวนการ", LEARN: "เรียนรู้" };
const BAND = { FINANCE: 40, CUSTOMER: 25, PROCESS: 20, LEARN: 15 };
const PERSPECTIVE = ["FINANCE", "CUSTOMER", "PROCESS", "LEARN"];
function paintWeights() {
  const g = $("group").value;
  const meta = new Map((pack.defs || []).map(d => [d.code, d]));
  const rows = (pack.weights || []).filter(w => w.group === g).map(w => Object.assign({}, w, meta.get(w.code) || {}));
  rows.sort((a, b) => (a.sort || 0) - (b.sort || 0) || String(a.name || a.code).localeCompare(String(b.name || b.code), "th"));
  /* ชุดที่เริ่มใช้ตามปี : เกณฑ์และเป้ามาจากแบบประเมิน แก้ได้เฉพาะน้ำหนัก */
  const since = rows.length && rows[0].fromYear;
  $("wForm").textContent = since ? `กลุ่มนี้ใช้หัวข้อตามแบบประเมินตั้งแต่ปี ${since} คะแนนคิดตามระดับ A ถึง E เป้ามาจากแบบประเมินและแก้ที่นี่ไม่ได้ เป้ารายคนจึงไม่มีผลกับหัวข้อเหล่านี้ กรอบการเงิน 40 ลูกค้า 25 กระบวนการ 20 เรียนรู้ 15 ไม่ใช้กับชุดนี้ ถ้าจะดูหรือแก้ชุดเดิมให้เลือกปีก่อน ${since}` : "";
  const html = PERSPECTIVE.map(cat => {
    const xs = rows.filter(w => w.cat === cat);
    if (!xs.length) return "";
    const head = `<tr><td colspan="3" class="note"><b>${CAT[cat]}</b> · <span data-band="${cat}"></span></td></tr>`;
    const body = xs.map(w => `<tr data-code="${esc(w.code)}" data-cat="${esc(cat)}">
      <td>${esc(w.name || w.code)}</td>
      <td class="r"><input data-w value="${w.weight}" inputmode="decimal" style="width:5rem;text-align:right"></td>
      <td class="r"><input data-t value="${w.target == null ? "" : w.target}" inputmode="decimal"${w.form ? " disabled" : ""} style="width:6rem;text-align:right"></td>
    </tr>`).join("");
    return head + body;
  }).join("");
  $("weights").tBodies[0].innerHTML = html || `<tr><td colspan="3" class="note">ยังไม่มีน้ำหนักของกลุ่มนี้</td></tr>`;
  sumWeights();
}
function sumWeights() {
  const band = {};
  let s = 0;
  $("weights").querySelectorAll("tr[data-code]").forEach(tr => {
    const w = Number(tr.querySelector("[data-w]").value) || 0;
    s += w;
    band[tr.dataset.cat] = (band[tr.dataset.cat] || 0) + w;
  });
  $("wSum").textContent = s.toFixed(2);
  PERSPECTIVE.forEach(cat => {
    const el = document.querySelector(`[data-band="${cat}"]`);
    if (el) el.textContent = (band[cat] || 0).toFixed(2) + ($("wForm").textContent ? "" : " / " + BAND[cat]);
  });
}
function paint() {
  const can = pack.canEdit;
  document.querySelectorAll("button").forEach(b => { b.disabled = !can; });
  $("asof").textContent = can ? "แก้ได้" : "ดูได้อย่างเดียว";
  $("sale").innerHTML = (pack.people || []).map(p => `<option>${esc(p.name)}</option>`).join("");
  $("aliasSale").innerHTML = $("sale").innerHTML;
  $("code").innerHTML = (pack.defs || []).map(d => `<option value="${esc(d.code)}">${esc(d.name)}</option>`).join("");
  paintWeights();
  $("aliases").tBodies[0].innerHTML = (pack.aliases || []).map(a => `<tr><td>${esc(a.alias)}</td><td>${esc(a.sale)}</td></tr>`).join("") || `<tr><td colspan="2" class="note">ยังไม่มีชื่อแฝง</td></tr>`;
  $("depts").tBodies[0].innerHTML = (pack.depts || []).map(d => `<tr><td>${esc(d.pattern)}</td><td>${esc(DEPT[d.dept] || d.dept)}</td><td class="r">${d.sort}</td><td><button type="button" class="btn sm" data-del="${d.id}" ${can ? "" : "disabled"}>เอาออก</button></td></tr>`).join("");
  $("hist").tBodies[0].innerHTML = (pack.history || []).map(h => `<tr><td>${esc(window.fmtDate(h.at))}</td><td>${esc(h.sale)}</td><td>${esc(h.code)}</td><td class="r">${h.oldTarget == null ? "" : h.oldTarget}</td><td class="r">${h.target == null ? "" : h.target}</td><td>${esc(h.by)}</td></tr>`).join("") || `<tr><td colspan="6" class="note">ยังไม่มีการแก้เป้า</td></tr>`;
}
async function load() {
  $("err").textContent = "";
  pack = await api("/api/kpi/setup?year=" + $("year").value);
  paint();
  const health = await api("/api/kpi/health?year=" + $("year").value + "&month=" + (new Date().getMonth() + 1));
  $("jobs").textContent = (health.jobs || []).map(j => `${j.job} ${j.result || "ยังไม่จบ"}${j.message ? " · " + j.message : ""}`).join(" · ") || "ยังไม่มีบันทึกงาน";
  $("odd").textContent = (health.anomalies || []).map(a => `${a.sale} กิจกรรมปลายเดือน ${a.late} รายการ สูงกว่าช่วงต้นเดือน`).join(" · ");
  $("checks").tBodies[0].innerHTML = (health.checks || []).map(c => `<tr><td>${esc(c.level)}</td><td class="wrap">${esc(c.item)}</td><td class="r">${c.n}</td><td class="wrap">${esc(c.fix)}</td></tr>`).join("") || `<tr><td colspan="4" class="note">ไม่พบรายการที่ต้องแก้</td></tr>`;
}
$("group").onchange = paintWeights;
$("weights").addEventListener("input", sumWeights);
$("wSave").onclick = async () => {
  const lines = [...$("weights").tBodies[0].rows].filter(tr => tr.dataset.code).map(tr => ({
    code: tr.dataset.code, weight: tr.querySelector("[data-w]").value, target: tr.querySelector("[data-t]").value,
  }));
  try { await api("/api/kpi/setup/weights", { year: pack.year, group: $("group").value, lines }); await load(); }
  catch (e) { $("err").textContent = e.message; }
};
$("tSave").onclick = async () => {
  try {
    await api("/api/kpi/setup/target", {
      year: Number($("year").value), sale: $("sale").value, code: $("code").value,
      target: $("target").value, weight: $("pWeight").value, reason: $("tReason").value,
    });
    await load();
  } catch (e) { $("err").textContent = e.message; }
};
$("gen").onclick = async () => {
  if (!confirm("สร้างเป้าปี " + $("year").value + " จากยอดปีก่อน โดยไม่ทับเป้าที่มีอยู่")) return;
  try { await api("/api/kpi/setup/generate", { year: Number($("year").value), overwrite: false }); await load(); }
  catch (e) { $("err").textContent = e.message; }
};
$("aSave").onclick = async () => {
  try { await api("/api/kpi/setup/alias", { alias: $("alias").value, sale: $("aliasSale").value }); $("alias").value = ""; await load(); }
  catch (e) { $("err").textContent = e.message; }
};
$("dSave").onclick = async () => {
  try { await api("/api/kpi/setup/dept", { pattern: $("pat").value, dept: Number($("dept").value), sort: Number($("sort").value) }); $("pat").value = ""; await load(); }
  catch (e) { $("err").textContent = e.message; }
};
$("depts").onclick = async e => {
  const b = e.target.closest("[data-del]"); if (!b) return;
  try { await api("/api/kpi/setup/dept", { id: Number(b.dataset.del), remove: true }); await load(); }
  catch (err) { $("err").textContent = err.message; }
};
$("sSave").onclick = async () => {
  try { await api("/api/kpi/setup/split", { no: $("qn").value, biz: Number($("biz").value), amount: Number($("amt").value) }); $("qn").value = ""; await load(); }
  catch (e) { $("err").textContent = e.message; }
};
$("year").onchange = () => { $("wYear").value = $("year").value; load().catch(e => { $("err").textContent = e.message; }); };
$("wYear").onchange = () => { $("year").value = $("wYear").value; $("year").onchange(); };
load().catch(e => { $("err").textContent = e.message; });
})();
