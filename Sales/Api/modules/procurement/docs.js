/* สัญญาผู้ขาย + ไฟล์แนบใบสั่งซื้อ (Pd_SupplierContract / Pd_PoFile) */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { sql, pool } = require('../../db');
const { bad, userOf, str, num, date, wrap } = require('../../routes/util');
const { has, MANAGERS } = require('../../routes/auth');
const { PURCHASE } = require('./perm');

const FILES_DIR = path.resolve(process.env.FILES_DIR || path.join(__dirname, '..', '..', 'storage'));
const MAX_FILE = 10 * 1024 * 1024;
const FILE_KINDS = ['PO', 'QUOTE', 'OTHER'];
const KIND_LABEL = { PO: 'ใบสั่ง/ยืนยัน', QUOTE: 'ใบเสนอราคาผู้ขาย', OTHER: 'อื่น ๆ' };

function sniff(buf) {
  if (buf.length >= 5 && buf.toString('latin1', 0, 5) === '%PDF-') return ['application/pdf', '.pdf'];
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a) return ['image/png', '.png'];
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return ['image/jpeg', '.jpg'];
  return null;
}
const cleanName = v => String(v || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f<>:"|?*]/g, '').trim().slice(0, 200);
const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? 0 : Number(v);
const isMgr = req => has(req.user, ...MANAGERS);

async function assertTables() {
  const r = await (await pool()).request().query(`
    SELECT ok = CASE WHEN OBJECT_ID('dbo.Pd_SupplierContract') IS NOT NULL
      AND OBJECT_ID('dbo.Pd_PoFile') IS NOT NULL THEN 1 ELSE 0 END`);
  if (!r.recordset[0].ok) bad('ยังไม่ได้ติดตั้งตารางสัญญา/ไฟล์จัดซื้อ (รัน Database/Procurement_Docs.sql)');
}

async function listContracts(supplier) {
  await assertTables();
  const rq = (await pool()).request();
  let where = '1=1';
  if (supplier) { rq.input('S', sql.VarChar(10), supplier); where = 'c.SupplierCode = @S'; }
  const q = await rq.query(`
    SELECT c.ContractId, c.SupplierCode, s.SupplierName, c.Title,
           StartDate = CONVERT(CHAR(10), c.StartDate, 23), EndDate = CONVERT(CHAR(10), c.EndDate, 23),
           c.Amount, c.Note, c.IsActive, c.CreatedBy,
           At = CONVERT(CHAR(16), c.CreatedAt, 120)
    FROM dbo.Pd_SupplierContract c
    JOIN dbo.Pd_Supplier s ON s.SupplierCode = c.SupplierCode
    WHERE ${where}
    ORDER BY c.IsActive DESC, c.EndDate, c.ContractId DESC`);
  return q.recordset.map(r => ({
    id: r.ContractId, supplier: t(r.SupplierCode), supplierName: t(r.SupplierName), title: t(r.Title),
    start: t(r.StartDate), end: t(r.EndDate), amount: r.Amount == null ? null : Math.round(n(r.Amount) * 100) / 100,
    note: t(r.Note), active: !!r.IsActive, by: t(r.CreatedBy), at: t(r.At),
  }));
}

async function saveContract(req) {
  await assertTables();
  const b = req.body || {};
  const supplier = str(b.supplier, 10) || bad('ต้องระบุผู้ขาย');
  const title = str(b.title, 200) || bad('ต้องใส่ชื่อสัญญา');
  const start = date(b.start, 'วันเริ่ม');
  const end = date(b.end, 'วันสิ้นสุด');
  if (start && end && start > end) bad('วันสิ้นสุดต้องไม่ก่อนวันเริ่ม');
  const exists = await (await pool()).request().input('S', sql.VarChar(10), supplier)
    .query('SELECT 1 AS X FROM dbo.Pd_Supplier WHERE SupplierCode = @S');
  if (!exists.recordset.length) bad('ไม่พบผู้ขาย');
  const id = b.id != null && b.id !== '' ? num(b.id, 'สัญญา', 1) : null;
  if (id) {
    const own = await (await pool()).request().input('Id', sql.Int, id)
      .query('SELECT SupplierCode, IsActive FROM dbo.Pd_SupplierContract WHERE ContractId = @Id');
    if (!own.recordset[0]) bad('ไม่พบสัญญา');
    if (!own.recordset[0].IsActive) bad('สัญญานี้สิ้นสุดแล้ว แก้ไม่ได้');
    if (t(own.recordset[0].SupplierCode) !== supplier) bad('สัญญานี้ไม่ใช่ของผู้ขายรายนี้');
    await (await pool()).request()
      .input('Id', sql.Int, id).input('Title', sql.NVarChar(200), title)
      .input('StartDate', sql.Date, start).input('EndDate', sql.Date, end)
      .input('Amount', sql.Decimal(18, 2), num(b.amount, 'มูลค่า', 0))
      .input('Note', sql.NVarChar(400), str(b.note, 400))
      .query(`UPDATE dbo.Pd_SupplierContract
              SET Title = @Title, StartDate = @StartDate, EndDate = @EndDate, Amount = @Amount, Note = @Note
              WHERE ContractId = @Id`);
    return id;
  }
  const r = await (await pool()).request()
    .input('S', sql.VarChar(10), supplier).input('Title', sql.NVarChar(200), title)
    .input('StartDate', sql.Date, start).input('EndDate', sql.Date, end)
    .input('Amount', sql.Decimal(18, 2), num(b.amount, 'มูลค่า', 0))
    .input('Note', sql.NVarChar(400), str(b.note, 400))
    .input('User', sql.NVarChar(50), userOf(req) && userOf(req).slice(0, 50))
    .query(`INSERT dbo.Pd_SupplierContract (SupplierCode, Title, StartDate, EndDate, Amount, Note, CreatedBy)
            OUTPUT INSERTED.ContractId AS ContractId
            VALUES (@S, @Title, @StartDate, @EndDate, @Amount, @Note, @User)`);
  return r.recordset[0].ContractId;
}

async function endContract(req) {
  await assertTables();
  const id = num((req.body || {}).id, 'สัญญา', 1) || bad('ต้องระบุสัญญา');
  const r = await (await pool()).request()
    .input('Id', sql.Int, id)
    .input('User', sql.NVarChar(50), userOf(req) && userOf(req).slice(0, 50))
    .query(`UPDATE dbo.Pd_SupplierContract
            SET IsActive = 0, EndedBy = @User, EndedAt = SYSUTCDATETIME()
            WHERE ContractId = @Id AND IsActive = 1;
            SELECT n = @@ROWCOUNT`);
  if (!n(r.recordset[0].n)) bad('ไม่พบสัญญาที่ยังใช้งาน');
}

async function listPoFiles(no) {
  await assertTables();
  const q = await (await pool()).request().input('No', sql.VarChar(20), no).query(`
    SELECT FileID, Kind, FileName, ContentType, SizeBytes, UploadedBy,
           At = CONVERT(CHAR(16), UploadedAt, 120)
    FROM dbo.Pd_PoFile WHERE VendorPONo = @No ORDER BY FileID DESC`);
  return q.recordset.map(f => ({
    id: f.FileID, kind: t(f.Kind), kindText: KIND_LABEL[f.Kind] || f.Kind,
    name: t(f.FileName), type: t(f.ContentType), size: n(f.SizeBytes),
    by: t(f.UploadedBy), at: t(f.At),
  }));
}

function mount(router) {
  router.get('/contracts', wrap(async (req, res) => {
    res.json({ ok: true, rows: await listContracts(str(req.query.supplier, 10)) });
  }));
  router.post('/contracts/save', PURCHASE, wrap(async (req, res) => {
    res.json({ ok: true, id: await saveContract(req) });
  }));
  router.post('/contracts/end', PURCHASE, wrap(async (req, res) => {
    await endContract(req);
    res.json({ ok: true });
  }));

  router.get('/purchase-orders/:no/files', wrap(async (req, res) => {
    const no = String(req.params.no || '').slice(0, 20);
    const rows = await listPoFiles(no);
    const me = userOf(req), mgr = isMgr(req);
    res.json({
      ok: true,
      rows: rows.map(f => ({ ...f, canRemove: mgr || f.by === me })),
    });
  }));

  router.post('/purchase-orders/:no/file', PURCHASE, express.raw({ type: () => true, limit: MAX_FILE }), wrap(async (req, res) => {
    await assertTables();
    const no = String(req.params.no || '').slice(0, 20);
    const kind = String(req.query.kind || 'OTHER').toUpperCase();
    if (!FILE_KINDS.includes(kind)) bad('ชนิดไฟล์ไม่ถูกต้อง (PO / QUOTE / OTHER)');
    const po = await (await pool()).request().input('No', sql.VarChar(20), no)
      .query('SELECT VendorPONo FROM dbo.Pd_PurchaseOrder WHERE VendorPONo = @No');
    if (!po.recordset[0]) bad('ไม่พบใบสั่งซื้อ');
    const buf = Buffer.isBuffer(req.body) ? req.body : null;
    if (!buf || !buf.length) bad('ไม่ได้เลือกไฟล์');
    const sniffType = sniff(buf);
    if (!sniffType) bad('รับเฉพาะไฟล์ PDF, PNG หรือ JPG');
    const name = cleanName(req.query.name) || `${kind}${sniffType[1]}`;
    const rel = `po/${no.replace(/[^A-Za-z0-9-]/g, '_')}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}${sniffType[1]}`;
    const abs = path.join(FILES_DIR, rel);
    await fs.promises.mkdir(path.dirname(abs), { recursive: true });
    await fs.promises.writeFile(abs, buf, { flag: 'wx' });
    try {
      const r = await (await pool()).request()
        .input('No', sql.VarChar(20), no).input('Kind', sql.VarChar(10), kind)
        .input('FileName', sql.NVarChar(200), name).input('StoredPath', sql.NVarChar(400), rel)
        .input('ContentType', sql.VarChar(50), sniffType[0]).input('SizeBytes', sql.Int, buf.length)
        .input('User', sql.NVarChar(100), userOf(req))
        .query(`INSERT dbo.Pd_PoFile (VendorPONo, Kind, FileName, StoredPath, ContentType, SizeBytes, UploadedBy)
                OUTPUT INSERTED.FileID AS FileID
                VALUES (@No, @Kind, @FileName, @StoredPath, @ContentType, @SizeBytes, @User)`);
      res.json({ ok: true, id: r.recordset[0].FileID, name, size: buf.length, type: sniffType[0], kind });
    } catch (e) {
      await fs.promises.unlink(abs).catch(() => {});
      throw e;
    }
  }));

  router.get('/po-file', wrap(async (req, res) => {
    await assertTables();
    const id = num(req.query.id, 'ไฟล์', 1);
    if (!id) bad('ต้องระบุไฟล์');
    const f = (await (await pool()).request().input('Id', sql.Int, id).query(`
      SELECT FileName, StoredPath, ContentType FROM dbo.Pd_PoFile WHERE FileID = @Id`)).recordset[0];
    if (!f) { res.status(404).json({ ok: false, error: 'ไม่พบไฟล์' }); return; }
    const abs = path.resolve(FILES_DIR, f.StoredPath);
    if (!abs.startsWith(FILES_DIR + path.sep)) bad('ที่เก็บไฟล์ไม่ถูกต้อง');
    if (!fs.existsSync(abs)) { res.status(404).json({ ok: false, error: 'ไฟล์ถูกย้ายหรือลบออกจากเครื่อง server' }); return; }
    const ascii = f.FileName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
    res.type(f.ContentType);
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.FileName)}`);
    res.sendFile(abs);
  }));

  router.post('/po-file-remove', PURCHASE, wrap(async (req, res) => {
    await assertTables();
    const id = num((req.body || {}).id, 'ไฟล์', 1) || bad('ต้องระบุไฟล์');
    const reason = str((req.body || {}).reason, 300);
    const f = (await (await pool()).request().input('Id', sql.Int, id).query(`
      SELECT FileID, VendorPONo, Kind, FileName, StoredPath, ContentType, SizeBytes, UploadedBy, UploadedAt
      FROM dbo.Pd_PoFile WHERE FileID = @Id`)).recordset[0];
    if (!f) bad('ไม่พบไฟล์ (อาจถูกเอาออกไปแล้ว)');
    const me = userOf(req);
    if (!isMgr(req) && t(f.UploadedBy) !== me) bad('เอาออกได้เฉพาะไฟล์ที่ตัวเองแนบ หรือผู้จัดการ');
    await (await pool()).request()
      .input('Id', sql.Int, id).input('No', sql.VarChar(20), f.VendorPONo).input('Kind', sql.VarChar(10), f.Kind)
      .input('FileName', sql.NVarChar(200), f.FileName).input('StoredPath', sql.NVarChar(400), f.StoredPath)
      .input('ContentType', sql.VarChar(50), f.ContentType).input('SizeBytes', sql.Int, f.SizeBytes)
      .input('UploadedBy', sql.NVarChar(100), f.UploadedBy).input('UploadedAt', sql.DateTime2, f.UploadedAt)
      .input('User', sql.NVarChar(100), me).input('Reason', sql.NVarChar(300), reason)
      .query(`
        INSERT dbo.Pd_PoFileRemoved (FileID, VendorPONo, Kind, FileName, StoredPath, ContentType, SizeBytes, UploadedBy, UploadedAt, RemovedBy, Reason)
        VALUES (@Id, @No, @Kind, @FileName, @StoredPath, @ContentType, @SizeBytes, @UploadedBy, @UploadedAt, @User, @Reason);
        DELETE dbo.Pd_PoFile WHERE FileID = @Id`);
    res.json({ ok: true, no: f.VendorPONo, kind: f.Kind });
  }));
}

module.exports = { mount, listContracts, listPoFiles, KIND_LABEL };
