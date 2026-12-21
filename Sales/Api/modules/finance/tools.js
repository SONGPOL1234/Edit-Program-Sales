/* เครื่องมือบัญชีรอบห้า (Account_Tools.sql) ใต้ /api/account
   ค่าตั้ง        GET/POST /tools/setting
   ปิดงวด         GET /close  GET /close/check  POST /close  POST /close-reopen
   ภาษี           GET /tax/vat-lines  /tax/issues  /tax/pp30  /tax/vat-report  /tax/wht-file  GET/POST /tax/parties
   รอบจ่ายผู้ขาย   GET /payrun  /payrun/candidates  /payrun/:id  /payrun/:id/bank.csv  POST /payrun  /payrun-approve  /payrun-pay  /payrun-void
   ใบแจ้งยอด      GET /statement/list  /statement  POST /statement/send  /statement/optin
   พร้อมเพย์       GET /promptpay.svg
   สมุดรายวัน      GET /journal  /journal/tb  /gl  POST /gl/account  /gl/map  /gl/expmap
   สินทรัพย์       GET /assets  /assets/:id  POST /asset  /asset-dispose  /asset-void
   เงินสดย่อย      GET /petty  POST /petty-voucher  /petty-voucher-void  /petty-replenish
   e-Tax อีเมล    POST /etax-mail
   ส่งออกนอกบริษัท (อีเมลลูกค้า) ผ่าน Sys_Outbox เท่านั้น และต้องกดส่งเองหรือเปิดค่าตั้งก่อน */
const express = require('express');
const QR = require('qrcode');
const { sql, pool } = require('../../db');
const { userOf, str, date, num, bad, wrap, inTran } = require('../../routes/util');
const auth = require('../../routes/auth');
const promptpay = require('../../lib/promptpay');

const router = express.Router();
const r2 = v => Math.round(Number(v || 0) * 100) / 100;
const day = v => v == null ? null : (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const tx = v => v == null ? null : String(v).trim() || null;
const today = () => new Date().toISOString().slice(0, 10);
const isMgr = req => auth.has(req.user, ...auth.MANAGERS);
/* ค่าตั้งและผังบัญชีเป็นงานตั้งค่า (ผู้ดูแลระบบแก้ได้เหมือน auth.need)  อนุมัติรอบจ่าย / ปิดทั้งที่ค้าง เป็นการอนุมัติ = ผู้จัดการเท่านั้น */
const canConfig = req => auth.has(req.user, ...auth.MANAGERS, 'ADMIN');
const isTop = req => { const r = (req.user && req.user.roles) || []; return r.includes('GM') || r.includes('MD') || r.includes('ADMIN'); };
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

async function run(db, text, pairs) {
  const q = db ? new sql.Request(db) : (await pool()).request();
  for (const [k, type, val] of pairs || []) q.input(k, type, val);
  return q.query('SET NOCOUNT OFF; ' + text);
}
async function assertOpen(db, d) { await new sql.Request(db).input('D', sql.Date, d).execute('dbo.sp_Ac_AssertOpen'); }
function monthOf(v, need = true) {
  const s = str(v, 7);
  if (!s) { if (need) bad('กรุณาระบุเดือน'); return null; }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) bad('เดือนไม่ถูกต้อง (YYYY-MM)');
  return s;
}
const monthRange = m => { const [y, mo] = m.split('-').map(Number); const e = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); return { y, mo, from: m + '-01', to: e }; };
/* เลขผู้เสียภาษี 13 หลัก : เหมือน fn_Ac_TaxIdOk */
function taxIdOk(t) {
  const s = String(t || '').replace(/[^0-9]/g, '');
  if (s.length !== 13) return false;
  let sum = 0; for (let i = 0; i < 12; i++) sum += Number(s[i]) * (13 - i);
  return (11 - sum % 11) % 10 === Number(s[12]);
}
function csv(res, name, head, rows) {
  const q = v => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const body = [head, ...rows].map(r => r.map(q).join(',')).join('\r\n');
  res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', `attachment; filename="${name}"`).send('\uFEFF' + body);
}
async function setting(db) {
  const r = (await run(db, `SELECT * FROM dbo.Ac_Setting WHERE SettingId=1`)).recordset[0] || {};
  return { promptPayId: tx(r.PromptPayId), promptPayOn: !!r.PromptPayOn, etaxMailOn: !!r.EtaxMailOn, etaxMailCc: tx(r.EtaxMailCc),
    statementMailOn: !!r.StatementMailOn, statementDay: Number(r.StatementDay || 5), pettyFloat: r2(r.PettyFloat),
    attachRequiredOver: r2(r.AttachRequiredOver), taxEFiling: r.TaxEFiling == null ? true : !!r.TaxEFiling, updatedBy: tx(r.UpdatedBy), updatedAt: r.UpdatedAt || null };
}
async function enqueue(db, type, ref, payload) {
  await run(db, `EXEC dbo.sp_Sys_OutboxEnqueue @EventType=@T, @RefNo=@R, @Payload=@P`,
    [['T', sql.NVarChar(50), type], ['R', sql.NVarChar(100), ref], ['P', sql.NVarChar(sql.MAX), JSON.stringify(payload)]]);
}

/* ---------------- ค่าตั้ง ---------------- */
router.get('/tools/setting', wrap(async (req, res) => res.json({ ...(await setting(null)), canEdit: canConfig(req) })));
router.post('/tools/setting', wrap(async (req, res) => {
  const b = req.body || {};
  const ppId = str(b.promptPayId, 20);
  if (ppId && !promptpay.normalizeId(ppId)) bad('เลขพร้อมเพย์ต้องเป็นเบอร์มือถือ 10 หลัก เลข 13 หลัก หรือ e-Wallet 15 หลัก');
  if (ppId && ppId.replace(/\D/g, '').length === 13 && !taxIdOk(ppId)) bad('เลขผู้เสียภาษีของพร้อมเพย์ไม่ถูกต้อง (หลักตรวจสอบไม่ตรง)');
  const ppOn = !!b.promptPayOn;
  if (ppOn && !ppId) bad('เปิดพร้อมเพย์ต้องใส่เลขพร้อมเพย์');
  const cc = str(b.etaxMailCc, 200);
  if (cc && !EMAIL.test(cc)) bad('อีเมลสำเนา e-Tax ไม่ถูกต้อง');
  const sday = num(b.statementDay, 'วันส่งใบแจ้งยอด', 1, 28) || 5;
  const pf = num(b.pettyFloat, 'วงเงินสดย่อย', 0, 1e9) || 0;
  const ao = num(b.attachRequiredOver, 'ยอดที่ต้องแนบรูป', 0, 1e9) || 0;
  await run(null, `UPDATE dbo.Ac_Setting SET PromptPayId=@P, PromptPayOn=@PO, EtaxMailOn=@EO, EtaxMailCc=ISNULL(@CC, EtaxMailCc),
      StatementMailOn=@SO, StatementDay=@SD, PettyFloat=@PF, AttachRequiredOver=@AO, TaxEFiling=@EF, UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE SettingId=1`,
  [['P', sql.VarChar(15), ppId ? ppId.replace(/\D/g, '') : null], ['PO', sql.Bit, ppOn ? 1 : 0], ['EO', sql.Bit, b.etaxMailOn ? 1 : 0],
    ['CC', sql.NVarChar(200), cc], ['SO', sql.Bit, b.statementMailOn ? 1 : 0], ['SD', sql.TinyInt, sday], ['PF', sql.Decimal(18, 2), pf],
    ['AO', sql.Decimal(18, 2), ao], ['EF', sql.Bit, b.taxEFiling === false || b.taxEFiling === 0 ? 0 : 1], ['U', sql.NVarChar(100), userOf(req)]]);
  res.json({ ok: true, ...(await setting(null)) });
}));

/* ---------------- 1) ปิดงวด ---------------- */
router.get('/close', wrap(async (req, res) => {
  const y = num(req.query.year, 'ปี', 2000, 2100) || new Date().getFullYear();
  const q = await run(null, `SELECT KpiMonth m, ClosedBy, ClosedAt FROM dbo.Ac_KpiClose WHERE KpiYear=@Y;
    SELECT TOP (60) KpiYear y, KpiMonth m, Action, ByName, Reason, At = CONVERT(VARCHAR(16), At, 120) FROM dbo.Ac_KpiCloseHist WHERE KpiYear=@Y ORDER BY HistId DESC`,
  [['Y', sql.Int, y]]);
  const closed = new Map(q.recordsets[0].map(r => [Number(r.m), r]));
  res.json({
    year: y, canForce: isMgr(req), canReopen: isTop(req),
    months: Array.from({ length: 12 }, (_, i) => {
      const c = closed.get(i + 1);
      return { month: `${y}-${String(i + 1).padStart(2, '0')}`, closed: !!c, by: c ? tx(c.ClosedBy) : null, at: c ? c.ClosedAt : null };
    }),
    hist: q.recordsets[1].map(r => ({ month: `${r.y}-${String(r.m).padStart(2, '0')}`, action: r.Action, by: tx(r.ByName), reason: tx(r.Reason), at: r.At })),
  });
}));

async function closeChecks(m) {
  const { y, mo, from, to } = monthRange(m);
  const p = [['M', sql.Char(7), m], ['F', sql.Date, from], ['T', sql.Date, to], ['Y', sql.Int, y], ['Mo', sql.Int, mo]];
  const q = await run(null, `
    SELECT n = COUNT(*) FROM dbo.Ac_BankLine WHERE IsActive=1 AND TxnDate BETWEEN @F AND @T AND MatchKind IS NULL;
    SELECT n = COUNT(*) FROM dbo.Ac_Expense WHERE IsActive=1 AND Status='P' AND ExpenseDate BETWEEN @F AND @T;
    SELECT k, no FROM (
      SELECT k='IVN', no=InvNo FROM dbo.Ac_Inv WHERE Status='D' AND InvDate BETWEEN @F AND @T
      UNION ALL SELECT 'BLN', BillNo FROM dbo.Ac_Bill WHERE Status='D' AND DocDate BETWEEN @F AND @T
      UNION ALL SELECT 'RVN', RvNo FROM dbo.Ac_Rv WHERE Status='D' AND RvDate BETWEEN @F AND @T
      UNION ALL SELECT 'CTN', CtNo FROM dbo.Ac_Ct WHERE Status='D' AND CtDate BETWEEN @F AND @T
      UNION ALL SELECT 'APN', ApNo FROM dbo.Ac_Ap WHERE Status='D' AND ApDate BETWEEN @F AND @T
      UNION ALL SELECT 'PMN', PmNo FROM dbo.Ac_Pm WHERE Status='D' AND PayDate BETWEEN @F AND @T) d;
    SELECT Blocking, n = COUNT(*) FROM dbo.v_Ac_VatIssue WHERE Month=@M GROUP BY Blocking;
    SELECT n = COUNT(*) FROM (SELECT Src, DocNo FROM dbo.v_Ac_Journal WHERE Month=@M GROUP BY Src, DocNo HAVING ABS(SUM(Dr)-SUM(Cr)) > 0.005) u;
    SELECT n = COUNT(*) FROM dbo.v_Ac_Journal WHERE Month=@M AND AccountCode IS NULL;
    SELECT n = COUNT(*) FROM dbo.Ac_PayRun WHERE Status IN ('D','A') AND PayDate <= @T;
    SELECT n = COUNT(*) FROM dbo.Ac_CashIn WHERE IsActive=1 AND Wht > 0 AND NULLIF(LTRIM(RTRIM(WhtCertNo)), N'') IS NULL AND PaidDate BETWEEN @F AND @T;
    SELECT n = COUNT(*) FROM dbo.St_WriteOff WHERE Status='P';
    SELECT n = COUNT(*), amt = ISNULL(SUM(Amount), 0) FROM dbo.Ac_PettyVoucher WHERE IsVoid=0 AND ReplenishId IS NULL AND VDate <= @T;
    SELECT n = COUNT(*) FROM dbo.Ac_KpiClose WHERE KpiYear = YEAR(DATEADD(MONTH,-1,@F)) AND KpiMonth = MONTH(DATEADD(MONTH,-1,@F));
    SELECT n = COUNT(*) FROM dbo.Ac_KpiClose WHERE KpiYear=@Y AND KpiMonth=@Mo;`, p);
  const n = i => Number((q.recordsets[i][0] || {}).n || 0);
  const vat = b => Number((q.recordsets[3].find(r => !!r.Blocking === b) || {}).n || 0);
  const drafts = q.recordsets[2];
  const items = [
    { key: 'bank', level: 'block', n: n(0), label: 'รายการธนาคารในเดือนที่ยังไม่จับคู่', link: `bank.html?year=${y}&from=${from}&to=${to}&quick=${encodeURIComponent('ยังไม่จับคู่')}` },
    { key: 'expense', level: 'block', n: n(1), label: 'ค่าใช้จ่ายที่รออนุมัติ', link: `expense.html?from=${from}&to=${to}&chip=BOOK&quick=${encodeURIComponent('รออนุมัติ')}` },
    { key: 'draft', level: 'block', n: drafts.length, label: 'เอกสารฉบับร่างลงวันที่ในเดือน', detail: drafts.slice(0, 20).map(r => tx(r.no)) },
    { key: 'vatBlock', level: 'block', n: vat(true), label: 'ภาษีซื้อซ้ำหรือเกิน 6 เดือน (ใช้สิทธิ์ไม่ได้)', link: `tax.html?month=${m}#issues` },
    { key: 'journal', level: 'block', n: n(4) + n(5), label: 'สมุดรายวันไม่สมดุลหรือไม่มีรหัสบัญชี', link: `journal.html?month=${m}&quick=${encodeURIComponent('ไม่มีรหัสบัญชี')}` },
    { key: 'payrun', level: 'warn', n: n(6), label: 'รอบจ่ายผู้ขายที่ยังไม่จ่าย (ถึงวันจ่ายแล้ว)', link: `payrun.html?chip=DRAFT,APPROVED` },
    { key: 'whtCert', level: 'warn', n: n(7), label: 'รับเงินที่ลูกค้าหัก ณ ที่จ่ายแต่ยังไม่มีเลขหนังสือรับรอง', link: `income.html?from=${from}&to=${to}&quick=${encodeURIComponent('ยังไม่มีเลข 50 ทวิ')}` },
    { key: 'writeoff', level: 'warn', n: n(8), label: 'ขอตัดหนี้สูญที่รออนุมัติ', link: `writeoff.html?chip=P` },
    { key: 'petty', level: 'warn', n: Number(q.recordsets[9][0].n), label: 'ใบสำคัญเงินสดย่อยที่ยังไม่เบิกชดเชย (' + r2(q.recordsets[9][0].amt).toLocaleString('en-US') + ' บาท)', link: `petty.html?to=${to}&chip=WAIT` },
    { key: 'prev', level: 'warn', n: n(10) ? 0 : 1, label: 'เดือนก่อนหน้ายังไม่ปิด' },
    { key: 'vatWarn', level: 'warn', n: vat(false), label: 'ภาษีซื้อขาดเลขผู้เสียภาษี / เลขใบกำกับ หรืออัตราไม่ตรง', link: `tax.html?month=${m}#issues` },
  ];
  return { month: m, closed: n(11) > 0, items, blocking: items.filter(i => i.level === 'block' && i.n > 0).length };
}
router.get('/close/check', wrap(async (req, res) => res.json(await closeChecks(monthOf(req.query.month)))));
router.post('/close', wrap(async (req, res) => {
  const b = req.body || {}, m = monthOf(b.month), reason = str(b.reason, 300), force = !!b.force;
  const c = await closeChecks(m);
  if (c.closed) bad('เดือนนี้ปิดแล้ว');
  if (c.blocking && !force) bad('ยังมีรายการที่ต้องแก้ก่อนปิด ' + c.blocking + ' หัวข้อ');
  if (c.blocking && force && !isMgr(req)) bad('ปิดทั้งที่ยังมีรายการค้างได้เฉพาะผู้จัดการ');
  if (c.blocking && !reason) bad('ปิดทั้งที่ยังมีรายการค้างต้องใส่เหตุผล');
  const { y, mo } = monthRange(m);
  await run(null, `IF NOT EXISTS (SELECT 1 FROM dbo.Ac_KpiClose WHERE KpiYear=@Y AND KpiMonth=@M) INSERT dbo.Ac_KpiClose (KpiYear, KpiMonth, ClosedBy) VALUES (@Y, @M, @By);
    INSERT dbo.Ac_KpiCloseHist (KpiYear, KpiMonth, Action, ByName, Reason) VALUES (@Y, @M, 'CLOSE', @By, @R)`,
  [['Y', sql.Int, y], ['M', sql.Int, mo], ['By', sql.NVarChar(100), userOf(req)], ['R', sql.NVarChar(300), (c.blocking ? '[ปิดทั้งที่ค้าง ' + c.blocking + ' หัวข้อ] ' : '') + (reason || '')]]);
  res.json({ ok: true, month: m });
}));
router.post('/close-reopen', wrap(async (req, res) => {
  if (!isTop(req)) bad('เปิดเดือนได้เฉพาะ GM หรือ MD');
  const b = req.body || {}, m = monthOf(b.month), reason = str(b.reason, 300);
  if (!reason) bad('เปิดเดือนต้องใส่เหตุผล');
  const { y, mo } = monthRange(m);
  await run(null, `INSERT dbo.Ac_KpiCloseHist (KpiYear, KpiMonth, Action, ByName, Reason) VALUES (@Y, @M, 'REOPEN', @By, @R); DELETE dbo.Ac_KpiClose WHERE KpiYear=@Y AND KpiMonth=@M`,
    [['Y', sql.Int, y], ['M', sql.Int, mo], ['By', sql.NVarChar(100), userOf(req)], ['R', sql.NVarChar(300), reason]]);
  res.json({ ok: true, month: m });
}));

/* ---------------- 2-3) ภาษี ---------------- */
const vatLine = r => ({ month: tx(r.Month), side: r.Side, src: tx(r.Src), no: tx(r.DocNo), date: day(r.DocDate), party: tx(r.Party), taxId: tx(r.TaxId),
  branch: tx(r.Branch), ref: tx(r.RefNo), refDate: day(r.RefDate), base: r2(r.Base), vat: r2(r.Vat) });
async function vatLines(m, side) {
  return (await run(null, `SELECT * FROM dbo.v_Ac_VatLine WHERE Month=@M AND (@S IS NULL OR Side=@S) ORDER BY Side, DocDate, DocNo`,
    [['M', sql.Char(7), m], ['S', sql.VarChar(3), side]])).recordset.map(vatLine);
}
const sideOf = v => { const s = str(v, 3); if (s && !['IN', 'OUT'].includes(s)) bad('ด้านภาษีไม่ถูกต้อง'); return s; };
router.get('/tax/vat-lines', wrap(async (req, res) => res.json({ rows: await vatLines(monthOf(req.query.month), sideOf(req.query.side)) })));
router.get('/tax/issues', wrap(async (req, res) => {
  const m = monthOf(req.query.month, false);
  const rows = (await run(null, `SELECT TOP (1000) * FROM dbo.v_Ac_VatIssue WHERE (@M IS NULL OR Month=@M) ORDER BY Blocking DESC, Month DESC, DocDate`, [['M', sql.Char(7), m]])).recordset;
  res.json({ rows: rows.map(r => ({ month: tx(r.Month), src: tx(r.Src), no: tx(r.DocNo), date: day(r.DocDate), party: tx(r.Party), taxId: tx(r.TaxId),
    ref: tx(r.RefNo), refDate: day(r.RefDate), base: r2(r.Base), vat: r2(r.Vat), issue: r.Issue, blocking: !!r.Blocking })) });
}));
/* ภ.พ.30 รายเดือน : ภาษีซื้อไม่นับรายการที่ใช้สิทธิ์ไม่ได้ (ซ้ำ / เกิน 6 เดือน)  เครดิตยกไปเริ่มนับจากมกราคมของปีที่เลือก */
router.get('/tax/pp30', wrap(async (req, res) => {
  const y = num(req.query.year, 'ปี', 2000, 2100) || new Date().getFullYear();
  const rows = (await run(null, `
    SELECT l.Month, l.Side, Base = SUM(l.Base), Vat = SUM(l.Vat),
           BlockedVat = SUM(CASE WHEN b.DocNo IS NOT NULL THEN l.Vat ELSE 0 END), BlockedN = SUM(CASE WHEN b.DocNo IS NOT NULL THEN 1 ELSE 0 END)
    FROM dbo.v_Ac_VatLine l
    OUTER APPLY (SELECT TOP (1) i.DocNo FROM dbo.v_Ac_VatIssue i WHERE i.Blocking=1 AND i.Src=l.Src AND i.DocNo=l.DocNo AND l.Side='IN') b
    WHERE l.Month LIKE @Y + '-%' GROUP BY l.Month, l.Side`, [['Y', sql.Char(4), String(y)]])).recordset;
  let carry = 0;
  const months = Array.from({ length: 12 }, (_, i) => {
    const m = `${y}-${String(i + 1).padStart(2, '0')}`;
    const o = rows.find(r => r.Month === m && r.Side === 'OUT') || {}, n = rows.find(r => r.Month === m && r.Side === 'IN') || {};
    const outVat = r2(o.Vat), inVat = r2(Number(n.Vat || 0) - Number(n.BlockedVat || 0));
    const net = r2(outVat - inVat - carry);
    const row = { month: m, outBase: r2(o.Base), outVat, inBase: r2(n.Base), inVat, blockedVat: r2(n.BlockedVat), blockedN: Number(n.BlockedN || 0),
      carryIn: carry, pay: net > 0 ? net : 0, carryOut: net < 0 ? -net : 0 };
    carry = row.carryOut;
    return row;
  });
  res.json({ year: y, months });
}));
router.get('/tax/vat-report', wrap(async (req, res) => {
  const m = monthOf(req.query.month), side = sideOf(req.query.side) || 'OUT';
  const rows = await vatLines(m, side);
  const name = side === 'OUT' ? 'รายงานภาษีขาย' : 'รายงานภาษีซื้อ';
  csv(res, `${side === 'OUT' ? 'sales' : 'purchase'}-vat-${m}.csv`,
    ['ลำดับ', 'วันที่', 'เลขที่ใบกำกับ', side === 'OUT' ? 'ชื่อผู้ซื้อ' : 'ชื่อผู้ขาย', 'เลขประจำตัวผู้เสียภาษี', 'สาขา', 'มูลค่า', 'ภาษี', 'เอกสารในระบบ', name],
    rows.map((r, i) => [i + 1, side === 'IN' ? (r.refDate || r.date) : r.date, side === 'IN' ? (r.ref || r.no) : r.no, r.party, r.taxId, r.branch || '', r.base.toFixed(2), r.vat.toFixed(2), r.src + ' ' + r.no, '']));
}));
/* ไฟล์ ภ.ง.ด.3 / 53 แบบคั่นด้วย | (ร่างสำหรับนำเข้าโปรแกรมแปลงข้อมูลของกรมสรรพากร)  ต้องเทียบรูปแบบกับโปรแกรม RD Prep ก่อนใช้ยื่นจริงครั้งแรก */
router.get('/tax/wht-file', wrap(async (req, res) => {
  const m = monthOf(req.query.month), form = String(req.query.form || '53');
  if (!['3', '53'].includes(form)) bad('แบบต้องเป็น 3 หรือ 53');
  const rows = (await run(null, `SELECT WHNo, WHDate, PayeeName, TaxNo, PayeeAddr, IncomeType, Pct, Base, Tax, PayMode FROM dbo.v_Ac_WHTaxAll
    WHERE IsVoid=0 AND FormNo=@F AND CONVERT(CHAR(7), WHDate, 23)=@M ORDER BY WHDate, WHNo`, [['F', sql.TinyInt, form === '3' ? 4 : 7], ['M', sql.Char(7), m]])).recordset;
  const be = d => { const s = day(d); return s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${Number(s.slice(0, 4)) + 543}` : ''; };
  const head = ['ลำดับ', 'เลขประจำตัวผู้เสียภาษี', 'สาขา', 'ชื่อผู้มีเงินได้', 'ที่อยู่', 'วันที่จ่าย', 'ประเภทเงินได้', 'อัตราภาษี', 'จำนวนเงินที่จ่าย', 'ภาษีที่หัก', 'เงื่อนไข', 'เลขที่หนังสือรับรอง'];
  const data = rows.map((r, i) => [i + 1, String(r.TaxNo || '').replace(/\D/g, ''), '00000', tx(r.PayeeName), tx(r.PayeeAddr) || '', be(r.WHDate), tx(r.IncomeType),
    Number(r.Pct).toFixed(2), r2(r.Base).toFixed(2), r2(r.Tax).toFixed(2), Number(r.PayMode || 1), tx(r.WHNo)]);
  if (req.query.fmt === 'csv') return csv(res, `pnd${form}-${m}.csv`, head, data);
  const clean = v => String(v == null ? '' : v).replace(/[|\r\n]/g, ' ');
  res.set('Content-Type', 'text/plain; charset=utf-8').set('Content-Disposition', `attachment; filename="pnd${form}-${m}.txt"`)
    .send(data.map(r => r.map(clean).join('|')).join('\r\n'));
}));
/* ทะเบียนผู้ขาย/คู่ค้า : เลขภาษี สาขา บัญชีธนาคาร (ใช้ในรายงานภาษีซื้อและไฟล์โอนเงิน) */
router.get('/tax/parties', wrap(async (req, res) => {
  const q = await run(null, `SELECT * FROM dbo.Ac_PartyInfo ORDER BY PartyName;
    SELECT Party, Issue, n = COUNT(*) FROM dbo.v_Ac_VatIssue WHERE Issue IN ('NO_TAXID','BAD_TAXID') AND Party IS NOT NULL GROUP BY Party, Issue ORDER BY Party`);
  res.json({
    rows: q.recordsets[0].map(r => ({ name: tx(r.PartyName), taxId: tx(r.TaxId), branch: tx(r.Branch), bank: tx(r.BankName), acct: tx(r.BankAcct), acctName: tx(r.AcctName), email: tx(r.Email), by: tx(r.UpdatedBy) })),
    missing: q.recordsets[1].map(r => ({ name: tx(r.Party), issue: r.Issue, n: Number(r.n) })),
  });
}));
router.post('/tax/parties', wrap(async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 200) || bad('กรุณาใส่ชื่อคู่ค้า');
  const tax = str(b.taxId, 20) ? String(b.taxId).replace(/\D/g, '') : null;
  if (tax && !taxIdOk(tax)) bad('เลขผู้เสียภาษีไม่ถูกต้อง (ต้อง 13 หลักและหลักตรวจสอบตรง)');
  const br = str(b.branch, 5) ? String(b.branch).replace(/\D/g, '').padStart(5, '0') : null;
  if (br && br.length !== 5) bad('สาขาต้องเป็นตัวเลข 5 หลัก');
  const acct = str(b.acct, 30) ? String(b.acct).replace(/\D/g, '') : null;
  if (acct && (acct.length < 10 || acct.length > 15)) bad('เลขบัญชีธนาคารต้อง 10–15 หลัก');
  const email = str(b.email, 200);
  if (email && !EMAIL.test(email)) bad('อีเมลไม่ถูกต้อง');
  if (b.remove) { await run(null, `DELETE dbo.Ac_PartyInfo WHERE PartyName=@N`, [['N', sql.NVarChar(200), name]]); return res.json({ ok: true }); }
  await run(null, `MERGE dbo.Ac_PartyInfo AS t USING (SELECT @N PartyName) s ON t.PartyName=s.PartyName
    WHEN MATCHED THEN UPDATE SET TaxId=@T, Branch=@B, BankName=@BN, BankAcct=@A, AcctName=@AN, Email=@E, UpdatedBy=@U, UpdatedAt=SYSDATETIME()
    WHEN NOT MATCHED THEN INSERT (PartyName, TaxId, Branch, BankName, BankAcct, AcctName, Email, UpdatedBy) VALUES (@N, @T, @B, @BN, @A, @AN, @E, @U);`,
  [['N', sql.NVarChar(200), name], ['T', sql.VarChar(13), tax], ['B', sql.VarChar(5), br], ['BN', sql.NVarChar(100), str(b.bank, 100)],
    ['A', sql.VarChar(20), acct], ['AN', sql.NVarChar(200), str(b.acctName, 200)], ['E', sql.NVarChar(200), email], ['U', sql.NVarChar(100), userOf(req)]]);
  res.json({ ok: true });
}));

/* ---------------- 4) รอบจ่ายผู้ขาย ---------------- */
const RUN_ST = { D: 'DRAFT', A: 'APPROVED', P: 'PAID', V: 'VOID' };
async function candidates(db) {
  const r = await run(db, `
    SELECT Src='PO', RefId=p.ReceiptId, RefNo=CONVERT(NVARCHAR(30), p.DocNo), Supplier=p.SupplierName, SupInvoiceNo=CONVERT(NVARCHAR(30), p.SupInvoiceNo), p.DueDate,
           Amount = CAST(dbo.fn_Pd_ReceiptNet(p.ReceiptId) - ISNULL(p.PaidAmt, 0) AS DECIMAL(18,2))
    FROM dbo.v_Pd_Payable p
    WHERE p.IsPaid=0 AND p.ReceiptId > 0
    UNION ALL
    SELECT 'BOOK', a.ApId, a.ApNo, a.SupplierName, a.SupInvoiceNo, a.DueDate, a.Grand
    FROM dbo.Ac_Ap a WHERE a.Status='O' AND a.Paid=0`);
  const busy = (await run(db, `SELECT l.Src, l.RefNo FROM dbo.Ac_PayRunLine l JOIN dbo.Ac_PayRun h ON h.RunId=l.RunId WHERE h.Status IN ('D','A') AND l.PaidOk=0`)).recordset;
  const inRun = new Set(busy.map(x => x.Src + '|' + tx(x.RefNo)));
  return r.recordset.filter(x => Number(x.Amount) > 0.009).map(x => ({ src: x.Src, refId: x.RefId, ref: tx(x.RefNo), supplier: tx(x.Supplier), supInv: tx(x.SupInvoiceNo),
    due: day(x.DueDate), amount: r2(x.Amount), inRun: inRun.has(x.Src + '|' + tx(x.RefNo)), noInv: x.Src === 'PO' && !tx(x.SupInvoiceNo) }));
}
router.get('/payrun', wrap(async (req, res) => {
  const r = await run(null, `SELECT TOP (200) h.*, n = (SELECT COUNT(*) FROM dbo.Ac_PayRunLine l WHERE l.RunId=h.RunId), amt = (SELECT SUM(Amount) FROM dbo.Ac_PayRunLine l WHERE l.RunId=h.RunId),
      ok = (SELECT COUNT(*) FROM dbo.Ac_PayRunLine l WHERE l.RunId=h.RunId AND l.PaidOk=1) FROM dbo.Ac_PayRun h ORDER BY h.RunId DESC`);
  res.json({ canApprove: isMgr(req), rows: r.recordset.map(h => ({ id: h.RunId, no: tx(h.RunNo), payDate: day(h.PayDate), status: RUN_ST[h.Status], note: tx(h.Note),
    n: Number(h.n), amount: r2(h.amt), ok: Number(h.ok), by: tx(h.CreatedBy), approvedBy: tx(h.ApprovedBy), paidBy: tx(h.PaidBy), voidReason: tx(h.VoidReason) })) });
}));
router.get('/payrun/candidates', wrap(async (req, res) => res.json({ rows: await candidates(null) })));
async function runDetail(id) {
  const q = await run(null, `SELECT * FROM dbo.Ac_PayRun WHERE RunId=@I; SELECT l.*, pi.BankName, pi.BankAcct, pi.AcctName FROM dbo.Ac_PayRunLine l
    LEFT JOIN dbo.Ac_PartyInfo pi ON pi.PartyName = LTRIM(RTRIM(l.Supplier)) WHERE l.RunId=@I ORDER BY l.Ln`, [['I', sql.Int, id]]);
  const h = q.recordsets[0][0]; if (!h) bad('ไม่พบรอบจ่าย');
  return { id: h.RunId, no: tx(h.RunNo), payDate: day(h.PayDate), status: RUN_ST[h.Status], note: tx(h.Note), by: tx(h.CreatedBy), approvedBy: tx(h.ApprovedBy),
    approvedAt: h.ApprovedAt, paidBy: tx(h.PaidBy), paidAt: h.PaidAt, voidReason: tx(h.VoidReason),
    lines: q.recordsets[1].map(l => ({ ln: l.Ln, src: l.Src, refId: l.RefId, ref: tx(l.RefNo), supplier: tx(l.Supplier), supInv: tx(l.SupInvoiceNo), due: day(l.DueDate),
      amount: r2(l.Amount), result: tx(l.Result), ok: !!l.PaidOk, bank: tx(l.BankName), acct: tx(l.BankAcct), acctName: tx(l.AcctName) })) };
}
router.get('/payrun/:id', wrap(async (req, res) => res.json(await runDetail(num(req.params.id, 'รอบจ่าย', 1) || bad('รอบจ่ายไม่ถูกต้อง')))));
/* ไฟล์โอนเงินรวมตามผู้ขาย (CSV กลาง ๆ : ปรับคอลัมน์ให้ตรงระบบธนาคารที่ใช้ก่อนอัปโหลด) */
router.get('/payrun/:id/bank.csv', wrap(async (req, res) => {
  const d = await runDetail(num(req.params.id, 'รอบจ่าย', 1) || bad('รอบจ่ายไม่ถูกต้อง'));
  if (!['APPROVED', 'PAID'].includes(d.status)) bad('ไฟล์โอนเงินออกได้หลังอนุมัติรอบจ่าย');
  const g = new Map();
  for (const l of d.lines) {
    const k = l.supplier; const x = g.get(k) || { supplier: k, bank: l.bank, acct: l.acct, acctName: l.acctName, amount: 0, refs: [] };
    x.amount = r2(x.amount + l.amount); x.refs.push(l.supInv || l.ref); g.set(k, x);
  }
  csv(res, `payrun-${d.no.replace('/', '-')}.csv`, ['ลำดับ', 'ชื่อผู้รับ', 'ธนาคาร', 'เลขบัญชี', 'ชื่อบัญชี', 'จำนวนเงิน', 'วันที่โอน', 'อ้างอิง', 'หมายเหตุ'],
    [...g.values()].map((x, i) => [i + 1, x.supplier, x.bank || '', x.acct || '', x.acctName || '', x.amount.toFixed(2), d.payDate, d.no, (x.acct ? '' : 'ยังไม่มีเลขบัญชีในทะเบียนผู้ขาย · ') + x.refs.join(' ')]));
}));
router.post('/payrun', wrap(async (req, res) => {
  const b = req.body || {}, d = date(b.payDate, 'วันจ่าย') || bad('กรุณาระบุวันจ่าย');
  const pick = Array.isArray(b.items) ? b.items.map(x => (str(x.src, 4) || '') + '|' + (str(x.ref, 30) || '')) : [];
  if (!pick.length) bad('เลือกรายการที่จะจ่ายอย่างน้อย 1 รายการ');
  if (new Set(pick).size !== pick.length) bad('เลือกรายการซ้ำ');
  const id = await inTran(async db => {
    await assertOpen(db, d);
    const all = await candidates(db);
    const rows = pick.map(k => all.find(c => c.src + '|' + c.ref === k) || bad('รายการ ' + k.split('|')[1] + ' จ่ายแล้วหรือไม่อยู่ในรายการค้างจ่าย'));
    for (const r of rows) { if (r.inRun) bad(r.ref + ' อยู่ในรอบจ่ายอื่นที่ยังไม่จ่าย'); if (r.noInv) bad(r.ref + ' ยังไม่มีเลขใบแจ้งหนี้ผู้ขาย (ใส่ที่หน้าเจ้าหนี้ก่อน)'); }
    const no = await new sql.Request(db).input('Kind', sql.VarChar(3), 'PRN').input('D', sql.Date, d).output('No', sql.NVarChar(16)).execute('dbo.sp_Ac_ToolNo');
    const rid = (await run(db, `INSERT dbo.Ac_PayRun (RunNo, PayDate, Note, CreatedBy) OUTPUT inserted.RunId id VALUES (@N, @D, @Note, @U)`,
      [['N', sql.NVarChar(16), no.output.No], ['D', sql.Date, d], ['Note', sql.NVarChar(400), str(b.note, 400)], ['U', sql.NVarChar(100), userOf(req)]])).recordset[0].id;
    let ln = 1;
    for (const r of rows) await run(db, `INSERT dbo.Ac_PayRunLine (RunId, Ln, Src, RefId, RefNo, Supplier, SupInvoiceNo, DueDate, Amount) VALUES (@R, @L, @S, @I, @N, @Sup, @Inv, @Due, @A)`,
      [['R', sql.Int, rid], ['L', sql.Int, ln++], ['S', sql.VarChar(4), r.src], ['I', sql.Int, r.refId], ['N', sql.NVarChar(30), r.ref], ['Sup', sql.NVarChar(200), r.supplier],
        ['Inv', sql.NVarChar(30), r.supInv], ['Due', sql.Date, r.due], ['A', sql.Decimal(18, 2), r.amount]]);
    return rid;
  });
  res.json({ ok: true, id, ...(await runDetail(id)) });
}));
router.post('/payrun-approve', wrap(async (req, res) => {
  if (!isMgr(req)) bad('อนุมัติรอบจ่ายได้เฉพาะผู้จัดการ');
  const id = num((req.body || {}).id, 'รอบจ่าย', 1) || bad('กรุณาระบุรอบจ่าย');
  const r = await run(null, `UPDATE dbo.Ac_PayRun SET Status='A', ApprovedBy=@U, ApprovedAt=SYSDATETIME() WHERE RunId=@I AND Status='D' AND ISNULL(CreatedBy, N'') <> ISNULL(@U, N'-')`,
    [['I', sql.Int, id], ['U', sql.NVarChar(100), userOf(req)]]);
  if (!r.rowsAffected[0]) bad('อนุมัติไม่ได้ : รอบจ่ายต้องเป็นฉบับร่าง และผู้อนุมัติต้องไม่ใช่ผู้สร้าง');
  res.json({ ok: true });
}));
/* จ่ายตามรอบ : ใบรับของจัดซื้อผ่าน sp_Pd_PayReceipt (เลขอ้างอิง = เลขรอบ)  ใบตั้งหนี้ APN รวมเป็น PMN ต่อผู้ขายผ่าน books.act (ต้องตั้งให้ระบบนี้ออก PM)
   แต่ละบรรทัดจ่ายแยกกัน บรรทัดที่ไม่ผ่านเก็บเหตุไว้ กดจ่ายซ้ำได้จนครบ */
router.post('/payrun-pay', wrap(async (req, res) => {
  const id = num((req.body || {}).id, 'รอบจ่าย', 1) || bad('กรุณาระบุรอบจ่าย');
  const d = await runDetail(id), user = userOf(req);
  if (d.status !== 'APPROVED') bad('จ่ายได้เฉพาะรอบที่อนุมัติแล้ว');
  if (d.payDate > today()) bad('ยังไม่ถึงวันจ่าย (' + d.payDate + ')');
  const pay = str((req.body || {}).pay, 10) || 'TRANSFER';
  const books = require('./books');
  const setRes = (ln, ok, msg) => run(null, `UPDATE dbo.Ac_PayRunLine SET PaidOk=@O, Result=@M WHERE RunId=@R AND Ln=@L`,
    [['R', sql.Int, id], ['L', sql.Int, ln], ['O', sql.Bit, ok ? 1 : 0], ['M', sql.NVarChar(200), String(msg || '').slice(0, 200)]]);
  for (const l of d.lines.filter(x => !x.ok && x.src === 'PO')) {
    try {
      await (await pool()).request().input('ReceiptId', sql.Int, l.refId).input('PaidDate', sql.Date, d.payDate).input('PayRef', sql.NVarChar(60), d.no)
        .input('User', sql.NVarChar(50), user).input('PayAmt', sql.Decimal(14, 2), l.amount).input('PayBatch', sql.VarChar(40), d.no).execute('dbo.sp_Pd_PayReceipt');
      await setRes(l.ln, true, 'จ่ายแล้ว ' + d.no);
    } catch (e) { await setRes(l.ln, false, e.message); }
  }
  const book = d.lines.filter(x => !x.ok && x.src === 'BOOK');
  const bySup = new Map(); for (const l of book) bySup.set(l.supplier, [...(bySup.get(l.supplier) || []), l]);
  for (const [sup, ls] of bySup) {
    try {
      await books.assertIssuer('pm', d.payDate);
      const first = ls[0];
      const no = await books.act('pm', 'save', { date: d.payDate, pay, aps: ls.map(x => x.ref), bank: first.bank, note: 'รอบจ่าย ' + d.no + ' · ' + sup }, user);
      await books.act('pm', 'issue', { no }, user);
      for (const l of ls) await setRes(l.ln, true, no);
    } catch (e) { for (const l of ls) await setRes(l.ln, false, e.message); }
  }
  const after = await runDetail(id);
  if (after.lines.every(l => l.ok)) await run(null, `UPDATE dbo.Ac_PayRun SET Status='P', PaidBy=@U, PaidAt=SYSDATETIME() WHERE RunId=@I AND Status='A'`, [['I', sql.Int, id], ['U', sql.NVarChar(100), user]]);
  res.json({ ok: true, ...(await runDetail(id)) });
}));
router.post('/payrun-void', wrap(async (req, res) => {
  const b = req.body || {}, id = num(b.id, 'รอบจ่าย', 1) || bad('กรุณาระบุรอบจ่าย'), why = str(b.reason, 300) || bad('กรุณาใส่เหตุผลที่ยกเลิก');
  const r = await run(null, `UPDATE dbo.Ac_PayRun SET Status='V', VoidReason=@W WHERE RunId=@I AND Status IN ('D','A') AND NOT EXISTS (SELECT 1 FROM dbo.Ac_PayRunLine WHERE RunId=@I AND PaidOk=1)`,
    [['I', sql.Int, id], ['W', sql.NVarChar(300), why]]);
  if (!r.rowsAffected[0]) bad('ยกเลิกได้เฉพาะรอบที่ยังไม่มีรายการจ่ายแล้ว (รายการที่จ่ายแล้วให้ยกเลิกที่เอกสารจ่าย)');
  res.json({ ok: true });
}));

/* ---------------- 5) ใบแจ้งยอดลูกค้า ---------------- */
function bucket(daysOver) { const d = Number(daysOver || 0); return d <= 0 ? 'cur' : d <= 30 ? 'd30' : d <= 60 ? 'd60' : d <= 90 ? 'd90' : 'd90p'; }
router.get('/statement/list', wrap(async (req, res) => {
  const r = await run(null, `
    SELECT o.CustomerID, CustomerName = MIN(o.CustomerName), n = COUNT(*), Amount = SUM(o.Amount), OverAmt = SUM(CASE WHEN o.IsOver=1 THEN o.Amount ELSE 0 END), MaxDays = MAX(o.DaysOver),
           Email = COALESCE(MIN(sm.Email), MIN(p.Email)), OptIn = MAX(CASE WHEN sm.IsOn=1 THEN 1 ELSE 0 END),
           LastSent = (SELECT MAX(SentAt) FROM dbo.Ac_StatementLog l WHERE l.CustomerNo=o.CustomerID)
    FROM dbo.v_Ac_OpenInvoice o
    LEFT JOIN dbo.Ac_StatementMail sm ON sm.CustomerNo=o.CustomerID
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo=o.CustomerID
    GROUP BY o.CustomerID ORDER BY SUM(o.Amount) DESC`);
  res.json({ rows: r.recordset.map(x => ({ cid: tx(x.CustomerID), name: tx(x.CustomerName), n: Number(x.n), amount: r2(x.Amount), over: r2(x.OverAmt), maxDays: Number(x.MaxDays || 0),
    email: tx(x.Email), optIn: !!x.OptIn, lastSent: x.LastSent })) });
}));
async function statementOf(cid) {
  const q = await run(null, `
    SELECT TOP (1) CompanyNameTh, AddressText, TaxID, TelText FROM dbo.Qt_FormSetting ORDER BY SettingID;
    SELECT TOP (1) CustomerNo, AccountName, TaxID, BranchNo, Email FROM dbo.v_Cus_Master WHERE CustomerNo=@C;
    SELECT InvoiceNo, Biz, InvoiceDate, Amount, Due, DaysOver FROM dbo.v_Ac_OpenInvoice WHERE CustomerID=@C ORDER BY InvoiceDate, InvoiceNo;
    SELECT TOP (50) ReceiptNo, InvoiceNo, PaidDate, Amount, Wht FROM dbo.v_Ac_Receipt WHERE CustomerID=@C AND PaidDate >= DATEADD(DAY, -90, CAST(GETDATE() AS DATE)) ORDER BY PaidDate DESC;
    SELECT Email, IsOn FROM dbo.Ac_StatementMail WHERE CustomerNo=@C;
    SELECT TOP (10) AsOf, SentTo, Balance, Auto, SentBy, SentAt FROM dbo.Ac_StatementLog WHERE CustomerNo=@C ORDER BY SentAt DESC;`, [['C', sql.NVarChar(20), cid]]);
  const c = q.recordsets[1][0]; if (!c && !q.recordsets[2].length) bad('ไม่พบลูกค้า');
  const co = q.recordsets[0][0] || {};
  const inv = q.recordsets[2].map(r => ({ no: tx(r.InvoiceNo), biz: tx(r.Biz), date: day(r.InvoiceDate), due: day(r.Due), daysOver: Number(r.DaysOver || 0), amount: r2(r.Amount), bucket: bucket(r.DaysOver) }));
  const aging = { cur: 0, d30: 0, d60: 0, d90: 0, d90p: 0 };
  for (const i of inv) aging[i.bucket] = r2(aging[i.bucket] + i.amount);
  const sm = q.recordsets[4][0];
  return {
    asOf: today(),
    company: { name: tx(co.CompanyNameTh), address: tx(co.AddressText), taxId: tx(co.TaxID), tel: tx(co.TelText) },
    customer: { cid, name: c ? tx(c.AccountName) : null, taxId: c ? tx(c.TaxID) : null, branch: c ? tx(c.BranchNo) : null, email: (sm && tx(sm.Email)) || (c && tx(c.Email)) || null, optIn: !!(sm && sm.IsOn) },
    invoices: inv, aging, balance: r2(inv.reduce((a, i) => a + i.amount, 0)),
    receipts: q.recordsets[3].map(r => ({ no: tx(r.ReceiptNo), inv: tx(r.InvoiceNo), date: day(r.PaidDate), amount: r2(r.Amount), wht: r2(r.Wht) })),
    log: q.recordsets[5].map(r => ({ asOf: day(r.AsOf), to: tx(r.SentTo), balance: r2(r.Balance), auto: !!r.Auto, by: tx(r.SentBy), at: r.SentAt })),
  };
}
const money = v => Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function statementText(s) {
  const L = [`เรียน ${s.customer.name || s.customer.cid}`, '', `ใบแจ้งยอดค้างชำระ ณ วันที่ ${s.asOf}`, `ยอดค้างชำระรวม ${money(s.balance)} บาท (${s.invoices.length} ใบ)`, ''];
  for (const i of s.invoices) L.push(`- ${i.no}  ลงวันที่ ${i.date || '-'}  ครบกำหนด ${i.due || '-'}  ${money(i.amount)} บาท${i.daysOver > 0 ? '  (เกินกำหนด ' + i.daysOver + ' วัน)' : ''}`);
  L.push('', 'หากชำระแล้ว ขออภัยและขอบคุณมา ณ ที่นี้', s.company.name || '', s.company.tel || '');
  return L.join('\n');
}
/* ส่งใบแจ้งยอดเข้าคิว (ผู้ใช้กดเอง หรือ tools/statement-mail.js เมื่อเปิดส่งอัตโนมัติ) */
async function sendStatement(cid, to, user, isAuto) {
  if (!to || !EMAIL.test(to)) bad('อีเมลผู้รับไม่ถูกต้อง');
  const s = await statementOf(cid);
  if (!s.invoices.length) bad('ลูกค้านี้ไม่มียอดค้าง');
  await inTran(async db => {
    await run(db, `INSERT dbo.Ac_StatementLog (CustomerNo, AsOf, SentTo, Balance, Auto, SentBy) VALUES (@C, @D, @T, @B, @A, @U)`,
      [['C', sql.NVarChar(20), cid], ['D', sql.Date, s.asOf], ['T', sql.NVarChar(200), to], ['B', sql.Decimal(18, 2), s.balance], ['A', sql.Bit, isAuto ? 1 : 0], ['U', sql.NVarChar(100), user]]);
    await enqueue(db, 'STATEMENT', cid, { to, subject: `ใบแจ้งยอดค้างชำระ ${s.customer.name || cid} ณ ${s.asOf}`, text: statementText(s), mailOnly: true });
  });
  return s;
}
router.get('/statement', wrap(async (req, res) => res.json(await statementOf(str(req.query.cid, 20) || bad('กรุณาระบุลูกค้า')))));
router.post('/statement/send', wrap(async (req, res) => {
  const b = req.body || {};
  const s = await sendStatement(str(b.cid, 20) || bad('กรุณาระบุลูกค้า'), str(b.to, 200), userOf(req), false);
  res.json({ ok: true, balance: s.balance });
}));
router.post('/statement/optin', wrap(async (req, res) => {
  const b = req.body || {}, cid = str(b.cid, 20) || bad('กรุณาระบุลูกค้า'), email = str(b.email, 200);
  if (b.on && (!email || !EMAIL.test(email))) bad('เปิดส่งอัตโนมัติต้องมีอีเมลที่ถูกต้อง');
  await run(null, `MERGE dbo.Ac_StatementMail AS t USING (SELECT @C CustomerNo) s ON t.CustomerNo=s.CustomerNo
    WHEN MATCHED THEN UPDATE SET Email=ISNULL(@E, t.Email), IsOn=@O, UpdatedBy=@U, UpdatedAt=SYSDATETIME()
    WHEN NOT MATCHED AND @E IS NOT NULL THEN INSERT (CustomerNo, Email, IsOn, UpdatedBy) VALUES (@C, @E, @O, @U);`,
  [['C', sql.NVarChar(20), cid], ['E', sql.NVarChar(200), email], ['O', sql.Bit, b.on ? 1 : 0], ['U', sql.NVarChar(100), userOf(req)]]);
  res.json({ ok: true });
}));

/* ---------------- 6) พร้อมเพย์ ---------------- */
router.get('/promptpay.svg', wrap(async (req, res) => {
  const s = await setting(null);
  if (!s.promptPayOn || !s.promptPayId) return res.status(404).json({ error: 'ยังไม่เปิดพร้อมเพย์' });
  const amt = num(req.query.amount, 'ยอดเงิน', 0.01, 1e9);
  const svg = await QR.toString(promptpay.payload(s.promptPayId, amt), { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  res.set('Content-Type', 'image/svg+xml').set('Cache-Control', 'no-store').send(svg);
}));

/* ---------------- 8) สมุดรายวัน ---------------- */
router.get('/journal', wrap(async (req, res) => {
  const m = monthOf(req.query.month);
  const rows = (await run(null, `SELECT * FROM dbo.v_Ac_Journal WHERE Month=@M ORDER BY D, Src, DocNo, CASE WHEN Dr > 0 THEN 0 ELSE 1 END, AccountCode`, [['M', sql.Char(7), m]])).recordset
    .map(r => ({ src: tx(r.Src), no: tx(r.DocNo), date: day(r.D), party: tx(r.Party), key: tx(r.MapKey), expCode: tx(r.ExpCode), acct: tx(r.AccountCode), acctName: tx(r.AccountName), dr: r2(r.Dr), cr: r2(r.Cr) }));
  if (req.query.fmt === 'csv') return csv(res, `journal-${m}.csv`, ['วันที่', 'ที่มา', 'เลขที่', 'คู่ค้า', 'รหัสบัญชี', 'ชื่อบัญชี', 'เดบิต', 'เครดิต'],
    rows.map(r => [r.date, r.src, r.no, r.party, r.acct || '(ไม่มีรหัส ' + (r.expCode || r.key) + ')', r.acctName, r.dr.toFixed(2), r.cr.toFixed(2)]));
  res.json({ month: m, rows, dr: r2(rows.reduce((a, r) => a + r.dr, 0)), cr: r2(rows.reduce((a, r) => a + r.cr, 0)) });
}));
router.get('/journal/tb', wrap(async (req, res) => {
  const m = monthOf(req.query.month);
  const rows = (await run(null, `SELECT AccountCode, AccountName = MAX(AccountName), AccountType = MAX(AccountType),
      Dr = SUM(CASE WHEN Month=@M THEN Dr ELSE 0 END), Cr = SUM(CASE WHEN Month=@M THEN Cr ELSE 0 END), YDr = SUM(Dr), YCr = SUM(Cr)
    FROM dbo.v_Ac_Journal WHERE Month BETWEEN LEFT(@M, 4) + '-01' AND @M GROUP BY AccountCode ORDER BY AccountCode`, [['M', sql.Char(7), m]])).recordset
    .map(r => ({ acct: tx(r.AccountCode), name: tx(r.AccountName), type: r.AccountType, dr: r2(r.Dr), cr: r2(r.Cr), ydr: r2(r.YDr), ycr: r2(r.YCr), bal: r2(Number(r.YDr) - Number(r.YCr)) }));
  if (req.query.fmt === 'csv') return csv(res, `trial-balance-${m}.csv`, ['รหัสบัญชี', 'ชื่อบัญชี', 'เดบิตเดือนนี้', 'เครดิตเดือนนี้', 'เดบิตสะสมปี', 'เครดิตสะสมปี', 'คงเหลือ (เดบิต+)'],
    rows.map(r => [r.acct || '(ไม่มีรหัส)', r.name, r.dr.toFixed(2), r.cr.toFixed(2), r.ydr.toFixed(2), r.ycr.toFixed(2), r.bal.toFixed(2)]));
  res.json({ month: m, rows });
}));
router.get('/gl', wrap(async (req, res) => {
  const q = await run(null, `SELECT * FROM dbo.Ac_GLAccount ORDER BY AccountCode; SELECT * FROM dbo.Ac_GLMap ORDER BY MapKey; SELECT * FROM dbo.Ac_GLExpMap ORDER BY ExpCode;
    SELECT DISTINCT ExpCode FROM dbo.v_Ac_Journal WHERE ExpCode IS NOT NULL AND ExpCode NOT IN (SELECT ExpCode FROM dbo.Ac_GLExpMap) ORDER BY ExpCode`);
  res.json({ canEdit: canConfig(req),
    accounts: q.recordsets[0].map(r => ({ code: tx(r.AccountCode), name: tx(r.AccountName), type: r.AccountType, active: !!r.IsActive })),
    maps: q.recordsets[1].map(r => ({ key: tx(r.MapKey), name: tx(r.MapName), acct: tx(r.AccountCode) })),
    expMaps: q.recordsets[2].map(r => ({ expCode: tx(r.ExpCode), acct: tx(r.AccountCode) })),
    unmapped: q.recordsets[3].map(r => tx(r.ExpCode)) });
}));
const needMgr = req => { if (!canConfig(req)) bad('แก้ผังบัญชีได้เฉพาะผู้จัดการ'); };
router.post('/gl/account', wrap(async (req, res) => {
  needMgr(req);
  const b = req.body || {}, code = str(b.code, 10) || bad('กรุณาใส่รหัสบัญชี'), name = str(b.name, 120) || bad('กรุณาใส่ชื่อบัญชี'), type = str(b.type, 1);
  if (!/^[0-9A-Za-z-]{1,10}$/.test(code)) bad('รหัสบัญชีใช้ตัวเลข ตัวอักษร หรือ - ไม่เกิน 10 ตัว');
  if (!['A', 'L', 'Q', 'R', 'E'].includes(type)) bad('ประเภทบัญชีไม่ถูกต้อง');
  await run(null, `MERGE dbo.Ac_GLAccount AS t USING (SELECT @C AccountCode) s ON t.AccountCode=s.AccountCode
    WHEN MATCHED THEN UPDATE SET AccountName=@N, AccountType=@T, IsActive=@A WHEN NOT MATCHED THEN INSERT (AccountCode, AccountName, AccountType, IsActive) VALUES (@C, @N, @T, @A);`,
  [['C', sql.VarChar(10), code], ['N', sql.NVarChar(120), name], ['T', sql.Char(1), type], ['A', sql.Bit, b.active === false ? 0 : 1]]);
  res.json({ ok: true });
}));
router.post('/gl/map', wrap(async (req, res) => {
  needMgr(req);
  const b = req.body || {};
  const r = await run(null, `UPDATE dbo.Ac_GLMap SET AccountCode=@A, UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE MapKey=@K AND EXISTS (SELECT 1 FROM dbo.Ac_GLAccount WHERE AccountCode=@A AND IsActive=1)`,
    [['K', sql.VarChar(12), str(b.key, 12)], ['A', sql.VarChar(10), str(b.acct, 10)], ['U', sql.NVarChar(100), userOf(req)]]);
  if (!r.rowsAffected[0]) bad('ไม่พบคู่บัญชีหรือรหัสบัญชีที่ใช้งาน');
  res.json({ ok: true });
}));
router.post('/gl/expmap', wrap(async (req, res) => {
  needMgr(req);
  const b = req.body || {}, code = str(b.expCode, 15) || bad('กรุณาใส่รหัสค่าใช้จ่าย'), acct = str(b.acct, 10);
  if (!acct) { await run(null, `DELETE dbo.Ac_GLExpMap WHERE ExpCode=@E`, [['E', sql.NVarChar(15), code]]); return res.json({ ok: true }); }
  const ok = (await run(null, `SELECT 1 x FROM dbo.Ac_GLAccount WHERE AccountCode=@A AND IsActive=1`, [['A', sql.VarChar(10), acct]])).recordset.length;
  if (!ok) bad('ไม่พบรหัสบัญชีที่ใช้งาน');
  await run(null, `MERGE dbo.Ac_GLExpMap AS t USING (SELECT @E ExpCode) s ON t.ExpCode=s.ExpCode WHEN MATCHED THEN UPDATE SET AccountCode=@A, UpdatedBy=@U, UpdatedAt=SYSDATETIME()
    WHEN NOT MATCHED THEN INSERT (ExpCode, AccountCode, UpdatedBy) VALUES (@E, @A, @U);`, [['E', sql.NVarChar(15), code], ['A', sql.VarChar(10), acct], ['U', sql.NVarChar(100), userOf(req)]]);
  res.json({ ok: true });
}));

/* ---------------- 9) สินทรัพย์ ---------------- */
router.get('/assets', wrap(async (req, res) => {
  const asof = date(req.query.asof, 'ณ วันที่') || today();
  const r = await run(null, `SELECT a.*, Acc = ISNULL(d.Acc, 0), MonthDep = ISNULL(d.Cur, 0), Months = ISNULL(d.n, 0)
    FROM dbo.Ac_Asset a
    OUTER APPLY (SELECT Acc = SUM(Dep), n = COUNT(*), Cur = SUM(CASE WHEN Month = CONVERT(CHAR(7), @D, 23) THEN Dep ELSE 0 END) FROM dbo.v_Ac_AssetDep v WHERE v.AssetId=a.AssetId AND v.MonthEnd <= EOMONTH(@D)) d
    WHERE a.IsActive=1 OR @All=1 ORDER BY a.AssetCode`, [['D', sql.Date, asof], ['All', sql.Bit, req.query.all === '1' ? 1 : 0]]);
  const rows = r.recordset.map(a => ({ id: a.AssetId, code: tx(a.AssetCode), name: tx(a.AssetName), category: tx(a.Category), location: tx(a.Location), acquire: day(a.AcquireDate),
    cost: r2(a.Cost), salvage: r2(a.Salvage), life: a.LifeMonths, docRef: tx(a.DocRef), note: tx(a.Note), active: !!a.IsActive,
    disposeDate: day(a.DisposeDate), disposeAmt: a.DisposeAmt == null ? null : r2(a.DisposeAmt), disposeNote: tx(a.DisposeNote),
    acc: r2(a.Acc), monthDep: r2(a.MonthDep), months: Number(a.Months), book: r2(Number(a.Cost) - Number(a.Acc)) }));
  res.json({ asof, rows, cost: r2(rows.reduce((s, a) => s + a.cost, 0)), acc: r2(rows.reduce((s, a) => s + a.acc, 0)), book: r2(rows.reduce((s, a) => s + a.book, 0)) });
}));
router.get('/assets/:id', wrap(async (req, res) => {
  const id = num(req.params.id, 'สินทรัพย์', 1) || bad('สินทรัพย์ไม่ถูกต้อง');
  const r = await run(null, `SELECT Month, MonthEnd, Seq, Dep FROM dbo.v_Ac_AssetDep WHERE AssetId=@I ORDER BY Seq`, [['I', sql.Int, id]]);
  let acc = 0;
  res.json({ rows: r.recordset.map(x => { acc = r2(acc + Number(x.Dep)); return { month: tx(x.Month), seq: x.Seq, dep: r2(x.Dep), acc }; }) });
}));
/* เดือนค่าเสื่อมที่ปิดแล้ว : ห้ามแก้ค่าที่กระทบค่าเสื่อม */
async function closedDep(db, id) {
  return Number((await run(db, `SELECT n = COUNT(*) FROM dbo.v_Ac_AssetDep v JOIN dbo.Ac_KpiClose c ON c.KpiYear = YEAR(v.MonthEnd) AND c.KpiMonth = MONTH(v.MonthEnd) WHERE v.AssetId=@I`, [['I', sql.Int, id]])).recordset[0].n);
}
router.post('/asset', wrap(async (req, res) => {
  const b = req.body || {}, id = num(b.id, 'สินทรัพย์', 1);
  const code = str(b.code, 30) || bad('กรุณาใส่รหัสสินทรัพย์'), name = str(b.name, 200) || bad('กรุณาใส่ชื่อสินทรัพย์');
  const acq = date(b.acquire, 'วันที่ได้มา') || bad('กรุณาระบุวันที่ได้มา');
  const cost = num(b.cost, 'ราคาทุน', 0.01, 1e12) || bad('กรุณาใส่ราคาทุน');
  const salvage = num(b.salvage, 'ราคาซาก', 0, 1e12); const sv = salvage == null ? 1 : salvage;
  if (sv >= cost) bad('ราคาซากต้องน้อยกว่าราคาทุน');
  const life = num(b.life, 'อายุใช้งาน (เดือน)', 1, 600) || bad('กรุณาใส่อายุใช้งานเป็นเดือน');
  const out = await inTran(async db => {
    const vals = [['C', sql.NVarChar(30), code], ['N', sql.NVarChar(200), name], ['Cat', sql.NVarChar(60), str(b.category, 60)], ['L', sql.NVarChar(100), str(b.location, 100)],
      ['D', sql.Date, acq], ['Cost', sql.Decimal(18, 2), cost], ['S', sql.Decimal(18, 2), sv], ['Life', sql.Int, Math.round(life)], ['Ref', sql.NVarChar(40), str(b.docRef, 40)],
      ['Note', sql.NVarChar(400), str(b.note, 400)], ['U', sql.NVarChar(100), userOf(req)]];
    if (!id) {
      await assertOpen(db, acq);
      return (await run(db, `INSERT dbo.Ac_Asset (AssetCode, AssetName, Category, Location, AcquireDate, Cost, Salvage, LifeMonths, DocRef, Note, CreatedBy) OUTPUT inserted.AssetId id
        VALUES (@C, @N, @Cat, @L, @D, @Cost, @S, @Life, @Ref, @Note, @U)`, vals)).recordset[0].id;
    }
    const cur = (await run(db, `SELECT * FROM dbo.Ac_Asset WITH (UPDLOCK) WHERE AssetId=@I AND IsActive=1`, [['I', sql.Int, id]])).recordset[0] || bad('ไม่พบสินทรัพย์');
    const depChange = day(cur.AcquireDate) !== acq || r2(cur.Cost) !== r2(cost) || r2(cur.Salvage) !== r2(sv) || cur.LifeMonths !== Math.round(life);
    if (depChange && await closedDep(db, id)) bad('มีเดือนที่คิดค่าเสื่อมและปิดงวดแล้ว แก้วันที่ได้มา ราคาทุน ราคาซาก หรืออายุไม่ได้ (แก้ได้แค่ชื่อ หมวด ที่ตั้ง หมายเหตุ)');
    if (depChange) await assertOpen(db, acq);
    await run(db, `UPDATE dbo.Ac_Asset SET AssetCode=@C, AssetName=@N, Category=@Cat, Location=@L, AcquireDate=@D, Cost=@Cost, Salvage=@S, LifeMonths=@Life, DocRef=@Ref, Note=@Note,
      UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE AssetId=@I`, [['I', sql.Int, id], ...vals]);
    return id;
  }).catch(e => { if (/UQ_Ac_Asset_Code/.test(e.message)) bad('รหัสสินทรัพย์นี้มีแล้ว'); throw e; });
  res.json({ ok: true, id: out });
}));
router.post('/asset-dispose', wrap(async (req, res) => {
  const b = req.body || {}, id = num(b.id, 'สินทรัพย์', 1) || bad('กรุณาระบุสินทรัพย์');
  const d = date(b.date, 'วันที่จำหน่าย') || bad('กรุณาระบุวันที่จำหน่าย');
  await inTran(async db => {
    await assertOpen(db, d);
    const a = (await run(db, `SELECT AcquireDate, DisposeDate FROM dbo.Ac_Asset WITH (UPDLOCK) WHERE AssetId=@I AND IsActive=1`, [['I', sql.Int, id]])).recordset[0] || bad('ไม่พบสินทรัพย์');
    if (a.DisposeDate) bad('สินทรัพย์นี้จำหน่ายแล้ว');
    if (d < day(a.AcquireDate)) bad('วันที่จำหน่ายก่อนวันที่ได้มา');
    await run(db, `UPDATE dbo.Ac_Asset SET DisposeDate=@D, DisposeAmt=@A, DisposeNote=@N, UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE AssetId=@I`,
      [['I', sql.Int, id], ['D', sql.Date, d], ['A', sql.Decimal(18, 2), num(b.amount, 'ราคาขาย', 0, 1e12) || 0], ['N', sql.NVarChar(300), str(b.note, 300)], ['U', sql.NVarChar(100), userOf(req)]]);
  });
  res.json({ ok: true });
}));
router.post('/asset-void', wrap(async (req, res) => {
  const b = req.body || {}, id = num(b.id, 'สินทรัพย์', 1) || bad('กรุณาระบุสินทรัพย์'), why = str(b.reason, 300) || bad('กรุณาใส่เหตุผล');
  await inTran(async db => {
    if (await closedDep(db, id)) bad('มีเดือนที่คิดค่าเสื่อมและปิดงวดแล้ว ยกเลิกไม่ได้ ให้บันทึกจำหน่ายแทน');
    const r = await run(db, `UPDATE dbo.Ac_Asset SET IsActive=0, Note=LEFT(ISNULL(Note + N' · ', N'') + N'ยกเลิก : ' + @W, 400), UpdatedBy=@U, UpdatedAt=SYSDATETIME() WHERE AssetId=@I AND IsActive=1`,
      [['I', sql.Int, id], ['W', sql.NVarChar(300), why], ['U', sql.NVarChar(100), userOf(req)]]);
    if (!r.rowsAffected[0]) bad('ไม่พบสินทรัพย์');
  });
  res.json({ ok: true });
}));

/* ---------------- 9) เงินสดย่อย (ระบบวงเงินคงที่) ---------------- */
router.get('/petty', wrap(async (req, res) => {
  const s = await setting(null);
  const q = await run(null, `SELECT TOP (300) v.*, r.ReplDate FROM dbo.Ac_PettyVoucher v LEFT JOIN dbo.Ac_PettyReplenish r ON r.ReplenishId=v.ReplenishId ORDER BY v.VDate DESC, v.VoucherId DESC;
    SELECT TOP (50) r.*, n = (SELECT COUNT(*) FROM dbo.Ac_PettyVoucher v WHERE v.ReplenishId=r.ReplenishId) FROM dbo.Ac_PettyReplenish r ORDER BY r.ReplDate DESC, r.ReplenishId DESC;
    SELECT Spent = ISNULL(SUM(Amount), 0), n = COUNT(*) FROM dbo.Ac_PettyVoucher WHERE IsVoid=0 AND ReplenishId IS NULL;`);
  const spent = r2(q.recordsets[2][0].Spent);
  res.json({ float: s.pettyFloat, spent, balance: r2(s.pettyFloat - spent), pending: Number(q.recordsets[2][0].n),
    vouchers: q.recordsets[0].map(v => ({ id: v.VoucherId, no: tx(v.VoucherNo), date: day(v.VDate), payee: tx(v.Payee), title: tx(v.Title), expCode: tx(v.ExpCode), amount: r2(v.Amount),
      vat: r2(v.VatAmt), receipt: tx(v.ReceiptNo), replenished: day(v.ReplDate), void: !!v.IsVoid, voidReason: tx(v.VoidReason), by: tx(v.CreatedBy) })),
    replenish: q.recordsets[1].map(r => ({ id: r.ReplenishId, date: day(r.ReplDate), amount: r2(r.Amount), bankRef: tx(r.BankRef), n: Number(r.n), by: tx(r.CreatedBy) })) });
}));
router.post('/petty-voucher', wrap(async (req, res) => {
  const b = req.body || {}, d = date(b.date, 'วันที่') || bad('กรุณาระบุวันที่');
  const payee = str(b.payee, 200) || bad('กรุณาใส่ผู้รับเงิน'), title = str(b.title, 200) || bad('กรุณาใส่รายการ');
  const amt = num(b.amount, 'จำนวนเงิน', 0.01, 1e9) || bad('กรุณาใส่จำนวนเงิน'), vat = num(b.vat, 'ภาษีซื้อ', 0, 1e9) || 0;
  if (vat >= amt) bad('ภาษีซื้อต้องน้อยกว่าจำนวนเงิน');
  if (d > today()) bad('วันที่เป็นวันอนาคตไม่ได้');
  const no = await inTran(async db => {
    await assertOpen(db, d);
    const s = await setting(db);
    const spent = Number((await run(db, `SELECT s = ISNULL(SUM(Amount), 0) FROM dbo.Ac_PettyVoucher WITH (UPDLOCK, HOLDLOCK) WHERE IsVoid=0 AND ReplenishId IS NULL`)).recordset[0].s);
    if (spent + amt > s.pettyFloat + 0.001) bad('เงินสดย่อยคงเหลือไม่พอ (คงเหลือ ' + money(s.pettyFloat - spent) + ' บาท) : เบิกชดเชยก่อน หรือผู้จัดการเพิ่มวงเงินที่หน้า ค่าตั้งบัญชี');
    const n = await new sql.Request(db).input('Kind', sql.VarChar(3), 'PCV').input('D', sql.Date, d).output('No', sql.NVarChar(16)).execute('dbo.sp_Ac_ToolNo');
    const ins = await run(db, `INSERT dbo.Ac_PettyVoucher (VoucherNo, VDate, Payee, Title, ExpCode, Amount, VatAmt, ReceiptNo, CreatedBy) OUTPUT inserted.VoucherId id VALUES (@N, @D, @P, @T, @E, @A, @V, @R, @U)`,
      [['N', sql.NVarChar(16), n.output.No], ['D', sql.Date, d], ['P', sql.NVarChar(200), payee], ['T', sql.NVarChar(200), title], ['E', sql.NVarChar(15), str(b.expCode, 15)],
        ['A', sql.Decimal(18, 2), amt], ['V', sql.Decimal(18, 2), vat], ['R', sql.NVarChar(40), str(b.receipt, 40)], ['U', sql.NVarChar(100), userOf(req)]]);
    return { no: n.output.No, id: ins.recordset[0].id };
  });
  res.json({ ok: true, ...no });
}));
router.post('/petty-voucher-void', wrap(async (req, res) => {
  const b = req.body || {}, id = num(b.id, 'ใบสำคัญ', 1) || bad('กรุณาระบุใบสำคัญ'), why = str(b.reason, 300) || bad('กรุณาใส่เหตุผลที่ยกเลิก');
  await inTran(async db => {
    const v = (await run(db, `SELECT VDate, ReplenishId, IsVoid FROM dbo.Ac_PettyVoucher WITH (UPDLOCK) WHERE VoucherId=@I`, [['I', sql.Int, id]])).recordset[0] || bad('ไม่พบใบสำคัญ');
    if (v.IsVoid) bad('ใบนี้ยกเลิกแล้ว');
    if (v.ReplenishId) bad('ใบนี้เบิกชดเชยแล้ว ยกเลิกไม่ได้');
    await assertOpen(db, day(v.VDate));
    await run(db, `UPDATE dbo.Ac_PettyVoucher SET IsVoid=1, VoidReason=@W WHERE VoucherId=@I`, [['I', sql.Int, id], ['W', sql.NVarChar(300), why]]);
  });
  res.json({ ok: true });
}));
/* เบิกชดเชย : รวมใบสำคัญที่ยังไม่ชดเชยทั้งหมดถึงวันที่เบิก */
router.post('/petty-replenish', wrap(async (req, res) => {
  const b = req.body || {}, d = date(b.date, 'วันที่เบิก') || bad('กรุณาระบุวันที่เบิก');
  const out = await inTran(async db => {
    await assertOpen(db, d);
    const s = Number((await run(db, `SELECT s = ISNULL(SUM(Amount), 0) FROM dbo.Ac_PettyVoucher WITH (UPDLOCK, HOLDLOCK) WHERE IsVoid=0 AND ReplenishId IS NULL AND VDate <= @D`, [['D', sql.Date, d]])).recordset[0].s);
    if (s <= 0) bad('ไม่มีใบสำคัญที่รอเบิกชดเชย');
    const ids = (await run(db, `SELECT VoucherId FROM dbo.Ac_PettyVoucher WHERE IsVoid=0 AND ReplenishId IS NULL AND VDate <= @D`, [['D', sql.Date, d]])).recordset.map(x => x.VoucherId);
    await require('./assist').needAttach(db, 'PCV', ids, 'ใบสำคัญ');
    const id = (await run(db, `INSERT dbo.Ac_PettyReplenish (ReplDate, Amount, BankRef, CreatedBy) OUTPUT inserted.ReplenishId id VALUES (@D, @A, @R, @U)`,
      [['D', sql.Date, d], ['A', sql.Decimal(18, 2), s], ['R', sql.NVarChar(60), str(b.bankRef, 60)], ['U', sql.NVarChar(100), userOf(req)]])).recordset[0].id;
    await run(db, `UPDATE dbo.Ac_PettyVoucher SET ReplenishId=@I WHERE IsVoid=0 AND ReplenishId IS NULL AND VDate <= @D`, [['I', sql.Int, id], ['D', sql.Date, d]]);
    return { id, amount: r2(s) };
  });
  res.json({ ok: true, ...out });
}));

/* ---------------- 10) e-Tax Invoice by Email ----------------
   ส่ง PDF ของใบกำกับ / ใบเสร็จ ไปยังลูกค้าและสำเนาถึงระบบรับของ สพธอ. (ค่าตั้ง EtaxMailCc)  ต้องเปิดในค่าตั้งก่อน
   ยังไม่ได้ลงลายมือชื่อดิจิทัล : ต้องมีใบรับรองอิเล็กทรอนิกส์และตรวจเงื่อนไขกับกรมสรรพากรก่อนใช้แทนใบกระดาษ */
router.post('/etax-mail', wrap(async (req, res) => {
  const b = req.body || {}, kind = str(b.kind, 2), no = str(b.no, 30) || bad('กรุณาระบุเลขเอกสาร'), to = str(b.to, 200);
  if (!['iv', 'rv'].includes(kind)) bad('ส่งได้เฉพาะใบกำกับภาษีหรือใบเสร็จ');
  if (!to || !EMAIL.test(to)) bad('อีเมลผู้รับไม่ถูกต้อง');
  const s = await setting(null);
  if (!s.etaxMailOn) bad('ยังไม่เปิดส่ง e-Tax ทางอีเมล (ผู้จัดการเปิดได้ที่หน้า ค่าตั้งบัญชี)');
  const f = await require('./etax').pdfOf(kind, no);   /* ตรวจว่าสร้างเอกสารได้ก่อนเข้าคิว */
  const subject = `${kind === 'iv' ? 'ใบกำกับภาษี' : 'ใบเสร็จรับเงิน'} ${f.no}`;
  const text = [`เรียน ${(f.buyer && f.buyer.name) || ''}`, '', `ส่ง${kind === 'iv' ? 'ใบกำกับภาษี' : 'ใบเสร็จรับเงิน'}เลขที่ ${f.no} ตามไฟล์แนบ (PDF)`, '', 'อีเมลนี้ส่งจากระบบอัตโนมัติ'].join('\n');
  await inTran(async db => {
    await run(db, `INSERT dbo.Ac_EtaxMail (Kind, DocNo, SentTo, Cc, SentBy) VALUES (@K, @N, @T, @C, @U)`,
      [['K', sql.VarChar(2), kind], ['N', sql.NVarChar(30), f.no], ['T', sql.NVarChar(200), to], ['C', sql.NVarChar(200), s.etaxMailCc], ['U', sql.NVarChar(100), userOf(req)]]);
    await enqueue(db, 'ETAX', f.no, { to, cc: s.etaxMailCc || null, subject, text, etax: { kind, no: f.no }, mailOnly: true });
  });
  res.json({ ok: true, no: f.no, cc: s.etaxMailCc });
}));
router.get('/etax-mail', wrap(async (req, res) => {
  const r = await run(null, `SELECT TOP (50) * FROM dbo.Ac_EtaxMail WHERE (@N IS NULL OR DocNo=@N) ORDER BY SentAt DESC`, [['N', sql.NVarChar(30), str(req.query.no, 30)]]);
  res.json({ on: (await setting(null)).etaxMailOn, rows: r.recordset.map(x => ({ kind: x.Kind, no: tx(x.DocNo), to: tx(x.SentTo), cc: tx(x.Cc), by: tx(x.SentBy), at: x.SentAt })) });
}));

module.exports = router;
module.exports.statementOf = statementOf;
module.exports.sendStatement = sendStatement;
module.exports.setting = setting;
module.exports.taxIdOk = taxIdOk;
module.exports.closeChecks = closeChecks;
