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

  /* ภ.พ.30 จากเซิร์ฟเวอร์ : ไม่นับภาษีซื้อที่ใช้สิทธิ์ไม่ได้ และคิดเครดิตยกไป */
  const ppYear = new Date().getFullYear();
  const ppLv = ListView($("ppList"), {
    head: `<div><label>ปี</label><select id="ppYear">${[0, 1, 2, 3].map(i => `<option>${ppYear - i}</option>`).join("")}</select></div>`,
    kpis: [
      { l: "ภาษีขาย", tone: "warning", v: s("outVat"), money: true },
      { l: "ภาษีซื้อที่ใช้สิทธิ์ได้", tone: "teal", v: s("inVat"), money: true },
      { l: "ภาษีซื้อที่ไม่นับ", tone: "danger", f: x => x.blockedVat > 0, v: s("blockedVat"), money: true, s: rs => s("blockedN")(rs) + " ใบ" },
      { l: "ต้องชำระ", tone: "brand", v: s("pay"), money: true, s: rs => rs.filter(x => x.pay > 0).length + " เดือน" },
    ],
    cols: [{ k: "month", t: "เดือน", type: "key" }, { k: "outBase", t: "ฐานภาษีขาย", type: "money" }, { k: "outVat", t: "ภาษีขาย", type: "money" },
      { k: "inBase", t: "ฐานภาษีซื้อ", type: "money" }, { k: "inVat", t: "ภาษีซื้อใช้สิทธิ์", type: "money" }, { k: "blockedVat", t: "ไม่นับ", type: "money" },
      { k: "carryIn", t: "เครดิตยกมา", type: "money" }, { k: "pay", t: "ต้องชำระ", type: "money" }, { k: "carryOut", t: "เครดิตยกไป", type: "money" }],
    title: "ภ.พ.30 รายเดือน", unit: "เดือน", sum: "pay", sumText: "ต้องชำระ", csvName: "PP30", sort: { k: "month" },
    empty: "ยังไม่มีข้อมูลภาษี",
  });
  const loadPp = async () => {
    const r = await fetch("/api/account/tax/pp30?year=" + $("ppYear").value);
    const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status);
    ppLv.set(j.months.filter(x => x.outVat || x.inVat || x.carryIn || x.blockedVat));
  };
  $("ppYear").onchange = () => loadPp().catch(e => alert(e.message));
  await loadPp();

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

/* ---------- ตรวจภาษีซื้อ / รายงานและไฟล์ยื่น / ทะเบียนผู้ขาย (Account_Tools.sql) ---------- */
(async function () {
"use strict";
const $ = id => document.getElementById(id);
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
const s = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
if (window.authReady) await authReady;
const QS = new URLSearchParams(location.search), QM = /^\d{4}-\d{2}$/.test(QS.get("month") || "") ? QS.get("month") : null;
const ISSUE = { DUP: ["ซ้ำ", "danger"], OLD: ["เกิน 6 เดือน", "danger"], NO_TAXID: ["ไม่มีเลขผู้เสียภาษี", "warning"], BAD_TAXID: ["เลขผู้เสียภาษีผิด", "warning"],
  NO_INVNO: ["ไม่มีเลขใบกำกับ", "amber"], RATE: ["อัตราไม่ใช่ 7%", "amber"] };
const issueLv = ListView($("issueList"), {
  search: { ph: "ผู้ขาย เลขเอกสาร เลขใบกำกับ", keys: ["party", "no", "ref", "taxId"] },
  selects: [{ k: "month", label: "เดือน", all: "ทุกเดือน", value: QM || undefined }, { k: "src", label: "ที่มา", all: "ทุกแหล่ง" }],
  chips: { k: "issue", label: "ปัญหา", tones: ISSUE },
  kpis: [
    { l: "ใช้สิทธิ์ไม่ได้", tone: "danger", f: x => x.blocking, v: s("vat"), money: true, s: rs => rs.length + " ใบ" },
    { l: "คำเตือน", tone: "warning", f: x => !x.blocking, v: rs => rs.length, s: () => "ใบ" },
  ],
  cols: [{ k: "month", t: "เดือน", type: "key" }, { k: "issue", t: "ปัญหา", type: "badge", tones: ISSUE }, { k: "src", t: "ที่มา" }, { k: "no", t: "เอกสาร" },
    { k: "date", t: "วันที่", type: "date" }, { k: "party", t: "ผู้ขาย", wrap: true }, { k: "taxId", t: "เลขผู้เสียภาษี" }, { k: "ref", t: "ใบกำกับผู้ขาย" },
    { k: "refDate", t: "วันที่ใบกำกับ", type: "date" }, { k: "base", t: "ฐาน", type: "money" }, { k: "vat", t: "ภาษี", type: "money" }],
  title: "ภาษีซื้อที่ต้องตรวจ", unit: "ใบ", sum: "vat", sumText: "ภาษี", csvName: "VAT_Issues", sort: { k: "month", desc: true },
  empty: "ไม่พบปัญหาภาษีซื้อ",
  onRow: x => { if (x.issue === "NO_TAXID" || x.issue === "BAD_TAXID") openParty({ name: x.party, taxId: x.taxId }); },
});
const loadIssues = async () => issueLv.set((await api("/api/account/tax/issues")).rows);

/* รายงานรายใบและไฟล์ยื่น */
const m0 = new Date(); m0.setDate(1); m0.setMonth(m0.getMonth() - 1);
$("fMonth").value = QM || m0.toISOString().slice(0, 7);
const lineLv = ListView($("lineList"), {
  search: { ph: "ชื่อ เลขที่ เลขผู้เสียภาษี", keys: ["party", "no", "ref", "taxId"] },
  chips: { k: "side", label: "ด้าน", tones: { OUT: ["ภาษีขาย", "warning"], IN: ["ภาษีซื้อ", "teal"] } },
  kpis: [
    { l: "ภาษีขาย", tone: "warning", f: x => x.side === "OUT", v: s("vat"), money: true, s: rs => rs.length + " ใบ" },
    { l: "ภาษีซื้อ", tone: "teal", f: x => x.side === "IN", v: s("vat"), money: true, s: rs => rs.length + " ใบ" },
  ],
  cols: [{ k: "side", t: "ด้าน", type: "badge", tones: { OUT: ["ขาย", "warning"], IN: ["ซื้อ", "teal"] } }, { k: "src", t: "ที่มา" }, { k: "no", t: "เลขที่", type: "key" },
    { k: "date", t: "วันที่", type: "date" }, { k: "party", t: "ชื่อ", wrap: true }, { k: "taxId", t: "เลขผู้เสียภาษี" }, { k: "branch", t: "สาขา" },
    { k: "ref", t: "ใบกำกับผู้ขาย" }, { k: "refDate", t: "วันที่ใบกำกับ", type: "date" }, { k: "base", t: "มูลค่า", type: "money" }, { k: "vat", t: "ภาษี", type: "money" }],
  title: "ภาษีรายใบ", unit: "ใบ", sum: "vat", sumText: "ภาษี", csvName: "VAT_Lines", sort: { k: "date" }, empty: "ไม่มีเอกสารภาษีในเดือนนี้",
});
function links() {
  const m = $("fMonth").value, b = "/api/account/tax/";
  $("fOut").href = b + "vat-report?side=OUT&month=" + m; $("fIn").href = b + "vat-report?side=IN&month=" + m;
  $("f3").href = b + "wht-file?form=3&month=" + m; $("f53").href = b + "wht-file?form=53&month=" + m;
  $("f3c").href = b + "wht-file?fmt=csv&form=3&month=" + m; $("f53c").href = b + "wht-file?fmt=csv&form=53&month=" + m;
}
const loadLines = async () => { links(); if ($("fMonth").value) lineLv.set((await api("/api/account/tax/vat-lines?month=" + $("fMonth").value)).rows); };
$("fMonth").onchange = () => loadLines().catch(e => alert(e.message));

/* ทะเบียนผู้ขาย */
const dParty = ListView.dialog("dParty");
const partyLv = ListView($("partyList"), {
  search: { ph: "ชื่อ เลขผู้เสียภาษี เลขบัญชี", keys: ["name", "taxId", "acct"] },
  chips: { k: "st", label: "สถานะ", tones: { MISSING: ["ยังไม่มีข้อมูล", "warning"], OK: ["มีข้อมูลแล้ว", "success"] } },
  kpis: [{ l: "ยังไม่มีเลขภาษีที่ถูกต้อง", tone: "warning", f: x => x.st === "MISSING", v: rs => rs.length, s: () => "ราย" },
    { l: "บันทึกแล้ว", tone: "success", f: x => x.st === "OK", v: rs => rs.length, s: () => "ราย" }],
  cols: [{ k: "st", t: "สถานะ", type: "badge", tones: { MISSING: ["ยังไม่มีข้อมูล", "warning"], OK: ["มีข้อมูลแล้ว", "success"] } },
    { k: "name", t: "ชื่อ", wrap: true }, { k: "taxId", t: "เลขผู้เสียภาษี" }, { k: "branch", t: "สาขา" }, { k: "bank", t: "ธนาคาร" }, { k: "acct", t: "เลขบัญชี" },
    { k: "acctName", t: "ชื่อบัญชี" }, { k: "email", t: "อีเมล" }, { k: "issueN", t: "ใบที่ติด", type: "num" }],
  title: "ทะเบียนผู้ขาย / คู่ค้า", unit: "ราย", csvName: "Party_Info", sort: { k: "name" }, empty: "ยังไม่มีข้อมูล",
  actions: [{ t: "+ เพิ่มผู้ขาย", cls: "primary", on: () => openParty({}) }],
  onRow: x => openParty(x),
});
async function loadParties() {
  const d = await api("/api/account/tax/parties");
  const rows = d.rows.map(x => ({ ...x, st: "OK", issueN: 0 }));
  for (const m of d.missing) {
    const x = rows.find(r => r.name === m.name);
    if (x) { x.issueN += m.n; continue; }
    rows.push({ name: m.name, st: "MISSING", issueN: m.n });
  }
  partyLv.set(rows);
}
function taxOk(t) { t = String(t || "").replace(/\D/g, ""); if (t.length !== 13) return false; let n = 0; for (let i = 0; i < 12; i++) n += +t[i] * (13 - i); return (11 - n % 11) % 10 === +t[12]; }
function chk() { const t = $("pTax").value.replace(/\D/g, ""); $("pChk").textContent = !t ? "" : taxOk(t) ? "เลขผู้เสียภาษีผ่านหลักตรวจสอบ" : "เลขผู้เสียภาษีไม่ผ่านหลักตรวจสอบ (ต้อง 13 หลัก)"; }
$("pTax").addEventListener("input", chk);
function openParty(x) {
  $("pName").value = x.name || ""; $("pName").disabled = !!(x.name && x.st === "OK");
  $("pTax").value = x.taxId || ""; $("pBranch").value = x.branch || "00000"; $("pBank").value = x.bank || ""; $("pAcct").value = x.acct || "";
  $("pAcctName").value = x.acctName || ""; $("pEmail").value = x.email || ""; $("pDel").hidden = x.st !== "OK"; chk(); dParty.open();
}
const partyBody = () => ({ name: $("pName").value, taxId: $("pTax").value, branch: $("pBranch").value, bank: $("pBank").value, acct: $("pAcct").value, acctName: $("pAcctName").value, email: $("pEmail").value });
$("pSave").onclick = async () => { try { await api("/api/account/tax/parties", partyBody()); dParty.close(); await Promise.all([loadParties(), loadIssues()]); } catch (e) { dParty.err(e.message); } };
$("pDel").onclick = async () => { if (!confirm("ลบข้อมูลผู้ขายนี้?")) return; try { await api("/api/account/tax/parties", { name: $("pName").value, remove: true }); dParty.close(); await loadParties(); } catch (e) { dParty.err(e.message); } };

try {
  await Promise.all([loadIssues(), loadLines(), loadParties()]);
  /* tax.html?party=ชื่อ#parties : เปิดฟอร์มเพิ่มผู้ขายจากช่องเลือกผู้ขายของหน้าอื่น */
  if (QS.get("party")) openParty(partyLv.all().find(x => x.name === QS.get("party") && x.st === "OK") || { name: QS.get("party") });
}
catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
