/* อนุมัติก่อนส่งใบ : หลายระดับตามยอดใบ (Qt_ApprovalLevel)  ตัดสินทีละระดับ คนละคน */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc, fmtM = ListView.money;
const ST = { PENDING: ["รออนุมัติ", "warning"], STALE: ["ยอดเปลี่ยน ต้องขอใหม่", "danger"], APPROVED: ["อนุมัติ", "success"], REJECTED: ["ปฏิเสธ", "danger"], CANCELLED: ["ยกเลิก / ถอนคำขอ", "neutral"] };
async function api(path, body) {
  const r = await fetch("/api/quotation/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
let D = { levels: [], rows: [] };
const latestId = no => Math.max(...D.rows.filter(r => r.no === no).map(r => r.id));
const dAsk = ListView.dialog("dlgAsk"), dDec = ListView.dialog("dlgDec");
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
const lv = ListView($("list"), {
  search: { ph: "QN ลูกค้า เหตุผล ผู้ขอ", keys: ["no", "cust", "reason", "by"] },
  selects: [{ k: "type", label: "ชนิด", all: "ทุกชนิด" }, { k: "waitRole", label: "รอระดับ", all: "ทุกระดับ" }],
  chips: { k: "state", tones: ST, off: ["APPROVED", "REJECTED", "CANCELLED"] },
  quick: [{ t: "กำไรต่ำกว่า 30%", f: x => x.gp != null && x.gp < 30 }, { t: "ยอดตั้งแต่ 500,000", f: x => x.amount >= 500000 }],
  kpis: [
    { l: "รออนุมัติ", tone: "warning", f: x => x.state === "PENDING", v: sum, money: true, s: rs => rs.length + " ใบ" },
    { l: "ต้องขอใหม่", tone: "danger", f: x => x.state === "STALE" && x.id === latestId(x.no), v: sum, money: true, s: rs => rs.length + " ใบ" },
    { l: "อนุมัติแล้ว", tone: "success", f: x => x.state === "APPROVED", v: sum, money: true, s: rs => rs.length + " ใบ" },
    { l: "ปฏิเสธ", tone: "neutral", f: x => x.state === "REJECTED", v: sum, money: true, s: rs => rs.length + " ใบ" },
  ],
  cols: [
    { k: "no", t: "ใบ", html: x => `<a href="../quotation-calibration/#qn=${encodeURIComponent(x.no)}" target="_blank"><b>${esc(x.no)}</b></a>` },
    { k: "cust", t: "ลูกค้า", wrap: true }, { k: "type", t: "ชนิด" },
    { k: "amount", t: "ยอดที่ขอ", type: "money", html: x => fmtM(x.amount) + (x.amount != null && x.nowAmount != null && x.amount !== x.nowAmount ? `<span class="age late">ยอดตอนนี้ ${fmtM(x.nowAmount)}</span>` : "") },
    { k: "gp", t: "GP%", type: "num", html: x => x.gp == null ? "" : `<b style="color:var(--${x.gp < 30 ? "danger" : "success"})">${x.gp}</b>` },
    { k: "reason", t: "เหตุผล", wrap: true, html: x => `${esc(x.reason)}<span class="age">${esc(x.by)} · ${esc(window.fmtDate(x.date))}</span>` },
    { k: "current", t: "ระดับ", html: x => x.status === "PENDING" ? `L${x.current}/${x.required}<span class="age">รอ ${esc(x.waitRole)}</span>` : `${x.required} ระดับ`, csv: x => x.status === "PENDING" ? `L${x.current}/${x.required}` : x.required },
    { k: "steps", t: "ผู้ตัดสิน", sort: false, html: x => x.steps.map(s => `<div>L${s.level} ${esc(s.by)} ${s.decision === "APPROVED" ? "✓" : "✗"}${s.note ? ` <span class="note">${esc(s.note)}</span>` : ""}</div>`).join(""),
      csv: x => x.steps.map(s => `L${s.level} ${s.by} ${s.decision}`).join("; ") },
    { k: "state", t: "สถานะ", type: "badge", tones: ST },
    { t: "", csv: false, sort: false, html: x => (x.canWithdraw ? `<button class="btn sm" data-wd="${esc(x.no)}" title="ผู้ขอหรือผู้จัดการ · เช่น จะแก้ราคาก่อน">ถอนคำขอ</button> ` : "") + (x.state === "PENDING"
      ? `<button class="btn sm" data-prev="${esc(x.no)}">ดูก่อนพิมพ์</button> <button class="btn sm ok" data-no="${esc(x.no)}" data-d="APPROVED" data-l="${x.current}">อนุมัติ L${x.current}</button> <button class="btn sm danger" data-no="${esc(x.no)}" data-d="REJECTED" data-l="${x.current}">ปฏิเสธ</button>`
      : x.state === "STALE" && x.id === latestId(x.no) ? `<button class="btn sm" data-ask="${esc(x.no)}">ขอใหม่</button>` : "") },
  ],
  title: "คำขออนุมัติ", unit: "คำขอ", sum: "amount", csvName: "Approvals", sort: { k: "date", desc: true }, empty: "ยังไม่มีคำขอ",
  actions: [{ t: "+ ขออนุมัติ", cls: "primary", on: () => { $("reason").value = ""; dAsk.open(); } }],
});
async function load() {
  D = await api("approvals");
  const wait = D.rows.filter(x => x.state === "PENDING").length, stale = D.rows.filter(x => x.state === "STALE" && x.id === latestId(x.no)).length;
  $("asof").textContent = `รออนุมัติ ${wait} ใบ` + (stale ? ` · ต้องขอใหม่ ${stale} ใบ` : "");
  $("policy").innerHTML = `<b>ระดับการอนุมัติ</b> ` + D.levels.map(l => `<span class="badge t-info">L${l.level} ${esc(l.role)} · ยอดตั้งแต่ ${fmtM(l.min)}</span>`).join(" ")
    + ` <span class="note">ยอดใบถึงระดับใด ต้องผ่านทุกระดับจนถึงระดับนั้น กำไรต่ำกว่า 30% ที่ยอดยังไม่ถึงเกณฑ์ ใช้ระดับ 1</span>`;
  lv.set(D.rows);
}
async function ask(no, reason) { const r = await api("approve-request", { no, reason }); await load(); return r; }
$("bAsk").onclick = async () => {
  try { const r = await ask($("no").value.trim(), $("reason").value); dAsk.close(); if (r) alert(`ส่งคำขอแล้ว ต้องอนุมัติ ${r.required} ระดับ`); }
  catch (e) { dAsk.err(e.message); }
};
let dec = null;
async function preview(no) {
  await PCal.load();
  const q = await api("doc?no=" + encodeURIComponent(no));
  if (q.st === "WAIT") q.st = "SUBMIT";
  $("prevBody").innerHTML = PCal.render(PCal.fromDoc(q));
  ListView.dialog("dlgPrev").open();
}
$("list").addEventListener("click", async e => {
  const p = e.target.closest("button[data-prev]");
  if (p) { try { await preview(p.dataset.prev); } catch (err) { alert(err.message); } return; }
  const w = e.target.closest("button[data-wd]");
  if (w) {
    const why = prompt(`ถอนคำขออนุมัติของ ${w.dataset.wd}\nเหตุผล (ไม่บังคับ)`, ""); if (why === null) return;
    try { await api("approve-withdraw", { no: w.dataset.wd, reason: why.trim() }); await load(); } catch (err) { alert(err.message); }
    return;
  }
  const a = e.target.closest("button[data-ask]");
  if (a) { try { await ask(a.dataset.ask, "ขอใหม่หลังยอดเปลี่ยน"); } catch (err) { alert(err.message); } return; }
  const b = e.target.closest("button[data-d]");
  if (!b) return;
  dec = { no: b.dataset.no, decision: b.dataset.d };
  const ok = dec.decision === "APPROVED";
  $("decInfo").innerHTML = `<div class="hint ${ok ? "info" : "danger"}" style="margin:0">${ok ? "อนุมัติ" : "ปฏิเสธ"} <b>${esc(dec.no)}</b> ระดับ L${esc(b.dataset.l)}</div>`;
  $("bDec").textContent = ok ? "อนุมัติ" : "ปฏิเสธ"; $("bDec").className = "btn " + (ok ? "ok" : "danger");
  $("dNote").value = ""; dDec.open();
});
$("bDec").onclick = async () => {
  try {
    const r = await api("approve", { no: dec.no, decision: dec.decision, note: $("dNote").value });
    dDec.close(); await load();
    if (r.status === "PENDING") alert(`บันทึกแล้ว รอระดับ ${r.current} จาก ${r.required}`);
  } catch (err) { dDec.err(err.message); }
};
const pre = new URLSearchParams(location.search).get("no");
if (pre) { $("no").value = pre; }
load().then(() => { if (pre) dAsk.open(); }).catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
