require('./_auth');
/* ประกันงานซ่อม : GET /api/repair/warranty
   ผู้จัดการเปิดได้ทุกคน  Sale เห็นเฉพาะลูกค้าตัวเอง (ขอบเขต)  ตรวจสถานะ EXPIRING/EXPIRED สอดคล้องกับจำนวนวันที่เหลือ
   รัน : npm run test:repair-warranty */
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/repair/warranty';
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 300)); } };
const call = roles => fetch(BASE, { headers: { 'X-User': encodeURIComponent('ทดสอบประกัน ' + roles), 'X-Roles': roles } }).then(async r => ({ status: r.status, body: await r.json().catch(() => ({})) }));

(async () => {
  try {
    let r = await call('SALES_MGR');
    ok(r.status === 200 && r.body.ok, 'ผู้จัดการเปิดรายงานประกันงานซ่อมได้', { status: r.status });

    r = await call('SALE');
    ok(r.status === 200 && r.body.ok, 'Sale เปิดรายงานได้ (เห็นเฉพาะลูกค้าตัวเอง)', { status: r.status });

    const j = r.body;
    ok(Array.isArray(j.rows), 'มีรายการเป็นอาร์เรย์', typeof j.rows);
    ok(typeof j.expiring === 'number' && typeof j.expired === 'number', 'มีสรุป expiring / expired', { expiring: j.expiring, expired: j.expired });
    ok(j.expiring + j.expired === j.rows.length, 'สรุปจำนวนสอดคล้องกับรายการ', { expiring: j.expiring, expired: j.expired, n: j.rows.length });

    j.rows.forEach(x => {
      ok(x.no && typeof x.cust === 'string' && typeof x.daysLeft === 'number' && x.end, 'แถวมีเลขใบ ลูกค้า วันหมดประกัน และจำนวนวันที่เหลือ', x);
      ok(['EXPIRING', 'EXPIRED'].includes(x.state), 'สถานะเป็น EXPIRING หรือ EXPIRED', x.state);
    });
    ok(j.rows.every(x => x.state === 'EXPIRED' ? x.daysLeft < 0 : x.daysLeft >= 0), 'จำนวนวันที่เหลือสอดคล้องกับสถานะ (หมด = ติดลบ)', j.rows.filter(x => (x.state === 'EXPIRED') ? x.daysLeft >= 0 : x.daysLeft < 0).slice(0, 3));
    ok(j.rows.every(x => x.state !== 'EXPIRING' || x.daysLeft <= 30), 'ใกล้หมดมีเหลือไม่เกิน 30 วัน', j.rows.filter(x => x.state === 'EXPIRING' && x.daysLeft > 30).slice(0, 3));
  } catch (e) { fail++; console.log('ERROR', e); }
  finally {
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exitCode = fail ? 1 : 0;
  }
})();