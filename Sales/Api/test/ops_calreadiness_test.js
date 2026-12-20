require('./_auth');
/* ความพร้อมย้ายข้อมูลจาก CalLAB : GET /api/ops/calreadiness
   ผู้จัดการดูได้ Sale ดูไม่ได้  ตรวจความสอดคล้องคำตัดสินกับ gap คุณภาพและเลขชน
   รัน : npm run test:calreadiness */
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/ops/calreadiness';
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 300)); } };
const call = roles => fetch(BASE, { headers: { 'X-User': encodeURIComponent('ทดสอบเฝ้า ' + roles), 'X-Roles': roles } }).then(async r => ({ status: r.status, body: await r.json().catch(() => ({})) }));

const READY = ['MOVED', 'READY', 'USED', 'NA', 'CLASH'];

(async () => {
  try {
    let r = await call('SALE');
    ok(r.status === 403, 'Sale เปิดรายงานความพร้อมย้ายข้อมูลไม่ได้', r.body);

    r = await call('SALES_MGR');
    ok(r.status === 200 && r.body.ok && r.body.at, 'ผู้จัดการเปิดรายงานได้', { status: r.status });
    const j = r.body;

    ok(j.verdict === 'READY' || j.verdict === 'GAP', 'มีคำตัดสิน READY หรือ GAP', j.verdict);

    ok(Array.isArray(j.quality) && j.quality.length === 5, 'ชุดตรวจคุณภาพข้อมูลมี 5 ข้อ', j.quality.length);
    ok(j.quality.every(x => x.area && x.title && typeof x.n === 'number' && typeof x.ready === 'boolean'), 'แต่ละข้อมีกลุ่ม ชื่อ จำนวน และสถานะ', j.quality);

    const qs = j.qualitySummary;
    ok(qs && qs.total === j.quality.length && qs.ok + qs.gap === qs.total && qs.gap === j.quality.filter(x => !x.ready).length, 'สรุปคุณภาพสอดคล้องกับรายข้อ', qs);

    ok(Array.isArray(j.docs) && j.docs.length === 9, 'เอกสารบัญชีมี 9 ชนิด', j.docs.length);
    ok(j.docs.every(x => x.kind && x.name && READY.includes(x.ready)), 'แต่ละชนิดมีชื่อและความพร้อม', j.docs.filter(x => !x.kind || !READY.includes(x.ready)).slice(0, 3));

    const ds = j.docSummary;
    ok(ds && ds.moved + ds.ready + ds.used + ds.na + ds.clash === ds.total && ds.clash === j.docs.filter(x => x.ready === 'CLASH').length, 'สรุปเอกสารสอดคล้องกับรายชนิด', ds);

    const expected = qs.gap === 0 && ds.clash === 0 ? 'READY' : 'GAP';
    ok(j.verdict === expected, 'คำตัดสินตรงกับ gap คุณภาพและเลขชน', { verdict: j.verdict, expected, qs, ds });
  } catch (e) { fail++; console.log('ERROR', e); }
  finally {
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exitCode = fail ? 1 : 0;
  }
})();