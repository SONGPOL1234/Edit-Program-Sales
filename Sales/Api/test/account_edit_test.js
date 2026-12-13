require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบการแก้ / ยกเลิกรายการบัญชี (Database/Account_Edit.sql)
   1 รับเงิน แก้ / ยกเลิก / เดือนปิด / บันทึกพร้อมกันไม่เกินยอด   2 รายจ่าย แก้ / ยกเลิก / สิทธิ์ผู้จัดการ / อนุมัติตรวจเดือนปิด
   3 เดินบัญชี แก้ / ยกเลิก / นำเข้าไม่ซ้ำ / จับคู่ตรวจเดือนปิด      4 ตัดหนี้ ยกเลิกต้องมีเหตุผล ถอนการอนุมัติต้องผู้จัดการ ใบอบรม / ชื่อลูกค้าสินค้า
   5 บันทึกทวงหนี้ แก้ / ลบ                                       6 งบประมาณเก็บค่าเดิม
   ข้อมูลทดสอบมีคำ zz_acedit แล้วลบทิ้งตอนจบ (เดือนที่ปิดชั่วคราวเปิดคืน)
   รัน : npm run test:account-edit     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const TAG = 'zz_acedit';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const ACC = ['ACCOUNT', 'บัญชีแก้ ก'], ACC2 = ['ACCOUNT', 'บัญชีแก้ ข'], MGR = ['SALES_MGR', 'ผู้จัดการแก้บัญชี'];
const hdr = u => ({ 'X-User': encodeURIComponent(u[1]), 'X-Roles': u[0] });
async function get(path, u = ACC) {
  const r = await fetch(BASE + path, { headers: hdr(u) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, u = ACC) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...hdr(u) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const iso = dt => new Date(dt.getTime() - dt.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const TODAY = iso(new Date());
const Y = Number(TODAY.slice(0, 4)), M = Number(TODAY.slice(5, 7));

async function cleanup(p) {
  await p.request().input('T', '%' + TAG + '%').query(`
    DELETE dbo.Ac_EditHist WHERE OldJson LIKE @T OR Reason LIKE @T
      OR (Tbl = 'WRITEOFF' AND RowId IN (SELECT WriteOffId FROM dbo.St_WriteOff WHERE Reason LIKE @T))
      OR (Tbl = 'BUDGET' AND RowId IN (SELECT BudgetId FROM dbo.Ac_Budget WHERE BudgetYear = 2099));
    DELETE dbo.Ac_CashIn WHERE Note LIKE @T;
    DELETE dbo.Ac_Expense WHERE Title LIKE @T;
    DELETE dbo.Ac_BankLine WHERE Detail LIKE @T;
    DELETE dbo.St_WriteOff WHERE Reason LIKE @T;
    DELETE dbo.Ac_CollectLog WHERE Note LIKE @T;
    DELETE dbo.Ac_Budget WHERE BudgetYear = 2099;
    DELETE dbo.Ac_KpiClose WHERE KpiYear = 2000 AND KpiMonth = 1 AND ClosedBy = N'${TAG}';`);
}

(async () => {
  const p = await pool();
  const one = async (q, inp = {}) => { const r = p.request(); for (const [k, v] of Object.entries(inp)) r.input(k, v); return (await r.query(q)).recordset[0]; };
  const openOf = async no => { const r = await one('SELECT A = Amount FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @I', { I: no }); return r ? Number(r.A) : null; };
  let closedNow = false;
  try {
    await cleanup(p);
    const inv = await one(`SELECT TOP 1 InvoiceNo, Biz, A = Amount FROM dbo.v_Ac_OpenInvoice o
      WHERE Amount >= 500 AND NOT EXISTS (SELECT 1 FROM dbo.St_WriteOff w WHERE w.InvoiceNo = o.InvoiceNo AND w.Status IN ('P','A'))
      ORDER BY CASE Biz WHEN 'PRD' THEN 0 ELSE 1 END, InvoiceDate DESC`);
    if (!inv) { console.log('ไม่มีใบค้างชำระ ข้ามการทดสอบ'); return; }
    const open0 = Number(inv.A);

    console.log('1 รับเงิน (' + inv.InvoiceNo + ' ' + inv.Biz + ' ค้าง ' + open0 + ')');
    let r = await post('account/cash', { biz: inv.Biz, invoice: inv.InvoiceNo, date: TODAY, amount: 100, note: TAG + ' cash' });
    ok(r.status === 200 && r.body.id, 'บันทึกรับเงิน', r);
    const cash = r.body.id;
    ok(Math.abs((await openOf(inv.InvoiceNo)) - (open0 - 100)) < 0.01, 'ยอดค้างลดลง 100');
    const list = (await get('account/cash?invoice=' + encodeURIComponent(inv.InvoiceNo))).body.rows || [];
    ok(list.some(x => x.id === cash && x.canEdit), 'รายการรับเงินของใบแสดงและแก้ได้', list);
    r = await post('account/cash', { id: cash, date: TODAY, amount: 150, note: TAG + ' cash' });
    ok(r.status === 400, 'แก้ไม่ใส่เหตุผล (400)', r);
    r = await post('account/cash', { id: cash, date: TODAY, amount: open0 + 1, note: TAG + ' cash', reason: TAG });
    ok(r.status === 400 && /เกินยอด/.test(r.body.error), 'แก้ยอดเกินยอดค้างไม่ได้ (400)', r);
    r = await post('account/cash', { id: cash, date: TODAY, amount: 150, wht: 3, receipt: 'RC-' + TAG, note: TAG + ' cash', reason: TAG + ' ใส่ยอดผิด' });
    ok(r.status === 200, 'แก้ยอดรับเงิน', r);
    ok(Math.abs((await openOf(inv.InvoiceNo)) - (open0 - 150)) < 0.01, 'ยอดค้างคำนวณตามยอดใหม่');
    ok((await one("SELECT n = COUNT(*) FROM dbo.Ac_EditHist WHERE Tbl = 'CASH' AND RowId = @I AND Action = 'EDIT'", { I: cash })).n === 1, 'ค่าเดิมเก็บใน Ac_EditHist');
    await p.request().query(`INSERT dbo.Ac_KpiClose (KpiYear, KpiMonth, ClosedBy) VALUES (2000, 1, N'${TAG}')`);
    r = await post('account/cash', { id: cash, date: '2000-01-15', amount: 150, note: TAG + ' cash', reason: TAG });
    ok(r.status === 400 && /ปิดแล้ว/.test(r.body.error), 'ย้ายไปเดือนที่ปิดแล้วไม่ได้ (400)', r);
    r = await post('account/cash-void', { id: cash, reason: '' });
    ok(r.status === 400, 'ยกเลิกไม่ใส่เหตุผล (400)', r);
    r = await post('account/cash-void', { id: cash, reason: TAG + ' ลงผิดใบ' });
    ok(r.status === 200, 'ยกเลิกรับเงิน', r);
    ok(Math.abs((await openOf(inv.InvoiceNo)) - open0) < 0.01, 'ยอดกลับเป็นหนี้ค้างเท่าเดิม');
    r = await post('account/cash-void', { id: cash, reason: TAG });
    ok(r.status === 400, 'ยกเลิกซ้ำไม่ได้ (400)', r);
    /* สองคนรับเงินเต็มยอดใบเดียวกันพร้อมกัน : ผ่านได้รายการเดียว */
    const both = await Promise.all([ACC, ACC2].map(u => post('account/cash', { biz: inv.Biz, invoice: inv.InvoiceNo, date: TODAY, amount: open0, note: TAG + ' race' }, u)));
    ok(both.filter(x => x.status === 200).length === 1 && both.filter(x => x.status === 400).length === 1, 'บันทึกพร้อมกันเต็มยอด ผ่านรายการเดียว', both.map(x => x.status));
    for (const x of both.filter(y => y.status === 200)) await post('account/cash-void', { id: x.body.id, reason: TAG });
    ok(Math.abs((await openOf(inv.InvoiceNo)) - open0) < 0.01, 'ยกเลิกแล้วยอดค้างเท่าเดิม');

    console.log('2 รายจ่าย');
    r = await post('account/expense', { date: TODAY, payee: 'ผู้ขาย ' + TAG, title: TAG + ' small', amount: 100 });
    const e1 = r.body.id;
    let row = ((await get('account/expenses')).body.rows || []).find(x => x.src === 'BOOK' && x.id === e1);
    ok(row && row.canEdit && row.canVoid, 'รายจ่ายใหม่แก้ / ยกเลิกได้', row);
    r = await post('account/expense', { id: e1, date: TODAY, payee: 'ผู้ขาย ' + TAG, title: TAG + ' small', amount: 120 });
    ok(r.status === 400, 'แก้ไม่ใส่เหตุผล (400)', r);
    r = await post('account/expense', { id: e1, date: TODAY, payee: 'ผู้ขายใหม่ ' + TAG, title: TAG + ' small', amount: 120, reason: 'ใส่ยอดผิด' });
    ok(r.status === 200, 'แก้รายจ่าย', r);
    const x1 = await one('SELECT Payee, A = CAST(Amount AS INT), Status FROM dbo.Ac_Expense WHERE ExpenseId = @I', { I: e1 });
    ok(x1.A === 120 && x1.Payee === 'ผู้ขายใหม่ ' + TAG && x1.Status === 'A', 'ค่าใหม่ในฐาน (ยอดต่ำกว่าเกณฑ์ นับในงบเลย)', x1);
    r = await post('account/expense', { id: e1, date: TODAY, payee: 'ผู้ขายใหม่ ' + TAG, title: TAG + ' small', amount: 25000, reason: 'ยอดจริง' });
    ok(r.status === 200 && (await one('SELECT Status FROM dbo.Ac_Expense WHERE ExpenseId = @I', { I: e1 })).Status === 'P', 'แก้ยอดถึงเกณฑ์ กลับไปรออนุมัติ');
    r = await post('account/expense-approve', { id: e1 }, MGR);
    ok(r.status === 200, 'ผู้จัดการอนุมัติ', r);
    ok((await one('SELECT B = ApprovedBy FROM dbo.Ac_Expense WHERE ExpenseId = @I', { I: e1 })).B === MGR[1], 'เก็บชื่อผู้อนุมัติ');
    r = await post('account/expense-void', { id: e1, reason: 'ไม่ใช้แล้ว' });
    ok(r.status === 400 && /ผู้จัดการ/.test(r.body.error), 'บัญชียกเลิกรายจ่ายที่ผู้จัดการอนุมัติไม่ได้ (400)', r);
    r = await post('account/expense', { id: e1, date: TODAY, payee: 'ผู้ขายใหม่ ' + TAG, title: TAG + ' small', amount: 26000, reason: 'ปรับยอด' });
    const x2 = await one('SELECT Status, B = ApprovedBy FROM dbo.Ac_Expense WHERE ExpenseId = @I', { I: e1 });
    ok(r.status === 200 && x2.Status === 'P' && !x2.B, 'แก้รายการที่อนุมัติแล้ว ต้องอนุมัติใหม่', x2);
    await p.request().input('I', e1).query(`UPDATE dbo.Ac_Expense SET DocNo = N'ZZ-${TAG.slice(-4)}' WHERE ExpenseId = @I`);
    r = await post('account/expense', { id: e1, date: TODAY, payee: 'x ' + TAG, title: TAG + ' small', amount: 1, reason: 'x' });
    ok(r.status === 400 && /ออกเลข/.test(r.body.error), 'ออกเลขเอกสารแล้วแก้ไม่ได้ (400)', r);
    r = await post('account/expense-void', { id: e1, reason: 'x' });
    ok(r.status === 400, 'ออกเลขแล้ว บัญชียกเลิกไม่ได้ (400)', r);
    r = await post('account/expense-void', { id: e1, reason: 'ซื้อซ้ำ' }, MGR);
    ok(r.status === 200, 'ผู้จัดการยกเลิกได้', r);
    ok((await one("SELECT n = COUNT(*) FROM dbo.Ac_EditHist WHERE Tbl = 'EXPENSE' AND RowId = @I", { I: e1 })).n === 4, 'ประวัติ แก้ 3 + ยกเลิก 1');
    r = await post('account/expense', { date: TODAY, payee: 'ผู้ขาย ' + TAG, title: TAG + ' big', amount: 30000 });
    const e2 = r.body.id;
    await p.request().input('Y', Y).input('M', M).query(`INSERT dbo.Ac_KpiClose (KpiYear, KpiMonth, ClosedBy) VALUES (@Y, @M, N'${TAG}')`);
    closedNow = true;
    r = await post('account/expense-approve', { id: e2 }, MGR);
    ok(r.status === 400 && /ปิดแล้ว/.test(r.body.error), 'อนุมัติรายจ่ายของเดือนที่ปิดแล้วไม่ได้ (400)', r);
    await p.request().input('Y', Y).input('M', M).query(`DELETE dbo.Ac_KpiClose WHERE KpiYear = @Y AND KpiMonth = @M AND ClosedBy = N'${TAG}'`);
    closedNow = false;

    console.log('3 เดินบัญชี');
    r = await post('account/bank', { date: TODAY, detail: TAG + ' line', amount: 500 });
    let line = ((await get('account/bank?year=' + Y)).body.rows || []).find(x => x.detail === TAG + ' line');
    r = await post('account/bank', { id: line.id, date: TODAY, detail: TAG + ' line', amount: 550 });
    ok(r.status === 400, 'แก้ไม่ใส่เหตุผล (400)', r);
    r = await post('account/bank', { id: line.id, date: TODAY, detail: TAG + ' line', amount: 550, ref: 'R1', reason: 'ยอดผิด' });
    ok(r.status === 200 && (await one('SELECT A = CAST(Amount AS INT), RefNo FROM dbo.Ac_BankLine WHERE LineId = @I', { I: line.id })).A === 550, 'แก้ยอดเดินบัญชี', r);
    r = await post('account/bank-void', { id: line.id });
    ok(r.status === 400, 'ยกเลิกไม่ใส่เหตุผล (400)', r);
    r = await post('account/bank-void', { id: line.id, reason: 'ซ้ำ' });
    ok(r.status === 200 && !(await one('SELECT LineId FROM dbo.Ac_BankLine WHERE LineId = @I AND IsActive = 1', { I: line.id })), 'ยกเลิกรายการ', r);
    const csv = [`${TODAY},120,${TAG} fee,`, `${TODAY},120,${TAG} fee,`, `${TODAY},-80,${TAG} out,REF9`].join('\n');
    r = await post('account/bank-import', { csv });
    ok(r.status === 200 && r.body.n === 3 && r.body.skipped === 0, 'นำเข้า 3 แถว (แถวซ้ำในไฟล์นับจริง)', r.body);
    r = await post('account/bank-import', { csv });
    ok(r.status === 200 && r.body.n === 0 && r.body.skipped === 3, 'นำเข้าไฟล์เดิมซ้ำ ไม่เพิ่มแถว', r.body);
    r = await post('account/bank-import', { csv: csv + `\n${TODAY},120,${TAG} fee,` });
    ok(r.status === 200 && r.body.n === 1 && r.body.skipped === 3, 'ไฟล์มีแถวเพิ่ม นำเข้าเฉพาะส่วนที่เกิน', r.body);
    r = await post('account/bank', { date: '2000-01-05', detail: TAG + ' old', amount: 1 });
    ok(r.status === 400, 'บันทึกในเดือนที่ปิดไม่ได้ (400)', r);
    await p.request().query(`DELETE dbo.Ac_KpiClose WHERE KpiYear = 2000 AND KpiMonth = 1 AND ClosedBy = N'${TAG}'`);
    await post('account/bank', { date: '2000-01-05', detail: TAG + ' old', amount: 1 });
    const old = await one('SELECT LineId FROM dbo.Ac_BankLine WHERE Detail = @D AND IsActive = 1', { D: TAG + ' old' });
    await p.request().query(`INSERT dbo.Ac_KpiClose (KpiYear, KpiMonth, ClosedBy) VALUES (2000, 1, N'${TAG}')`);
    r = await post('account/bank-match', { id: old.LineId, kind: 'RV', ref: 'X' });
    ok(r.status === 400 && /ปิดแล้ว/.test(r.body.error), 'จับคู่รายการในเดือนที่ปิดไม่ได้ (400)', r);

    console.log('4 ตัดหนี้สูญ');
    r = await post('account/writeoff', { invoice: inv.InvoiceNo, reason: TAG + ' หนี้สูญ' });
    ok(r.status === 200, 'เสนอตัดหนี้', r);
    let wo = await one('SELECT WriteOffId, CustomerID, CustomerName FROM dbo.St_WriteOff WHERE InvoiceNo = @I AND Status = \'P\'', { I: inv.InvoiceNo });
    if (inv.Biz !== 'CAL') ok(wo.CustomerName && wo.CustomerName !== wo.CustomerID, 'ใบ ' + inv.Biz + ' ใช้ชื่อลูกค้าจริง ไม่ใช่รหัส', wo);
    r = await post('account/writeoff-cancel', { id: wo.WriteOffId });
    ok(r.status === 400, 'ยกเลิกไม่ใส่เหตุผล (400)', r);
    r = await post('account/writeoff-cancel', { id: wo.WriteOffId, reason: 'ลูกค้าจะจ่าย' });
    const c1 = await one('SELECT Status, CancelledBy, CancelReason FROM dbo.St_WriteOff WHERE WriteOffId = @I', { I: wo.WriteOffId });
    ok(r.status === 200 && c1.Status === 'X' && c1.CancelledBy === ACC[1] && c1.CancelReason === 'ลูกค้าจะจ่าย', 'ยกเลิกคำขอที่รออยู่ เก็บผู้ยกเลิกและเหตุผล', c1);
    await post('account/writeoff', { invoice: inv.InvoiceNo, reason: TAG + ' หนี้สูญ 2' });
    wo = await one('SELECT WriteOffId FROM dbo.St_WriteOff WHERE InvoiceNo = @I AND Status = \'P\'', { I: inv.InvoiceNo });
    r = await post('account/writeoff-approve', { id: wo.WriteOffId }, MGR);
    ok(r.status === 200, 'ผู้จัดการอนุมัติ', r);
    r = await post('account/writeoff-cancel', { id: wo.WriteOffId, reason: 'ขอถอน' });
    ok(r.status === 400 && /ผู้จัดการ/.test(r.body.error), 'บัญชีถอนการอนุมัติไม่ได้ (400)', r);
    r = await post('account/writeoff-cancel', { id: wo.WriteOffId, reason: 'ลูกค้าจ่ายแล้ว' }, MGR);
    const c2 = await one('SELECT Status, ApprovedBy FROM dbo.St_WriteOff WHERE WriteOffId = @I', { I: wo.WriteOffId });
    ok(r.status === 200 && c2.Status === 'X' && c2.ApprovedBy === MGR[1], 'ผู้จัดการถอนได้ และยังเห็นผู้อนุมัติเดิม', c2);
    const trn = await one(`SELECT TOP 1 InvoiceNo FROM dbo.v_Ac_OpenInvoice o WHERE Biz = 'TRN'
      AND NOT EXISTS (SELECT 1 FROM dbo.St_WriteOff w WHERE w.InvoiceNo = o.InvoiceNo AND w.Status IN ('P','A'))`);
    if (trn) {
      r = await post('account/writeoff', { invoice: trn.InvoiceNo, reason: TAG + ' อบรม' });
      ok(r.status === 200, 'เสนอตัดหนี้ใบอบรมได้', r);
    } else console.log('  (ไม่มีใบอบรมค้าง ข้าม)');

    console.log('5 บันทึกทวงหนี้');
    r = await post('collect/log', { invoice: inv.InvoiceNo, date: TODAY, channel: 'PHONE', result: 'NOANSWER', note: TAG + ' call' });
    ok(r.status === 200, 'บันทึกทวงหนี้', r);
    const lg = r.body.id;
    const logs = (await get('collect/log?invoice=' + encodeURIComponent(inv.InvoiceNo))).body.rows || [];
    ok(logs.some(x => x.id === lg && x.canEdit), 'บันทึกของตัวเองแก้ได้ (canEdit)');
    ok(!((await get('collect/log?invoice=' + encodeURIComponent(inv.InvoiceNo), ACC2)).body.rows || []).find(x => x.id === lg).canEdit, 'คนอื่นเห็นแต่แก้ไม่ได้');
    r = await post('collect/log-edit', { id: lg, date: TODAY, channel: 'EMAIL', result: 'NOANSWER', note: TAG + ' call' }, ACC2);
    ok(r.status === 400, 'บัญชีคนอื่นแก้ไม่ได้ (400)', r);
    r = await post('collect/log-edit', { id: lg, date: TODAY, channel: 'EMAIL', result: 'PROMISE', promise: TODAY, promiseAmt: 10, note: TAG + ' call', reason: 'ลงผลผิด' });
    const l2 = await one('SELECT Channel, Result, A = CAST(PromiseAmt AS INT) FROM dbo.Ac_CollectLog WHERE LogID = @I', { I: lg });
    ok(r.status === 200 && l2.Channel === 'EMAIL' && l2.Result === 'PROMISE' && l2.A === 10, 'แก้ช่องทาง / ผล / วันนัดจ่าย', l2);
    r = await post('collect/log-edit', { id: lg, date: TODAY, channel: 'EMAIL', result: 'NOANSWER', promise: TODAY, note: TAG + ' call' });
    ok(r.status === 400, 'ผลที่ไม่ใช่นัดจ่ายใส่วันนัดไม่ได้ (400)', r);
    r = await post('collect/log-void', { id: lg, reason: '' }, MGR);
    ok(r.status === 400, 'ลบไม่ใส่เหตุผล (400)', r);
    r = await post('collect/log-void', { id: lg, reason: 'ลงผิดใบ' }, MGR);
    ok(r.status === 200 && !(await one('SELECT LogID FROM dbo.Ac_CollectLog WHERE LogID = @I', { I: lg })), 'ผู้จัดการลบบันทึกได้', r);
    ok((await one("SELECT n = COUNT(*) FROM dbo.Ac_EditHist WHERE Tbl = 'COLLECT' AND RowId = @I", { I: lg })).n === 2, 'แก้ + ลบ เก็บในประวัติ');

    console.log('6 งบประมาณ');
    await post('account/budget', { year: 2099, month: 1, income: 1000, expense: 500 });
    r = await post('account/budget', { year: 2099, month: 1, income: 2000, expense: 500 });
    const b = await one('SELECT BudgetId FROM dbo.Ac_Budget WHERE BudgetYear = 2099 AND BudgetMonth = 1');
    const h = await one("SELECT n = COUNT(*), J = MAX(OldJson) FROM dbo.Ac_EditHist WHERE Tbl = 'BUDGET' AND RowId = @I", { I: b.BudgetId });
    ok(r.status === 200 && h.n === 1 && /"Income":1000/.test(h.J), 'แก้งบเก็บค่าเดิม', h);
    await post('account/budget', { year: 2099, month: 1, income: 2000, expense: 500 });
    ok((await one("SELECT n = COUNT(*) FROM dbo.Ac_EditHist WHERE Tbl = 'BUDGET' AND RowId = @I", { I: b.BudgetId })).n === 1, 'บันทึกค่าเดิมซ้ำไม่เพิ่มประวัติ');
  } catch (e) {
    fail++; console.log('  FAIL ข้อผิดพลาด', e.stack || e.message);
  } finally {
    try {
      if (closedNow) await p.request().input('Y', Y).input('M', M).query(`DELETE dbo.Ac_KpiClose WHERE KpiYear = @Y AND KpiMonth = @M AND ClosedBy = N'${TAG}'`);
      await cleanup(p);
    } catch (e) { fail++; console.log('  FAIL ลบข้อมูลทดสอบ', e.message); }
    console.log(`\nผล : ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})();
