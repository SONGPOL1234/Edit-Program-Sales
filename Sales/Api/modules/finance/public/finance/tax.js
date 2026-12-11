(async function () {
"use strict";
const $ = id => document.getElementById(id);
const s = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
const r2 = v => Math.round(v * 100) / 100;
const year = x => { x.year = String(x.month).slice(0, 4); return x; };
ListView.tabs("tabs");
try {
  if (window.authReady) await authReady;
  const r = await fetch("/api/account/tax");
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || r.status);
  d.rows.forEach(x => { year(x); x.total = r2(x.amount + x.vat); });
  d.input.forEach(year);
  d.wht.forEach(year);
  $("asof").textContent = "จากเอกสารในโปรแกรมเดิม · อัตรามาตรฐาน " + d.vatRate + "%";

  ListView($("outList"), {
    selects: [{ k: "year", label: "ปี", all: "ทุกปี" }],
    kpis: [
      { l: "ฐานภาษีขาย", tone: "brand", v: s("amount"), money: true, s: rs => rs.length + " เดือน" },
      { l: "ภาษีขาย", tone: "warning", v: s("vat"), money: true, s: rs => s("n")(rs) + " ใบ RV" },
      { l: "ลดหนี้", tone: "danger", v: s("cn"), money: true },
    ],
    cols: [{ k: "month", t: "เดือน", type: "key" }, { k: "n", t: "จำนวน RV", type: "num" },
      { k: "cal", t: "สอบเทียบ", type: "money" }, { k: "prd", t: "สินค้า", type: "money" }, { k: "trn", t: "อบรม", type: "money" },
      { k: "cn", t: "ลดหนี้", type: "money" },
      { k: "amount", t: "ฐานภาษี", type: "money" }, { k: "vat", t: "ภาษีขาย", type: "money" }, { k: "total", t: "รวมภาษี", type: "money" }],
    title: "ภาษีขายรายเดือน", unit: "เดือน", sum: "vat", sumText: "ภาษีขาย", csvName: "Output_VAT", sort: { k: "month", desc: true },
    empty: "ยังไม่มีใบกำกับภาษี", rows: d.rows,
  });

  ListView($("inList"), {
    selects: [{ k: "year", label: "ปี", all: "ทุกปี" }],
    kpis: [
      { l: "ฐานภาษีซื้อ", tone: "brand", v: s("base"), money: true, s: rs => rs.length + " เดือน" },
      { l: "ภาษีซื้อ", tone: "teal", v: s("vat"), money: true, s: rs => s("n")(rs) + " เอกสาร" },
    ],
    cols: [{ k: "month", t: "เดือน", type: "key" }, { k: "n", t: "เอกสาร", type: "num" },
      { k: "ap", t: "ตั้งหนี้ (AP)", type: "money" }, { k: "ei", t: "ค่าใช้จ่าย (EI)", type: "money" },
      { k: "exp", t: "สมุดรายจ่าย", type: "money" }, { k: "po", t: "ใบรับของ", type: "money" },
      { k: "base", t: "ฐานภาษี", type: "money" }, { k: "vat", t: "ภาษีซื้อ", type: "money" }],
    title: "ภาษีซื้อรายเดือน (ช่องแหล่งที่มาเป็นยอดภาษี)", unit: "เดือน", sum: "vat", sumText: "ภาษีซื้อ", csvName: "Input_VAT",
    sort: { k: "month", desc: true }, empty: "ยังไม่มีภาษีซื้อ", rows: d.input,
  });

  const months = new Map();
  const at = m => months.get(m) || months.set(m, year({ month: m, out: 0, inp: 0 })).get(m);
  d.rows.forEach(x => { at(x.month).out = r2(at(x.month).out + x.vat); });
  d.input.forEach(x => { at(x.month).inp = r2(at(x.month).inp + x.vat); });
  const pp = [...months.values()].map(x => ({ ...x, net: r2(x.out - x.inp) }));
  ListView($("ppList"), {
    selects: [{ k: "year", label: "ปี", all: "ทุกปี" }],
    kpis: [
      { l: "ภาษีขาย", tone: "warning", v: s("out"), money: true },
      { l: "ภาษีซื้อ", tone: "teal", v: s("inp"), money: true },
      { l: "สุทธิ", tone: "brand", v: s("net"), money: true, s: rs => rs.filter(x => x.net > 0).length + " เดือนต้องชำระ" },
    ],
    cols: [{ k: "month", t: "เดือน", type: "key" }, { k: "out", t: "ภาษีขาย", type: "money" }, { k: "inp", t: "ภาษีซื้อ", type: "money" },
      { k: "net", t: "ชำระ (เครดิต)", type: "money", html: x => `<span class="${x.net > 0 ? "" : "age"}">${ListView.money(x.net)}</span>` }],
    title: "ภ.พ.30 รายเดือน", unit: "เดือน", sum: "net", sumText: "สุทธิ", csvName: "PP30", sort: { k: "month", desc: true },
    empty: "ยังไม่มีข้อมูลภาษี", rows: pp,
  });

  const FORM = { "ภ.ง.ด.3": ["ภ.ง.ด.3", "info"], "ภ.ง.ด.53": ["ภ.ง.ด.53", "violet"] };
  d.wht.forEach(x => { x.formName = x.formName || ("แบบ " + (x.form == null ? "?" : x.form)); });
  ListView($("whtList"), {
    selects: [{ k: "year", label: "ปี", all: "ทุกปี" }],
    chips: { k: "formName", label: "แบบ", tones: FORM },
    kpis: [
      { l: "เงินได้ที่จ่าย", tone: "brand", v: s("base"), money: true },
      { l: "ภาษีที่หัก", tone: "warning", v: s("tax"), money: true, s: rs => s("n")(rs) + " ฉบับ" },
      { l: "ภ.ง.ด.3", tone: "info", f: x => x.formName === "ภ.ง.ด.3", v: s("tax"), money: true },
      { l: "ภ.ง.ด.53", tone: "violet", f: x => x.formName === "ภ.ง.ด.53", v: s("tax"), money: true },
    ],
    cols: [{ k: "month", t: "เดือน", type: "key" }, { k: "formName", t: "แบบ", type: "badge", tones: FORM }, { k: "n", t: "ฉบับ", type: "num" },
      { k: "base", t: "เงินได้", type: "money" }, { k: "tax", t: "ภาษีที่หัก", type: "money" }],
    title: "หัก ณ ที่จ่ายรายเดือน", unit: "แถว", sum: "tax", sumText: "ภาษีที่หัก", csvName: "WHT", sort: { k: "month", desc: true },
    empty: "ยังไม่มีหนังสือรับรองหัก ณ ที่จ่าย", rows: d.wht,
  });
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
