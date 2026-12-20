/* ทะเบียนลูกค้า : /api/customer
   เปิดจาก URL : master.html#cid=C00001 (แก้ลูกค้า)  #new&opp=12&name=..&contact=..&tel=.. (แปลงผู้สนใจจากไปป์ไลน์) */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const SRC = { NEW: "ระบบขาย", CALLAB: "CalLAB" };
async function api(path, body) {
  const r = await fetch("/api/customer/" + path, body === undefined ? {} :
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok) { const e = new Error(j.error || r.status); e.status = r.status; e.body = j; throw e; }
  return j;
}
await window.authReady;
const embed = new URLSearchParams(location.search).get("embed") === "1";
if (embed) {
  const head = document.querySelector("header"); if (head) head.hidden = true;
  document.querySelectorAll("main > .utabs, #tList, #tReview").forEach(el => { el.hidden = true; });
}
const L = await api("lookups");
const TYPE = Object.fromEntries(L.types.map(t => [t.code, t.text]));
$("f_type").innerHTML = L.types.map(t => `<option value="${t.code}">${esc(t.text)}</option>`).join("");
$("f_saleId").insertAdjacentHTML("beforeend", L.sales.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join(""));
$("f_creditTerm").innerHTML = `<option value="">-</option>` + Object.entries(L.terms).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
document.querySelector("label [data-credit]").textContent = L.canCredit ? "" : "(เงื่อนไขเครดิต : บัญชี / ผู้จัดการ)";

let ROWS = [], NAME = {}, cur = null, opp = null;
const isAgent = r => r.type === "BROKER" || r.type === "FREELANCE";
const LV = window.ListView, dlg = LV.dialog("dlg");
const lv = LV($("list"), {
  head: `<div><label>แสดง</label><select id="fAll"><option value="">ใช้งานอยู่</option><option value="1">รวมที่ปิด / รวมแล้ว</option></select></div>`,
  search: { ph: "รหัส ชื่อ (รวมชื่อเดิม) เลขผู้เสียภาษี เบอร์ อีเมล", keys: ["cid", "name", "nameTH", "tax", "phone", "email", "former"] },
  selects: [
    { k: "source", label: "ที่มา", all: "ทั้งหมด", options: [["NEW", "สร้างในระบบขาย"], ["CALLAB", "จาก CalLAB"]] },
    { k: "type", label: "ประเภท", all: "ทุกประเภท", options: L.types.map(t => [t.code, t.text]) },
    { k: "sale", label: "Sale", all: "ทุกคน" },
    { k: "agents", label: "มาผ่าน Broker / Freelance", all: "ทั้งหมด",
      options: rows => [["__any", "เฉพาะลูกค้าที่มาผ่านนายหน้า"], ["__none", "ลูกค้าตรง (ไม่มีนายหน้า)"]]
        .concat(rows.filter(isAgent).sort((a, b) => a.name.localeCompare(b.name, "th"))
          .map(a => [a.cid, `${a.type === "BROKER" ? "Broker" : "Freelance"} · ${a.name} (${a.clients})`])),
      f: (r, v) => v === "__any" ? r.agents.length > 0 : v === "__none" ? !isAgent(r) && !r.agents.length : r.agents.includes(v) || r.cid === v },
  ],
  quick: [{ t: "ไม่มีเลขผู้เสียภาษี", f: r => !r.tax }, { t: "ไม่มีผู้ติดต่อ", f: r => !r.contacts }, { t: "ไม่มี Sale", f: r => !r.sale }],
  kpis: [
    { l: "ลูกค้าใช้งานอยู่", tone: "info", f: r => r.active && !r.mergedInto, v: rs => rs.length, s: () => "ราย" },
    { l: "สร้างในระบบขาย", tone: "teal", f: r => r.source === "NEW", v: rs => rs.length, s: () => "รหัสใหม่จากระบบขาย" },
    { l: "จาก CalLAB", tone: "neutral", f: r => r.source === "CALLAB", v: rs => rs.length, s: () => "ดึงมาทุกคืน" },
    { l: "มาผ่านนายหน้า", tone: "violet", f: r => r.agents.length > 0, v: rs => rs.length, s: () => `Broker / Freelance ${ROWS.filter(isAgent).length} ราย` },
    { l: "ข้อมูลยังไม่ครบ", tone: "warning", f: r => !r.tax || !r.contacts, v: rs => rs.length, s: () => "ไม่มีเลขผู้เสียภาษี หรือผู้ติดต่อ" },
  ],
  cols: [
    { k: "cid", t: "รหัส", type: "key", html: r => `<span class="cid">${esc(r.cid)}</span>` },
    { k: "name", t: "ชื่อ (ออกบิล)", wrap: true, html: r => `<b>${esc(r.name)}</b>${r.succeededBy ? ` <span class="badge t-warning">เปลี่ยนเป็น ${esc(r.succeededBy)}</span>` : r.mergedInto ? ` <span class="badge t-neutral">รวมเข้า ${esc(r.mergedInto)}</span>` : !r.active ? ` <span class="badge t-neutral">ปิด</span>` : ""}${r.nameTH && r.nameTH !== r.name ? `<span class="age">${esc(r.nameTH)}</span>` : ""}${r.former ? `<span class="age">ชื่อเดิม ${esc(r.former)}</span>` : ""}` },
    { k: "type", t: "ประเภท", html: r => esc(TYPE[r.type] || r.type), csv: r => TYPE[r.type] || r.type },
    { k: "tax", t: "เลขผู้เสียภาษี", html: r => `${esc(r.tax)}${r.branch && r.branch !== "00000" ? `<span class="age">สาขา ${esc(r.branch)}</span>` : ""}` },
    { k: "via", t: "มาผ่าน / ดูแลลูกค้า", wrap: true, sortBy: r => isAgent(r) ? -r.clients : r.agents.length ? 0 : 1,
      html: r => isAgent(r) ? `<span class="note" style="margin:0">ดูแลลูกค้า ${r.clients} ราย</span>`
        : r.agents.map(c => `<span class="cid">${esc(c)}</span> ${esc(NAME[c] || "")}`).join("<br>"),
      csv: r => isAgent(r) ? `ดูแลลูกค้า ${r.clients} ราย` : r.agents.map(c => `${c} ${NAME[c] || ""}`).join(", ") },
    { k: "phone", t: "โทร" }, { k: "contacts", t: "ผู้ติดต่อ", type: "num" }, { k: "sale", t: "Sale" },
    { k: "source", t: "ที่มา", type: "badge", tones: { NEW: ["ระบบขาย", "info"], CALLAB: ["CalLAB", "neutral"] } },
  ],
  title: "ทะเบียนลูกค้า", unit: "ราย", csvName: "ทะเบียนลูกค้า", sort: { k: "cid", desc: true },
  actions: [{ t: "+ ลูกค้าใหม่", cls: "primary", on: () => { location.hash = "new"; } }],
  rowClass: r => cur && cur.cid === r.cid ? "sel" : "",
  onRow: r => { location.hash = "cid=" + encodeURIComponent(r.cid); },
  empty: "ไม่พบลูกค้า",
});
async function loadList() {
  ROWS = (await api("list" + ($("fAll").value ? "?inactive=1" : ""))).rows;
  $("asof").textContent = `ลูกค้า ${ROWS.filter(r => r.active).length.toLocaleString()} ราย · สร้างในระบบขาย ${ROWS.filter(r => r.source === "NEW" && r.active).length}`;
  $("custList").innerHTML = ROWS.filter(r => r.active && !r.mergedInto && !r.succeededBy).slice(0, 5000).map(r => `<option value="${esc(r.cid)}">${esc(r.name)}</option>`).join("");
  NAME = Object.fromEntries(ROWS.map(r => [r.cid, r.name]));
  lv.set(ROWS);
}
const drawList = () => lv.refresh();
$("fAll").onchange = () => loadList();

/* ---------- ตรวจข้อมูลก่อนย้าย ---------- */
const REASON = { CONTACT: ["Contact เดิมเป็นชื่อนายหน้า", "violet"], BROKER: ["Type เดิม Broker", "warning"], NO_TYPE: ["Type เดิมว่าง / -", "neutral"] };
const TYPES = { USER: ["End User", "info"], BROKER: ["Broker", "violet"], FREELANCE: ["Freelance", "teal"] };
const RST = { OPEN: ["รอตรวจ", "warning"], DONE: ["ตรวจแล้ว", "success"] };
const dlgR = LV.dialog("dlgR");
let RV = { rows: [], agents: [] }, rCur = null;
const lvR = LV($("review"), {
  search: { ph: "รหัส ชื่อ Type / Contact เดิม นายหน้า", keys: ["cid", "name", "legacyType", "legacyContact", "agents", "reviewedBy"] },
  selects: [{ k: "reason", label: "เหตุที่ต้องตรวจ", all: "ทุกเหตุ", options: Object.entries(REASON).map(([k, v]) => [k, v[0]]) },
            { k: "type", label: "ประเภทตอนนี้", all: "ทุกประเภท", options: Object.entries(TYPES).map(([k, v]) => [k, v[0]]) }],
  chips: { k: "st", label: "สถานะ", tones: RST, off: ["DONE"] },
  kpis: [
    { l: "รอตรวจ", tone: "warning", f: r => !r.done, v: rs => rs.length, s: () => "ราย" },
    { l: "ตรวจแล้ว", tone: "success", f: r => r.done, v: rs => rs.length, s: () => "ราย" },
    { l: "Contact เดิมเป็นชื่อนายหน้า", tone: "violet", f: r => r.reason === "CONTACT", v: rs => rs.length, s: () => "ผูกนายหน้าที่พามา" },
    { l: "Type เดิม Broker / ว่าง", tone: "neutral", f: r => r.reason !== "CONTACT", v: rs => rs.length, s: () => "ตรวจประเภทให้ถูก" },
  ],
  cols: [
    { k: "cid", t: "รหัส", type: "key", html: r => `<span class="cid">${esc(r.cid)}</span>` },
    { k: "name", t: "ลูกค้า", wrap: true, html: r => `<b>${esc(r.name)}</b>` },
    { k: "legacyType", t: "ข้อมูลเดิม (Type / Contact)", wrap: true, html: r => `${esc(r.legacyType || "-")}${r.legacyContact ? `<span class="age">${esc(r.legacyContact)}</span>` : ""}` },
    { k: "reason", t: "เหตุที่ต้องตรวจ", type: "badge", tones: REASON },
    { k: "type", t: "ประเภทตอนนี้", type: "badge", tones: TYPES },
    { k: "agents", t: "นายหน้า / ลูกค้าที่ดูแล", wrap: true, html: r => r.type !== "USER" ? `<span class="note" style="margin:0">ดูแลลูกค้า ${r.clients} ราย</span>` : esc(r.agents || "-") },
    { k: "st", t: "สถานะ", type: "badge", tones: RST },
    { k: "reviewedAt", t: "ตรวจโดย", html: r => r.done ? `${esc(r.reviewedBy)}<span class="age">${esc(LV.date(r.reviewedAt))}</span>` : "", csv: r => r.done ? `${r.reviewedBy} ${r.reviewedAt}` : "" },
    { t: "", sort: false, csv: false, html: r => `<button class="btn sm ${r.done ? "" : "primary"}">${r.done ? "แก้" : "ตรวจ"}</button>` },
  ],
  title: "รายการที่ต้องตรวจ", unit: "ราย", csvName: "ตรวจข้อมูลก่อนย้าย", sort: { k: "name" },
  onRow: r => openReview(r), empty: "ไม่มีลูกค้าที่ต้องตรวจ",
});
async function loadReview() {
  RV = await api("review");
  RV.rows.forEach(r => { r.st = r.done ? "DONE" : "OPEN"; });
  lvR.set(RV.rows);
  const open = RV.rows.filter(r => !r.done).length;
  $("nReview").textContent = open; $("nReview").hidden = !open;
}
/* Contact เดิม "ลูกค้า ABC" : หานายหน้าที่ชื่อตรงกับ ABC */
function suggestAgent(r) {
  const key = String(r.legacyContact || "").replace(/^ลูกค้า\s*(ของ|จาก|ผ่าน)?\s*/, "").trim().toLowerCase();
  if (key.length < 2) return null;
  return RV.agents.find(a => a.name.toLowerCase().includes(key) || key.includes(a.name.toLowerCase())) || null;
}
function openReview(r) {
  rCur = r;
  $("rTitle").textContent = `${r.cid} · ${r.name}`;
  $("rBadge").innerHTML = `<span class="badge t-${RST[r.st][1]}">${RST[r.st][0]}</span>`;
  $("rInfo").innerHTML = [["Type เดิม", r.legacyType || "-"], ["Contact เดิม", r.legacyContact || "-"], ["เหตุที่ต้องตรวจ", REASON[r.reason][0]],
    ["นายหน้าที่ผูกอยู่", r.type === "USER" ? r.agents || "-" : `ดูแลลูกค้า ${r.clients} ราย`],
    ...(r.done ? [["ตรวจโดย", `${r.reviewedBy} ${LV.date(r.reviewedAt)}`]] : [])].map(([k, v]) => `<tr><th style="width:170px">${esc(k)}</th><td>${esc(v)}</td></tr>`).join("");
  $("rType").value = r.type;
  $("rAgent").innerHTML = `<option value="">- ไม่ผูกเพิ่ม -</option>` + RV.agents.map(a => `<option value="${esc(a.cid)}">${esc(a.cid)} · ${esc(a.name)} (${a.type === "BROKER" ? "Broker" : "Freelance"})</option>`).join("");
  const sg = r.type === "USER" && !r.agents ? suggestAgent(r) : null;
  $("rAgent").value = sg ? sg.cid : "";
  $("rSuggest").hidden = !sg;
  $("rSuggest").textContent = sg ? `แนะนำจาก Contact เดิม : ${sg.cid} ${sg.name} (เลือกไว้ให้แล้ว ตรวจก่อนบันทึก)` : "";
  $("rNote").value = r.note || "";
  $("rUndo").hidden = !r.done;
  syncAgentBox();
  dlgR.open();
}
function syncAgentBox() { const u = $("rType").value === "USER"; $("rAgentBox").hidden = !u; if (!u) { $("rAgent").value = ""; $("rSuggest").hidden = true; } }
$("rType").onchange = syncAgentBox;
async function saveReview(done) {
  dlgR.err("");
  try {
    await api("review", { cid: rCur.cid, type: $("rType").value, agentNo: done ? $("rAgent").value : "", done, note: $("rNote").value.trim() });
    dlgR.close();
    await Promise.all([loadReview(), loadList()]);
  } catch (e) { dlgR.err(e.message); }
}
$("rSave").onclick = () => saveReview(true);
$("rUndo").onclick = () => saveReview(false);
LV.tabs("tabs");
dlg.el.addEventListener("click", e => { if (e.target === dlg.el || e.target.closest("[data-close]")) closeDlg(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && (cur || location.hash)) setTimeout(closeDlg); });
function closeDlg() {
  dlg.close();
  if (location.hash) history.replaceState(null, "", location.pathname);
  cur = null; drawList();
}

const field = k => document.querySelector(`#dlg [data-k="${k}"]`);
const FIELDS = [...document.querySelectorAll("#dlg [data-k]")].map(el => el.dataset.k);
function placeDeptPhone(edit) {
  (edit ? $("deptPhoneHost") : $("newUnit")).append($("phoneCell"), $("extCell"));
}
function setVal(k, v) {
  const el = field(k);
  if (el.type === "checkbox") el.checked = !!v; else el.value = v == null ? "" : v;
}
function getVal(k) {
  const el = field(k);
  if (el.type === "checkbox") return el.checked;
  return el.value.trim();
}
function msg(id, text, okColor) { $(id).className = okColor ? "okmsg" : "err"; $(id).textContent = text || ""; }

/* ---------- ลูกค้าใหม่ / แก้ไข ---------- */
function blank(pre) {
  cur = null; opp = pre && pre.opp ? +pre.opp : null;
  $("eTitle").textContent = "ลูกค้าใหม่";
  $("eBadges").innerHTML = `<span class="badge t-info">ระบบขาย</span>`; $("l360").style.display = "none";
  FIELDS.forEach(k => setVal(k, ""));
  setVal("type", "USER"); setVal("legal", "C"); setVal("creditTerm", "CASH"); setVal("active", true);
  if (L.mySaleId) setVal("saleId", L.mySaleId);
  ["n_name", "n_position", "n_phone", "n_email"].forEach(id => { $(id).value = ""; });
  $("n_unit").value = "หลัก";
  placeDeptPhone(false);
  if (pre) { if (pre.name) setVal("name", pre.name); if (pre.contact) $("n_name").value = pre.contact; if (pre.tel) $("n_phone").value = pre.tel; }
  $("eOpp").style.display = opp ? "" : "none";
  $("eOpp").textContent = opp ? `แปลงผู้สนใจจากไปป์ไลน์ (ดีล #${opp}) : บันทึกแล้วดีลจะผูกกับรหัสลูกค้าใหม่` : "";
  $("firstContact").style.display = ""; $("activeBox").style.display = "none";
  ["secUnit", "secContact", "secAddr", "secMerge", "secHist", "secSucc", "eLock", "eSucc", "eMerged", "dup", "reasonBox"].forEach(id => { $(id).style.display = "none"; });
  $("eAudit").textContent = "";
  lockFields([]);
  msg("eMsg", "");
  if (!dlg.el.classList.contains("show")) dlg.open();
  drawList();
  if (pre && pre.name) checkDup();
}
function lockFields(locked) {
  FIELDS.forEach(k => {
    const el = field(k);
    el.disabled = locked.includes(k) || (el.hasAttribute("data-credit") && !L.canCredit) || (cur && !!cur.mergedInto);
    el.title = locked.includes(k) ? "แก้ในโปรแกรม CalLAB" : "";
  });
  $("bSave").disabled = !!(cur && cur.mergedInto);
}
async function open(cid) {
  let g;
  try { g = await api("get?cid=" + encodeURIComponent(cid)); }
  catch (e) { msg("eMsg", e.message); return; }
  cur = g.customer; opp = null;
  history.replaceState(null, "", "#cid=" + encodeURIComponent(cur.cid));
  $("eTitle").textContent = `${cur.cid} · ${cur.name}`;
  $("eBadges").innerHTML = `<span class="badge t-${cur.source === "NEW" ? "info" : "neutral"}">${SRC[cur.source]}</span> ${cur.status ? `<span class="badge t-neutral">${esc(cur.status)}</span>` : ""}`;
  $("l360").style.display = embed ? "none" : ""; $("l360").href = "./#cid=" + encodeURIComponent(cur.cid);
  FIELDS.forEach(k => setVal(k, cur[k]));
  lockFields(g.locked);
  $("eLock").style.display = cur.source === "CALLAB" ? "" : "none";
  $("eMerged").style.display = cur.mergedInto ? "" : "none";
  $("eMerged").innerHTML = cur.mergedInto ? `รหัสนี้ถูกรวมเข้ากับ <a href="#cid=${esc(cur.mergedInto)}">${esc(cur.mergedInto)}</a> แล้ว แก้ไขไม่ได้` : "";
  $("eOpp").style.display = "none"; $("firstContact").style.display = "none"; $("activeBox").style.display = "";
  $("dup").style.display = "none";
  $("reasonBox").style.display = cur.mergedInto ? "none" : ""; $("f_reason").value = "";
  drawSucc(g);
  $("eAudit").textContent = [cur.createdBy && `สร้างโดย ${cur.createdBy}`, cur.updatedBy && `แก้ล่าสุดโดย ${cur.updatedBy} ${window.fmtDate(cur.updated)}`,
    g.merges.length && "ประวัติรวม : " + g.merges.map(m => `${m.from} → ${m.into} (${m.by} ${window.fmtDate(m.at)})`).join(", "),
    g.deals.length && "ดีล : " + g.deals.map(d => `#${d.id} ${d.title}`).join(", ")].filter(Boolean).join(" · ");
  drawUnits(g.units || []);
  drawContacts(g.contacts);
  drawAddr(g.addresses);
  $("secUnit").style.display = $("secContact").style.display = $("secAddr").style.display = "";
  placeDeptPhone(true);
  $("uForm").style.display = "none";
  $("secMerge").style.display = L.canMerge && cur.source === "NEW" && !cur.mergedInto ? "" : "none";
  $("cForm").style.display = "none";
  msg("eMsg", "");
  if (!dlg.el.classList.contains("show")) dlg.open();
  drawList();
}

/* ลูกค้าที่อาจซ้ำ */
function showDup(rows, confirmBtn) {
  $("dup").style.display = rows.length ? "" : "none";
  $("dup").className = "w4 hint" + (confirmBtn ? " danger" : "");
  $("dup").innerHTML = rows.length ? `<b>พบลูกค้าที่อาจเป็นรายเดียวกัน</b> ตรวจก่อนสร้างใหม่<ul>${rows.map(d =>
    `<li><a href="#cid=${esc(d.cid)}">${esc(d.cid)}</a> ${esc(d.name)} ${d.tax ? "· " + esc(d.tax) : ""} <span class="badge t-warning">${esc(d.why)}</span>${d.active ? "" : " (ปิดแล้ว)"}</li>`).join("")}</ul>`
    + (confirmBtn ? `<div style="margin-top:6px"><button class="btn danger sm" id="bForce">ไม่ใช่รายเดียวกัน ยืนยันสร้างใหม่</button></div>` : "") : "";
  if (confirmBtn) $("bForce").onclick = () => save(true);
}
let dupTimer = 0;
function checkDup() {
  if (cur) return;
  clearTimeout(dupTimer);
  dupTimer = setTimeout(async () => {
    const name = getVal("name"), tax = getVal("tax").replace(/[-\s]/g, "");
    if (name.length < 3 && !tax) { showDup([]); return; }
    const r = await api(`dup?name=${encodeURIComponent(name)}&tax=${encodeURIComponent(tax)}`).catch(() => ({ rows: [] }));
    showDup(r.rows, false);
  }, 400);
}
["name", "tax"].forEach(k => field(k).addEventListener("input", checkDup));

async function save(confirmDup) {
  msg("eMsg", "");
  const b = {};
  FIELDS.forEach(k => { if (!field(k).disabled) b[k] = getVal(k); });
  if (b.saleId === "") b.saleId = null;
  if (cur) { b.cid = cur.cid; b.reason = $("f_reason").value.trim(); }
  else {
    b.unit = $("n_unit").value.trim();
    if ($("n_name").value.trim()) b.contact = { name: $("n_name").value.trim(), position: $("n_position").value.trim(), phone: $("n_phone").value.trim(), email: $("n_email").value.trim() };
    if (opp) b.fromOpp = opp;
    if (confirmDup) b.confirmDup = true;
  }
  $("bSave").disabled = true;
  try {
    const r = await api("save", b);
    await loadList();
    await open(r.cid);
    msg("eMsg", r.created ? `สร้างลูกค้า ${r.cid} แล้ว` + (b.fromOpp ? " และผูกกับดีลแล้ว" : "") : "บันทึกแล้ว", true);
  } catch (e) {
    if (e.status === 409 && e.body && e.body.dup) { showDup(e.body.dup, true); msg("eMsg", e.message); }
    else msg("eMsg", e.message);
  } finally { $("bSave").disabled = !!(cur && cur.mergedInto); }
}
$("bSave").onclick = () => save(false);

/* ---------- ประวัติ / เปลี่ยนนิติบุคคล ---------- */
const DEBT = { KEEP: "หนี้ค้างคงไว้ที่รหัสเดิม", TRANSFER: "หนี้ค้างโอนไปรหัสใหม่" };
const money = v => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
function drawSucc(g) {
  const out = g.succession.find(s => s.dir === "OUT"), ins = g.succession.filter(s => s.dir === "IN");
  const link = (c, nm) => `<a href="#cid=${esc(c)}">${esc(c)}</a> ${esc(nm)}`;
  $("eSucc").style.display = out || ins.length ? "" : "none";
  $("eSucc").innerHTML = (out ? `<b>เปลี่ยนเป็นนิติบุคคลใหม่</b> ${link(out.into, out.intoName)} มีผล ${esc(window.fmtDate(out.eff))} · ${DEBT[out.debt]}`
      + (out.debt === "KEEP" && g.openAr ? ` (ค้าง ${money(g.openAr)} บาท ${g.openInv} ใบ)` : "") + ` · ออกใบเสนอราคาใหม่ที่รหัส ${esc(out.into)}` : "")
    + ins.map(s => `${out ? "<br>" : ""}<b>รับช่วงจาก</b> ${link(s.from, s.fromName)} มีผล ${esc(window.fmtDate(s.eff))} · ${DEBT[s.debt]}`
      + (s.debt === "KEEP" && s.openAr ? ` (ค้าง ${money(s.openAr)} บาท นับรวมวงเงินรหัสนี้)` : "")).join("<br>");
  $("secHist").style.display = g.history.length ? "" : "none";
  $("hist").innerHTML = g.history.map(h => `<tr><td>${esc(window.fmtDate(h.at))}${h.eff ? `<span class="age">มีผล ${esc(window.fmtDate(h.eff))}</span>` : ""}</td>
    <td>${esc(h.what)}</td><td>${esc(h.old)}</td><td>${esc(h.now)}</td><td>${esc(h.reason)}</td><td>${esc(h.by)}</td></tr>`).join("");
  $("secSucc").style.display = L.canSucceed && cur.active && !cur.mergedInto && !out ? "" : "none";
  $("sInto").value = ""; $("sReason").value = ""; $("sEff").value = new Date().toISOString().slice(0, 10);
  document.querySelector('input[name="sDebt"][value="KEEP"]').checked = true;
  $("sAr").textContent = g.openAr ? `: ค้าง ${money(g.openAr)} บาท ${g.openInv} ใบ` : ": ไม่มี";
  msg("sMsg", "");
}
$("bSucceed").onclick = async () => {
  const into = $("sInto").value.trim().toUpperCase(), debt = document.querySelector('input[name="sDebt"]:checked').value;
  msg("sMsg", "");
  const target = ROWS.find(r => r.cid === into);
  if (!target) { msg("sMsg", "ไม่พบรหัสนิติบุคคลใหม่ (สร้างรหัสก่อน)"); return; }
  if (!$("sReason").value.trim()) { msg("sMsg", "กรุณาระบุเหตุผล"); return; }
  if (!confirm(`เปลี่ยน ${cur.cid} ${cur.name}
เป็นนิติบุคคลใหม่ ${target.cid} ${target.name}
มีผล ${window.fmtDate($("sEff").value)} · ${DEBT[debt]}

งานที่ยังเปิดอยู่จะย้ายไปรหัส ${target.cid} และปิดรหัส ${cur.cid} (ย้อนกลับไม่ได้)`)) return;
  try {
    const r = await api("succeed", { from: cur.cid, into, eff: $("sEff").value, reason: $("sReason").value.trim(), debt });
    await loadList(); await open(into);
    msg("eMsg", "เปลี่ยนนิติบุคคลแล้ว : " + (r.moved.map(m => `${m.t} ${m.n}`).join(", ") || "ไม่มีงานต้องย้าย"), true);
  } catch (e) { msg("sMsg", e.message); }
};

/* ---------- แผนก ---------- */
let UNITS = [], uSel = null;
function drawUnits(list) {
  UNITS = list;
  $("units").innerHTML = list.map(u => `<tr style="${u.active ? "" : "opacity:.55"}"><td>${esc(u.code)}</td><td><b>${esc(u.name)}</b>
      ${u.isDefault ? ` <span class="badge t-info">เริ่มต้น</span>` : ""}${u.active ? "" : ` <span class="badge t-neutral">ไม่ใช้</span>`}</td>
    <td>${esc(u.phone)}</td><td>${esc(u.email)}</td>
    <td><button class="btn sm" data-uid="${u.id}" ${cur && cur.mergedInto ? "disabled" : ""}>แก้</button></td></tr>`).join("")
    || `<tr><td colspan="5" class="note">ยังไม่มีแผนก</td></tr>`;
}
function editUnit(u) {
  uSel = u;
  $("uForm").style.display = "";
  $("u_code").value = u ? u.code : "";
  $("u_name").value = u ? u.name : "";
  $("u_phone").value = u ? u.phone : "";
  $("u_email").value = u ? u.email : "";
  $("u_remark").value = u ? u.remark : "";
  $("u_isDefault").checked = u ? u.isDefault : !UNITS.some(x => x.isDefault && x.active);
  $("u_active").checked = u ? u.active : true;
  msg("uMsg", "");
  $("u_name").focus();
}
$("bAddUnit").onclick = () => editUnit(null);
$("uCancel").onclick = () => { $("uForm").style.display = "none"; };
$("units").onclick = e => { const b = e.target.closest("button[data-uid]"); if (b) editUnit(UNITS.find(u => u.id === +b.dataset.uid)); };
$("uSave").onclick = async () => {
  const b = { cid: cur.cid, id: uSel ? uSel.id : null, code: $("u_code").value.trim(), name: $("u_name").value.trim(),
    phone: $("u_phone").value.trim(), email: $("u_email").value.trim(), remark: $("u_remark").value.trim(),
    isDefault: $("u_isDefault").checked, active: $("u_active").checked };
  try { await api("unit", b); await open(cur.cid); msg("eMsg", "บันทึกแผนกแล้ว", true); }
  catch (e) { msg("uMsg", e.message); }
};

/* ---------- ผู้ติดต่อ ---------- */
let CONTACTS = [], cSel = null;
function drawContacts(list) {
  CONTACTS = list;
  $("contacts").innerHTML = list.map(c => `<tr style="${c.active ? "" : "opacity:.55"}"><td><b>${esc(c.name)}</b>
      ${c.isDefault ? ` <span class="badge t-info">หลัก</span>` : ""}${c.isRecall ? ` <span class="badge t-violet">Recall</span>` : ""}${c.legacy ? ` <span class="badge t-neutral">CalLAB</span>` : ""}${c.active ? "" : ` <span class="badge t-neutral">ไม่ใช้</span>`}</td>
    <td>${esc(c.unit || "ระดับบริษัท")}</td><td>${esc(c.position)}</td><td>${esc([c.phone, c.mobile].filter(Boolean).join(" / "))}</td><td>${esc(c.email)}</td>
    <td><button class="btn sm" data-id="${c.id}" ${cur && cur.mergedInto ? "disabled" : ""}>แก้</button></td></tr>`).join("")
    || `<tr><td colspan="6" class="note">ยังไม่มีผู้ติดต่อ</td></tr>`;
}
function editContact(c) {
  cSel = c;
  $("cForm").style.display = "";
  ["name", "position", "phone", "mobile", "email"].forEach(k => { $("c_" + k).value = c ? c[k] || "" : ""; $("c_" + k).disabled = !!(c && c.legacy); });
  $("c_unitId").innerHTML = `<option value="">ระดับบริษัท</option>` + UNITS.filter(u => u.active || (c && c.unitId === u.id)).map(u => `<option value="${u.id}">${esc(u.code)} · ${esc(u.name)}</option>`).join("");
  $("c_unitId").value = c && c.unitId ? String(c.unitId) : "";
  $("c_isDefault").checked = c ? c.isDefault : !CONTACTS.some(x => x.isDefault && x.active);
  $("c_isDefault").disabled = !!(c && c.legacy);
  $("c_isRecall").checked = c ? c.isRecall : false;
  $("c_active").checked = c ? c.active : true;
  $("cLock").textContent = c && c.legacy ? "ผู้ติดต่อจาก CalLAB : แก้ได้เฉพาะแผนก รับ Recall และใช้งาน" : "";
  msg("cMsg", "");
  $(c && c.legacy ? "c_isRecall" : "c_name").focus();
}
$("bAddContact").onclick = () => editContact(null);
$("cCancel").onclick = () => { $("cForm").style.display = "none"; };
$("contacts").onclick = e => { const b = e.target.closest("button[data-id]"); if (b) editContact(CONTACTS.find(c => c.id === +b.dataset.id)); };
$("cSave").onclick = async () => {
  const b = { cid: cur.cid, id: cSel ? cSel.id : null, isDefault: $("c_isDefault").checked, isRecall: $("c_isRecall").checked, active: $("c_active").checked };
  ["name", "position", "phone", "mobile", "email"].forEach(k => { b[k] = $("c_" + k).value.trim(); });
  b.unitId = $("c_unitId").value ? +$("c_unitId").value : null;
  try { await api("contact", b); await open(cur.cid); msg("eMsg", "บันทึกผู้ติดต่อแล้ว", true); }
  catch (e) { msg("cMsg", e.message); }
};

/* ---------- ที่อยู่ ---------- */
function drawAddr(list) {
  $("addrs").innerHTML = Object.entries(L.addrTypes).map(([type, text]) => {
    const a = list.find(x => x.type === type) || { text: "", province: "", postCode: "" };
    const locked = cur.source === "CALLAB" && type !== "DELIVERY";
    const dis = locked || cur.mergedInto ? "disabled" : "";
    return `<div class="addr" data-t="${type}"><div class="t">${esc(text)}${locked ? `<div class="lock">แก้ใน CalLAB</div>` : ""}</div>
      <textarea ${dis} data-f="text" placeholder="${locked ? "" : "เลขที่ ถนน ตำบล อำเภอ"}">${esc(a.text)}</textarea>
      <input ${dis} data-f="province" value="${esc(a.province)}" placeholder="จังหวัด">
      <input ${dis} data-f="postCode" value="${esc(a.postCode)}" placeholder="รหัสไปรษณีย์" maxlength="5" inputmode="numeric">
      <button class="btn sm" ${dis} data-save>บันทึก</button></div>`;
  }).join("") + `<p class="note" style="margin-top:0">ลบที่อยู่ : ล้างข้อความแล้วกดบันทึก</p>`;
}
$("addrs").onclick = async e => {
  const b = e.target.closest("button[data-save]"); if (!b) return;
  const row = b.closest(".addr"), v = f => row.querySelector(`[data-f="${f}"]`).value.trim();
  try { await api("address", { cid: cur.cid, type: row.dataset.t, text: v("text"), province: v("province"), postCode: v("postCode"), reason: $("f_reason").value.trim() }); await open(cur.cid); msg("eMsg", "บันทึกที่อยู่แล้ว", true); }
  catch (err) { msg("eMsg", err.message); }
};

/* ---------- รวมลูกค้า ---------- */
$("bMerge").onclick = async () => {
  const into = $("mInto").value.trim().toUpperCase();
  msg("mMsg", "");
  const target = ROWS.find(r => r.cid === into);
  if (!target) { msg("mMsg", "ไม่พบรหัสปลายทาง"); return; }
  if (!confirm(`รวม ${cur.cid} ${cur.name}\nเข้ากับ ${target.cid} ${target.name}?\n\nใบเสนอราคา ดีล ผู้ติดต่อ ฯลฯ จะย้ายไปรหัส ${target.cid} และปิดรหัส ${cur.cid} (ย้อนกลับไม่ได้)`)) return;
  try {
    const r = await api("merge", { from: cur.cid, into });
    await loadList(); await open(into);
    msg("eMsg", `รวมแล้ว : ` + (r.moved.map(m => `${m.t} ${m.n}`).join(", ") || "ไม่มีรายการต้องย้าย"), true);
  } catch (e) { msg("mMsg", e.message); }
};

window.addEventListener("hashchange", route);
function route() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get("cid")) { if (!cur || cur.cid !== h.get("cid")) open(h.get("cid")); }
  else if (h.has("new")) blank({ opp: h.get("opp"), name: h.get("name"), contact: h.get("contact"), tel: h.get("tel") });
  else if (dlg.el.classList.contains("show")) closeDlg();
}
await Promise.all([loadList(), loadReview().catch(e => { $("review").innerHTML = `<div class="hint danger">โหลดรายการตรวจไม่ได้ : ${esc(e.message)}</div>`; })]);
route();
})();
