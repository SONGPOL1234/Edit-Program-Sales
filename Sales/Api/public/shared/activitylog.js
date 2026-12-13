/* หน้าต่างบันทึกการติดต่อลูกค้า (ใช้ร่วมกันหลายหน้า) ต้องโหลด listview.js ก่อน
   ActivityLog.open("C0001", { closeId: 12, onSaved: () => … })
   closeId = นัดติดตามเดิมที่กำลังทำ (จาก My Work) : บันทึกแล้วนัดเดิมปิดให้ หรือกด "ปิดนัดนี้" โดยไม่บันทึกใหม่
   อ่าน / บันทึกที่ /api/crm/activity  Sale เปิดได้เฉพาะลูกค้าของตัวเอง ชื่อผู้บันทึกมาจากการเข้าระบบ */
(function () {
"use strict";
const LV = window.ListView, esc = LV.esc;
const KIND = { CALL: "โทร", VISIT: "เข้าพบ", EMAIL: "อีเมล", LINE: "LINE", MEET: "ประชุม", NOTE: "บันทึก" };
const QUICK = [["+3 วัน", 3], ["+1 สัปดาห์", 7], ["+2 สัปดาห์", 14], ["+1 เดือน", 30]];
let el = null, dlg = null, cur = null, opts = {}, kind = "CALL", data = null, editId = null;
const $ = id => document.getElementById(id);
const iso = dt => new Date(dt.getTime() - dt.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const today = () => iso(new Date());
const addDays = (s, n) => { const dt = new Date(s + "T00:00:00"); dt.setDate(dt.getDate() + n); return iso(dt); };

function build() {
  el = document.createElement("div");
  el.className = "mback"; el.id = "dlgActivity";
  el.innerHTML = `<div class="mbox" style="max-width:780px">
    <div class="mhead"><h3 id="acTitle">บันทึกการติดต่อ</h3><span id="acCid"></span><button class="btn x" data-close>✕</button></div>
    <div class="mcont">
      <div class="hint info" id="acDue" hidden></div>
      <div class="hint" id="acEditing" hidden></div>
      <div class="form">
        <div class="w4"><label>ช่องทาง *</label><div class="pills" id="acKind">${Object.entries(KIND).map(([k, v]) => `<button type="button" data-k="${k}">${v}</button>`).join("")}</div></div>
        <div><label>วันที่ติดต่อ *</label><input type="date" id="acDate"></div>
        <div><label>คุยกับ</label><select id="acContact"></select></div>
        <div class="w2"><label>ชื่อผู้ติดต่อ (ถ้าไม่อยู่ในรายชื่อ)</label><input id="acContactName" maxlength="150"></div>
        <div class="w3"><label>เรื่องที่คุย *</label><input id="acSubject" maxlength="200" placeholder="เช่น แนะนำบริการสอบเทียบนอกสถานที่"></div>
        <div><label>ใบเสนอราคา</label><select id="acQn"></select></div>
        <div class="w4"><label>รายละเอียด</label><textarea id="acDetail" maxlength="2000" placeholder="ได้ความว่าอย่างไร ลูกค้าต้องการอะไร"></textarea></div>
        <div><label>นัดติดตามครั้งถัดไป</label><input type="date" id="acNext"></div>
        <div class="w3"><label>&nbsp;</label><div class="pills" id="acQuick">${QUICK.map(([l, n]) => `<button type="button" data-n="${n}">${l}</button>`).join("")}<button type="button" data-n="">ไม่นัด</button></div></div>
        <div class="w4"><label>ต้องทำอะไรเมื่อถึงนัด</label><input id="acNextAction" maxlength="200" placeholder="เช่น โทรถามผลอนุมัติงบ"></div>
      </div>
      <div class="toolbar"><b>ประวัติการติดต่อ</b><span class="count" id="acCount"></span></div>
      <ul class="tl" id="acHist"></ul>
    </div>
    <div class="mfoot"><span class="err" data-err></span><span class="sp"></span><button class="btn" data-close>ปิด</button><button class="btn primary" id="acSave">บันทึก</button></div>
  </div>`;
  document.body.appendChild(el);
  dlg = LV.dialog("dlgActivity");
  $("acKind").onclick = e => { const b = e.target.closest("button[data-k]"); if (b) setKind(b.dataset.k); };
  $("acQuick").onclick = e => {
    const b = e.target.closest("button[data-n]"); if (!b) return;
    $("acNext").value = b.dataset.n ? addDays($("acDate").value || today(), Number(b.dataset.n)) : "";
    if (!b.dataset.n) $("acNextAction").value = "";
  };
  $("acContact").onchange = () => { $("acContactName").disabled = !!$("acContact").value; if ($("acContact").value) $("acContactName").value = ""; };
  $("acSave").onclick = save;
  $("acHist").onclick = onHist;
  el.addEventListener("click", e => {
    const b = e.target.closest("[data-closedue]"); if (b) markDone(Number(b.dataset.closedue), true);
    if (e.target.closest("[data-canceledit]")) { setEdit(null); clearForm(); }
  });
}
function setKind(k) {
  kind = k;
  [...$("acKind").children].forEach(b => b.classList.toggle("on", b.dataset.k === k));
}
function line(r) {
  const open = r.next && !r.doneAt && !r.voidAt;
  const late = open && r.next <= today();
  return `<li class="${r.voidAt ? "void" : ""}"><div class="d">${LV.date(r.date)} · ${esc(KIND[r.kind] || r.kind)}${r.contact ? " · " + esc(r.contact) : ""} · ${esc(r.by)}${r.qn ? ` · <span class="cid">${esc(r.qn)}</span>` : ""}</div>`
    + `<b>${esc(r.subject)}</b>${r.detail ? " · " + esc(r.detail) : ""}`
    + (r.next ? `<div>${open ? `<span class="badge ${late ? "t-danger" : "t-info"}">นัด ${LV.date(r.next)}</span>` : `<span class="badge t-neutral">นัด ${LV.date(r.next)} · ทำแล้ว</span>`}${r.nextAction ? " " + esc(r.nextAction) : ""}</div>` : "")
    + (r.voidAt ? `<div class="d">ยกเลิกโดย ${esc(r.voidBy)} : ${esc(r.voidReason)}</div>` : "")
    + (!r.voidAt ? `<div class="tlacts">${open ? `<button class="btn sm" data-done="${r.id}">ทำแล้ว</button>` : ""}${r.canEdit ? `<button class="btn sm" data-edit="${r.id}">แก้ไข</button>` : ""}${r.canVoid ? `<button class="btn sm" data-void="${r.id}">ยกเลิกรายการ</button>` : ""}</div>` : "")
    + `</li>`;
}
function draw(j) {
  data = j;
  $("acTitle").textContent = "บันทึกการติดต่อ · " + (j.name || j.cid);
  $("acCid").innerHTML = `<span class="cid">${esc(j.cid)}</span>`;
  $("acContact").innerHTML = `<option value="">— ไม่ระบุ / พิมพ์ชื่อเอง —</option>`
    + j.contacts.map(c => `<option value="${c.id}">${esc(c.name)}${c.position ? " · " + esc(c.position) : ""}${c.phone ? " · " + esc(c.phone) : ""}</option>`).join("");
  $("acQn").innerHTML = `<option value="">—</option>` + j.quotes.map(q => `<option>${esc(q.no)}</option>`).join("");
  const due = opts.closeId && j.rows.find(r => r.id === opts.closeId && !r.doneAt && !r.voidAt);
  $("acDue").hidden = !due;
  $("acDue").innerHTML = due ? `กำลังติดตามนัด <b>${LV.date(due.next)}</b> จากเรื่อง "${esc(due.subject)}"${due.nextAction ? " : " + esc(due.nextAction) : ""}`
    + ` · บันทึกผลแล้วนัดนี้ปิดให้ <button class="btn sm" data-closedue="${due.id}">ปิดนัดนี้โดยไม่บันทึก</button>` : "";
  if (due && !$("acSubject").value) $("acSubject").value = due.nextAction || ("ติดตาม : " + due.subject);
  if (due && due.contactId) { $("acContact").value = String(due.contactId); $("acContact").onchange(); }
  const live = j.rows.filter(r => !r.voidAt).length;
  $("acCount").textContent = live ? live + " ครั้ง" : "ยังไม่เคยบันทึก";
  $("acHist").innerHTML = j.rows.map(line).join("");
}
async function call(url, body) {
  const r = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const reload = async () => draw(await call("/api/crm/activity?cid=" + encodeURIComponent(cur)));
async function markDone(id, closeDlg) {
  try {
    await call("/api/crm/activity/done", { id });
    if (opts.onSaved) opts.onSaved(cur);
    if (closeDlg) dlg.close(); else await reload();
  } catch (e) { dlg.err(e.message); }
}
async function onHist(e) {
  const d = e.target.closest("[data-done]"), v = e.target.closest("[data-void]"), ed = e.target.closest("[data-edit]");
  if (d) return markDone(Number(d.dataset.done), false);
  if (ed) return startEdit(Number(ed.dataset.edit));
  if (v) {
    const reason = prompt("เหตุผลที่ยกเลิกรายการนี้");
    if (!reason || !reason.trim()) return;
    try { await call("/api/crm/activity/void", { id: Number(v.dataset.void), reason: reason.trim() }); await reload(); if (opts.onSaved) opts.onSaved(cur); }
    catch (er) { dlg.err(er.message); }
  }
}
/* แก้รายการเดิม : โหลดค่าเข้าแบบฟอร์มด้านบน แล้วกดบันทึก (ต้องใส่เหตุผล) */
function setEdit(r) {
  editId = r ? r.id : null;
  $("acEditing").hidden = !r;
  $("acEditing").innerHTML = r ? `กำลังแก้รายการวันที่ <b>${LV.date(r.date)}</b> "${esc(r.subject)}" <button class="btn sm" data-canceledit>เลิกแก้</button>` : "";
  $("acSave").textContent = r ? "บันทึกการแก้ไข" : "บันทึก";
}
function startEdit(id) {
  const r = data && data.rows.find(x => x.id === id); if (!r) return;
  setEdit(r); setKind(r.kind);
  $("acDate").value = r.date || today();
  if (r.qn && ![...$("acQn").options].some(o => o.value === r.qn)) $("acQn").insertAdjacentHTML("beforeend", `<option>${esc(r.qn)}</option>`);
  $("acQn").value = r.qn || "";
  $("acContact").value = r.contactId ? String(r.contactId) : "";
  if ($("acContact").value !== (r.contactId ? String(r.contactId) : "")) $("acContact").value = "";
  $("acContactName").disabled = !!$("acContact").value; $("acContactName").value = $("acContact").value ? "" : r.contact;
  $("acSubject").value = r.subject; $("acDetail").value = r.detail; $("acNext").value = r.next || ""; $("acNextAction").value = r.nextAction;
  $("acSubject").focus();
}
async function save() {
  if (editId) return saveEdit();
  const body = { cid: cur, kind, date: $("acDate").value, contactId: $("acContact").value || null, contact: $("acContactName").value,
    subject: $("acSubject").value, detail: $("acDetail").value, qn: $("acQn").value, next: $("acNext").value, nextAction: $("acNextAction").value,
    closeId: opts.closeId || null };
  $("acSave").disabled = true;
  try {
    await call("/api/crm/activity", body);
    dlg.close();
    if (opts.onSaved) opts.onSaved(cur);
  } catch (e) { dlg.err(e.message); }
  finally { $("acSave").disabled = false; }
}
async function saveEdit() {
  const reason = prompt("เหตุผลที่แก้รายการนี้"); if (!reason || !reason.trim()) return;
  const body = { id: editId, kind, date: $("acDate").value, contactId: $("acContact").value || null, contact: $("acContactName").value,
    subject: $("acSubject").value, detail: $("acDetail").value, qn: $("acQn").value, next: $("acNext").value, nextAction: $("acNextAction").value,
    reason: reason.trim() };
  $("acSave").disabled = true;
  try {
    await call("/api/crm/activity/edit", body);
    setEdit(null); clearForm(); await reload();
    if (opts.onSaved) opts.onSaved(cur);
  } catch (e) { dlg.err(e.message); }
  finally { $("acSave").disabled = false; }
}
function clearForm() {
  $("acDate").value = today();
  ["acSubject", "acDetail", "acNext", "acNextAction", "acContactName"].forEach(id => { $(id).value = ""; });
  $("acContactName").disabled = false;
}
async function open(cid, o) {
  if (!el) build();
  cur = cid; opts = o || {};
  setKind(opts.kind || "CALL");
  clearForm(); setEdit(null);
  $("acHist").innerHTML = ""; $("acDue").hidden = true; $("acTitle").textContent = "กำลังโหลด…"; $("acCid").innerHTML = "";
  dlg.open();
  try { await reload(); if (opts.qn) $("acQn").value = opts.qn; }
  catch (e) { dlg.err(e.message); }
}
window.ActivityLog = { open };
})();
