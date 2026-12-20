require('./_auth');
/* รายงานปิดระบบ CalLAB : GET /api/ops/decommission
   ผู้จัดการดูได้ Sale ดูไม่ได้  ตรวจ gate / คำตัดสิน / เช็กลิสต์หยุด sync เป็นลำดับ
   รัน : npm run test:decommission */
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/ops/decommission';
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 300)); } };
const call = roles => fetch(BASE, { headers: { 'X-User': encodeURIComponent('ทดสอบเฝ้า ' + roles), 'X-Roles': roles } }).then(async r => ({ status: r.status, body: await r.json().catch(() => ({})) }));

const GATE_CODES = ['QUALITY_GAP', 'DOC_CLASH', 'DOC_LEGACY', 'SYNC_RECENT', 'SYNC_LAST'];

(async () => {
  try {
    let r = await call('SALE');
    ok(r.status === 403, 'Sale เปิดรายงานปิดระบบไม่ได้', r.body);

    r = await call('SALES_MGR');
    ok(r.status === 200 && r.body.ok && r.body.at, 'ผู้จัดการเปิดรายงานได้', { status: r.status });
    const j = r.body;

    ok(j.verdict === 'READY' || j.verdict === 'GAP', 'มีคำตัดสิน READY หรือ GAP', j.verdict);

    const gates = j.gates || [];
    ok(Array.isArray(gates) && gates.length === 5, 'มี 5 gate', gates.length);
    ok(GATE_CODES.every(c => gates.some(g => g.code === c)), 'ครบทั้ง 5 gate ตามรหัส', gates.map(g => g.code));
    ok(gates.every(g => g.area && g.title && typeof g.n === 'number' && g.detail), 'แต่ละ gate มีกลุ่ม ชื่อ จำนวน และความหมาย', gates.filter(g => !g.area || !g.title || typeof g.n !== 'number'));

    const s = j.summary || {};
    ok(typeof s.qualityGap === 'number' && typeof s.docClash === 'number' && typeof s.docLegacy === 'number' && typeof s.syncRecent === 'number', 'สรุปมี 4 ค่าที่เป็นตัวเลข', s);
    const by = c => (gates.find(g => g.code === c) || {}).n;
    ok(s.qualityGap === by('QUALITY_GAP') && s.docClash === by('DOC_CLASH') && s.docLegacy === by('DOC_LEGACY') && s.syncRecent === by('SYNC_RECENT'), 'สรุปตรงกับค่า gate', { s, gates });

    /* คำตัดสิน : READY ก็ต่อเมื่อ 4 ตัวกั้นเป็น 0 */
    const blockers = ['QUALITY_GAP', 'DOC_CLASH', 'DOC_LEGACY', 'SYNC_RECENT'].filter(c => by(c) > 0);
    ok(j.verdict === (blockers.length ? 'GAP' : 'READY'), 'คำตัดสินตรงกับ gate ตัวกั้น', { verdict: j.verdict, blockers });
    ok(Array.isArray(j.blockers) && j.blockers.length === blockers.length, 'รายการ blockers สอดคล้อง', { b: j.blockers, blockers });

    /* เช็กลิสต์ปิดระบบ : 9 ขั้น เรียงลำดับ ฝั่งจ่ายก่อน ขายทีหลัง */
    const steps = j.steps || [];
    ok(Array.isArray(steps) && steps.length === 9, 'เช็กลิสต์มี 9 ขั้น', steps.length);
    ok(steps.every(x => typeof x.seq === 'number' && ['1', '2', '3'].includes(x.phase) && x.title && x.detail), 'แต่ละขั้นมีลำดับ เฟส ชื่อ และรายละเอียด', steps.filter(x => !['1', '2', '3'].includes(x.phase) || !x.title || !x.detail).slice(0, 3));
    ok(steps.every((x, i) => x.seq === i + 1), 'ลำดับขั้นเรียง 1..9', steps.map(x => x.seq));
    const minByPhase = {};
    steps.forEach(x => { if (!(x.phase in minByPhase)) minByPhase[x.phase] = x.seq; });
    ok(minByPhase['1'] < minByPhase['2'] && minByPhase['2'] < minByPhase['3'], 'เฟส 1 (จ่าย) ก่อนเฟส 2 (ขาย) ก่อนเฟส 3 (ปิดเครื่อง)', minByPhase);
  } catch (e) { fail++; console.log('ERROR', e); }
  finally {
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exitCode = fail ? 1 : 0;
  }
})();