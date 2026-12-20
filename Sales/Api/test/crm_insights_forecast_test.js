require('./_auth');
/* Insights ต่อยอด : พยากรณ์ฤดูกาล + Churn/Win-back + Cross-sell
   GET /api/crm/insights/seasonal · /churn · /crosssell
   รัน : npm run test:crm-insights-ext */
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/crm/insights/';
let pass = 0, fail = 0;
const ok = (cond, name, extra) => {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 500)); }
};
async function get(path, roles) {
  const r = await fetch(BASE + path, {
    headers: roles ? { 'X-User': encodeURIComponent('ทดสอบinsight ' + roles), 'X-Roles': roles } : {},
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

(async () => {
  console.log('Seasonal forecast');
  let r = await get('seasonal', 'SALES_MGR');
  ok(r.status === 200 && Array.isArray(r.body.series), 'ฤดูกาลเปิดได้', { status: r.status });
  ok((r.body.series || []).length === 36, 'มี 36 เดือนย้อนหลัง', (r.body.series || []).length);
  ok((r.body.seasonal || []).length === 12 && r.body.seasonal.every(x => typeof x.avg === 'number' && typeof x.index === 'number' && x.label), 'ดัชนีฤดูกาลครบ 12 เดือน', (r.body.seasonal || []).length);
  ok(r.body.peak && r.body.trough && typeof r.body.peak.avg === 'number', 'มีเดือนพีคและเดือนเงียบ', { peak: r.body.peak, trough: r.body.trough });
  ok(typeof r.body.nextMonth === 'number' && r.body.nextLabel, 'มีค่าคาดเดือนถัดไป', { nextMonth: r.body.nextMonth, nextLabel: r.body.nextLabel });

  console.log('Churn / Win-back');
  r = await get('churn', 'SALES_MGR');
  ok(r.status === 200 && Array.isArray(r.body.rows) && r.body.summary, 'churn เปิดได้', { status: r.status });
  const CH_ST = ['churn', 'decline', 'grow', 'stable'];
  ok((r.body.rows || []).every(x => CH_ST.includes(x.status) && typeof x.prevAmt === 'number' && typeof x.amt12 === 'number' && typeof x.winback === 'boolean'), 'แต่ละแถวมีสถานะ/ยอด/winback', (r.body.rows || []).filter(x => !CH_ST.includes(x.status) || typeof x.winback !== 'boolean').slice(0, 3));
  const sm = r.body.summary || {};
  ok(typeof sm.churn === 'number' && typeof sm.decline === 'number' && typeof sm.winback === 'number' && typeof sm.atRiskAmt === 'number', 'สรุป churn มีตัวเลขครบ', sm);

  console.log('Cross-sell');
  r = await get('crosssell', 'SALES_MGR');
  ok(r.status === 200 && Array.isArray(r.body.rows) && r.body.summary, 'cross-sell เปิดได้', { status: r.status });
  ok((r.body.rows || []).every(x => x.amounts && ['CAL', 'PRD', 'TRN'].every(k => typeof x.amounts[k] === 'number') && Array.isArray(x.recs) && x.recs.length > 0), 'แต่ละแถวมี 3 สาย + คำแนะนำ', (r.body.rows || []).filter(x => !x.amounts || !Array.isArray(x.recs) || !x.recs.length).slice(0, 3));
  const csm = r.body.summary || {};
  ok(typeof csm.n === 'number' && typeof csm.opps === 'number' && typeof csm.oppValue === 'number', 'สรุป cross-sell มีตัวเลขครบ', csm);

  console.log(fail ? `FAIL ${fail} / ${pass + fail}` : `PASS ${pass}`);
  if (fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });