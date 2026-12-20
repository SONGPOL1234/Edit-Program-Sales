/* วาดเอกสารบัญชี A4 (ใบวางบิล / ใบลดหนี้ / ใบตั้งเจ้าหนี้ / ใบสำคัญจ่าย) ด้วย pdf-lib
   ใช้ฟอนต์ไทยตัวเดียวกับ lib/pdf-a3.js (Tahoma) ผ่าน buildDocPdf(kind, detail, opts) -> Uint8Array
   detail = { head, lines } รูปเดียวกับ GET /api/account/doc/:kind/:no (docs.js) */
const { rgb } = require('pdf-lib');
const { newDoc, text, wrap, money, num, bahtText } = require('./pdf-a3');

const PT = 595.28, PH = 841.89, M = 42, CW = PT - M * 2;
const INK = rgb(0.08, 0.08, 0.1), SOFT = rgb(0.35, 0.35, 0.4), LINE = rgb(0.65, 0.65, 0.7);

const TITLE = {
  bl: ['ใบวางบิล', 'BILLING STATEMENT'],
  ct: ['ใบลดหนี้', 'CREDIT NOTE'],
  ap: ['ใบตั้งเจ้าหนี้', 'ACCOUNTS PAYABLE'],
  pm: ['ใบสำคัญจ่าย', 'PAYMENT VOUCHER'],
};
const REF = { INV: 'ใบแจ้งหนี้', RV: 'ใบกำกับ/ใบเสร็จ', BILL: 'ใบวางบิล' };

function cell(page, font, col, y, s, size, color) {
  text(page, font, col.a === 'right' ? col.x + col.w : col.x, y, s, size, { color: color || INK, maxWidth: col.w, align: col.a });
}

/* หัวกระดาษ + ชื่อเอกสาร + กล่องคู่ค้า คืน y เริ่มตาราง */
function frame(page, F, B, co, ttl, no, partyLabel, party, sideLines) {
  const right = PT - M;
  let y = PH - 50;
  text(page, B, M, y, co.name || '', 13, { maxWidth: CW - 230 }); y -= 17;
  if (co.nameEn) { text(page, F, M, y, co.nameEn, 10, { maxWidth: CW - 230 }); y -= 14; }
  for (const ln of wrap(F, co.address || '', 9, 290)) { text(page, F, M, y, ln, 9); y -= 12; }
  if (co.phone) { text(page, F, M, y, 'โทร ' + co.phone, 9); y -= 12; }
  if (co.id) { text(page, F, M, y, 'เลขประจำตัวผู้เสียภาษี ' + co.id, 9); }

  text(page, B, right, PH - 50, ttl[0], 16, { align: 'right' });
  text(page, F, right, PH - 50 - 16, ttl[1], 9, { align: 'right' });
  text(page, F, right, PH - 50 - 33, no || '', 10, { align: 'right' });
  page.drawLine({ start: { x: M, y: PH - 106 }, end: { x: right, y: PH - 106 }, thickness: 0.8, color: LINE });

  let py = PH - 126;
  text(page, B, M, py, partyLabel, 9, { color: SOFT }); py -= 15;
  text(page, B, M, py, party.name || '', 11, { maxWidth: CW / 2 }); py -= 16;
  if (party.id) { text(page, F, M, py, 'เลขผู้เสียภาษี ' + party.id, 9); py -= 13; }
  for (const ln of wrap(F, party.address || '', 9, CW / 2)) { text(page, F, M, py, ln, 9); py -= 12; }

  let sy = PH - 126;
  for (const s of sideLines) { if (!s) continue; text(page, F, right, sy, s, 9, { align: 'right' }); sy -= 13; }

  return Math.min(py, sy) - 28;
}

/* ตาราง : วาดหัว + แถวตาม renderFn(row, ty) คืน y ถัดจากแถวสุดท้าย */
function table(page, F, B, cols, rows, topY, render) {
  let ty = topY;
  for (const c of cols) cell(page, B, c, ty, c.h, 8, SOFT);
  ty -= 4;
  page.drawLine({ start: { x: M, y: ty }, end: { x: PT - M, y: ty }, thickness: 0.8, color: LINE });
  ty -= 18;
  for (const row of rows) {
    ty = render(row, ty);
    if (ty < 96) break; // พื้นที่หมด
  }
  return ty;
}

function totalRow(page, F, B, totX, y, label, val, bold) {
  text(page, F, totX - 10, y, label + ' ', 9, { align: 'right' });
  text(page, bold ? B : F, totX, y, val, 9, { align: 'right' });
}

function grandBlock(page, F, B, totX, y, val) {
  page.drawLine({ start: { x: totX - 150, y: y + 4 }, end: { x: totX, y: y + 4 }, thickness: 0.8, color: LINE });
  y -= 14;
  text(page, B, totX - 10, y, 'รวมทั้งสิ้น ', 10, { align: 'right' });
  text(page, B, totX, y, val, 10, { align: 'right' });
  y -= 22;
  text(page, F, M, y, '(' + bahtText(Number(String(val).replace(/[^\d.-]/g, '')) || 0) + ')', 9);
  return y;
}

function signatures(page, F, labels, y) {
  const sw = CW / labels.length;
  for (let i = 0; i < labels.length; i++) {
    const cx = M + i * sw;
    page.drawLine({ start: { x: cx + 10, y }, end: { x: cx + sw - 20, y }, thickness: 0.6, color: LINE });
    text(page, F, cx + 10, y - 14, labels[i], 9, { color: SOFT });
  }
  return y - 30;
}

function buildBl(page, F, B, h, lines, co, party) {
  const ttl = TITLE.bl;
  const top = frame(page, F, B, co, ttl, h.no, 'ลูกค้า', party, [
    'วันที่ ' + (h.date || '-'), 'วันวางบิล ' + (h.billDate || '-'), h.ref ? 'อ้างอิง ' + h.ref : '',
  ]);
  const right = PT - M;
  const cols = [
    { x: M, w: 26, a: 'right', h: '#' },
    { x: M + 28, w: 90, a: 'left', h: 'เลขที่ใบแจ้งหนี้' },
    { x: M + 118, w: 60, a: 'left', h: 'วันที่' },
    { x: M + 178, w: 170, a: 'left', h: 'รายละเอียด' },
    { x: M + 348, w: 90, a: 'right', h: 'ก่อนภาษี' },
    { x: M + 438, w: right - (M + 438), a: 'right', h: 'จำนวนเงิน' },
  ];
  const ty = table(page, F, B, cols, lines || [], top, (r, y) => {
    cell(page, F, cols[0], y, String(r.item || ''), 9);
    cell(page, F, cols[1], y, r.iv || '', 9);
    cell(page, F, cols[2], y, r.ivDate || '', 9);
    cell(page, F, cols[3], y, r.desc || '', 9);
    cell(page, F, cols[4], y, money(r.total), 9);
    cell(page, F, cols[5], y, money(r.grand), 9);
    return y - 16;
  });
  page.drawLine({ start: { x: M, y: ty + 2 }, end: { x: right, y: ty + 2 }, thickness: 0.8, color: LINE });

  let y = ty - 10;
  const totX = right;
  totalRow(page, F, B, totX, y, 'รวมก่อนภาษีมูลค่าเพิ่ม', money(h.total), false); y -= 14;
  if (Number(h.vat) > 0) { totalRow(page, F, B, totX, y, 'ภาษีมูลค่าเพิ่ม', money(h.vat), false); y -= 14; }
  y = grandBlock(page, F, B, totX, y, money(h.grand));
  signatures(page, F, ['ผู้วางบิล', 'ผู้รับเงิน'], y);
}

function buildCt(page, F, B, h, lines, co, party) {
  const ttl = TITLE.ct;
  const top = frame(page, F, B, co, ttl, h.no, 'ลูกค้า', party, [
    'วันที่ ' + (h.date || '-'),
    'อ้างอิง ' + (REF[h.refKind] || 'เอกสาร') + (h.ref ? ' ' + h.ref : ''),
    h.refDate ? 'วันที่เอกสารอ้างอิง ' + h.refDate : '',
  ]);
  const right = PT - M;
  const cols = [
    { x: M, w: 26, a: 'right', h: '#' },
    { x: M + 28, w: 170, a: 'left', h: 'รายการ' },
    { x: M + 198, w: 40, a: 'left', h: 'หน่วย' },
    { x: M + 238, w: 50, a: 'right', h: 'จำนวน' },
    { x: M + 288, w: 60, a: 'right', h: 'ราคาเดิม' },
    { x: M + 348, w: 60, a: 'right', h: 'ราคาใหม่' },
    { x: M + 408, w: right - (M + 408), a: 'right', h: 'จำนวนเงิน' },
  ];
  const ty = table(page, F, B, cols, lines || [], top, (r, y) => {
    const descLines = wrap(F, r.desc || '', 9, cols[1].w);
    descLines.slice(0, 2).forEach((ln, i) => text(page, F, cols[1].x, y - i * 11, ln, 9, { maxWidth: cols[1].w }));
    cell(page, F, cols[0], y, String(r.item || ''), 9);
    cell(page, F, cols[2], y, r.unit || '', 9);
    cell(page, F, cols[3], y, num(r.qty), 9);
    cell(page, F, cols[4], y, money(r.prev), 9);
    cell(page, F, cols[5], y, money(r.price), 9);
    cell(page, F, cols[6], y, money(r.amount), 9);
    return y - Math.max(16, descLines.length * 11 + 4);
  });
  page.drawLine({ start: { x: M, y: ty + 2 }, end: { x: right, y: ty + 2 }, thickness: 0.8, color: LINE });

  let y = ty - 10;
  const totX = right;
  totalRow(page, F, B, totX, y, 'ส่วนลด', money(h.diff), false); y -= 14;
  if (Number(h.vat) > 0) { totalRow(page, F, B, totX, y, 'ภาษีมูลค่าเพิ่ม', money(h.vat), false); y -= 14; }
  y = grandBlock(page, F, B, totX, y, money(h.grand));
  signatures(page, F, ['ผู้อนุมัติ', 'ผู้รับเงิน'], y);
}

function buildAp(page, F, B, h, lines, co, party) {
  const ttl = TITLE.ap;
  const top = frame(page, F, B, co, ttl, h.no, 'ผู้ขาย', party, [
    'วันที่ ' + (h.date || '-'), 'ครบกำหนด ' + (h.due || '-'), h.po ? 'ใบสั่งซื้อ ' + h.po : '',
  ]);
  const right = PT - M;
  let y = top - 6;
  const field = (label, val) => { text(page, F, M, y, label, 9, { color: SOFT }); text(page, F, M + 120, y, val || '—', 9, { maxWidth: CW - 120 }); y -= 16; };
  field('ใบกำกับภาษีผู้ขาย', h.supInv);
  field('ใบสั่งซื้อ', h.po);
  field('รหัสค่าใช้จ่าย', h.expCode ? h.expCode + (h.expName ? ' - ' + h.expName : '') : null);
  field('หมายเหตุ', h.remarks || h.note);

  y -= 10;
  const totX = right;
  totalRow(page, F, B, totX, y, 'รวมก่อนภาษีมูลค่าเพิ่ม', money(h.total), false); y -= 14;
  if (Number(h.discount) > 0) { totalRow(page, F, B, totX, y, 'ส่วนลด', money(h.discount), false); y -= 14; }
  if (Number(h.vat) > 0) { totalRow(page, F, B, totX, y, 'ภาษีมูลค่าเพิ่ม', money(h.vat), false); y -= 14; }
  if (h.whtPct != null) { totalRow(page, F, B, totX, y, 'หัก ณ ที่จ่าย ' + h.whtPct + '%', money(h.wht), false); y -= 14; }
  y = grandBlock(page, F, B, totX, y, money(h.grand));
  signatures(page, F, ['ผู้ตรวจสอบ', 'ผู้อนุมัติ'], y);
}

function buildPm(page, F, B, h, lines, co, party) {
  const ttl = TITLE.pm;
  const top = frame(page, F, B, co, ttl, h.no, 'ผู้ขาย', party, [
    'วันที่ ' + (h.date || '-'), 'จ่ายโดย ' + (h.payName || '-'), h.chequeNo ? 'เช็คเลขที่ ' + h.chequeNo : '',
  ]);
  const right = PT - M;
  const cols = [
    { x: M, w: 26, a: 'right', h: '#' },
    { x: M + 28, w: 92, a: 'left', h: 'ใบตั้งหนี้/ใบแจ้งหนี้' },
    { x: M + 120, w: 58, a: 'left', h: 'วันที่' },
    { x: M + 178, w: 132, a: 'left', h: 'รายละเอียด' },
    { x: M + 310, w: 64, a: 'right', h: 'ก่อนภาษี' },
    { x: M + 374, w: 52, a: 'right', h: 'ภาษี' },
    { x: M + 426, w: right - (M + 426), a: 'right', h: 'รวม' },
  ];
  const ty = table(page, F, B, cols, lines || [], top, (r, y) => {
    const descLines = wrap(F, r.desc || '', 9, cols[3].w);
    descLines.slice(0, 2).forEach((ln, i) => text(page, F, cols[3].x, y - i * 11, ln, 9, { maxWidth: cols[3].w }));
    cell(page, F, cols[0], y, String(r.item || ''), 9);
    cell(page, F, cols[1], y, r.inv || r.po || '', 9);
    cell(page, F, cols[2], y, r.invDate || '', 9);
    cell(page, F, cols[4], y, money(r.total), 9);
    cell(page, F, cols[5], y, money(r.vat), 9);
    cell(page, F, cols[6], y, money(r.grand), 9);
    return y - Math.max(16, descLines.length * 11 + 4);
  });
  page.drawLine({ start: { x: M, y: ty + 2 }, end: { x: right, y: ty + 2 }, thickness: 0.8, color: LINE });

  let y = ty - 10;
  const totX = right;
  const wht = (lines || []).reduce((a, r) => a + (Number(r.wht) || 0), 0);
  totalRow(page, F, B, totX, y, 'รวมเงินที่จ่าย', money(h.total), false); y -= 14;
  if (wht > 0) { totalRow(page, F, B, totX, y, 'หัก ณ ที่จ่าย', money(wht), false); y -= 14; }
  y = grandBlock(page, F, B, totX, y, money(h.grand));
  signatures(page, F, ['ผู้รับเงิน', 'ผู้จ่ายเงิน'], y);
}

async function buildDocPdf(kind, detail, opts = {}) {
  const { doc, regular: F, bold: B } = await newDoc('ระบบขาย (เอกสารบัญชี PDF)');
  const ttl = TITLE[kind];
  if (!ttl) throw new Error('ไม่รู้จักชนิดเอกสาร ' + kind);
  const h = (detail && detail.head) || {};
  doc.setTitle(ttl[0] + ' ' + (h.no || ''));
  const page = doc.addPage([PT, PH]);
  const co = opts.company || {};
  const party = opts.party || {};
  if (kind === 'bl') buildBl(page, F, B, h, detail.lines, co, party);
  else if (kind === 'ct') buildCt(page, F, B, h, detail.lines, co, party);
  else if (kind === 'ap') buildAp(page, F, B, h, detail.lines, co, party);
  else buildPm(page, F, B, h, detail.lines, co, party);
  return doc.save();
}

module.exports = { buildDocPdf };