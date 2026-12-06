/* หน้าต่างบันทึกการทวงหนี้ (ใช้ร่วมกันหลายหน้า) ต้องโหลด listview.js ก่อน
   CollectLog.open("IV00971/26", { onSaved: () => … })
   อ่าน / บันทึกที่ /api/collect/log  Sale เปิดได้เฉพาะใบของลูกค้าตัวเอง */
(function () {
"use strict";
const LV = window.ListView, esc = LV.esc, money = LV.money;
let el = null, dlg = null, cur = null, opts = {};
const $ = id => document.getElementById(id);
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

function build() {
  el = document.createElement("div");
  el.className = "mback"; el.id = "dlgCollect";
  el.innerHTML = `<div class="mbox" style="max-width:760px">
    <div class="mhead"><h3 id="clTitle">ทวงหนี้</h3><span id="clBadge"></span><button class="btn x" data-close>✕</button></div>
    <div class="mcont">
      <div class="hint" id="clInfo"></div>
      <div class="form" id="clForm">
        <div><label>วันที่ติดต่อ *</label><input type="date" id="clDate"></div>
        <div><label>ช่องทาง *</label><select id="clChannel"></select></div>
        <div class="w2"><label>ผลการติดต่อ *</label><select id="clResult"></select></div>
        <div><label>วันนัดจ่าย</label><input type="date" id="clPromise"></div>
        <div><label>ยอดนัดจ่าย (ว่าง = ทั้งใบ)</label><input type="number" id="clAmt" min="0" step="0.01"></div>
        <div class="w4"><label>รายละเอียด</label><textarea id="clNote" placeholder="คุยกับใคร ได้ความว่าอย่างไร"></textarea></div>
      </div>
      <div class="toolbar"><b>ประวัติการทวง</b><span class="count" id="clCount"></span></div>
      <ul class="tl" id="clHist"></ul>
    </div>
    <div class="mfoot"><span class="err" data-err></span><span class="sp"></span><button class="btn" data-close>ปิด</button><button class="btn primary" id="clSave">บันทึก</button></div>
  </div>`;
  document.body.appendChild(el);
  dlg = LV.dialog("dlgCollect");
  $("clResult").onchange = syncPromise;
  $("clSave").onclick = save;
}
function syncPromise() {
  const on = $("clResult").value === "PROMISE";
  $("clPromise").disabled = $("clAmt").disabled = !on;
  if (!on) { $("clPromise").value = ""; $("clAmt").value = ""; }
}
function draw(j) {
  const i = j.invoice;
  $("clTitle").textContent = "ทวงหนี้ " + i.no;
  $("clBadge").innerHTML = i.over ? `<span class="badge t-danger">เกินกำหนด ${i.daysOver} วัน</span>` : `<span class="badge t-success">ยังไม่ถึงกำหนด</span>`;
  $("clInfo").innerHTML = `<b>${esc(i.cust)}</b> <span class="cid">${esc(i.cid)}</span> · ยอดค้าง <b>${money(i.amount)}</b> บาท`
    + ` · ใบลงวันที่ ${LV.date(i.date)} · ครบกำหนด ${LV.date(i.due)}${i.sale ? " · Sale " + esc(i.sale) : ""}`
    + (i.promise ? ` · <b>นัดจ่าย ${LV.date(i.promise)}</b>` : "");
  if (!$("clChannel").options.length) {
    $("clChannel").innerHTML = Object.entries(j.channels).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
    $("clResult").innerHTML = Object.entries(j.results).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
  }
  $("clCount").textContent = j.rows.length ? j.rows.length + " ครั้ง" : "ยังไม่เคยทวง";
  $("clHist").innerHTML = j.rows.map(r => `<li><div class="d">${LV.date(r.date)} · ${esc(j.channels[r.channel] || r.channel)} · ${esc(r.by)}</div>`
    + `<b>${esc(j.results[r.result] || r.result)}</b>${r.promise ? ` วันที่ ${LV.date(r.promise)}${r.promiseAmt != null ? " ยอด " + money(r.promiseAmt) : ""}` : ""}`
    + `${r.note ? " · " + esc(r.note) : ""}</li>`).join("");
}
async function load(no) {
  const r = await fetch("/api/collect/log?invoice=" + encodeURIComponent(no));
  const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
async function save() {
  const body = { invoice: cur, date: $("clDate").value, channel: $("clChannel").value, result: $("clResult").value,
    promise: $("clPromise").value, promiseAmt: $("clAmt").value, note: $("clNote").value };
  $("clSave").disabled = true;
  try {
    const r = await fetch("/api/collect/log", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
    if (!r.ok) { dlg.err(j.error || "บันทึกไม่ได้"); return; }
    dlg.close();
    if (opts.onSaved) opts.onSaved(cur);
  } finally { $("clSave").disabled = false; }
}
async function open(no, o) {
  if (!el) build();
  cur = no; opts = o || {};
  $("clDate").value = today(); $("clNote").value = ""; $("clResult").selectedIndex = 0; $("clChannel").selectedIndex = 0;
  $("clHist").innerHTML = ""; $("clInfo").textContent = "กำลังโหลด…";
  dlg.open();
  try { draw(await load(no)); $("clResult").selectedIndex = 0; syncPromise(); }
  catch (e) { dlg.err(e.message); }
}
window.CollectLog = { open };
})();
