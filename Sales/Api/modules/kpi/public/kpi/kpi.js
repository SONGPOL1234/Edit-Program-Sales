/* KPI sales : Scorecard รายคนจาก sp_Kpi_Scorecard โครงเดียวกับ Sales_KPI_Scorecard */
(function () {
"use strict";
const $ = id => document.getElementById(id);
const LV = window.ListView, esc = LV.esc, num = LV.num;
const CAT = { FINANCE: "การเงิน", CUSTOMER: "ลูกค้า", PROCESS: "กระบวนการ", LEARN: "เรียนรู้", RESULT: "การเงิน", ACTIVITY: "กระบวนการ", QUALITY: "กระบวนการ" };
const BAND = { FINANCE: 40, CUSTOMER: 25, PROCESS: 20, LEARN: 15 };
const PERSPECTIVE = ["FINANCE", "CUSTOMER", "PROCESS", "LEARN"];
const MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const GRADE = { A: "success", B: "info", C: "warning", D: "danger" };
const LEVEL = { 5: ["A", "success"], 4: ["B", "info"], 3: ["C", "warning"], 2: ["D", "danger"], 1: ["E", "danger"] };
const GROUP = {
  G1: "Sales กลุ่ม 1 · Calibration Fee",
  G2: "Sales กลุ่ม 2 · Product Sale, Repair Fee, Training Fee",
  AD: "Admin · กลุ่ม 1",
  A2: "Admin · กลุ่ม 2",
};
let pack = null, group = "G1";

function isoMonthEnd(y, m) {
  const d = new Date(y, m, 0);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function today() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function range() {
  const y = +$("kYear").value, m1 = +$("kM1").value, m2 = Math.max(+$("kM2").value, m1);
  const from = y + "-" + String(m1).padStart(2, "0") + "-01";
  let to = isoMonthEnd(y, m2);
  const now = today();
  if (to > now) to = now;
  return { from, to };
}
function gradeOf(score, weight) {
  if (score == null || weight < 50) return "";
  if (score >= 95) return "A";
  if (score >= 85) return "B";
  if (score >= 70) return "C";
  return "D";
}
function gradeHtml(g) {
  if (!g) return `<span class="badge t-neutral">–</span>`;
  return `<span class="badge t-${GRADE[g] || "neutral"}">${g}</span>`;
}
/* กลุ่มที่ใช้แบบประเมิน (กลุ่ม 1 ตั้งแต่ปี 2027) : คะแนนมาจากระดับ A-E ไม่มีคะแนนแผนก */
function isForm() {
  return (pack.lines || []).some(x => x.group === group && x.form);
}
function bandOf(cat, lines) {
  return isForm() ? +lines.filter(x => x.cat === cat).reduce((s, x) => s + (x.weight || 0), 0).toFixed(2) : BAND[cat];
}
function ratioOf(line) {
  if (line && line.form) return line.score == null || !(line.weight > 0) ? null : line.score / line.weight;
  if (!line || line.actual == null || line.target == null || line.target === 0) return null;
  if (line.dir === "L") return line.actual <= 0 ? 1.2 : line.target / line.actual;
  return line.actual / line.target;
}
function mark(line) {
  if (!line || line.actual == null) return `<span class="note">–</span>`;
  if (line.form && line.level) return `<span class="badge t-${LEVEL[line.level][1]}">${LEVEL[line.level][0]}</span> ${esc(fmtVal(line))}`;
  const r = ratioOf(line);
  if (r == null) return esc(fmtVal(line));
  const tone = r >= 1 ? "success" : r >= 0.8 ? "warning" : "danger";
  const icon = r >= 1 ? "✓" : r >= 0.8 ? "!" : "✕";
  return `<span class="badge t-${tone}">${icon}</span> ${esc(fmtVal(line))}`;
}
function fmtVal(line) {
  if (line.actual == null) return "–";
  const v = line.unit === "ราย" || line.unit === "วัน" || line.unit === "ครั้ง" ? num(line.actual) : line.actual.toLocaleString("en-US", { maximumFractionDigits: line.form ? 2 : 1 });
  return v + (line.unit ? " " + line.unit : "");
}
function people() {
  return (pack.people || []).filter(p => p.group === group);
}
function sampleSale(name) {
  return /^(Test |sales [AB]$)|ตัวอย่าง/.test(name || "");
}
function scopeName() {
  return $("kSale").value || "";
}
function commonWeight(rows) {
  const counts = new Map();
  rows.forEach(x => counts.set(x.weight || 0, (counts.get(x.weight || 0) || 0) + 1));
  let best = 0, n = -1;
  counts.forEach((c, w) => { if (c > n) { n = c; best = w; } });
  return best;
}
function rollup(code, list) {
  const rows = (list || people()).map(p => linesOf(p.sale).find(x => x.code === code)).filter(Boolean);
  const withData = rows.filter(x => x.actual != null);
  if (!withData.length) return null;
  const sample = withData[0];
  const nums = withData.map(x => x.num);
  const dens = withData.map(x => x.den);
  const same = nums.every(v => v != null) && dens.every(v => v != null) && nums.every(v => v === nums[0]) && dens.every(v => v === dens[0]);
  let actual, num = null, den = null;
  if (same) {
    actual = sample.actual; num = sample.num; den = sample.den;
  } else if (withData.every(x => x.den == null)) {
    num = withData.reduce((s, x) => s + (x.num || 0), 0);
    actual = num;
  } else if (withData.every(x => x.num != null && x.den > 0)) {
    num = withData.reduce((s, x) => s + x.num, 0);
    den = withData.reduce((s, x) => s + x.den, 0);
    const pct = (sample.unit || "").includes("%") || (sample.unit || "").includes("100");
    actual = pct ? 100 * num / den : num / den;
  } else {
    const w = withData.reduce((s, x) => s + (x.den || 1), 0);
    actual = withData.reduce((s, x) => s + x.actual * (x.den || 1), 0) / w;
  }
  const targets = withData.map(x => x.target).filter(t => t != null);
  let target = null;
  if (targets.length && withData.every(x => x.den == null)) target = targets.reduce((s, t) => s + t, 0);
  else if (targets.length) target = targets.every(t => t === targets[0]) ? targets[0] : targets.reduce((s, t) => s + t, 0) / targets.length;
  const line = Object.assign({}, sample, { sale: "", actual, num, den, target, weight: commonWeight(rows) });
  line.score = earned(line);
  return line;
}
function earned(line) {
  if (line && line.form) return line.score != null && line.weight > 0 ? line.score : null;
  if (!line || line.actual == null || line.target == null || !(line.weight > 0)) return null;
  let ratio = line.dir === "L" ? (line.actual <= 0 ? 1.2 : line.target / line.actual) : line.actual / line.target;
  if (ratio > 1.2) ratio = 1.2;
  return ratio * line.weight;
}
function totalOf(lines) {
  const used = lines.filter(x => earned(x) != null);
  const weight = used.reduce((s, x) => s + x.weight, 0);
  const raw = used.reduce((s, x) => s + earned(x), 0);
  const score = weight ? 100 * raw / weight : null;
  return { score, weight, grade: gradeOf(score, weight) };
}
function linesOf(sale) {
  return (pack.lines || []).filter(x => x.group === group && x.sale === sale).sort((a, b) => a.sort - b.sort);
}
function kpis() {
  const seen = new Map();
  (pack.lines || []).filter(x => x.group === group && x.weight > 0).forEach(x => { if (!seen.has(x.code)) seen.set(x.code, x); });
  return [...seen.values()].sort((a, b) => (isForm() ? 0 : a.sort - b.sort) || a.name.localeCompare(b.name, "th"));
}
function tile(l, v, s, tone) {
  return `<div class="kpi" style="--k:var(--${tone})"><div class="l"><i class="dot" style="--c:var(--${tone})"></i>${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
}

function lineHtml(x) {
  const r = ratioOf(x);
  const w = r == null ? 0 : Math.min(100, r * 100);
  const tone = x.form && x.level ? LEVEL[x.level][1] : r == null ? "neutral" : r >= 1 ? "success" : r >= 0.8 ? "warning" : "danger";
  const goal = x.form ? (x.dir === "L" ? "≤ " : "≥ ") : "";
  const real = x.form ? ` · ${x.actual == null ? "ยังไม่มีผล" : "ได้ " + fmtVal(x) + (x.level ? " ระดับ " + LEVEL[x.level][0] : "")}` : "";
  const got = x.score != null ? x.score : earned(x);
  const prior = (pack.prior || []).find(p => p.code === x.code && p.sale === scopeName());
  const priorTxt = prior && prior.actual != null ? ` · ปีก่อน ${prior.actual}` : "";
  return `<div class="hb" data-code="${esc(x.code)}"><span>${esc(x.name)}<small style="display:block;color:var(--muted)">${esc(CAT[x.cat] || x.cat)} · เป้า ${x.target == null ? "–" : goal + x.target} ${esc(x.unit)}${esc(real)}${priorTxt}</small></span>
    <div class="stack" style="width:100%"><i style="width:${w}%;--c:var(--${tone})"></i></div>
    <span class="n">${got == null ? "–" : got.toFixed(1)} / ${x.weight || 0}</span></div>`;
}
function showDetail(lines, summary) {
  const blocks = PERSPECTIVE.map(cat => {
    const xs = lines.filter(x => x.cat === cat);
    if (!xs.length) return "";
    const tot = totalOf(xs);
    const score = tot.score == null ? "–" : tot.score.toFixed(1);
    return `<p class="note"><b>${CAT[cat]}</b> · ${score} จากน้ำหนักที่มีข้อมูล ${Math.round(tot.weight || 0)} · กรอบ ${bandOf(cat, lines)}</p>` + xs.map(lineHtml).join("");
  }).join("");
  $("kDetail").innerHTML = blocks || `<p class="note">ยังไม่มีหัวข้อ</p>`;
  if (summary) $("kDetail").insertAdjacentHTML("beforeend", `<p class="note">${summary}</p>`);
}

function render() {
  const rows = people();
  const team = rows.filter(p => !sampleSale(p.sale));
  const deptPeople = team.length ? team : rows;
  const ks = kpis();
  const who = scopeName();
  const person = rows.find(p => p.sale === who) || null;
  const form = isForm();
  const deptLines = form ? [] : ks.map(k => rollup(k.code, deptPeople)).filter(Boolean);
  const dept = totalOf(deptLines);
  const gName = GROUP[group] || group;
  const focusLines = person ? linesOf(person.sale) : deptLines;
  const focus = person ? { score: person.score, weight: person.weight, grade: person.grade } : dept;
  $("kScoreTitle").textContent = person ? "สกอร์การ์ดของ " + person.sale : "สกอร์การ์ดแผนก · " + gName;
  $("kTiles").innerHTML = [
    form && !person ? tile("ผลของแผนก", "–", "แบบประเมินไม่รวมคะแนนหลายคนเป็นคะแนนแผนก · เลือกชื่อเพื่อดูผล", "brand")
      : tile(person ? "ผลของคนนี้" : "ผลของแผนก", focus.score == null ? "–" : Number(focus.score).toFixed(0), `เกรด ${focus.grade || "–"} · ${gName} · น้ำหนัก ${Math.round(focus.weight || 0)}${form && focus.score != null ? ` · เท่ากับ ${(focus.score * 0.7).toFixed(1)} จาก 70 ในแบบประเมิน` : ""}`, focus.grade ? GRADE[focus.grade] : "brand"),
    ...PERSPECTIVE.map(cat => {
      const tot = totalOf(focusLines.filter(x => x.cat === cat));
      return tile(CAT[cat], tot.score == null ? "–" : tot.score.toFixed(0), `กรอบ ${bandOf(cat, form && !person ? ks : focusLines)} · น้ำหนักที่มีข้อมูล ${Math.round(tot.weight || 0)}`, "info");
    }),
  ].join("");
  const deptPct = dept.score == null ? "" : " " + dept.score.toFixed(0);
  $("kPeople").innerHTML = [`<button type="button" class="btn${person ? "" : " on"}" data-who="">${form ? "ทุกคน" : "แผนก"}${deptPct}${dept.grade ? " " + dept.grade : ""}</button>`]
    .concat(rows.map(p => `<button type="button" class="btn${person && person.sale === p.sale ? " on" : ""}" data-who="${esc(p.sale)}">${esc(p.sale)}${p.score == null ? "" : " " + p.score.toFixed(0)}${p.grade ? " " + p.grade : ""}</button>`)).join("");

  const tb = $("tSc");
  tb.tHead.innerHTML = `<tr><th>Sale</th>${ks.map(k => `<th class="r">${esc(k.name)}<small style="display:block;font-weight:400;color:var(--muted)">น้ำหนัก ${k.weight}</small></th>`).join("")}<th class="r">คะแนน</th><th>เกรด</th></tr>`;
  const cellRow = p => {
    const map = new Map(linesOf(p.sale).map(x => [x.code, x]));
    return `<tr data-s="${esc(p.sale)}" class="${person && p.sale === person.sale ? "sel" : ""}"><td>${esc(p.sale)}</td>${ks.map(k => `<td class="r">${mark(map.get(k.code))}</td>`).join("")}<td class="r"><b>${p.score == null ? "–" : p.score.toFixed(0)}</b></td><td>${gradeHtml(p.grade)}</td></tr>`;
  };
  tb.tBodies[0].innerHTML = rows.map(cellRow).join("") || `<tr><td colspan="${ks.length + 3}" class="note">ไม่มีคนในกลุ่มนี้</td></tr>`;
  if (rows.length && !form) {
    const footMap = new Map(deptLines.map(x => [x.code, x]));
    tb.tFoot.innerHTML = `<tr><td>แผนก</td>${ks.map(k => `<td class="r">${mark(footMap.get(k.code))}</td>`).join("")}<td class="r"><b>${dept.score == null ? "–" : dept.score.toFixed(0)}</b></td><td>${gradeHtml(dept.grade)}</td></tr>`;
  } else tb.tFoot.innerHTML = "";
  const srcNote = group === "AD" || group === "A2" ? " · หัวข้อที่ระบบยังไม่มีตัวเลขไม่นำมาคิดคะแนน" : (team.length && team.length < rows.length ? " · แถวแผนกไม่รวมชื่อทดสอบ" : "");
  $("scSub").textContent = `ช่วง ${LV.date(pack.from)} – ${LV.date(pack.to)} · Balanced Scorecard การเงิน 40 · ลูกค้า 25 · กระบวนการ 20 · เรียนรู้ 15 · แถวแผนกคือตัวเลขรวมของ ${gName}${srcNote} · เกรดเมื่อน้ำหนักตั้งแต่ 50 · A ตั้งแต่ 95 · B ตั้งแต่ 85 · C ตั้งแต่ 70`;

  if (form) $("scSub").textContent = `ช่วง ${LV.date(pack.from)} – ${LV.date(pack.to)} · 9 หัวข้อตามแบบประเมิน KPI SALES 2027 · ระดับ A ถึง E ได้ 100 80 60 40 20% ของน้ำหนัก · หัวข้อที่ไม่มีข้อมูลไม่นับเป็น 0 · 1.1 นับเฉพาะเดือนที่จบแล้ว · 1.2 1.3 2.3 และ 2.4 สะสมตั้งแต่ต้นปี · เกณฑ์เป็นของทั้งปี เลือกตั้งแต่ ม.ค. เพื่อดูผลสะสม · เกรดรวมให้เมื่อน้ำหนักตั้งแต่ 50 · A ตั้งแต่ 95 · B ตั้งแต่ 85 · C ตั้งแต่ 70`;
  $("kLegend").hidden = form;
  $("kRankNote").textContent = form ? "เส้น = 100 คะแนน (ได้ A ทุกหัวข้อที่มีผล)" : "เส้น = 100 คะแนน คะแนนต่อ KPI สูงสุด 120% ของน้ำหนัก";

  const ranked = rows.slice().sort((a, b) => (b.score || -1) - (a.score || -1));
  $("kRank").innerHTML = ranked.map(p => `<div class="hb" data-s="${esc(p.sale)}" style="cursor:pointer"><span title="${esc(p.sale)}">${esc(p.sale)}</span>
    <div class="prog"><div class="track" style="width:100%"><i class="fill" style="width:${Math.min(100, ((p.score || 0) / 120) * 100)}%;--c:var(--brand)"></i><i class="mark" style="left:83.3%" title="100 คะแนน"></i></div></div>
    <span class="n"><b>${p.score == null ? "–" : p.score.toFixed(0)}</b> ${gradeHtml(p.grade)}</span></div>`).join("") || `<p class="note">ไม่มีข้อมูล</p>`;

  $("dTitle").textContent = person ? "รายละเอียด KPI · " + person.sale : "รายละเอียด KPI · แผนก";
  const detail = (person ? linesOf(person.sale) : deptLines).filter(x => x.weight > 0 || x.actual != null);
  const usedW = detail.filter(x => (x.score != null ? x.score : earned(x)) != null).reduce((s, x) => s + (x.weight || 0), 0);
  if (form && !person) $("kDetail").innerHTML = `<p class="note">เลือกชื่อเพื่อดูผลทีละหัวข้อ</p>`;
  else showDetail(detail, `คะแนนรวม ${focus.score == null ? "–" : Number(focus.score).toFixed(1)} จากน้ำหนักที่มีข้อมูล ${Math.round(usedW)}`);

  const formula = new Map((pack.defs || []).map(d => [d.code, d.formula]));
  const shown = new Map();
  (pack.lines || []).filter(x => x.weight > 0).forEach(x => {
    const o = shown.get(x.code) || Object.assign({}, x, { w1: "", w2: "", wA: "", wA2: "" });
    if (x.group === "G1") o.w1 = x.weight;
    if (x.group === "G2") o.w2 = x.weight;
    if (x.group === "AD") o.wA = x.weight;
    if (x.group === "A2") o.wA2 = x.weight;
    shown.set(x.code, o);
  });
  const defs = [...shown.values()].sort((a, b) => a.sort - b.sort);
  $("tDef").tBodies[0].innerHTML = defs.map(d => `<tr><td><span class="badge t-neutral">${esc(CAT[d.cat] || d.cat)}</span> ${esc(d.name)}</td><td class="wrap">${esc(formula.get(d.code) || "")}</td><td class="r">${d.target == null ? "" : d.target + " " + d.unit}</td><td class="r">${d.w1}</td><td class="r">${d.w2}</td><td class="r">${d.wA}</td><td class="r">${d.wA2}</td></tr>`).join("")
    || `<tr><td colspan="7" class="note">ไม่มีนิยาม</td></tr>`;
  showPipe().catch(() => {});
}

async function loadMoves() {
  const r = await fetch("/api/kpi/sale-group");
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return;
  const keep = $("mvSale").value;
  const people = j.people || [];
  $("mvSale").innerHTML = `<option value="">เลือกชื่อ</option>` + people.map(p => `<option value="${esc(p.name)}" data-g="${esc(p.group)}">${esc(p.name)} · ${esc(GROUP[p.group] || "ยังไม่มีกลุ่ม")}</option>`).join("");
  if (people.some(p => p.name === keep)) $("mvSale").value = keep;
}
async function moveSale() {
  const sale = $("mvSale").value;
  const groupCode = $("mvGroup").value;
  const from = $("mvFrom").value;
  const opt = $("mvSale").selectedOptions[0];
  if (!sale) { $("kErr").textContent = "กรุณาเลือกชื่อ"; return; }
  if (!from) { $("kErr").textContent = "ระบุวันที่มีผล"; return; }
  if (opt && opt.dataset.g === groupCode) { $("kErr").textContent = "ชื่อนี้อยู่กลุ่มนี้อยู่แล้ว"; return; }
  const label = GROUP[groupCode] || groupCode;
  const pre = await fetch("/api/kpi/sale-group?" + new URLSearchParams({ sale, group: groupCode, from }));
  const impact = await pre.json().catch(() => ({}));
  const changed = (impact.impact && impact.impact.weights || []).slice(0, 6).map(w => `${w.code} ${w.old == null ? "–" : w.old} → ${w.next == null ? "–" : w.next}`).join("\n");
  const reason = prompt(`ย้าย ${sale} ไป ${label} ตั้งแต่วันที่ ${window.fmtDate(from)}\nเป้าและน้ำหนักของกลุ่มใหม่มีผลตั้งแต่วันนี้\n${changed}\n\nเหตุผล`);
  if (!reason || !reason.trim()) return;
  $("kErr").textContent = "";
  const r = await fetch("/api/kpi/sale-group", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sale, group: groupCode, from, reason: reason.trim() }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "ย้ายกลุ่มไม่ได้");
  await loadMoves();
  await load();
}
async function load() {
  $("kErr").textContent = "";
  const { from, to } = range();
  const r = await fetch("/api/crm/scorecard?" + new URLSearchParams({ from, to }));
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  if (j.allowed === false) throw new Error(j.error || "ไม่มีสิทธิ์ดู KPI ของเซลล์");
  pack = j;
  const locked = (j.closedMonths || []).map(m => m.month + "/" + m.year).join(", ");
  $("scSub").innerHTML = j.closed
    ? `<span class="badge t-neutral">ปิดแล้ว</span> ผลนี้มาจากวันที่ปิด${j.closedBy ? " โดย " + esc(j.closedBy) : ""} ไม่เปลี่ยนตามการแก้ใบย้อนหลัง`
    : (locked ? `เดือนที่ปิดแล้วในช่วงนี้: ${esc(locked)} เลือกเดือนนั้นทีละเดือนเพื่อดูผลที่ปิด` : "เดือนนี้ยังเปิดอยู่ ตัวเลขคำนวณจากข้อมูลปัจจุบัน");
  const sales = [...new Set((j.people || []).filter(p => p.group === group).map(p => p.sale))].sort((a, b) => a.localeCompare(b, "th"));
  const keep = $("kSale").value;
  $("kSale").innerHTML = `<option value="">แผนก</option>` + sales.map(s => `<option>${esc(s)}</option>`).join("");
  if (sales.includes(keep)) $("kSale").value = keep;
  render();
}

function init() {
  const now = new Date();
  const y = now.getFullYear();
  $("kYear").innerHTML = [y, y - 1, y - 2].map(v => `<option value="${v}">${v}</option>`).join("");
  const months = MONTH.map((name, i) => `<option value="${i + 1}">${name}</option>`).join("");
  $("kM1").innerHTML = months;
  $("kM2").innerHTML = months;
  $("kM1").value = String(now.getMonth() + 1);
  $("kM2").value = String(now.getMonth() + 1);
  const q = new URLSearchParams(location.search);
  const g = q.get("g");
  if (g && GROUP[g]) {
    group = g;
    $("gTabs").querySelectorAll("button").forEach(x => x.classList.toggle("on", x.dataset.g === g));
  }
  const from = q.get("from"), to = q.get("to");
  if (/^\d{4}-\d{2}-\d{2}$/.test(from || "")) {
    const y = from.slice(0, 4);
    if (![...$("kYear").options].some(o => o.value === y)) $("kYear").insertAdjacentHTML("afterbegin", `<option value="${y}">${y}</option>`);
    $("kYear").value = y;
    $("kM1").value = String(+from.slice(5, 7));
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(to || "")) $("kM2").value = String(+to.slice(5, 7));
  $("mvFrom").value = today();
  loadMoves().catch(() => {});
  $("mvSave").onclick = () => moveSale().catch(err => { $("kErr").textContent = err.message; });
  $("gTabs").onclick = e => {
    const b = e.target.closest("[data-g]"); if (!b) return;
    group = b.dataset.g;
    $("gTabs").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
    $("kSale").value = "";
    load().catch(err => { $("kErr").textContent = err.message; });
  };
  ["kYear", "kM1", "kM2"].forEach(id => $(id).onchange = () => load().catch(err => { $("kErr").textContent = err.message; }));
  $("kSale").onchange = () => { if (pack) render(); };
  $("kPeople").onclick = e => {
    const b = e.target.closest("[data-who]"); if (!b || !pack) return;
    $("kSale").value = b.dataset.who;
    render();
  };
  $("tSc").tBodies[0].onclick = e => { const tr = e.target.closest("tr[data-s]"); if (!tr) return; $("kSale").value = tr.dataset.s; render(); };
  $("kRank").onclick = e => { const row = e.target.closest("[data-s]"); if (!row) return; $("kSale").value = row.dataset.s; render(); };
  $("kDetail").onclick = e => {
    const row = e.target.closest("[data-code]"); if (!row || !scopeName()) return;
    const { from, to } = range();
    fetch("/api/kpi/scorecard/source?" + new URLSearchParams({ code: row.dataset.code, sale: scopeName(), from, to }))
      .then(r => r.json())
      .then(j => {
        const lines = (j.rows || []).map(x => `<div>${esc(x.at || "")} ${esc(x.kind || "")} ${esc(x.ref || "")} ${esc(x.who || "")} ${esc(x.note || "")}</div>`).join("");
        $("kSource").innerHTML = `<p class="note">${esc(j.note || "รายการที่ถูกนับ")}</p>` + (lines || `<p class="note">ไม่มีรายการในช่วงนี้</p>`);
      })
      .catch(err => { $("kSource").textContent = err.message; });
  };
  $("kSale").addEventListener("change", () => showPipe());
  $("kClose").onclick = () => closeMonth(false).catch(err => { $("kErr").textContent = err.message; });
  $("kReopen").onclick = () => closeMonth(true).catch(err => { $("kErr").textContent = err.message; });
  health().catch(() => {});
}
async function showPipe() {
  const sale = scopeName();
  if (!sale) { $("kPipe").textContent = "เลือกคนเพื่อดูผลจริง ไปป์ไลน์ และเป้าของเดือนถัดไป"; return; }
  const r = await fetch("/api/kpi/pipeline?sale=" + encodeURIComponent(sale));
  const j = await r.json();
  if (!r.ok) { $("kPipe").textContent = j.error || "โหลดไปป์ไลน์ไม่ได้"; return; }
  $("kPipe").textContent = (j.rows || []).map(x => `${x.month} เป้า ${num(x.target)} ได้แล้ว ${num(x.won)} คาดการณ์ ${num(x.forecast)} ยังขาด ${num(x.gap)}`).join(" · ") || "ยังไม่มีเป้าหรือไปป์ไลน์ของคนนี้";
}
async function closeMonth(reopen) {
  if (+$("kM1").value !== +$("kM2").value) throw new Error("ปิดหรือเปิดได้ทีละเดือน");
  const reason = reopen ? prompt("เหตุผลที่เปิดเดือน") : "";
  if (reopen && (!reason || !reason.trim())) return;
  if (!reopen && !confirm("ปิดผลของเดือนนี้ หลังจากนั้นตัวเลขจะไม่เปลี่ยนจนกว่าจะเปิดใหม่")) return;
  const r = await fetch(reopen ? "/api/kpi/month-reopen" : "/api/kpi/month-close", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ year: +$("kYear").value, month: +$("kM1").value, reason: reason && reason.trim() }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.status);
  await load();
}
async function health() {
  const r = await fetch("/api/kpi/health?year=" + $("kYear").value + "&month=" + $("kM1").value);
  const j = await r.json();
  if (!r.ok) return;
  const badJob = (j.jobs || []).filter(x => x.result === "ERROR").map(x => x.job + " ล้มเหลว");
  const odd = (j.anomalies || []).map(x => x.sale + " กิจกรรมช่วงปลายเดือน " + x.late + " รายการ");
  const high = (j.checks || []).filter(x => x.level === "HIGH").length;
  const bits = [...badJob, ...odd];
  if (high) bits.push("ข้อมูลที่ควรแก้ " + high + " รายการ");
  $("kHealth").textContent = bits.length ? bits.join(" · ") : "";
}

window.loadScorecard = function () {
  if (!$("kYear").options.length) init();
  if (!pack) load().catch(err => { $("kErr").textContent = err.message; });
};
if (new URLSearchParams(location.search).get("v") === "kpi") window.loadScorecard();
})();
