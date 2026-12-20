/* ทะเบียนลูกค้า (Customer Master) : /api/customer
   ลูกค้าจาก CalLAB : ชื่อ ที่อยู่ เบอร์ อีเมล แก้ในโปรแกรม CalLAB (sync ทุกคืน) ระบบนี้แก้ได้เฉพาะส่วนของระบบขาย
   ลูกค้าที่สร้างที่นี่ : รหัส N/B/F แก้ได้ทั้งหมด  เมื่อ CalLAB สร้างรายเดียวกันแล้ว ใช้ "รวมลูกค้า" (sp_Cus_Merge)
   เงื่อนไขเครดิตแก้ได้เฉพาะ บัญชี / ผู้จัดการฝ่ายขาย / GM / MD
   ประวัติชื่อ / เลขภาษี / ที่อยู่ เก็บโดย trigger (Customer_Change.sql) เหตุผลส่งผ่าน SESSION_CONTEXT
   เปลี่ยนนิติบุคคล (POST /succeed) : บัญชีและผู้จัดการ */
const express = require('express');
const { sql, pool } = require('../../db');
const { userOf, str, num, bad, wrap } = require('../../routes/util');
const { has, MANAGERS } = require('../../routes/auth');
const { taxIdOk } = require('../../lib/taxId');
const { scopeOf, MY_CUST, Forbidden } = require('../../routes/scope');

const router = express.Router();
const t = v => (v == null ? '' : String(v).trim());
const n = v => (v == null ? null : Number(v));
const cidOf = v => { const s = str(v, 20); if (!s || !/^[A-Za-z0-9_-]+$/.test(s)) bad('รหัสลูกค้าไม่ถูกต้อง'); return s; };
const canCredit = req => has(req.user, 'ACCOUNT', ...MANAGERS);
/* Sale แก้ได้เฉพาะลูกค้าของตัวเอง หรือลูกค้าที่ยังไม่มีผู้ดูแลกลุ่ม 1 / 2 (กติกาเดียวกับการออกใบเสนอราคา) */
async function assertEditCust(req, cid) {
  const sc = scopeOf(req);
  if (sc.seeAll || !cid) return;
  const r = await (await pool()).request().input('Me', sql.NVarChar(100), sc.me).input('C', sql.NVarChar(20), cid).query(`
    SELECT ok = 1 WHERE @C IN ${MY_CUST} OR NOT EXISTS (
      SELECT 1 FROM dbo.Cus_Party p LEFT JOIN dbo.Cus_GroupSale gs ON gs.PartyID = p.PartyID AND gs.GroupCode = 'G2'
      WHERE p.CustomerNo = @C AND (p.SaleID IS NOT NULL OR gs.SaleID IS NOT NULL))`);
  if (!r.recordset.length) throw new Forbidden('แก้ทะเบียนได้เฉพาะลูกค้าที่อยู่ในความดูแลของคุณ');
}
/* เรียก proc โดยแนบเหตุผล / ผู้แก้ให้ trigger ประวัติ แล้วล้างค่าเสมอ (connection ใน pool ใช้ซ้ำ) */
const withCtx = body => `
  EXEC sys.sp_set_session_context @key = N'cus_reason', @value = @Reason;
  EXEC sys.sp_set_session_context @key = N'cus_user', @value = @UserName;
  BEGIN TRY ${body}
    EXEC sys.sp_set_session_context @key = N'cus_reason', @value = NULL; EXEC sys.sp_set_session_context @key = N'cus_user', @value = NULL;
  END TRY
  BEGIN CATCH
    EXEC sys.sp_set_session_context @key = N'cus_reason', @value = NULL; EXEC sys.sp_set_session_context @key = N'cus_user', @value = NULL;
    THROW;
  END CATCH`;
const HIST = { NAME: 'ชื่อออกบิล', CERTNAME: 'ชื่อบนใบรับรอง', NAMETH: 'ชื่อภาษาไทย', TAX: 'เลขผู้เสียภาษี', BRANCH: 'สาขา',
  ADDRESS: 'ที่อยู่', SUCCEED: 'เปลี่ยนเป็นนิติบุคคลใหม่', SUCCESSOR: 'รับช่วงจากนิติบุคคลเดิม' };
const TERMS = { CASH: 'เงินสด', CREDIT: 'เครดิต', POSTCHEQUE: 'เช็คล่วงหน้า' };
const ADDR = { BILL: 'ที่อยู่ออกบิล', CERT: 'ที่อยู่บนใบรับรอง', OFFICE: 'ที่อยู่สำนักงาน', DELIVERY: 'ที่อยู่จัดส่ง / รับเครื่อง' };

router.get('/lookups', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT PartyType, TypeName = CAST(PartyType AS NVARCHAR(10)) FROM dbo.Cus_PartyType;
    SELECT SaleID, SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleName;`);
  const TYPE = { USER: 'ลูกค้าปลายทาง (End User)', BROKER: 'Broker (บริษัทตัวกลาง)', FREELANCE: 'Freelance (บุคคล)' };
  const mySale = req.user.saleName ? q.recordsets[1].find(s => s.SaleName === req.user.saleName) : null;
  res.json({
    types: q.recordsets[0].map(r => ({ code: t(r.PartyType), text: TYPE[t(r.PartyType)] || t(r.PartyType) })),
    sales: q.recordsets[1].map(r => ({ id: r.SaleID, name: t(r.SaleName) })),
    terms: TERMS, addrTypes: ADDR,
    canCredit: canCredit(req), canMerge: has(req.user, 'ADMIN', ...MANAGERS), canSucceed: has(req.user, 'ADMIN', 'ACCOUNT', ...MANAGERS),
    mySaleId: mySale ? mySale.SaleID : null,
  });
}));

router.get('/list', wrap(async (req, res) => {
  const q = await (await pool()).request().input('All', sql.Bit, req.query.inactive ? 1 : 0).query(`
    SELECT TOP (20000) m.CustomerNo, m.PartyType, m.LegalForm, m.AccountName, m.NameTH, m.TaxID, m.BranchNo, m.Phone, m.Email, m.CreditTerm, m.CreditDays, m.CreditLimit,
           m.IsActive, m.CustomerStatus, m.Source, m.SaleName, m.Contacts, m.MergedInto, Created = CONVERT(CHAR(10), m.CreatedAt, 23), m.CreatedBy,
           Agents = STUFF((SELECT ',' + a.CustomerNo FROM dbo.Cus_AgentLink l JOIN dbo.Cus_Party a ON a.PartyID = l.AgentID
                           WHERE l.EndUserID = m.PartyID AND l.EndDate IS NULL FOR XML PATH('')), 1, 1, ''),
           Clients = (SELECT COUNT(*) FROM dbo.Cus_AgentLink l WHERE l.AgentID = m.PartyID AND l.EndDate IS NULL),
           SucceededBy = sc.IntoNo,
           /* ชื่อเดิม : ค้นด้วยชื่อเก่าได้ */
           Former = STUFF((SELECT N' · ' + h.OldValue FROM dbo.Cus_PartyHist h WHERE h.PartyID = m.PartyID AND h.Kind = 'NAME'
                           ORDER BY h.HistID DESC FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'), 1, 3, N'')
    FROM dbo.v_Cus_Master m
    LEFT JOIN dbo.Cus_Succession sc ON sc.FromNo = m.CustomerNo
    WHERE @All = 1 OR (m.IsActive = 1 AND m.MergedInto IS NULL AND sc.IntoNo IS NULL)
    ORDER BY CASE WHEN m.Source = 'NEW' THEN 0 ELSE 1 END, m.AccountName;`);
  res.json({
    rows: q.recordset.map(r => ({
      cid: t(r.CustomerNo), type: t(r.PartyType), legal: t(r.LegalForm), name: t(r.AccountName), nameTH: t(r.NameTH),
      tax: t(r.TaxID), branch: t(r.BranchNo), phone: t(r.Phone), email: t(r.Email), term: t(r.CreditTerm),
      days: n(r.CreditDays), limit: n(r.CreditLimit), active: !!r.IsActive, status: t(r.CustomerStatus), source: t(r.Source),
      sale: t(r.SaleName), contacts: r.Contacts, mergedInto: t(r.MergedInto), created: t(r.Created), createdBy: t(r.CreatedBy),
      agents: t(r.Agents) ? t(r.Agents).split(',') : [], clients: r.Clients,
      succeededBy: t(r.SucceededBy), former: t(r.Former),
    })),
  });
}));

router.get('/get', wrap(async (req, res) => {
  const cid = cidOf(req.query.cid);
  const q = await (await pool()).request().input('C', sql.VarChar(20), cid).query(`
    SET NOCOUNT ON;
    SELECT * FROM dbo.v_Cus_Master WHERE CustomerNo = @C;
    SELECT a.AddrType, a.AddressText, a.Province, a.PostCode, Upd = CONVERT(VARCHAR(16), a.UpdatedAt, 120), a.UpdatedBy
    FROM dbo.Cus_Address a JOIN dbo.Cus_Party p ON p.PartyID = a.PartyID WHERE p.CustomerNo = @C ORDER BY a.AddrType, a.IsDefault DESC;
    SELECT c.ContactID, c.UnitID, c.ContactName, c.Position, c.Phone, c.Mobile, c.Email, c.IsDefault, c.IsRecall, c.IsActive,
           Legacy = CASE WHEN c.LegacyContactID IS NULL THEN 0 ELSE 1 END, UnitName = u.UnitName
    FROM dbo.Cus_Contact c JOIN dbo.Cus_Party p ON p.PartyID = c.PartyID
    LEFT JOIN dbo.Cus_Unit u ON u.UnitID = c.UnitID
    WHERE p.CustomerNo = @C
    ORDER BY c.IsActive DESC, c.IsDefault DESC, c.ContactName;
    SELECT u.UnitID, u.UnitCode, u.UnitName, u.Phone, u.Email, u.Remark, u.IsDefault, u.IsActive
    FROM dbo.Cus_Unit u JOIN dbo.Cus_Party p ON p.PartyID = u.PartyID WHERE p.CustomerNo = @C
    ORDER BY u.IsActive DESC, u.IsDefault DESC, u.UnitCode;
    SELECT m.FromNo, m.IntoNo, m.MergedBy, At = CONVERT(VARCHAR(16), m.MergedAt, 120) FROM dbo.Cus_MergeLog m WHERE m.FromNo = @C OR m.IntoNo = @C ORDER BY m.MergeID DESC;
    SELECT TOP (5) OppID, Title, Stage FROM dbo.Crm_Opportunity WHERE CustomerID = @C ORDER BY OppID DESC;
    SELECT TOP (100) h.Kind, h.Field, h.OldValue, h.NewValue, h.Reason, Eff = CONVERT(CHAR(10), h.EffectiveDate, 23), h.ChangedBy,
           At = CONVERT(VARCHAR(16), h.ChangedAt, 120)
    FROM dbo.Cus_PartyHist h JOIN dbo.Cus_Party p ON p.PartyID = h.PartyID WHERE p.CustomerNo = @C ORDER BY h.HistID DESC;
    SELECT s.FromNo, FromName = f.AccountName, s.IntoNo, IntoName = i.AccountName, Eff = CONVERT(CHAR(10), s.EffectiveDate, 23), s.Reason, s.DebtMode,
           s.Moved, s.CreatedBy, Dir = CASE WHEN s.FromNo = @C THEN 'OUT' ELSE 'IN' END,
           OpenAr = (SELECT ISNULL(SUM(o.Amount), 0) FROM dbo.v_Ac_OpenInvoice o WHERE o.OrigCustomerID = s.FromNo)
    FROM dbo.Cus_Succession s
    LEFT JOIN dbo.Cus_Party f ON f.CustomerNo = s.FromNo LEFT JOIN dbo.Cus_Party i ON i.CustomerNo = s.IntoNo
    WHERE s.FromNo = @C OR s.IntoNo = @C ORDER BY s.SuccID;
    SELECT OpenAr = ISNULL(SUM(Amount), 0), N = COUNT(*) FROM dbo.v_Ac_OpenInvoice WHERE OrigCustomerID = @C;`);
  const p = q.recordsets[0][0];
  if (!p) { res.status(404).json({ ok: false, error: 'ไม่พบลูกค้า' }); return; }
  const legacy = p.Source === 'CALLAB';
  res.json({
    customer: {
      cid: t(p.CustomerNo), type: t(p.PartyType), legal: t(p.LegalForm), name: t(p.AccountName), certName: t(p.CertificateName),
      nameTH: t(p.NameTH), tax: t(p.TaxID), branch: t(p.BranchNo), phone: t(p.Phone), phoneExt: t(p.PhoneExt), fax: t(p.Fax), email: t(p.Email),
      website: t(p.Website), map: t(p.MapUrl), discount: n(p.DiscountPct), creditTerm: t(p.CreditTerm), creditDays: n(p.CreditDays),
      creditLimit: n(p.CreditLimit), active: !!p.IsActive, status: t(p.CustomerStatus), note: t(p.Note), mergedInto: t(p.MergedInto),
      source: t(p.Source), legacyId: t(p.LegacyCustomerID), saleId: p.SaleID, sale: t(p.SaleName),
      created: p.CreatedAt, createdBy: t(p.CreatedBy), updated: p.UpdatedAt, updatedBy: t(p.UpdatedBy),
    },
    /* ช่องที่ CalLAB เป็นเจ้าของ : หน้าจอปิดไว้ */
    locked: legacy ? ['name', 'certName', 'nameTH', 'branch', 'phone', 'fax', 'email', 'website', 'map', 'discount', 'creditTerm', 'active'] : [],
    addresses: q.recordsets[1].map(a => ({ type: t(a.AddrType), text: t(a.AddressText), province: t(a.Province), postCode: t(a.PostCode),
      updated: t(a.Upd), updatedBy: t(a.UpdatedBy), locked: legacy && a.AddrType !== 'DELIVERY' })),
    contacts: q.recordsets[2].map(c => ({ id: c.ContactID, unitId: c.UnitID, unit: t(c.UnitName), name: t(c.ContactName), position: t(c.Position), phone: t(c.Phone), mobile: t(c.Mobile),
      email: t(c.Email), isDefault: !!c.IsDefault, isRecall: !!c.IsRecall, active: !!c.IsActive, legacy: !!c.Legacy })),
    units: q.recordsets[3].map(u => ({ id: u.UnitID, code: t(u.UnitCode), name: t(u.UnitName), phone: t(u.Phone), email: t(u.Email),
      remark: t(u.Remark), isDefault: !!u.IsDefault, active: !!u.IsActive })),
    merges: q.recordsets[4].map(m => ({ from: t(m.FromNo), into: t(m.IntoNo), by: t(m.MergedBy), at: t(m.At) })),
    deals: q.recordsets[5].map(o => ({ id: o.OppID, title: t(o.Title), stage: t(o.Stage) })),
    history: q.recordsets[6].map(h => ({ kind: t(h.Kind), what: HIST[t(h.Kind)] + (h.Field ? ' (' + (ADDR[t(h.Field)] || t(h.Field)) + ')' : ''),
      field: t(h.Field), old: t(h.OldValue), now: t(h.NewValue), reason: t(h.Reason), eff: t(h.Eff), by: t(h.ChangedBy), at: t(h.At) })),
    succession: q.recordsets[7].map(x => ({ dir: t(x.Dir), from: t(x.FromNo), fromName: t(x.FromName), into: t(x.IntoNo), intoName: t(x.IntoName),
      eff: t(x.Eff), reason: t(x.Reason), debt: t(x.DebtMode), by: t(x.CreatedBy), openAr: n(x.OpenAr), moved: JSON.parse(x.Moved || '[]') })),
    openAr: n(q.recordsets[8][0].OpenAr), openInv: q.recordsets[8][0].N,
  });
}));

/* หาลูกค้าที่อาจซ้ำ : ชื่อเหมือนเมื่อตัดคำ บริษัท/จำกัด/Co., Ltd. ออก, ชื่อหนึ่งอยู่ในอีกชื่อ, เลขผู้เสียภาษีเดียวกัน, อีเมลเดียวกัน */
async function dupOf({ name, tax, email, exclude }) {
  const q = await (await pool()).request()
    .input('Name', sql.NVarChar(200), name || null).input('Tax', sql.VarChar(13), tax || null)
    .input('Email', sql.NVarChar(200), email || null).input('Ex', sql.VarChar(20), exclude || null).query(`
    SET NOCOUNT ON;
    DECLARE @n NVARCHAR(400) = dbo.fn_Cus_NormName(@Name);
    SELECT TOP (10) CustomerNo, AccountName, TaxID, BranchNo, IsActive, Source,
           Why = CASE WHEN @Tax IS NOT NULL AND TaxID = @Tax THEN 'TAX'
                      WHEN @Email IS NOT NULL AND Email = @Email THEN 'EMAIL'
                      WHEN Norm = @n THEN 'SAME' ELSE 'LIKE' END
    FROM (SELECT m.*, Norm = dbo.fn_Cus_NormName(m.AccountName) FROM dbo.v_Cus_Master m WHERE m.MergedInto IS NULL) x
    WHERE (@Ex IS NULL OR CustomerNo <> @Ex)
      AND ((@Tax IS NOT NULL AND TaxID = @Tax)
        OR (@Email IS NOT NULL AND Email = @Email)
        OR (LEN(@n) >= 3 AND (Norm = @n OR (LEN(Norm) >= 4 AND (CHARINDEX(@n, Norm) > 0 OR CHARINDEX(Norm, @n) > 0)))))
    ORDER BY CASE WHEN TaxID = @Tax THEN 0 WHEN Norm = @n THEN 1 ELSE 2 END, AccountName;`);
  const WHY = { TAX: 'เลขผู้เสียภาษีเดียวกัน', EMAIL: 'อีเมลเดียวกัน', SAME: 'ชื่อเดียวกัน', LIKE: 'ชื่อคล้ายกัน' };
  return q.recordset.map(r => ({ cid: t(r.CustomerNo), name: t(r.AccountName), tax: t(r.TaxID), branch: t(r.BranchNo),
    active: !!r.IsActive, source: t(r.Source), why: WHY[r.Why] }));
}

router.get('/dup', wrap(async (req, res) => {
  res.json({ rows: await dupOf({ name: str(req.query.name, 200), tax: str(req.query.tax, 13), email: str(req.query.email, 200), exclude: str(req.query.exclude, 20) }) });
}));

const FIELDS = { type: 10, legal: 1, name: 200, certName: 200, nameTH: 200, tax: 20, branch: 5, phone: 100, phoneExt: 20, fax: 100, email: 200, website: 200, map: 400, creditTerm: 10, note: 500 };
router.post('/save', wrap(async (req, res) => {
  const b = req.body || {};
  const cid = b.cid ? cidOf(b.cid) : null;
  await assertEditCust(req, cid);
  const j = {};
  for (const [k, max] of Object.entries(FIELDS)) if (k in b) j[k] = str(b[k], max) || '';
  if ('saleId' in b) j.saleId = num(b.saleId, 'Sale ผู้ดูแล', 1, 1e9);
  if ('creditDays' in b) j.creditDays = num(b.creditDays, 'เครดิตวัน', 0, 365);
  if ('creditLimit' in b) j.creditLimit = num(b.creditLimit, 'วงเงินเครดิต', 0, 1e12);
  if ('discount' in b) j.discount = num(b.discount, 'ส่วนลด', 0, 100);
  if ('active' in b) j.active = b.active === false || b.active === 0 ? 0 : 1;
  if (!cid && b.contact && typeof b.contact === 'object')
    j.contact = { name: str(b.contact.name, 150), position: str(b.contact.position, 100), phone: str(b.contact.phone, 100), mobile: str(b.contact.mobile, 50), email: str(b.contact.email, 200) };
  if (!cid && 'unit' in b) j.unit = str(b.unit, 150) || '';
  /* ตรวจเลขผู้เสียภาษี 13 หลักก่อนสร้าง (SP dbo.fn_Cus_TaxOk ตรวจซ้ำเป็นหลักประกัน) */
  if (!cid && j.tax) {
    const tax = j.tax.replace(/\D/g, '');
    if (tax && !taxIdOk(tax)) bad('เลขประจำตัวผู้เสียภาษี / บัตรประชาชน ต้องเป็นตัวเลข 13 หลักที่ถูกต้อง');
  }
  /* สร้างใหม่ : เตือนลูกค้าที่อาจซ้ำก่อน ให้ผู้ใช้ยืนยัน */
  if (!cid && !b.confirmDup) {
    const dup = await dupOf({ name: j.name, tax: (j.tax || '').replace(/[-\s]/g, ''), email: j.email });
    if (dup.length) { res.status(409).json({ ok: false, error: 'พบลูกค้าที่อาจเป็นรายเดียวกัน ตรวจรายชื่อก่อน ถ้าไม่ใช่ ให้กดยืนยันสร้างใหม่', dup }); return; }
  }
  if (!cid && !('saleId' in b) && req.user.saleName) {
    const s = (await (await pool()).request().input('S', sql.NVarChar(100), req.user.saleName)
      .query('SELECT SaleID FROM dbo.Kpi_SalesPerson WHERE SaleName = @S AND IsActive = 1')).recordset[0];
    if (s) j.saleId = s.SaleID;
  }
  const r = await (await pool()).request()
    .input('CustomerNo', sql.VarChar(20), cid)
    .input('Json', sql.NVarChar(sql.MAX), JSON.stringify(j))
    .input('CanCredit', sql.Bit, canCredit(req) ? 1 : 0)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .input('FromOppID', sql.Int, b.fromOpp ? num(b.fromOpp, 'ดีล', 1, 1e9) : null)
    .input('Reason', sql.NVarChar(300), str(b.reason, 300))
    .query(withCtx(`EXEC dbo.sp_Cus_SaveParty @CustomerNo = @CustomerNo, @Json = @Json, @CanCredit = @CanCredit, @UserName = @UserName, @FromOppID = @FromOppID;`));
  const row = r.recordset[0];
  res.json({ ok: true, cid: row.CustomerNo, created: !!row.Created });
}));

router.post('/contact', wrap(async (req, res) => {
  const b = req.body || {};
  const j = { name: str(b.name, 150), position: str(b.position, 100), phone: str(b.phone, 100), mobile: str(b.mobile, 50), email: str(b.email, 200),
    unitId: b.unitId ? num(b.unitId, 'แผนก', 1, 1e9) : null,
    isDefault: b.isDefault ? 1 : 0, isRecall: b.isRecall ? 1 : 0, active: b.active === false ? 0 : 1 };
  await assertEditCust(req, cidOf(b.cid));
  const r = await (await pool()).request()
    .input('ContactID', sql.Int, b.id ? num(b.id, 'ผู้ติดต่อ', 1, 1e9) : null)
    .input('CustomerNo', sql.VarChar(20), cidOf(b.cid))
    .input('Json', sql.NVarChar(sql.MAX), JSON.stringify(j))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_SaveContact');
  res.json({ ok: true, id: r.recordset[0].ContactID });
}));

router.post('/unit', wrap(async (req, res) => {
  const b = req.body || {};
  const j = { code: str(b.code, 10), name: str(b.name, 150), phone: str(b.phone, 100), email: str(b.email, 200), remark: str(b.remark, 300),
    isDefault: b.isDefault ? 1 : 0, active: b.active === false ? 0 : 1 };
  await assertEditCust(req, cidOf(b.cid));
  const r = await (await pool()).request()
    .input('UnitID', sql.Int, b.id ? num(b.id, 'แผนก', 1, 1e9) : null)
    .input('CustomerNo', sql.VarChar(20), cidOf(b.cid))
    .input('Json', sql.NVarChar(sql.MAX), JSON.stringify(j))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_SaveUnit');
  res.json({ ok: true, id: r.recordset[0].UnitID });
}));

router.post('/address', wrap(async (req, res) => {
  const b = req.body || {};
  if (!ADDR[b.type]) bad('ประเภทที่อยู่ไม่ถูกต้อง');
  await assertEditCust(req, cidOf(b.cid));
  await (await pool()).request()
    .input('CustomerNo', sql.VarChar(20), cidOf(b.cid))
    .input('AddrType', sql.VarChar(10), b.type)
    .input('Text', sql.NVarChar(500), str(b.text, 500))
    .input('Province', sql.NVarChar(100), str(b.province, 100))
    .input('PostCode', sql.VarChar(5), str(b.postCode, 5))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .input('Reason', sql.NVarChar(300), str(b.reason, 300))
    .query(withCtx(`EXEC dbo.sp_Cus_SaveAddress @CustomerNo = @CustomerNo, @AddrType = @AddrType, @Text = @Text, @Province = @Province, @PostCode = @PostCode, @UserName = @UserName;`));
  res.json({ ok: true });
}));

router.post('/merge', wrap(async (req, res) => {
  const b = req.body || {};
  const r = await (await pool()).request()
    .input('FromNo', sql.VarChar(20), cidOf(b.from))
    .input('IntoNo', sql.VarChar(20), cidOf(b.into))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_Merge');
  res.json({ ok: true, moved: JSON.parse(r.recordset[0].Moved || '[]') });
}));

/* ---------- เปลี่ยนนิติบุคคล : { from, into, eff, reason, debt: KEEP|TRANSFER }  สิทธิ์ใน server.js (บัญชี / ผู้จัดการ) ---------- */
router.post('/succeed', wrap(async (req, res) => {
  const b = req.body || {};
  const debt = b.debt === 'TRANSFER' ? 'TRANSFER' : b.debt === 'KEEP' ? 'KEEP' : bad('เลือกวิธีจัดการหนี้ค้าง (คงไว้ที่รหัสเดิม / โอนไปรหัสใหม่)');
  const eff = str(b.eff, 10);
  if (!eff || !/^\d{4}-\d{2}-\d{2}$/.test(eff)) bad('กรุณาระบุวันที่มีผล');
  const r = await (await pool()).request()
    .input('FromNo', sql.VarChar(20), cidOf(b.from)).input('IntoNo', sql.VarChar(20), cidOf(b.into))
    .input('EffectiveDate', sql.Date, eff).input('Reason', sql.NVarChar(300), str(b.reason, 300))
    .input('DebtMode', sql.VarChar(10), debt).input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_Succeed');
  const row = r.recordset[0];
  res.json({ ok: true, moved: JSON.parse(row.Moved || '[]'), openAr: n(row.OpenAr) });
}));

/* ---------- ตรวจข้อมูลก่อนย้าย : ลูกค้าจาก CalLAB ที่ Type เดิม = Broker / "-" หรือ Contact เดิมขึ้นต้นด้วย "ลูกค้า…" ---------- */
router.get('/review', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT CustomerNo, AccountName, PartyType, LegacyType, LegacyContact, Reason, Agents, Clients, ReviewedBy,
           ReviewedAt = CONVERT(VARCHAR(16), ReviewedAt, 120), ReviewNote
    FROM dbo.v_Cus_ReviewQueue ORDER BY CASE WHEN ReviewedAt IS NULL THEN 0 ELSE 1 END, Reason, AccountName;
    SELECT CustomerNo, AccountName, PartyType FROM dbo.Cus_Party
    WHERE PartyType IN ('BROKER', 'FREELANCE') AND IsActive = 1 AND MergedInto IS NULL ORDER BY AccountName;`);
  res.json({
    rows: q.recordsets[0].map(r => ({
      cid: t(r.CustomerNo), name: t(r.AccountName), type: t(r.PartyType), legacyType: t(r.LegacyType), legacyContact: t(r.LegacyContact),
      reason: t(r.Reason), agents: t(r.Agents), clients: r.Clients, done: !!r.ReviewedAt,
      reviewedBy: t(r.ReviewedBy), reviewedAt: t(r.ReviewedAt), note: t(r.ReviewNote),
    })),
    agents: q.recordsets[1].map(r => ({ cid: t(r.CustomerNo), name: t(r.AccountName), type: t(r.PartyType) })),
  });
}));
router.post('/review', wrap(async (req, res) => {
  const b = req.body || {};
  const type = str(b.type, 10);
  if (type && !['USER', 'BROKER', 'FREELANCE'].includes(type)) bad('ประเภทลูกค้าไม่ถูกต้อง');
  await (await pool()).request()
    .input('CustomerNo', sql.VarChar(20), cidOf(b.cid))
    .input('PartyType', sql.VarChar(10), type || null)
    .input('AgentNo', sql.VarChar(20), b.agentNo ? cidOf(b.agentNo) : null)
    .input('Done', sql.Bit, b.done === false ? 0 : 1)
    .input('Note', sql.NVarChar(300), str(b.note, 300))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_ReviewSave');
  res.json({ ok: true });
}));

module.exports = router;
