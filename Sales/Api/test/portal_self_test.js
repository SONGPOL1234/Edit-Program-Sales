require('./_auth');
/* ลูกค้าทำเองในพอร์ทัล (ขั้น 50 Portal_SelfService.sql) : ตอบราคาซ่อม และสมัครอบรมรุ่นสาธารณะ
   รัน : npm run test:portal-self  (ต้องเปิดเซิร์ฟเวอร์)  ข้อมูลที่สร้างถูกลบ และขั้นงานซ่อมคืนค่าเดิมตอนจบ */
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000');
const API = BASE + '/api/';
const { sql, pool } = require('../db');

let pass = 0, fail = 0;
const ok = (cond, name, extra) => {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 500)); }
};
const hdr = roles => roles ? { 'X-User': encodeURIComponent('ทดสอบพอร์ทัล ' + roles), 'X-Roles': roles } : {};
async function get(path, roles) {
  const r = await fetch(API + path, { headers: hdr(roles) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, roles) {
  const r = await fetch(API + path, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, hdr(roles)), body: JSON.stringify(body || {}) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

(async () => {
  const p = await pool();
  const tokens = [];
  let job = null, oldStage = null, mark = {}, regIds = [];
  try {
    if (!(await p.request().query("SELECT ok = CASE WHEN OBJECT_ID('dbo.sp_Cust_PortalRepairDecide') IS NULL THEN 0 ELSE 1 END")).recordset[0].ok) {
      console.log('ข้าม : ยังไม่ได้ติดตั้ง Portal_SelfService.sql'); return;
    }
    mark = (await p.request().query(`SELECT
      acc = ISNULL((SELECT MAX(AcceptId) FROM dbo.Qt_CustomerAccept), 0), hist = ISNULL((SELECT MAX(HistID) FROM dbo.Qt_StatusHist), 0),
      ev = ISNULL((SELECT MAX(EventId) FROM dbo.Sys_WorkflowEvent), 0), reg = ISNULL((SELECT MAX(RegId) FROM dbo.Tr_Registration), 0)`)).recordset[0];

    console.log('ตอบราคาซ่อม');
    /* ใบซ่อมที่ยังไม่ตอบ ไม่ปิด ตั้งขั้นเป็น "รอลูกค้าอนุมัติ" ชั่วคราว */
    job = (await p.request().query(`
      SELECT TOP 1 j.QNNo, j.CustomerID, s.Stage FROM dbo.v_Qt_RepairJob j JOIN dbo.Qt_RepairStage s ON s.QNNo = j.QNNo
      WHERE j.QStatus NOT IN ('LOST', 'CANCELLED') AND NOT EXISTS (SELECT 1 FROM dbo.Cust_PortalRepairDecision x WHERE x.QNNo = j.QNNo)
        AND NOT EXISTS (SELECT 1 FROM dbo.Qt_CustomerAccept a WHERE a.QNNo = j.QNNo)
      ORDER BY j.QNNo`)).recordset[0];
    if (!job) { console.log('ข้าม : ไม่มีใบซ่อมให้ทดสอบ'); return; }
    oldStage = job.Stage;
    await p.request().input('No', sql.NVarChar(30), job.QNNo).query("UPDATE dbo.Qt_RepairStage SET Stage = 'QUOTE' WHERE QNNo = @No");
    const other = (await p.request().input('C', sql.NVarChar(20), job.CustomerID).query(
      "SELECT TOP 1 QNNo FROM dbo.Qt_Quotation WHERE QuotationType = N'Repair' AND CustomerID <> @C ORDER BY QNNo")).recordset[0];

    let r = await post('crm/portal-link', { cid: job.CustomerID, purpose: 'HUB', days: 7 }, 'SALES_MGR');
    ok(r.status === 200 && r.body.token, 'สร้างลิงก์ HUB', r.body);
    const token = r.body.token; tokens.push(token);
    r = await get('portal/repairs?token=' + token);
    const row = (r.body.rows || []).find(x => x.no === job.QNNo);
    ok(r.status === 200 && row && row.wait === true && !row.decision, 'ใบซ่อมรอตอบราคาขึ้นในพอร์ทัล', r.body.rows);
    r = await get('portal/repairs?token=nope');
    ok(r.status >= 400, 'token ผิด : ไม่ได้ข้อมูล', r.status);

    const base = { token, no: job.QNNo, contact: 'คุณลูกค้า ทดสอบ' };
    r = await post('portal/repair-decision', { ...base, contact: '', decision: 'APPROVE' });
    ok(r.status === 400 && /ชื่อ/.test(r.body.error || ''), 'ไม่มีชื่อผู้ตอบ : 400', r.body);
    r = await post('portal/repair-decision', { ...base, decision: 'DECLINE', note: '' });
    ok(r.status === 400 && /เหตุผล/.test(r.body.error || ''), 'ไม่อนุมัติต้องมีเหตุผล', r.body);
    r = await post('portal/repair-decision', { ...base, decision: 'MAYBE' });
    ok(r.status === 400, 'คำตอบที่ไม่รู้จัก : 400', r.body);
    if (other) {
      r = await post('portal/repair-decision', { ...base, no: other.QNNo, decision: 'APPROVE' });
      ok(r.status === 400 && /ไม่พบ/.test(r.body.error || ''), 'ตอบใบของลูกค้าอื่นไม่ได้', r.body);
    }
    r = await post('portal/repair-decision', { ...base, decision: 'APPROVE', note: 'ซ่อมได้เลย' });
    ok(r.status === 200, 'ลูกค้าอนุมัติราคาซ่อม', r.body);
    r = await post('portal/repair-decision', { ...base, decision: 'DECLINE', note: 'เปลี่ยนใจ' });
    ok(r.status === 400 && /ตอบใบนี้ไปแล้ว/.test(r.body.error || ''), 'ตอบซ้ำไม่ได้', r.body);
    const acc = (await p.request().input('No', sql.NVarChar(30), job.QNNo).query('SELECT n = COUNT(*) FROM dbo.Qt_CustomerAccept WHERE QNNo = @No')).recordset[0].n;
    ok(acc === 1, 'อนุมัติแล้วบันทึกเป็นลูกค้าอนุมัติใบ (Qt_CustomerAccept)', acc);
    const nt = (await p.request().input('No', sql.NVarChar(30), job.QNNo).query(`
      SELECT n = COUNT(*) FROM dbo.Sys_Notify n JOIN dbo.Sys_UserRole r ON r.LoginName = n.LoginName AND r.RoleCode = 'SALES_MGR' AND r.IsActive = 1
      WHERE n.Kind = 'REPAIR_OK' AND n.DocRef = @No AND n.Source = 'PORTAL'`)).recordset[0].n;
    ok(nt >= 1, 'แจ้งผู้จัดการฝ่ายขายทันที', nt);
    r = await get('portal/repairs?token=' + token);
    const done = (r.body.rows || []).find(x => x.no === job.QNNo);
    ok(done && done.decision === 'APPROVE' && done.wait === false && done.by === 'คุณลูกค้า ทดสอบ', 'พอร์ทัลแสดงว่าอนุมัติแล้ว', done);

    console.log('สมัครอบรม');
    const cust = (await p.request().query(`
      SELECT TOP 1 p.CustomerNo FROM dbo.Cus_Party p
      WHERE p.IsActive = 1 AND p.CreditLimit IS NULL AND NOT EXISTS (SELECT 1 FROM dbo.v_Ac_OpenInvoice o WHERE o.CustomerID = p.CustomerNo)
        AND NOT EXISTS (SELECT 1 FROM dbo.Cus_Succession s WHERE s.FromNo = p.CustomerNo)
      ORDER BY p.CustomerNo`)).recordset[0];
    const cls = (await p.request().query('SELECT TOP 1 ClassNo, SeatsLeft, Price FROM dbo.v_Cust_PortalClass WHERE SeatsLeft >= 3 ORDER BY StartDate')).recordset[0];
    if (!cust || !cls) { console.log('ข้าม : ไม่มีลูกค้าที่ไม่ค้างหนี้ หรือไม่มีรุ่นเปิดรับ'); return; }
    r = await post('crm/portal-link', { cid: cust.CustomerNo, purpose: 'HUB', days: 7 }, 'SALES_MGR');
    const t2 = r.body.token; tokens.push(t2);
    r = await get('portal/classes?token=' + t2);
    ok(r.status === 200 && r.body.rows.some(x => x.no === cls.ClassNo && x.left === cls.SeatsLeft), 'เห็นรุ่นสาธารณะที่ยังรับสมัคร', r.body.rows && r.body.rows.slice(0, 3));
    const tb = { token: t2, classNo: cls.ClassNo, contact: 'คุณประสานงาน', phone: '0811111111', names: [{ name: 'ผู้เรียน หนึ่ง', position: 'ช่าง', email: 'a@example.com' }, { name: 'ผู้เรียน สอง' }] };
    r = await post('portal/training-register', { ...tb, names: [] });
    ok(r.status === 400, 'ไม่มีรายชื่อ : 400', r.body);
    r = await post('portal/training-register', { ...tb, phone: '', email: '' });
    ok(r.status === 400 && /โทรศัพท์หรืออีเมล/.test(r.body.error || ''), 'ต้องมีโทรหรืออีเมล', r.body);
    r = await post('portal/training-register', { ...tb, names: Array.from({ length: 11 }, (_, i) => ({ name: 'คน ' + i })) });
    ok(r.status === 400 && /10 คน/.test(r.body.error || ''), 'เกิน 10 คน : 400', r.body);
    r = await post('portal/training-register', { ...tb, classNo: 'NO-SUCH' });
    ok(r.status === 400, 'รุ่นที่ไม่เปิดรับ : 400', r.body);
    r = await post('portal/training-register', tb);
    ok(r.status === 200 && r.body.id > 0, 'ลูกค้าสมัครอบรม 2 คน', r.body);
    if (r.body.id) regIds.push(r.body.id);
    const g = (await p.request().input('Id', sql.Int, r.body.id || 0).query(`
      SELECT g.Source, g.Amount, Pax = (SELECT COUNT(*) FROM dbo.Tr_Attendee a WHERE a.RegId = g.RegId) FROM dbo.Tr_Registration g WHERE g.RegId = @Id`)).recordset[0];
    ok(g && g.Source === 'WEB' && g.Pax === 2 && Number(g.Amount) === Number(cls.Price) * 2, 'ลงทะเบียนที่มา WEB ราคาตามรุ่น × 2', g);
    r = await post('portal/training-register', tb);
    ok(r.status === 400 && /เพิ่งส่ง/.test(r.body.error || ''), 'ส่งซ้ำทันทีไม่ได้', r.body);
    r = await get('portal/classes?token=' + t2);
    ok((r.body.mine || []).some(x => x.id === regIds[0] && x.pax === 2) && r.body.rows.find(x => x.no === cls.ClassNo).left === cls.SeatsLeft - 2,
      'ใบสมัครของฉันขึ้น และที่นั่งเหลือลดลง 2', r.body.mine);
    const nt2 = (await p.request().input('D', sql.NVarChar(80), String(regIds[0])).query(`
      SELECT n = COUNT(*) FROM dbo.Sys_Notify n JOIN dbo.Sys_UserRole r ON r.LoginName = n.LoginName AND r.RoleCode = 'STAFF' AND r.IsActive = 1
      WHERE n.Kind = 'TRAIN_WEB' AND n.DocRef = @D`)).recordset[0].n;
    ok(nt2 >= 1, 'แจ้งเจ้าหน้าที่ว่ามีใบสมัครจากพอร์ทัล', nt2);
  } catch (e) {
    fail++; console.log('  FAIL ข้อผิดพลาด', e.message);
  } finally {
    if (job) {
      await p.request().input('No', sql.NVarChar(30), job.QNNo).input('St', sql.VarChar(10), oldStage)
        .input('A', sql.Int, mark.acc).input('H', sql.Int, mark.hist).input('E', sql.Int, mark.ev).query(`
        DELETE dbo.Sys_Notify WHERE Kind IN ('REPAIR_OK', 'REPAIR_NO') AND DocRef = @No;
        DELETE dbo.Cust_PortalRepairDecision WHERE QNNo = @No;
        DELETE dbo.Qt_CustomerAccept WHERE QNNo = @No AND AcceptId > @A;
        DELETE dbo.Qt_StatusHist WHERE QNNo = @No AND HistID > @H;
        DELETE dbo.Sys_WorkflowEvent WHERE RefNo = @No AND EventId > @E;
        UPDATE dbo.Qt_RepairStage SET Stage = @St WHERE QNNo = @No;`);
    }
    if (regIds.length || mark.reg != null) {
      await p.request().input('R', sql.Int, mark.reg || 0).query(`
        DECLARE @ids TABLE (Id INT); INSERT @ids SELECT RegId FROM dbo.Cust_PortalTrainReg WHERE RegId > @R;
        DELETE dbo.Sys_Notify WHERE Kind = 'TRAIN_WEB' AND DocRef IN (SELECT CONVERT(NVARCHAR(12), Id) FROM @ids);
        DELETE dbo.Cust_PortalTrainReg WHERE RegId IN (SELECT Id FROM @ids);
        DELETE dbo.Tr_Attendee WHERE RegId IN (SELECT Id FROM @ids);
        DELETE dbo.Tr_Registration WHERE RegId IN (SELECT Id FROM @ids);`);
    }
    for (const tk of tokens) await p.request().input('T', sql.Char(32), tk).query('DELETE dbo.Cust_PortalLink WHERE Token = @T');
    console.log(`\nพอร์ทัลลูกค้าทำเอง : ${pass} PASS, ${fail} FAIL`);
    await p.close();
    process.exit(fail ? 1 : 0);
  }
})();
