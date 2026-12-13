/* Job Tracking 360° และค้นหาข้ามโมดูล (Phase 2)
   GET /api/crm/job-track?q=   ค้นหาด้วย QN / PO / RN / CalID / SN / Invoice แล้วคืนไทม์ไลน์งาน
   GET /api/crm/search?q=     ค้นหาเร็วข้ามใบ ลูกค้า เครื่อง และใบแจ้งหนี้ (Global Search) */
function mount(router, ctx) {
  const { wrap, sql, pool, str, bad, scopeOf, SK, MY_CUST, t, n, d } = ctx;

  const tip = q => String(q || '').trim().slice(0, 60);
  const like = q => {
    const s = tip(q);
    if (!s) return null;
    return '%' + s.replace(/[%_\[\]]/g, '') + '%';
  };

  /* GET /api/crm/job-track?q= */
  router.get('/job-track', wrap(async (req, res) => {
    const q = tip(req.query.q);
    if (!q || q.length < 2) return res.json({ q: q || '', matches: [], jobs: [] });
    const sc = scopeOf(req);
    const me = sc.me;
    const db = await pool();
    const r = await db.request()
      .input('Q', sql.NVarChar(60), q)
      .input('Like', sql.NVarChar(80), like(q))
      .input('Me', sql.NVarChar(100), me)
      .query(`
      SET NOCOUNT ON;
      /* จับคู่เลขงานจากหลายแหล่ง แล้วรวมเป็นชุด QN */
      IF OBJECT_ID('tempdb..#jt_qn') IS NOT NULL DROP TABLE #jt_qn;
      CREATE TABLE #jt_qn (QNNo NVARCHAR(30) PRIMARY KEY);

      INSERT #jt_qn (QNNo)
      SELECT TOP (20) q.QNNo FROM dbo.Qt_Quotation q
      WHERE (q.QNNo = @Q OR q.PONo = @Q OR q.QNNo LIKE @Like OR ISNULL(q.PONo, N'') LIKE @Like)
        AND (@Me IS NULL OR q.CustomerID IN ${MY_CUST} OR ${SK('q.ControlBy')} = @Me OR ${SK('q.ReferSaleName')} = @Me);

      INSERT #jt_qn (QNNo)
      SELECT TOP (20) r.QNNo FROM dbo.Qt_QuotationRN r
      JOIN dbo.Qt_Quotation q ON q.QNNo = r.QNNo
      WHERE (r.ReceiveNo = @Q OR r.ReceiveNo LIKE @Like)
        AND (@Me IS NULL OR q.CustomerID IN ${MY_CUST} OR ${SK('q.ControlBy')} = @Me OR ${SK('q.ReferSaleName')} = @Me)
        AND NOT EXISTS (SELECT 1 FROM #jt_qn x WHERE x.QNNo = r.QNNo);

      INSERT #jt_qn (QNNo)
      SELECT DISTINCT TOP (20) s.QNNo FROM dbo.v_St_Status s
      WHERE s.QNNo IS NOT NULL AND (
          s.CalID = @Q OR s.SerialNo = @Q OR s.InvoiceNo = @Q OR s.ReceiveNo = @Q
          OR s.CalID LIKE @Like OR s.SerialNo LIKE @Like OR s.InvoiceNo LIKE @Like OR s.ReceiveNo LIKE @Like
        )
        AND (@Me IS NULL OR s.CustomerID IN ${MY_CUST} OR ${SK('s.ControlBy')} = @Me)
        AND NOT EXISTS (SELECT 1 FROM #jt_qn x WHERE x.QNNo = s.QNNo);

      INSERT #jt_qn (QNNo)
      SELECT TOP (20) q.QNNo FROM dbo.Qt_Quotation q
      WHERE (q.InvoiceNo = @Q OR q.InvoiceNo LIKE @Like OR q.PONo = @Q OR q.PONo LIKE @Like)
        AND (@Me IS NULL OR q.CustomerID IN ${MY_CUST} OR ${SK('q.ControlBy')} = @Me OR ${SK('q.ReferSaleName')} = @Me)
        AND NOT EXISTS (SELECT 1 FROM #jt_qn x WHERE x.QNNo = q.QNNo);

      SELECT q.QNNo, q.CustomerID, q.CustomerName, q.QuotationType, q.QStatus, s.StatusText,
             q.ControlBy, q.PONo, q.QuoPrice, q.Revision,
             QuoDate = CONVERT(CHAR(10), COALESCE(q.InquiryDate, q.SubmitDate, CAST(q.CreatedAt AS DATE)), 23),
             SubmitDate = CONVERT(CHAR(10), q.SubmitDate, 23),
             DueDate = CONVERT(CHAR(10), q.DueDate, 23)
      FROM #jt_qn k
      JOIN dbo.Qt_Quotation q ON q.QNNo = k.QNNo
      JOIN dbo.Qt_Status s ON s.QStatus = q.QStatus
      ORDER BY COALESCE(q.InquiryDate, q.SubmitDate, CAST(q.CreatedAt AS DATE)) DESC, q.QNNo DESC;

      SELECT r.QNNo, r.ReceiveNo, RecDate = CONVERT(CHAR(10), r.RecDate, 23)
      FROM dbo.Qt_QuotationRN r
      WHERE r.QNNo IN (SELECT QNNo FROM #jt_qn)
      ORDER BY r.RecDate, r.ReceiveNo;

      SELECT s.QNNo, s.CalID, s.SerialNo, s.ReceiveNo, s.Model, s.Description, s.StatusCode,
             s.InvoiceNo, Received = CONVERT(CHAR(10), s.ReceivedDate, 23),
             CalDate = CONVERT(CHAR(10), s.CalDate, 23),
             CertDate = CONVERT(CHAR(10), s.CertDate, 23),
             Returned = CONVERT(CHAR(10), s.ReturnedDate, 23),
             InvoiceDate = CONVERT(CHAR(10), s.InvoiceDate, 23),
             CertSent = (SELECT CONVERT(CHAR(10), MAX(d.SentDate), 23) FROM dbo.St_CertDelivery d
                         WHERE d.CalID = s.CalID AND d.ReceiveNo = s.ReceiveNo AND d.IsVoid = 0)
      FROM dbo.v_St_Status s
      WHERE s.QNNo IN (SELECT QNNo FROM #jt_qn)
      ORDER BY s.ReceivedDate, s.CalID;

      SELECT h.QNNo, At = CONVERT(CHAR(16), h.ChangedAt, 120),
             Title = N'สถานะใบ ' + CASE WHEN h.FromStatus IS NULL OR h.FromStatus = h.ToStatus THEN h.ToStatus
                                        ELSE h.FromStatus + N' → ' + h.ToStatus END,
             Detail = h.Note, ByName = h.ChangedBy
      FROM dbo.Qt_StatusHist h
      WHERE h.QNNo IN (SELECT QNNo FROM #jt_qn)
      ORDER BY h.ChangedAt;

      /* จับคู่ที่ยังไม่ผูก QN (เช่นค้นหา CalID อย่างเดียว) */
      SELECT TOP (30) Kind = 'CAL', KeyNo = s.CalID, Label = ISNULL(s.Description, s.CalID),
             Extra = ISNULL(s.SerialNo, N''), QNNo = s.QNNo, Cust = s.CustomerName
      FROM dbo.v_St_Status s
      WHERE (s.CalID = @Q OR s.SerialNo = @Q OR s.CalID LIKE @Like OR s.SerialNo LIKE @Like)
        AND (@Me IS NULL OR s.CustomerID IN ${MY_CUST} OR ${SK('s.ControlBy')} = @Me)
      ORDER BY s.ReceivedDate DESC;
    `);

    const [heads, rns, inst, hist, loose] = r.recordsets;
    const rnBy = new Map(), instBy = new Map(), histBy = new Map();
    for (const x of rns) {
      const a = rnBy.get(x.QNNo) || [];
      a.push({ rn: t(x.ReceiveNo), date: d(x.RecDate) });
      rnBy.set(x.QNNo, a);
    }
    for (const x of inst) {
      const a = instBy.get(x.QNNo) || [];
      a.push({
        calid: t(x.CalID), sn: t(x.SerialNo), rn: t(x.ReceiveNo), model: t(x.Model),
        desc: t(x.Description), status: t(x.StatusCode), invoice: t(x.InvoiceNo),
        received: d(x.Received), calDate: d(x.CalDate), certDate: d(x.CertDate),
        returned: d(x.Returned), invoiceDate: d(x.InvoiceDate), certSent: d(x.CertSent),
      });
      instBy.set(x.QNNo, a);
    }
    for (const x of hist) {
      const a = histBy.get(x.QNNo) || [];
      a.push({ at: t(x.At), title: t(x.Title), detail: t(x.Detail) || '', by: t(x.ByName) || '' });
      histBy.set(x.QNNo, a);
    }

    const jobs = heads.map(h => {
      const instruments = instBy.get(h.QNNo) || [];
      const timeline = [];
      if (h.QuoDate) timeline.push({ at: h.QuoDate, title: 'ออกใบเสนอราคา', detail: 'Rev. ' + n(h.Revision) });
      if (h.SubmitDate) timeline.push({ at: h.SubmitDate, title: 'ส่งลูกค้า', detail: '' });
      for (const rn of (rnBy.get(h.QNNo) || [])) timeline.push({ at: rn.date || '', title: 'รับเครื่อง RN ' + rn.rn, detail: '' });
      for (const it of instruments) {
        if (it.received) timeline.push({ at: it.received, title: 'รับเข้าแล็บ', detail: [it.calid, it.sn && ('SN ' + it.sn)].filter(Boolean).join(' · ') });
        if (it.calDate) timeline.push({ at: it.calDate, title: 'สอบเทียบแล้ว', detail: it.calid || '' });
        if (it.certDate) timeline.push({ at: it.certDate, title: 'ออกใบรับรอง', detail: it.calid || '' });
        if (it.certSent) timeline.push({ at: it.certSent, title: 'ส่งใบรับรอง', detail: it.calid || '' });
        if (it.returned) timeline.push({ at: it.returned, title: 'ส่งคืนเครื่อง', detail: it.calid || '' });
        if (it.invoiceDate) timeline.push({ at: it.invoiceDate, title: 'ออก Invoice ' + (it.invoice || ''), detail: it.calid || '' });
      }
      for (const ev of (histBy.get(h.QNNo) || [])) timeline.push({ at: (ev.at || '').slice(0, 10), title: ev.title, detail: ev.detail, by: ev.by });
      timeline.sort((a, b) => String(a.at).localeCompare(String(b.at)));
      return {
        qn: t(h.QNNo), cid: t(h.CustomerID), cust: t(h.CustomerName), type: t(h.QuotationType),
        st: t(h.QStatus), stText: t(h.StatusText), sale: t(h.ControlBy), po: t(h.PONo),
        amount: n(h.QuoPrice), rev: n(h.Revision),
        quoteDate: d(h.QuoDate), submitDate: d(h.SubmitDate), dueDate: d(h.DueDate),
        rns: rnBy.get(h.QNNo) || [], instruments, timeline,
        href: '/quotation-calibration/#qn=' + encodeURIComponent(h.QNNo),
      };
    });

    const matches = [];
    for (const j of jobs) {
      matches.push({ kind: 'QN', key: j.qn, label: j.cust || j.qn, href: j.href });
      if (j.po) matches.push({ kind: 'PO', key: j.po, label: j.qn, href: j.href });
    }
    for (const x of loose) {
      const href = x.QNNo ? '/quotation-calibration/#qn=' + encodeURIComponent(x.QNNo)
        : '/status/#q=' + encodeURIComponent(x.KeyNo);
      matches.push({ kind: t(x.Kind), key: t(x.KeyNo), label: t(x.Label), extra: t(x.Extra), href });
    }

    res.json({ q, matches, jobs });
  }));

  /* GET /api/crm/search?q=   ผลค้นหาเร็วสำหรับ Ctrl+K */
  router.get('/search', wrap(async (req, res) => {
    const q = tip(req.query.q);
    if (!q || q.length < 2) return res.json({ q: q || '', groups: [] });
    const sc = scopeOf(req);
    const me = sc.me;
    const r = await (await pool()).request()
      .input('Q', sql.NVarChar(60), q)
      .input('Like', sql.NVarChar(80), like(q))
      .input('Me', sql.NVarChar(100), me)
      .query(`
      SET NOCOUNT ON;
      SELECT TOP (8) Kind = 'QUOTE', KeyNo = q.QNNo, Title = q.CustomerName, Sub = q.QStatus + N' · ' + ISNULL(q.ControlBy, N''),
             Href = N'/quotation-calibration/#qn=' + q.QNNo
      FROM dbo.Qt_Quotation q
      WHERE (q.QNNo LIKE @Like OR ISNULL(q.PONo, N'') LIKE @Like OR q.CustomerName LIKE @Like OR q.CustomerID LIKE @Like)
        AND (@Me IS NULL OR q.CustomerID IN ${MY_CUST} OR ${SK('q.ControlBy')} = @Me OR ${SK('q.ReferSaleName')} = @Me)
      ORDER BY COALESCE(q.InquiryDate, q.SubmitDate, CAST(q.CreatedAt AS DATE)) DESC;

      SELECT TOP (8) Kind = 'CUST', KeyNo = p.CustomerNo, Title = p.AccountName, Sub = ISNULL(p.Phone, N''),
             Href = N'/customers/#cid=' + p.CustomerNo
      FROM dbo.Cus_Party p
      WHERE p.IsActive = 1 AND (p.CustomerNo LIKE @Like OR p.AccountName LIKE @Like OR ISNULL(p.TaxID, N'') LIKE @Like)
        AND (@Me IS NULL OR p.CustomerNo IN ${MY_CUST})
      ORDER BY p.AccountName;

      SELECT TOP (8) Kind = 'CAL', KeyNo = s.CalID, Title = ISNULL(s.Description, s.CalID),
             Sub = ISNULL(s.SerialNo, N'') + CASE WHEN s.QNNo IS NOT NULL THEN N' · ' + s.QNNo ELSE N'' END,
             Href = CASE WHEN s.QNNo IS NOT NULL THEN N'/quotation-calibration/#qn=' + s.QNNo
                         ELSE N'/status/#q=' + s.CalID END
      FROM dbo.v_St_Status s
      WHERE (s.CalID LIKE @Like OR ISNULL(s.SerialNo, N'') LIKE @Like OR ISNULL(s.InvoiceNo, N'') LIKE @Like)
        AND (@Me IS NULL OR s.CustomerID IN ${MY_CUST} OR ${SK('s.ControlBy')} = @Me)
      ORDER BY s.ReceivedDate DESC;

      SELECT TOP (6) Kind = 'INV', KeyNo = o.InvoiceNo, Title = o.CustomerName,
             Sub = CONVERT(NVARCHAR(30), CAST(o.Amount AS DECIMAL(18,2))) + N' · ค้างชำระ',
             Href = N'/finance/collect.html#q=' + o.InvoiceNo
      FROM dbo.v_Ac_OpenInvoice o
      WHERE (o.InvoiceNo LIKE @Like OR o.CustomerName LIKE @Like OR o.CustomerID LIKE @Like)
        AND (@Me IS NULL OR o.CustomerID IN ${MY_CUST} OR ${SK('o.SaleName')} = @Me OR ${SK('o.OwnerSale')} = @Me)
      ORDER BY o.ExpectDate;
    `);

    const labels = { QUOTE: 'ใบเสนอราคา', CUST: 'ลูกค้า', CAL: 'เครื่อง / CalID', INV: 'ใบแจ้งหนี้' };
    const groups = ['QUOTE', 'CUST', 'CAL', 'INV'].map((kind, i) => ({
      kind,
      label: labels[kind],
      rows: (r.recordsets[i] || []).map(x => ({
        key: t(x.KeyNo), title: t(x.Title), sub: t(x.Sub), href: t(x.Href),
      })),
    })).filter(g => g.rows.length);

    res.json({ q, groups });
  }));
}

module.exports = { mount };
