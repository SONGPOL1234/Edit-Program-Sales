/* ทดสอบ PDF เอกสารบัญชี A4 (lib/pdf-doc.js) logic ล้วน ไม่เปิด server ไม่เชื่อมฐาน
   รัน : npm run test:doc-pdf */
const { buildDocPdf } = require('../lib/pdf-doc');

let fail = 0;
const ok = (cond, name) => { if (cond) console.log('  PASS', name); else { fail++; console.log('  FAIL', name); } };

const company = { id: '0105555xxxxxx', name: 'บริษัท ขายเครื่องมือวัด จำกัด', nameEn: 'Sales Instruments Co., Ltd.', address: '99/1 ถนนทดสอบ แขวง จังหวัด 10240', phone: '02-000-0000' };
const party = { id: '0105544xxxxxx', name: 'บริษัท ลูกค้า จำกัด', address: '123 ถนนเอกชัย บางบอน กรุงเทพฯ 10150' };

const cases = [
  ['bl', {
    head: { no: 'BLN00001/26', date: '2026-12-20', billDate: '2026-12-20', ref: 'IVN00001/26', total: 900, vat: 70, grand: 970 },
    lines: [
      { item: 1, iv: 'IVN00001/26', ivDate: '2026-12-01', desc: 'ค่าสอบเทียบมัลติมิเตอร์', total: 450, grand: 485 },
      { item: 2, iv: 'IVN00002/26', ivDate: '2026-12-02', desc: 'ค่าบำรุงรักษา', total: 450, grand: 485 },
    ],
  }],
  ['ct', {
    head: { no: 'CT00001/26', date: '2026-12-20', refKind: 'INV', ref: 'IVN00001/26', refDate: '2026-12-01', diff: 100, vat: 7, grand: 107 },
    lines: [{ item: 1, desc: 'ค่าสอบเทียบมัลติมิเตอร์ 3458A', unit: 'เครื่อง', qty: 1, prev: 500, price: 400, amount: 100 }],
  }],
  ['ap', {
    head: { no: 'APN00001/26', date: '2026-12-20', due: '2026-12-31', supInv: 'SI-12345', po: 'PO-001', expCode: 'E01', expName: 'ค่าวัสดุ', total: 1000, discount: 0, vat: 70, whtPct: 3, wht: 30, grand: 1040, remarks: 'ซื้อวัสดุ' },
    lines: [],
  }],
  ['pm', {
    head: { no: 'PMN00001/26', date: '2026-12-20', payName: 'โอน', chequeNo: 'CH-99', total: 1000, grand: 970 },
    lines: [{ item: 1, inv: 'SI-12345', invDate: '2026-12-01', desc: 'ชำระหนี้ค่าวัสดุ', total: 1000, vat: 70, wht: 30, grand: 970 }],
  }],
];

(async () => {
  for (const [kind, detail] of cases) {
    const pdf = await buildDocPdf(kind, detail, { company, party });
    const head = Buffer.from(pdf.slice(0, 5)).toString('latin1');
    ok(head === '%PDF-' && pdf.length > 800, kind + ' -> PDF (size ' + pdf.length + ')');
  }
  const bad = await buildDocPdf('bl', { head: {}, lines: [] }, { company, party }).catch(() => null);
  ok(bad != null, 'bl ว่าง ๆ ก็ยังสร้างได้ (ไม่ throw)');
  console.log(fail ? `ผล: ไม่ผ่าน ${fail}` : 'ผล: ผ่าน');
  process.exit(fail ? 1 : 0);
})().catch(e => { fail++; console.error('  ERROR', e); process.exit(1); });