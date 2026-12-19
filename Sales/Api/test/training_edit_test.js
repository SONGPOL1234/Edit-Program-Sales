require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบการแก้ / ยกเลิกงานอบรม (Database/Training_Edit.sql)
   1 ยอดล็อกเมื่อวางบิล (ส่วนลด เพิ่มคน ถอนตัว ย้ายรุ่น ยกเลิกใบ)     2 ล้างการวางบิล / ถอยจากรับเงิน เหตุผล ผู้จัดการ รับบางส่วน เดือนปิด
   3 ยกเลิกรุ่นที่มีใบวางบิลค้าง                                  4 ยกเลิกใบประกาศไม่เปิดรุ่น แก้ได้เฉพาะคนที่ใบถูกยกเลิก
   5 แก้การลงทะเบียน เพิ่มคน ยกเลิกทั้งใบ                           6 ปฏิเสธ / ถอนคำขอส่วนลด
   7 รับบางส่วนเข้ารายรับ (v_Ac_Receipt)                         8 /pay ไม่ผ่านแล้วไม่มีอะไรเปลี่ยน
   9 ต้นทุนรุ่น ผลอบรม เก็บประวัติ วิทยากรสอนซ้อนวัน sp_Tr_SetPay ปิด
   ข้อมูลทดสอบ : หลักสูตร ZZTE* วิทยากร / ใบแจ้งหนี้ / เหตุผลมีคำ zz_tredit ลบทิ้งตอนจบ
   รัน : npm run test:training-edit     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const TAG = 'zz_tredit';
const CODE = 'ZZTE' + Date.now().toString(36).slice(-5).toUpperCase();
const INV = 'ZZTE-' + Date.now().toString(36).toUpperCase();

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const STAFF = ['STAFF', 'ทดสอบแก้อบรม เจ้าหน้าที่'], STAFF2 = ['STAFF', 'ทดสอบแก้อบรม เจ้าหน้าที่ 2'];
const ACC = ['ACCOUNT', 'ทดสอบแก้อบรม บัญชี'], MGR = ['SALES_MGR', 'ทดสอบแก้อบรม ผู้จัดการ'];
const hdr = u => ({ 'X-User': encodeURIComponent(u[1]), 'X-Roles': u[0] });
async function get(path, u = MGR) {
  const r = await fetch(BASE + path, { headers: hdr(u) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, u = MGR) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...hdr(u) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const iso = dt => new Date(dt.getTime() - dt.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const plus = n => iso(new Date(Date.now() + n * 864e5));
const TODAY = plus(0);

async function cleanup(p) {
  await p.request().input('C', sql.VarChar(30), 'ZZTE%').input('I', sql.NVarChar(30), 'ZZTE-%').input('T', '%' + TAG + '%').query(`
    DECLARE @cls TABLE (ClassNo VARCHAR(20));
    INSERT @cls SELECT c.ClassNo FROM dbo.Tr_Class c JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId WHERE co.CourseCode LIKE @C;
    DECLARE @reg TABLE (RegId INT);
    INSERT @reg SELECT RegId FROM dbo.Tr_Registration WHERE ClassNo IN (SELECT ClassNo FROM @cls);
    DECLARE @att TABLE (AttendeeId INT);
    INSERT @att SELECT AttendeeId FROM dbo.Tr_Attendee WHERE RegId IN (SELECT RegId FROM @reg);
    DELETE dbo.Tr_EditHist WHERE ChangedBy LIKE N'ทดสอบแก้อบรม%' OR Reason LIKE @T
       OR (Tbl IN ('CLASS', 'COST') AND RowId IN (SELECT ClassNo FROM @cls))
       OR (Tbl IN ('REG', 'BILL') AND RowId IN (SELECT CONVERT(NVARCHAR(30), RegId) FROM @reg))
       OR (Tbl IN ('ATT', 'RESULT') AND RowId IN (SELECT CONVERT(NVARCHAR(30), AttendeeId) FROM @att));
    DELETE dbo.Ac_EditHist WHERE Tbl = 'CASH' AND (Reason LIKE @T OR OldJson LIKE N'%ZZTE-%');
    DELETE dbo.Ac_CashIn WHERE Biz = 'TRN' AND InvoiceNo LIKE @I;
    DELETE dbo.Tr_CertVoid WHERE AttendeeId IN (SELECT AttendeeId FROM @att);
    DELETE dbo.Tr_AttendDay WHERE AttendeeId IN (SELECT AttendeeId FROM @att);
    DELETE dbo.Tr_Evaluation WHERE AttendeeId IN (SELECT AttendeeId FROM @att);
    DELETE dbo.Tr_Attendee WHERE AttendeeId IN (SELECT AttendeeId FROM @att);
    DELETE dbo.Tr_Registration WHERE RegId IN (SELECT RegId FROM @reg);
    IF OBJECT_ID('dbo.Crm_Activity') IS NOT NULL
        DELETE a FROM dbo.Crm_Activity a JOIN @cls c ON a.Subject = N'รุ่นอบรม ' + c.ClassNo + N' ยกเลิก';
    IF OBJECT_ID('dbo.Sys_Notify') IS NOT NULL
        DELETE n FROM dbo.Sys_Notify n JOIN @cls c ON n.Kind = 'TRAIN_CANCEL' AND n.DocRef LIKE c.ClassNo + N':%';
    DELETE dbo.Tr_EvalLink WHERE ClassNo IN (SELECT ClassNo FROM @cls);
    DELETE dbo.Tr_Class WHERE ClassNo IN (SELECT ClassNo FROM @cls);
    DELETE dbo.Tr_TrainerCourse WHERE TrainerId IN (SELECT TrainerId FROM dbo.Tr_Trainer WHERE TrainerName LIKE @T)
       OR CourseId IN (SELECT CourseId FROM dbo.Tr_Course WHERE CourseCode LIKE @C);
    DELETE dbo.Tr_TrainerQualification WHERE TrainerId IN (SELECT TrainerId FROM dbo.Tr_Trainer WHERE TrainerName LIKE @T);
    DELETE dbo.Tr_Trainer WHERE TrainerName LIKE @T;
    DELETE dbo.Tr_Course WHERE CourseCode LIKE @C;`);
}

(async () => {
  const p = await pool();
  const one = async (q, inp = {}) => { const r = p.request(); for (const [k, v] of Object.entries(inp)) r.input(k, v); return (await r.query(q)).recordset[0]; };
  const regOf = id => one(`SELECT g.*, Pax = (SELECT COUNT(*) FROM dbo.Tr_Attendee x WHERE x.RegId = g.RegId AND x.Status = 'A') FROM dbo.Tr_Registration g WHERE g.RegId = @Id`, { Id: id });
  const hist = async (tbl, id, action) => (await one(`SELECT n = COUNT(*) FROM dbo.Tr_EditHist WHERE Tbl = @T AND RowId = @R AND (@A IS NULL OR Action = @A)`,
    { T: tbl, R: String(id), A: action || null })).n;
  const recOf = async no => Number((await one(`SELECT A = ISNULL(SUM(Amount), 0) FROM dbo.v_Ac_Receipt WHERE Biz = 'TRN' AND InvoiceNo = @I`, { I: no })).A);
  try {
    await cleanup(p);
    const custs = (await p.request().query(`
      SELECT TOP 2 CustomerNo FROM dbo.Cus_Party p WHERE p.IsActive = 1 AND p.CreditLimit IS NULL
        AND LEN(p.CustomerNo) <= 20 AND NOT EXISTS (SELECT 1 FROM dbo.Cus_Succession s WHERE s.FromNo = p.CustomerNo)
      ORDER BY CustomerNo`)).recordset.map(r => r.CustomerNo.trim());
    if (custs.length < 2) { console.log('ไม่มีลูกค้าให้ทดสอบ ข้าม'); return; }
    const [C1, C2] = custs;
    const sale = (await one(`SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID`) || {}).SaleName;

    console.log('0 เตรียมหลักสูตร วิทยากร รุ่น (' + CODE + ')');
    let r = await post('training/course', { code: CODE, name: 'หลักสูตร ' + TAG, hours: 6, publicPrice: 1000, inhousePrice: 9000, seats: 10 }, STAFF);
    ok(r.status === 200 && r.body.id, 'สร้างหลักสูตร', r);
    const courseId = r.body.id;
    r = await post('training/trainer', { name: 'วิทยากร ' + TAG, type: 'E', courses: [courseId] }, STAFF);
    ok(r.status === 200 && r.body.id, 'สร้างวิทยากร', r);
    const trainer = r.body.id;
    const open = async (body) => (await post('training/class', { courseId, type: 'P', days: 1, seats: 10, ...body }, STAFF));
    r = await open({ start: plus(30), trainerId: trainer });
    const A = r.body.no;
    ok(r.status === 200 && A, 'เปิดรุ่น A', r);
    r = await open({ start: plus(40) });
    const B = r.body.no;
    ok(r.status === 200 && B, 'เปิดรุ่น B', r);

    console.log('9 วิทยากรสอนซ้อนวัน');
    r = await open({ start: plus(30), trainerId: trainer });
    ok(r.status === 400 && /วิทยากร/.test(r.body.error || ''), 'เปิดรุ่นใหม่วันเดียวกับรุ่นที่วิทยากรสอนอยู่ไม่ได้', r);
    r = await post('training/class-save', { classNo: B, start: plus(30), days: 1, seats: 10, trainerId: trainer }, STAFF);
    ok(r.status === 400, 'แก้รุ่นให้วิทยากรซ้อนวันไม่ได้', r);
    r = await post('training/class-save', { classNo: B, start: plus(40), days: 1, seats: 10, trainerId: trainer }, STAFF);
    ok(r.status === 200, 'วันไม่ซ้อนใช้วิทยากรคนเดียวกันได้', r);
    ok(await hist('CLASS', B, 'EDIT') >= 1, 'แก้รุ่นเก็บค่าเดิม');

    console.log('5 ลงทะเบียน แก้ เพิ่มคน');
    r = await post('training/register', { classNo: A, customer: C1, names: [{ name: 'ผู้เรียน 1' }, { name: 'ผู้เรียน 2' }, { name: 'ผู้เรียน 3' }], allowOverdue: true });
    ok(r.status === 200 && r.body.id, 'ลงทะเบียน 3 คน', r);
    const R1 = r.body.id;
    ok(Number((await regOf(R1)).Amount) === 3000, 'ยอด 3,000');
    r = await post('training/reg-add', { id: R1, names: [{ name: 'ผู้เรียน 4' }] }, STAFF);
    ok(r.status === 200 && Number((await regOf(R1)).Amount) === 4000 && (await regOf(R1)).Pax === 4, 'เพิ่มคนในใบเดิม ยอดเพิ่มตามราคารุ่น', r);
    r = await post('training/reg-edit', { id: R1, source: 'WEB' }, STAFF);
    ok(r.status === 400, 'แก้การลงทะเบียนต้องมีเหตุผล', r);
    r = await post('training/reg-edit', { id: R1, source: 'WEB', refer: 'ไม่มีชื่อนี้ ' + TAG, reason: TAG }, STAFF);
    ok(r.status === 400, 'ผู้แนะนำต้องเป็น Sale ในระบบ', r);
    r = await post('training/reg-edit', { id: R1, customer: C2, source: 'WEB', refer: sale, reason: TAG + ' แก้ใบ' }, STAFF);
    let g = await regOf(R1);
    ok(r.status === 200 && g.CustomerId.trim() === C2 && g.Source === 'WEB' && g.ReferSaleName === sale, 'แก้ลูกค้า ที่มา ผู้แนะนำ', r);
    ok(await hist('REG', R1, 'EDIT') === 1, 'เก็บค่าเดิมของใบ');
    r = await post('training/reg-edit', { id: R1, customer: C1, reason: TAG }, ['SALE', 'ทดสอบแก้อบรม Sale']);
    ok(r.status === 403, 'Sale แก้การลงทะเบียนไม่ได้', r);
    await post('training/reg-edit', { id: R1, customer: C1, reason: TAG }, STAFF);

    console.log('6 ส่วนลด : ถอน / ปฏิเสธ / อนุมัติ');
    r = await post('training/discount', { id: R1, amount: 3500, reason: TAG }, STAFF);
    ok(r.status === 200 && (await regOf(R1)).DiscountStatus === 'P', 'ขอส่วนลด', r);
    r = await post('training/discount-reject', { id: R1, reason: TAG }, STAFF2);
    ok(r.status === 400, 'คนอื่นที่ไม่ใช่ผู้จัดการถอนคำขอไม่ได้', r);
    r = await post('training/discount-reject', { id: R1, reason: TAG + ' ถอน' }, STAFF);
    ok(r.status === 200 && (await regOf(R1)).DiscountStatus === 'X', 'ผู้ขอถอนคำขอได้', r);
    r = await post('training/discount-approve', { id: R1 });
    ok(r.status === 400, 'อนุมัติคำขอที่ถอนแล้วไม่ได้', r);
    await post('training/discount', { id: R1, amount: 3500, reason: TAG }, STAFF);
    r = await post('training/discount-reject', { id: R1, reason: TAG + ' ไม่อนุมัติ' });
    ok(r.status === 200 && (await regOf(R1)).DiscountStatus === 'R' && Number((await regOf(R1)).Amount) === 4000, 'ผู้จัดการปฏิเสธ ยอดไม่เปลี่ยน', r);
    await post('training/discount', { id: R1, amount: 3600, reason: TAG }, STAFF);
    r = await post('training/discount-approve', { id: R1 });
    ok(r.status === 200 && Number((await regOf(R1)).Amount) === 3600, 'อนุมัติแล้วยอดเป็นยอดหลังลด', r);
    ok(await hist('REG', R1, 'DISC_OK') === 1 && await hist('REG', R1, 'DISC_NO') === 2, 'ประวัติส่วนลดครบ');

    console.log('8 /pay ไม่ผ่านแล้วไม่มีอะไรเปลี่ยน');
    r = await post('training/pay', { id: R1, status: 'INV', invoice: INV, invoiceDate: TODAY, received: 99999, paidDate: TODAY }, ACC);
    g = await regOf(R1);
    ok(r.status === 400 && g.PayStatus === '' && g.InvoiceNo == null, 'รับเกินยอด : การวางบิลถูกย้อนด้วย', { r, g });
    const closed = await one(`SELECT TOP 1 D = CONVERT(CHAR(10), DATEFROMPARTS(KpiYear, KpiMonth, 15), 23) FROM dbo.Ac_KpiClose ORDER BY KpiYear DESC, KpiMonth DESC`);
    if (closed) {
      r = await post('training/pay', { id: R1, status: 'INV', invoice: INV, invoiceDate: closed.D }, ACC);
      ok(r.status === 400, 'วางบิลย้อนเข้าเดือนที่ปิดบัญชีไม่ได้ (' + closed.D + ')', r);
    }

    console.log('1 วางบิลแล้วยอดล็อก');
    r = await post('training/pay', { id: R1, status: 'INV', invoice: INV, invoiceDate: TODAY }, ACC);
    ok(r.status === 200 && (await regOf(R1)).PayStatus === 'INV', 'วางบิล', r);
    const att = (await p.request().input('R', sql.Int, R1).query(`SELECT AttendeeId FROM dbo.Tr_Attendee WHERE RegId = @R ORDER BY AttendeeId`)).recordset.map(x => x.AttendeeId);
    for (const [path, body, name, u] of [
      ['training/discount', { id: R1, amount: 3000, reason: TAG }, 'ขอส่วนลด', STAFF],
      ['training/reg-add', { id: R1, names: [{ name: 'เพิ่ม' }] }, 'เพิ่มคน', STAFF],
      ['training/attendee', { id: att[0], action: 'CANCEL', reason: TAG }, 'ถอนตัว', STAFF],
      ['training/attendee', { id: att[0], action: 'MOVE', toClass: B, reason: TAG }, 'ย้ายรุ่น', STAFF],
      ['training/reg-cancel', { id: R1, reason: TAG }, 'ยกเลิกทั้งใบ', STAFF],
      ['training/reg-edit', { id: R1, customer: C2, reason: TAG }, 'เปลี่ยนลูกค้า', STAFF],
    ]) { r = await post(path, body, u); ok(r.status === 400, name + 'หลังวางบิลไม่ได้', r); }
    ok(Number((await regOf(R1)).Amount) === 3600 && (await regOf(R1)).Pax === 4, 'ยอดและจำนวนคนไม่เปลี่ยน');
    r = await post('training/attendee', { id: att[0], action: 'NAME', name: 'ผู้เรียน 1 ชื่อใหม่', reason: TAG }, STAFF);
    ok(r.status === 200 && await hist('ATT', att[0], 'NAME') === 1, 'เปลี่ยนชื่อได้ (ไม่เปลี่ยนยอด) เก็บชื่อเดิม', r);

    console.log('7 / 2 รับบางส่วน ล้างการวางบิล');
    r = await post('training/pay', { id: R1, status: 'INV', invoice: INV, invoiceDate: TODAY, received: 1000, paidDate: TODAY }, ACC);
    ok(r.status === 200 && (await regOf(R1)).PayStatus === 'INV', 'รับบางส่วน 1,000 ใบยังค้าง', r);
    ok(await recOf(INV) === 1000, 'รับบางส่วนเข้ารายรับอบรม (v_Ac_Receipt)', await recOf(INV));
    r = await post('training/pay', { id: R1, status: '', reason: TAG }, ACC);
    ok(r.status === 400 && /รับเงินบางส่วน/.test(r.body.error || ''), 'มีรับบางส่วน ล้างการวางบิลไม่ได้', r);
    r = await post('training/pay', { id: R1, status: 'INV', invoice: INV + 'X', invoiceDate: TODAY }, ACC);
    ok(r.status === 400, 'มีรับบางส่วน เปลี่ยนเลขใบไม่ได้', r);
    r = await post('training/pay', { id: R1, status: 'INV', invoice: INV, invoiceDate: TODAY, received: 2600, paidDate: TODAY }, ACC);
    g = await regOf(R1);
    ok(r.status === 200 && g.PayStatus === 'PAID', 'รับส่วนที่เหลือครบ : เป็นรับเงินแล้ว (นับรวมรับครั้งก่อน)', { r, g });
    ok(await recOf(INV) === 3600, 'รายรับรวมเท่ายอดใบ ไม่นับซ้ำ', await recOf(INV));
    r = await post('training/pay', { id: R1, status: 'INV', invoice: INV, invoiceDate: TODAY }, ACC);
    ok(r.status === 400, 'ถอยจากรับเงินต้องมีเหตุผล', r);
    r = await post('training/pay', { id: R1, status: 'INV', invoice: INV, invoiceDate: TODAY, reason: TAG }, ACC);
    ok(r.status === 400 && /ผู้จัดการ/.test(r.body.error || ''), 'ถอยจากรับเงินต้องเป็นผู้จัดการ', r);
    r = await post('training/pay', { id: R1, status: '', reason: TAG });
    ok(r.status === 400, 'ผู้จัดการก็ล้างไม่ได้ถ้ายังมีรับบางส่วน', r);
    r = await post('training/pay', { id: R1, status: 'INV', invoice: INV, invoiceDate: TODAY, reason: TAG + ' ถอย' });
    ok(r.status === 200 && (await regOf(R1)).PayStatus === 'INV', 'ผู้จัดการถอยเป็นวางบิลได้', r);
    const cash = (await get('account/cash?invoice=' + encodeURIComponent(INV), ACC)).body.rows || [];
    ok(cash.length === 2, 'หน้าบัญชีเห็นรับเงิน 2 รายการ', cash);
    for (const c of cash) await post('account/cash-void', { id: c.id, reason: TAG + ' ยกเลิกรับ' }, ACC);
    ok(await recOf(INV) === 0, 'ยกเลิกรับเงินแล้วรายรับหาย');
    r = await post('training/pay', { id: R1, status: '', reason: TAG + ' ล้าง' }, ACC);
    g = await regOf(R1);
    ok(r.status === 200 && g.PayStatus === '' && g.InvoiceNo == null, 'บัญชีล้างการวางบิลได้เมื่อไม่มีรับเงินค้าง', r);
    ok(await hist('BILL', R1, 'CLEAR') === 2, 'ล้าง / ถอยเก็บค่าเดิมพร้อมเหตุผล', await hist('BILL', R1, 'CLEAR'));

    console.log('1 / 5 หลังล้างแล้วแก้ได้');
    r = await post('training/attendee', { id: att[3], action: 'CANCEL', reason: TAG }, STAFF);
    g = await regOf(R1);
    ok(r.status === 200 && g.Pax === 3 && Number(g.Amount) === 2700, 'ถอนตัวก่อนเริ่ม : ยอดลดรายหัว', g);
    r = await post('training/attendee', { id: att[2], action: 'MOVE', toClass: B, reason: TAG }, STAFF);
    g = await regOf(R1);
    ok(r.status === 200 && g.Pax === 2 && Number(g.Amount) === 1800, 'ย้ายรุ่น : แยกใบใหม่ไปรุ่น B', g);
    ok(await hist('REG', R1, 'CANCEL') === 1 && await hist('REG', R1, 'MOVE') === 1, 'ถอนตัว / ย้ายรุ่นเก็บค่าเดิม');
    r = await post('training/reg-cancel', { id: R1 }, STAFF);
    ok(r.status === 400, 'ยกเลิกทั้งใบต้องมีเหตุผล', r);
    r = await post('training/reg-cancel', { id: R1, reason: TAG }, STAFF);
    g = await regOf(R1);
    ok(r.status === 200 && g.Pax === 0 && Number(g.Amount) === 0, 'ยกเลิกทั้งใบก่อนเริ่ม : ทุกคนถอนตัว ยอดเป็น 0', g);

    console.log('3 ยกเลิกรุ่นที่มีใบวางบิลค้าง');
    r = await post('training/class', { courseId, type: 'I', start: plus(50), days: 1, customer: C1 }, STAFF);
    const IH = r.body.no;
    r = await post('training/register', { classNo: IH, customer: C1, names: [{ name: 'ผู้เรียน In-house' }], allowOverdue: true });
    const R3 = r.body.id;
    ok(r.status === 200 && Number((await regOf(R3)).Amount) === 9000, 'ลงทะเบียนรุ่น In-house', r);
    await post('training/pay', { id: R3, status: 'INV', invoice: INV + 'I', invoiceDate: TODAY }, ACC);
    r = await post('training/class-cancel', { classNo: IH, reason: TAG }, STAFF);
    ok(r.status === 400 && (await one(`SELECT Status FROM dbo.Tr_Class WHERE ClassNo = @C`, { C: IH })).Status === 'OPEN', 'ยกเลิกรุ่นไม่ได้เมื่อมีใบวางบิลค้าง', r);
    await post('training/pay', { id: R3, status: '', reason: TAG }, ACC);
    r = await post('training/class-cancel', { classNo: IH, reason: TAG }, STAFF);
    ok(r.status === 200 && await hist('CLASS', IH, 'CANCEL') === 1, 'ล้างการวางบิลแล้วยกเลิกรุ่นได้ เก็บค่าเดิม', r);

    console.log('4 ยกเลิกใบประกาศไม่เปิดรุ่น');
    r = await open({ start: plus(-3) });
    const D = r.body.no;
    r = await post('training/register', { classNo: D, customer: C1, names: [{ name: 'คนผ่าน 1' }, { name: 'คนผ่าน 2' }], allowOverdue: true });
    const RD = r.body.id;
    const dAtt = (await p.request().input('R', sql.Int, RD).query(`SELECT AttendeeId FROM dbo.Tr_Attendee WHERE RegId = @R ORDER BY AttendeeId`)).recordset.map(x => x.AttendeeId);
    r = await post('training/results', { classNo: D, rows: dAtt.map(id => ({ id, attended: '1', score: 80 })) }, STAFF);
    ok(r.status === 200, 'บันทึกผล', r);
    r = await post('training/certificates', { classNo: D }, STAFF);
    ok(r.status === 200 && r.body.certs.length === 2, 'ออกใบประกาศ 2 ใบ', r);
    r = await post('training/void-cert', { id: dAtt[0], reason: TAG }, STAFF);
    const st = (await one(`SELECT Status FROM dbo.Tr_Class WHERE ClassNo = @C`, { C: D })).Status;
    ok(r.status === 200 && st === 'DONE', 'ยกเลิกใบประกาศ : รุ่นยังจบอยู่', st);
    r = await post('training/register', { classNo: D, customer: C1, names: [{ name: 'มาใหม่' }], allowOverdue: true });
    ok(r.status === 400, 'รุ่นที่จบแล้วลงทะเบียนเพิ่มไม่ได้', r);
    r = await post('training/result', { id: dAtt[1], attended: true, score: 70 }, STAFF);
    ok(r.status === 400, 'คนที่ยังมีใบประกาศแก้ผลไม่ได้', r);
    r = await post('training/attendee', { id: dAtt[1], action: 'NAME', name: 'ชื่อใหม่', reason: TAG }, STAFF);
    ok(r.status === 400, 'คนที่ยังมีใบประกาศเปลี่ยนชื่อไม่ได้', r);
    r = await post('training/attendee', { id: dAtt[0], action: 'NAME', name: 'คนผ่าน 1 แก้ชื่อ', reason: TAG }, STAFF);
    ok(r.status === 200, 'คนที่ใบถูกยกเลิกเปลี่ยนชื่อได้', r);
    r = await post('training/attendee', { id: dAtt[0], action: 'CANCEL', reason: TAG }, STAFF);
    ok(r.status === 400, 'รุ่นที่จบแล้วถอนตัวไม่ได้', r);
    r = await post('training/results', { classNo: D, rows: [{ id: dAtt[0], attended: '1', score: 90 }, { id: dAtt[1], attended: '1', score: 80 }] }, STAFF);
    ok(r.status === 200, 'บันทึกผลทั้งรุ่น : แถวที่ไม่เปลี่ยนข้ามไป แก้ได้เฉพาะคนที่ใบถูกยกเลิก', r);
    ok(await hist('RESULT', dAtt[0]) === 1 && await hist('RESULT', dAtt[1]) === 0, 'ผลที่แก้เก็บค่าเดิม');
    r = await post('training/results', { classNo: D, rows: [{ id: dAtt[1], attended: '1', score: 85 }] }, STAFF);
    ok(r.status === 400, 'แก้คะแนนคนที่มีใบประกาศผ่านบันทึกทั้งรุ่นไม่ได้', r);
    r = await post('training/certificates', { classNo: D }, STAFF);
    const certs = await one(`SELECT n = COUNT(*), nm = MAX(CASE WHEN AttendeeId = @A THEN FullName END) FROM dbo.Tr_Attendee WHERE RegId = @R AND CertNo IS NOT NULL`, { R: RD, A: dAtt[0] });
    ok(r.status === 200 && certs.n === 2 && certs.nm === 'คนผ่าน 1 แก้ชื่อ', 'ออกใบใหม่ด้วยชื่อที่แก้', certs);

    console.log('9 ต้นทุนรุ่น');
    r = await post('training/class-cost', { classNo: D, trainer: 0, venue: 0, food: 0, doc: 0, other: 0 }, STAFF);
    ok(r.status === 200 && await hist('COST', D) === 0, 'ค่าเดิมไม่เปลี่ยน : ไม่ถามเหตุผล ไม่เก็บประวัติ', r);
    r = await post('training/class-cost', { classNo: D, trainer: 5000, venue: 0, food: 0, doc: 0, other: 0 }, STAFF);
    ok(r.status === 400, 'แก้ต้นทุนรุ่นที่จบแล้วต้องมีเหตุผล', r);
    r = await post('training/class-cost', { classNo: D, trainer: 5000, venue: 0, food: 0, doc: 0, other: 0, reason: TAG }, STAFF);
    ok(r.status === 200 && await hist('COST', D) === 1, 'มีเหตุผลแก้ได้ เก็บค่าเดิม', r);
    r = await post('training/class-cost', { classNo: B, trainer: 100, venue: 0, food: 0, doc: 0, other: 0 }, STAFF);
    ok(r.status === 200, 'รุ่นที่เปิดอยู่แก้ต้นทุนได้ไม่ต้องมีเหตุผล', r);

    console.log('9 ของเดิม');
    const sp = await p.request().input('RegId', sql.Int, RD).input('PayStatus', sql.VarChar(5), 'PAID').execute('dbo.sp_Tr_SetPay').then(() => 'ok', e => e.number);
    ok(sp === 51517, 'sp_Tr_SetPay ปิดแล้ว', sp);
  } catch (e) { fail++; console.log('ERROR', e); }
  finally {
    await cleanup(p).catch(e => { fail++; console.log('ลบข้อมูลทดสอบไม่ได้', e.message); });
    const left = await one(`SELECT n = (SELECT COUNT(*) FROM dbo.Tr_Course WHERE CourseCode LIKE 'ZZTE%') + (SELECT COUNT(*) FROM dbo.Ac_CashIn WHERE InvoiceNo LIKE 'ZZTE-%')
      + (SELECT COUNT(*) FROM dbo.Tr_EditHist WHERE ChangedBy LIKE N'ทดสอบแก้อบรม%' OR Reason LIKE N'%${TAG}%')`).catch(() => ({ n: -1 }));
    ok(left.n === 0, 'ไม่มีข้อมูลทดสอบค้าง', left);
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    await p.close();
    process.exitCode = fail ? 1 : 0;
  }
})();
