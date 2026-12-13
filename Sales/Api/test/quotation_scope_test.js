require('./_auth');
/* ขอบเขตรายการใบและ lookups ของ Sale ที่ server */
const { sql, pool } = require('../db');
const { saleKey, MY_CUST } = require('../routes/scope');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const USER = 'ทดสอบขอบเขตใบ';
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const H = roles => ({ 'X-User': encodeURIComponent(USER + ' ' + roles), 'X-Roles': roles });

async function get(path, roles) {
  const r = await fetch(BASE + path, { headers: H(roles) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

(async () => {
  const p = await pool();
  if (!(await p.request().query("SELECT Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0].Kit) {
    console.error('ไม่ใช่ฐาน TestKit'); process.exit(2);
  }
  try {
    const me = (await p.request().query('SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID')).recordset[0].SaleName;
    const meKey = saleKey(me);

    const gm = await get('quotation/data', 'GM');
    const sale = await get('quotation/data', 'SALE');
    ok(gm.status === 200 && sale.status === 200, 'โหลด data ได้');
    const nGm = (gm.body.q || []).length, nSale = (sale.body.q || []).length;
    ok(nSale > 0 && nSale < nGm, 'Sale ได้ใบน้อยกว่า GM', { nSale, nGm });

    const other = (await p.request().input('Me', sql.NVarChar(100), meKey).query(`
      SELECT TOP 1 q.QNNo, q.CustomerID FROM dbo.Qt_Quotation q
      WHERE q.CustomerID NOT IN ${MY_CUST}
        AND REPLACE(REPLACE(LOWER(ISNULL(q.ControlBy, N'')), N' ', N''), N'.', N'') <> @Me
        AND REPLACE(REPLACE(LOWER(ISNULL(q.ReferSaleName, N'')), N' ', N''), N'.', N'') <> @Me`)).recordset[0];
    if (!other) ok(true, 'ไม่มีใบนอกขอบเขตในฐานนี้ ข้ามตรวจ QN');
    else {
      const nos = new Set((sale.body.q || []).map(row => row[0]));
      ok(!nos.has(other.QNNo), 'รายการ data ของ Sale ไม่มีใบนอกขอบเขต', other.QNNo);
    }

    const lookS = await get('quotation/lookups', 'SALE');
    const lookG = await get('quotation/lookups', 'GM');
    ok(lookS.status === 200 && lookG.status === 200, 'lookups เปิดได้');
    const custS = new Set((lookS.body.cust || []).map(c => c[0]));
    const custG = (lookG.body.cust || []).length;
    ok(custS.size > 0 && custS.size < custG, 'Sale ได้ลูกค้าใน lookups น้อยกว่า GM', { sale: custS.size, gm: custG });
    if (other) ok(!custS.has(other.CustomerID), 'lookups ของ Sale ไม่มีรหัสลูกค้านอกขอบเขต', other.CustomerID);
  } catch (e) {
    ok(false, 'ข้อผิดพลาด', e.message);
  }
  console.log(`\n${pass} ผ่าน · ${fail} ไม่ผ่าน`);
  process.exit(fail ? 1 : 0);
})();
