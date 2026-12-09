/* KPI account : สกอร์การ์ดรายแผนกและรายคน รายการใบค้างอยู่ที่หน้าลูกหนี้และทวงหนี้ */
(function () {
"use strict";
const $ = id => document.getElementById(id);
const LV = window.ListView, esc = LV.esc, num = LV.num, date = LV.date;
let pack = null;

function tile(l, v, s, tone) {
  return `<div class="kpi" style="--k:var(--${tone})"><div class="l"><i class="dot" style="--c:var(--${tone})"></i>${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
}

const GRADE = { A: "success", B: "info", C: "warning", D: "danger", E: "danger" };
const KIND = { INV: "ใบแจ้งหนี้", TAX: "ใบกำกับ" };
const FOUND = { INTERNAL: "ก่อนส่ง", EXTERNAL: "หลังส่ง" };
const CAUSE = { ACCOUNT: "บัญชี", OTHER: "อื่น ๆ" };
const MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const ENTRY = [
  ["INT_ERR", "ความผิดพลาดภายใน", "ใบที่จับได้ก่อนส่ง", "ใบแจ้งหนี้ที่ออก"],
  ["EXT_ERR", "ความผิดพลาดภายนอก", "ใบที่ถูกตีกลับ", "ใบแจ้งหนี้ที่ออก"],
  ["TAX_ERR", "ใบกำกับภาษี", "ใบกำกับที่ออกใหม่", "ใบกำกับที่ออก"],
  ["BAD_DEBT", "หนี้สูญ", "ยอดตัดสูญ (บาท)", "ยอดวางบิล (บาท)"],
  ["CHASE", "ทวงภายใน 7 วัน", "ใบที่ทวงทัน", "ใบที่เลยกำหนด"],
];

function gradeHtml(g) {
  if (!g) return `<span class="badge t-neutral">–</span>`;
  return `<span class="badge t-${GRADE[g] || "neutral"}">${g}</span>`;
}
function post(path, body) {
  return fetch("/api/kpi" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(async r => {
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.status);
    return j;
  });
}
function renderScore() {
  const s = pack.score || {};
  const tone = s.grade ? GRADE[s.grade] : "brand";
  const scope = pack.scope || { id: 0, name: "แผนก", position: "" };
  $("aScoreTitle").textContent = scope.id ? "สกอร์การ์ดของ " + scope.name : "สกอร์การ์ดแผนก";
  $("aScoreTiles").innerHTML = [
    tile(scope.id ? "ผลของคนนี้" : "ผลของแผนก", s.pct == null ? "–" : s.pct.toFixed(1) + "%", s.weightUsed ? `คะแนน ${num(s.total)} จากน้ำหนัก ${num(s.weightUsed)}` : "ยังไม่มีข้อที่คิดคะแนน", tone),
    tile("เกรด", s.grade || "–", s.weightUsed >= 50 ? "A ตั้งแต่ 95 · B ตั้งแต่ 85 · C ตั้งแต่ 70" : "ยังไม่ให้เกรด เพราะน้ำหนักที่มีข้อมูลต่ำกว่า 50", s.grade ? GRADE[s.grade] : "neutral"),
    tile("น้ำหนักที่ใช้", num(s.weightUsed), "จาก " + num(s.weightAll || 100) + " · ข้อที่ยังไม่มีข้อมูลไม่เข้าตัวหาร", "info"),
  ].join("");
  $("aKpi").tBodies[0].innerHTML = (pack.kpis || []).map(k => {
    const actual = k.actual == null ? "–" : (k.dir === "L" ? k.actual.toFixed(2) : k.actual.toFixed(1)) + "%";
    const detail = k.scored ? `${num(k.num)} / ${num(k.den)}` : (k.reason || "");
    return `<tr><td>${esc(k.name)}<small style="display:block;color:var(--muted)">น้ำหนัก ${k.weight}</small></td><td class="wrap">${esc(k.formula)}</td><td class="r">${actual}<small style="display:block;color:var(--muted)">${esc(detail)}</small></td><td>${esc(k.target)}</td><td>${gradeHtml(k.grade)}</td><td class="r">${k.scored ? num(k.score) + " / " + k.weight : "–"}</td></tr>`;
  }).join("") || `<tr><td colspan="6" class="note">ยังไม่มีหัวข้อ</td></tr>`;
  const used = (pack.kpis || []).filter(k => k.scored);
  $("aKpi").tFoot.innerHTML = `<tr><td colspan="5">รวมข้อที่มีข้อมูล ${used.length} ข้อ</td><td class="r">${s.weightUsed ? num(s.total) + " / " + num(s.weightUsed) : "–"}</td></tr>`;
  $("aScoreNote").textContent = (scope.id ? scope.position + " · ผลของคนนี้แยกจากแผนก · " : "ผลของแผนก · ") + "เกรด A = 5 คะแนนของน้ำหนักข้อนั้น เกรด E = 1 คะแนน เปอร์เซ็นต์ = คะแนนรวม ÷ น้ำหนักของข้อที่มีข้อมูล เกรดออกเมื่อน้ำหนักที่มีข้อมูลถึง 50";
  const deptPct = pack.deptScore && pack.deptScore.pct != null ? " " + pack.deptScore.pct.toFixed(1) + "%" : "";
  $("aPeople").innerHTML = [`<button type="button" class="btn${scope.id ? "" : " on"}" data-who="0">แผนก${deptPct}</button>`]
    .concat((pack.people || []).map(p => {
      const pct = p.score && p.score.pct != null ? " " + p.score.pct.toFixed(1) + "%" : "";
      const g = p.score && p.score.grade ? " " + p.score.grade : "";
      return `<button type="button" class="btn${scope.id === p.id ? " on" : ""}" data-who="${p.id}">${esc(p.name)}${pct}${g}</button>`;
    })).join("");
  $("vEntryNote").textContent = scope.id
    ? "หัวข้อมาตรฐานของ " + scope.name + " ใช้ตัวเลขจากระบบชุดเดียวกับแผนก ตารางนี้ใช้กับหัวข้อที่เพิ่มให้คนนี้"
    : "หัวข้อมาตรฐานคิดจากระบบ ตารางนี้ใช้กับหัวข้อที่เพิ่มเอง เว้นว่างทั้งตัวตั้งและตัวหารคือลบค่าของเดือนนั้น";
  $("pStd").hidden = !scope.id;
  const savedMonths = [...new Set((pack.entries || []).map(e => e.month))].sort((a, b) => a - b);
  $("aMonths").innerHTML = savedMonths.map(m => `<button type="button" class="btn${Number($("vMonth").value) === m ? " on" : ""}" data-month="${m}">${MONTH[m - 1]}</button>`).join("")
    || `<span class="note">ยังไม่มีเดือนที่บันทึก</span>`;
  $("aErrLog").tBodies[0].innerHTML = (pack.errors || []).map(e => `<tr><td>${date(e.date)}</td><td>${esc(KIND[e.kind] || e.kind)}</td><td><b>${esc(e.doc)}</b></td><td>${esc(FOUND[e.found] || e.found)}</td><td>${esc(CAUSE[e.cause] || e.cause)}</td><td class="wrap">${esc(e.note)}</td><td><button type="button" class="btn" data-del="${e.id}">ลบ</button></td></tr>`).join("")
    || `<tr><td colspan="7" class="note">ยังไม่มีบันทึกใบผิดในปีนี้</td></tr>`;
  const topics = pack.topics || [];
  const assigns = pack.assigns || [];
  const on = new Set(assigns.filter(a => a.active).map(a => a.code));
  $("pStdList").innerHTML = (pack.standards || []).filter(s => !on.has(s.code)).map(s => `<button type="button" class="btn" data-std="${esc(s.code)}" data-w="${s.weight}">${esc(s.name)} · น้ำหนัก ${s.weight}</button>`).join("")
    || `<span class="note">ใส่หัวข้อมาตรฐานครบแล้ว</span>`;
  const own = topics.map(t => `<div class="hb"><span>${esc(t.name)}<small style="display:block;color:var(--muted)">${esc(t.numLabel)} / ${esc(t.denLabel)} · น้ำหนัก ${t.weight} · เป้า ${t.target}%</small></span><span></span><span class="n">${t.active ? "" : `<span class="badge t-neutral">เลิกใช้</span> `}<button type="button" class="btn" data-code="${esc(t.code)}" data-on="${t.active ? "0" : "1"}">${t.active ? "เลิกใช้" : "ใช้ต่อ"}</button></span></div>`);
  const std = assigns.map(a => `<div class="hb"><span>${esc(a.name)}<small style="display:block;color:var(--muted)">หัวข้อมาตรฐาน · น้ำหนัก ${a.weight}</small></span><span></span><span class="n">${a.active ? "" : `<span class="badge t-neutral">เลิกใช้</span> `}<button type="button" class="btn" data-assign="${esc(a.code)}" data-on="${a.active ? "0" : "1"}">${a.active ? "เลิกใช้" : "ใช้ต่อ"}</button></span></div>`);
  $("tList").innerHTML = own.concat(std).join("") || `<p class="note">ยังไม่มีหัวข้อที่เพิ่มเอง</p>`;
}
function entryRows() {
  const base = (pack && pack.manuals) ? pack.manuals.map(m => [m.code, m.name, m.numLabel, m.denLabel]) : ENTRY;
  const extra = (pack && pack.topics || []).filter(t => t.active).map(t => [t.code, t.name, t.numLabel, t.denLabel]);
  return base.concat(extra);
}
function buildEntry() {
  $("vEntry").tBodies[0].innerHTML = entryRows().map(([code, name, up, down]) => `<tr><td>${esc(name)}<small style="display:block;color:var(--muted)">${esc(up)} / ${esc(down)}</small></td><td class="r"><input id="n-${code}" class="entry-in" inputmode="decimal"></td><td class="r"><input id="d-${code}" class="entry-in" inputmode="decimal"></td><td><input id="t-${code}" maxlength="400"></td></tr>`).join("");
}
function fillEntry() {
  const m = Number($("vMonth").value);
  const rows = (pack && pack.entries || []).filter(e => e.month === m);
  entryRows().forEach(([code]) => {
    const hit = rows.find(e => e.code === code);
    $("n-" + code).value = hit ? hit.num : "";
    $("d-" + code).value = hit ? hit.den : "";
    $("t-" + code).value = hit ? hit.note : "";
  });
}
function render() {
  renderScore();
}

async function load(personId) {
  $("aErr").textContent = "";
  const year = $("aYear").value;
  const person = personId != null ? personId : ($("aWho").value || "0");
  const r = await fetch("/api/kpi/account-kpi?" + new URLSearchParams({ year, person }));
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  pack = j;
  const who = String((j.scope && j.scope.id) || 0);
  $("aWho").innerHTML = `<option value="0">แผนก</option>` + (j.people || []).map(p => `<option value="${p.id}">${esc(p.name)} · ${esc(p.position)}</option>`).join("");
  $("aWho").value = who;
  render();
  buildEntry();
  fillEntry();
}

function init() {
  const y = new Date().getFullYear();
  $("aYear").innerHTML = [y, y - 1, y - 2].map(v => `<option value="${v}">${v}</option>`).join("");
  $("aYear").onchange = () => load().catch(err => { $("aErr").textContent = err.message; });
  $("aWho").onchange = () => load().catch(err => { $("aErr").textContent = err.message; });
  $("pAdd").onclick = () => {
    $("aErr").textContent = "";
    post("/account-kpi/person", { name: $("pName").value, position: $("pPos").value })
      .then(j => { $("pName").value = ""; $("pPos").value = ""; return load(j.id); })
      .catch(err => { $("aErr").textContent = err.message; });
  };
  $("aPeople").onclick = e => {
    const b = e.target.closest("[data-who]"); if (!b) return;
    load(b.dataset.who).catch(err => { $("aErr").textContent = err.message; });
  };
  $("pStdList").onclick = e => {
    const b = e.target.closest("[data-std]"); if (!b) return;
    $("tErr").textContent = "";
    post("/account-kpi/assign", { person: Number($("aWho").value), code: b.dataset.std, weight: Number(b.dataset.w) })
      .then(() => load())
      .catch(err => { $("tErr").textContent = err.message; });
  };
  const today = new Date();
  $("vMonth").innerHTML = MONTH.map((name, i) => `<option value="${i + 1}">${name}</option>`).join("");
  $("vMonth").value = String(today.getMonth() + 1);
  buildEntry();
  $("vMonth").onchange = () => { fillEntry(); if (pack) render(); };
  $("vSave").onclick = () => {
    $("vErr").textContent = "";
    const rows = entryRows().map(([code]) => ({ code, num: $("n-" + code).value.trim(), den: $("d-" + code).value.trim(), note: $("t-" + code).value.trim() }));
    post("/account-kpi/entry", { year: Number($("aYear").value), month: Number($("vMonth").value), person: Number($("aWho").value || 0), rows })
      .then(() => load())
      .catch(err => { $("vErr").textContent = err.message; });
  };
  $("eDate").value = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
  $("eSave").onclick = () => {
    $("eErr").textContent = "";
    post("/account-kpi/error", { kind: $("eKind").value, found: $("eFound").value, cause: $("eCause").value, doc: $("eDoc").value, date: $("eDate").value, note: $("eNote").value })
      .then(() => { $("eDoc").value = ""; $("eNote").value = ""; return load(); })
      .catch(err => { $("eErr").textContent = err.message; });
  };
  $("aMonths").onclick = e => {
    const b = e.target.closest("[data-month]"); if (!b) return;
    $("vMonth").value = b.dataset.month;
    fillEntry();
    render();
  };
  $("tAdd").onclick = () => {
    $("tErr").textContent = "";
    post("/account-kpi/topic", {
      name: $("tName").value, numLabel: $("tNum").value, denLabel: $("tDen").value,
      dir: $("tDir").value, target: $("tTarget").value, weight: $("tWeight").value,
      person: Number($("aWho").value || 0),
    }).then(() => { $("tName").value = ""; $("tNum").value = ""; $("tDen").value = ""; $("tTarget").value = ""; return load(); })
      .catch(err => { $("tErr").textContent = err.message; });
  };
  $("tList").onclick = e => {
    const b = e.target.closest("[data-code], [data-assign]"); if (!b) return;
    $("tErr").textContent = "";
    const path = b.dataset.assign ? "/account-kpi/assign/active" : "/account-kpi/topic/active";
    const body = b.dataset.assign
      ? { person: Number($("aWho").value), code: b.dataset.assign, active: Number(b.dataset.on) }
      : { code: b.dataset.code, active: Number(b.dataset.on) };
    post(path, body)
      .then(() => load())
      .catch(err => { $("tErr").textContent = err.message; });
  };
  $("aClose").onclick = () => {
    const month = Number($("vMonth").value);
    if (!confirm("ปิดสกอร์การ์ดบัญชีของเดือนนี้")) return;
    post("/account-kpi/close", { year: Number($("aYear").value), month, reason: "ปิดเดือน" })
      .then(() => { $("aCloseErr").textContent = "ปิดแล้ว"; return load(); })
      .catch(err => { $("aCloseErr").textContent = err.message; });
  };
  $("aReopen").onclick = () => {
    const reason = prompt("เหตุผลที่เปิดเดือนบัญชี");
    if (!reason || !reason.trim()) return;
    post("/account-kpi/reopen", { year: Number($("aYear").value), month: Number($("vMonth").value), reason: reason.trim() })
      .then(() => { $("aCloseErr").textContent = "เปิดแล้ว"; return load(); })
      .catch(err => { $("aCloseErr").textContent = err.message; });
  };
  $("aErrLog").tBodies[0].onclick = e => {
    const b = e.target.closest("[data-del]"); if (!b) return;
    $("eErr").textContent = "";
    post("/account-kpi/error/remove", { id: Number(b.dataset.del) })
      .then(() => load())
      .catch(err => { $("eErr").textContent = err.message; });
  };
}

window.loadAccountKpi = function () {
  if (!$("aYear").options.length) init();
  if (!pack || String(pack.year) !== $("aYear").value) load().catch(err => { $("aErr").textContent = err.message; });
};
if (new URLSearchParams(location.search).get("v") === "acc") window.loadAccountKpi();
})();
