/* Document Center · Phase 3
   GET /api/crm/docs?q=   หรือ ?cid=   รวมเอกสาร/ลิงก์ตามลูกค้าหรือเลขงาน */
function mount(router, ctx) {
  const { wrap, sql, pool, str, bad, scopeOf, SK, MY_CUST, t, n, d } = ctx;

  const tip = q => String(q || '').trim().slice(0, 60);
  const like = q => {
    const s = tip(q);
    if (!s) return null;
    return '%' + s.replace(/[%_\[\]]/g, '') + '%';
  };

  router.get('/docs', wrap(async (req, res) => {
    const q = tip(req.query.q);
    const cid = str(req.query.cid, 20);
    if ((!q || q.length < 2) && !cid) return res.json({ q: q || '', cid: '', folders: [] });
    const sc = scopeOf(req);
    const me = sc.me;
    const db = await pool();
    const r = await db.request()
      .input('Q', sql.NVarChar(60), q || null)
      .input('Like', sql.NVarChar(80), q ? like(q) : null)
      .input('Cid', sql.NVarChar(20), cid || null)
      .input('Me', sql.NVarChar(100), me)
      .query(`
      SET NOCOUNT ON;
      IF OBJECT_ID('tempdb..#dc_qn') IS NOT NULL DROP TABLE #dc_qn;
      CREATE TABLE #dc_qn (QNNo NVARCHAR(30) PRIMARY KEY, CustomerID NVARCHAR(20), CustomerName NVARCHAR(200));

      INSERT #dc_qn (QNNo, CustomerID, CustomerName)
      SELECT TOP (40) q.QNNo, q.CustomerID, q.CustomerName
      FROM dbo.Qt_Quotation q
      WHERE (@Cid IS NOT NULL AND q.CustomerID = @Cid)
         OR (@Like IS NOT NULL AND (
              q.QNNo LIKE @Like OR ISNULL(q.PONo, N'') LIKE @Like OR q.CustomerName LIKE @Like
              OR q.CustomerID LIKE @Like OR ISNULL(q.InvoiceNo, N'') LIKE @Like))
        AND (@Me IS NULL OR q.CustomerID IN ${MY_CUST} OR ${SK('q.ControlBy')} = @Me OR ${SK('q.ReferSaleName')} = @Me)
      ORDER BY COALESCE(q.InquiryDate, q.SubmitDate, CAST(q.CreatedAt AS DATE)) DESC;

      SELECT k.QNNo, k.CustomerID, k.CustomerName, q.QuotationType, q.QStatus, s.StatusText,
             q.PONo, q.InvoiceNo, q.Revision, q.ControlBy, q.QuoPrice,
             QuoDate = CONVERT(CHAR(10), COALESCE(q.InquiryDate, q.SubmitDate, CAST(q.CreatedAt AS DATE)), 23)
      FROM #dc_qn k
      JOIN dbo.Qt_Quotation q ON q.QNNo = k.QNNo
      JOIN dbo.Qt_Status s ON s.QStatus = q.QStatus
      ORDER BY QuoDate DESC, k.QNNo DESC;

      SELECT f.QNNo, f.FileID, f.Kind, f.FileName, f.ContentType, f.SizeBytes,
             At = CONVERT(CHAR(16), f.UploadedAt, 120), f.UploadedBy
      FROM dbo.Qt_QuotationFile f
      WHERE f.QNNo IN (SELECT QNNo FROM #dc_qn)
      ORDER BY f.FileID DESC;

      SELECT v.QNNo, v.Revision, D = CONVERT(CHAR(10), v.CreatedAt, 23), v.QuoPrice
      FROM dbo.Qt_QuotationRevision v
      WHERE v.QNNo IN (SELECT QNNo FROM #dc_qn)
      ORDER BY v.QNNo, v.Revision DESC;

      SELECT r.QNNo, r.ReceiveNo, RecDate = CONVERT(CHAR(10), r.RecDate, 23)
      FROM dbo.Qt_QuotationRN r
      WHERE r.QNNo IN (SELECT QNNo FROM #dc_qn);

      SELECT DISTINCT s.QNNo, s.CalID, s.CertNo, CertDate = CONVERT(CHAR(10), s.CertDate, 23),
             s.InvoiceNo, InvoiceDate = CONVERT(CHAR(10), s.InvoiceDate, 23),
             CertSent = (SELECT CONVERT(CHAR(10), MAX(d.SentDate), 23) FROM dbo.St_CertDelivery d
                         WHERE d.CalID = s.CalID AND d.ReceiveNo = s.ReceiveNo AND d.IsVoid = 0)
      FROM dbo.v_St_Status s
      WHERE s.QNNo IN (SELECT QNNo FROM #dc_qn);

      /* สัญญาของลูกค้าในชุดผล */
      SELECT DISTINCT p.CustomerNo, s.ContractId, s.Title,
             StartDate = CONVERT(CHAR(10), s.StartDate, 23),
             EndDate = CONVERT(CHAR(10), s.EndDate, 23),
             NextQuote = CONVERT(CHAR(10), s.NextQuote, 23), s.IsActive
      FROM dbo.Cus_ServiceContract s
      JOIN dbo.Cus_Party p ON p.CustomerNo = s.CustomerNo
      WHERE p.CustomerNo IN (SELECT DISTINCT CustomerID FROM #dc_qn WHERE CustomerID IS NOT NULL)
        AND (@Me IS NULL OR p.CustomerNo IN ${MY_CUST});
    `);

    const [heads, files, revs, rns, certs, contracts] = r.recordsets;
    const by = (rows, key) => {
      const m = new Map();
      for (const x of rows || []) {
        const k = x[key];
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(x);
      }
      return m;
    };
    const fileBy = by(files, 'QNNo');
    const revBy = by(revs, 'QNNo');
    const rnBy = by(rns, 'QNNo');
    const certBy = by(certs, 'QNNo');
    const contractBy = by(contracts, 'CustomerNo');

    const folders = heads.map(h => {
      const docs = [];
      docs.push({
        kind: 'QUOTE', title: 'ใบเสนอราคา ' + t(h.QNNo),
        href: '/quotation-calibration/#qn=' + encodeURIComponent(h.QNNo),
        meta: (h.StatusText || h.QStatus) + ' · Rev. ' + n(h.Revision),
      });
      docs.push({
        kind: 'JOBCARD', title: 'Job Card',
        href: '/quotation/jobcard.html#qn=' + encodeURIComponent(h.QNNo),
        meta: 'พิมพ์ใบงานช่าง',
      });
      for (const f of (fileBy.get(h.QNNo) || [])) {
        docs.push({
          kind: f.Kind, title: (f.Kind === 'PO' ? 'PO' : 'คำขอลูกค้า') + ' · ' + t(f.FileName),
          href: '/api/quotation/file?id=' + f.FileID,
          meta: (t(f.At) || '') + (f.UploadedBy ? ' · ' + t(f.UploadedBy) : ''),
          size: n(f.SizeBytes),
        });
      }
      for (const v of (revBy.get(h.QNNo) || [])) {
        docs.push({
          kind: 'REV', title: 'Revision ' + n(v.Revision),
          href: '/quotation-calibration/#qn=' + encodeURIComponent(h.QNNo),
          meta: d(v.D) + ' · ยอด ' + n(v.QuoPrice),
        });
      }
      for (const rn of (rnBy.get(h.QNNo) || [])) {
        docs.push({
          kind: 'RN', title: 'RN ' + t(rn.ReceiveNo),
          href: '/track/#q=' + encodeURIComponent(rn.ReceiveNo),
          meta: d(rn.RecDate) || '',
        });
      }
      for (const c of (certBy.get(h.QNNo) || [])) {
        if (c.CertNo) docs.push({
          kind: 'CERT', title: 'ใบรับรอง ' + t(c.CertNo),
          href: '/status/#q=' + encodeURIComponent(c.CalID || h.QNNo),
          meta: [t(c.CalID), d(c.CertDate), c.CertSent && ('ส่ง ' + d(c.CertSent))].filter(Boolean).join(' · '),
        });
        if (c.InvoiceNo) docs.push({
          kind: 'INV', title: 'Invoice ' + t(c.InvoiceNo),
          href: '/finance/invoice.html#q=' + encodeURIComponent(c.InvoiceNo),
          meta: d(c.InvoiceDate) || '',
        });
      }
      if (h.InvoiceNo && !(certBy.get(h.QNNo) || []).some(c => c.InvoiceNo === h.InvoiceNo)) {
        docs.push({
          kind: 'INV', title: 'Invoice ' + t(h.InvoiceNo),
          href: '/finance/invoice.html#q=' + encodeURIComponent(h.InvoiceNo),
          meta: 'จากหัวใบ',
        });
      }
      for (const c of (contractBy.get(h.CustomerID) || [])) {
        docs.push({
          kind: 'CONTRACT', title: 'สัญญา · ' + (t(c.Title) || ('#' + c.ContractId)),
          href: '/customers/contracts.html#cid=' + encodeURIComponent(h.CustomerID),
          meta: [d(c.StartDate), d(c.EndDate), c.IsActive ? 'ใช้งาน' : 'ปิด'].filter(Boolean).join(' · '),
        });
      }
      return {
        qn: t(h.QNNo), cid: t(h.CustomerID), cust: t(h.CustomerName), type: t(h.QuotationType),
        st: t(h.QStatus), stText: t(h.StatusText), sale: t(h.ControlBy), po: t(h.PONo),
        amount: n(h.QuoPrice), date: d(h.QuoDate), docs,
        href: '/quotation-calibration/#qn=' + encodeURIComponent(h.QNNo),
        track: '/track/#q=' + encodeURIComponent(h.QNNo),
      };
    });

    res.json({ q: q || '', cid: cid || '', folders });
  }));
}

module.exports = { mount };
