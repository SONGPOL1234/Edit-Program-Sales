/* ขอบเขตข้อมูลของผู้ใช้ ใช้ร่วมทุกโมดูล (crm, sales, finance, training, repair, procurement, kpi)
   ผู้จัดการ (SALES_MGR / GM / MD) บัญชี ผู้ดูแลระบบ และผู้ที่ไม่ใช่ Sale เห็นทุกลูกค้า
   Sale เห็นเฉพาะ "ลูกค้าของฉัน" = เป็นผู้ดูแลกลุ่ม 1 หรือกลุ่ม 2 หรือเป็น Control By / ผู้แนะนำในใบเสนอราคา หรือเจ้าของโอกาสขาย
   ชื่อ Sale ในข้อมูลเก่าเขียนไม่ตรงกัน (Ms.Sirilak / Ms. Sirilak) จึงเทียบหลังตัดช่องว่างและจุด ตัวพิมพ์เล็ก */
const { sql, pool } = require('../db');
const { has, MANAGERS } = require('./auth');

const saleKey = s => String(s || '').toLowerCase().replace(/[\s.]+/g, '');
const SK = c => `REPLACE(REPLACE(LOWER(${c}), N' ', N''), N'.', N'')`;

/* { seeAll, me } : me = คีย์ชื่อ Sale ใช้กับพารามิเตอร์ @Me (null = เห็นทั้งหมด) */
function scopeOf(req) {
  const seeAll = has(req.user, ...MANAGERS, 'ACCOUNT', 'ADMIN') || !has(req.user, 'SALE');
  return { seeAll, me: seeAll ? null : (saleKey(req.user && req.user.saleName) || '-'), sale: seeAll ? null : (req.user.saleName || '') };
}

/* รหัสลูกค้าของ @Me */
const MY_CUST = `(
  SELECT p.CustomerNo FROM dbo.Cus_Party p
  LEFT JOIN dbo.Kpi_SalesPerson s1 ON s1.SaleID = p.SaleID
  LEFT JOIN dbo.Cus_GroupSale gs ON gs.PartyID = p.PartyID AND gs.GroupCode = 'G2'
  LEFT JOIN dbo.Kpi_SalesPerson s2 ON s2.SaleID = gs.SaleID
  WHERE ${SK('s1.SaleName')} = @Me OR ${SK('s2.SaleName')} = @Me
  UNION SELECT q.CustomerID FROM dbo.Qt_Quotation q WHERE ${SK('q.ControlBy')} = @Me OR ${SK('q.ReferSaleName')} = @Me
  UNION SELECT o.CustomerID FROM dbo.Crm_Opportunity o WHERE o.CustomerID IS NOT NULL AND ${SK('o.Owner')} = @Me)`;

/* เงื่อนไข SQL : คอลัมน์รหัสลูกค้าเป็นของ @Me (เมื่อ @Me เป็น NULL ผ่านทุกแถว) */
const mine = col => `(@Me IS NULL OR ${col} IN ${MY_CUST})`;
/* เงื่อนไข SQL : ชื่อ Sale ในคอลัมน์ตรงกับ @Me */
const mySale = col => `(@Me IS NULL OR ${SK(col)} = @Me)`;

class Forbidden extends Error {}
const FORBID_CUST = 'ลูกค้ารายนี้ไม่ได้อยู่ในความดูแลของคุณ';

/* ตรวจว่าลูกค้าอยู่ในขอบเขต ถ้าไม่ใช่โยน Forbidden (server.js ตอบ 403) */
async function assertMine(req, cid) {
  const s = scopeOf(req);
  if (s.seeAll || !cid) return;
  const r = await (await pool()).request().input('Me', sql.NVarChar(100), s.me).input('C', sql.NVarChar(20), cid)
    .query(`SELECT ok = 1 WHERE @C IN ${MY_CUST}`);
  if (!r.recordset.length) throw new Forbidden(FORBID_CUST);
}

/* middleware : เฉพาะผู้ที่เห็นทั้งหมด */
const onlyAll = (req, res, next) => (scopeOf(req).seeAll ? next()
  : res.status(403).json({ ok: false, error: 'ข้อมูลนี้ดูได้เฉพาะผู้จัดการ บัญชี และผู้ดูแลระบบ' }));

module.exports = { scopeOf, saleKey, SK, MY_CUST, mine, mySale, assertMine, Forbidden, onlyAll };
