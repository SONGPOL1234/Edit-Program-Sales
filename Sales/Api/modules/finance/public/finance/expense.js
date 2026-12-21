(async function () {
"use strict";
const $ = id => document.getElementById(id);
const esc = ListView.esc;
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const LINK = { QN: ["ใบเสนอราคา", "info"], CLASS: ["รุ่นอบรม", "violet"], NONE: ["ไม่ผูกงาน", "neutral"] };
const EST = { A: ["นับในงบ", "success"], P: ["รออนุมัติ", "warning"] };
/* BOOK = สมุดรายจ่ายของระบบนี้  EI / EE = ค่าใช้จ่ายในโปรแกรมเดิม (อ่านอย่างเดียว) */
const SRC = { BOOK: ["สมุดรายจ่าย", "info"], EI: ["เดิม · มี VAT", "teal"], EE: ["เดิม · ไม่มี VAT", "neutral"] };
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
const thisMonth = new Date().toISOString().slice(0, 7);
const dlg = ListView.dialog("dlg"), dDoc = ListView.dialog("dDoc");
/* ขั้น D : ผู้ออก EI / EE / WH (หน้า ผู้ออกเอกสาร)  ออกเลขได้เมื่อชนิดนั้นตั้งให้ระบบนี้ออก */
let issuer = {}, codes = null, docRow = null, editRow = null;
/* x = รายการเดิม (แก้) ว่าง = บันทึกใหม่ */
function openForm(x) {
  editRow = x || null;
  $("eTitle").textContent = x ? "แก้รายจ่าย" : "บันทึกรายจ่าย";
  $("bSave").textContent = x ? "บันทึกการแก้ไข" : "บันทึกรายจ่าย";
  $("whyBox").hidden = $("eHint").hidden = !x; $("why").value = "";
  $("date").value = x ? x.date : new Date().toISOString().slice(0, 10);
  [["payee", "payee"], ["title", "title"], ["qn", "qn"], ["cls", "classNo"], ["note", "note"], ["cat", "category"]].forEach(([k, f]) => { $(k).value = x ? x[f] || "" : ""; });
  $("amt").value = x ? x.amount : 0; $("vat").value = x ? x.vat : 0;
  PartyPick.refresh($("payee"));
  dlg.open();
}
const docKind = x => (+x.vat || 0) > 0 ? "EI" : "EE";
const canDoc = x => x.src === "BOOK" && x.status === "A" && !x.no && issuer[docKind(x)] === "SALES";
PartyPick.bind($("payee"));
let att = { requiredOver: 0, counts: {} };
const needPic = x => x.src === "BOOK" && att.requiredOver > 0 && (+x.amount || 0) >= att.requiredOver && !x.pics;
const lv = ListView($("list"), {
  search: { ph: "ผู้รับเงิน รายการ เลขเอกสาร QN รุ่น หมายเหตุ", keys: ["payee", "title", "doc", "no", "qn", "classNo", "note"] },
  selects: [{ k: "payee", label: "ผู้รับเงิน", all: "ทุกราย" }, { k: "category", label: "หมวด / รหัส", all: "ทุกหมวด" }],
  dates: { k: "date", label: "วันที่จ่าย" },
  chips: { k: "src", label: "ที่มา", tones: SRC },
  quick: [{ t: "รออนุมัติ", f: x => x.status === "P" }, { t: "ยังไม่แนบรูป", f: x => x.src === "BOOK" && !x.pics }],
  kpis: [
    { l: "รายจ่ายทั้งหมด", tone: "danger", v: sum, money: true },
    { l: "เดือนนี้", tone: "warning", f: x => String(x.date).slice(0, 7) === thisMonth, v: sum, money: true },
    { l: "ผูกใบเสนอราคา", tone: "info", f: x => x.link === "QN", v: sum, money: true },
    { l: "ผูกรุ่นอบรม", tone: "violet", f: x => x.link === "CLASS", v: sum, money: true },
    { l: "จากโปรแกรมเดิม", tone: "teal", f: x => x.src !== "BOOK", v: sum, money: true, s: rs => rs.length + " รายการ" },
  ],
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "src", t: "ที่มา", type: "badge", tones: SRC },
    { k: "doc", t: "เลขเอกสาร", html: x => esc(x.no ? x.no + (x.doc ? " · " + x.doc : "") : "") }, { k: "payee", t: "ผู้รับเงิน" },
    { k: "title", t: "รายการ", wrap: true, html: x => `${esc(x.title)}<span class="age">${esc(x.note || "")}</span>` },
    { k: "link", t: "ผูกงาน", type: "badge", tones: LINK }, { k: "job", t: "งาน" }, { k: "category", t: "หมวด" },
    { k: "amount", t: "ยอด", type: "money" }, { k: "vat", t: "ภาษีซื้อ", type: "money" },
    { k: "status", t: "สถานะ", type: "badge", tones: EST },
    { k: "pics", t: "รูป", csv: x => x.pics || "", html: x => x.src !== "BOOK" ? "" : `<button class="btn sm${needPic(x) ? " danger" : ""}" data-att="${x.id}" title="${needPic(x) ? "ต้องแนบรูปก่อนอนุมัติ / ออกเลข" : "รูปใบเสร็จ"}">${x.pics ? "รูป " + x.pics : needPic(x) ? "ต้องแนบรูป" : "+ รูป"}</button>` },
    { t: "", csv: false, sort: false, html: x => {
      if (x.src !== "BOOK") return "";
      const mgr = window.AUTH && AUTH.can("ADMIN", "SALES_MGR", "GM", "MD") && AUTH.name !== x.by;
      const ap = x.status === "P" && mgr ? `<button class="btn sm" data-ap="${x.id}">อนุมัติ</button> ` : "";
      const doc = canDoc(x) ? `<button class="btn sm" data-doc="${x.id}">ออกเลข ${docKind(x)}</button> ` : "";
      const wh = issuer.WH === "SALES" && x.status === "A" ? `<a class="btn sm" href="wht.html?${new URLSearchParams({ new: 1, srcKind: "EXP", srcRef: x.id, payee: x.payee || "", base: Math.round(((+x.amount || 0) - (+x.vat || 0)) * 100) / 100, date: x.date || "" })}">50 ทวิ</a> ` : "";
      const ed = x.canEdit ? `<button class="btn sm" data-edit="${x.id}">แก้</button> ` : "";
      return ap + doc + wh + ed + (x.canVoid ? `<button class="btn sm danger" data-id="${x.id}">ยกเลิก</button>` : "");
    } }],
  title: "รายจ่าย", unit: "รายการ", sum: "amount", csvName: "Expenses", empty: "ยังไม่มีรายจ่าย", sort: { k: "date", desc: true },
  actions: [{ t: "+ บันทึกรายจ่าย", cls: "primary", on: () => openForm(null) }],
});
const jobs = ListView($("jobList"), {
  cols: [{ k: "job", t: "งาน", type: "key" }, { k: "n", t: "จำนวนรายการ", type: "num" }, { k: "amount", t: "ยอด", type: "money" }],
  title: "รวมตามงาน", unit: "งาน", sum: "amount", csvName: "Expenses_By_Job", sort: { k: "amount", desc: true },
});
async function load() {
  const [d, sr, ac] = await Promise.all([api("/api/account/expenses"), api("/api/account/series").catch(() => ({ rows: [] })), Attach.counts("EXP")]);
  att = ac;
  d.rows.forEach(x => { x.pics = x.src === "BOOK" ? att.counts[x.id] || 0 : null; });
  issuer = Object.fromEntries(sr.rows.map(x => [x.kind, x.issuer]));
  d.rows.forEach(x => { x.link = x.qn ? "QN" : x.classNo ? "CLASS" : "NONE"; x.job = x.qn || x.classNo || ""; });
  d.jobs.forEach(x => { x.job = x.qn || x.classNo || "ไม่ผูกงาน"; });
  $("asof").textContent = d.rows.length + " รายการ · " + ListView.money(sum(d.rows)) + " · ของเดิมย้อนหลัง " + d.days + " วัน";
  lv.set(d.rows); jobs.set(d.jobs);
}
$("bSave").onclick = async () => {
  if (editRow && !$("why").value.trim()) { dlg.err("กรุณาใส่เหตุผลที่แก้"); return; }
  try { const saved = await api("/api/account/expense", { id: editRow ? editRow.id : undefined, reason: $("why").value, date: $("date").value, payee: $("payee").value, title: $("title").value, amount: +$("amt").value || 0, vat: +$("vat").value || 0, category: $("cat").value, qn: $("qn").value, classNo: $("cls").value, note: $("note").value }); dlg.close(); await load();
    /* บันทึกใหม่ : ถามแนบรูปใบเสร็จต่อทันที (มือถือถ่ายรูปได้) */
    const r = !editRow && saved.id && lv.all().find(y => y.src === "BOOK" && y.id === saved.id);
    if (r && confirm("บันทึกแล้ว แนบรูปใบเสร็จเลยไหม?")) Attach.open({ kind: "EXP", id: r.id, title: `${r.payee || ""} ${ListView.money(r.amount)}`, onChange: n => { r.pics = n; lv.refresh(); } });
  }
  catch (e) { dlg.err(e.message); }
};
$("xSave").onclick = async () => {
  try { const r = await api("/api/account/expense-doc", { id: docRow.id, expCode: $("xCode").value, supInv: $("xInv").value, supDate: $("xInvDate").value || null }); dDoc.close(); await load(); alert("ออกเลข " + r.no); }
  catch (e) { dDoc.err(e.message); }
};
$("list").addEventListener("click", async e => {
  const at = e.target.closest("button[data-att]");
  if (at) {
    const r = lv.shown().find(y => y.src === "BOOK" && y.id === +at.dataset.att);
    Attach.open({ kind: "EXP", id: r.id, title: `${ListView.date(r.date)} ${r.payee || ""} ${ListView.money(r.amount)}`, onChange: n => { r.pics = n; lv.refresh(); } });
    return;
  }
  const x = e.target.closest("button[data-doc]");
  if (x) {
    docRow = lv.shown().find(r => r.src === "BOOK" && r.id === +x.dataset.doc);
    try {
      codes = codes || (await api("/api/account/expcodes")).rows;
      $("xCode").innerHTML = `<option value="">เลือกรหัส</option>` + codes.map(c => `<option value="${esc(c.code)}">${esc(c.code + " " + (c.name || ""))}</option>`).join("");
    } catch (err) { alert(err.message); return; }
    const k = docKind(docRow);
    $("xT").textContent = "ออกเลข " + k + (k === "EI" ? " ค่าใช้จ่ายมี VAT" : " ค่าใช้จ่ายไม่มี VAT");
    $("xInfo").textContent = `${ListView.date(docRow.date)} · ${docRow.payee} · ${docRow.title} · ${ListView.money(docRow.amount)} บาท` + (k === "EI" ? ` (ภาษีซื้อ ${ListView.money(docRow.vat)})` : "");
    $("xInvBox").hidden = $("xInvDateBox").hidden = k !== "EI"; $("xInv").value = ""; $("xInvDate").value = "";
    dDoc.open();
    return;
  }
  const a = e.target.closest("button[data-ap]");
  if (a) {
    try { await api("/api/account/expense-approve", { id: +a.dataset.ap }); await load(); }
    catch (err) { alert(err.message); }
    return;
  }
  const ed = e.target.closest("button[data-edit]");
  if (ed) { openForm(lv.shown().find(r => r.src === "BOOK" && r.id === +ed.dataset.edit)); return; }
  const b = e.target.closest("button[data-id]");
  if (!b) return;
  const why = prompt("ยกเลิกรายจ่ายนี้\nเหตุผล (จำเป็น)", ""); if (why === null) return;
  try { await api("/api/account/expense-void", { id: +b.dataset.id, reason: why.trim() }); await load(); } catch (err) { alert(err.message); }
});
if (window.authReady) await authReady;
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
