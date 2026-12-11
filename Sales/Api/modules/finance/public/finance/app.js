(async function () {
"use strict";
const $ = id => document.getElementById(id);
const money = ListView.money, esc = ListView.esc;
const s = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
function tile(href, label, value, sub, tone) {
  return `<a class="kpi" href="${href}" style="--k:var(--${tone})"><div class="l">${esc(label)}</div><div class="v">${value}</div><div class="s">${esc(sub)}</div></a>`;
}
async function opt(url) {
  try {
    const r = await fetch(url);
    const j = await r.json();
    return r.ok ? j : null;
  } catch (e) { return null; }
}
function paintBooks(ar, bank, wo, budget) {
  const year = (ar.asof || "").slice(0, 4);
  const month = Number((ar.asof || "").slice(5, 7)) || 0;
  let bankTile = tile("bank.html", "ส่วนต่างเดินบัญชี", "–", "โหลดไม่ได้", "neutral");
  if (bank) {
    const gap = Math.round((bank.bankIn - bank.bankOut - (bank.systemIn - bank.systemOut)) * 100) / 100;
    const n = (bank.rows || []).length;
    const sys = Math.round((bank.systemIn - bank.systemOut) * 100) / 100;
    if (!n) bankTile = tile("bank.html", "ส่วนต่างเดินบัญชีปี " + (bank.year || year), "ยังไม่บันทึก", "ระบบสุทธิ " + money(sys), "neutral");
    else bankTile = tile("bank.html", "ส่วนต่างเดินบัญชีปี " + (bank.year || year), money(gap), n + " รายการเดินบัญชี · ระบบสุทธิ " + money(sys), gap === 0 ? "success" : "warning");
  }
  let woTile = tile("writeoff.html", "ตัดหนี้ที่อนุมัติ", "–", "โหลดไม่ได้", "neutral");
  if (wo) {
    const approved = (wo.rows || []).filter(x => x.status === "A");
    const pending = (wo.rows || []).filter(x => x.status === "P");
    const amt = approved.reduce((s0, x) => s0 + (x.amount || 0), 0);
    const sub = approved.length + " คำขอ" + (pending.length ? " · รออนุมัติ " + pending.length : "");
    woTile = tile("writeoff.html", "ตัดหนี้ที่อนุมัติ", money(amt), sub, amt ? "danger" : "success");
  }
  let budTile = tile("budget.html", "งบเดือนนี้", "–", "โหลดไม่ได้", "neutral");
  if (budget) {
    const row = (budget.months || []).find(x => x.month === month) || { income: 0, expense: 0, budgetIncome: null, budgetExpense: null };
    const lowIn = row.budgetIncome != null && row.income < row.budgetIncome;
    const highOut = row.budgetExpense != null && row.expense > row.budgetExpense;
    const budIn = row.budgetIncome == null ? "ยังไม่ตั้งงบรับ" : "งบรับ " + money(row.budgetIncome);
    const budOut = row.budgetExpense == null ? "ยังไม่ตั้งงบจ่าย" : "งบจ่าย " + money(row.budgetExpense);
    const unset = row.budgetIncome == null && row.budgetExpense == null;
    budTile = unset
      ? tile("budget.html", "งบเดือน " + month, "ยังไม่ตั้งงบ", "รับจริง " + money(row.income) + " · จ่ายจริง " + money(row.expense), "warning")
      : tile("budget.html", "งบเดือน " + month, money(row.income), "รับจริง · " + budIn + " · จ่ายจริง " + money(row.expense) + " · " + budOut, lowIn || highOut ? "warning" : "success");
  }
  $("books").innerHTML = bankTile + woTile + budTile;
}
try {
  const [todayRes, bRes, bank, wo, budget, income] = await Promise.all([
    fetch("/api/account/today"), fetch("/api/account/board"),
    opt("/api/account/bank"), opt("/api/account/writeoff"), opt("/api/account/budget"), opt("/api/account/income"),
  ]);
  const today = await todayRes.json();
  const b = await bRes.json();
  if (!todayRes.ok) throw new Error(today.error || todayRes.status);
  if (!bRes.ok) throw new Error(b.error || bRes.status);
  const sum = list => list.reduce((a, x) => a + x.amount, 0);
  $("asof").textContent = "ลูกหนี้ ณ " + window.fmtDate(today.asof);
  $("today").innerHTML = [
    tile("collect.html#aging", "เลยกำหนดหรือเลยวันนัด", String(today.overN + today.promiseN), "เกินกำหนด " + today.overN + " ใบ · ถึงวันนัด " + today.promiseN, today.overN || today.promiseN ? "danger" : "success"),
    tile("writeoff.html", "คำขอตัดหนี้รออนุมัติ", String(today.writeOffN), "ผู้จัดการอนุมัติ และห้ามอนุมัติของตัวเอง", today.writeOffN ? "warning" : "success"),
    tile("payable.html", "เจ้าหนี้ครบใน 7 วัน", String(today.payableN), "รวมใบที่เลยกำหนดแล้ว", today.payableN ? "warning" : "neutral"),
    tile("bank.html", "เดินบัญชียังไม่จับคู่", String(today.bankN), "จับกับ RV รายจ่าย หรือเจ้าหนี้", today.bankN ? "warning" : "success"),
    tile("collect.html", "หนังสือ 50 ทวิ ยังไม่ได้รับ", String(today.whtN), "บันทึกตอนรับเงิน ถ้ามีหัก ณ ที่จ่าย", today.whtN ? "warning" : "neutral"),
  ].join("");
  paintBooks({ asof: today.asof }, bank, wo, budget);
  b.jobs.forEach(x => { x.band = x.gpPct == null ? "" : x.gpPct < 0 ? "LOSS" : x.gpPct < 30 ? "LOW" : "OK"; });
  const BAND = { OK: ["GP 30% ขึ้นไป", "success"], LOW: ["GP ต่ำกว่า 30%", "warning"], LOSS: ["ขาดทุน", "danger"] };
  ListView($("jobList"), {
    search: { ph: "QN ลูกค้า", keys: ["no", "cust", "type"] },
    selects: [{ k: "type", label: "ธุรกิจ", all: "ทุกประเภท" }],
    chips: { k: "band", label: "กำไร", tones: BAND },
    kpis: [
      { l: "ค้างชำระ", tone: "warning", v: () => today.openAmt, money: true, s: () => today.openN + " ใบ" },
      { l: "เกินกำหนด", tone: "danger", v: () => today.overAmt, money: true, s: () => today.overN + " ใบ" },
      { l: "รับเดือนนี้", tone: "success", v: () => (income && income.thisMonth) || 0, money: true, s: () => "สอบเทียบ สินค้า และอบรม ตามวันรับเงิน" },
      { l: "กำไรจากงานที่มีต้นทุน", tone: "brand", v: s("gp"), money: true, s: rs => "ยอด " + money(s("sales")(rs)) },
      { l: "กำไรสินค้า", tone: "teal", v: () => b.product.gp, money: true, s: () => "จากรายการที่ขายแล้ว" },
      { l: "กำไรงานซ่อม (ต้นทุนจริง)", tone: "violet", v: () => (b.repair || {}).gp || 0, money: true,
        s: () => { const r = b.repair || {}; return `${r.n || 0} ใบ · ยอด ${money(r.sales || 0)}` + (r.missing ? ` · ยังไม่บันทึกต้นทุน ${r.missing} ใบ` : ""); } },
      { l: "เจ้าหนี้ผู้ขายค้างจ่าย", tone: "amber", v: () => (b.payable || {}).open || 0, money: true,
        s: () => { const p = b.payable || {}; return `${p.n || 0} ใบ` + (p.overN ? ` · เกินกำหนด ${money(p.over)} (${p.overN} ใบ)` : "") + (p.due7 ? ` · ครบใน 7 วัน ${money(p.due7)}` : ""); } },
    ],
    cols: [{ k: "no", t: "QN", html: x => `<a href="../quotation/#qn=${encodeURIComponent(x.no)}"><b>${ListView.esc(x.no)}</b></a>` }, { k: "type", t: "ธุรกิจ" },
      { k: "cust", t: "ลูกค้า", wrap: true }, { k: "sales", t: "ยอด", type: "money" }, { k: "cost", t: "ต้นทุน", type: "money" },
      { k: "gp", t: "กำไร", type: "money" }, { k: "gpPct", t: "GP%", type: "num" }, { k: "band", t: "", type: "badge", tones: BAND }],
    title: "ต้นทุนและกำไรต่องาน", unit: "ใบ", sum: "gp", sumText: "กำไรรวม", csvName: "Job_Profit", sort: { k: "gpPct" },
    empty: "ยังไม่มีใบที่ได้งานและกรอกต้นทุน", rows: b.jobs,
  });
  ListView($("wonList"), {
    cols: [{ k: "type", t: "ธุรกิจ", type: "key" }, { k: "n", t: "จำนวนใบที่ได้งาน", type: "num" }, { k: "amount", t: "มูลค่า", type: "money" }],
    title: "ได้งาน", unit: "ประเภท", sum: "amount", csvName: "Won_By_Type", sort: { k: "amount", desc: true }, rows: b.won,
  });
  const tr = b.training || { sales: 0, n: 0 };
  $("prod").textContent = "สินค้าที่ขายแล้ว ยอด " + money(b.product.sales) + " ต้นทุน " + money(b.product.cost) + " กำไร " + money(b.product.gp)
    + " · อบรม " + (tr.classes || 0) + " รุ่น ยอด " + money(tr.sales) + " ต้นทุนรุ่น " + money(tr.cost || 0) + " กำไร " + money(tr.gp || 0) + " (ต้นทุนจากหน้าอบรม)";
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
