(async function () {
"use strict";
const $ = id => document.getElementById(id);
const money = ListView.money;
const s = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
try {
  const [arRes, bRes] = await Promise.all([fetch("/api/account/data"), fetch("/api/account/board")]);
  const ar = await arRes.json();
  const b = await bRes.json();
  if (!arRes.ok) throw new Error(ar.error || arRes.status);
  if (!bRes.ok) throw new Error(b.error || bRes.status);
  const F = {}; ar.fields.forEach((f, i) => F[f] = i);
  const rows = ar.rows.map(r => ({ st: r[F.Status], amount: r[F.Amount], days: r[F.Days], over: r[F.Over] === "1", tax: r[F.TaxInvoiceDate] || "" }));
  const month = (ar.asof || "").slice(0, 7);
  const open = rows.filter(x => x.st !== "PAID");
  const over = open.filter(x => x.over);   /* ตามเครดิตเทอมของลูกค้า (v_Ac_OpenInvoice) เหมือนหน้าทวงหนี้ */
  const paid = rows.filter(x => x.st === "PAID");
  const paidMonth = paid.filter(x => x.tax.slice(0, 7) === month);
  const sum = list => list.reduce((a, x) => a + x.amount, 0);
  $("asof").textContent = "ลูกหนี้ ณ " + (ar.asof || "");
  b.jobs.forEach(x => { x.band = x.gpPct == null ? "" : x.gpPct < 0 ? "LOSS" : x.gpPct < 30 ? "LOW" : "OK"; });
  const BAND = { OK: ["GP 30% ขึ้นไป", "success"], LOW: ["GP ต่ำกว่า 30%", "warning"], LOSS: ["ขาดทุน", "danger"] };
  ListView($("jobList"), {
    search: { ph: "QN ลูกค้า", keys: ["no", "cust", "type"] },
    selects: [{ k: "type", label: "ธุรกิจ", all: "ทุกประเภท" }],
    chips: { k: "band", label: "กำไร", tones: BAND },
    kpis: [
      { l: "ค้างชำระ", tone: "warning", v: () => sum(open), money: true, s: () => open.length + " ใบ" },
      { l: "เกินกำหนด", tone: "danger", v: () => sum(over), money: true, s: () => over.length + " ใบ" },
      { l: "รับเดือนนี้", tone: "success", v: () => sum(paidMonth), money: true, s: () => paidMonth.length + " ใบ · ทั้งก้อน " + money(sum(paid)) },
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
