/* ไทม์ไลน์ลูกค้า ความพึงพอใจ ข้อร้องเรียน และนายหน้า */
function mount(router, ctx) {
  const { wrap, sql, pool, userOf, str, num, date, bad, scopeOf, mine, assertMine, t, n, d } = ctx;
const CSAT_CH = ['EMAIL', 'PHONE', 'PAPER', 'QR', 'VISIT'];
const { has, MANAGERS } = require('../../routes/auth');
const isMgr = req => has(req.user, ...MANAGERS);
/* ---------------------------------------------------------------------
   GET /api/crm/timeline?cid=&kind=&top=   ประวัติการติดต่อและเหตุการณ์ของลูกค้ารวมเส้นเดียว (ใหม่ไปเก่า)
   อ่านจากตารางที่มีอยู่ : ติดตามใบเสนอราคา สถานะใบ ทบทวนสัญญา อนุมัติ ความไม่ตรงกับสัญญา ติดตาม Recall
   ส่งใบรับรอง ความพึงพอใจ ข้อร้องเรียน โอกาสขาย การทวงหนี้ และบันทึกการติดต่อกลาง (Crm_Activity)
   --------------------------------------------------------------------- */
const TL_KINDS = ['FOLLOWUP', 'QUOTE', 'REVIEW', 'APPROVAL', 'DISCREPANCY', 'RECALL', 'CERT', 'CSAT', 'COMPLAINT', 'DEAL', 'COLLECT', 'PROFILE', 'ACTIVITY'];
router.get('/timeline', wrap(async (req, res) => {
  const cid = str(req.query.cid, 20) || bad('ไม่ระบุลูกค้า');
  await assertMine(req, cid);
  const kind = str(req.query.kind, 12);
  if (kind && !TL_KINDS.includes(kind)) bad('ชนิดเหตุการณ์ไม่ถูกต้อง');
  const top = Math.min(1000, Math.max(1, num(req.query.top, 'จำนวน', 1, 1000) || 200));
  const q = await (await pool()).request().input('Cid', sql.NVarChar(20), cid).input('Kind', sql.VarChar(12), kind).input('Top', sql.Int, top).query(`
    SELECT TOP (@Top) At = CONVERT(CHAR(16), x.At, 120), x.Kind, x.Ref, x.Title, x.Detail, x.ByName
    FROM (
      SELECT At = CAST(g.ContactDate AS DATETIME2(0)), Kind = 'FOLLOWUP', Ref = g.QNNo,
             Title = N'ติดตามใบเสนอราคา ' + g.Channel + N' · ' + g.ResultCode, Detail = g.Note, ByName = g.CreatedBy
      FROM dbo.Qt_FollowUpLog g JOIN dbo.Qt_Quotation q ON q.QNNo = g.QNNo WHERE q.CustomerID = @Cid
      UNION ALL
      SELECT h.ChangedAt, 'QUOTE', h.QNNo,
             N'สถานะใบ ' + CASE WHEN h.FromStatus IS NULL OR h.FromStatus = h.ToStatus THEN h.ToStatus ELSE h.FromStatus + N' → ' + h.ToStatus END,
             h.Note, h.ChangedBy
      FROM dbo.Qt_StatusHist h JOIN dbo.Qt_Quotation q ON q.QNNo = h.QNNo WHERE q.CustomerID = @Cid
      UNION ALL
      SELECT r.CreatedAt, 'REVIEW', r.QNNo, N'ทบทวนสัญญาครั้งที่ ' + CONVERT(NVARCHAR(5), r.Attempt) + N' · ' + r.Result, r.Note, r.ReviewedBy
      FROM dbo.Qt_ContractReview r JOIN dbo.Qt_Quotation q ON q.QNNo = r.QNNo WHERE q.CustomerID = @Cid
      UNION ALL
      SELECT s.DecidedAt, 'APPROVAL', a.QNNo, N'อนุมัติระดับ ' + CONVERT(NVARCHAR(3), s.LevelNo) + N' · ' + s.Decision, s.Note, s.DecidedBy
      FROM dbo.Qt_QuoteApprovalStep s JOIN dbo.Qt_QuoteApproval a ON a.ApprovalId = s.ApprovalId
      JOIN dbo.Qt_Quotation q ON q.QNNo = a.QNNo WHERE q.CustomerID = @Cid
      UNION ALL
      SELECT CAST(d.FoundDate AS DATETIME2(0)), 'DISCREPANCY', d.QNNo, N'ใบเสนอราคาไม่ตรงกับสัญญา', d.Details, d.CreatedBy
      FROM dbo.Qt_Discrepancy d JOIN dbo.Qt_Quotation q ON q.QNNo = d.QNNo WHERE q.CustomerID = @Cid
      UNION ALL
      SELECT d.ClosedAt, 'DISCREPANCY', d.QNNo, CASE d.Status WHEN 'RESOLVED' THEN N'ตกลงกับลูกค้าแล้ว' ELSE N'ยกเลิกเรื่องไม่ตรงกับสัญญา' END,
             d.Resolution, d.ClosedBy
      FROM dbo.Qt_Discrepancy d JOIN dbo.Qt_Quotation q ON q.QNNo = d.QNNo WHERE q.CustomerID = @Cid AND d.ClosedAt IS NOT NULL
      UNION ALL
      SELECT CAST(l.ContactDate AS DATETIME2(0)), 'RECALL', e.CalID, N'ติดตาม Recall ' + l.Channel + N' · ' + l.Result, l.Note, l.ContactBy
      FROM dbo.Rc_ContactLog l JOIN dbo.Rc_RecallTask t ON t.RecallID = l.RecallID
      JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID WHERE e.CustomerID = @Cid
      UNION ALL
      SELECT CAST(c.SentDate AS DATETIME2(0)), 'CERT', c.CalID, N'ส่งใบรับรอง ' + c.CertNo + N' ทาง ' + c.Channel,
             CONCAT(c.Recipient, CASE WHEN c.TrackingNo IS NOT NULL THEN N' · ' + c.TrackingNo END,
                    CASE WHEN c.IsVoid = 1 THEN N' · ยกเลิก: ' + c.VoidReason END), c.CreatedBy
      FROM dbo.St_CertDelivery c WHERE c.CustomerID = @Cid
      UNION ALL
      SELECT CAST(s.SurveyDate AS DATETIME2(0)), 'CSAT', s.QNNo, N'ความพึงพอใจ ' + CONVERT(NVARCHAR(2), s.ScoreOverall) + N'/5', s.Comment, s.SaleName
      FROM dbo.Kpi_CsatSurvey s WHERE s.CustomerID = @Cid
      UNION ALL
      SELECT CAST(c.ReceivedDate AS DATETIME2(0)), 'COMPLAINT', ISNULL(c.ComplaintNo, c.QNNo), N'ข้อร้องเรียน · ' + g.CategoryText, c.Description, c.SaleName
      FROM dbo.Kpi_Complaint c JOIN dbo.Kpi_ComplaintCategory g ON g.CategoryCode = c.CategoryCode WHERE c.CustomerID = @Cid
      UNION ALL
      SELECT CAST(c.ClosedDate AS DATETIME2(0)), 'COMPLAINT', ISNULL(c.ComplaintNo, c.QNNo), N'ปิดข้อร้องเรียน', c.RootCause, NULL
      FROM dbo.Kpi_Complaint c WHERE c.CustomerID = @Cid AND c.ClosedDate IS NOT NULL
      UNION ALL
      SELECT h.ChangedAt, 'DEAL', o.Title, N'โอกาสขาย ' + ISNULL(h.FromStage + N' → ', N'') + h.ToStage, h.Note, h.ChangedBy
      FROM dbo.Crm_OppHist h JOIN dbo.Crm_Opportunity o ON o.OppID = h.OppID WHERE o.CustomerID = @Cid
      UNION ALL
      SELECT CAST(l.ContactDate AS DATETIME2(0)), 'COLLECT', l.InvoiceNo,
             N'ทวงหนี้ ' + CASE l.Channel WHEN 'PHONE' THEN N'โทรศัพท์' WHEN 'EMAIL' THEN N'อีเมล' WHEN 'LINE' THEN N'LINE' WHEN 'VISIT' THEN N'เข้าพบ' ELSE N'จดหมาย' END
               + N' · ' + CASE l.Result WHEN 'PROMISE' THEN N'นัดจ่าย ' + CONVERT(NVARCHAR(10), l.PromiseDate, 103) WHEN 'NOANSWER' THEN N'ติดต่อไม่ได้'
                               WHEN 'DISPUTE' THEN N'ลูกค้าโต้แย้ง' WHEN 'PAIDCLAIM' THEN N'ลูกค้าแจ้งว่าจ่ายแล้ว' ELSE N'อื่น ๆ' END,
             l.Note, l.CreatedBy
      FROM dbo.Ac_CollectLog l WHERE l.CustomerID = @Cid
      UNION ALL
      /* ชื่อ เลขภาษี ที่อยู่ที่เปลี่ยน และการเปลี่ยนนิติบุคคล (Customer_Change.sql) */
      SELECT h.ChangedAt, 'PROFILE', CASE WHEN h.Kind IN ('SUCCEED','SUCCESSOR') THEN h.NewValue END,
             CASE h.Kind WHEN 'NAME' THEN N'เปลี่ยนชื่อออกบิล' WHEN 'CERTNAME' THEN N'เปลี่ยนชื่อบนใบรับรอง' WHEN 'NAMETH' THEN N'เปลี่ยนชื่อภาษาไทย'
                         WHEN 'TAX' THEN N'เปลี่ยนเลขผู้เสียภาษี' WHEN 'BRANCH' THEN N'เปลี่ยนสาขา' WHEN 'ADDRESS' THEN N'เปลี่ยนที่อยู่ ' + ISNULL(h.Field, N'')
                         WHEN 'SUCCEED' THEN N'เปลี่ยนเป็นนิติบุคคลใหม่' ELSE N'รับช่วงจากนิติบุคคลเดิม' END,
             CONCAT(N'เดิม: ', h.OldValue, N' → ใหม่: ', ISNULL(h.NewValue, N'(ลบ)'), CASE WHEN h.Reason IS NOT NULL THEN N' · ' + h.Reason END,
                    CASE WHEN h.EffectiveDate IS NOT NULL THEN N' · มีผล ' + CONVERT(NVARCHAR(10), h.EffectiveDate, 103) END),
             h.ChangedBy
      FROM dbo.Cus_PartyHist h JOIN dbo.Cus_Party p ON p.PartyID = h.PartyID WHERE p.CustomerNo = @Cid
      UNION ALL
      /* บันทึกการติดต่อกลาง (Crm_Activity.sql) : เวลา = วันที่ติดต่อ + เวลาที่บันทึก */
      SELECT DATEADD(DAY, DATEDIFF(DAY, CAST(a.CreatedAt AS DATE), a.ActDate), a.CreatedAt), 'ACTIVITY', a.QNNo,
             CASE a.Kind WHEN 'CALL' THEN N'โทร' WHEN 'VISIT' THEN N'เข้าพบ' WHEN 'EMAIL' THEN N'อีเมล' WHEN 'LINE' THEN N'LINE'
                         WHEN 'MEET' THEN N'ประชุม' ELSE N'บันทึก' END
               + CASE WHEN a.ContactName IS NOT NULL THEN N' ' + a.ContactName ELSE N'' END + N' · ' + a.Subject
               + CASE WHEN a.VoidAt IS NOT NULL THEN N' (ยกเลิก)' ELSE N'' END,
             CONCAT(a.Detail,
                    CASE WHEN a.NextDate IS NOT NULL THEN CASE WHEN a.Detail IS NOT NULL THEN N' · ' ELSE N'' END
                         + N'นัดติดตาม ' + CONVERT(NVARCHAR(10), a.NextDate, 103) + ISNULL(N' ' + a.NextAction, N'')
                         + CASE WHEN a.DoneAt IS NOT NULL THEN N' (ทำแล้ว)' ELSE N'' END END,
                    CASE WHEN a.VoidAt IS NOT NULL THEN N' · ยกเลิก: ' + a.VoidReason END),
             a.CreatedBy
      FROM dbo.Crm_Activity a WHERE a.CustomerNo = @Cid
    ) x
    WHERE @Kind IS NULL OR x.Kind = @Kind
    ORDER BY x.At DESC`);
  res.json({ cid, rows: q.recordset.map(r => ({ at: t(r.At), kind: r.Kind, ref: t(r.Ref) || '', title: t(r.Title) || '', detail: t(r.Detail) || '', by: t(r.ByName) || '' })) });
}));

router.get('/quality', wrap(async (req, res) => {
  const q = await (await pool()).request().input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
    SELECT TOP (100) SurveyID, SurveyDate = CONVERT(CHAR(10), SurveyDate, 23), CustomerID, SaleName, QNNo, Channel, ScoreOverall, ScoreSales, ScoreNPS, Comment, CreatedBy,
           Closed = dbo.fn_Kpi_MonthClosed(SurveyDate)
    FROM dbo.Kpi_CsatSurvey WHERE ${mine('CustomerID')} ORDER BY SurveyID DESC;
    SELECT TOP (100) c.ComplaintID, c.ComplaintNo, ReceivedDate = CONVERT(CHAR(10), c.ReceivedDate, 23), c.CustomerID,
           c.CategoryCode, g.CategoryText, c.Status, c.Description, c.RootCause, c.IsSalesCaused, c.Correction, c.QNNo, c.ReceiveNo, c.JobValue
    FROM dbo.Kpi_Complaint c
    JOIN dbo.Kpi_ComplaintCategory g ON g.CategoryCode = c.CategoryCode
    WHERE ${mine('c.CustomerID')}
    ORDER BY c.ComplaintID DESC;
    SELECT CategoryCode, CategoryText FROM dbo.Kpi_ComplaintCategory ORDER BY CategoryCode`);
  res.json({
    surveys: q.recordsets[0].map(r => ({
      id: n(r.SurveyID), date: d(r.SurveyDate), cid: t(r.CustomerID), sale: t(r.SaleName), no: t(r.QNNo),
      channel: t(r.Channel), overall: n(r.ScoreOverall), sales: r.ScoreSales == null ? null : n(r.ScoreSales),
      nps: r.ScoreNPS == null ? null : n(r.ScoreNPS), comment: t(r.Comment) || '', by: t(r.CreatedBy) || '',
      canEdit: !r.Closed && (isMgr(req) || t(r.CreatedBy) === userOf(req)),
    })),
    complaints: q.recordsets[1].map(r => ({
      id: n(r.ComplaintID), no: t(r.ComplaintNo), date: d(r.ReceivedDate), cid: t(r.CustomerID),
      category: t(r.CategoryCode), categoryText: t(r.CategoryText), status: t(r.Status),
      text: t(r.Description), cause: t(r.RootCause) || '', sales: r.IsSalesCaused == null ? null : !!r.IsSalesCaused, correction: t(r.Correction) || '',
      qn: t(r.QNNo) || '', rn: t(r.ReceiveNo) || '', value: r.JobValue == null ? null : Number(r.JobValue),
    })),
    categories: q.recordsets[2].map(r => ({ code: t(r.CategoryCode), text: t(r.CategoryText) })),
  });
}));
router.post('/csat', wrap(async (req, res) => {
  const b = req.body || {};
  const overall = num(b.overall, 'คะแนนรวม', 1, 5);
  if (overall == null) bad('กรุณาให้คะแนน 1 ถึง 5');
  const channel = str(b.channel, 10) || 'EMAIL';
  if (!CSAT_CH.includes(channel)) bad('ช่องทางไม่ถูกต้อง');
  await assertMine(req, str(b.cid, 20));
  /* id = แก้ผลสำรวจเดิม (ผู้บันทึก / ผู้จัดการ เดือนที่ยังไม่ปิด KPI) ค่าเดิมเก็บใน Kpi_CsatSurveyHist */
  if (b.id != null && b.id !== '') {
    const id = num(b.id, 'ผลสำรวจ', 1);
    const old = (await (await pool()).request().input('Id', sql.Int, id).query('SELECT CustomerID FROM dbo.Kpi_CsatSurvey WHERE SurveyID = @Id')).recordset[0];
    if (!old) bad('ไม่พบผลสำรวจ (อาจถูกยกเลิกไปแล้ว)');
    await assertMine(req, t(old.CustomerID));
    await (await pool()).request()
      .input('Id', sql.Int, id)
      .input('SurveyDate', sql.Date, date(b.date, 'วันที่') || bad('กรุณาใส่วันที่'))
      .input('CustomerID', sql.NVarChar(20), str(b.cid, 20) || bad('กรุณาระบุลูกค้า'))
      .input('ScoreOverall', sql.TinyInt, overall)
      .input('ScoreSales', sql.TinyInt, b.sales === '' || b.sales == null ? null : num(b.sales, 'คะแนนขาย', 1, 5))
      .input('ScoreNPS', sql.TinyInt, b.nps === '' || b.nps == null ? null : num(b.nps, 'NPS', 0, 10))
      .input('QNNo', sql.NVarChar(30), str(b.no, 30))
      .input('Channel', sql.VarChar(10), channel)
      .input('Comment', sql.NVarChar(1000), str(b.comment, 1000))
      .input('User', sql.NVarChar(100), userOf(req)).input('IsMgr', sql.Bit, isMgr(req) ? 1 : 0)
      .input('Reason', sql.NVarChar(300), str(b.reason, 300))
      .execute('dbo.sp_Kpi_EditCsat');
    return res.json({ ok: true, id });
  }
  await (await pool()).request()
    .input('SurveyDate', sql.Date, date(b.date, 'วันที่') || bad('กรุณาใส่วันที่'))
    .input('CustomerID', sql.NVarChar(20), str(b.cid, 20) || bad('กรุณาระบุลูกค้า'))
    .input('ScoreOverall', sql.TinyInt, overall)
    .input('ScoreSales', sql.TinyInt, b.sales === '' || b.sales == null ? null : num(b.sales, 'คะแนนขาย', 1, 5))
    .input('ScoreNPS', sql.TinyInt, b.nps === '' || b.nps == null ? null : num(b.nps, 'NPS', 0, 10))
    .input('QNNo', sql.NVarChar(30), str(b.no, 30))
    .input('Channel', sql.VarChar(10), channel)
    .input('Comment', sql.NVarChar(1000), str(b.comment, 1000))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Kpi_SaveCsat');
  res.json({ ok: true });
}));
/* POST /api/crm/csat-void  { id, reason }  ยกเลิกผลสำรวจที่ลงผิด : ย้ายไปประวัติ ไม่นับ KPI */
router.post('/csat-void', wrap(async (req, res) => {
  const b = req.body || {}, id = num(b.id, 'ผลสำรวจ', 1) || bad('ไม่ระบุผลสำรวจ');
  const old = (await (await pool()).request().input('Id', sql.Int, id).query('SELECT CustomerID FROM dbo.Kpi_CsatSurvey WHERE SurveyID = @Id')).recordset[0];
  if (!old) bad('ไม่พบผลสำรวจ (อาจถูกยกเลิกไปแล้ว)');
  await assertMine(req, t(old.CustomerID));
  await (await pool()).request().input('Id', sql.Int, id).input('Reason', sql.NVarChar(300), str(b.reason, 300))
    .input('User', sql.NVarChar(100), userOf(req)).input('IsMgr', sql.Bit, isMgr(req) ? 1 : 0)
    .execute('dbo.sp_Kpi_VoidCsat');
  res.json({ ok: true });
}));
router.post('/complaint', wrap(async (req, res) => {
  const b = req.body || {};
  const status = str(b.status, 10) || 'OPEN';
  if (!['OPEN', 'INVEST', 'CLOSED', 'REJECTED'].includes(status)) bad('สถานะข้อร้องเรียนไม่ถูกต้อง');
  const id = b.id == null || b.id === '' ? null : num(b.id, 'ข้อร้องเรียน', 1);
  const jobValue = 'value' in b ? num(b.value, 'มูลค่างาน', 0) : undefined;
  let received = date(b.date, 'วันที่');
  let cid = str(b.cid, 20);
  let category = str(b.category, 20);
  let text = str(b.text, 1000);
  let no = str(b.no, 30);
  let qn = str(b.qn, 30);
  let cause = str(b.cause, 1000);
  /* เกิดจาก Sale หรือไม่ : true / false  ว่าง = ใช้ค่าเดิม (ใหม่ = ค่าตามหมวดตอนปิด) */
  let salesCaused = b.sales === true || b.sales === 'true' || b.sales === 1 ? 1 : b.sales === false || b.sales === 'false' || b.sales === 0 ? 0 : null;
  let correction = str(b.correction, 1000), receiveNo = null, saleName = null;
  if (id) {
    const row = (await (await pool()).request().input('Id', sql.Int, id).query(
      `SELECT ComplaintNo, ReceivedDate, CustomerID, CategoryCode, Description, QNNo, ReceiveNo, SaleName, IsSalesCaused, Correction, RootCause
       FROM dbo.Kpi_Complaint WHERE ComplaintID = @Id`)).recordset[0];
    if (!row) bad('ไม่พบข้อร้องเรียน');
    /* แก้เรื่องของลูกค้าที่ตัวเองไม่ได้ดูแลไม่ได้ (ตรวจลูกค้าเดิมของเรื่อง ไม่ใช่แค่รหัสที่ส่งมา) */
    await assertMine(req, t(row.CustomerID));
    /* ช่องที่หน้าจอไม่ได้ส่ง : คงค่าเดิม (proc UPDATE ทุกช่อง) */
    receiveNo = 'rn' in b ? str(b.rn, 30) : t(row.ReceiveNo) || null; saleName = t(row.SaleName) || null;
    if (salesCaused == null && row.IsSalesCaused != null) salesCaused = row.IsSalesCaused ? 1 : 0;
    if (!('correction' in b)) correction = t(row.Correction) || null;
    if (!('cause' in b)) cause = t(row.RootCause) || null;
    received = received || row.ReceivedDate;
    cid = cid || t(row.CustomerID);
    category = category || t(row.CategoryCode);
    text = text || t(row.Description);
    no = no || t(row.ComplaintNo) || null;
    qn = qn || t(row.QNNo) || null;
  }
  if (!received) bad('กรุณาใส่วันที่');
  if (!cid) bad('กรุณาระบุลูกค้า');
  if (!category) bad('กรุณาเลือกหมวด');
  if (!text) bad('กรุณาระบุเรื่อง');
  await assertMine(req, cid);
  if (status === 'CLOSED' && !cause) bad('ปิดข้อร้องเรียนต้องระบุสาเหตุ');
  await (await pool()).request()
    .input('ComplaintID', sql.Int, id)
    .input('ReceivedDate', sql.Date, received)
    .input('CustomerID', sql.NVarChar(20), cid)
    .input('CategoryCode', sql.VarChar(20), category)
    .input('Description', sql.NVarChar(1000), text)
    .input('ComplaintNo', sql.NVarChar(30), no)
    .input('QNNo', sql.NVarChar(30), qn)
    .input('ReceiveNo', sql.NVarChar(30), receiveNo)
    .input('SaleName', sql.NVarChar(100), saleName)
    .input('IsSalesCaused', sql.Bit, salesCaused)
    .input('Correction', sql.NVarChar(1000), correction)
    .input('Status', sql.VarChar(10), status)
    .input('RootCause', sql.NVarChar(1000), cause)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Kpi_SaveComplaint');
  /* มูลค่างานของข้อร้องเรียน (ข้อมูลประกอบ KPI 2.2 นับเป็นเรื่อง) : Database/Kpi_SalesCal.sql */
  if (id && jobValue !== undefined) {
    await (await pool()).request().input('ComplaintID', sql.Int, id)
      .input('JobValue', sql.Decimal(18, 2), jobValue)
      .input('User', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Kpi_SetComplaintValue');
  }
  res.json({ ok: true });
}));

router.get('/agents', wrap(async (req, res) => {
  const q = await (await pool()).request().input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
    SELECT TOP (300) l.LinkID, AgentNo = a.CustomerNo, AgentName = a.AccountName, a.PartyType,
           EndUserNo = u.CustomerNo, EndUserName = u.AccountName, l.NotifyVia,
           StartDate = CONVERT(CHAR(10), l.StartDate, 23), l.Remark
    FROM dbo.Cus_AgentLink l
    JOIN dbo.Cus_Party a ON a.PartyID = l.AgentID
    JOIN dbo.Cus_Party u ON u.PartyID = l.EndUserID
    WHERE l.EndDate IS NULL AND (${mine('u.CustomerNo')} OR ${mine('a.CustomerNo')})
    ORDER BY a.AccountName, u.AccountName`);
  res.json({
    rows: q.recordset.map(r => ({
      id: n(r.LinkID), agentNo: t(r.AgentNo), agent: t(r.AgentName), agentType: t(r.PartyType),
      userNo: t(r.EndUserNo), user: t(r.EndUserName), via: t(r.NotifyVia), start: d(r.StartDate), remark: t(r.Remark) || '',
    })),
  });
}));
router.post('/agents', wrap(async (req, res) => {
  const b = req.body || {};
  const via = str(b.via, 10) || 'AGENT';
  /* id = แก้ช่องทางแจ้ง / หมายเหตุของความสัมพันธ์ที่ยังใช้งาน */
  if (b.id != null && b.id !== '') {
    const id = num(b.id, 'ความสัมพันธ์', 1);
    const own = (await (await pool()).request().input('Id', sql.Int, id).query(
      'SELECT u.CustomerNo FROM dbo.Cus_AgentLink l JOIN dbo.Cus_Party u ON u.PartyID = l.EndUserID WHERE l.LinkID = @Id')).recordset[0];
    if (!own) bad('ไม่พบความสัมพันธ์');
    await assertMine(req, t(own.CustomerNo));
    await (await pool()).request().input('LinkID', sql.Int, id).input('NotifyVia', sql.VarChar(10), via)
      .input('Remark', sql.NVarChar(300), str(b.remark, 300)).input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Cus_UpdateAgentLink');
    return res.json({ ok: true, id });
  }
  await assertMine(req, str(b.userNo, 20));
  await (await pool()).request()
    .input('AgentNo', sql.VarChar(20), str(b.agentNo, 20) || bad('กรุณาระบุนายหน้า'))
    .input('EndUserNo', sql.VarChar(20), str(b.userNo, 20) || bad('กรุณาระบุลูกค้าปลายทาง'))
    .input('NotifyVia', sql.VarChar(10), via)
    .input('Remark', sql.NVarChar(300), str(b.remark, 300))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_SaveAgentLink');
  res.json({ ok: true });
}));
router.post('/agent-end', wrap(async (req, res) => {
  const id = num(req.body && req.body.id, 'ความสัมพันธ์', 1);
  if (id == null) bad('ไม่พบความสัมพันธ์');
  const own = (await (await pool()).request().input('Id', sql.Int, id).query(
    'SELECT u.CustomerNo FROM dbo.Cus_AgentLink l JOIN dbo.Cus_Party u ON u.PartyID = l.EndUserID WHERE l.LinkID = @Id')).recordset[0];
  await assertMine(req, own && own.CustomerNo);
  await (await pool()).request()
    .input('LinkID', sql.Int, id)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Cus_EndAgentLink');
  res.json({ ok: true });
}));
}

module.exports = { mount };
