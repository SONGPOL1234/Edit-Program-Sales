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
const sum = rs => rs.reduce((a, x) => a + (+x.amount || 0), 0);
const thisMonth = new Date().toISOString().slice(0, 7);
const dlg = ListView.dialog("dlg");
const lv = ListView($("list"), {
  search: { ph: "ผู้รับเงิน รายการ QN รุ่น หมายเหตุ", keys: ["payee", "title", "qn", "classNo", "note"] },
  selects: [{ k: "payee", label: "ผู้รับเงิน", all: "ทุกราย" }],
  dates: { k: "date", label: "วันที่จ่าย" },
  chips: { k: "link", label: "ผูกงาน", tones: LINK },
  kpis: [
    { l: "รายจ่ายทั้งหมด", tone: "danger", v: sum, money: true },
    { l: "เดือนนี้", tone: "warning", f: x => String(x.date).slice(0, 7) === thisMonth, v: sum, money: true },
    { l: "ผูกใบเสนอราคา", tone: "info", f: x => x.link === "QN", v: sum, money: true },
    { l: "ผูกรุ่นอบรม", tone: "violet", f: x => x.link === "CLASS", v: sum, money: true },
  ],
  cols: [{ k: "date", t: "วันที่", type: "date" }, { k: "payee", t: "ผู้รับเงิน" },
    { k: "title", t: "รายการ", wrap: true, html: x => `${esc(x.title)}<span class="age">${esc(x.note || "")}</span>` },
    { k: "link", t: "ผูกงาน", type: "badge", tones: LINK }, { k: "job", t: "งาน" }, { k: "category", t: "หมวด" },
    { k: "amount", t: "ยอด", type: "money" }, { k: "vat", t: "ภาษีซื้อ", type: "money" },
    { k: "status", t: "สถานะ", type: "badge", tones: EST },
    { t: "", csv: false, sort: false, html: x => {
      const mgr = window.AUTH && AUTH.can("ADMIN", "SALES_MGR", "GM", "MD") && AUTH.name !== x.by;
      const ap = x.status === "P" && mgr ? `<button class="btn sm" data-ap="${x.id}">อนุมัติ</button> ` : "";
      return ap + `<button class="btn sm danger" data-id="${x.id}">ยกเลิก</button>`;
    } }],
  title: "รายการที่บันทึก", unit: "รายการ", sum: "amount", csvName: "Expenses", empty: "ยังไม่มีรายจ่าย", sort: { k: "date", desc: true },
  actions: [{ t: "+ บันทึกรายจ่าย", cls: "primary", on: () => { $("date").value = new Date().toISOString().slice(0, 10); ["payee", "title", "qn", "cls", "note", "cat"].forEach(k => { $(k).value = ""; }); $("amt").value = 0; $("vat").value = 0; dlg.open(); } }],
});
const jobs = ListView($("jobList"), {
  cols: [{ k: "job", t: "งาน", type: "key" }, { k: "n", t: "จำนวนรายการ", type: "num" }, { k: "amount", t: "ยอด", type: "money" }],
  title: "รวมตามงาน", unit: "งาน", sum: "amount", csvName: "Expenses_By_Job", sort: { k: "amount", desc: true },
});
async function load() {
  const d = await api("/api/account/expenses");
  d.rows.forEach(x => { x.link = x.qn ? "QN" : x.classNo ? "CLASS" : "NONE"; x.job = x.qn || x.classNo || ""; });
  d.jobs.forEach(x => { x.job = x.qn || x.classNo || "ไม่ผูกงาน"; });
  $("asof").textContent = d.rows.length + " รายการ · " + ListView.money(sum(d.rows));
  lv.set(d.rows); jobs.set(d.jobs);
}
$("bSave").onclick = async () => {
  try { await api("/api/account/expense", { date: $("date").value, payee: $("payee").value, title: $("title").value, amount: +$("amt").value || 0, vat: +$("vat").value || 0, category: $("cat").value, qn: $("qn").value, classNo: $("cls").value, note: $("note").value }); dlg.close(); await load(); }
  catch (e) { dlg.err(e.message); }
};
$("list").addEventListener("click", async e => {
  const a = e.target.closest("button[data-ap]");
  if (a) {
    try { await api("/api/account/expense-approve", { id: +a.dataset.ap }); await load(); }
    catch (err) { alert(err.message); }
    return;
  }
  const b = e.target.closest("button[data-id]");
  if (!b || !confirm("ยกเลิกรายจ่ายนี้?")) return;
  try { await api("/api/account/expense-void", { id: +b.dataset.id }); await load(); } catch (err) { alert(err.message); }
});
if (window.authReady) await authReady;
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
