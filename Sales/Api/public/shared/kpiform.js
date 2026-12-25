/* แบบประเมิน KPI เซลล์สอบเทียบ : ชิ้นส่วนที่หน้า KPI sales / ข้อมูล KPI / สรุปผู้บริหาร ใช้ร่วมกัน
   ข้อความและเกณฑ์มาจาก API (modules/kpi/salescal.js criteria()) ไฟล์นี้วาดอย่างเดียว  ต้องโหลดหลัง listview.js */
(function () {
"use strict";
const esc = v => window.ListView.esc(v);
const GRADE = { 5: "A", 4: "B", 3: "C", 2: "D", 1: "E" };
const TONE = { A: "success", B: "teal", C: "amber", D: "warning", E: "danger" };
const badge = g => g ? `<span class="badge t-${TONE[g]}">${g}</span>` : `<span class="lmeta">—</span>`;
/* ระดับ 5..1 จากค่า (อัตราเป็นสัดส่วน 0.12% = 0.0012  ข้อ 2.3 เป็นจำนวนงาน) */
function level(topic, v) {
  if (v == null) return null;
  const x = Math.round(v * 1e10) / 1e10;
  const i = topic.cut.findIndex(c => topic.dir === "hi" ? x >= c : x <= c);
  return i < 0 ? 1 : 5 - i;
}
const jdNo = (jd, t) => jd.filter(j => j.kpi.includes(t)).map(j => j.no).join(", ");
/* หัวแบบประเมิน FORM 491 */
function formHead(c) {
  const f = c.form || {};
  return `<p class="note"><b>${esc(f.form)}</b> · Authority: ${esc(f.authority)} · Effective: ${esc(f.effective)}<br>${esc(f.jobTitle)} · ${esc(f.department)} · ${esc(f.section)} · ผู้บังคับบัญชา ${esc(f.reportTo)}</p>`;
}
/* ตารางเกณฑ์  pick = เลขข้อที่ต้องการ (ว่าง = ทุกข้อ) */
function criteria(c, pick) {
  const rows = c.topics.filter(d => !pick || pick.includes(d.t));
  return `<div class="gridwrap full"><table class="sub"><thead><tr><th>ข้อ</th><th>หัวข้อและวิธีวัด</th><th class="r">น้ำหนัก</th><th>เป้า</th>${[5, 4, 3, 2, 1].map(l => `<th>${badge(GRADE[l])} = ${l}</th>`).join("")}<th>หน้าที่ตาม JD (ข้อ)</th></tr></thead>
    <tbody>${rows.map(d => `<tr><td>${d.t}</td><td class="wrap"><b>${esc(d.name)}</b><br><span class="lmeta">${esc(d.detail)}</span></td><td class="r">${d.w}</td><td class="nw">${esc(d.target)}</td>${d.bands.map(b => `<td class="nw">${esc(b)}</td>`).join("")}<td>${jdNo(c.jd, d.t)}</td></tr>`).join("")}</tbody></table></div>`;
}
/* หน้าที่ตาม Job Description  pick = เฉพาะหน้าที่ที่ผูกกับข้อเหล่านี้ */
function duties(c, pick) {
  const rows = c.jd.filter(j => !pick || j.kpi.some(k => pick.includes(k)));
  let sec = "";
  const info = !pick && c.jdInfo;
  const intro = info ? `<p class="note"><b>${esc(info.position)}</b> · ${esc(info.section)}<br>${esc(info.overview)}</p>` : "";
  const table = `<div class="gridwrap full"><table class="sub"><thead><tr><th>ข้อ</th><th>หน้าที่</th><th>KPI</th></tr></thead><tbody>${rows.map(j => {
    const head = j.sec === sec ? "" : `<tr><td colspan="3"><b>${esc(j.sec)}</b></td></tr>`;
    sec = j.sec;
    return head + `<tr><td>${j.no}</td><td class="wrap">${esc(j.text)}</td><td>${j.kpi.join(", ") || "—"}</td></tr>`;
  }).join("")}</tbody></table></div>`;
  const auth = info ? `<h2>ขอบเขตอำนาจและการแบ่งงาน</h2><div class="gridwrap full"><table class="sub"><thead><tr><th>เรื่อง</th><th>ขอบเขต</th></tr></thead><tbody>${info.authority.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="wrap">${esc(v)}</td></tr>`).join("")}</tbody></table></div><p class="note">${esc(info.draftNote)}<br>${esc(info.scoreNote)}</p>` : "";
  return intro + table + auth;
}
window.KpiForm = { GRADE, TONE, badge, level, jdNo, formHead, criteria, duties };
})();
