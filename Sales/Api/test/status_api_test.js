require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ API Status Checking กับฐานทดสอบ (ต้องรัน npm start ไว้ก่อน)
   เขียนพักงาน/หมายเหตุผ่าน API แล้วคืนค่าเดิมตอนจบ  ใช้ได้เฉพาะฐานที่สร้างจาก TestKit (มี dbo.zz_TestKit)
   รัน : npm run test:status        (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/status/';
const USER = 'API Test';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };

async function call(path, body) {
  const h = { 'X-User': encodeURIComponent(USER) };
  const r = await fetch(BASE + path, body === undefined ? { headers: h } :
    { method: 'POST', headers: Object.assign(h, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
async function data() {
  const d = (await call('data')).body, F = {};
  d.fields.forEach((f, i) => F[f] = i);
  const row = (calid, rn) => {
    const r = d.rows.find(x => x[F.CalID] === calid && x[F.ReceiveNo] === rn);
    if (!r) return null;
    const o = {}; d.fields.forEach((f, i) => o[f] = r[i]); return o;
  };
  return { d, row };
}

(async () => {
  const p = await pool();
  const guard = (await p.request().query("SELECT DB = DB_NAME(), Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!guard.Kit) { console.error(`ฐาน ${guard.DB} ไม่ได้สร้างจาก TestKit : ไม่ทดสอบ (การทดสอบเขียนข้อมูล)`); process.exit(2); }

  const pick = await p.request().query(`
    SELECT TOP 1 CalID, ReceiveNo, HoldCode, Remarks, UpdatedBy, UpdatedAt = CONVERT(VARCHAR(19), UpdatedAt, 126)
    FROM dbo.St_ItemTrack WHERE ReturnedDate IS NULL ORDER BY TrackID;
    SELECT TOP 1 CalID, ReceiveNo, HoldCode, Remarks, UpdatedBy, UpdatedAt = CONVERT(VARCHAR(19), UpdatedAt, 126)
    FROM dbo.St_ItemTrack WHERE ReturnedDate IS NOT NULL ORDER BY TrackID;`);
  const lab = pick.recordsets[0][0], done = pick.recordsets[1][0];
  if (!lab || !done) { console.error('ไม่พบเครื่องในแล็บหรือเครื่องที่ส่งคืนแล้ว'); process.exit(2); }
  console.log(`ในแล็บ ${lab.CalID} ${lab.ReceiveNo} · ส่งคืนแล้ว ${done.CalID} ${done.ReceiveNo}`);

  async function restore(row) {
    await p.request()
      .input('c', sql.NVarChar(50), row.CalID).input('n', sql.NVarChar(30), row.ReceiveNo)
      .input('h', sql.VarChar(20), row.HoldCode).input('r', sql.NVarChar(1000), row.Remarks)
      .input('u', sql.NVarChar(100), row.UpdatedBy).input('t', sql.VarChar(19), row.UpdatedAt)
      .query(`UPDATE dbo.St_ItemTrack SET HoldCode = @h, Remarks = @r, UpdatedBy = @u, UpdatedAt = CONVERT(DATETIME2(0), @t, 126)
              WHERE CalID = @c AND ReceiveNo = @n`);
  }

  try {
    console.log('อ่านข้อมูล');
    let { d, row } = await data();
    ok(/^\d{4}-\d{2}-\d{2}$/.test(d.asof) && d.rows.length > 0, 'GET data คืนแถวและวันที่', d.rows.length);
    ok(d.sla === 14 && d.payDays === 30 && d.holds.length === 5, 'เป้า TAT, เกณฑ์ติดตามชำระ, เหตุผลพักงาน', { sla: d.sla, pay: d.payDays, holds: d.holds.length });
    const labRow = row(lab.CalID, lab.ReceiveNo), doneRow = row(done.CalID, done.ReceiveNo);
    ok(labRow && labRow.IsInLab === 1 && labRow.StatusCode !== 'PAID', 'เครื่องในแล็บ', labRow && labRow.StatusCode);
    ok(doneRow && doneRow.IsInLab === 0, 'เครื่องที่ส่งคืนแล้ว', doneRow && doneRow.StatusCode);
    const codes = new Set(d.rows.map(r => r[d.fields.indexOf('StatusCode')]));
    ok(['RECV', 'INLAB', 'CERT', 'RETURNED', 'INVOICED', 'PAID'].every(s => codes.has(s)), 'มีสถานะที่คำนวณจากเอกสาร', [...codes]);
    {
      const iB = d.fields.indexOf('BillNo'), iI = d.fields.indexOf('InvoiceNo'), iD = d.fields.indexOf('BillDate');
      const billed = d.rows.filter(r => r[iB]);
      const bad = billed.filter(r => !r[iI] || !/^\d{4}-\d{2}-\d{2}$/.test(r[iD] || ''));
      const p = await pool();
      const one = billed[0] && (await p.request().input('I', sql.NVarChar(30), billed[0][iI]).input('B', sql.NVarChar(30), billed[0][iB])
        .query(`SELECT n = COUNT(*) FROM dbo.v_CL_BillLine WHERE InvoiceNo = @I AND BillNo = @B`)).recordset[0].n;
      ok(iB >= 0 && billed.length > 0 && !bad.length && (one > 0 || billed[0][iB].startsWith('BLN')), 'ขั้นวางบิล : เลขและวันที่ใบวางบิลตรงกับ Invoice', { billed: billed.length, bad: bad.length, one });
    }
    {
      /* เวลาแต่ละแผนก : ใส่ tblTracking ชั่วคราวให้รอบหนึ่ง แล้วลบทิ้ง */
      const p = await pool();
      const it = (await p.request().query(`SELECT TOP 1 i.OrderNo, i.CalID, i.ReceiveNo FROM dbo.v_CL_Instrument i
        JOIN dbo.v_St_Status t ON t.CalID = i.CalID AND t.ReceiveNo = i.ReceiveNo
        WHERE NULLIF(i.OrderNo, N'') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.tblTracking x WHERE x.OrderNo = i.OrderNo) ORDER BY i.OrderNo DESC`)).recordset[0];
      if (!it) ok(false, 'มีรอบเครื่องให้ทดสอบเวลาแต่ละแผนก');
      else {
        const ord = p.request().input('O', sql.NVarChar(50), it.OrderNo);
        try {
          await ord.query(`INSERT dbo.tblTracking (OrderNo, Rec_By, Rec_Note, Rec_Date, Rec_Finish, Job_By, Job_Note, Lab_By, Lab_Date, Lab_Finish, Lab_Note,
              CS_By, CS_Note, TM_By, TM_Note, QA_By, QA_Note, INV_By, INV_Note, StepP)
            VALUES (@O, N'รับ', N'', '2026-12-01 09:00', '2026-12-01 10:30', N'', N'', N'ช่าง', '2026-12-02 08:00', '2026-12-04 08:00', N'ทดสอบเวลาแผนก',
              N'', N'', N'', N'', N'', N'', N'', N'', 3)`);
          const r = (await call(`dept?calid=${encodeURIComponent(it.CalID)}&rn=${encodeURIComponent(it.ReceiveNo)}`)).body;
          const rec = (r.rows || []).find(x => x.dept === 'REC'), lab = (r.rows || []).find(x => x.dept === 'LAB');
          ok(r.rows && r.rows.length === 2 && rec.hours === 1.5 && lab.hours === 48 && lab.note === 'ทดสอบเวลาแผนก' && lab.by === 'ช่าง',
            'เวลาแต่ละแผนกจาก tblTracking : 2 แผนกที่บันทึก ชั่วโมงถูก', r.rows);
          const none = (await call('dept?calid=ZZNONE&rn=ZZNONE')).body;
          ok(none.rows && none.rows.length === 0, 'รอบที่ไม่มีบันทึกคืนรายการว่าง', none);
        } finally {
          await p.request().input('O', sql.NVarChar(50), it.OrderNo).query(`DELETE dbo.tblTracking WHERE OrderNo = @O AND Lab_Note = N'ทดสอบเวลาแผนก'`);
        }
      }
    }

    console.log('พักงาน');
    let r = await call('hold', { calid: lab.CalID, rn: lab.ReceiveNo, hold: 'PARTS', remark: 'ทดสอบ API รออะไหล่' });
    ({ d, row } = await data());
    let now = row(lab.CalID, lab.ReceiveNo);
    ok(r.status === 200 && now.HoldCode === 'PARTS' && now.HoldText === 'รออะไหล่/ซ่อม' && now.IsOnHold === 1, 'ตั้งพักงาน PARTS', now && now.HoldCode);
    ok(now.Remarks === 'ทดสอบ API รออะไหล่', 'หมายเหตุถูกบันทึก', now.Remarks);
    const by = (await p.request().input('c', sql.NVarChar(50), lab.CalID).input('n', sql.NVarChar(30), lab.ReceiveNo)
      .query(`SELECT UpdatedBy FROM dbo.St_ItemTrack WHERE CalID = @c AND ReceiveNo = @n`)).recordset[0];
    ok(by && by.UpdatedBy === USER, 'UpdatedBy = ชื่อจาก X-User', by);

    r = await call('hold', { calid: lab.CalID, rn: lab.ReceiveNo, hold: 'รอลูกค้ายืนยันซ่อม', remark: '' });
    ({ d, row } = await data());
    now = row(lab.CalID, lab.ReceiveNo);
    ok(r.status === 200 && now.HoldCode === 'CUST_OK' && now.Remarks == null, 'ส่งชื่อเหตุผลภาษาไทยได้ และล้างหมายเหตุ', now && [now.HoldCode, now.Remarks]);

    r = await call('hold', { calid: lab.CalID, rn: lab.ReceiveNo, hold: '', remark: '' });
    ({ d, row } = await data());
    now = row(lab.CalID, lab.ReceiveNo);
    ok(r.status === 200 && now.HoldCode == null && now.IsOnHold === 0, 'ล้างพักงาน', now && now.HoldCode);

    console.log('ข้อมูลผิดรูปแบบ');
    r = await call('hold', { calid: lab.CalID, rn: lab.ReceiveNo, hold: 'NOPE' });
    ok(r.status === 400 && /พักงาน/.test(r.body.error), 'เหตุผลที่ไม่มี = 400', r.body);
    r = await call('hold', { calid: lab.CalID });
    ok(r.status === 400, 'ไม่ส่งเลขที่รับ = 400', r.body);
    r = await call('hold', { calid: 'NO-SUCH', rn: 'RN0/00', hold: 'PARTS' });
    ok(r.status === 400 && /ไม่พบ/.test(r.body.error), 'ไม่พบเครื่อง = 400', r.body);
    r = await call('hold', { calid: done.CalID, rn: done.ReceiveNo, hold: 'PARTS', remark: 'ไม่ควรได้' });
    ok(r.status === 400 && /ส่งคืน/.test(r.body.error), 'ส่งคืนแล้วพักงานไม่ได้', r.body);
    ({ d, row } = await data());
    ok(row(done.CalID, done.ReceiveNo).HoldCode == null, 'เครื่องที่ส่งคืนแล้วไม่ถูกตั้งพักงาน');

    r = await call('hold', { calid: done.CalID, rn: done.ReceiveNo, hold: '', remark: 'หมายเหตุอย่างเดียว' });
    ({ d, row } = await data());
    ok(r.status === 200 && row(done.CalID, done.ReceiveNo).Remarks === 'หมายเหตุอย่างเดียว' && row(done.CalID, done.ReceiveNo).HoldCode == null,
      'เครื่องที่ส่งคืนแล้วบันทึกหมายเหตุได้', r.body);
  } catch (e) {
    ok(false, 'ข้อผิดพลาดระหว่างทดสอบ', e.message);
  } finally {
    await restore(lab);
    await restore(done);
    const back = await p.request()
      .input('c1', sql.NVarChar(50), lab.CalID).input('n1', sql.NVarChar(30), lab.ReceiveNo)
      .input('c2', sql.NVarChar(50), done.CalID).input('n2', sql.NVarChar(30), done.ReceiveNo)
      .query(`SELECT CalID, ReceiveNo, HoldCode, Remarks, UpdatedBy, UpdatedAt = CONVERT(VARCHAR(19), UpdatedAt, 126) FROM dbo.St_ItemTrack
              WHERE (CalID = @c1 AND ReceiveNo = @n1) OR (CalID = @c2 AND ReceiveNo = @n2)`);
    const same = (a, b) => a && b.HoldCode == a.HoldCode && b.Remarks == a.Remarks && b.UpdatedBy == a.UpdatedBy && b.UpdatedAt === a.UpdatedAt;
    const got = Object.fromEntries(back.recordset.map(r => [r.CalID + '|' + r.ReceiveNo, r]));
    ok(same(got[lab.CalID + '|' + lab.ReceiveNo], lab) && same(got[done.CalID + '|' + done.ReceiveNo], done), 'คืนค่าเดิมครบ', got);
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})();
