require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* รายงานรายได้อ่านอย่างเดียว และการโอนผู้ดูแลกลุ่ม 2 แล้วคืนค่าเดิม เฉพาะฐาน TestKit */
const { sql, pool } = require('../db');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const USER = 'API Test';
const NOTE = 'ทดสอบโอนผู้ดูแล';
let pass = 0, fail = 0, partyId = null, transferId = null;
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
    const inc = await call('/api/account/income');
    ok(inc.status === 200 && Array.isArray(inc.body.months) && inc.body.months.length > 0, 'รายงานรายได้มีเดือนที่รับเงินแล้ว', inc.body.error);
    const row = (inc.body.months || [])[0];
    ok(row && Math.abs(row.inLab + row.onSite + row.repair - row.amount) < 0.05, 'ยอดแยกช่องทางเท่ากับยอดรวม', row);
    const year = String(inc.body.asof || '').slice(0, 4);
    const ytd = (inc.body.months || []).filter(x => String(x.month).startsWith(year)).reduce((a, x) => a + x.amount, 0);
    ok(Math.abs(ytd - inc.body.ytd) < 0.05, 'ยอดตั้งแต่ต้นปีตรงกับเดือนในปีนี้', { ytd, api: inc.body.ytd });
    const month = (inc.body.months || []).find(x => x.month === String(inc.body.asof).slice(0, 7));
    ok(Math.abs((month ? month.amount : 0) - inc.body.thisMonth) < 0.05, 'ยอดเดือนนี้ตรงกับเดือนของวันนี้', inc.body.thisMonth);

    const sales = await call('/api/crm/sales?group=G2');
    ok(sales.status === 200 && sales.body.rows.length >= 2, 'มีผู้ดูแลกลุ่ม 2 อย่างน้อยสองคน', sales.body.rows);
    const from = sales.body.rows[0], to = sales.body.rows[1];
    const picked = (await p.request().query(`
      SELECT TOP (1) p.PartyID, p.CustomerNo
      FROM dbo.Cus_Party p
      WHERE p.IsActive = 1
        AND NOT EXISTS (SELECT 1 FROM dbo.Cus_GroupSale g WHERE g.PartyID = p.PartyID AND g.GroupCode = 'G2')
        AND NOT EXISTS (SELECT 1 FROM dbo.v_Kpi_Won w WHERE w.CustomerID = p.CustomerNo AND w.BizGroup = 'G2')
      ORDER BY p.CustomerNo
    `)).recordset[0];
    ok(!!picked, 'มีลูกค้าที่ยังไม่มีผู้ดูแลกลุ่ม 2 และไม่มียอดได้งานกลุ่ม 2', picked);
    if (picked) {
    partyId = picked.PartyID;
    const early = await call('/api/crm/transfer', { cid: picked.CustomerNo, saleId: to.id, note: NOTE });
    ok(early.status === 400, 'โอนก่อนมีผู้ดูแลถูกปฏิเสธ', early.body);
    const set = await call('/api/crm/group-sale', { cid: picked.CustomerNo, saleId: from.id });
    ok(set.status === 200, 'กำหนดผู้ดูแลครั้งแรก', set.body);
    const same = await call('/api/crm/transfer', { cid: picked.CustomerNo, saleId: from.id, note: NOTE });
    ok(same.status === 400, 'โอนให้คนเดิมถูกปฏิเสธ', same.body);
    const moved = await call('/api/crm/transfer', { cid: picked.CustomerNo, saleId: to.id, note: NOTE });
    ok(moved.status === 200 && moved.body.id, 'โอนผู้ดูแลกลุ่ม 2', moved.body);
    if (moved.status === 200 && moved.body.id) {
      transferId = moved.body.id;
      const view = await call('/api/crm/customer?cid=' + encodeURIComponent(picked.CustomerNo));
      ok(view.body.customer && view.body.customer.saleG2Id === to.id, 'ลูกค้า 360 เป็นผู้ดูแลคนใหม่', view.body.customer);
      const moves = (await p.request().input('Id', sql.Int, transferId).query('SELECT n = COUNT(*) FROM dbo.Kpi_TargetMove WHERE TransferID = @Id')).recordset[0].n;
      ok(moves === 0, 'ลูกค้าที่ไม่มีงานกลุ่ม 2 ไม่ย้ายเป้า', { moves });
    }
    }
  } finally {
    if (transferId) {
      try { await p.request().input('TransferID', sql.Int, transferId).input('UserName', sql.NVarChar(100), USER).execute('dbo.sp_Cus_UndoTransferGroup'); }
      catch (e) { console.log('  คืนการโอน:', e.message); }
    }
    if (partyId) {
      await p.request().input('P', sql.Int, partyId).query(`
        DELETE dbo.Cus_GroupSaleHist WHERE PartyID = @P AND GroupCode = 'G2';
        DELETE dbo.Cus_GroupSale WHERE PartyID = @P AND GroupCode = 'G2';
      `);
    }
    if (transferId) await p.request().input('Id', sql.Int, transferId).input('N', sql.NVarChar(300), NOTE).query('DELETE dbo.Cus_SaleTransfer WHERE TransferID = @Id AND Note = @N');
  }
  const leftG = partyId ? (await p.request().input('P', sql.Int, partyId).query("SELECT n = COUNT(*) FROM dbo.Cus_GroupSale WHERE PartyID = @P AND GroupCode = 'G2'")).recordset[0].n : 0;
  const leftT = transferId ? (await p.request().input('Id', sql.Int, transferId).query('SELECT n = COUNT(*) FROM dbo.Cus_SaleTransfer WHERE TransferID = @Id')).recordset[0].n : 0;
  ok(leftG === 0 && leftT === 0, 'ลบข้อมูลทดสอบแล้ว', { leftG, leftT });
  console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
  setTimeout(() => process.exit(fail ? 1 : 0), 200);
})().catch(e => { console.error(e); process.exit(1); });
