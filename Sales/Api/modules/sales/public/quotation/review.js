(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, fmtM = ListView.money;
const FLAGS = [["scope", "อยู่ในขอบข่าย"], ["points", "จุดสอบเทียบครบ"], ["method", "วิธีและกฎการตัดสินตกลงแล้ว"], ["req", "ตรงคำขอลูกค้า"], ["cap", "แล็บทำให้ทัน"]];
const QST = { DRAFT: ["ร่าง", "neutral"], WAIT: ["รอ PO", "warning"], PARTIAL: ["ได้ PO บางรายการ", "amber"], PO: ["ได้ PO แล้ว", "success"], JOB: ["รับงานแล้ว", "info"], INV: ["ออก Invoice ครบ", "teal"], LOST: ["ไม่ได้งาน", "danger"], CANCEL: ["ยกเลิก", "neutral"] };
const RV = { NONE: ["ยังไม่ทบทวน", "warning"], REVISE: ["ให้แก้", "danger"], PASS: ["ผ่านก่อนแก้ฉบับ", "amber"] };
const RES = { PASS: ["ผ่าน", "success"], REVISE: ["ให้แก้", "danger"] };
const DST = { OPEN: ["ยังเปิด", "danger"], RESOLVED: ["ตกลงแล้ว", "success"], CANCELLED: ["ยกเลิก", "neutral"] };
const mark = on => `<span class="badge t-${on ? "success" : "danger"}">${on ? "ผ่าน" : "ไม่ผ่าน"}</span>`;
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
$("flags").innerHTML = FLAGS.map(([k, t]) => `<label><input type="checkbox" id="f-${k}"> ${t}</label>`).join("");
async function api(path, body) {
  const r = await fetch("/api/quotation/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: "เซิร์ฟเวอร์ตอบผิดรูปแบบ" }));
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const dR = ListView.dialog("dlgR"), dD = ListView.dialog("dlgD"), dC = ListView.dialog("dlgC");
ListView.tabs("tabs");
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
const fmtD = s => window.fmtDate ? window.fmtDate(s) : (s || "");
const LST = { PO: "ได้ PO", JOB: "รับงาน", INV: "Invoice", LOST: "ไม่ได้งาน" };
function gearTable(lines, cid, contact) {
  const rows = lines || [];
  const head = `<div class="gear-h"><span class="cid">${esc(cid || "-")}</span><span>${esc(contact || "")}</span><span class="sp"></span><b>${rows.length} เครื่อง</b></div>`;
  if (!rows.length) return head + `<div class="note">ไม่มีรายการเครื่องมือ</div>`;
  const late = due => due && due < today() ? `<span class="badge t-danger">เกินกำหนด</span> ` : "";
  const body = rows.map((l, i) => `<tr><td>${i + 1}</td><td class="cid">${esc(l.custId || cid || "")}</td><td><b>${esc(l.calid || "")}</b></td><td class="d">${esc(l.desc || "")}${l.st && l.st !== "SUBMIT" ? ` <span class="badge t-neutral">${esc(LST[l.st] || l.st)}</span>` : ""}</td><td>${esc(l.model || "")}</td><td>${esc(l.manuf || "")}</td><td>${esc(l.sn || "")}</td><td>${esc(l.type || "")}</td><td class="r">${l.qty || ""}</td><td>${late(l.due)}${esc(fmtD(l.due))}</td><td>${esc(l.cert || "")}</td><td>${esc(l.lastCert || "")}</td><td>${esc(fmtD(l.calDate))}</td><td>${esc(l.oldRn || "")}</td></tr>`).join("");
  return head + `<div class="gridwrap"><table class="sub gear"><thead><tr><th>#</th><th>Customer ID</th><th>Cal. ID</th><th>Description</th><th>Model</th><th>Manuf.</th><th>Serial No.</th><th>ประเภท</th><th class="r">จำนวน</th><th>Due Date</th><th>ใบรับรอง</th><th>Cert. ล่าสุด</th><th>Cal. Date</th><th>RN เดิม</th></tr></thead><tbody>${body}</tbody></table></div>`;
}
const pend = ListView($("pendList"), {
  search: { ph: "QN ลูกค้า Cal. ID Serial", keys: ["no", "cust", "cid", "find"] },
  chips: { k: "review", label: "ผลล่าสุด", tones: RV },
  kpis: [{ l: "ใบสอบเทียบที่ค้างทบทวน", tone: "brand", v: sum, money: true, s: rs => rs.length + " ใบ" },
    ...Object.entries(RV).map(([k, v]) => ({ l: v[0], tone: v[1], f: x => x.review === k, v: sum, money: true, s: rs => rs.length + " ใบ" }))],
  cols: [{ k: "no", t: "ใบ", type: "key" }, { k: "cid", t: "ลูกค้า", type: "cust", name: "cust", wrap: true }, { k: "st", t: "สถานะใบ", type: "badge", tones: QST },
    { k: "amount", t: "ยอด", type: "money" }, { k: "review", t: "ผลล่าสุด", type: "badge", tones: RV },
    { t: "", csv: false, sort: false, html: x => `<button class="btn sm primary" data-rv="${esc(x.no)}">ทบทวน</button>` }],
  detail: x => gearTable(x.lines, x.cid, x.contact),
  title: "รอทบทวน", unit: "ใบ", sum: "amount", csvName: "Review_Pending", empty: "ไม่มีใบสอบเทียบที่ค้างทบทวน",
  actions: [{ t: "+ ทบทวนใบ", cls: "primary", on: () => openReview("") }],
  onRow: x => openReview(x.no),
});
const hist = ListView($("histList"), {
  search: { ph: "QN ผู้ทบทวน หมายเหตุ", keys: ["no", "by", "note"] },
  selects: [{ k: "by", label: "ผู้ทบทวน", all: "ทุกคน" }],
  dates: { k: "date", label: "วันที่" },
  chips: { k: "result", label: "ผล", tones: RES },
  kpis: [{ l: "การทบทวน", tone: "brand" }, { l: "ผ่าน", tone: "success", f: x => x.result === "PASS" }, { l: "ให้แก้", tone: "danger", f: x => x.result !== "PASS" }],
  cols: [{ k: "no", t: "ใบ", type: "key" }, { k: "attempt", t: "ครั้งที่", type: "num" }, { k: "date", t: "วันที่", type: "date" }, { k: "by", t: "ผู้ทบทวน" },
    { k: "result", t: "ผล", type: "badge", tones: RES },
    ...FLAGS.map(([k, t]) => ({ k, t, html: x => mark(x[k]), csv: x => x[k] ? "ผ่าน" : "ไม่ผ่าน" })), { k: "note", t: "หมายเหตุ", wrap: true }],
  title: "ประวัติการทบทวน", unit: "ครั้ง", csvName: "Contract_Review", sort: { k: "date", desc: true }, empty: "ยังไม่มีการทบทวน",
});
const disc = ListView($("discList"), {
  search: { ph: "QN ลูกค้า เรื่อง PO", keys: ["no", "cust", "details", "ref", "resolution"] },
  dates: { k: "date", label: "วันที่พบ" },
  chips: { k: "status", tones: DST, off: ["CANCELLED"] },
  kpis: [{ l: "ยังเปิด (รับงานไม่ได้)", tone: "danger", f: x => x.status === "OPEN" }, { l: "ตกลงแล้ว", tone: "success", f: x => x.status === "RESOLVED" }],
  cols: [{ k: "no", t: "ใบ", type: "key" }, { k: "cust", t: "ลูกค้า", wrap: true }, { k: "date", t: "วันที่พบ", type: "date" },
    { k: "details", t: "ไม่ตรงกันอย่างไร", wrap: true, html: x => `${esc(x.details)}<span class="age">${esc(x.by)}</span>` }, { k: "ref", t: "PO / สัญญา" },
    { k: "status", t: "สถานะ", type: "badge", tones: DST },
    { k: "resolution", t: "ข้อตกลง", wrap: true, html: x => esc(x.resolution) + (x.closedBy ? `<span class="age">${esc(x.ch)} ${esc(x.contactDate)} · ${esc(x.closedBy)}</span>` : "") },
    { t: "", csv: false, sort: false, html: x => x.status === "OPEN" ? `<button class="btn sm ok" data-close="${x.id}">ปิดเรื่อง</button>` : "" }],
  title: "ใบเสนอราคาไม่ตรงกับสัญญา / PO", unit: "เรื่อง", csvName: "Discrepancies", sort: { k: "date", desc: true }, empty: "ไม่มีเรื่องที่ไม่ตรงกับสัญญา",
  actions: [{ t: "+ บันทึกเรื่อง", cls: "primary", on: () => { $("dNo").value = ""; $("dDate").value = today(); $("dDetails").value = $("dRef").value = ""; dD.open(); } }],
});
async function load() {
  const d = await api("reviews");
  d.pending.forEach(x => { if (!x.review) x.review = "NONE"; });
  $("asof").textContent = d.pending.length + " ใบรอทบทวน · " + d.rows.length + " ครั้งล่าสุด";
  pend.set(d.pending); hist.set(d.rows);
}
async function loadDisc() { const d = await api("discrepancies"); disc.set(d.rows); }
/* ---------- ทบทวน ---------- */
let quote = null;
const allOn = () => FLAGS.every(([k]) => $("f-" + k).checked);
function paint() {
  const ready = quote && quote.type === "Calibration" && $("no").value.trim().toUpperCase() === quote.no;
  $("bSave").disabled = !ready;
  $("bSave").textContent = !ready ? "บันทึกการทบทวน" : allOn() ? "บันทึกเป็นผ่าน" : "บันทึกเป็นให้แก้";
  $("bSave").className = "btn " + (!ready ? "primary" : allOn() ? "ok" : "danger");
}
async function showQuote(no) {
  quote = null; $("quote").innerHTML = "";
  const n = String(no || "").trim();
  if (!n) { paint(); return; }
  try {
    const d = await api("doc?no=" + encodeURIComponent(n));
    quote = d;
    const review = (RV[d.review || "NONE"] || RV.NONE);
    $("quote").innerHTML = (d.openDisc ? `<div class="hint danger"><b>ไม่ตรงกับสัญญา ${d.openDisc} เรื่องที่ยังเปิด</b> รับงานไม่ได้จนกว่าจะปิดเรื่อง</div>` : "")
      + `<div class="hint info"><b>${esc(d.no)}</b> · ${esc(d.cust || "")} · <span class="badge t-${(QST[d.st] || ["", "neutral"])[1]}">${esc((QST[d.st] || [d.st])[0])}</span> · ${esc(d.type || "Calibration")} · ยอด ${fmtM(d.amount)} บาท · ทบทวนล่าสุด <span class="badge t-${review[1]}">${esc(review[0])}</span>`
      + (d.type && d.type !== "Calibration" ? `<div>ใบนี้ไม่ใช่ใบสอบเทียบ ไม่ต้องทบทวนสัญญาก่อนส่ง</div>` : "") + `</div>`
      + gearTable((d.lines || []).filter(l => l.st !== "CANCEL"), d.cid, d.contact);
  } catch (e) { $("quote").innerHTML = `<span class="err">${esc(e.message)}</span>`; }
  paint();
}
function openReview(no) {
  $("no").value = no; $("note").value = ""; FLAGS.forEach(([k]) => { $("f-" + k).checked = false; });
  dR.open(); showQuote(no);
}
$("flags").addEventListener("change", paint);
$("no").addEventListener("input", (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => showQuote($("no").value), 300); }; })());
$("pendList").addEventListener("click", e => { const b = e.target.closest("button[data-rv]"); if (b) openReview(b.dataset.rv); });
$("bSave").onclick = async () => {
  try {
    const body = { no: $("no").value.trim(), note: $("note").value };
    FLAGS.forEach(([k]) => { body[k] = $("f-" + k).checked; });
    const r = await api("review", body);
    dR.close(); await load();
    alert(r.result === "PASS" ? "บันทึกแล้ว: ผ่าน ส่งลูกค้าได้" : "บันทึกแล้ว: ให้แก้ ใบนี้ส่งลูกค้าไม่ได้");
  } catch (e) { dR.err(e.message); }
};
/* ---------- ไม่ตรงกับสัญญา ---------- */
$("bDisc").onclick = async () => {
  try { await api("discrepancy", { no: $("dNo").value.trim(), date: $("dDate").value, details: $("dDetails").value, ref: $("dRef").value }); dD.close(); await loadDisc(); }
  catch (e) { dD.err(e.message); }
};
let closing = null;
$("discList").addEventListener("click", e => {
  const b = e.target.closest("button[data-close]");
  if (!b) return;
  closing = +b.dataset.close; $("cDate").value = today(); $("cSum").value = $("cRes").value = ""; dC.open();
});
$("bClose").onclick = async () => {
  try { await api("discrepancy-close", { id: closing, status: $("cSt").value, ch: $("cCh").value, contactDate: $("cDate").value, summary: $("cSum").value, resolution: $("cRes").value }); dC.close(); await loadDisc(); }
  catch (e) { dC.err(e.message); }
};
try { await Promise.all([load(), loadDisc()]); } catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
const q = new URLSearchParams(location.search).get("no");
if (q) openReview(q);
})();
