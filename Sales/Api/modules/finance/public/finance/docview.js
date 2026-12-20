/* หน้ารายการเอกสารบัญชี (ขั้น C) : ใบแจ้งหนี้ ใบกำกับ/ใบเสร็จ วางบิล ลดหนี้ ตั้งหนี้ ใบสำคัญจ่าย 50 ทวิ
   อ่านจาก /api/account/doc/:kind (เอกสารในโปรแกรมเดิม อ่านอย่างเดียว + เอกสารที่ระบบนี้ออก จาก books.js ; สร้าง/แก้ใน docedit.js)  ช่วงวันที่โหลดจากเซิร์ฟเวอร์ ช่องค้นหาเลขที่ค้นทุกช่วงวัน
   ใช้ : <div id="list"></div> แล้ว DocView(document.getElementById("list"), "iv", { actions, onLoaded })
         หน้าต่างรายละเอียดใช้ร่วมกัน (#docDlg สร้างให้เอง)  คลิกเอกสารที่เกี่ยวข้องเปิดต่อในหน้าต่างเดิม
         เปิดใบเดียวจากลิงก์ : หน้า.html?no=IV00001/26   */
(function () {
"use strict";
const esc = ListView.esc, money = ListView.money, fdate = ListView.date;
const iso = d => d.toISOString().slice(0, 10);
const ago = k => iso(new Date(Date.now() - k * 864e5));
const sum = k => rs => rs.reduce((a, x) => a + (+x[k] || 0), 0);
const by = (k, v) => rs => rs.filter(x => x[k] === v);

const ST_IV = { OPEN: ["ค้างรับ", "info"], BILLED: ["วางบิลแล้ว", "teal"], OVER: ["เกินกำหนด", "danger"], PAID: ["รับเงินแล้ว", "success"], DRAFT: ["ร่าง", "warning"], VOID: ["ยกเลิก", "neutral"] };
const ST_RV = { PAID: ["รับเงินแล้ว", "success"], UNPAID: ["ยังไม่รับเงิน", "warning"], CANCEL: ["ยกเลิก", "neutral"], DRAFT: ["ร่าง", "warning"] };
const ST_AP = { OPEN: ["ค้างจ่าย", "info"], OVER: ["เกินกำหนด", "danger"], PAID: ["จ่ายแล้ว", "success"], DRAFT: ["ร่าง", "warning"], VOID: ["ยกเลิก", "neutral"] };
const ST_WH = { OK: ["ใช้งาน", "success"], VOID: ["ยกเลิก", "neutral"] };
const SRC_WH = { CALLAB: ["โปรแกรมเดิม", "neutral"], SALES: ["ระบบนี้", "indigo"] };
const REF = { INV: ["ใบแจ้งหนี้", "info"], RV: ["ใบกำกับ/ใบเสร็จ", "violet"], BILL: ["ใบวางบิล", "teal"] };
const NAME = { iv: "ใบแจ้งหนี้", rv: "ใบกำกับภาษี/ใบเสร็จ", bl: "ใบวางบิล", ct: "ใบลดหนี้", ap: "ตั้งเจ้าหนี้", pm: "ใบสำคัญจ่าย", wh: "หนังสือรับรองหัก ณ ที่จ่าย" };
const PAGE = { iv: "invoice.html", rv: "receipt.html", bl: "bill.html", ct: "creditnote.html", ap: "ap.html#ap", pm: "ap.html#pm", wh: "wht.html" };
const PAYMODE = { 1: "หัก ณ ที่จ่าย", 2: "ออกให้ตลอดไป", 3: "ออกให้ครั้งเดียว", 4: "อื่น ๆ" };
const cust = { k: "cid", t: "ลูกค้า", type: "cust", name: "cust" };
const supp = { k: "sid", t: "ผู้ขาย", type: "cust", name: "supp" };

/* ---------- รายการแต่ละชนิด ---------- */
const LIST = {
  iv: {
    ph: "เลข IV / ลูกค้า / PO / QN", chips: { k: "status", label: "สถานะ", tones: ST_IV },
    selects: [{ k: "sale", label: "Sale", all: "ทุกคน" }],
    kpis: [
      { l: "ยอดรวมในใบ", tone: "brand", v: sum("grand"), money: true, s: rs => rs.length + " ใบ" },
      { l: "ค้างรับ", tone: "info", f: x => x.status !== "PAID", v: sum("grand"), money: true, s: rs => rs.filter(x => x.status !== "PAID").length + " ใบ" },
      { l: "เกินกำหนด", tone: "danger", f: x => x.status === "OVER", v: sum("grand"), money: true, s: rs => by("status", "OVER")(rs).length + " ใบ" },
      { l: "รับเงินแล้ว", tone: "success", f: x => x.status === "PAID", v: sum("grand"), money: true },
    ],
    cols: [{ k: "no", t: "เลขที่", type: "key" }, { k: "date", t: "วันที่", type: "date" }, cust, { k: "subject", t: "เรื่อง" },
      { k: "net", t: "ก่อน VAT", type: "money" }, { k: "vat", t: "VAT", type: "money" }, { k: "grand", t: "รวม", type: "money" },
      { k: "cn", t: "ลดหนี้", type: "money" }, { k: "due", t: "ครบกำหนด", type: "date" }, { k: "status", t: "สถานะ", type: "badge", tones: ST_IV },
      { k: "rv", t: "RV" }, { k: "po", t: "PO ลูกค้า" }, { k: "qn", t: "QN" }, { k: "sale", t: "Sale" }],
    sum: "grand",
  },
  rv: {
    ph: "เลข RV / IV / ลูกค้า", chips: { k: "status", label: "สถานะ", tones: ST_RV, off: ["CANCEL"] },
    selects: [{ k: "payName", label: "รับเงินโดย", all: "ทุกวิธี" }, { k: "sale", label: "Sale", all: "ทุกคน" }],
    kpis: [
      { l: "ยอดรับ (ไม่รวมยกเลิก)", tone: "brand", f: x => x.status !== "CANCEL", v: sum("grand"), money: true, s: rs => rs.filter(x => x.status !== "CANCEL").length + " ใบ" },
      { l: "ภาษีขาย", tone: "warning", f: x => x.status !== "CANCEL", v: sum("vat"), money: true },
      { l: "ลูกค้าหัก ณ ที่จ่าย", tone: "teal", f: x => x.status !== "CANCEL" && x.wht > 0, v: sum("wht"), money: true },
      { l: "ยกเลิก", tone: "neutral", f: x => x.status === "CANCEL", v: rs => by("status", "CANCEL")(rs).length },
    ],
    cols: [{ k: "no", t: "เลขที่", type: "key" }, { k: "date", t: "วันที่", type: "date" }, cust, { k: "ref", t: "อ้าง IV" },
      { k: "net", t: "ก่อน VAT", type: "money" }, { k: "vat", t: "VAT", type: "money" }, { k: "wht", t: "หัก ณ ที่จ่าย", type: "money" },
      { k: "grand", t: "รับสุทธิ", type: "money" }, { k: "payName", t: "รับโดย" }, { k: "bank", t: "ธนาคาร" },
      { k: "status", t: "สถานะ", type: "badge", tones: ST_RV }, { k: "sign", t: "ผู้อนุมัติ" }],
    sum: "grand", rowClass: x => x.status === "CANCEL" ? "void" : "",
  },
  bl: {
    ph: "เลข BL / IV / ลูกค้า",
    selects: [{ k: "by", label: "ผู้วางบิล", all: "ทุกคน" }],
    kpis: [
      { l: "ยอดวางบิล", tone: "brand", v: sum("grand"), money: true, s: rs => rs.length + " ใบ" },
      { l: "ใบแจ้งหนี้ในบิล", tone: "teal", v: sum("lines"), s: () => "ใบ" },
    ],
    cols: [{ k: "no", t: "เลขที่", type: "key" }, { k: "date", t: "วันที่ใบ", type: "date" }, { k: "billDate", t: "วันวางบิล", type: "date" }, cust,
      { k: "ref", t: "ใบแจ้งหนี้" }, { k: "lines", t: "จำนวน IV", type: "num" }, { k: "vat", t: "VAT", type: "money" },
      { k: "grand", t: "รวม", type: "money" }, { k: "by", t: "ผู้วางบิล" }],
    sum: "grand",
  },
  ct: {
    ph: "เลข CT / เอกสารที่อ้าง / ลูกค้า", chips: { k: "refKind", label: "อ้าง", tones: REF },
    kpis: [
      { l: "ยอดที่ลด (ก่อน VAT)", tone: "danger", v: sum("diff"), money: true, s: rs => rs.length + " ใบ" },
      { l: "ภาษีที่ลด", tone: "warning", v: sum("vat"), money: true },
    ],
    cols: [{ k: "no", t: "เลขที่", type: "key" }, { k: "date", t: "วันที่", type: "date" }, cust, { k: "refKind", t: "อ้าง", type: "badge", tones: REF },
      { k: "ref", t: "เลขที่อ้าง" }, { k: "refTotal", t: "ยอดเดิม", type: "money" }, { k: "newTotal", t: "ยอดใหม่", type: "money" },
      { k: "diff", t: "ลด", type: "money" }, { k: "vat", t: "VAT", type: "money" }, { k: "grand", t: "รวม", type: "money" }, { k: "approvedBy", t: "ผู้อนุมัติ" }],
    sum: "diff",
  },
  ap: {
    ph: "เลข AP / ผู้ขาย / ใบกำกับ / PO", chips: { k: "status", label: "สถานะ", tones: ST_AP },
    selects: [{ k: "expCode", label: "รหัสค่าใช้จ่าย", all: "ทุกรหัส" }],
    kpis: [
      { l: "ยอดตั้งหนี้", tone: "brand", v: sum("grand"), money: true, s: rs => rs.length + " ใบ" },
      { l: "ค้างจ่าย", tone: "info", f: x => x.status !== "PAID", v: sum("grand"), money: true },
      { l: "เกินกำหนด", tone: "danger", f: x => x.status === "OVER", v: sum("grand"), money: true, s: rs => by("status", "OVER")(rs).length + " ใบ" },
      { l: "ภาษีซื้อ", tone: "teal", v: sum("vat"), money: true },
    ],
    cols: [{ k: "no", t: "เลขที่", type: "key" }, { k: "date", t: "วันที่", type: "date" }, supp, { k: "supInv", t: "ใบกำกับผู้ขาย" }, { k: "po", t: "PO" },
      { k: "expCode", t: "รหัส", title: "รหัสค่าใช้จ่าย" }, { k: "net", t: "ก่อน VAT", type: "money" }, { k: "vat", t: "VAT", type: "money" },
      { k: "wht", t: "หัก ณ ที่จ่าย", type: "money" }, { k: "grand", t: "ยอดจ่าย", type: "money" }, { k: "due", t: "ครบกำหนด", type: "date" },
      { k: "status", t: "สถานะ", type: "badge", tones: ST_AP }, { k: "pm", t: "PM" }],
    sum: "grand",
  },
  pm: {
    ph: "เลข PM / ผู้ขาย / รายการ",
    selects: [{ k: "payName", label: "จ่ายโดย", all: "ทุกวิธี" }, { k: "expCode", label: "รหัสค่าใช้จ่าย", all: "ทุกรหัส" }],
    kpis: [
      { l: "ยอดจ่าย", tone: "brand", v: sum("grand"), money: true, s: rs => rs.length + " ใบ" },
      { l: "หัก ณ ที่จ่าย", tone: "warning", v: sum("wht"), money: true },
    ],
    cols: [{ k: "no", t: "เลขที่", type: "key" }, { k: "date", t: "วันที่", type: "date" }, supp, { k: "subject", t: "รายการ" },
      { k: "lines", t: "บรรทัด", type: "num" }, { k: "total", t: "ก่อน VAT", type: "money" }, { k: "wht", t: "หัก ณ ที่จ่าย", type: "money" },
      { k: "grand", t: "ยอดจ่าย", type: "money" }, { k: "payName", t: "จ่ายโดย" }, { k: "bank", t: "ธนาคาร" }, { k: "chequeNo", t: "เลขเช็ค/บัญชี" }],
    sum: "grand",
  },
  wh: {
    ph: "เลข WH / ผู้ถูกหัก / เลขผู้เสียภาษี", chips: { k: "formName", label: "แบบ", tones: { "ภ.ง.ด.3": ["ภ.ง.ด.3", "info"], "ภ.ง.ด.53": ["ภ.ง.ด.53", "violet"] } },
    selects: [{ k: "src", label: "ออกโดย", all: "ทุกแหล่ง", text: v => (SRC_WH[v] || [v])[0] }, { k: "income", label: "ประเภทเงินได้", all: "ทุกประเภท" }],
    kpis: [
      { l: "เงินได้ที่จ่าย", tone: "brand", f: x => x.status === "OK", v: sum("base"), money: true, s: rs => rs.filter(x => x.status === "OK").length + " ฉบับ" },
      { l: "ภาษีที่หัก", tone: "warning", f: x => x.status === "OK", v: sum("tax"), money: true },
      { l: "ภ.ง.ด.3", tone: "info", f: x => x.status === "OK" && x.form === 4, v: sum("tax"), money: true },
      { l: "ภ.ง.ด.53", tone: "violet", f: x => x.status === "OK" && x.form === 7, v: sum("tax"), money: true },
    ],
    cols: [{ k: "no", t: "เลขที่", type: "key" }, { k: "date", t: "วันที่", type: "date" }, { k: "payee", t: "ผู้ถูกหักภาษี" }, { k: "taxNo", t: "เลขผู้เสียภาษี" },
      { k: "formName", t: "แบบ" }, { k: "income", t: "ประเภทเงินได้" }, { k: "base", t: "เงินได้", type: "money" }, { k: "pct", t: "%", type: "num" },
      { k: "tax", t: "ภาษีที่หัก", type: "money" }, { k: "src", t: "ออกโดย", type: "badge", tones: SRC_WH }, { k: "status", t: "สถานะ", type: "badge", tones: ST_WH },
      { k: "doc", t: "อ้างอิง" }],
    sum: "tax", rowClass: x => x.status === "VOID" ? "void" : "",
  },
};

/* ---------- รายละเอียด : [ชื่อ, คีย์, ชนิด] ---------- */
const F = {
  iv: [["ลูกค้า", h => [h.cid, h.cust].filter(Boolean).join(" ")], ["Sale", "sale"], ["เรื่อง", "subject"], ["วันที่", "date", "date"],
    ["ครบกำหนด", "due", "date"], ["เงื่อนไขชำระ", "payTerm"], ["QN", "qn"], ["RN (รับเครื่อง)", "rn"], ["PO ลูกค้า", "po"],
    ["ยอดรวม", "total", "money"], ["ส่วนลดท้ายใบ", "discount", "money"], ["ก่อน VAT", "net", "money"], ["VAT", h => h.vatPct != null ? money(h.vat) + " (" + h.vatPct + "%)" : money(h.vat)],
    ["รวมในใบ", "grand", "money"], ["ลูกค้าหัก ณ ที่จ่าย", h => h.whtPct ? h.whtPct + "%" : ""], ["จ่ายเงินแล้ว (ติ๊กในโปรแกรมเดิม)", "paid", "bool"],
    ["วางบิลแล้ว", h => h.billed ? "ใช่" + (h.billedDate ? " " + fdate(h.billedDate) : "") : ""], ["ผู้รับ / ผู้ส่ง", h => [h.receiver, h.deliverer].filter(Boolean).join(" / ")],
    ["หมายเหตุ", h => [h.comments, h.note].filter(Boolean).join(" · ")]],
  rv: [["ลูกค้า", h => [h.cid, h.cust].filter(Boolean).join(" ")], ["Sale", "sale"], ["เรื่อง", "subject"], ["วันที่", "date", "date"], ["อ้าง", "ref"],
    ["สถานะ", h => h.cancelled ? "ยกเลิก" : h.paid ? "รับเงินแล้ว" : "ยังไม่รับเงิน"],
    ["ยอดรวม", "total", "money"], ["ส่วนลด", "discount", "money"], ["ก่อน VAT", "net", "money"], ["VAT", "vat", "money"],
    ["หัก ณ ที่จ่าย", h => h.whtPct ? money(h.wht) + " (" + h.whtPct + "%)" : money(h.wht)], ["รับสุทธิ", "grand", "money"],
    ["รับโดย", "payName"], ["ธนาคาร / สาขา", h => [h.bank, h.branch].filter(Boolean).join(" / ")], ["เลขเช็ค / บัญชี", "chequeNo"],
    ["วันที่เช็ค / โอน", "chequeDate", "date"], ["จำนวนเงินที่รับ", "paidAmount", "money"], ["ผู้อนุมัติ", "sign"], ["หมายเหตุ", "note"]],
  bl: [["ลูกค้า", h => [h.cid, h.cust].filter(Boolean).join(" ")], ["วันที่ใบ", "date", "date"], ["วันวางบิล", "billDate", "date"], ["ผู้วางบิล", "by"],
    ["ยอดรวม", "total", "money"], ["ส่วนลด", "discount", "money"], ["VAT", "vat", "money"], ["รวม", "grand", "money"], ["หมายเหตุ", "note"]],
  ct: [["ลูกค้า", h => [h.cid, h.cust].filter(Boolean).join(" ")], ["เรื่อง", "subject"], ["วันที่", "date", "date"],
    ["อ้าง", h => (REF[h.refKind] || [h.refKind || ""])[0] + " " + (h.ref || "")], ["วันที่เอกสารที่อ้าง", "refDate", "date"], ["ผู้อนุมัติ", "approvedBy"],
    ["ยอดเดิม", "refTotal", "money"], ["ยอดใหม่", "newTotal", "money"], ["ลด", "diff", "money"], ["VAT", "vat", "money"], ["รวม", "grand", "money"], ["หมายเหตุ", "note"]],
  ap: [["ผู้ขาย", h => [h.sid, h.supp].filter(Boolean).join(" ")], ["ใบกำกับผู้ขาย", "supInv"], ["PO", "po"], ["วันที่", "date", "date"],
    ["ครบกำหนด", "due", "date"], ["รหัสค่าใช้จ่าย", h => [h.expCode, h.expName].filter(Boolean).join(" ")],
    ["ยอดรวม", "total", "money"], ["ส่วนลด", "discount", "money"], ["VAT", "vat", "money"],
    ["หัก ณ ที่จ่าย", h => h.whtPct ? money(h.wht) + " (" + h.whtPct + "%)" : money(h.wht)], ["ยอดจ่าย", "grand", "money"],
    ["จ่ายแล้ว", h => h.paid ? "ใช่ " + fdate(h.paidDate) : "ยังไม่จ่าย"], ["หมายเหตุ", "remarks"]],
  pm: [["ผู้ขาย", h => [h.sid, h.supp].filter(Boolean).join(" ")], ["รายการ", "subject"], ["วันที่", "date", "date"], ["เงื่อนไข", "payTerm"],
    ["จ่ายโดย", "payName"], ["ธนาคาร / สาขา", h => [h.bank, h.branch].filter(Boolean).join(" / ")], ["เลขเช็ค / บัญชี", "chequeNo"],
    ["วันที่เช็ค / โอน", "chequeDate", "date"], ["ก่อน VAT", "total", "money"], ["ยอดจ่าย", "grand", "money"]],
  wh: [["ผู้ถูกหักภาษี", "payee"], ["เลขผู้เสียภาษี", "taxNo"], ["ที่อยู่", "addr"], ["วันที่จ่าย", "date", "date"], ["แบบ", "formName"],
    ["ประเภทเงินได้", "income"], ["ผู้จ่ายเงิน", h => PAYMODE[h.payMode] || ""], ["เงินได้", "base", "money"], ["อัตรา", h => h.pct != null ? h.pct + "%" : ""],
    ["ภาษีที่หัก", "tax", "money"], ["เล่มที่ / เลขที่", h => [h.book, h.doc].filter(Boolean).join(" / ")],
    ["ออกโดย", h => h.src === "SALES" ? "ระบบนี้" + (h.by ? " (" + h.by + ")" : "") : "โปรแกรมเดิม"],
    ["สถานะ", h => h.status === "VOID" ? "ยกเลิก : " + (h.voidReason || "") : "ใช้งาน"]],
};
const LINES = {
  iv: [["item", "#"], ["desc", "รายการ"], ["manuf", "ผู้ผลิต"], ["model", "รุ่น"], ["unit", "หน่วย"], ["range", "ช่วงวัด"], ["qty", "จำนวน", "num"], ["price", "ราคา/หน่วย", "money"], ["discPct", "ลด %", "num"], ["amount", "รวม", "money"]],
  rv: [["item", "#"], ["desc", "รายการ"], ["manuf", "ผู้ผลิต"], ["model", "รุ่น"], ["qty", "จำนวน", "num"], ["price", "ราคา/หน่วย", "money"], ["discPct", "ลด %", "num"], ["amount", "รวม", "money"]],
  bl: [["item", "#"], ["iv", "ใบแจ้งหนี้"], ["ivDate", "วันที่", "date"], ["desc", "รายการ"], ["total", "ก่อน VAT", "money"], ["grand", "รวม", "money"], ["due", "ครบกำหนด", "date"], ["paid", "จ่ายแล้ว", "bool"]],
  ct: [["item", "#"], ["desc", "รายการ"], ["unit", "หน่วย"], ["qty", "จำนวน", "num"], ["prev", "ราคาเดิม", "money"], ["price", "ราคาใหม่", "money"], ["amount", "รวม", "money"]],
  pm: [["item", "#"], ["po", "PO"], ["inv", "ใบกำกับ"], ["invDate", "วันที่", "date"], ["desc", "รายการ"], ["total", "ก่อน VAT", "money"], ["vat", "VAT", "money"], ["wht", "หัก ณ ที่จ่าย", "money"], ["grand", "รวม", "money"]],
};
const INSTR = [["calId", "Cal ID"], ["cert", "ใบรับรอง"], ["desc", "เครื่องมือ"], ["manuf", "ผู้ผลิต"], ["model", "รุ่น"], ["serial", "S/N"], ["rn", "RN"], ["price", "ราคา", "money"]];

function fmt(v, type) {
  if (type === "money") return v == null ? "" : money(v);
  if (type === "date") return v ? esc(fdate(v)) : "";
  if (type === "num") return v == null ? "" : esc(ListView.num(v));
  if (type === "bool") return v ? "ใช่" : "";
  return esc(v == null ? "" : v);
}
const facts = (h, list) => `<div class="facts">${list.map(([l, k, type]) => {
  const v = typeof k === "function" ? esc(k(h)) : fmt(h[k], type);
  return v === "" || v === "0.00" && type === "money" && !/รวม|ยอด/.test(l) ? "" : `<div><label>${esc(l)}</label><b>${v}</b></div>`;
}).join("")}</div>`;
const table = (cols, rows) => rows.length ? `<div class="gridwrap"><table class="grid"><thead><tr>${cols.map(c =>
  `<th class="${c[2] === "money" || c[2] === "num" ? "r" : ""}">${esc(c[1])}</th>`).join("")}</tr></thead><tbody>${rows.map(r =>
  `<tr>${cols.map(c => `<td class="${c[2] === "money" || c[2] === "num" ? "r" : ""}">${fmt(r[c[0]], c[2])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : "";

/* ---------- หน้าต่างรายละเอียด (ใช้ร่วมทุกชนิด) ---------- */
let dlg = null;
function dialog() {
  if (dlg) return dlg;
  const el = document.createElement("div");
  el.className = "mback"; el.id = "docDlg";
  el.innerHTML = `<div class="mbox"><div class="mhead"><h3 data-t></h3><span data-badge></span><button class="btn x" data-close>✕</button></div>
    <div class="mcont" data-body></div>
    <div class="mfoot"><span class="err" data-err></span><span class="sp"></span><span data-acts></span>
      <button class="btn" data-back style="display:none">← ย้อนกลับ</button><button class="btn" data-print>พิมพ์</button><button class="btn" data-close>ปิด</button></div></div>`;
  (document.querySelector("main") || document.body).appendChild(el);
  dlg = ListView.dialog("docDlg");
  dlg.stack = [];
  el.querySelector("[data-print]").addEventListener("click", () => {
    const cur = dlg.current;
    if (!cur) return;
    if (cur[0] === "iv") window.open("invoice-print.html?no=" + encodeURIComponent(cur[1]), "_blank", "noopener");
    else if (["rv", "bl", "ct", "ap", "pm"].includes(cur[0])) window.open("doc-print.html?kind=" + encodeURIComponent(cur[0]) + "&no=" + encodeURIComponent(cur[1]), "_blank", "noopener");
    else window.print();
  });
  el.querySelector("[data-back]").addEventListener("click", () => { dlg.stack.pop(); const p = dlg.stack.pop(); if (p) show(p[0], p[1]); });
  el.addEventListener("click", e => {
    const a = e.target.closest("[data-open]");
    if (a) { e.preventDefault(); show(a.dataset.kind, a.dataset.open); }
  });
  return dlg;
}
async function show(kind, no, extra) {
  const d = dialog(), el = d.el, q = s => el.querySelector(s);
  if (!el.classList.contains("show")) d.stack = [];
  d.stack.push([kind, no]);
  d.current = [kind, no];
  q("[data-print]").textContent = ["iv", "rv", "bl", "ct", "ap", "pm"].includes(kind) ? "พิมพ์ A4" : "พิมพ์";
  q("[data-back]").style.display = d.stack.length < 2 ? "none" : "";
  q("[data-t]").textContent = NAME[kind] + " " + no;
  q("[data-badge]").innerHTML = "";
  q("[data-acts]").innerHTML = "";
  q("[data-body]").innerHTML = `<p class="note">กำลังโหลด…</p>`;
  d.open();
  try {
    const r = await fetch(`/api/account/doc/${kind}/${encodeURIComponent(no)}`);
    const x = await r.json();
    if (!r.ok) throw new Error(x.error || r.status);
    const h = x.head;
    const st = kind === "iv" ? null : kind === "rv" ? ST_RV[h.cancelled ? "CANCEL" : h.paid ? "PAID" : "UNPAID"]
      : kind === "ap" ? ST_AP[h.paid ? "PAID" : h.due && h.due < iso(new Date()) ? "OVER" : "OPEN"] : kind === "wh" ? ST_WH[h.status] : null;
    const src = h.src === "SALES" ? SRC_WH.SALES : (kind === "wh" ? SRC_WH[h.src] : ["โปรแกรมเดิม · อ่านอย่างเดียว", "neutral"]);
    q("[data-badge]").innerHTML = (st ? `<span class="badge t-${st[1]}">${esc(st[0])}</span> ` : "")
      + (src ? `<span class="badge t-${src[1]}">${esc(src[0])}</span>` : "");
    let html = facts(h, F[kind]);
    if (LINES[kind] && x.lines.length) html += `<h3>รายการ <small>${x.lines.length}</small></h3>` + table(LINES[kind], x.lines);
    if (x.instruments && x.instruments.length) html += `<h3>เครื่องมือในใบ <small>${x.instruments.length}</small></h3>` + table(INSTR, x.instruments);
    if (x.links.length) html += `<h3>เอกสารที่เกี่ยวข้อง</h3><div class="gridwrap"><table class="grid"><thead><tr><th>ชนิด</th><th>เลขที่</th><th>วันที่</th><th class="r">ยอด</th><th>หมายเหตุ</th></tr></thead><tbody>`
      + x.links.map(l => `<tr><td>${esc(NAME[l.kind])}</td><td><a href="${PAGE[l.kind].split("#")[0]}?no=${encodeURIComponent(l.no)}${PAGE[l.kind].includes("#") ? "#" + PAGE[l.kind].split("#")[1] : ""}" data-kind="${l.kind}" data-open="${esc(l.no)}"><b>${esc(l.no)}</b></a></td>`
        + `<td>${esc(fdate(l.date))}</td><td class="r">${money(l.amount)}</td><td>${esc(String(l.note || "").replace(/\d{4}-\d{2}-\d{2}/g, fdate))}</td></tr>`).join("") + `</tbody></table></div>`;
    q("[data-body]").innerHTML = html;
    if (extra) extra(h, q("[data-acts]"));
    else if (DocView.extra[kind]) DocView.extra[kind](h, q("[data-acts]"));
    if (kind === "iv" || kind === "rv") q("[data-acts]").insertAdjacentHTML("beforeend",
      ` <a class="btn" target="_blank" rel="noopener" href="/api/account/etax/${kind}/${encodeURIComponent(no)}/xml">e-Tax XML</a>`);
    /* e-Tax Invoice by Email : เข้าคิวส่ง PDF ให้ลูกค้า + สำเนาถึงระบบรับของ สพธอ. (ต้องเปิดที่หน้า ค่าตั้งบัญชี) */
    if (kind === "iv" || kind === "rv") {
      q("[data-acts]").insertAdjacentHTML("beforeend", ` <button class="btn" data-etaxmail>ส่ง e-Tax ทางอีเมล</button>`);
      q("[data-etaxmail]").onclick = async () => {
        const to = prompt("อีเมลลูกค้าที่จะรับ " + no + " (ระบบจะสำเนาถึงระบบรับของ สพธอ. ตามค่าตั้ง)", h.email || "");
        if (!to) return;
        try {
          const r = await fetch("/api/account/etax-mail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, no, to }) });
          const j = await r.json();
          if (!r.ok) throw new Error(j.error || r.status);
          alert("เข้าคิวส่งแล้ว : " + to + (j.cc ? " (สำเนา " + j.cc + ")" : ""));
        } catch (e) { alert("ส่งไม่ได้ : " + e.message); }
      };
    }
    if (["bl", "ct", "ap", "pm"].includes(kind)) q("[data-acts]").insertAdjacentHTML("beforeend",
      ` <a class="btn" download href="/api/account/doc/${kind}/${encodeURIComponent(no)}/pdf">บันทึก PDF</a>`);
  } catch (e) { q("[data-body]").innerHTML = ""; d.err("โหลดไม่ได้: " + e.message); }
}

/* ---------- หน้ารายการ ---------- */
function DocView(root, kind, opt) {
  opt = opt || {};
  const c = LIST[kind];
  const params = new URLSearchParams(location.search);
  const st = { from: params.get("from") || ago(90), to: params.get("to") || iso(new Date()), q: "" };
  const lv = ListView(root, {
    head: `<div><label>ตั้งแต่</label><input type="date" data-dv="from" value="${st.from}"></div>
      <div><label>ถึง</label><input type="date" data-dv="to" value="${st.to}"></div>
      <div class="lv-q"><label>ค้นเลขที่ (ทุกช่วงวัน)</label><input type="search" data-dv="q" placeholder="${esc(c.ph)}"></div>
      <div><label>&nbsp;</label><button class="btn primary" data-dv="go">โหลด</button></div>`,
    search: { label: "กรองในรายการที่โหลด", ph: "ข้อความใดก็ได้", keys: c.cols.map(x => x.k).concat(["cust", "supp"]).filter(Boolean) },
    selects: c.selects || [], chips: c.chips, kpis: c.kpis, cols: c.cols, rowClass: c.rowClass,
    title: NAME[kind], unit: "ใบ", sum: c.sum, sumText: "ยอด", csvName: "Doc_" + kind.toUpperCase(),
    sort: { k: "date", desc: true }, empty: "ไม่มีเอกสารในช่วงนี้", rows: [], actions: opt.actions,
    onRow: x => show(kind, x.no),
  });
  const q = s => root.querySelector(`[data-dv="${s}"]`);
  const asof = document.getElementById(opt.asof || "asof");
  async function load() {
    st.from = q("from").value; st.to = q("to").value; st.q = q("q").value.trim();
    if (asof) asof.textContent = "กำลังโหลด…";
    try {
      const u = new URLSearchParams(st.q ? { q: st.q } : { from: st.from, to: st.to });
      const r = await fetch(`/api/account/doc/${kind}?${u}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || r.status);
      lv.set(d.rows);
      if (asof) asof.textContent = (d.q ? `ค้น "${d.q}" ทุกช่วงวัน` : `${fdate(d.from)} – ${fdate(d.to)}`) + ` · ${d.rows.length} ใบ` + (d.more ? " (แสดง 5,000 ใบแรก ย่อช่วงวัน)" : "");
      if (opt.onLoaded) opt.onLoaded(d.rows);
    } catch (e) { if (asof) asof.textContent = "โหลดไม่ได้: " + e.message; }
  }
  q("go").addEventListener("click", load);
  q("q").addEventListener("keydown", e => { if (e.key === "Enter") load(); });
  const ready = (window.authReady || Promise.resolve()).then(load);
  const no = params.get("no");
  if (no && (!opt.tab || location.hash.slice(1) === opt.tab || (!location.hash && opt.first))) ready.then(() => show(kind, no));
  return { lv, load, show: n => show(kind, n) };
}
DocView.show = show;
DocView.extra = {};
window.DocView = DocView;
})();
