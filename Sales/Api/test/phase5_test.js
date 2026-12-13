require('./_auth');
/* Phase 5 : ช่วยตัดสินใจ · Assistant · Forecast · Health · Predictive Recall
   รัน : npm run test:phase5 */
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 500)); }
};
async function get(path, roles) {
  const r = await fetch(BASE + path, {
    headers: roles ? { 'X-User': encodeURIComponent('ทดสอบเฟส5 ' + roles), 'X-Roles': roles } : {},
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

(async () => {
  console.log('Insights pack');
  let r = await get('crm/insights');
  ok(r.status === 200 && r.body.summary && Array.isArray(r.body.tips), 'ได้ชุดช่วยตัดสินใจ', r.body.summary);
  ok(r.body.forecast && Array.isArray(r.body.forecast.months), 'มีพยากรณ์ตามเดือน', r.body.forecast);
  ok(Array.isArray(r.body.health), 'มีสุขภาพลูกค้า', { n: (r.body.health || []).length });
  ok(Array.isArray(r.body.recall), 'มี Predictive Recall', { n: (r.body.recall || []).length });
  ok(r.body.health.every(x => 'score' in x && 'segment' in x && Array.isArray(x.reasons)), 'สุขภาพมีคะแนนและเหตุผล');
  ok(r.body.recall.every(x => 'chance' in x && 'urgency' in x), 'Recall มีโอกาสและความเร่ง');

  console.log('Section APIs');
  r = await get('crm/insights/health');
  ok(r.status === 200 && Array.isArray(r.body.rows) && r.body.summary, 'health แยกได้', r.body.summary);
  r = await get('crm/insights/forecast');
  ok(r.status === 200 && 'openAmt' in r.body && Array.isArray(r.body.bySale), 'forecast แยกได้', {
    openN: r.body.openN, winRate: r.body.winRate,
  });
  r = await get('crm/insights/recall');
  ok(r.status === 200 && Array.isArray(r.body.rows) && r.body.summary, 'recall แยกได้', r.body.summary);

  console.log(fail ? `FAIL ${fail} / ${pass + fail}` : `PASS ${pass}`);
  if (fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
