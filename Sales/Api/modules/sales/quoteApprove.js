/* ทบทวนสัญญา อนุมัติก่อนส่งใบ และใบที่ไม่ตรงกับสัญญา */
function mount(router, ctx) {
  const { wrap, sql, pool, userOf, str, date, num, bad, qn, bit, money, DB2UI, QT_MINE, CHANNELS, d10, assertQuote, scopeOf } = ctx;
  const DISC_ST = ['OPEN', 'RESOLVED', 'CANCELLED'];

  router.get('/reviews', wrap(async (req, res) => {
    const no = req.query.no ? qn(req.query.no) : null;
    const r = await (await pool()).request().input('No', sql.NVarChar(30), no).input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
      SELECT TOP (200) QNNo, Attempt, ReviewDate = CONVERT(CHAR(10), ReviewDate, 23), ReviewedBy,
             InScope, PointsComplete, MethodAgreed, CustomerReqMet, CapabilityOK, Result, Note
      FROM dbo.Qt_ContractReview
      WHERE (@No IS NULL OR QNNo = @No) AND (@Me IS NULL OR QNNo IN (SELECT q.QNNo FROM dbo.Qt_Quotation q WHERE ${QT_MINE('q')}))
      ORDER BY ReviewID DESC;

      DECLARE @pend TABLE (QNNo NVARCHAR(30), CustomerID NVARCHAR(20), CustomerName NVARCHAR(500), ContactName NVARCHAR(300), ContactTel NVARCHAR(100), QStatus VARCHAR(20), QuoPrice DECIMAL(18,2), Review NVARCHAR(20), CreatedAt DATETIME2(0));
      INSERT @pend
      SELECT TOP (100) q.QNNo, q.CustomerID, q.CustomerName, q.ContactName, q.ContactTel, q.QStatus, q.QuoPrice,
             Review = (SELECT TOP 1 rv.Result FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC),
             q.CreatedAt
      FROM dbo.Qt_Quotation q
      WHERE ISNULL(q.QuotationType, N'Calibration') = N'Calibration' AND ${QT_MINE('q')}
        AND (
          (q.QStatus = 'DRAFT' AND ISNULL((SELECT TOP 1 rv.Result FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC), N'') <> 'PASS')
          OR (
            q.QStatus IN ('DRAFT', 'WAIT_PO')
            AND EXISTS (SELECT 1 FROM dbo.Qt_QuotationRevision v WHERE v.QNNo = q.QNNo)
            AND (
              (SELECT TOP 1 rv.CreatedAt FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC) IS NULL
              OR (SELECT TOP 1 rv.CreatedAt FROM dbo.Qt_ContractReview rv WHERE rv.QNNo = q.QNNo ORDER BY rv.Attempt DESC)
                 <= (SELECT MAX(v.CreatedAt) FROM dbo.Qt_QuotationRevision v WHERE v.QNNo = q.QNNo)
            )
          )
        )
      ORDER BY q.CreatedAt DESC;
      SELECT QNNo, CustomerID, CustomerName, ContactName, ContactTel, QStatus, QuoPrice, Review FROM @pend ORDER BY CreatedAt DESC;
      SELECT i.QNNo, i.LineNum, i.CalID, i.Description, i.Manufacturer, i.Model, i.SerialNo, i.Qty,
             i.ItemType, i.CertType, i.CustomerID, i.LineStatus, OldRN = i.OldReceiveNo,
             Due = ${d10('i.DueDate')}, Cert = r.LastCertNo, Cal = ${d10('r.LastCalDate')}
      FROM dbo.Qt_QuotationItem i
      JOIN @pend p ON p.QNNo = i.QNNo
      LEFT JOIN dbo.v_Rc_RecallList r ON r.RecallID = i.RecallID
      WHERE ISNULL(i.LineStatus, 'SUBMIT') <> 'CANCEL'
      ORDER BY i.QNNo, i.LineNum;`);
    const [rows, pending, gear] = r.recordsets;
    const headCid = new Map((pending || []).map(p => [p.QNNo, String(p.CustomerID || '').trim()]));
    const byQn = new Map();
    for (const i of gear || []) {
      const lineCid = String(i.CustomerID || '').trim();
      const line = {
        ln: i.LineNum, calid: i.CalID || '', desc: i.Description || '', manuf: i.Manufacturer || '', model: i.Model || '',
        sn: i.SerialNo || '', qty: Number(i.Qty) || 0, type: i.ItemType || '-', cert: i.CertType || '',
        custId: lineCid && lineCid !== (headCid.get(i.QNNo) || '') ? lineCid : '',
        st: i.LineStatus || 'SUBMIT', due: i.Due || '', oldRn: i.OldRN || '', lastCert: i.Cert || '', calDate: i.Cal || '',
      };
      if (!byQn.has(i.QNNo)) byQn.set(i.QNNo, []);
      byQn.get(i.QNNo).push(line);
    }
    res.json({
      rows: rows.map(x => ({
        no: x.QNNo, attempt: x.Attempt, date: String(x.ReviewDate).slice(0, 10), by: x.ReviewedBy,
        scope: !!x.InScope, points: !!x.PointsComplete, method: !!x.MethodAgreed, req: !!x.CustomerReqMet,
        cap: !!x.CapabilityOK, result: x.Result, note: x.Note || '',
      })),
      pending: pending.map(x => {
        const lines = byQn.get(x.QNNo) || [];
        return {
          no: x.QNNo, cid: x.CustomerID || '', cust: x.CustomerName || '',
          contact: x.ContactName ? x.ContactName + (x.ContactTel ? ' (' + x.ContactTel + ')' : '') : '',
          st: DB2UI[x.QStatus] || x.QStatus,
          amount: money(x.QuoPrice) || 0, review: x.Review || '', lines,
          find: lines.map(l => [l.calid, l.desc, l.model, l.manuf, l.sn, l.oldRn, l.custId].join(' ')).join(' '),
        };
      }),
    });
  }));

  router.post('/review', wrap(async (req, res) => {
    const b = req.body || {};
    const no = qn(b.no);
    await assertQuote(req, no);
    const by = userOf(req);
    if (!by) bad('กรุณาใส่ชื่อผู้ทบทวน');
    const q = (await (await pool()).request().input('No', sql.NVarChar(30), no)
      .query('SELECT QuotationType FROM dbo.Qt_Quotation WHERE QNNo = @No')).recordset[0];
    if (!q) bad('ไม่พบใบเสนอราคา ' + no);
    if ((q.QuotationType || 'Calibration') !== 'Calibration') bad('ทบทวนสัญญาใช้กับใบสอบเทียบ');
    const r = await (await pool()).request()
      .input('QNNo', sql.NVarChar(30), no)
      .input('ReviewedBy', sql.NVarChar(100), by)
      .input('InScope', sql.Bit, bit(b.scope))
      .input('PointsComplete', sql.Bit, bit(b.points))
      .input('MethodAgreed', sql.Bit, bit(b.method))
      .input('CustomerReqMet', sql.Bit, bit(b.req))
      .input('CapabilityOK', sql.Bit, bit(b.cap))
      .input('Note', sql.NVarChar(500), str(b.note, 500))
      .input('ReviewDate', sql.Date, date(b.date, 'วันที่ทบทวน'))
      .execute('dbo.sp_Qt_SaveContractReview');
    const row = r.recordset[0] || {};
    res.json({ ok: true, result: row.Result, attempt: row.Attempt });
  }));

  router.get('/approvals', wrap(async (req, res) => {
    const r = await (await pool()).request().input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
      SET NOCOUNT ON;
      SELECT LevelNo, MinAmount, RoleName FROM dbo.Qt_ApprovalLevel ORDER BY LevelNo;
      SELECT TOP (200) a.ApprovalId, a.QNNo, q.CustomerName, q.QuotationType, a.GPPct, a.MinGPPct, a.Status, a.Reason,
             a.RequestedBy, a.DecidedBy, Created = CONVERT(CHAR(10), a.CreatedAt, 23),
             a.RequiredLevel, a.CurrentLevel, a.QuoPrice, CurrentPrice = q.QuoPrice,
             State = CASE WHEN s.ApprovalId = a.ApprovalId THEN s.State ELSE a.Status END
      FROM dbo.Qt_QuoteApproval a
      JOIN dbo.Qt_Quotation q ON q.QNNo = a.QNNo
      LEFT JOIN dbo.v_Qt_ApprovalState s ON s.QNNo = a.QNNo
      WHERE ${QT_MINE('q')}
      ORDER BY a.ApprovalId DESC;
      SELECT st.ApprovalId, st.LevelNo, st.Decision, st.DecidedBy, st.Note, D = CONVERT(CHAR(16), st.DecidedAt, 120)
      FROM dbo.Qt_QuoteApprovalStep st
      WHERE st.ApprovalId IN (SELECT TOP (200) ApprovalId FROM dbo.Qt_QuoteApproval ORDER BY ApprovalId DESC)
      ORDER BY st.ApprovalId, st.LevelNo;`);
    const [levels, rows, steps] = r.recordsets;
    const role = Object.fromEntries(levels.map(l => [l.LevelNo, l.RoleName]));
    const me = userOf(req), mgr = ctx.isMgr(req);
    const byId = new Map();
    for (const st of steps) {
      if (!byId.has(st.ApprovalId)) byId.set(st.ApprovalId, []);
      byId.get(st.ApprovalId).push({ level: st.LevelNo, role: role[st.LevelNo] || '', decision: st.Decision, by: st.DecidedBy, note: st.Note || '', at: st.D });
    }
    res.json({
      levels: levels.map(l => ({ level: l.LevelNo, min: money(l.MinAmount), role: l.RoleName })),
      rows: rows.map(x => ({
        id: x.ApprovalId, no: x.QNNo, cust: x.CustomerName, type: x.QuotationType,
        gp: x.GPPct == null ? null : Number(x.GPPct), min: Number(x.MinGPPct), status: x.Status, state: x.State,
        reason: x.Reason || '', by: x.RequestedBy || '', decided: x.DecidedBy || '', date: String(x.Created).slice(0, 10),
        required: x.RequiredLevel, current: x.CurrentLevel, waitRole: x.Status === 'PENDING' ? role[x.CurrentLevel] || '' : '',
        amount: money(x.QuoPrice), nowAmount: money(x.CurrentPrice), steps: byId.get(x.ApprovalId) || [],
        canWithdraw: x.Status === 'PENDING' && (mgr || x.RequestedBy === me),
      })),
    });
  }));

  router.post('/approve-request', wrap(async (req, res) => {
    const b = req.body || {};
    await assertQuote(req, qn(b.no));
    const r = await (await pool()).request()
      .input('QNNo', sql.NVarChar(30), qn(b.no))
      .input('Reason', sql.NVarChar(500), str(b.reason, 500))
      .input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Qt_RequestQuoteApproval');
    const row = r.recordset[0] || {};
    res.json({ ok: true, id: row.ApprovalId, required: row.RequiredLevel });
  }));

  /* POST /api/quotation/approve-withdraw   { no, reason }   ถอนคำขออนุมัติที่ยังรออยู่ (ผู้ขอหรือผู้จัดการ) เช่น จะแก้ราคาก่อน */
  router.post('/approve-withdraw', wrap(async (req, res) => {
    const b = req.body || {}, no = qn(b.no);
    await assertQuote(req, no);
    const r = await (await pool()).request().input('QNNo', sql.NVarChar(30), no)
      .input('User', sql.NVarChar(100), userOf(req)).input('IsMgr', sql.Bit, ctx.isMgr(req) ? 1 : 0)
      .input('Reason', sql.NVarChar(300), str(b.reason, 300))
      .execute('dbo.sp_Qt_WithdrawQuoteApproval');
    res.json({ ok: true, id: (r.recordset[0] || {}).ApprovalId });
  }));

  router.post('/approve', wrap(async (req, res) => {
    const b = req.body || {};
    const decision = b.decision === 'APPROVED' || b.decision === 'REJECTED' ? b.decision : bad('ผลการอนุมัติไม่ถูกต้อง');
    const p = await pool();
    const lv = (await p.request().input('Q', sql.NVarChar(30), qn(b.no)).query(`
      SELECT a.CurrentLevel, l.RoleCode, l.RoleName FROM dbo.v_Qt_ApprovalState a
      JOIN dbo.Qt_ApprovalLevel l ON l.LevelNo = a.CurrentLevel WHERE a.QNNo = @Q AND a.Status = 'PENDING'`)).recordset[0];
    if (lv) {
      const RANK = { SALES_MGR: 1, GM: 2, MD: 3 };
      const mine = Math.max(0, ...req.user.roles.map(x => RANK[x] || 0));
      if (mine < (RANK[lv.RoleCode] || 1)) { res.status(403).json({ ok: false, error: `ระดับ ${lv.CurrentLevel} ต้องอนุมัติโดย ${lv.RoleName} หรือสูงกว่า` }); return; }
      const rq = (await p.request().input('Q', sql.NVarChar(30), qn(b.no))
        .query("SELECT RequestedBy FROM dbo.Qt_QuoteApproval WHERE QNNo = @Q AND Status = 'PENDING'")).recordset[0];
      if (rq && rq.RequestedBy && rq.RequestedBy === userOf(req)) { res.status(403).json({ ok: false, error: 'ผู้ขออนุมัติอนุมัติคำขอของตัวเองไม่ได้ ต้องให้ผู้อนุมัติคนอื่น' }); return; }
    }
    const r = await p.request()
      .input('QNNo', sql.NVarChar(30), qn(b.no))
      .input('Decision', sql.VarChar(10), decision)
      .input('UserName', sql.NVarChar(100), userOf(req))
      .input('Note', sql.NVarChar(500), str(b.note, 500))
      .execute('dbo.sp_Qt_DecideQuoteApproval');
    const row = r.recordset[0] || {};
    res.json({ ok: true, decision, status: row.Status, current: row.CurrentLevel, required: row.RequiredLevel });
  }));

  router.get('/discrepancies', wrap(async (req, res) => {
    const no = req.query.no ? qn(req.query.no) : null;
    const r = await (await pool()).request().input('No', sql.NVarChar(30), no).input('Open', sql.Bit, bit(req.query.open)).input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
      SELECT TOP (300) d.DiscrepancyID, d.QNNo, q.CustomerName, D = ${d10('d.FoundDate')}, d.Details, d.ContractRef, d.ContactChannel,
             CD = ${d10('d.ContactDate')}, d.ContactSummary, d.Resolution, d.Status, d.CreatedBy, d.ClosedBy, Closed = ${d10('d.ClosedAt')}
      FROM dbo.Qt_Discrepancy d JOIN dbo.Qt_Quotation q ON q.QNNo = d.QNNo
      WHERE (@No IS NULL OR d.QNNo = @No) AND (@Open = 0 OR d.Status = 'OPEN') AND ${QT_MINE('q')}
      ORDER BY CASE d.Status WHEN 'OPEN' THEN 0 ELSE 1 END, d.DiscrepancyID DESC`);
    res.json({ rows: r.recordset.map(x => ({ id: x.DiscrepancyID, no: x.QNNo, cust: x.CustomerName || '', date: x.D, details: x.Details,
      ref: x.ContractRef || '', ch: x.ContactChannel || '', contactDate: x.CD || '', summary: x.ContactSummary || '',
      resolution: x.Resolution || '', status: x.Status, by: x.CreatedBy || '', closedBy: x.ClosedBy || '', closed: x.Closed || '' })) });
  }));

  router.post('/discrepancy', wrap(async (req, res) => {
    const b = req.body || {};
    await assertQuote(req, qn(b.no));
    const r = await (await pool()).request()
      .input('DiscrepancyID', sql.Int, b.id == null || b.id === '' ? null : num(b.id, 'เรื่อง', 1))
      .input('QNNo', sql.NVarChar(30), qn(b.no))
      .input('FoundDate', sql.Date, date(b.date, 'วันที่พบ') || bad('กรุณาใส่วันที่พบ'))
      .input('Details', sql.NVarChar(1000), str(b.details, 1000) || bad('กรุณาระบุว่าไม่ตรงกันอย่างไร'))
      .input('ContractRef', sql.NVarChar(50), str(b.ref, 50))
      .input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Qt_SaveDiscrepancy');
    res.json({ ok: true, id: r.recordset[0].DiscrepancyID });
  }));

  router.post('/discrepancy-close', wrap(async (req, res) => {
    const b = req.body || {};
    const status = DISC_ST.includes(b.status) && b.status !== 'OPEN' ? b.status : bad('สถานะไม่ถูกต้อง');
    const ch = str(b.ch, 10);
    if (ch && !CHANNELS.includes(ch)) bad('ช่องทางไม่ถูกต้อง');
    const dq = (await (await pool()).request().input('Id', sql.Int, num(b.id, 'เรื่อง', 1) || 0)
      .query('SELECT QNNo FROM dbo.Qt_Discrepancy WHERE DiscrepancyID = @Id')).recordset[0];
    if (dq) await assertQuote(req, dq.QNNo);
    await (await pool()).request()
      .input('DiscrepancyID', sql.Int, num(b.id, 'เรื่อง', 1) || bad('ไม่ได้ระบุเรื่อง'))
      .input('Status', sql.VarChar(10), status)
      .input('Resolution', sql.NVarChar(1000), str(b.resolution, 1000))
      .input('ContactChannel', sql.VarChar(10), ch)
      .input('ContactDate', sql.Date, date(b.contactDate, 'วันที่ตกลงกับลูกค้า'))
      .input('ContactSummary', sql.NVarChar(1000), str(b.summary, 1000))
      .input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Qt_CloseDiscrepancy');
    res.json({ ok: true });
  }));
}

module.exports = { mount };
