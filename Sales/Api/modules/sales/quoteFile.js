/* ไฟล์แนบ PO / ใบขอลูกค้า และใบงานช่าง */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { inTran } = require('../../routes/util');
const { lockVersion, versionOf } = require('./quoteEditor');

const FILES_DIR = path.resolve(process.env.FILES_DIR || path.join(__dirname, '..', '..', 'storage'));
const FILE_KINDS = ['PO', 'CN'];
const MAX_FILE = 10 * 1024 * 1024;

function sniff(buf) {
  if (buf.length >= 5 && buf.toString('latin1', 0, 5) === '%PDF-') return ['application/pdf', '.pdf'];
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a) return ['image/png', '.png'];
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return ['image/jpeg', '.jpg'];
  return null;
}
const cleanName = v => String(v || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f<>:"|?*]/g, '').trim().slice(0, 200);

function mount(router, ctx) {
  const { wrap, sql, pool, userOf, bad, qn, num, str, assertQuote, d10, DB2UI, isMgr } = ctx;

  router.post('/file', express.raw({ type: () => true, limit: MAX_FILE }), wrap(async (req, res) => {
    const no = qn(req.query.no);
    await assertQuote(req, no);
    const kind = String(req.query.kind || '').toUpperCase();
    if (!FILE_KINDS.includes(kind)) bad('ชนิดไฟล์ไม่ถูกต้อง');
    const buf = Buffer.isBuffer(req.body) ? req.body : null;
    if (!buf || !buf.length) bad('ไม่ได้เลือกไฟล์');
    const t = sniff(buf);
    if (!t) bad('รับเฉพาะไฟล์ PDF, PNG หรือ JPG');
    const name = cleanName(req.query.name) || `${kind}${t[1]}`;
    const rel = `${kind.toLowerCase()}/${no.replace(/[^A-Za-z0-9-]/g, '_')}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}${t[1]}`;
    const abs = path.join(FILES_DIR, rel);
    await fs.promises.mkdir(path.dirname(abs), { recursive: true });
    await fs.promises.writeFile(abs, buf, { flag: 'wx' });
    try {
      const result = await inTran(async tx => {
        if (req.query.version) await lockVersion(tx, no, req.query.version);
        const r = await tx.request()
          .input('QNNo', sql.NVarChar(30), no).input('Kind', sql.VarChar(4), kind).input('FileName', sql.NVarChar(200), name)
          .input('StoredPath', sql.NVarChar(400), rel).input('ContentType', sql.VarChar(50), t[0]).input('SizeBytes', sql.Int, buf.length)
          .input('UserName', sql.NVarChar(100), userOf(req))
          .execute('dbo.sp_Qt_AddFile');
        return { id: r.recordset[0].FileID, version: await versionOf(tx, no) };
      });
      res.json({ ok: true, ...result, name, size: buf.length, type: t[0] });
    } catch (e) {
      await fs.promises.unlink(abs).catch(() => {});
      throw e;
    }
  }));

  router.get('/files', wrap(async (req, res) => {
    await assertQuote(req, qn(req.query.no));
    const r = await (await pool()).request().input('No', sql.NVarChar(30), qn(req.query.no)).query(`
      SELECT FileID, Kind, FileName, ContentType, SizeBytes, UploadedBy, At = CONVERT(CHAR(16), UploadedAt, 120)
      FROM dbo.Qt_QuotationFile WHERE QNNo = @No ORDER BY FileID DESC`);
    const me = userOf(req), mgr = isMgr(req);
    res.json(r.recordset.map(f => ({ id: f.FileID, kind: f.Kind, name: f.FileName, type: f.ContentType, size: f.SizeBytes, by: f.UploadedBy || '', at: f.At,
      canRemove: mgr || (f.UploadedBy || '') === me })));
  }));

  /* POST /api/quotation/file-remove   { id, reason }   เอาไฟล์ที่แนบผิดออก : ย้ายไป Qt_QuotationFileRemoved (ไฟล์บนเครื่อง server ยังเก็บไว้)
     ผู้แนบหรือผู้จัดการ  ใบที่ได้ PO แล้วต้องเหลือไฟล์ PO อย่างน้อยหนึ่งไฟล์ */
  router.post('/file-remove', wrap(async (req, res) => {
    const b = req.body || {}, id = Number(b.id);
    if (!Number.isInteger(id) || id <= 0) bad('ไม่พบไฟล์');
    const f = (await (await pool()).request().input('Id', sql.Int, id).query('SELECT QNNo FROM dbo.Qt_QuotationFile WHERE FileID = @Id')).recordset[0];
    if (!f) bad('ไม่พบไฟล์ (อาจถูกเอาออกไปแล้ว)');
    await assertQuote(req, f.QNNo);
    const r = await (await pool()).request().input('FileID', sql.Int, id).input('Reason', sql.NVarChar(300), str(b.reason, 300))
      .input('User', sql.NVarChar(100), userOf(req)).input('IsMgr', sql.Bit, isMgr(req) ? 1 : 0)
      .execute('dbo.sp_Qt_RemoveFile');
    res.json({ ok: true, no: r.recordset[0].QNNo, kind: r.recordset[0].Kind });
  }));

  router.get('/file', wrap(async (req, res) => {
    const db = await pool();
    let f;
    if (req.query.id) {
      const id = num(req.query.id, 'ไฟล์', 1);
      f = (await db.request().input('Id', sql.Int, id).query('SELECT QNNo, FileName, StoredPath, ContentType FROM dbo.Qt_QuotationFile WHERE FileID = @Id')).recordset[0];
    } else {
      const kind = String(req.query.kind || '').toUpperCase();
      if (!FILE_KINDS.includes(kind)) bad('ชนิดไฟล์ไม่ถูกต้อง');
      f = (await db.request().input('No', sql.NVarChar(30), qn(req.query.no)).input('K', sql.VarChar(4), kind).query(`
        SELECT TOP (1) QNNo, FileName, StoredPath, ContentType FROM dbo.Qt_QuotationFile WHERE QNNo = @No AND Kind = @K ORDER BY FileID DESC`)).recordset[0];
    }
    if (f) await assertQuote(req, f.QNNo);
    if (!f) { res.status(404).json({ ok: false, error: 'ไม่พบไฟล์ (ใบเก่าอาจบันทึกไว้แค่ชื่อไฟล์)' }); return; }
    const abs = path.resolve(FILES_DIR, f.StoredPath);
    if (!abs.startsWith(FILES_DIR + path.sep)) bad('ที่เก็บไฟล์ไม่ถูกต้อง');
    if (!fs.existsSync(abs)) { res.status(404).json({ ok: false, error: 'ไฟล์ถูกย้ายหรือลบออกจากเครื่อง server' }); return; }
    const ascii = f.FileName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
    res.type(f.ContentType);
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.FileName)}`);
    res.sendFile(abs);
  }));

  router.get('/jobcard', wrap(async (req, res) => {
    const no = qn(req.query.no);
    await assertQuote(req, no);
    const r = await (await pool()).request().input('No', sql.NVarChar(30), no).query(`
      SET NOCOUNT ON;
      SELECT q.QNNo, q.Revision, q.QStatus, q.QuotationType, q.CustomerID, q.CustomerName, q.ContactName, q.ContactTel,
             q.CustAddress, q.DeliverTo, q.Project, q.DeliveryTime, q.ControlBy, q.PONo, q.RemarkReport, q.NoteInItem, q.Branch,
             OnD = ${d10('c.OnSiteDate')}, c.OnSiteArea
      FROM dbo.Qt_Quotation q LEFT JOIN dbo.Qt_CostDetail c ON c.QNNo = q.QNNo
      WHERE q.QNNo = @No;
      SELECT i.LineNum, i.CalID, i.Description, i.Manufacturer, i.Model, i.SerialNo, i.Qty, i.ItemType, i.CertType, i.TISI, i.ANAB,
             i.LineStatus, i.NewReceiveNo, DueD = ${d10('i.DueDate')}
      FROM dbo.Qt_QuotationItem i WHERE i.QNNo = @No ORDER BY i.LineNum;
      SELECT TOP (1) Attempt, ReviewDate = ${d10('ReviewDate')}, ReviewedBy, Result, Note
      FROM dbo.Qt_ContractReview WHERE QNNo = @No ORDER BY Attempt DESC;
      SELECT i.LabelTH, r.Note
      FROM dbo.Cus_Request r
      JOIN dbo.Cus_Party p ON p.PartyID = r.PartyID
      JOIN dbo.Cus_RequestItem i ON i.ReqCode = r.ReqCode
      WHERE r.UnitID IS NULL AND r.Mode = 'Y' AND p.CustomerNo = (SELECT CustomerID FROM dbo.Qt_Quotation WHERE QNNo = @No)
      ORDER BY i.Section, i.SortNo;
      SELECT DiscrepancyID, D = ${d10('FoundDate')}, Details FROM dbo.Qt_Discrepancy WHERE QNNo = @No AND Status = 'OPEN' ORDER BY DiscrepancyID;`);
    const [[h], lines, [rv], reqs, disc] = r.recordsets;
    if (!h) bad('ไม่พบใบเสนอราคา ' + no);
    res.json({
      no: h.QNNo, rev: h.Revision, st: DB2UI[h.QStatus] || h.QStatus, type: h.QuotationType || 'Calibration',
      cid: h.CustomerID || '', cust: h.CustomerName || '', contact: [h.ContactName, h.ContactTel].filter(Boolean).join(' '),
      addr: h.CustAddress || '', deliverTo: h.DeliverTo || '', project: h.Project || '', delivery: h.DeliveryTime || '',
      sale: h.ControlBy || '', po: h.PONo || '', branch: h.Branch || '', remark: h.RemarkReport || '', noteItem: h.NoteInItem || '',
      onsite: h.OnD || h.OnSiteArea ? { date: h.OnD || '', area: h.OnSiteArea || '' } : null,
      lines: lines.map(l => ({ ln: l.LineNum, calid: l.CalID || '', desc: l.Description || '', manuf: l.Manufacturer || '', model: l.Model || '',
        sn: l.SerialNo || '', qty: Number(l.Qty) || 0, type: l.ItemType || '', cert: l.CertType || '', tisi: l.TISI || '', anab: l.ANAB || '',
        st: l.LineStatus || '', rn: l.NewReceiveNo || '', due: l.DueD || '' })),
      review: rv ? { attempt: rv.Attempt, date: rv.ReviewDate, by: rv.ReviewedBy, result: rv.Result, note: rv.Note || '' } : null,
      requests: reqs.map(x => ({ label: x.LabelTH, note: x.Note || '' })),
      discrepancies: disc.map(x => ({ id: x.DiscrepancyID, date: x.D, details: x.Details })),
    });
  }));
}

module.exports = { mount };
