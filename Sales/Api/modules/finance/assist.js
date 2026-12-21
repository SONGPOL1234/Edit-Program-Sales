/* งานบัญชีให้ใช้ง่ายขึ้น (Account_Usability.sql ขั้น 67) ใต้ /api/account
   ชื่อคู่ค้า        GET  /parties/suggest?q=        ชื่อจากทะเบียนผู้ขาย ทะเบียนจัดซื้อ โปรแกรมเดิม และที่เคยใช้ พร้อมเลขผู้เสียภาษี
   แดชบอร์ด        GET  /assist/today              รอบจ่าย ภาษีซื้อที่ต้องตรวจ เงินสดย่อย ปิดงวดเดือนก่อน กำหนดยื่นภาษี
   ใบแจ้งยอด        POST /statement/send-bulk       { cids: [] } ส่งหลายลูกค้าในครั้งเดียว (อีเมลจากที่ขอรับไว้หรือทะเบียนลูกค้า)
   statement ธนาคาร GET/POST /bank/profiles        รูปแบบคอลัมน์ที่บันทึกไว้  (นำเข้าเองที่ POST /bank-import ใน account.js)
   ไฟล์แนบ          POST /attach?kind=&id=&name=   (ตัวไฟล์ทั้งก้อน)  GET /attach/list?kind=&id=  GET /attach/file?id=  POST /attach-remove
   บังคับแนบ        needAttach(db, kind, ids)  ใช้ตอนอนุมัติรายจ่าย ออกเลขรายจ่าย และเบิกชดเชยเงินสดย่อย (ค่าตั้ง AttachRequiredOver, 0 = ไม่บังคับ) */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { sql, pool } = require('../../db');
const { userOf, str, num, bad, wrap, BadRequest } = require('../../routes/util');
const auth = require('../../routes/auth');
const tools = require('./tools');

const router = express.Router();
const FILES_DIR = path.resolve(process.env.FILES_DIR || path.join(__dirname, '..', '..', 'storage'));
const MAX_FILE = 10 * 1024 * 1024;
const KINDS = { EXP: ['Ac_Expense', 'ExpenseId', 'Amount'], PCV: ['Ac_PettyVoucher', 'VoucherId', 'Amount'], AP: ['Ac_Ap', 'ApId', 'Grand'] };
const r2 = v => Math.round(Number(v || 0) * 100) / 100;
const tx = v => v == null ? null : String(v).trim() || null;
const day = v => v == null ? null : (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const isMgr = req => auth.has(req.user, ...auth.MANAGERS);
const localToday = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

async function run(db, text, pairs) {
  const q = db ? new sql.Request(db) : (await pool()).request();
  for (const [k, type, val] of pairs || []) q.input(k, type, val);
  return q.query('SET NOCOUNT OFF; ' + text);
}

/* ---------------- 1) ชื่อคู่ค้า ---------------- */
router.get('/parties/suggest', wrap(async (req, res) => {
  const q = str(req.query.q, 100);
  const like = q ? '%' + q.replace(/[[%_]/g, c => '[' + c + ']') + '%' : '%';
  const legacy = (await run(null, `SELECT n = CASE WHEN OBJECT_ID('dbo.tblSupplier') IS NULL THEN 0 ELSE 1 END`)).recordset[0].n;
  const r = await run(null, `
    WITH s AS (
      SELECT Name = LTRIM(RTRIM(PartyName)), TaxId, Branch, Addr = CAST(NULL AS NVARCHAR(400)), Src = 'REG', Pri = 1 FROM dbo.Ac_PartyInfo
      UNION ALL SELECT LTRIM(RTRIM(SupplierName)), NULLIF(REPLACE(REPLACE(TaxId, '-', ''), ' ', ''), ''), NULL, NULL, 'PD', 2 FROM dbo.Pd_Supplier
      ${legacy ? `UNION ALL SELECT LTRIM(RTRIM(SuppName)), NULLIF(REPLACE(REPLACE(CONVERT(NVARCHAR(40), TaxNo), '-', ''), ' ', ''), ''), CONVERT(NVARCHAR(5), SuppBranch), CONVERT(NVARCHAR(400), Address), 'OLD', 3 FROM dbo.tblSupplier` : ''}
      UNION ALL SELECT DISTINCT LTRIM(RTRIM(SupplierName)), NULL, NULL, NULL, 'USED', 4 FROM dbo.Ac_Ap
      UNION ALL SELECT DISTINCT LTRIM(RTRIM(Payee)), NULL, NULL, NULL, 'USED', 4 FROM dbo.Ac_Expense WHERE IsActive = 1
      UNION ALL SELECT DISTINCT LTRIM(RTRIM(Payee)), NULL, NULL, NULL, 'USED', 4 FROM dbo.Ac_PettyVoucher WHERE IsVoid = 0),
    f AS (SELECT * FROM s WHERE NULLIF(Name, N'') IS NOT NULL AND Name LIKE @Q),
    g AS (SELECT Name, Pri = MIN(Pri), Reg = MAX(CASE WHEN Src = 'REG' THEN 1 ELSE 0 END) FROM f GROUP BY Name)
    SELECT TOP (30) g.Name, g.Reg,
      TaxId = (SELECT TOP (1) TaxId FROM f WHERE f.Name = g.Name AND TaxId IS NOT NULL ORDER BY Pri),
      Branch = (SELECT TOP (1) Branch FROM f WHERE f.Name = g.Name AND Branch IS NOT NULL ORDER BY Pri),
      Addr = (SELECT TOP (1) Addr FROM f WHERE f.Name = g.Name AND Addr IS NOT NULL ORDER BY Pri),
      Src = (SELECT TOP (1) Src FROM f WHERE f.Name = g.Name ORDER BY Pri)
    FROM g ORDER BY g.Pri, CASE WHEN g.Name LIKE @P THEN 0 ELSE 1 END, g.Name`,
  [['Q', sql.NVarChar(210), like], ['P', sql.NVarChar(210), q ? q.replace(/[[%_]/g, c => '[' + c + ']') + '%' : '%']]);
  res.json({ rows: r.recordset.map(x => {
    const taxId = tx(x.TaxId) ? String(x.TaxId).replace(/\D/g, '') : null;
    return { name: tx(x.Name), taxId, taxOk: taxId ? tools.taxIdOk(taxId) : false, branch: tx(x.Branch), addr: tx(x.Addr), src: x.Src, registered: !!x.Reg };
  }) });
}));

/* ---------------- 2) / 4) แดชบอร์ด : งานบัญชีที่ต้องทำ ---------------- */
function taxDue(todayS, efiling) {
  const [y, m, d] = todayS.split('-').map(Number);
  const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  const at = dd => `${todayS.slice(0, 8)}${String(dd).padStart(2, '0')}`;
  const wht = efiling ? 15 : 7, vat = efiling ? 23 : 15;
  return { month: prev, list: [{ key: 'PND', form: 'ภ.ง.ด.3 / 53', due: at(wht), days: wht - d }, { key: 'PP30', form: 'ภ.พ.30', due: at(vat), days: vat - d }] };
}
router.get('/assist/today', wrap(async (req, res) => {
  const todayS = localToday();
  const s = await tools.setting(null);
  const tax = taxDue(todayS, s.taxEFiling);
  const cur = todayS.slice(0, 7);
  const q = await run(null, `
    SELECT Draft = SUM(CASE WHEN Status='D' THEN 1 ELSE 0 END), Due = SUM(CASE WHEN Status='A' AND PayDate <= @D THEN 1 ELSE 0 END),
           DueAmt = (SELECT ISNULL(SUM(l.Amount), 0) FROM dbo.Ac_PayRunLine l JOIN dbo.Ac_PayRun h ON h.RunId = l.RunId WHERE h.Status = 'A' AND h.PayDate <= @D AND l.PaidOk = 0)
      FROM dbo.Ac_PayRun;
    SELECT Month, Blocking, n = COUNT(*) FROM dbo.v_Ac_VatIssue WHERE Month IN (@M0, @M1) GROUP BY Month, Blocking;
    SELECT Spent = ISNULL(SUM(Amount), 0), n = COUNT(*) FROM dbo.Ac_PettyVoucher WHERE IsVoid = 0 AND ReplenishId IS NULL;
    SELECT Form = CASE FormNo WHEN 4 THEN '3' ELSE '53' END, n = COUNT(*), Tax = SUM(Tax) FROM dbo.v_Ac_WHTaxAll
      WHERE IsVoid = 0 AND FormNo IN (4, 7) AND CONVERT(CHAR(7), WHDate, 23) = @M0 GROUP BY FormNo;
    SELECT n = COUNT(*) FROM dbo.Ac_KpiClose WHERE KpiYear = @Y0 AND KpiMonth = @Mo0;`,
  [['D', sql.Date, todayS], ['M0', sql.Char(7), tax.month], ['M1', sql.Char(7), cur], ['Y0', sql.Int, Number(tax.month.slice(0, 4))], ['Mo0', sql.Int, Number(tax.month.slice(5, 7))]]);
  const pr = q.recordsets[0][0] || {};
  const vat = m => ({ block: Number((q.recordsets[1].find(r => r.Month === m && r.Blocking) || {}).n || 0), warn: Number((q.recordsets[1].find(r => r.Month === m && !r.Blocking) || {}).n || 0) });
  const spent = r2(q.recordsets[2][0].Spent);
  const wht = q.recordsets[3].map(r => ({ form: r.Form, n: Number(r.n), tax: r2(r.Tax) }));
  const prevClosed = Number(q.recordsets[4][0].n) > 0;
  let close = { month: tax.month, closed: prevClosed, open: [] };
  if (!prevClosed) {
    const c = await tools.closeChecks(tax.month);
    close = { month: tax.month, closed: c.closed, blocking: c.blocking, open: c.items.filter(i => i.n > 0).map(i => ({ key: i.key, level: i.level, n: i.n, label: i.label, link: i.link || null })) };
  }
  res.json({
    today: todayS,
    payrun: { draft: Number(pr.Draft || 0), due: Number(pr.Due || 0), dueAmt: r2(pr.DueAmt), canApprove: isMgr(req) },
    vat: { month: tax.month, prev: vat(tax.month), cur: vat(cur), curMonth: cur },
    petty: { float: s.pettyFloat, spent, balance: r2(s.pettyFloat - spent), pending: Number(q.recordsets[2][0].n), low: s.pettyFloat > 0 && (s.pettyFloat - spent) < s.pettyFloat * 0.2 },
    close,
    tax: { month: tax.month, efiling: s.taxEFiling, wht, due: tax.list.filter(t => t.days >= 0 && (t.key === 'PP30' || wht.length)) },
  });
}));

/* ---------------- 6) ส่งใบแจ้งยอดหลายลูกค้า ---------------- */
router.post('/statement/send-bulk', wrap(async (req, res) => {
  const cids = Array.isArray(req.body && req.body.cids) ? [...new Set(req.body.cids.map(v => str(v, 20)).filter(Boolean))] : [];
  if (!cids.length) bad('กรุณาเลือกลูกค้า');
  if (cids.length > 200) bad('ส่งได้ครั้งละไม่เกิน 200 ราย');
  const out = { sent: [], skipped: [] };
  for (const cid of cids) {
    const e = (await run(null, `SELECT Email = COALESCE((SELECT Email FROM dbo.Ac_StatementMail WHERE CustomerNo = @C), (SELECT TOP (1) Email FROM dbo.Cus_Party WHERE CustomerNo = @C))`,
      [['C', sql.NVarChar(20), cid]])).recordset[0];
    const to = tx(e && e.Email);
    if (!to) { out.skipped.push({ cid, why: 'ไม่มีอีเมล' }); continue; }
    try {
      const s = await tools.sendStatement(cid, to, userOf(req), false);
      out.sent.push({ cid, to, balance: s.balance });
    } catch (err) {
      if (!(err instanceof BadRequest) && !(err.number >= 50000)) throw err;
      out.skipped.push({ cid, why: err.message });
    }
  }
  res.json({ ok: true, ...out });
}));

/* ---------------- 7) รูปแบบไฟล์ statement ธนาคาร ---------------- */
router.get('/bank/profiles', wrap(async (req, res) => {
  const r = await run(null, `SELECT Name, Mapping, UpdatedBy FROM dbo.Ac_BankProfile ORDER BY Name;
    SELECT TOP (20) FileName, ProfileName, FromDate, ToDate, Rows, Added, Skipped, Matched, ByName, At = CONVERT(VARCHAR(16), At, 120) FROM dbo.Ac_BankImport ORDER BY ImportId DESC`);
  res.json({
    rows: r.recordsets[0].map(x => { let m = {}; try { m = JSON.parse(x.Mapping); } catch (e) { /* ข้ามรูปแบบที่เสีย */ } return { name: tx(x.Name), map: m, by: tx(x.UpdatedBy) }; }),
    imports: r.recordsets[1].map(x => ({ file: tx(x.FileName), profile: tx(x.ProfileName), from: day(x.FromDate), to: day(x.ToDate), rows: x.Rows, added: x.Added, skipped: x.Skipped, matched: x.Matched, by: tx(x.ByName), at: x.At })),
  });
}));
router.post('/bank/profiles', wrap(async (req, res) => {
  const b = req.body || {}, name = str(b.name, 60) || bad('กรุณาตั้งชื่อรูปแบบ เช่น ชื่อธนาคาร');
  if (b.remove) { await run(null, `DELETE dbo.Ac_BankProfile WHERE Name = @N`, [['N', sql.NVarChar(60), name]]); return res.json({ ok: true }); }
  const m = b.map || {};
  const col = v => v === '' || v == null ? null : num(v, 'คอลัมน์', 0, 60);
  const map = { skip: num(m.skip, 'แถวหัว', 0, 50) || 0, date: col(m.date), detail: col(m.detail), amount: col(m.amount), debit: col(m.debit), credit: col(m.credit),
    ref: col(m.ref), dateFmt: ['DMY', 'MDY', 'YMD'].includes(m.dateFmt) ? m.dateFmt : 'DMY', sep: [',', ';', '\t', '|'].includes(m.sep) ? m.sep : ',' };
  if (map.date == null || map.detail == null) bad('ต้องเลือกคอลัมน์วันที่และรายการ');
  if (map.amount == null && map.debit == null && map.credit == null) bad('ต้องเลือกคอลัมน์ยอด หรือคอลัมน์ถอน / ฝาก');
  await run(null, `MERGE dbo.Ac_BankProfile AS t USING (SELECT @N Name) s ON t.Name = s.Name
    WHEN MATCHED THEN UPDATE SET Mapping = @M, UpdatedBy = @U, UpdatedAt = SYSDATETIME()
    WHEN NOT MATCHED THEN INSERT (Name, Mapping, UpdatedBy) VALUES (@N, @M, @U);`,
  [['N', sql.NVarChar(60), name], ['M', sql.NVarChar(1000), JSON.stringify(map)], ['U', sql.NVarChar(100), userOf(req)]]);
  res.json({ ok: true, map });
}));

/* ---------------- 8) ไฟล์แนบ (รูปใบเสร็จ / ใบกำกับ) ---------------- */
function sniff(buf) {
  if (buf.length >= 5 && buf.toString('latin1', 0, 5) === '%PDF-') return ['application/pdf', '.pdf'];
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a) return ['image/png', '.png'];
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return ['image/jpeg', '.jpg'];
  return null;
}
const cleanName = v => String(v || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f<>:"|?*]/g, '').trim().slice(0, 200);
const kindOf = v => { const k = String(v || '').toUpperCase(); if (!KINDS[k]) bad('ชนิดเอกสารแนบไม่ถูกต้อง'); return k; };
async function refExists(db, kind, id) {
  const [t, k] = KINDS[kind];
  const r = (await run(db, `SELECT n = COUNT(*) FROM dbo.${t} WHERE ${k} = @I`, [['I', sql.Int, id]])).recordset[0];
  if (!r.n) bad('ไม่พบเอกสารที่จะแนบ');
}
/* เอกสารที่ยอดถึงเกณฑ์แต่ยังไม่มีไฟล์แนบ → error พร้อมรายการ  (เกณฑ์ 0 = ไม่บังคับ) */
async function needAttach(db, kind, ids, what) {
  if (!ids.length) return;
  const over = r2((await run(db, `SELECT v = AttachRequiredOver FROM dbo.Ac_Setting WHERE SettingId = 1`)).recordset[0].v);
  if (!(over > 0)) return;
  const [t, k, amt] = KINDS[kind];
  const no = kind === 'PCV' ? 'VoucherNo' : kind === 'AP' ? 'ApNo' : `CONVERT(NVARCHAR(20), ${k})`;
  const miss = (await run(db, `SELECT No = ${no} FROM dbo.${t} x WHERE x.${k} IN (SELECT CAST(value AS INT) FROM STRING_SPLIT(@Ids, ',')) AND x.${amt} >= @O
      AND NOT EXISTS (SELECT 1 FROM dbo.Ac_Attach a WHERE a.Kind = @K AND a.RefId = x.${k} AND a.IsRemoved = 0)`,
  [['Ids', sql.NVarChar(sql.MAX), ids.join(',')], ['O', sql.Decimal(18, 2), over], ['K', sql.VarChar(4), kind]])).recordset;
  if (miss.length) bad(`${what}ยอดตั้งแต่ ${over.toLocaleString('en-US')} บาทต้องแนบรูปใบเสร็จก่อน : ${miss.slice(0, 10).map(x => tx(x.No)).join(', ')}${miss.length > 10 ? ' …' : ''}`);
}
router.post('/attach', express.raw({ type: () => true, limit: MAX_FILE }), wrap(async (req, res) => {
  const kind = kindOf(req.query.kind), id = num(req.query.id, 'เอกสาร', 1) || bad('กรุณาระบุเอกสาร');
  const buf = Buffer.isBuffer(req.body) ? req.body : null;
  if (!buf || !buf.length) bad('ไม่ได้เลือกไฟล์');
  const t = sniff(buf);
  if (!t) bad('รับเฉพาะรูป JPG / PNG หรือไฟล์ PDF');
  await refExists(null, kind, id);
  const name = cleanName(req.query.name) || `${kind}-${id}${t[1]}`;
  const rel = `account/${kind.toLowerCase()}/${id}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}${t[1]}`;
  const abs = path.join(FILES_DIR, rel);
  await fs.promises.mkdir(path.dirname(abs), { recursive: true });
  await fs.promises.writeFile(abs, buf, { flag: 'wx' });
  try {
    const r = await run(null, `INSERT dbo.Ac_Attach (Kind, RefId, FileName, StoredPath, ContentType, SizeBytes, UploadedBy) OUTPUT inserted.AttachId id VALUES (@K, @I, @N, @P, @T, @S, @U)`,
      [['K', sql.VarChar(4), kind], ['I', sql.Int, id], ['N', sql.NVarChar(200), name], ['P', sql.NVarChar(400), rel], ['T', sql.VarChar(50), t[0]], ['S', sql.Int, buf.length], ['U', sql.NVarChar(100), userOf(req)]]);
    res.json({ ok: true, id: r.recordset[0].id, name, size: buf.length, type: t[0] });
  } catch (e) {
    await fs.promises.unlink(abs).catch(() => {});
    throw e;
  }
}));
async function attachList(kind, ids) {
  if (!ids.length) return [];
  return (await run(null, `SELECT AttachId, RefId, FileName, ContentType, SizeBytes, UploadedBy, At = CONVERT(VARCHAR(16), UploadedAt, 120) FROM dbo.Ac_Attach
    WHERE Kind = @K AND IsRemoved = 0 AND RefId IN (SELECT CAST(value AS INT) FROM STRING_SPLIT(@Ids, ',')) ORDER BY AttachId`,
  [['K', sql.VarChar(4), kind], ['Ids', sql.NVarChar(sql.MAX), ids.join(',')]])).recordset;
}
router.get('/attach/list', wrap(async (req, res) => {
  const kind = kindOf(req.query.kind), id = num(req.query.id, 'เอกสาร', 1) || bad('กรุณาระบุเอกสาร');
  const me = userOf(req), mgr = isMgr(req);
  res.json({ rows: (await attachList(kind, [id])).map(f => ({ id: f.AttachId, name: tx(f.FileName), type: f.ContentType, size: f.SizeBytes, by: tx(f.UploadedBy), at: f.At,
    canRemove: mgr || tx(f.UploadedBy) === me })) });
}));
/* จำนวนไฟล์ต่อเอกสาร (ใช้ทำป้าย "มีรูป" ในรายการ) : GET /attach/count?kind=EXP */
router.get('/attach/count', wrap(async (req, res) => {
  const kind = kindOf(req.query.kind);
  const r = await run(null, `SELECT RefId, n = COUNT(*) FROM dbo.Ac_Attach WHERE Kind = @K AND IsRemoved = 0 GROUP BY RefId`, [['K', sql.VarChar(4), kind]]);
  const over = r2((await run(null, `SELECT v = AttachRequiredOver FROM dbo.Ac_Setting WHERE SettingId = 1`)).recordset[0].v);
  res.json({ requiredOver: over, counts: Object.fromEntries(r.recordset.map(x => [x.RefId, x.n])) });
}));
router.get('/attach/file', wrap(async (req, res) => {
  const id = num(req.query.id, 'ไฟล์', 1) || bad('กรุณาระบุไฟล์');
  const f = (await run(null, `SELECT FileName, StoredPath, ContentType FROM dbo.Ac_Attach WHERE AttachId = @I AND IsRemoved = 0`, [['I', sql.Int, id]])).recordset[0];
  if (!f) { res.status(404).json({ ok: false, error: 'ไม่พบไฟล์' }); return; }
  const abs = path.join(FILES_DIR, f.StoredPath);
  if (!abs.startsWith(FILES_DIR + path.sep)) bad('ที่เก็บไฟล์ไม่ถูกต้อง');
  res.set('Content-Type', f.ContentType);
  res.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.FileName)}`);
  res.set('Cache-Control', 'private, max-age=3600');
  res.send(await fs.promises.readFile(abs));
}));
/* เอาไฟล์ที่แนบผิดออก : ผู้แนบหรือผู้จัดการ (ไฟล์บนเซิร์ฟเวอร์ยังเก็บไว้) */
router.post('/attach-remove', wrap(async (req, res) => {
  const id = num(req.body && req.body.id, 'ไฟล์', 1) || bad('กรุณาระบุไฟล์');
  const f = (await run(null, `SELECT UploadedBy FROM dbo.Ac_Attach WHERE AttachId = @I AND IsRemoved = 0`, [['I', sql.Int, id]])).recordset[0] || bad('ไม่พบไฟล์');
  if (!isMgr(req) && tx(f.UploadedBy) !== userOf(req)) bad('เอาออกได้เฉพาะผู้แนบหรือผู้จัดการ');
  await run(null, `UPDATE dbo.Ac_Attach SET IsRemoved = 1, RemovedBy = @U WHERE AttachId = @I`, [['I', sql.Int, id], ['U', sql.NVarChar(100), userOf(req)]]);
  res.json({ ok: true });
}));

module.exports = router;
module.exports.needAttach = needAttach;
module.exports.attachList = attachList;
