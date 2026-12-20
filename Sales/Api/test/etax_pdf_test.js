/* ทดสอบ PDF/A-3 ใบกำกับ/ใบเสร็จ (lib/pdf-a3.js + lib/baht.js) logic ล้วน ไม่เปิด server ไม่เชื่อมฐาน
   รัน : npm run test:etax-pdf */
const { buildInvoicePdf, signHook } = require('../lib/pdf-a3');
const { bahtText } = require('../lib/baht');

let fail = 0;
const ok = (cond, name) => { if (cond) console.log('  PASS', name); else { fail++; console.log('  FAIL', name); } };

const packet = {
  docType: 'rv', docTypeCode: 'T01', no: 'RV00001/26', date: '2026-12-20', due: '2026-12-31',
  reference: { invoice: 'IV1234' },
  seller: { id: '0105555xxxxxx', name: 'บริษัท ขายเครื่องมือวัด จำกัด', nameEn: 'Sales Instruments Co., Ltd.', address: '99/1 ถนนทดสอบ แขวง/ตำบล เขต/อำเภอ จังหวัด 10240', phone: '02-000-0000' },
  buyer: { id: '0105544xxxxxx', branch: '00001', name: 'บริษัท ลูกค้า จำกัด', address: '123 ถนนเอกชัย บางบอน กรุงเทพฯ 10150' },
  currency: 'THB', vatPct: 7,
  totals: { beforeDiscount: '1000.00', discount: '0.00', base: '1000.00', vat: '70.00', grand: '1070.00', whtPct: 3, wht: '30.00' },
  lines: [
    { seq: 1, desc: 'ค่าสอบเทียบมัลติมิเตอร์ 3458A พร้อมใบรับรอง', unit: 'เครื่อง', qty: 1, price: 500, discPct: 0, amount: 500 },
    { seq: 2, desc: 'ค่าบำรุงรักษาอุปกรณ์วัด', unit: 'รายการ', qty: 1, price: 500, discPct: 0, amount: 500 },
  ],
};

(async () => {
  console.log('bahtText');
  ok(bahtText(1070) === 'หนึ่งพันเจ็ดสิบบาทถ้วน', '1070 -> หนึ่งพันเจ็ดสิบบาทถ้วน');
  ok(bahtText(1234.5) === 'หนึ่งพันสองร้อยสามสิบสี่บาทห้าสิบสตางค์', '1234.50 -> ...ห้าสิบสตางค์');
  ok(bahtText(0) === 'ศูนย์บาทถ้วน', '0 -> ศูนย์บาทถ้วน');

  console.log('buildInvoicePdf (ไม่มี XML)');
  const pdf = await buildInvoicePdf(packet);
  ok(pdf.length > 800, 'ได้ PDF (size ' + pdf.length + ')');
  const head = Buffer.from(pdf.slice(0, 5)).toString('latin1');
  ok(head === '%PDF-', 'ขึ้นต้นด้วย %PDF-');

  console.log('buildInvoicePdf (ฝัง XML)');
  const xmlDoc = '<?xml version="1.0"?><ETDAInvoice xmlns="urn:etda:etaxinvoice:v2.0"><x/></ETDAInvoice>';
  const pdf2 = await buildInvoicePdf(packet, { xml: xmlDoc, xmlName: packet.no + '.xml' });
  ok(Buffer.from(pdf2.slice(0, 5)).toString('latin1') === '%PDF-', 'ขึ้นต้นด้วย %PDF-');
  ok(pdf2.length > pdf.length, 'ฝัง XML แล้วขนาดใหญ่ขึ้น (' + pdf.length + ' -> ' + pdf2.length + ')');

  console.log('signHook');
  const s = signHook(new Uint8Array(pdf));
  ok(s.signed === false && s.bytes.length === pdf.length, 'ไม่มี P12 -> คืน PDF เดิม + note ไม่ลงนาม');
  ok(/PDF_SIGN_P12/.test(s.note), 'note บอกว่าให้ตั้ง PDF_SIGN_P12');

  console.log(fail ? `ผล: ไม่ผ่าน ${fail}` : 'ผล: ผ่าน');
  process.exit(fail ? 1 : 0);
})().catch(e => { fail++; console.error('  ERROR', e); process.exit(1); });