/* ออก Revision, คัดลอก และลบร่าง */
function mount(router, ctx) {
  const { wrap, sql, pool, userOf, qn, assertQuote, assertCredit, money } = ctx;

  router.post('/revision', wrap(async (req, res) => {
    await assertQuote(req, qn(req.body.no));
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
    const r = await db.request().input('FromQNNo', sql.NVarChar(30), no).output('NewQNNo', sql.NVarChar(30))
      .input('UserName', sql.NVarChar(100), userOf(req)).execute('dbo.sp_Qt_CopyQuotation');
    res.json({ ok: true, no: r.output.NewQNNo });
  }));

  router.post('/delete', wrap(async (req, res) => {
    await assertQuote(req, qn(req.body.no));
    await (await pool()).request().input('QNNo', sql.NVarChar(30), qn(req.body.no)).input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Qt_DeleteDraft');
    res.json({ ok: true });
  }));
}

module.exports = { mount };
