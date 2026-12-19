/* ออก Revision, คัดลอก และลบร่าง */
const { inTran } = require('../../routes/util');
function mount(router, ctx) {
  const { wrap, sql, pool, userOf, qn, assertQuote, assertCredit, money, bad, assertEdit } = ctx;

  /* ใบที่ได้ PO / ปิดแล้ว และใบจาก CalLAB ออก Revision ไม่ได้ (sp_Qt_AssertEdit) */
  router.post('/revision', wrap(async (req, res) => {
    await assertQuote(req, qn(req.body.no));
    await assertEdit(await pool(), qn(req.body.no), 'REVISION');
    await (await pool()).request().input('QNNo', sql.NVarChar(30), qn(req.body.no)).input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Qt_NewRevision');
    res.json({ ok: true });
  }));

  router.post('/copy', wrap(async (req, res) => {
    const no = qn(req.body.no);
    await assertQuote(req, no);
    const db = await pool();
    const src = (await db.request().input('No', sql.NVarChar(30), no)
      .query('SELECT CustomerID, QuoPrice FROM dbo.Qt_Quotation WHERE QNNo = @No')).recordset[0];
    if (src) await assertCredit(db, src.CustomerID, money(src.QuoPrice) || 0);
    const newNo = await inTran(async tx => {
      await tx.request().input('No', sql.NVarChar(30), no).query('SELECT QNNo FROM dbo.Qt_Quotation WITH (HOLDLOCK) WHERE QNNo=@No');
      const r = await tx.request().input('FromQNNo', sql.NVarChar(30), no).output('NewQNNo', sql.NVarChar(30))
        .input('UserName', sql.NVarChar(100), userOf(req)).execute('dbo.sp_Qt_CopyQuotation');
      const dest = r.output.NewQNNo;
      await tx.request().input('From', sql.NVarChar(30), no).input('To', sql.NVarChar(30), dest).query(`
        UPDATE n SET SpecialDiscountPct = o.SpecialDiscountPct
        FROM dbo.Qt_Quotation n JOIN dbo.Qt_Quotation o ON o.QNNo = @From WHERE n.QNNo = @To;
        UPDATE ni SET CustomerID = oi.CustomerID, CalID=oi.CalID, ServiceType=oi.ServiceType,
                      PairID=oi.PairID, FaultDetail=oi.FaultDetail
        FROM dbo.Qt_QuotationItem ni
        JOIN dbo.Qt_QuotationItem oi ON oi.QNNo = @From AND oi.LineNum = ni.LineNum
        WHERE ni.QNNo = @To`);
      return dest;
    });
    res.json({ ok: true, no: newNo });
  }));

  /* ใบรอ PO ที่หมดอายุ : เก็บ revision แล้วเลื่อนวันยืนราคาอีก 30 วัน โดยไม่ปิดเป็นไม่ได้งาน */
  router.post('/renew', wrap(async (req, res) => {
    const no = qn(req.body.no);
    await assertQuote(req, no);
    const db = await pool();
    const row = (await db.request().input('No', sql.NVarChar(30), no).query(`
      SELECT QStatus, ValidTo = CONVERT(CHAR(10), COALESCE(DueDate, DATEADD(DAY, 30, SubmitDate)), 23)
      FROM dbo.Qt_Quotation WHERE QNNo = @No`)).recordset[0];
    if (!row) bad('ไม่พบใบเสนอราคา');
    if (row.QStatus !== 'WAIT_PO') bad('ต่ออายุได้เฉพาะใบที่ส่งแล้วและยังรอ PO');
    const today = new Date(); today.setHours(0, 0, 0, 0);
    if (row.ValidTo && new Date(row.ValidTo + 'T00:00:00') >= today) bad('ใบนี้ยังไม่หมดอายุ');
    await assertEdit(db, no, 'REVISION');
    const user = userOf(req);
    await db.request().input('QNNo', sql.NVarChar(30), no).input('UserName', sql.NVarChar(100), user).execute('dbo.sp_Qt_NewRevision');
    await db.request().input('No', sql.NVarChar(30), no).query(`
      UPDATE dbo.Qt_Quotation SET DueDate = DATEADD(DAY, 30, CAST(GETDATE() AS DATE)), SubmitDate = CAST(GETDATE() AS DATE) WHERE QNNo = @No`);
    res.json({ ok: true, no });
  }));

  router.post('/delete', wrap(async (req, res) => {
    await assertQuote(req, qn(req.body.no));
    await (await pool()).request().input('QNNo', sql.NVarChar(30), qn(req.body.no)).input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Qt_DeleteDraft');
    res.json({ ok: true });
  }));
}

module.exports = { mount };
