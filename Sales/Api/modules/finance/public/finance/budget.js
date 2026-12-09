(async function () {
"use strict";
const $ = id => document.getElementById(id);
const money = ListView.money;
const now = new Date();
const months = Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join("");
$("month").innerHTML = months;
$("cMonth").innerHTML = months;
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const s = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
const pct = (a, b) => b ? Math.round(a / b * 1000) / 10 + "% ของงบ" : "ยังไม่ตั้งงบ";
const dlg = ListView.dialog("dlg");
const catDlg = ListView.dialog("dlgCat");
const catLv = ListView($("catList"), {
  cols: [{ k: "month", t: "เดือน", type: "num" }, { k: "category", t: "หมวด" }, { k: "income", t: "งบรายรับ", type: "money" }, { k: "expense", t: "งบรายจ่าย", type: "money" }],
  title: "งบรายหมวด", unit: "หมวด", csvName: "Budget_Category", empty: "ยังไม่แยกหมวด", sort: { k: "month" },
  actions: [{ t: "+ ตั้งงบหมวด", cls: "primary", on: () => { $("cMonth").value = now.getMonth() + 1; $("cCat").value = ""; $("cIn").value = 0; $("cOut").value = 0; catDlg.open(); } }],
  onRow: x => { $("cMonth").value = x.month; $("cCat").value = x.category; $("cIn").value = x.income || 0; $("cOut").value = x.expense || 0; catDlg.open(); },
});
const years = Array.from({ length: 6 }, (_, i) => now.getFullYear() + 1 - i);
const lv = ListView($("list"), {
  head: `<div><label>ปี</label><select id="year">${years.map(y => `<option${y === now.getFullYear() ? " selected" : ""}>${y}</option>`).join("")}</select></div>`,
  quick: [{ t: "รับต่ำกว่างบ", f: x => x.budgetIncome && x.income < x.budgetIncome }, { t: "จ่ายเกินงบ", f: x => x.budgetExpense && x.expense > x.budgetExpense }],
  kpis: [
    { l: "รับจริง", tone: "success", v: s("income"), money: true, s: rs => pct(s("income")(rs), s("budgetIncome")(rs)) },
    { l: "งบรายรับ", tone: "brand", v: s("budgetIncome"), money: true },
    { l: "จ่ายจริง", tone: "danger", v: s("expense"), money: true, s: rs => pct(s("expense")(rs), s("budgetExpense")(rs)) },
    { l: "งบรายจ่าย", tone: "warning", v: s("budgetExpense"), money: true },
    { l: "สุทธิจริง", tone: "teal", v: rs => s("income")(rs) - s("expense")(rs), money: true },
  ],
  cols: [{ k: "month", t: "เดือน", type: "key" }, { k: "budgetIncome", t: "งบรายรับ", type: "money" },
    { k: "income", t: "รับจริง", type: "money", html: x => `<span style="color:var(--${x.budgetIncome && x.income < x.budgetIncome ? "danger" : "text"})">${money(x.income)}</span>` },
    { k: "budgetExpense", t: "งบรายจ่าย", type: "money" },
    { k: "expense", t: "จ่ายจริง", type: "money", html: x => `<span style="color:var(--${x.budgetExpense && x.expense > x.budgetExpense ? "danger" : "text"})">${money(x.expense)}</span>` },
    { k: "net", t: "สุทธิจริง", type: "money" }],
  title: "งบประมาณรายเดือน", unit: "เดือน", csvName: "Budget", sort: { k: "month" },
  actions: [{ t: "+ ตั้งงบเดือน", cls: "primary", on: () => edit({ month: now.getMonth() + 1 }) }],
  onRow: x => edit(x),
});
function edit(x) { $("month").value = x.month; $("income").value = x.budgetIncome || 0; $("expense").value = x.budgetExpense || 0; $("note").value = x.note || ""; dlg.open(); }
async function load() {
  const year = $("year").value;
  const [d, cats] = await Promise.all([api("/api/account/budget?year=" + year), api("/api/account/budget-cat?year=" + year)]);
  d.months.forEach(x => { x.net = (x.income || 0) - (x.expense || 0); });
  $("asof").textContent = "ปี " + d.year;
  lv.set(d.months);
  catLv.set(cats.rows || []);
}
$("year").onchange = () => load().catch(e => alert(e.message));
$("bSave").onclick = async () => {
  try { await api("/api/account/budget", { year: +$("year").value, month: +$("month").value, income: +$("income").value || 0, expense: +$("expense").value || 0, note: $("note").value }); dlg.close(); await load(); }
  catch (e) { dlg.err(e.message); }
};
$("bCat").onclick = async () => {
  try {
    await api("/api/account/budget-cat", { year: +$("year").value, month: +$("cMonth").value, category: $("cCat").value, income: +$("cIn").value || 0, expense: +$("cOut").value || 0 });
    catDlg.close();
    await load();
  } catch (e) { catDlg.err(e.message); }
};
load().catch(e => { $("asof").textContent = "โหลดไม่ได้: " + e.message; });
})();
