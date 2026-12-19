require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบหน้าอ่านอย่างเดียวของข้อมูลโปรแกรมเดิมที่ฐานทดสอบไม่มีข้อมูล : ใส่แถวชั่วคราวในตาราง CalLAB แล้วลบทิ้งตอนจบ
   1 ค่าคอมผู้ติดต่อฝั่งลูกค้า (tblCommission, Legacy_Commission.sql) ที่ /api/crm/commission/legacy
   2 ใบเสนอราคาค่าอบรมเดิม (v_CL_TrainingQuotation) ที่ /api/training/legacy-quotes (อ่านอย่างเดียว ใช้ข้อมูลที่มี)
   รัน : node test/legacy_views_test.js     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { sql, pool } = require('../db');
const { MY_CUST, SK, saleKey } = require('../routes/scope');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const NO = 'ZZCM' + Date.now().toString(36).toUpperCase().slice(-6);
const COND = 32001;

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const get = async (p, role, user) => {
  const r = await fetch(BASE + p, { headers: { 'X-Roles': role, 'X-User': encodeURIComponent(user || 'ทดสอบเดิม ' + role) } });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

(async () => {
  const p = await pool();
  const q = text => p.request().input('No', sql.NVarChar(20), NO).input('C', sql.SmallInt, COND).query(text);
  try {
    console.log('1 ค่าคอมผู้ติดต่อจากโปรแกรมเดิม');
    const cust = (await p.request().query(`SELECT TOP 1 CustomerNo, CustomerName FROM dbo.Customer WHERE NULLIF(CustomerNo, N'') IS NOT NULL ORDER BY CustomerID`)).recordset[0];
    await q(`INSERT dbo.tblCommmissionCond (CondTypeNo, ConditionName) VALUES (@C, N'ทดสอบเงื่อนไข');
      INSERT dbo.tblCommission (CommNo, CustomerNo, ContactName, ContactMobile, Date_Out, CommMonth, CondTypeNo, CommPercent, CommVat, VatPrice,
        CommPrice, TotalPrice, GrandTotalPrice, BankName, BankAddress, AccountName)
      VALUES (@No, N'${cust.CustomerNo.replace(/'/g, "''")}', N'คุณทดสอบ', N'0800000000', '2026-11-30', N'11', @C, 5, 7, 35, 500, 10000, 535, N'ธนาคารทดสอบ', N'', N'บัญชีทดสอบ');
      INSERT dbo.tblCommissionList (CommNo, ItemNo, ListDate_Out, Description, ListPrice) VALUES (@No, 1, '2026-11-10', N'IV ทดสอบ 1', 6000), (@No, 2, '2026-11-20', N'IV ทดสอบ 2', 4000);`);
    let r = await get('crm/commission/legacy', 'ACCOUNT');
    const row = (r.body.rows || []).find(x => x.no === NO);
    ok(r.status === 200 && row && row.cust === cust.CustomerName && row.cond === 'ทดสอบเงื่อนไข' && row.pct === 5 && row.grand === 535
      && row.lines.length === 2 && row.lines[0].amount === 6000 && row.bank === 'ธนาคารทดสอบ', 'บัญชีเห็นใบค่าคอมเดิมพร้อมรายการ', row);
    r = await get('crm/commission/legacy', 'GM');
    ok(r.status === 200 && (r.body.rows || []).some(x => x.no === NO), 'ผู้จัดการเห็นใบค่าคอมเดิม');
    r = await get('crm/commission/legacy', 'SALE');
    ok(r.status === 403, 'Sale เปิดค่าคอมเดิมไม่ได้ (สิทธิ์เดียวกับหน้าค่าคอม)', r.status);

    console.log('2 ใบเสนอราคาค่าอบรมเดิม');
    const all = (await p.request().query(`SELECT n = COUNT(*), withPo = SUM(CASE WHEN PONo IS NOT NULL AND Registered = 0 THEN 1 ELSE 0 END) FROM dbo.v_CL_TrainingQuotation`)).recordset[0];
    r = await get('training/legacy-quotes', 'GM');
    ok(r.status === 200 && r.body.rows.length === all.n && r.body.rows.filter(x => x.status === 'PO').length === all.withPo,
      'ผู้จัดการเห็นใบ Training Fee เดิมทุกใบ แยกใบได้ PO ที่ยังไม่ลงทะเบียน', { api: r.body.rows && r.body.rows.length, db: all });
    /* Sale ทดสอบใช้ SaleName ของเซลล์คนแรกในทะเบียน (test/_auth.js) : เทียบกับกติกาเดียวกับ API (routes/scope) */
    r = await get('training/legacy-quotes', 'SALE');
    const me = (await p.request().query(`SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID`)).recordset[0].SaleName;
    const exp = (await p.request().input('Me', sql.NVarChar(100), saleKey(me)).query(`SELECT n = COUNT(*) FROM dbo.v_CL_TrainingQuotation q
      WHERE q.CustomerID IN ${MY_CUST} OR ${SK('q.ControlBy')} = @Me`)).recordset[0].n;
    ok(r.status === 200 && r.body.rows.length === exp, 'Sale เห็นเฉพาะใบในขอบเขตของตัวเอง', { got: r.body.rows && r.body.rows.length, exp, all: all.n });
  } catch (e) {
    ok(false, 'ข้อผิดพลาดระหว่างทดสอบ', e.message);
  } finally {
    await q(`DELETE dbo.tblCommissionList WHERE CommNo = @No; DELETE dbo.tblCommission WHERE CommNo = @No; DELETE dbo.tblCommmissionCond WHERE CondTypeNo = @C;`)
      .catch(e => console.log('ลบข้อมูลทดสอบไม่ได้', e.message));
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    await p.close();
    process.exitCode = fail ? 1 : 0;
  }
})();
