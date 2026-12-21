/* สร้าง แก้ ออกเลข ลบร่าง ยกเลิก เอกสารที่ระบบนี้บันทึก (เลข IVN BLN RVN CTN APN PMN) */
(function () {
"use strict";
const esc = ListView.esc, money = ListView.money;
const reload = {};
const TITLE = { iv: "ใบแจ้งหนี้", bl: "ใบวางบิล", rv: "ใบกำกับ/ใบเสร็จ", ct: "ใบลดหนี้", ap: "ตั้งเจ้าหนี้", pm: "ใบสำคัญจ่าย" };
let box, dlg, kind = "iv", current = null;
function api(path, body) {
  return fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j; });
}
function el() {
  if (box) return box;
  box = document.createElement("div");
  box.className = "mback"; box.id = "bookDlg";
  box.innerHTML = `<div class="mbox" style="max-width:860px"><div class="mhead"><h3 data-t></h3><button class="btn x" data-close>✕</button></div>
    <div class="mcont" data-body></div>
    <div class="mfoot"><span class="err" data-err></span><span class="sp"></span>
      <button class="btn danger" data-del style="display:none">ลบร่าง</button>
      <button class="btn" data-close>ปิด</button>
      <button class="btn" data-save>บันทึกร่าง</button>
      <button class="btn primary" data-issue>ออกเลข</button></div></div>`;
  (document.querySelector("main") || document.body).appendChild(box);
  dlg = ListView.dialog("bookDlg");
  box.querySelector("[data-save]").onclick = () => send("save");
  box.querySelector("[data-issue]").onclick = () => send("issue");
  box.querySelector("[data-del]").onclick = () => send("delete");
  return box;
}
const $ = s => el().querySelector(s);
function field(label, id, type, wide) {
  return `<div class="${wide || ""}"><label>${label}</label><input id="${id}" ${type ? `type="${type}"` : ""}></div>`;
}
function lineRow(l) {
  l = l || {};
  return `<tr><td><input data-k="desc" value="${esc(l.desc || "")}"></td><td><input data-k="unit" value="${esc(l.unit || "PCS")}"></td>
    <td><input data-k="qty" type="number" min="0" step="0.01" value="${l.qty == null ? 1 : l.qty}"></td>
    <td><input data-k="price" type="number" min="0" step="0.01" value="${l.price == null ? 0 : l.price}"></td>
    <td><input data-k="discPct" type="number" min="0" max="100" step="0.01" value="${l.discPct || 0}"></td>
    <td><button type="button" class="btn sm" data-rm>ลบ</button></td></tr>`;
}
function form(k, h, lines) {
  h = h || {};
  const today = new Date().toISOString().slice(0, 10);
  let html = k === "iv" || k === "bl" || k === "ct" ? `<div class="form">` : "";
  if (k === "iv" || k === "bl" || k === "ct") {
    html += field("วันที่", "fDate", "date") + (k === "bl" ? field("วันวางบิล", "fBill", "date") : k === "iv" ? field("ครบกำหนด", "fDue", "date") : "");
    if (k !== "ct") html += `<div class="w2"><label>ลูกค้า</label><div class="inline"><input id="fCid" placeholder="รหัสหรือชื่อ" value="${esc(h.cid || "")}"><button type="button" class="btn" id="fFind">ค้น</button><select id="fPick"></select></div></div>`;
  }
  if (k === "iv") html += field("เรื่อง", "fSub", "", "w2") + field("เงื่อนไขชำระ", "fTerm") + field("QN", "fQn") + field("PO ลูกค้า", "fPo") + field("VAT %", "fVat", "number") + field("ส่วนลดท้ายใบ", "fDisc", "number") + `<div class="w4"><label>หมายเหตุ</label><input id="fNote" value="${esc(h.note || "")}"></div></div>
    <p><button type="button" class="btn sm" id="fAdd">เพิ่มรายการ</button></p><div class="gridwrap"><table class="grid" id="fLines"><thead><tr><th>รายการ</th><th>หน่วย</th><th>จำนวน</th><th>ราคา</th><th>ลด %</th><th></th></tr></thead><tbody></tbody></table></div><p class="lmeta" id="fSum"></p>`;
  else if (k === "bl") html += `<div class="w4"><label>หมายเหตุ</label><input id="fNote" value="${esc(h.note || "")}"></div></div><div id="fChoose"></div>`;
  else if (k === "rv") html += `<div class="form">${field("วันที่", "fDate", "date")}<div class="w2"><label>ใบแจ้งหนี้</label><select id="fInv"></select></div>${field("หัก ณ ที่จ่าย %", "fWht", "number")}<div><label>รับโดย</label><select id="fPay"><option value="TRANSFER">โอน</option><option value="CASH">เงินสด</option><option value="CHEQUE">เช็ค</option><option value="OTHER">อื่น ๆ</option></select></div>${field("ธนาคาร", "fBank")}${field("สาขา", "fBranch")}${field("เลขเช็ค/บัญชี", "fChq")}${field("วันที่เช็ค/โอน", "fChqD", "date")}<div class="w4"><label>หมายเหตุ</label><input id="fNote"></div></div>`;
  else if (k === "ct") html += `<div><label>อ้าง</label><select id="fRefKind"><option value="INV">ใบแจ้งหนี้</option><option value="RV">ใบกำกับ</option></select></div><div class="w2"><label>เอกสาร</label><select id="fRef"></select></div><div class="w4"><label>หมายเหตุ</label><input id="fNote"></div></div><div id="fCt"></div>`;
  else if (k === "ap") html += `<div class="form">${field("วันที่", "fDate", "date")}${field("ครบกำหนด", "fDue", "date")}<div class="w2"><label>ผู้ขาย</label><input id="fSup" value="${esc(h.supp || "")}"></div>${field("ใบกำกับผู้ขาย", "fSupInv")}${field("วันที่ใบกำกับ", "fSupDate", "date")}${field("PO", "fPo")}${field("รหัสค่าใช้จ่าย", "fExp")}${field("ก่อน VAT", "fNet", "number")}${field("VAT %", "fVat", "number")}${field("หัก ณ ที่จ่าย %", "fWht", "number")}<div class="w4"><label>หมายเหตุ</label><input id="fNote"></div></div>`;
  else html += `<div class="form">${field("วันที่จ่าย", "fDate", "date")}<div><label>จ่ายโดย</label><select id="fPay"><option value="TRANSFER">โอน</option><option value="CASH">เงินสด</option><option value="CHEQUE">เช็ค</option><option value="OTHER">อื่น ๆ</option></select></div>${field("ธนาคาร", "fBank")}${field("เลขเช็ค/บัญชี", "fChq")}<div class="w4"><label>หมายเหตุ</label><input id="fNote"></div></div><div id="fChoose"></div>`;
  $("[data-body]").innerHTML = html;
  const set = (id, v) => { const n = document.getElementById(id); if (n && v != null) n.value = v; };
  set("fDate", h.date || today); set("fDue", h.due || ""); set("fBill", h.billDate || h.date || today);
  set("fSub", h.subject || ""); set("fTerm", h.payTerm || ""); set("fQn", h.qn || ""); set("fPo", h.po || "");
  set("fVat", h.vatPct == null ? 7 : h.vatPct); set("fDisc", h.discount || 0); set("fNote", h.note || "");
  set("fWht", h.whtPct == null ? 0 : h.whtPct); set("fPay", h.pay || "TRANSFER"); set("fBank", h.bank || "");
  set("fBranch", h.branch || ""); set("fChq", h.chequeNo || ""); set("fNet", h.total || h.net || "");
  set("fSup", h.supp || "");
  if (k === "ap" && window.PartyPick) PartyPick.bind(document.getElementById("fSup")); set("fSupInv", h.supInv || ""); set("fSupDate", h.supDate || ""); set("fExp", h.expCode || ""); set("fRefKind", h.refKind || "INV");
  if (k === "iv") {
    const tb = document.querySelector("#fLines tbody");
    (lines && lines.length ? lines : [{}]).forEach(l => tb.insertAdjacentHTML("beforeend", lineRow(l)));
    document.getElementById("fAdd").onclick = () => tb.insertAdjacentHTML("beforeend", lineRow());
    tb.onclick = e => { if ("rm" in e.target.dataset && tb.rows.length > 1) e.target.closest("tr").remove(); sumLines(); };
    tb.oninput = sumLines; sumLines();
    document.getElementById("fFind").onclick = findCust;
  }
  if (k === "bl") { document.getElementById("fFind").onclick = () => loadBill(); findCust(); }
  if (k === "rv") loadOpen("iv", "fInv", h.ref || h.invNo);
  if (k === "ct") { document.getElementById("fRefKind").onchange = () => loadCt(h); loadCt(h); }
  if (k === "pm") loadChecks("ap", h);
}
function sumLines() {
  let net = 0;
  document.querySelectorAll("#fLines tbody tr").forEach(tr => {
    const g = k => tr.querySelector(`[data-k="${k}"]`).value;
    net += (+g("qty") || 0) * (+g("price") || 0) * (100 - (+g("discPct") || 0)) / 100;
  });
  const disc = +document.getElementById("fDisc").value || 0, vat = +document.getElementById("fVat").value || 0;
  const base = Math.round((net - disc) * 100) / 100, tax = Math.round(base * vat) / 100;
  document.getElementById("fSum").textContent = `ก่อน VAT ${money(base)} · VAT ${money(tax)} · รวม ${money(Math.round((base + tax) * 100) / 100)}`;
}
async function findCust() {
  const rows = (await api("/api/account/book/customers?q=" + encodeURIComponent(document.getElementById("fCid").value))).rows;
  const sel = document.getElementById("fPick");
  sel.innerHTML = rows.map(r => `<option value="${esc(r.cid)}">${esc(r.cid + " " + r.name)}</option>`).join("");
  sel.onchange = () => { document.getElementById("fCid").value = sel.value; if (kind === "bl") loadBill(); };
  if (rows[0]) { document.getElementById("fCid").value = rows[0].cid; if (kind === "bl") loadBill(); }
}
async function loadOpen(k, id, selected) {
  const rows = (await api("/api/account/book/open?kind=" + k)).rows;
  const sel = document.getElementById(id);
  sel.innerHTML = rows.map(r => `<option value="${esc(r.no)}">${esc(r.no + " · " + (r.cust || "") + " · " + money(r.grand))}</option>`).join("") || `<option value="">ไม่มีรายการที่เลือกได้</option>`;
  if (selected) sel.value = selected;
}
async function loadBill() {
  const cid = document.getElementById("fCid").value;
  const rows = (await api("/api/account/book/open?kind=iv&cid=" + encodeURIComponent(cid))).rows;
  document.getElementById("fChoose").innerHTML = rows.length ? rows.map(r => `<label><input type="checkbox" value="${esc(r.no)}"> ${esc(r.no)} · ${money(r.grand)} · ${esc(r.subject || "")}</label>`).join("<br>") : `<p class="note">ไม่มีใบแจ้งหนี้ที่ยังไม่วางบิลของลูกค้านี้</p>`;
}
async function loadCt(h) {
  const k = document.getElementById("fRefKind").value === "RV" ? "rv" : "iv";
  await loadOpen(k, "fRef", h && h.ref);
  document.getElementById("fRef").onchange = fillCt;
  fillCt();
}
async function fillCt() {
  const no = document.getElementById("fRef").value;
  const host = document.getElementById("fCt");
  if (!no) { host.innerHTML = ""; return; }
  const k = document.getElementById("fRefKind").value === "RV" ? "rv" : "iv";
  const d = await api("/api/account/doc/" + k + "/" + encodeURIComponent(no));
  host.innerHTML = `<table class="grid"><thead><tr><th>รายการ</th><th>ราคาเดิม</th><th>ราคาใหม่</th></tr></thead><tbody>`
    + d.lines.map(l => `<tr><td>${esc(l.desc || "")}<input type="hidden" data-item="${l.item}"></td><td class="r">${money(l.price)}</td><td><input data-new="${l.item}" type="number" min="0" step="0.01" value="${l.price}"></td></tr>`).join("") + `</tbody></table>`;
}
async function loadChecks(k) {
  const rows = (await api("/api/account/book/open?kind=" + k)).rows;
  document.getElementById("fChoose").innerHTML = rows.length ? rows.map(r => `<label><input type="checkbox" value="${esc(r.no)}"> ${esc(r.no)} · ${esc(r.cust || "")} · ${money(r.grand)}</label>`).join("<br>") : `<p class="note">ไม่มีใบตั้งหนี้ที่ยังไม่จ่าย</p>`;
}
function checked(id) { return [...document.querySelectorAll(id + " input:checked")].map(x => x.value); }
function payload() {
  const v = id => { const n = document.getElementById(id); return n ? n.value : ""; };
  const body = { kind, action: "save", no: current, date: v("fDate"), note: v("fNote") };
  if (kind === "iv") {
    body.cid = v("fCid"); body.due = v("fDue"); body.subject = v("fSub"); body.payTerm = v("fTerm"); body.qn = v("fQn"); body.po = v("fPo"); body.vatPct = +v("fVat") || 0; body.discount = +v("fDisc") || 0;
    body.lines = [...document.querySelectorAll("#fLines tbody tr")].map(tr => { const g = k => tr.querySelector(`[data-k="${k}"]`).value; return { desc: g("desc"), unit: g("unit"), qty: +g("qty"), price: +g("price"), discPct: +g("discPct") }; });
  } else if (kind === "bl") { body.cid = v("fCid"); body.billDate = v("fBill"); body.invoices = checked("#fChoose"); }
  else if (kind === "rv") { body.invNo = v("fInv"); body.whtPct = +v("fWht") || 0; body.pay = v("fPay"); body.bank = v("fBank"); body.branch = v("fBranch"); body.chequeNo = v("fChq"); body.chequeDate = v("fChqD"); }
  else if (kind === "ct") { body.refKind = v("fRefKind"); body.refNo = v("fRef"); body.lines = [...document.querySelectorAll("[data-new]")].map(n => ({ item: +n.dataset.new, price: +n.value })); }
  else if (kind === "ap") { body.due = v("fDue"); body.supplier = v("fSup"); body.supInv = v("fSupInv"); body.supDate = v("fSupDate") || null; body.po = v("fPo"); body.expCode = v("fExp"); body.net = +v("fNet"); body.vatPct = +v("fVat") || 0; body.whtPct = +v("fWht") || 0; }
  else { body.pay = v("fPay"); body.bank = v("fBank"); body.chequeNo = v("fChq"); body.aps = checked("#fChoose"); }
  return body;
}
async function send(action) {
  try {
    const body = payload(); body.action = action;
    if (action === "void") return;
    if (action === "delete" && !confirm("ลบฉบับร่างนี้?")) return;
    /* ออกเลข = บันทึกร่างก่อน (ได้เลข) แล้วออก */
    const r = await api("/api/account/book", Object.assign({}, body, { action: action === "issue" ? "save" : action }));
    if (action === "issue") await api("/api/account/book", { kind, action: "issue", no: r.no });
    dlg.close();
    if (reload[kind]) await reload[kind]();
    if (action !== "delete") DocView.show(kind, r.no);
  } catch (e) { dlg.err(e.message); }
}
async function open(k, no) {
  kind = k; current = no || null;
  el();
  $("[data-t]").textContent = (no ? "แก้" : "สร้าง") + TITLE[k];
  $("[data-del]").style.display = no ? "" : "none";
  let h = null, lines = null;
  if (no) { const d = await api("/api/account/doc/" + k + "/" + encodeURIComponent(no)); h = d.head; lines = d.lines; if (h.book && h.book !== "D") { dlg.err("แก้ได้เฉพาะฉบับร่าง"); return; } }
  form(k, h, lines);
  dlg.open();
}
function paint(k, h, host) {
  if (h.src !== "SALES") return;
  const btn = (a, t, cls) => `<button class="btn ${cls || ""}" data-a="${a}">${t}</button> `;
  host.insertAdjacentHTML("afterbegin", (h.book === "D" ? btn("edit", "แก้ไข") + btn("issue", "ออกเลข", "primary") + btn("delete", "ลบร่าง", "danger") : h.book === "O" ? btn("void", "ยกเลิก", "danger") : ""));
  host.onclick = async e => {
    const a = e.target.dataset.a; if (!a) return;
    try {
      if (a === "edit") return open(k, h.no);
      if (a === "delete" && !confirm("ลบฉบับร่าง?")) return;
      const reason = a === "void" ? prompt("เหตุผลที่ยกเลิก") : "";
      if (a === "void" && !reason) return;
      await api("/api/account/book", { kind: k, action: a, no: h.no, reason });
      if (reload[k]) await reload[k]();
      DocView.show(k, h.no);
    } catch (err) { alert(err.message); }
  };
}
["iv", "bl", "rv", "ct", "ap", "pm"].forEach(k => {
  const prev = DocView.extra[k];
  DocView.extra[k] = (h, box) => { paint(k, h, box); if (prev) prev(h, box); };
});
/* หน้ารายการพร้อมปุ่ม "+ สร้าง…" : ปุ่มใช้ได้เมื่อผู้จัดการตั้งให้ระบบนี้ออกชนิดนั้น (หน้า ผู้ออกเอกสาร) */
function page(root, k, opt) {
  const id = "new_" + k;
  const dv = DocView(root, k, Object.assign({}, opt, { actions: [{ t: "+ สร้าง" + TITLE[k], cls: "primary", id, on: () => open(k).catch(e => alert(e.message)) }] }));
  reload[k] = () => dv.load();
  (window.authReady || Promise.resolve()).then(() => api("/api/account/series")).then(d => {
    const s = d.rows.find(x => x.kind === k.toUpperCase()), b = document.getElementById(id);
    if (b && (!s || s.issuer !== "SALES")) { b.disabled = true; b.title = "ยังออกในโปรแกรมเดิม : ผู้จัดการเปิดให้ระบบนี้ออกได้ที่หน้า ผู้ออกเอกสาร"; }
  }).catch(() => {});
  return dv;
}
window.DocEdit = { open, page, bind: (k, dv) => { reload[k] = () => dv.load(); } };
})();
