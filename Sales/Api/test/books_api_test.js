require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* สมุดรายจ่าย งบประมาณ สถานะลูกค้า และโอนกลุ่ม 1 : เขียนแล้วคืนค่าเดิม เฉพาะฐาน TestKit */
const { sql, pool } = require('../db');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const USER = 'API Test';
const TITLE = 'รายจ่ายทดสอบสมุด';
const NOTE = 'ทดสอบโอนกลุ่ม 1';
const STNOTE = 'ทดสอบสถานะลูกค้า';
let pass = 0, fail = 0;
let expenseId = null, partyId = null, transferId = null, statusParty = null, statusBefore = null, g1Before = null, units = [], gear = [];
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
  try {
    const saved = await call('/api/account/expense', { date: '2099-12-01', payee: 'ผู้ทดสอบ', title: TITLE, amount: 250, note: 'ทดสอบ' });
    ok(saved.status === 200 && saved.body.id, 'บันทึกรายจ่าย', saved.body);
    expenseId = saved.body.id;
    const list = await call('/api/account/expenses');
    const row = list.body.rows.find(x => x.id === expenseId);
    ok(row && row.amount === 250 && list.body.jobs.some(j => !j.qn && !j.classNo && j.amount >= 250), 'รายจ่ายโผล่ในรายการและกลุ่มไม่ผูกงาน', row);
    const badQn = await call('/api/account/expense', { date: '2099-12-01', payee: 'ผู้ทดสอบ', title: TITLE, amount: 1, qn: 'QN-NO-SUCH' });
    ok(badQn.status === 400, 'ใบเสนอราคาที่ไม่มีถูกปฏิเสธ', badQn.body);
    const both = await call('/api/account/expense', { date: '2099-12-01', payee: 'ผู้ทดสอบ', title: TITLE, amount: 1, qn: 'QN-NO-SUCH', classNo: 'TR-NO' });
    ok(both.status === 400, 'ผูกทั้งใบเสนอราคาและรุ่นอบรมไม่ได้', both.body);
    const gone = await call('/api/account/expense-void', { id: expenseId, reason: 'ทดสอบ' });
    ok(gone.status === 200, 'ยกเลิกรายจ่าย', gone.body);
    const after = await call('/api/account/expenses');
    ok(!after.body.rows.some(x => x.id === expenseId), 'รายจ่ายที่ยกเลิกไม่โผล่ในรายการ');

    const year = 2099, month = 12;
    const budget = await call('/api/account/budget', { year, month, income: 8000, expense: 2500, note: 'งบทดสอบ' });
    ok(budget.status === 200, 'บันทึกงบเดือน', budget.body);
    const board = await call('/api/account/budget?year=2099');
    const dec = board.body.months.find(x => x.month === 12);
    ok(dec && dec.budgetIncome === 8000 && dec.budgetExpense === 2500 && dec.income === 0, 'งบเทียบกับรับจริงของปีที่ยังไม่มี RV', dec);
    const neg = await call('/api/account/budget', { year, month, income: -1, expense: 0 });
    ok(neg.status === 400, 'งบติดลบถูกปฏิเสธ', neg.body);

    statusParty = (await p.request().query(`
      SELECT TOP (1) PartyID, CustomerNo, CustomerStatus, StatusReasonCode, StatusCompetitor, StatusManual, StatusDate
      FROM dbo.Cus_Party WHERE IsActive = 1 ORDER BY CustomerNo
    `)).recordset[0];
    statusBefore = { ...statusParty };
    const noReason = await call('/api/crm/customer-status', { cid: statusParty.CustomerNo, status: 'LOST', note: STNOTE });
    ok(noReason.status === 400, 'เสียลูกค้าโดยไม่มีเหตุผลถูกปฏิเสธ', noReason.body);
    const lost = await call('/api/crm/customer-status', { cid: statusParty.CustomerNo, status: 'LOST', reason: 'PRICE', note: STNOTE });
    ok(lost.status === 200, 'ตั้งสถานะเสียลูกค้า', lost.body);
    const view = await call('/api/crm/customer?cid=' + encodeURIComponent(statusParty.CustomerNo));
    ok(view.body.customer && view.body.customer.status === 'LOST' && view.body.customer.reason === 'PRICE', 'ลูกค้า 360 แสดงสถานะ', view.body.customer);

    const sales = await call('/api/crm/sales?group=G1');
    ok(sales.status === 200 && sales.body.rows.length >= 2, 'มีผู้ดูแลกลุ่ม 1 อย่างน้อยสองคน', sales.body.rows && sales.body.rows.length);
    const picked = (await p.request().query(`
      SELECT TOP (1) p.PartyID, p.CustomerNo, p.SaleID
      FROM dbo.Cus_Party p
      WHERE p.IsActive = 1 AND p.SaleID IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM dbo.v_Kpi_Won w WHERE w.CustomerID = p.CustomerNo AND w.BizGroup = 'G1')
        AND NOT EXISTS (
          SELECT 1 FROM dbo.Rc_Equipment eq
          JOIN dbo.Rc_RecallTask t ON t.EquipmentID = eq.EquipmentID
          WHERE eq.CustomerID = p.CustomerNo
            AND t.RecallStatus IN ('OPEN','NOTIFIED','QUOTED','ACCEPTED','SCHEDULED','OVERDUE'))
      ORDER BY p.CustomerNo
    `)).recordset[0];
    ok(!!picked, 'มีลูกค้ากลุ่ม 1 ที่โอนแล้วไม่ย้ายเป้าและไม่มีงาน recall ค้าง', picked && picked.CustomerNo);
    if (picked && sales.body.rows.length >= 2) {
      const dest = sales.body.rows.find(s => s.id !== picked.SaleID) || sales.body.rows[0];
      partyId = picked.PartyID;
      g1Before = picked.SaleID;
      units = (await p.request().input('P', sql.Int, partyId).query('SELECT UnitID, SaleID FROM dbo.Cus_Unit WHERE PartyID = @P')).recordset;
      gear = (await p.request().input('C', sql.NVarChar(20), picked.CustomerNo).query('SELECT EquipmentID, SaleName FROM dbo.Rc_Equipment WHERE CustomerID = @C')).recordset;
      const moved = await call('/api/crm/transfer', { cid: picked.CustomerNo, saleId: dest.id, group: 'G1', note: NOTE });
      ok(moved.status === 200 && moved.body.id, 'โอนผู้ดูแลกลุ่ม 1', moved.body);
      if (moved.status === 200) {
        transferId = moved.body.id;
        const again = await call('/api/crm/customer?cid=' + encodeURIComponent(picked.CustomerNo));
        ok(again.body.customer && again.body.customer.saleG1Id === dest.id, 'ลูกค้า 360 เป็นผู้ดูแลกลุ่ม 1 คนใหม่', again.body.customer);
        const moves = (await p.request().input('Id', sql.Int, transferId).query('SELECT n = COUNT(*) FROM dbo.Kpi_TargetMove WHERE TransferID = @Id')).recordset[0].n;
        ok(moves === 0, 'ลูกค้าที่ไม่มีงานกลุ่ม 1 ไม่ย้ายเป้า', { moves });
      }
    }
  } finally {
    if (expenseId) await p.request().input('Id', sql.Int, expenseId).query("DELETE dbo.Ac_EditHist WHERE Tbl = 'EXPENSE' AND RowId = @Id; DELETE dbo.Ac_Expense WHERE ExpenseId = @Id");
    await p.request().input('T', sql.NVarChar(200), TITLE).query('DELETE dbo.Ac_Expense WHERE Title = @T');
    await p.request().query('DELETE dbo.Ac_Budget WHERE BudgetYear = 2099 AND BudgetMonth = 12');
    if (statusParty && statusBefore) {
      await p.request()
        .input('P', sql.Int, statusBefore.PartyID)
        .input('S', sql.VarChar(10), statusBefore.CustomerStatus)
        .input('R', sql.VarChar(20), statusBefore.StatusReasonCode)
        .input('C', sql.NVarChar(150), statusBefore.StatusCompetitor)
        .input('M', sql.Bit, statusBefore.StatusManual)
        .input('D', sql.Date, statusBefore.StatusDate)
        .query(`UPDATE dbo.Cus_Party SET CustomerStatus=@S, StatusReasonCode=@R, StatusCompetitor=@C, StatusManual=@M, StatusDate=@D WHERE PartyID=@P`);
      await p.request().input('P', sql.Int, statusBefore.PartyID).input('N', sql.NVarChar(300), STNOTE).query('DELETE dbo.Cus_StatusHist WHERE PartyID=@P AND Note=@N');
    }
    if (transferId) {
      try { await p.request().input('TransferID', sql.Int, transferId).input('UserName', sql.NVarChar(100), USER).execute('dbo.sp_Cus_UndoTransferGroup'); }
      catch (e) { console.log('  คืนการโอน:', e.message); }
    }
    if (partyId && g1Before != null) {
      await p.request().input('P', sql.Int, partyId).input('S', sql.Int, g1Before).query('UPDATE dbo.Cus_Party SET SaleID=@S WHERE PartyID=@P');
      for (const u of units) await p.request().input('U', sql.Int, u.UnitID).input('S', sql.Int, u.SaleID).query('UPDATE dbo.Cus_Unit SET SaleID=@S WHERE UnitID=@U');
      for (const g of gear) await p.request().input('E', sql.Int, g.EquipmentID).input('N', sql.NVarChar(100), g.SaleName).query('UPDATE dbo.Rc_Equipment SET SaleName=@N WHERE EquipmentID=@E');
    }
    if (transferId) await p.request().input('Id', sql.Int, transferId).input('N', sql.NVarChar(300), NOTE).query('DELETE dbo.Cus_SaleTransfer WHERE TransferID=@Id AND Note=@N');
  }
  const leftE = (await p.request().input('T', sql.NVarChar(200), TITLE).query('SELECT n=COUNT(*) FROM dbo.Ac_Expense WHERE Title=@T')).recordset[0].n;
  const leftB = (await p.request().query('SELECT n=COUNT(*) FROM dbo.Ac_Budget WHERE BudgetYear=2099 AND BudgetMonth=12')).recordset[0].n;
  const leftS = statusBefore ? (await p.request().input('P', sql.Int, statusBefore.PartyID).input('N', sql.NVarChar(300), STNOTE).query('SELECT n=COUNT(*) FROM dbo.Cus_StatusHist WHERE PartyID=@P AND Note=@N')).recordset[0].n : 0;
  const saleNow = partyId ? (await p.request().input('P', sql.Int, partyId).query('SELECT SaleID FROM dbo.Cus_Party WHERE PartyID=@P')).recordset[0].SaleID : g1Before;
  ok(leftE === 0 && leftB === 0 && leftS === 0 && saleNow === g1Before, 'ลบข้อมูลทดสอบและคืนผู้ดูแลกลุ่ม 1 แล้ว', { leftE, leftB, leftS, saleNow, g1Before });
  console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
  setTimeout(() => process.exit(fail ? 1 : 0), 200);
})().catch(e => { console.error(e); process.exit(1); });
