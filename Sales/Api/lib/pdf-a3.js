/* สร้าง PDF A4 ใบกำกับภาษี / ใบเสร็จรับเงินรองรับ PDF/A-3 : ฝังไฟล์ XML e-Tax ไว้ภายใน
   และมีจุดต่อสำหรับลงนาม PAdES (รอใบรับรองจริงของผู้ขาย)
   ฟอนต์ไทยอ่านจาก PDF_FONT / PDF_FONT_BOLD (ค่าเริ่มต้น Tahoma ของ Windows รองรับอักษรไทย)
   ใช้ผ่าน modules/finance/etax.js : buildInvoicePdf(packet, { xml }) -> Uint8Array */
const fs = require('fs');
const path = require('path');
const { PDFDocument, rgb } = require('pdf-lib');
const fontkit = require('@pdf-lib/fontkit');
const { bahtText } = require('./baht');

const PT = 595.28, PH = 841.89, M = 42, CW = PT - M * 2;
const INK = rgb(0.08, 0.08, 0.1), SOFT = rgb(0.35, 0.35, 0.4), LINE = rgb(0.65, 0.65, 0.7);

const TITLE = {
  iv: ['ใบกำกับภาษี', 'TAX INVOICE'],
  rv: ['ใบกำกับภาษี / ใบเสร็จรับเงิน', 'TAX INVOICE / RECEIPT'],
};

const _fontBytes = { r: null, b: null };
function fontBytes(bold) {
  const key = bold ? 'b' : 'r';
  if (!_fontBytes[key]) {
    const p = process.env[bold ? 'PDF_FONT_BOLD' : 'PDF_FONT']
      || path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', bold ? 'tahomabd.ttf' : 'tahoma.ttf');
    _fontBytes[key] = fs.readFileSync(p);
  }
  return _fontBytes[key];
}

async function newDoc(producer = 'ระบบขาย (e-Tax PDF/A-3)') {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setProducer(producer);
  doc.setCreator('SalesApi');
  doc.setLanguage('th-TH');
  const regular = await doc.embedFont(fontBytes(false), { subset: true });
  const bold = await doc.embedFont(fontBytes(true), { subset: true });
  return { doc, regular, bold };
}

const money = v => (Number(v) || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = v => (Number(v) || 0).toLocaleString('th-TH');

/* ตัดบรรทัดตามความกว้าง (greedy ตามตัวอักษร รองรับภาษาไทยที่ไม่มีเว้นวรรค) */
function wrap(font, text, size, maxWidth) {
  text = String(text == null ? '' : text);
  if (!text) return [''];
  const lines = [];
  let line = '';
  for (const ch of text) {
    const cand = line + ch;
    if (!line || font.widthOfTextAtSize(cand, size) <= maxWidth) line = cand;
    else { lines.push(line); line = ch; }
  }
  if (line) lines.push(line);
  return lines;
}

/* text() รองรับ align = 'right' : x ถือเป็นขอบขวา */
function text(page, font, x, y, str, size, opt = {}) {
  const align = opt.align || 'left';
  const s = String(str == null ? '' : str);
  const maxWidth = opt.maxWidth || CW;
  const drawX = align === 'right' ? x - font.widthOfTextAtSize(s, size) : x;
  page.drawText(s, { x: drawX, y, size, font, color: opt.color || INK, maxWidth });
}

async function buildInvoicePdf(p, opts = {}) {
  const { doc, regular: F, bold: B } = await newDoc();
  if (p.no) doc.setTitle((TITLE[p.docType] || TITLE.iv)[0] + ' ' + p.no);
  const page = doc.addPage([PT, PH]);
  const ttl = TITLE[p.docType] || TITLE.iv;
  const right = PT - M;

  /* ---- หัวกระดาษ : บริษัทซ้าย, ชื่อเอกสารขวา ---- */
  let y = PH - 50;
  text(page, B, M, y, p.seller.name || '', 13, { maxWidth: CW - 230 }); y -= 17;
  if (p.seller.nameEn) { text(page, F, M, y, p.seller.nameEn, 10, { maxWidth: CW - 230 }); y -= 14; }
  for (const ln of wrap(F, p.seller.address || '', 9, 290)) { text(page, F, M, y, ln, 9); y -= 12; }
  if (p.seller.phone) { text(page, F, M, y, 'โทร ' + p.seller.phone, 9); y -= 12; }
  if (p.seller.id) { text(page, F, M, y, 'เลขประจำตัวผู้เสียภาษี ' + p.seller.id, 9); }

  text(page, B, right, PH - 50, ttl[0], 16, { align: 'right' });
  text(page, F, right, PH - 50 - 16, ttl[1], 9, { align: 'right' });
  text(page, F, right, PH - 50 - 33, p.no || '', 10, { align: 'right' });
  if (p.docTypeCode) text(page, F, right, PH - 50 - 46, 'รหัสเอกสาร ' + p.docTypeCode, 8, { color: SOFT, align: 'right' });

  page.drawLine({ start: { x: M, y: PH - 106 }, end: { x: right, y: PH - 106 }, thickness: 0.8, color: LINE });

  /* ---- กล่องลูกค้า ---- */
  let yc = PH - 126;
  text(page, B, M, yc, 'ลูกค้า', 9, { color: SOFT }); yc -= 15;
  text(page, B, M, yc, p.buyer.name || '', 11, { maxWidth: CW / 2 }); yc -= 16;
  if (p.buyer.id) { text(page, F, M, yc, 'เลขผู้เสียภาษี ' + p.buyer.id + (p.buyer.branch ? ' สาขา ' + p.buyer.branch : ''), 9); yc -= 13; }
  for (const ln of wrap(F, p.buyer.address || '', 9, CW / 2)) { text(page, F, M, yc, ln, 9); yc -= 12; }

  let yd = PH - 126;
  text(page, F, right, yd, 'วันที่ ' + (p.date || '-'), 9, { align: 'right' }); yd -= 13;
  text(page, F, right, yd, 'ครบกำหนด ' + (p.due || '-'), 9, { align: 'right' }); yd -= 13;
  const ref = (p.reference && (p.reference.invoice || p.reference.po)) ? 'อ้างอิง ' + (p.reference.invoice || p.reference.po) : '';
  if (ref) { text(page, F, right, yd, ref, 9, { align: 'right' }); yd -= 13; }
  text(page, F, right, yd, 'สกุลเงิน ' + (p.currency || 'THB'), 9, { align: 'right' });

  /* ---- ตารางรายการ ---- */
  const top = Math.min(yc, yd) - 28;
  const cols = [
    { x: M, w: 22, a: 'right', h: '#' },
    { x: M + 24, w: 182, a: 'left', h: 'รายการ' },
    { x: M + 208, w: 40, a: 'left', h: 'หน่วย' },
    { x: M + 248, w: 48, a: 'right', h: 'จำนวน' },
    { x: M + 296, w: 40, a: 'right', h: 'ลด%' },
    { x: M + 336, w: 80, a: 'right', h: 'ราคา/หน่วย' },
    { x: M + 416, w: right - (M + 416), a: 'right', h: 'จำนวนเงิน' },
  ];

  let ty = top;
  for (const c of cols) { text(page, B, c.a === 'right' ? c.x + c.w : c.x, ty, c.h, 8, { color: SOFT, maxWidth: c.w, align: c.a }); }
  ty -= 4;
  page.drawLine({ start: { x: M, y: ty }, end: { x: right, y: ty }, thickness: 0.8, color: LINE });
  const rowH = 16;
  ty -= rowH;

  for (const l of (p.lines || [])) {
    const descLines = wrap(F, l.desc || '', 9, cols[1].w);
    const hHere = Math.max(rowH, descLines.length * 11 + 4);
    if (ty - hHere < 96) break; // พื้นที่หมด
    descLines.slice(0, 2).forEach((ln, i) => text(page, F, cols[1].x, ty - 10 - i * 11, ln, 9, { maxWidth: cols[1].w }));
    text(page, F, cols[0].x + cols[0].w, ty - 10, String(l.seq), 9, { align: 'right' });
    text(page, F, cols[2].x, ty - 10, l.unit || '', 9, { maxWidth: cols[2].w });
    text(page, F, cols[3].x + cols[3].w, ty - 10, num(l.qty), 9, { align: 'right' });
    text(page, F, cols[4].x + cols[4].w, ty - 10, l.discPct ? num(l.discPct) : '', 9, { align: 'right' });
    text(page, F, cols[5].x + cols[5].w, ty - 10, money(l.price), 9, { align: 'right' });
    text(page, F, cols[6].x + cols[6].w, ty - 10, money(l.amount), 9, { align: 'right' });
    ty -= hHere;
  }
  page.drawLine({ start: { x: M, y: ty + 2 }, end: { x: right, y: ty + 2 }, thickness: 0.8, color: LINE });

  /* ---- ยอดรวม ---- */
  const totX = right - 90;
  const tr = (label, val, bold) => {
    text(page, F, totX - 10, ty, label + ' ', 9, { align: 'right' });
    text(page, bold ? B : F, totX, ty, val, 9, { align: 'right' });
    ty -= 14;
  };
  ty -= 10;
  tr('รวมเป็นเงิน', money(p.totals.beforeDiscount), false);
  if (Number(p.totals.discount) > 0) tr('ส่วนลด', money(p.totals.discount), false);
  tr('ก่อนภาษีมูลค่าเพิ่ม', money(p.totals.base), false);
  tr('ภาษีมูลค่าเพิ่ม ' + p.vatPct + '%', money(p.totals.vat), false);
  if (p.totals.whtPct != null) tr('หัก ณ ที่จ่าย ' + p.totals.whtPct + '%', money(p.totals.wht || 0), false);
  page.drawLine({ start: { x: totX - 150, y: ty + 4 }, end: { x: totX, y: ty + 4 }, thickness: 0.8, color: LINE });
  ty -= 14;
  text(page, B, totX - 10, ty, 'จำนวนเงินรวมทั้งสิ้น ', 10, { align: 'right' });
  text(page, B, totX, ty, money(p.totals.grand), 10, { align: 'right' });

  ty -= 24;
  text(page, F, M, ty, '(' + bahtText(p.totals.grand) + ')', 9); ty -= 24;

  /* ---- ผู้ลงนาม ---- */
  const sig = ['ผู้รับเงิน', 'ผู้ออกใบกำกับ', 'ผู้มีอำนาจลงนาม'];
  const sw = CW / 3;
  for (let i = 0; i < 3; i++) {
    const cx = M + i * sw;
    page.drawLine({ start: { x: cx + 10, y: ty }, end: { x: cx + sw - 20, y: ty }, thickness: 0.6, color: LINE });
    text(page, F, cx + 10, ty - 14, sig[i], 9, { color: SOFT });
  }

  /* ---- PDF/A-3 : ฝัง XML e-Tax ---- */
  if (opts.xml) {
    await doc.attach(Buffer.from(opts.xml, 'utf8'), opts.xmlName || 'invoice.xml', {
      mimeType: 'application/xml',
      description: 'e-Tax Invoice XML (ETDA v2.0)',
      creationDate: new Date(),
      modificationDate: new Date(),
      afRelationship: 'Data',
    });
    doc.setSubject('e-Tax ' + (TITLE[p.docType] || TITLE.iv)[0] + ' ' + p.no);
  }

  return doc.save();
}

/* จุดต่อการลงนาม PAdES : ต่อใบรับรองจริงของผู้ขายทีหลัง (ต้องใช้ไลบรารีเซ็น + PKCS#12)
   ตอนนี้คืน PDF เดิมพร้อมหมายเหตุ — ยังไม่ลงนามจนกว่าจะตั้ง PDF_SIGN_P12 */
function signHook(pdfBytes, opts = {}) {
  const p12 = opts.p12Path || process.env.PDF_SIGN_P12;
  if (!p12) {
    return { bytes: pdfBytes, signed: false, note: 'ยังไม่ตั้งใบรับรอง (PDF_SIGN_P12) — ส่ง PDF/A-3 ที่ยังไม่ลงนาม' };
  }
  throw new Error('การลงนาม PAdES ต้องต่อไลบรารีลงนามและใบรับรองจริง (รอติดตั้งในขั้นถัดไป)');
}

module.exports = { buildInvoicePdf, signHook, money, num, bahtText, text, wrap, newDoc };