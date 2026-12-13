require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบหน้าตามแผน: ภาพรวม, ซ่อม, KPI, การเงิน, อบรม, จัดซื้อ, GP, รอบซื้อซ้ำ แล้วลบข้อมูลทดสอบ */
const { sql, pool } = require('../db');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const USER = 'API Test';
const SKU = 'SKU-PLAN';
const SUP = 'SUP-PLAN';
const COURSE = 'TR-PLAN';
let pass = 0, fail = 0, qn = null, classNo = null, productId = null, growth = null;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };

async function call(path, body) {
  const r = await fetch(BASE + path, body === undefined ? { headers: { 'X-User': encodeURIComponent(USER) } } :
    { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User': encodeURIComponent(USER) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}

(async () => {
  const p = await pool();
  const guard = (await p.request().query("SELECT Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!guard.Kit) { console.error('ไม่ใช่ฐาน TestKit'); process.exit(2); }
  const cid = (await p.request().query(`SELECT TOP 1 CustomerID FROM dbo.St_ItemTrack WHERE CustomerID IS NOT NULL`)).recordset[0].CustomerID;

  async function wipe() {
    if (qn) {
      try {
        await p.request().input('QNNo', sql.NVarChar(30), qn).input('UserName', sql.NVarChar(100), USER).execute('dbo.sp_Qt_DeleteDraft');
      } catch (e) { /* ลบไปแล้ว */ }
    }
    await p.request().input('c', sql.VarChar(20), COURSE).query(`
      IF OBJECT_ID('dbo.Tr_EditHist') IS NOT NULL
        DELETE h FROM dbo.Tr_EditHist h
         WHERE (h.Tbl IN ('CLASS', 'COST') AND h.RowId IN (SELECT c.ClassNo FROM dbo.Tr_Class c JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId WHERE co.CourseCode = @c))
            OR (h.Tbl IN ('REG', 'BILL') AND h.RowId IN (SELECT CONVERT(NVARCHAR(30), g.RegId) FROM dbo.Tr_Registration g JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId WHERE co.CourseCode = @c))
            OR (h.Tbl IN ('ATT', 'RESULT') AND h.RowId IN (SELECT CONVERT(NVARCHAR(30), a.AttendeeId) FROM dbo.Tr_Attendee a JOIN dbo.Tr_Registration g ON g.RegId = a.RegId JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId WHERE co.CourseCode = @c));
      DELETE e FROM dbo.Tr_Evaluation e
        JOIN dbo.Tr_Attendee a ON a.AttendeeId = e.AttendeeId
        JOIN dbo.Tr_Registration g ON g.RegId = a.RegId
        JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
        JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
       WHERE co.CourseCode = @c;
      DELETE f FROM dbo.Tr_LeadFollow f
       WHERE f.CourseId IN (SELECT CourseId FROM dbo.Tr_Course WHERE CourseCode = @c)
          OR f.CustomerId IN (
            SELECT g.CustomerId FROM dbo.Tr_Registration g
            JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
            JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
            WHERE co.CourseCode = @c);
      UPDATE dbo.Tr_Course SET NextCourseId = NULL, PrereqCourseId = NULL WHERE CourseCode = @c;
      UPDATE c SET NextCourseId = NULL FROM dbo.Tr_Course c JOIN dbo.Tr_Course x ON x.CourseId = c.NextCourseId WHERE x.CourseCode = @c;
      UPDATE c SET PrereqCourseId = NULL FROM dbo.Tr_Course c JOIN dbo.Tr_Course x ON x.CourseId = c.PrereqCourseId WHERE x.CourseCode = @c;
      DELETE a FROM dbo.Tr_Attendee a
        JOIN dbo.Tr_Registration g ON g.RegId = a.RegId
        JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
        JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
       WHERE co.CourseCode = @c;
      DELETE g FROM dbo.Tr_Registration g
        JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
        JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
       WHERE co.CourseCode = @c;
      DELETE c FROM dbo.Tr_Class c JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId WHERE co.CourseCode = @c;
      DELETE tc FROM dbo.Tr_TrainerCourse tc JOIN dbo.Tr_Course co ON co.CourseId = tc.CourseId WHERE co.CourseCode = @c;
      DELETE dbo.Tr_Course WHERE CourseCode = @c;`);
    await p.request().input('t', sql.NVarChar(150), 'วิทยากรทดสอบแผน').query(`
      DELETE q FROM dbo.Tr_TrainerQualification q JOIN dbo.Tr_Trainer t ON t.TrainerId = q.TrainerId WHERE t.TrainerName = @t;
      DELETE c FROM dbo.Tr_TrainerCourse c JOIN dbo.Tr_Trainer t ON t.TrainerId = c.TrainerId WHERE t.TrainerName = @t;
      DELETE dbo.Tr_Trainer WHERE TrainerName = @t;`);
    const prod = (await p.request().input('s', sql.VarChar(20), SKU).query(`SELECT ProductId FROM dbo.Pd_Product WHERE Sku = @s`)).recordset[0];
    const id = prod && prod.ProductId;
    if (id) {
      await p.request().input('id', sql.Int, id).input('sup', sql.VarChar(10), SUP).query(`
        DELETE dbo.Pd_GpApproval WHERE ProductId = @id;
        DELETE dbo.Pd_ReorderFollow WHERE ProductId = @id;
        IF OBJECT_ID('dbo.Pd_PoReceiptLine') IS NOT NULL
          DELETE rl FROM dbo.Pd_PoReceiptLine rl JOIN dbo.Pd_PoReceipt rc ON rc.ReceiptId = rl.ReceiptId
            JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = rc.VendorPONo WHERE h.SupplierCode = @sup;
        DELETE rc FROM dbo.Pd_PoReceipt rc JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = rc.VendorPONo WHERE h.SupplierCode = @sup;
        DELETE l FROM dbo.Pd_PurchaseOrderLine l JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = l.VendorPONo
         WHERE l.ProductId = @id OR h.SupplierCode = @sup;
        DELETE dbo.Pd_PurchaseOrder WHERE SupplierCode = @sup;
        DELETE dbo.Pd_SaleLine WHERE ProductId = @id;
        DELETE dbo.Pd_StockMove WHERE ProductId = @id;
        DELETE dbo.Pd_Product WHERE ProductId = @id;`);
    } else {
      await p.request().input('sup', sql.VarChar(10), SUP).query(`
        IF OBJECT_ID('dbo.Pd_PoReceiptLine') IS NOT NULL
          DELETE rl FROM dbo.Pd_PoReceiptLine rl JOIN dbo.Pd_PoReceipt rc ON rc.ReceiptId = rl.ReceiptId
            JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = rc.VendorPONo WHERE h.SupplierCode = @sup;
        DELETE rc FROM dbo.Pd_PoReceipt rc JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = rc.VendorPONo WHERE h.SupplierCode = @sup;
        DELETE l FROM dbo.Pd_PurchaseOrderLine l JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = l.VendorPONo WHERE h.SupplierCode = @sup;
        DELETE dbo.Pd_PurchaseOrder WHERE SupplierCode = @sup;`);
    }
    await p.request().input('s', sql.VarChar(10), SUP).query(`DELETE dbo.Pd_Supplier WHERE SupplierCode = @s`);
  }
  await wipe();
  try {
    let r = await call('/api/crm/overview');
    ok(r.status === 200 && r.body.types.some(x => x.type === 'Calibration') && r.body.dueRecall >= 0, 'ภาพรวมมีงานสอบเทียบ', r.body.types && r.body.types.map(x => x.type));
    r = await call('/api/crm/customers');
    ok(r.status === 200 && r.body.rows.length > 0, 'มีทะเบียนลูกค้า', r.body.rows && r.body.rows.length);
    const one = r.body.rows[0].cid;
    r = await call('/api/crm/customer?cid=' + encodeURIComponent(one));
    ok(r.status === 200 && r.body.customer.cid === one, 'ลูกค้า 360', r.body.customer);
    r = await call('/api/crm/my-work');
    ok(r.status === 200 && Array.isArray(r.body.rows), 'งานของฉัน', r.status);
    r = await call('/api/crm/kpi');
    ok(r.status === 200 && Array.isArray(r.body.groups), 'ไปป์ไลน์ KPI', r.body.error);
    r = await call('/api/account/board');
    ok(r.status === 200 && r.body.won.some(x => x.type === 'Calibration') && typeof r.body.product.gp === 'number', 'แดชบอร์ดการเงิน', r.body.error);
    r = await call('/api/quotation/save', { custName: 'ลูกค้าทดสอบแผน', type: 'Repair', subject: 'Repair Fee', amount: 1000, sale: USER, st: 'DRAFT' });
    qn = r.body.no;
    ok(r.status === 200 && qn, 'เปิดใบซ่อมร่าง', r.body);
    r = await call('/api/crm/repair');
    ok(r.body.rows.some(x => x.no === qn && x.st === 'DRAFT'), 'ใบซ่อมอยู่ในรายการ', qn);
    r = await call('/api/quotation/delete', { no: qn });
    ok(r.status === 200, 'ลบใบซ่อมร่าง', r.body);
    qn = null;

    r = await call('/api/training/course', { code: COURSE, name: 'หลักสูตรทดสอบแผน', hours: 6, publicPrice: 1000, inhousePrice: 8000, seats: 10 });
    ok(r.status === 200 && r.body.code === COURSE, 'สร้างหลักสูตร', r.body);
    const courseId = (await call('/api/training/data')).body.courses.find(c => c.code === COURSE).id;
    r = await call('/api/training/trainer', { name: 'วิทยากรทดสอบแผน', type: 'E', phone: '0812345678', email: 'trainer@example.com', fee: 6000, expertise: 'ไฟฟ้า', courses: [courseId], quals: [{ name: 'ใบรับรองทดสอบ', evidence: 'CERT-1', expire: '2020-01-01' }] });
    const trainerId = r.body.id;
    const saved = (await call('/api/training/data')).body.trainers.find(t => t.id === trainerId);
    ok(r.status === 200 && saved && saved.type === 'E' && saved.fee === 6000 && saved.courses.some(c => c.id === courseId) && saved.quals[0].name === 'ใบรับรองทดสอบ' && saved.quals[0].expire === '2020-01-01', 'ลงทะเบียนวิทยากร', saved);
    const today = new Date().toISOString().slice(0, 10);
    r = await call('/api/training/class', { courseId: (await call('/api/training/data')).body.courses.find(c => c.code === COURSE).id, type: 'P', start: today, seats: 10, trainerId });
    classNo = r.body.no;
    ok(r.status === 200 && classNo, 'เปิดรุ่น', r.body);
    const opened = (await call('/api/training/data')).body.classes.find(c => c.no === classNo);
    ok(opened && opened.warns.some(w => w.type === 'QUAL_EXPIRED'), 'เตือนคุณสมบัติวิทยากรหมดอายุ', opened && opened.warns);
    r = await call('/api/training/register', { classNo, customer: String(cid).slice(0, 20), names: [{ name: 'ผู้เข้าทดสอบ' }] });
    ok(r.status === 200 && r.body.id, 'ลงทะเบียน', r.body);
    const att = (await call('/api/training/data')).body.attendees.find(a => a.classNo === classNo);
    r = await call('/api/training/result', { id: att.id, attended: true, score: 80 });
    ok(r.status === 200, 'บันทึกผลอบรม', r.body);
    r = await call('/api/training/results', { classNo, rows: [{ id: att.id, attended: '1', score: 80, position: 'วิศวกร' }] });
    ok(r.status === 200, 'บันทึกผลทั้งรุ่น', r.body);
    r = await call('/api/training/certificates', { classNo });
    ok(r.status === 200 && r.body.certs.length === 1, 'ออกใบประกาศ', r.body);
    const done = await call('/api/training/data');
    const person = done.body.attendees.find(a => a.classNo === classNo);
    ok(person && person.position === 'วิศวกร' && person.certSt === 'VALID' && person.cert, 'ผู้เรียนมีใบประกาศใช้ได้', person);
    ok(done.body.unpaid.some(g => g.classNo === classNo), 'รุ่นที่จบแล้วยังค้างชำระ', done.body.unpaid);
    r = await call('/api/training/pay', { id: done.body.regs.find(g => g.classNo === classNo).id, status: 'PAID', paidDate: new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10) });
    ok(r.status === 200, 'บันทึกรับเงินแล้ว', r.body);
    r = await call('/api/training/class-cost', { classNo, trainer: 1000, venue: 500, food: 100, doc: 50, other: 0, reason: 'ทดสอบแผน รุ่นจบแล้ว' });
    ok(r.status === 200, 'บันทึกต้นทุนรุ่น', r.body);
    r = await call('/api/training/evaluation', { id: att.id, content: 5, trainer: 4, venue: 3, interest: 'IH', comment: 'ทดสอบ' });
    ok(r.status === 200, 'บันทึกแบบประเมิน', r.body);
    const after = await call('/api/training/data');
    const lead = after.body.leads.find(l => l.type === 'D' && l.cid === String(cid).slice(0, 20));
    ok(!!lead, 'ลูกค้าเป้าหมายกลุ่ม D', after.body.leads.filter(l => l.type === 'D'));
    ok(!after.body.unpaid.some(g => g.classNo === classNo), 'ค้างชำระหายหลังรับเงิน', after.body.unpaid);
    const priced = after.body.classes.find(c => c.no === classNo);
    ok(priced && priced.profit === -650, 'กำไรหลังหักต้นทุน', priced && priced.profit);
    if (lead) {
      r = await call('/api/training/lead', { type: 'D', customer: lead.cid, courseId: lead.courseId, status: 'C', note: 'ทดสอบ' });
      ok(r.status === 200, 'บันทึกติดตามเป้าหมาย', r.body);
    } else ok(false, 'บันทึกติดตามเป้าหมาย', 'ไม่มีกลุ่ม D');
    const year = new Date().getFullYear();
    growth = (await call('/api/training/targets?year=' + year)).body.pct;
    r = await call('/api/training/target', { pct: 12 });
    const grew = await call('/api/training/targets?year=' + year);
    ok(r.status === 200 && grew.body.pct === 12 && Array.isArray(grew.body.months), 'เป้าทีมอบรม', grew.body.pct);
    await call('/api/training/target', { pct: growth });
    growth = null;
    r = await call('/api/training/course', { code: COURSE, name: 'หลักสูตรทดสอบแผน', hours: 6, publicPrice: 1000, inhousePrice: 8000, seats: 10, category: 4, validYears: 2, nextId: null });
    const co = (await call('/api/training/data')).body.courses.find(c => c.code === COURSE);
    ok(r.status === 200 && co && co.category === 4 && co.validYears === 2 && co.categoryName === 'ไฟฟ้า' && co.nextId == null, 'หลักสูตรมีหมวดและอายุใบประกาศ', co);

    r = await call('/api/product/supplier', { code: SUP, name: 'ผู้ขายทดสอบแผน', lead: 7 });
    ok(r.status === 200, 'สร้างผู้ขาย', r.body);
    r = await call('/api/product/product', { sku: SKU, name: 'สินค้าแผน', categoryId: 0, price: 200, rop: 5, cycle: 30, supplier: SUP, unit: 'ชิ้น' });
    productId = r.body.id;
    ok(r.status === 200 && productId, 'สร้างสินค้าสำหรับจัดซื้อ', r.body);
    r = await call('/api/product/purchase');
    ok(r.body.suggest.some(s => s.sku === SKU), 'อยู่ในรายการแนะนำสั่งซื้อ', r.body.suggest.map(s => s.sku));
    r = await call('/api/product/po', { supplier: SUP });
    ok(r.status === 200 && r.body.no, 'สร้างใบสั่งผู้ขาย', r.body);
    const poNo = r.body.no;
    r = await call('/api/procurement/purchase-orders/submit', { no: poNo });
    ok(r.status === 200 && r.body.st === 'APPROVED', 'ใบสั่งยอดน้อยอนุมัติอัตโนมัติ', r.body);
    r = await call('/api/procurement/purchase-orders/send', { no: poNo });
    ok(r.status === 200, 'ส่งใบสั่งให้ผู้ขาย', r.body);
    const po = (await call('/api/product/purchase')).body.orders.find(o => o.no === poNo);
    r = await call('/api/product/receive-po', { no: po.no, doc: po.no, lines: po.lines.map(l => ({ line: l.line, qty: l.qty, cost: l.cost || 10 })) });
    ok(r.status === 200, 'รับของตามใบสั่ง', r.body);
    r = await call('/api/product/gp-request', { id: productId, price: 10, reason: 'ทดสอบแผน' });
    const appr = r.body.id;
    ok(r.status === 200 && appr, 'ขออนุมัติ GP', r.body);
    r = await call('/api/product/gp-decide', { id: appr, decision: 'A' });
    ok(r.status === 200, 'อนุมัติ GP', r.body);
    r = await call('/api/product/issue', { id: productId, qty: 1, price: 200, invoice: 'IV-PLAN', customer: String(cid).slice(0, 20), sale: USER });
    ok(r.status === 200, 'ขายเพื่อให้เกิดรอบซื้อซ้ำ', r.body);
    const due = (await call('/api/product/reorder')).body.rows.find(x => x.sku === SKU);
    ok(!!due, 'ขึ้นรอบซื้อซ้ำ', due && due.sku);
    r = await call('/api/product/reorder', { customer: due.cid, id: due.id, last: due.last, status: 'C', note: 'ทดสอบแผน' });
    ok(r.status === 200, 'บันทึกติดตามรอบซื้อซ้ำ', r.body);
  } catch (e) {
    ok(false, 'ข้อผิดพลาดระหว่างทดสอบ', e.message);
  } finally {
    if (growth != null) { try { await call('/api/training/target', { pct: growth }); } catch (e) { /* คืนค่าเป้าเดิม */ } }
    await wipe();
    const left = (await p.request().input('s', sql.VarChar(20), SKU).query(`SELECT n = COUNT(*) FROM dbo.Pd_Product WHERE Sku = @s`)).recordset[0].n;
    const course = (await p.request().input('c', sql.VarChar(20), COURSE).query(`SELECT n = COUNT(*) FROM dbo.Tr_Course WHERE CourseCode = @c`)).recordset[0].n;
    ok(left === 0 && course === 0, 'ลบข้อมูลทดสอบแล้ว', { left, course });
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})().catch(e => { console.error(e); process.exit(1); });
