/* Run serially with the other TestKit suites (they share temporary logins). */
require('./_auth');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { pool, sql } = require('../db');
const money = require('../public/shared/quote-money');

const base = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/quotation/';
async function call(path, body, expected = 200, user = 'Phase1-A') {
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET', body: JSON.stringify(body),
    headers: { 'X-User': user, 'Content-Type': 'application/json' },
  });
  const data = await res.json();
  if (expected) assert.equal(res.status, expected, `${path}: ${data?.error || res.status}`);
  return expected ? data : res.status;
}
function printChecks() {
  const window = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/shared/pcal'), 'utf8'), {
    QuoteMoney: money, window, document:{createElement:()=>({}), head:{appendChild(){}}},
  });
  const { fromDoc, render } = window.PCal;
  assert.equal(money.line({ up: 1, qty: 1.25, disc: 10 }), 1.13);
  assert.equal(money.line({ up: 1.005, qty: 1 }), 1.01);
  const q = { fee:'Repair + Calibration', specialMode:'pct', specialPct:10, special:30, amount:270,
    lines:[{desc:'Meter', calid:'ID1', svc:'rep', fault:'ไฟไม่เข้า', manuf:'-', model:'M1', sn:'S1', qty:1, up:100},
      {desc:'Meter', svc:'cal', qty:1, up:200, st:'CANCEL'}] };
  const o = fromDoc(q);
  assert.deepEqual(money.totals(o, 7), { sub:100, special:10, net:90, vat:6.3, grand:96.3, mode:'pct', pct:10 });
  const html = render(o);
  for (const token of ['96.30', 'VAT 7%', 'DOCUMENT DISCOUNT 10%', 'ค่าซ่อม', 'ID1 / Meter / M1 / S1', 'อาการเสีย: ไฟไม่เข้า']) {
    assert.ok(html.includes(token), token);
  }
  assert.ok(!html.includes('200.00'));
  assert.throws(()=>fromDoc({...q, amount:270.01}), /ไม่ตรง/);
  assert.throws(()=>fromDoc({...q, lines:[]}), /ไม่มีรายการ/);
  const legacy = fromDoc({ lines:[{ desc:'X · ค่าซ่อม\nอาการเสีย: ชำรุด', qty:1, up:10 }] });
  assert.equal(legacy.lines[0].svc, 'rep');
  assert.equal(legacy.lines[0].fault, 'ชำรุด');
  console.log('PASS rounding, discount, VAT, cancelled lines, print checks and legacy repair');
}

async function run() {
  printChecks();
  const db = await pool();
  const created = [];
  try {
    const guard = (await db.request().query("SELECT db=DB_NAME(), kit=OBJECT_ID('dbo.zz_TestKit','U')")).recordset[0];
    assert.ok(guard.kit, 'TestKit only');
    const lookup = await call('lookups');
    assert.equal(lookup.db, guard.db);
    const cid = (await db.request().query(`SELECT TOP 1 CustomerNo FROM dbo.Cus_Party
      WHERE IsActive=1 AND PartyType='USER' AND CreditLimit IS NULL ORDER BY CustomerNo`)).recordset[0].CustomerNo;
    const h = { date:lookup.asof, quoteBy:lookup.sale[0], cid, cust:'Phase1 API Test', fee:'Repair + Calibration',
      specialMode:'pct', specialPct:12.5 };
    const fault = 'อาการเครื่องมือผิดปกติ '.repeat(22).trim();
    const lines = ['p1','p2'].flatMap(pair => ['rep','cal'].map(svc => ({
      svc, pair, fault:svc==='rep' ? fault : '', desc:'Meter', calid:'ID-'+pair, sn:pair, qty:1.25, up:100.12, disc:10,
    })));
    const first = await call('doc', { h, lines });
    const { no, version } = first;
    created.push(no);
    const read = () => call('doc?no='+encodeURIComponent(no));
    const q = await read();
    assert.match(version, /^[0-9A-F]{16}$/);
    assert.equal(q.version, version);
    assert.equal(q.amount, money.totals({...h,lines}).net);
    const meta = ({svc,pair,desc,fault,calid})=>({svc,pair,desc,fault,calid});
    assert.deepEqual(q.lines.map(meta), lines.map(meta));
    const copy = await call('copy', {no});
    created.push(copy.no);
    const copied = await call('doc?no='+encodeURIComponent(copy.no));
    assert.deepEqual(copied.lines.map(meta), lines.map(meta));
    console.log('PASS service, pair, fault, CalID and copy');

    const path = 'editor-draft', url = path+'?no='+encodeURIComponent(no);
    const saved = await call(path, {no, q:{...q,remark:'recover'}});
    assert.equal((await call(url)).q.remark, 'recover');
    assert.equal(await call(url, undefined, 200, 'Phase1-B'), null);
    await call(path, {no, q}, 409);
    const next = await call(path, {no, q, draftVersion:saved.draftVersion});
    await call(path, {no, clear:true, draftVersion:saved.draftVersion}, 409);
    assert.equal((await call(url)).draftVersion, next.draftVersion);
    await call(path, {no, clear:true, draftVersion:next.draftVersion});
    assert.equal(await call(url), null);
    assert.equal((await read()).version, version);
    console.log('PASS draft isolation, read, change, delete and stale-tab protection');

    const body = { no, h, lines:q.lines, version };
    await call('doc', {...body, version:undefined}, 409);
    await call('doc', {...body, lines:[lines[0],lines[0]]}, 400);
    await call('doc', {...body, lines:[{...lines[0],fault:'X'.repeat(2001)}]}, 400);
    await call('doc', {...body, lines:[{...lines[0],ln:999}]}, 400);
    assert.equal((await read()).version, version);
    const race = await Promise.all(['Phase1-A','Phase1-B'].map(user =>
      call('doc', {...body, h:{...h,remark:user}}, 0, user)));
    assert.deepEqual(race.slice().sort(), [200,409]);
    assert.equal((await read()).remark, race[0]===200 ? 'Phase1-A' : 'Phase1-B');
    await call('cost', {no, version, cost:{pCost:1}}, 409);
    await call(path, {no,q}, 409);
    const fresh = await read();
    const product = lines.map(l => l.svc==='rep' ? {...l,svc:'prod',fault:''} : l);
    await call('doc', {no, version:fresh.version, h:{...h,fee:'Product + Calibration'}, lines:product});
    assert.deepEqual((await read()).lines.map(meta), product.map(meta));
    console.log('PASS concurrent save, stale version, invalid input, Product + Calibration');
  } finally {
    try {
      for (const no of created.reverse()) {
        await db.request().input('No', sql.NVarChar(30), no).query('DELETE FROM dbo.Qt_EditorDraft WHERE QNNo=@No');
        await call('delete', {no});
      }
    } finally { await db.close(); }
  }
}
run().catch(e=>{ console.error(e); process.exitCode = 1; });
