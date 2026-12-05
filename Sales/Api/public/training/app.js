(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = v => (+v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
$("uName").value = localStorage.getItem("quotation_user") || "";
async function api(path, body) {
  const r = await fetch("/api/training/" + path, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json", "X-User": encodeURIComponent($("uName").value.trim()) }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || r.status);
  return j;
}
let D;
function draw() {
  $("asof").textContent = D.courses.length + " หลักสูตร · " + D.classes.length + " รุ่น";
  $("course").innerHTML = `<div class="panel grid">
    <div><label>รหัสหลักสูตร</label><input id="cCode"></div>
    <div><label>ชื่อ</label><input id="cName"></div>
    <div><label>ชั่วโมง</label><input id="cHours" type="number" value="6"></div>
    <div><label>ราคา/คน</label><input id="cPub" type="number" value="0"></div>
    <div><label>ราคา in-house/รุ่น</label><input id="cIn" type="number" value="0"></div>
    <div><button class="btn primary" id="bCourse">บันทึกหลักสูตร</button></div>
    <div><label>ชื่อวิทยากร</label><input id="tName"></div>
    <div><button class="btn" id="bTrainer">เพิ่มวิทยากร</button></div>
  </div><div class="panel" style="padding:0"><table><thead><tr><th>รหัส</th><th>หลักสูตร</th><th class="r">ชม.</th><th class="r">ราคา/คน</th><th class="r">in-house</th></tr></thead>
    <tbody>${D.courses.map(c => `<tr><td>${esc(c.code)}</td><td>${esc(c.name)}</td><td class="r">${c.hours}</td><td class="r">${money(c.publicPrice)}</td><td class="r">${money(c.inhousePrice)}</td></tr>`).join("") || `<tr><td colspan="5" class="note">ยังไม่มีหลักสูตร</td></tr>`}</tbody></table></div>
    <p class="note">วิทยากร: ${D.trainers.map(t => esc(t.name)).join(", ") || "ยังไม่มี"}</p>`;
  $("bCourse").onclick = () => run(() => api("course", { code: $("cCode").value, name: $("cName").value, hours: +$("cHours").value, publicPrice: +$("cPub").value, inhousePrice: +$("cIn").value }));
  $("bTrainer").onclick = () => run(() => api("trainer", { name: $("tName").value }));
  const opts = D.courses.map(c => `<option value="${c.id}">${esc(c.code)} ${esc(c.name)}</option>`).join("");
  const topts = D.trainers.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join("");
  $("klass").innerHTML = `<div class="panel grid">
    <div><label>หลักสูตร</label><select id="kCourse">${opts}</select></div>
    <div><label>ชนิด</label><select id="kType"><option value="P">Public</option><option value="I">In-house</option></select></div>
    <div><label>วันเริ่ม</label><input id="kStart" type="date"></div>
    <div><label>ที่นั่ง</label><input id="kSeats" type="number" value="25"></div>
    <div><label>วิทยากร</label><select id="kTrainer"><option value="">ไม่ระบุ</option>${topts}</select></div>
    <div><label>สถานที่</label><input id="kVenue"></div>
    <div><label>รหัสลูกค้า (in-house)</label><input id="kCust"></div>
    <div><button class="btn primary" id="bClass">เปิดรุ่น</button></div>
  </div><div class="panel" style="padding:0"><table><thead><tr><th>รุ่น</th><th>เริ่ม</th><th>หลักสูตร</th><th>ชนิด</th><th class="r">ที่นั่ง</th><th class="r">ผู้เข้า</th><th class="r">รายได้</th><th>สถานะ</th></tr></thead>
    <tbody>${D.classes.map(c => `<tr><td>${esc(c.no)}</td><td>${esc(c.start)}</td><td>${esc(c.name)}</td><td>${c.type === "I" ? "In-house" : "Public"}</td><td class="r">${c.seats}</td><td class="r">${c.pax}</td><td class="r">${money(c.revenue)}</td><td>${esc(c.st)}</td></tr>`).join("") || `<tr><td colspan="8" class="note">ยังไม่มีรุ่น</td></tr>`}</tbody></table></div>`;
  $("bClass").onclick = () => run(() => api("class", { courseId: +$("kCourse").value, type: $("kType").value, start: $("kStart").value, seats: +$("kSeats").value, trainerId: +$("kTrainer").value || null, venue: $("kVenue").value, customer: $("kCust").value }));
  const copts = D.classes.filter(c => c.st === "OPEN").map(c => `<option value="${esc(c.no)}">${esc(c.no)} ${esc(c.name)}</option>`).join("");
  $("reg").innerHTML = `<div class="panel grid">
    <div><label>รุ่น</label><select id="rClass">${copts}</select></div>
    <div><label>รหัสลูกค้า</label><input id="rCust"></div>
    <div><label>ชื่อผู้เข้า (คั่นด้วยจุลภาค)</label><input id="rNames" placeholder="ชื่อหนึ่ง, ชื่อสอง"></div>
    <div><label>Sale ที่ส่งต่อ</label><input id="rRefer"></div>
    <div><button class="btn primary" id="bReg">ลงทะเบียน</button></div>
  </div><div class="panel" style="padding:0"><table><thead><tr><th>วันที่</th><th>รุ่น</th><th>ลูกค้า</th><th class="r">คน</th><th class="r">ยอด</th><th>ที่มา</th></tr></thead>
    <tbody>${D.regs.map(g => `<tr><td>${esc(g.date)}</td><td>${esc(g.classNo)}</td><td>${esc(g.cid)}</td><td class="r">${g.pax}</td><td class="r">${money(g.amount)}</td><td>${esc(g.source)}</td></tr>`).join("") || `<tr><td colspan="6" class="note">ยังไม่มีการลงทะเบียน</td></tr>`}</tbody></table></div>
  <div class="panel" style="padding:0"><table><thead><tr><th>ผู้เข้า</th><th>รุ่น</th><th>คะแนน</th><th>ใบประกาศ</th><th></th></tr></thead><tbody>
    ${(D.attendees || []).map(a => `<tr><td>${esc(a.name)}</td><td>${esc(a.classNo)}</td><td>${a.score == null ? "" : a.score}</td><td>${esc(a.cert)}</td>
      <td>${a.cert ? "" : `<button class="btn" data-a="${a.id}" data-c="${esc(a.classNo)}">เข้าอบรม 80 คะแนน</button>`}</td></tr>`).join("")}
  </tbody></table></div>`;
  $("bReg").onclick = () => run(() => api("register", { classNo: $("rClass").value, customer: $("rCust").value, refer: $("rRefer").value, names: $("rNames").value.split(/\n|,/).map(name => ({ name: name.trim() })).filter(x => x.name) }));
  $("reg").querySelectorAll("button[data-a]").forEach(b => b.onclick = () => run(async () => {
    await api("result", { id: +b.dataset.a, attended: true, score: 80 });
    await api("certificates", { classNo: b.dataset.c });
  }));
  $("cal").innerHTML = `<div class="panel" style="padding:0"><table><thead><tr><th>เริ่ม</th><th>จบ</th><th>รุ่น</th><th>หลักสูตร</th><th>สถานที่</th><th class="r">ว่าง</th></tr></thead>
    <tbody>${D.classes.filter(c => c.st !== "CANCEL").map(c => `<tr><td>${esc(c.start)}</td><td>${esc(c.end)}</td><td>${esc(c.no)}</td><td>${esc(c.name)}</td><td>${esc(c.venue)}</td><td class="r">${Math.max(c.seats - c.pax, 0)}</td></tr>`).join("") || `<tr><td colspan="6" class="note">ไม่มีรุ่นบนปฏิทิน</td></tr>`}</tbody></table></div>`;
}
async function run(fn) { try { await fn(); await reload(); } catch (e) { alert(e.message); } }
async function reload() { D = await api("data"); draw(); }
document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => {
  document.querySelectorAll(".tabs button").forEach(x => x.classList.toggle("on", x === b));
  ["course", "klass", "reg", "cal"].forEach(id => $(id).style.display = b.dataset.t === id ? "" : "none");
});
try { await reload(); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
