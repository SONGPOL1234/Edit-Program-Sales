/* จำลองข้อมูลโมดูลอื่น (CRM / อบรม / ซ่อม / การเงิน / KPI) ชุดละ 10
   ต้องมีเซิร์ฟเวอร์เปิดอยู่ และฐานมี dbo.zz_TestKit
   รัน : node tools/seed-modules-demo.js
   ลบ : node tools/seed-modules-demo.js --wipe
   ป้าย ZZMOD · ใช้คู่กับ tools/seed-empty-demo.js (สินค้า/จัดซื้อ) */
process.env.BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000';
require('../test/_auth');
const { pool, sql } = require('../db');

const TAG = 'ZZMOD';
const N = 10;
const wipeOnly = process.argv.includes('--wipe');
const BASE = process.env.BASE_URL + '/api/';
const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const today = iso(new Date());
const dayAgo = n => iso(new Date(Date.now() - n * 864e5));
const dayAhead = n => iso(new Date(Date.now() + n * 864e5));

const H = (roles, who) => ({
  'X-User': encodeURIComponent(who || `${TAG} ${roles}`),
  'X-Roles': roles,
});
async function post(path, body, roles, who) {
  const r = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...H(roles, who) },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(`${path}: ${j.error || r.status}`);
  return j;
}
async function get(path, roles, who) {
  const r = await fetch(BASE + path, { headers: H(roles, who) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(`GET ${path}: ${j.error || r.status}`);
  return j;
}

async function wipe(p) {
  console.log('ลบข้อมูล ' + TAG + ' …');
  await p.request().input('T', sql.NVarChar(100), TAG + '%').query(`
    SET NOCOUNT ON;
    DELETE dbo.Kpi_ProcessLog WHERE Note LIKE @T;
    DELETE dbo.Ac_CollectLog WHERE Note LIKE @T OR CreatedBy LIKE @T;
    DELETE h FROM dbo.Ac_EditHist h WHERE h.Tbl = 'EXPENSE' AND h.RowId IN (
      SELECT CONVERT(NVARCHAR(40), ExpenseId) FROM dbo.Ac_Expense WHERE Title LIKE @T);
    DELETE dbo.Ac_Expense WHERE Title LIKE @T;

    DELETE dbo.Kpi_CsatSurveyHist WHERE SurveyID IN (SELECT SurveyID FROM dbo.Kpi_CsatSurvey WHERE Comment LIKE @T);
    DELETE dbo.Kpi_CsatSurvey WHERE Comment LIKE @T;
    DELETE dbo.Kpi_Complaint WHERE Description LIKE @T;

    DELETE dbo.Crm_ActivityHist WHERE ActivityID IN (SELECT ActivityID FROM dbo.Crm_Activity WHERE Subject LIKE @T);
    DELETE dbo.Crm_Activity WHERE Subject LIKE @T;
    DELETE dbo.Cus_ServiceContractHist WHERE ContractId IN (SELECT ContractId FROM dbo.Cus_ServiceContract WHERE Title LIKE @T);
    DELETE dbo.Cus_ServiceContract WHERE Title LIKE @T;
    DELETE dbo.Crm_OppVoid WHERE Title LIKE @T;
    DELETE dbo.Crm_OppHist WHERE OppID IN (SELECT OppID FROM dbo.Crm_Opportunity WHERE Title LIKE @T);
    DELETE dbo.Crm_Opportunity WHERE Title LIKE @T;

    DELETE a FROM dbo.Tr_Attendee a
      JOIN dbo.Tr_Registration g ON g.RegId = a.RegId
      JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
      JOIN dbo.Tr_Course o ON o.CourseId = c.CourseId
      WHERE o.CourseCode LIKE N'ZZM%';
    DELETE g FROM dbo.Tr_Registration g
      JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
      JOIN dbo.Tr_Course o ON o.CourseId = c.CourseId
      WHERE o.CourseCode LIKE N'ZZM%';
    DELETE c FROM dbo.Tr_Class c JOIN dbo.Tr_Course o ON o.CourseId = c.CourseId WHERE o.CourseCode LIKE N'ZZM%';
    DELETE dbo.Tr_TrainerCourse WHERE CourseId IN (SELECT CourseId FROM dbo.Tr_Course WHERE CourseCode LIKE N'ZZM%');
    DELETE dbo.Tr_Course WHERE CourseCode LIKE N'ZZM%';

    DECLARE @q TABLE(QNNo NVARCHAR(30));
    INSERT @q SELECT QNNo FROM dbo.Qt_Quotation WHERE Subject LIKE @T AND QuotationType = N'Repair';
    DELETE s FROM dbo.Qt_RepairSend s JOIN @q q ON q.QNNo = s.QNNo;
    DELETE p2 FROM dbo.Qt_RepairPart p2 JOIN @q q ON q.QNNo = p2.QNNo;
    DELETE r FROM dbo.Qt_RepairStage r JOIN @q q ON q.QNNo = r.QNNo;
    DELETE h FROM dbo.Qt_StatusHist h JOIN @q q ON q.QNNo = h.QNNo;
    DELETE i FROM dbo.Qt_QuotationItem i JOIN @q q ON q.QNNo = i.QNNo;
    UPDATE q SET QStatus = N'DRAFT' FROM dbo.Qt_Quotation q JOIN @q x ON x.QNNo = q.QNNo;
  `);
  const nos = (await p.request().input('T', sql.NVarChar(100), TAG + '%').query(`
    SELECT QNNo FROM dbo.Qt_Quotation WHERE Subject LIKE @T AND QuotationType = N'Repair'`)).recordset;
  for (const row of nos) {
    try {
      await p.request().input('QNNo', sql.NVarChar(30), row.QNNo).execute('dbo.sp_Qt_DeleteDraft');
    } catch (_) {
      await p.request().input('No', sql.NVarChar(30), row.QNNo).query('DELETE dbo.Qt_Quotation WHERE QNNo = @No');
    }
  }
  console.log('ลบแล้ว');
}

async function seed(p) {
  const custs = (await p.request().query(`
    SELECT TOP 20 CustomerNo, AccountName FROM dbo.Cus_Party
    WHERE IsActive = 1 AND MergedInto IS NULL ORDER BY CustomerNo`)).recordset;
  if (custs.length < 1) throw new Error('ไม่มีลูกค้า');
  const sales = (await p.request().query(`
    SELECT TOP 20 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID`)).recordset.map(r => r.SaleName);
  if (sales.length < 1) throw new Error('ไม่มี Sale');
  const openInv = (await p.request().query(`
    SELECT TOP 20 InvoiceNo, CustomerID, Amount FROM dbo.v_Ac_OpenInvoice ORDER BY Due`)).recordset;
  const quality = await get('crm/quality', 'SALES_MGR');
  const cat = (quality.categories && quality.categories[0] && quality.categories[0].code) || 'OTHER';
  const kpiPack = await get('kpi/process-log?year=' + today.slice(0, 4), 'SALES_MGR');
  const kpiPeople = kpiPack.people || [];
  const kpiTopics = kpiPack.topics || [];

  const summary = {};

  console.log('1) ไปป์ไลน์ 10');
  for (let i = 1; i <= N; i++) {
    const c = custs[(i - 1) % custs.length];
    await post('pipeline/save', {
      title: `${TAG} ดีล #${i}`,
      cid: c.CustomerNo,
      source: i % 2 ? 'PHONE' : 'WEB',
      value: 50000 * i,
      prob: 20 + (i * 5) % 60,
      close: dayAhead(30 + i),
      owner: sales[(i - 1) % sales.length],
    }, 'SALES_MGR');
  }
  summary.pipeline = N;

  console.log('2) บันทึกการติดต่อ CRM 10');
  for (let i = 1; i <= N; i++) {
    const c = custs[(i - 1) % custs.length];
    await post('crm/activity', {
      cid: c.CustomerNo,
      kind: i % 2 ? 'CALL' : 'VISIT',
      date: dayAgo(i),
      subject: `${TAG} ติดต่อ #${i}`,
      detail: `จำลองการติดต่อครั้งที่ ${i}`,
      next: dayAhead(i + 3),
      nextAction: 'โทรตาม',
    }, 'SALES_MGR');
  }
  summary.activity = N;

  console.log('3) สัญญาบริการลูกค้า 10');
  for (let i = 1; i <= N; i++) {
    const c = custs[(i - 1) % custs.length];
    await post('crm/contract', {
      cid: c.CustomerNo,
      title: `${TAG} สัญญาบริการ #${i}`,
      start: `${2025 + (i % 2)}-01-01`,
      end: `${2025 + (i % 2)}-12-31`,
      amount: 80000 * i,
      next: dayAhead(60 + i),
      note: `จำลอง ${TAG}`,
    }, 'SALES_MGR');
  }
  summary.contracts = N;

  console.log('4) CSAT 10');
  for (let i = 1; i <= N; i++) {
    const c = custs[(i - 1) % custs.length];
    await post('crm/csat', {
      date: dayAgo(i),
      cid: c.CustomerNo,
      overall: 1 + (i % 5),
      channel: i % 2 ? 'PHONE' : 'EMAIL',
      comment: `${TAG} csat #${i}`,
    }, 'SALES_MGR');
  }
  summary.csat = N;

  console.log('5) ข้อร้องเรียน 10');
  for (let i = 1; i <= N; i++) {
    const c = custs[(i - 1) % custs.length];
    await post('crm/complaint', {
      date: dayAgo(i),
      cid: c.CustomerNo,
      category: cat,
      text: `${TAG} ข้อร้องเรียน #${i}`,
      status: i % 3 ? 'OPEN' : 'INVEST',
      cause: i % 3 === 0 ? `${TAG} สาเหตุ` : undefined,
      correction: i % 3 === 0 ? `${TAG} แก้ไข` : undefined,
      sales: i % 4 === 0,
    }, 'SALES_MGR');
  }
  summary.complaints = N;

  console.log('6) อบรม: หลักสูตร+รุ่น+ลงทะเบียน 10');
  let regs = 0;
  for (let i = 1; i <= N; i++) {
    const code = `ZZM${String(i).padStart(2, '0')}`;
    await post('training/course', {
      code, name: `${TAG} หลักสูตร #${i}`, hours: 6, publicPrice: 3500 + i * 100, inhousePrice: 25000, seats: 15,
    }, 'STAFF,SALES_MGR');
    const data = await get('training/data', 'STAFF,SALES_MGR');
    const course = (data.courses || []).find(x => x.code === code);
    if (!course) throw new Error('ไม่พบหลักสูตร ' + code);
    const cls = await post('training/class', {
      courseId: course.id, type: 'P', start: dayAhead(14 + i), seats: 15,
    }, 'STAFF,SALES_MGR');
    const classNo = cls.classNo || cls.no || cls.id;
    const c = custs[(i - 1) % custs.length];
    try {
      await post('training/register', {
        classNo, customer: c.CustomerNo, names: [{ name: `ผู้เรียน ${TAG} ${i}` }], allowOverdue: true,
      }, 'SALES_MGR');
      regs++;
    } catch (e) {
      console.log('   ข้ามลงทะเบียน', code, e.message);
    }
  }
  summary.courses = N;
  summary.regs = regs;

  console.log('7) งานซ่อม 10 (รับเครื่อง)');
  let repairs = 0;
  for (let i = 1; i <= N; i++) {
    const c = custs[(i - 1) % custs.length];
    const q = await post('quotation/save', {
      custId: c.CustomerNo,
      custName: c.AccountName,
      type: 'Repair',
      subject: `${TAG} งานซ่อม #${i}`,
      amount: 3000 + i * 200,
      sale: sales[(i - 1) % sales.length],
      st: 'DRAFT',
    }, 'SALE,SALES_MGR');
    const no = q.no;
    if (!no) throw new Error('เปิดใบซ่อมไม่ได้');
    try {
      await post('repair/stage', {
        no, stage: 'RECV', tech: 'ช่างจำลอง', model: `Model-${i}`, serial: `SN-${TAG}-${i}`,
        sender: 'ผู้ส่งจำลอง', symptom: `อาการเสีย #${i}`, returnDue: dayAhead(7 + i),
      }, 'STAFF,SALES_MGR');
      repairs++;
    } catch (e) {
      console.log('   ข้ามรับเครื่อง', no, e.message);
    }
  }
  summary.repairs = repairs;

  console.log('8) บันทึกทวงหนี้ 10');
  let collects = 0;
  const invs = openInv.length ? openInv : [];
  for (let i = 1; i <= N; i++) {
    if (!invs.length) break;
    const inv = invs[(i - 1) % invs.length];
    try {
      await post('collect/log', {
        invoice: inv.InvoiceNo,
        date: dayAgo(Math.min(i, 20)),
        channel: i % 2 ? 'PHONE' : 'LINE',
        result: 'NOANSWER',
        note: `${TAG} ทวงหนี้ #${i}`,
      }, 'ACCOUNT,SALES_MGR');
      collects++;
    } catch (e) {
      console.log('   ข้ามทวง', inv.InvoiceNo, e.message);
    }
  }
  summary.collect = collects;

  console.log('9) ค่าใช้จ่าย 10');
  for (let i = 1; i <= N; i++) {
    await post('account/expense', {
      date: dayAgo(i),
      payee: `${TAG} ผู้รับเงิน #${i}`,
      title: `${TAG} ค่าใช้จ่าย #${i}`,
      amount: 500 + i * 150,
      note: `จำลอง ${TAG}`,
    }, 'ACCOUNT,SALES_MGR');
  }
  summary.expense = N;

  console.log('10) เหตุการณ์ KPI 10');
  const codes = ['AD_MEET', 'AD_INFO', 'AD_GEAR', 'RTN_RATE'];
  let plogs = 0;
  for (let i = 1; i <= N; i++) {
    const code = codes[(i - 1) % codes.length];
    const topic = kpiTopics.find(t => t.code === code) || { groups: ['AD', 'A2', 'G2'] };
    const poolPeople = kpiPeople.filter(p => (topic.groups || []).includes(p.group));
    const sale = (poolPeople[(i - 1) % Math.max(poolPeople.length, 1)] || {}).name;
    if (!sale) { console.log('   ข้าม KPI', code, 'ไม่มีคนในกลุ่ม'); continue; }
    try {
      await post('kpi/process-log', {
        code,
        date: dayAgo(i),
        sale,
        passed: i % 3 !== 0,
        note: `${TAG} KPI #${i}`,
        ref: `${TAG}-${i}`,
      }, 'SALES_MGR', `${TAG} MGR`);
      plogs++;
    } catch (e) {
      console.log('   ข้าม KPI', code, sale, e.message);
    }
  }
  summary.processLog = plogs;

  console.log('\nสรุป seed โมดูลอื่น', summary);
  console.log('ดูได้ที่: /pipeline/ · /customers/ · /training/ · /repair/ · /finance/ · /kpi/events.html · /my-work/');
}

(async () => {
  const p = await pool();
  const db = (await p.request().query("SELECT Db = DB_NAME(), Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  console.log('ฐาน', db.Db, db.Kit ? '(TestKit)' : '');
  if (!db.Kit) { console.error('ปฏิเสธ: seed ได้เฉพาะฐานที่มี dbo.zz_TestKit'); process.exit(2); }
  try {
    await fetch(BASE + 'health').then(r => { if (!r.ok) throw new Error(r.status); });
  } catch (e) {
    console.error('เซิร์ฟเวอร์ไม่ตอบที่', process.env.BASE_URL, '- เปิด npm start ก่อน');
    process.exit(2);
  }
  await wipe(p);
  if (wipeOnly) { process.exit(0); return; }
  await seed(p);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
