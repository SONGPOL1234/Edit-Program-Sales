require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ API บัญชี (อ่านอย่างเดียว) กับฐานทดสอบ */
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/account/';
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };

(async () => {
  const r = await fetch(BASE + 'data');
  const d = await r.json();
  ok(r.status === 200 && /^\d{4}-\d{2}-\d{2}$/.test(d.asof) && d.rows.length > 0, 'GET data คืนใบแจ้งหนี้', d.rows && d.rows.length);
  ok(d.payDays === 30 && d.fields.includes('InvoiceNo') && d.lineFields.includes('Ref'), 'เกณฑ์ชำระและคอลัมน์', d.payDays);
  const F = {}; d.fields.forEach((f, i) => F[f] = i);
  const LF = {}; d.lineFields.forEach((f, i) => LF[f] = i);
  const row = r0 => { const o = {}; d.fields.forEach((f, i) => o[f] = r0[i]); return o; };
  const rows = d.rows.map(row);
  const paid = rows.filter(x => x.Status === 'PAID');
  const open = rows.filter(x => x.Status !== 'PAID');
  ok(paid.length > 0 && open.length > 0, 'มีทั้งใบที่รับเงินแล้วและค้างชำระ', { paid: paid.length, open: open.length });
  ok(paid.filter(x => x.Biz === 'CAL').every(x => x.TaxInvoiceNo), 'ใบสอบเทียบที่รับชำระแล้วมีเลข RV (อบรมเลขใบเสร็จไม่บังคับ)');
  ok(open.some(x => x.Days > d.payDays), 'มีลูกหนี้เกินกำหนด');
  const one = rows.find(x => x.Biz === 'CAL' && x.Items > 0 && x.Items <= 8) || rows.find(x => x.Biz === 'CAL' && x.Items > 0);
  const lines = d.lines.filter(l => l[LF.InvoiceNo] === one.InvoiceNo);
  const sum = Math.round(lines.reduce((a, l) => a + l[LF.Amount], 0) * 100) / 100;
  ok(lines.length === one.Items && Math.abs(sum - one.Amount) < 0.02, 'ยอดใบเท่ากับผลรวมรายการ', { items: one.Items, lines: lines.length, sum, amount: one.Amount });
  console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
  process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error(e); process.exit(1); });
