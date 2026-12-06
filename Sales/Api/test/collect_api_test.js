require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* อ่านรับชำระ เครดิต พยากรณ์ และคะแนน KPI ไม่เขียนข้อมูล */
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000');
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };

(async () => {
  const r = await fetch(BASE + '/api/account/collect');
  const d = await r.json();
  ok(r.status === 200 && d.receipts.length > 0 && d.receipts.every(x => x.rv && x.amount >= 0), 'มีใบ RV', d.receipts && d.receipts.length);
  const openCredit = d.credit.reduce((a, x) => a + x.open, 0);
  const forecast = d.forecast.reduce((a, x) => a + x.amount, 0);
  ok(d.credit.length > 0 && Math.abs(openCredit - forecast) < 1, 'ยอดเครดิตเท่ากับพยากรณ์', { openCredit, forecast });
  ok(d.forecast.some(x => x.bucket === 'OVER' && x.amount > 0), 'มีเงินที่เกินกำหนดแล้ว', d.forecast);
  const aging = (d.aging || []).reduce((a, x) => a + x.amount, 0);
  ok(Array.isArray(d.aging) && Array.isArray(d.chase) && Math.abs(aging - openCredit) < 1 && d.chase.every(x => x.days > 0), 'อายุหนี้เท่ากับยอดคงค้าง และมีใบที่ต้องทวง', { aging, chase: d.chase.length });
  const s = await fetch(BASE + '/api/crm/scorecard');
  const sc = await s.json();
  ok(s.status === 200 && (sc.allowed === true && Array.isArray(sc.people) || sc.allowed === false && sc.error), 'คะแนน KPI ตอบได้', sc.error || (sc.people && sc.people.length));
  console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
  setTimeout(() => process.exit(fail ? 1 : 0), 200);
})().catch(e => { console.error(e); process.exit(1); });
