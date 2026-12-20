/* ผู้ใช้และสิทธิ์ : /api/auth/users (เฉพาะผู้ดูแลระบบ) */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
async function api(path, body) {
  const r = await fetch("/api/auth/" + path, body === undefined ? {} :
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const me = await window.authReady;
if (!me.roles.includes("ADMIN")) { document.querySelector("main").innerHTML = `<div class="panel empty">หน้านี้สำหรับผู้ดูแลระบบ</div>`; return; }

let D = null, sel = null;
const LV = window.ListView, dlg = LV.dialog("dlgU");
const ST = { ON: ["ใช้งาน", "success"], WAIT: ["รอตั้งรหัส", "warning"], LOCK: ["ล็อก", "danger"], OFF: ["ปิดใช้งาน", "neutral"] };
const TOTP = { ON: ["เปิด", "violet"], OFF: ["ปิด", "neutral"] };
const lvU = LV($("users"), {
  search: { ph: "ชื่อเข้าระบบ ชื่อ Sale บทบาท อีเมล", keys: ["login", "name", "saleName", "email", "roleText"] },
  chips: { k: "st", label: "สถานะ", tones: ST, off: ["OFF"] },
  quick: [{ t: "ยังไม่เคยเข้า", f: u => !u.lastLogin }, { t: "ไม่ผูก Sale", f: u => u.roles.includes("SALE") && !u.saleName }],
  kpis: [
    { l: "ใช้งาน", tone: "success", f: u => u.st === "ON", v: rs => rs.length, s: () => "คน" },
    { l: "รอตั้งรหัสผ่าน", tone: "warning", f: u => u.st === "WAIT", v: rs => rs.length, s: () => "ยังไม่เข้าครั้งแรก / ถูกรีเซ็ต" },
    { l: "ถูกล็อก", tone: "danger", f: u => u.st === "LOCK", v: rs => rs.length, s: () => "ใส่รหัสผิดเกินกำหนด" },
    { l: "ผู้ดูแลระบบ", tone: "violet", f: u => u.roles.includes("ADMIN"), v: rs => rs.length, s: () => "คน" },
  ],
  cols: [
    { k: "login", t: "ชื่อเข้าระบบ", type: "key" },
    { k: "name", t: "ชื่อที่แสดง", html: u => `${esc(u.name)}${u.saleName && u.saleName !== u.name ? `<span class="age">Sale : ${esc(u.saleName)}</span>` : ""}` },
    { k: "roleText", t: "บทบาท", wrap: true, sort: false, html: u => u.roles.map(r => `<span class="badge ${r === "ADMIN" ? "t-violet" : r === "SALE" ? "t-info" : "t-neutral"}">${esc(roleText(r))}</span>`).join(" ") },
    { k: "email", t: "อีเมล" }, { k: "lastLogin", t: "เข้าล่าสุด", type: "date" },
    { k: "totpKey", t: "2 ชั้น", type: "badge", tones: TOTP },
    { k: "st", t: "สถานะ", type: "badge", tones: ST },
  ],
  title: "ผู้ใช้", unit: "คน", csvName: "ผู้ใช้", sort: { k: "login" },
  actions: [{ t: "+ ผู้ใช้ใหม่", cls: "primary", on: () => edit(null) }],
  rowClass: u => sel && sel.login === u.login ? "sel" : "", onRow: u => edit(u), empty: "ไม่มีผู้ใช้",
});
const lvL = LV($("log"), {
  search: { ph: "ชื่อเข้าระบบ IP", keys: ["login", "ip"] },
  chips: { k: "res", label: "ผล", tones: { OK: ["เข้าได้", "success"], BAD_PASSWORD: ["รหัสผิด", "danger"], NO_USER: ["ไม่มีชื่อนี้", "warning"], INACTIVE: ["ผู้ใช้ถูกปิด", "neutral"], LOCKED: ["ถูกล็อก", "danger"] } },
  kpis: [
    { l: "เข้าได้", tone: "success", f: l => l.ok, v: rs => rs.length, s: () => "ครั้ง" },
    { l: "เข้าไม่ได้", tone: "danger", f: l => !l.ok, v: rs => rs.length, s: () => "ครั้ง" },
  ],
  cols: [
    { k: "at", t: "เวลา", type: "date" }, { k: "login", t: "ชื่อเข้าระบบ", type: "key" },
    { k: "res", t: "ผล", type: "badge" }, { k: "ip", t: "IP" },
  ],
  title: "ประวัติเข้าระบบล่าสุด", unit: "ครั้ง", csvName: "ประวัติเข้าระบบ", sort: { k: "at", desc: true }, empty: "ยังไม่มี",
});
async function load() {
  D = await api("users");
  if (!$("roles").children.length) {
    $("roles").innerHTML = D.roles.map(r => `<label><input type="checkbox" value="${r.code}"> ${esc(r.text)}</label>`).join("");
    $("fSale").innerHTML = `<option value="">-</option>` + D.sales.map(s => `<option>${esc(s)}</option>`).join("");
  }
  $("asof").textContent = `ผู้ใช้ ${D.users.filter(u => u.active).length} คน`;
  D.users.forEach(u => { u.st = !u.active ? "OFF" : u.locked ? "LOCK" : u.mustChange ? "WAIT" : "ON"; u.totpKey = u.totp ? "ON" : "OFF"; u.roleText = u.roles.map(roleText).join(", "); });
  lvU.set(D.users);
  lvL.set(D.log.map(l => ({ ...l, res: l.ok ? "OK" : l.reason })));
}
const roleText = c => (D.roles.find(r => r.code === c) || { text: c }).text;
const draw = () => lvU.refresh();
function edit(u) {
  sel = u;
  $("eTitle").textContent = u ? `แก้ไข ${u.login}` : "ผู้ใช้ใหม่";
  $("fLogin").value = u ? u.login : ""; $("fLogin").disabled = !!u;
  $("fName").value = u ? u.name : ""; $("fSale").value = u ? (u.saleName || "") : ""; $("fEmail").value = u ? (u.email || "") : "";
  $("fActive").checked = u ? u.active : true;
  document.querySelectorAll("#roles input").forEach(c => { c.checked = u ? u.roles.includes(c.value) : false; });
  $("bReset").style.display = $("bRevoke").style.display = u ? "" : "none";
  $("bTotp").style.display = u && u.totp ? "" : "none";
  $("eMsg").textContent = ""; $("temp").style.display = "none";
  $("eBadge").innerHTML = u ? `<span class="badge t-${ST[u.st][1]}">${ST[u.st][0]}</span>${u.totp ? ` <span class="badge t-violet">2FA</span>` : ""}` : "";
  if (!dlg.el.classList.contains("show")) dlg.open();
  draw();
  setTimeout(() => (u ? $("fName") : $("fLogin")).focus(), 40);
}
/* เลือก Sale แล้วยังไม่มีชื่อที่แสดง : ใช้ชื่อ Sale */
$("fSale").onchange = () => {
  if ($("fSale").value && !$("fName").value) $("fName").value = $("fSale").value;
  if ($("fSale").value) document.querySelector('#roles input[value="SALE"]').checked = true;
};
async function save(extra) {
  $("eMsg").textContent = "";
  const body = Object.assign({
    isNew: !sel, login: $("fLogin").value.trim(), name: $("fName").value.trim(), saleName: $("fSale").value, email: $("fEmail").value.trim(),
    active: $("fActive").checked, roles: [...document.querySelectorAll("#roles input:checked")].map(c => c.value),
  }, extra || {});
  try {
    const r = await api("users", body);
    await load();
    edit(D.users.find(u => u.login === r.login) || null);
    if (r.tempPassword) { $("tUser").textContent = r.login; $("tPw").textContent = r.tempPassword; $("temp").style.display = ""; }
    else { $("eMsg").className = "okmsg"; $("eMsg").textContent = "บันทึกแล้ว"; }
  } catch (e) { $("eMsg").className = "err"; $("eMsg").textContent = e.message; }
}
$("bSave").onclick = () => save();
$("bReset").onclick = () => { if (confirm(`รีเซ็ตรหัสผ่านของ ${sel.login}? ผู้ใช้จะถูกออกจากระบบทุกเครื่อง`)) save({ reset: true }); };
$("bRevoke").onclick = async () => {
  try { await api("users/revoke", { login: sel.login }); await load(); $("eMsg").className = "okmsg"; $("eMsg").textContent = "ออกจากระบบทุกเครื่องแล้ว"; }
  catch (e) { $("eMsg").className = "err"; $("eMsg").textContent = e.message; }
};
$("bTotp").onclick = async () => {
  if (!confirm(`ปิดการยืนยัน 2 ชั้นของ ${sel.login}? (ผู้ใช้ทำแอป/เครื่องหาย)`)) return;
  try { await api("totp/clear", { login: sel.login }); await load(); edit(D.users.find(x => x.login === sel.login) || null); $("eMsg").className = "okmsg"; $("eMsg").textContent = "ปิดการยืนยัน 2 ชั้นแล้ว"; }
  catch (e) { $("eMsg").className = "err"; $("eMsg").textContent = e.message; }
};
dlg.el.addEventListener("click", e => { if (e.target === dlg.el || e.target.closest("[data-close]")) { sel = null; draw(); } });
LV.tabs("tabs");
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
