require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : วิทยากรภายในผูกกับพนักงานในโปรแกรมเดิม (Technical) และอ่านประวัติอบรม (Traning) / การศึกษา (tbEducation) เดิม
   ต้องมีข้อมูลตัวอย่าง TestKit/Sample_Staff_Training.sql  สร้างวิทยากรชั่วคราว zz… แล้วลบทิ้งตอนจบ ไม่แตะตารางเดิม
   รัน : npm run test:training-staff     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/training/';
const TAG = 'zz ทดสอบวิทยากรพนักงาน';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const hdr = roles => ({ 'X-User': encodeURIComponent('ทดสอบวิทยากรเดิม ' + roles), 'X-Roles': roles });
async function get(path, roles = 'STAFF') {
  const r = await fetch(BASE + path, { headers: hdr(roles) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, roles = 'STAFF') {
  const r = await fetch(BASE + path, { method: 'POST', headers: { ...hdr(roles), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

async function cleanup(p) {
  await p.request().input('N', sql.NVarChar(160), TAG + '%').query(`
    DELETE q FROM dbo.Tr_TrainerQualification q JOIN dbo.Tr_Trainer t ON t.TrainerId = q.TrainerId WHERE t.TrainerName LIKE @N;
    DELETE c FROM dbo.Tr_TrainerCourse c JOIN dbo.Tr_Trainer t ON t.TrainerId = c.TrainerId WHERE t.TrainerName LIKE @N;
    DELETE dbo.Tr_Trainer WHERE TrainerName LIKE @N;`);
}
const techOf = async (p, id) => (await p.request().input('I', sql.Int, id).query('SELECT TechId FROM dbo.Tr_Trainer WHERE TrainerId = @I')).recordset[0];

(async () => {
  const p = await pool();
  const g = (await p.request().query(`SELECT Kit = OBJECT_ID('dbo.zz_TestKit'), N = (SELECT COUNT(*) FROM dbo.Traning WHERE TechId = N'L01'),
    Busy = (SELECT COUNT(*) FROM dbo.Tr_Trainer WHERE TechId IN (N'L01', N'G01') AND TrainerName NOT LIKE N'zz%')`)).recordset[0];
  if (!g.Kit) { console.error('ไม่ใช่ฐาน TestKit'); process.exit(2); }
  if (!g.N) { console.error('ไม่มีประวัติอบรมเดิม : รัน TestKit/Sample_Staff_Training.sql ก่อน'); process.exit(2); }
  if (g.Busy) { console.error('L01 / G01 ผูกกับวิทยากรจริงอยู่แล้ว : ทดสอบไม่ได้'); process.exit(2); }
  await cleanup(p);
  try {
    console.log('สิทธิ์');
    ok((await get('staff', 'SALE')).status === 403, 'SALE /staff = 403');
    ok((await get('staff/L01/history', 'SALE')).status === 403, 'SALE /staff/L01/history = 403');
    ok((await get('staff', 'STAFF')).status === 200, 'STAFF /staff = 200');

    console.log('รายชื่อพนักงานเดิม');
    const all = await get('staff');
    const l01 = (all.body.rows || []).find(x => x.techId === 'L01');
    const db = (await p.request().query(`SELECT n = COUNT(*), h = SUM(TranHours), last = CONVERT(CHAR(10), MAX(dbo.fn_CL_Date(DateTran)), 23) FROM dbo.Traning WHERE TechId = N'L01'`)).recordset[0];
    ok(l01 && l01.courses === db.n && l01.hours === db.h && l01.last === db.last, `L01 อบรม ${db.n} หลักสูตร ${db.h} ชม. ล่าสุด ${db.last}`, l01);
    const q = await get('staff?q=' + encodeURIComponent('Lab Engineer'));
    ok(q.body.rows && q.body.rows.length > 0 && q.body.rows.every(x => /Lab Engineer/i.test([x.name, x.position, x.dept].join(' '))), 'ค้นหา q กรองได้');
    ok(((await get('staff?q=' + encodeURIComponent('zz_ไม่มีจริง_%'))).body.rows || []).length === 0, 'ค้นหาที่ไม่มี = ว่าง (อักขระพิเศษไม่หลุด)');

    console.log('ประวัติเดิม');
    const h = await get('staff/L01/history');
    const tr = h.body.training || [], ed = h.body.education || [];
    ok(h.status === 200 && tr.length === db.n, 'ประวัติอบรม L01 ครบ', h.body);
    ok(tr.length > 1 && tr.every((x, i) => i === 0 || x.date <= tr[i - 1].date), 'เรียงวันที่ใหม่ก่อน');
    ok(tr.some(x => x.date === '2025-03-15'), 'วันที่ พ.ศ. แบบ dd/mm/2568 แปลงเป็น ค.ศ.', tr.map(x => x.date));
    ok(ed.length === 2 && ed[0].year === '2560', 'ประวัติการศึกษา L01 2 รายการ เรียงตามลำดับ', ed);
    const none = await get('staff/ZZ9/history');
    ok(none.status === 200 && none.body.training.length === 0 && none.body.education.length === 0, 'รหัสที่ไม่มี = ว่าง');

    console.log('ผูกวิทยากรภายใน');
    const a = await post('trainer', { name: TAG + ' A', type: 'I', techId: 'L01' });
    ok(a.status === 200 && a.body.id, 'สร้างวิทยากรภายในพร้อมผูก L01', a.body);
    ok((await techOf(p, a.body.id)).TechId === 'L01', 'บันทึก TechId = L01');
    const d = await get('data');
    const ta = (d.body.trainers || []).find(x => x.id === a.body.id);
    ok(ta && ta.techId === 'L01', '/data ส่ง techId ของวิทยากร', ta);
    ok(((await get('staff')).body.rows || []).find(x => x.techId === 'L01').trainerId === a.body.id, '/staff บอกว่า L01 เป็นวิทยากรคนนี้แล้ว');

    const before = (await p.request().input('N', sql.NVarChar(160), TAG + ' B').query('SELECT n = COUNT(*) FROM dbo.Tr_Trainer WHERE TrainerName = @N')).recordset[0].n;
    const dup = await post('trainer', { name: TAG + ' B', type: 'I', techId: 'L01' });
    ok(dup.status === 400 && /ผูกกับวิทยากร/.test(dup.body.error || dup.body.message || ''), 'ผูกพนักงานซ้ำกับวิทยากรอื่น = 400', dup);
    const after = (await p.request().input('N', sql.NVarChar(160), TAG + ' B').query('SELECT n = COUNT(*) FROM dbo.Tr_Trainer WHERE TrainerName = @N')).recordset[0].n;
    ok(before === after, 'ถูกปฏิเสธแล้วไม่สร้างวิทยากรค้างไว้');
    const unk = await post('trainer', { name: TAG + ' C', type: 'I', techId: 'ZZ9' });
    ok(unk.status === 400, 'รหัสพนักงานที่ไม่มี = 400', unk.body);

    const same = await post('trainer', { id: a.body.id, name: TAG + ' A', type: 'I', techId: 'L01' });
    ok(same.status === 200, 'บันทึกซ้ำคนเดิมกับพนักงานเดิมได้');
    const keep = await post('trainer', { id: a.body.id, name: TAG + ' A', type: 'I', expertise: 'ไฟฟ้า' });
    ok(keep.status === 200 && (await techOf(p, a.body.id)).TechId === 'L01', 'ไม่ส่ง techId = คงการผูกเดิม');
    const sw = await post('trainer', { id: a.body.id, name: TAG + ' A', type: 'I', techId: 'G01' });
    ok(sw.status === 200 && (await techOf(p, a.body.id)).TechId === 'G01', 'เปลี่ยนไปผูก G01');
    const clr = await post('trainer', { id: a.body.id, name: TAG + ' A', type: 'I', techId: '' });
    ok(clr.status === 200 && (await techOf(p, a.body.id)).TechId === null, 'ส่ง techId ว่าง = เลิกผูก');

    await post('trainer', { id: a.body.id, name: TAG + ' A', type: 'I', techId: 'L01' });
    const ext = await post('trainer', { id: a.body.id, name: TAG + ' A', type: 'E', techId: 'L01' });
    ok(ext.status === 200 && (await techOf(p, a.body.id)).TechId === null, 'เปลี่ยนเป็นวิทยากรภายนอก = ล้างการผูก');
    const ext2 = await post('trainer', { name: TAG + ' D', type: 'E', techId: 'G01' });
    ok(ext2.status === 200 && (await techOf(p, ext2.body.id)).TechId === null, 'วิทยากรภายนอกใหม่ไม่ผูกพนักงาน');
  } catch (e) {
    fail++; console.error(e);
  } finally {
    await cleanup(p);
    console.log(`\nผล : ผ่าน ${pass}  ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})();
