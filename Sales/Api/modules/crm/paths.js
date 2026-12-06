/* เส้นทางอ่านเพิ่มของ /api/crm ให้ตรงกับระบบ CRM ต้นทาง
   ที่อยู่เดิม (/overview /my-work /customers /customer /contracts /timeline /quality /commission /agents /kpi) ไม่เปลี่ยน
   ระบบขายไม่มีแคมเปญอีเมล คู่แข่ง การประชุม SLA เอกสารแนบ นัดหมาย อาณาเขต หรือข้อตกลงความลับ */
const { sql, pool } = require('../../db');
const { wrap } = require('../../routes/util');
const { onlyAll } = require('./scope');

const NONE = 'ระบบขายไม่มีทะเบียนนี้';
const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? 0 : Number(v);
const day = v => v == null ? null : String(v).slice(0, 10);

function miss(res) { res.status(404).json({ ok: false, error: 'ไม่พบรายการ' }); }
function blank(note) { return wrap(async (req, res) => { res.json({ ok: true, rows: [], note: note || NONE }); }); }
function keyOf(req, name) {
  const raw = req.params[name || 'id'];
  const id = Array.isArray(raw) ? raw.map(String).join('/') : String(raw || '');
  try { return decodeURIComponent(id); } catch (_) { return id; }
}
function healthOf(openAr, overAr, late, limit, quotes) {
  let score = 100;
  if (overAr > 0) score -= 30;
  if (limit != null && openAr > limit) score -= 25;
  if (late > 0) score -= Math.min(20, late);
  if (quotes > 5) score -= 10;
  score = Math.max(0, score);
  const segment = quotes === 0 && openAr === 0 && late === 0 ? 'ยังเงียบ' : score < 60 ? 'ต้องดูแล' : quotes > 0 ? 'มีงานเปิด' : 'ใช้งาน';
  return { score, segment };
}

const PARTY_HEALTH = `
  SELECT TOP (200) p.CustomerNo, p.AccountName, p.PartyType, p.CreditLimit,
         Quotes = ISNULL(g.n, 0),
         OpenAr = ISNULL(ar.OpenAmt, 0), OverAr = ISNULL(ar.OverAmt, 0), Late = ISNULL(rc.Late, 0)
  FROM dbo.Cus_Party p
  LEFT JOIN (SELECT CustomerID, n = COUNT(*) FROM dbo.Qt_Quotation WHERE QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO') GROUP BY CustomerID) g ON g.CustomerID = p.CustomerNo
  LEFT JOIN (
    SELECT CustomerID,
           OpenAmt = SUM(CASE WHEN TaxInvoiceNo IS NULL THEN ISNULL(UnitPrice, 0) ELSE 0 END),
           OverAmt = SUM(CASE WHEN TaxInvoiceNo IS NULL AND DATEDIFF(DAY, InvoiceDate, CAST(GETDATE() AS DATE)) > 30 THEN ISNULL(UnitPrice, 0) ELSE 0 END)
    FROM dbo.St_ItemTrack WHERE NULLIF(LTRIM(RTRIM(InvoiceNo)), N'') IS NOT NULL GROUP BY CustomerID
  ) ar ON ar.CustomerID = p.CustomerNo
  LEFT JOIN (
    SELECT e.CustomerID, Late = COUNT(*)
    FROM dbo.Rc_RecallTask k JOIN dbo.Rc_Equipment e ON e.EquipmentID = k.EquipmentID
    WHERE k.RecallStatus IN ('OPEN','OVERDUE') AND k.DueDate < CAST(GETDATE() AS DATE) GROUP BY e.CustomerID
  ) rc ON rc.CustomerID = p.CustomerNo`;

/* ทุกเส้นทางในไฟล์นี้อ่านข้อมูลทุกลูกค้า : เปิดเฉพาะผู้ที่เห็นทั้งหมด (ผู้จัดการ บัญชี ผู้ดูแลระบบ) Sale ใช้หน้าจอของ crm.js ที่จำกัดตามลูกค้าของตัวเอง */
module.exports = function mount(appRouter) {
  const router = { get: (p, ...h) => appRouter.get(p, onlyAll, ...h) };
  router.get(['/', '/dashboard'], wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SET NOCOUNT ON;
      SELECT Customers = (SELECT COUNT(*) FROM dbo.Cus_Party),
             OpenQuotes = (SELECT COUNT(*) FROM dbo.Qt_Quotation WHERE QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO')),
             OpenDeals = (SELECT COUNT(*) FROM dbo.v_Crm_Pipeline WHERE IsClosed = 0),
             DueRecall = (SELECT COUNT(*) FROM dbo.Rc_RecallTask WHERE RecallStatus IN ('OPEN','OVERDUE'));
    `);
    const r = q.recordset[0];
    res.json({ ok: true, customers: n(r.Customers), openQuotes: n(r.OpenQuotes), openDeals: n(r.OpenDeals), dueRecall: n(r.DueRecall) });
  }));

  router.get('/screen-index', wrap(async (req, res) => { res.json({ ok: true, rows: SCREEN }); }));
  router.get('/screen-index/api', wrap(async (req, res) => { res.json({ ok: true, rows: SCREEN }); }));

  router.get(['/customers/api/:id', '/customers/:id/360', '/customers/:id'], wrap(async (req, res) => {
    const cid = keyOf(req);
    const q = await (await pool()).request().input('C', sql.NVarChar(20), cid).query(`
      SET NOCOUNT ON;
      SELECT p.CustomerNo, p.AccountName, p.Phone, p.Email, p.PartyType, p.CreditDays, p.CreditLimit, g1.SaleName
      FROM dbo.Cus_Party p LEFT JOIN dbo.Kpi_SalesPerson g1 ON g1.SaleID = p.SaleID WHERE p.CustomerNo = @C;
      SELECT TOP (20) QNNo, QuotationType, QStatus, QuoPrice FROM dbo.Qt_Quotation WHERE CustomerID = @C ORDER BY InquiryDate DESC;
    `);
    const p = q.recordset && q.recordsets[0][0];
    if (!p) return miss(res);
    res.json({
      ok: true, cid: t(p.CustomerNo), name: t(p.AccountName), phone: t(p.Phone), email: t(p.Email), type: t(p.PartyType),
      days: p.CreditDays == null ? null : n(p.CreditDays), limit: p.CreditLimit == null ? null : n(p.CreditLimit), sale: t(p.SaleName),
      quotes: q.recordsets[1].map(r => ({ no: t(r.QNNo), type: t(r.QuotationType), st: t(r.QStatus), amount: n(r.QuoPrice) })),
    });
  }));

  router.get('/contacts', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (400) c.ContactID, c.ContactName, c.Position, c.Phone, c.Email, p.CustomerNo, p.AccountName
      FROM dbo.Cus_Contact c JOIN dbo.Cus_Party p ON p.PartyID = c.PartyID
      WHERE c.IsActive = 1 ORDER BY p.AccountName, c.ContactName`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ id: n(r.ContactID), name: t(r.ContactName), position: t(r.Position), phone: t(r.Phone), email: t(r.Email), cid: t(r.CustomerNo), cust: t(r.AccountName) })) });
  }));
  router.get('/contacts/api/:id', wrap(async (req, res) => {
    const q = await (await pool()).request().input('Id', sql.Int, n(req.params.id)).query(`
      SELECT c.ContactID, c.ContactName, c.Position, c.Phone, c.Email, p.CustomerNo, p.AccountName
      FROM dbo.Cus_Contact c JOIN dbo.Cus_Party p ON p.PartyID = c.PartyID WHERE c.ContactID = @Id`);
    const r = q.recordset[0];
    if (!r) return miss(res);
    res.json({ ok: true, id: n(r.ContactID), name: t(r.ContactName), position: t(r.Position), phone: t(r.Phone), email: t(r.Email), cid: t(r.CustomerNo), cust: t(r.AccountName) });
  }));

  router.get('/activities', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (200) g.LogID, D = CONVERT(CHAR(10), g.ContactDate, 23), g.QNNo, g.Channel, g.ResultCode, g.Note, g.CreatedBy, q.CustomerID, q.CustomerName
      FROM dbo.Qt_FollowUpLog g JOIN dbo.Qt_Quotation q ON q.QNNo = g.QNNo ORDER BY g.LogID DESC`);
    res.json({ ok: true, rows: q.recordset.map(mapFollow) });
  }));
  router.get('/activities/api/:activityId', wrap(async (req, res) => {
    const q = await (await pool()).request().input('Id', sql.Int, n(req.params.activityId)).query(`
      SELECT g.LogID, D = CONVERT(CHAR(10), g.ContactDate, 23), g.QNNo, g.Channel, g.ResultCode, g.Note, g.CreatedBy, q.CustomerID, q.CustomerName
      FROM dbo.Qt_FollowUpLog g JOIN dbo.Qt_Quotation q ON q.QNNo = g.QNNo WHERE g.LogID = @Id`);
    const r = q.recordset[0];
    if (!r) return miss(res);
    res.json({ ok: true, ...mapFollow(r) });
  }));

  router.get('/tasks', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (200) q.QNNo, q.CustomerName, q.QStatus, Due = CONVERT(CHAR(10), q.DueDate, 23), q.ControlBy, q.QuoPrice
      FROM dbo.Qt_Quotation q WHERE q.QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO') ORDER BY q.DueDate, q.QNNo`);
    res.json({ ok: true, rows: q.recordset.map(mapTask) });
  }));
  router.get(['/tasks/api/{*taskId}', '/dashboard/tasks/{*id}'], wrap(async (req, res) => {
    const no = keyOf(req, req.params.taskId ? 'taskId' : 'id');
    const q = await (await pool()).request().input('No', sql.NVarChar(30), no).query(`
      SELECT q.QNNo, q.CustomerName, q.QStatus, Due = CONVERT(CHAR(10), q.DueDate, 23), q.ControlBy, q.QuoPrice
      FROM dbo.Qt_Quotation q WHERE q.QNNo = @No`);
    const r = q.recordset[0];
    if (!r) return miss(res);
    res.json({ ok: true, ...mapTask(r) });
  }));

  router.get('/leads', wrap(async (req, res) => { res.json({ ok: true, rows: (await deals()).filter(x => x.stage === 'LEAD' || x.stage === 'QUALIFIED') }); }));
  router.get(['/leads/api/:leadId', '/leads/:leadId'], wrap(async (req, res) => {
    const row = (await deals()).find(x => String(x.id) === String(req.params.leadId) && (x.stage === 'LEAD' || x.stage === 'QUALIFIED'));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get(['/opportunities', '/opportunities/api', '/sales-pipeline'], wrap(async (req, res) => {
    const rows = await deals();
    const stages = {};
    rows.forEach(x => { const s = stages[x.stage] || { stage: x.stage, text: x.stageText, n: 0, amount: 0 }; s.n++; s.amount = Math.round((s.amount + x.value) * 100) / 100; stages[x.stage] = s; });
    res.json({ ok: true, rows, stages: Object.values(stages) });
  }));
  router.get(['/opportunities/api/:opportunityId', '/opportunities/:opportunityId'], wrap(async (req, res) => {
    const row = (await deals()).find(x => String(x.id) === String(req.params.opportunityId));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/contracts/api/:contractId', wrap(async (req, res) => {
    const q = await (await pool()).request().input('Id', sql.Int, n(req.params.contractId)).query(`
      SELECT c.ContractId, c.CustomerNo, p.AccountName, c.Title, StartDate = CONVERT(CHAR(10), c.StartDate, 23),
             EndDate = CONVERT(CHAR(10), c.EndDate, 23), c.Amount, c.IsActive
      FROM dbo.Cus_ServiceContract c LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = c.CustomerNo WHERE c.ContractId = @Id`);
    const r = q.recordset[0];
    if (!r) return miss(res);
    res.json({ ok: true, id: n(r.ContractId), cid: t(r.CustomerNo), name: t(r.AccountName), title: t(r.Title), start: day(r.StartDate), end: day(r.EndDate), amount: n(r.Amount), active: !!r.IsActive });
  }));

  router.get(['/kpi-dashboard', '/sales-report'], wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT BizGroup, n = COUNT(*), amt = SUM(OpenValue) FROM dbo.v_Kpi_Pipeline GROUP BY BizGroup;
      SELECT Stage, StageText = MIN(StageText), n = COUNT(*), amt = SUM(ExpectedValue) FROM dbo.v_Crm_Pipeline GROUP BY Stage, SortNo ORDER BY SortNo;`);
    res.json({
      ok: true,
      groups: q.recordsets[0].map(r => ({ group: t(r.BizGroup), n: n(r.n), amount: Math.round(n(r.amt) * 100) / 100 })),
      funnel: q.recordsets[1].map(r => ({ stage: t(r.Stage), text: t(r.StageText), n: n(r.n), amount: Math.round(n(r.amt) * 100) / 100 })),
    });
  }));
  router.get(['/kpi-dashboard/api/rows', '/sales-report/api/rows'], wrap(async (req, res) => {
    const q = await (await pool()).request().query(`SELECT Stage, StageText = MIN(StageText), n = COUNT(*), amt = SUM(ExpectedValue) FROM dbo.v_Crm_Pipeline GROUP BY Stage, SortNo ORDER BY SortNo`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ id: t(r.Stage), stage: t(r.Stage), text: t(r.StageText), n: n(r.n), amount: Math.round(n(r.amt) * 100) / 100 })) });
  }));
  router.get(['/kpi-dashboard/api/rows/:rowId', '/sales-report/api/rows/:factId'], wrap(async (req, res) => {
    const id = req.params.rowId || req.params.factId;
    const q = await (await pool()).request().input('S', sql.NVarChar(30), id).query(`
      SELECT Stage, StageText = MIN(StageText), n = COUNT(*), amt = SUM(ExpectedValue) FROM dbo.v_Crm_Pipeline WHERE Stage = @S GROUP BY Stage`);
    const r = q.recordset[0];
    if (!r) return miss(res);
    res.json({ ok: true, id: t(r.Stage), stage: t(r.Stage), text: t(r.StageText), n: n(r.n), amount: Math.round(n(r.amt) * 100) / 100 });
  }));
  router.get('/sales-report/api/funnel', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`SELECT Stage, StageText = MIN(StageText), n = COUNT(*), amt = SUM(ExpectedValue) FROM dbo.v_Crm_Pipeline GROUP BY Stage, SortNo ORDER BY SortNo`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ stage: t(r.Stage), text: t(r.StageText), n: n(r.n), amount: Math.round(n(r.amt) * 100) / 100 })) });
  }));

  router.get('/sales-forecast', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT ForecastMonth, n = COUNT(DISTINCT QNNo), amt = SUM(ForecastValue) FROM dbo.v_Qt_Forecast GROUP BY ForecastMonth ORDER BY ForecastMonth`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ month: t(r.ForecastMonth), n: n(r.n), amount: Math.round(n(r.amt) * 100) / 100 })) });
  }));
  router.get('/sales-forecast/api/month', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT ForecastMonth, n = COUNT(DISTINCT QNNo), amt = SUM(ForecastValue) FROM dbo.v_Qt_Forecast GROUP BY ForecastMonth ORDER BY ForecastMonth`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ id: t(r.ForecastMonth), month: t(r.ForecastMonth), n: n(r.n), amount: Math.round(n(r.amt) * 100) / 100 })) });
  }));
  router.get('/sales-forecast/api/month/:id', wrap(async (req, res) => {
    const q = await (await pool()).request().input('M', sql.VarChar(7), req.params.id).query(`
      SELECT ForecastMonth, n = COUNT(DISTINCT QNNo), amt = SUM(ForecastValue) FROM dbo.v_Qt_Forecast WHERE ForecastMonth = @M GROUP BY ForecastMonth`);
    const r = q.recordset[0];
    if (!r) return miss(res);
    res.json({ ok: true, month: t(r.ForecastMonth), n: n(r.n), amount: Math.round(n(r.amt) * 100) / 100 });
  }));

  router.get('/sales-commission', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (200) c.CommID, a.CustomerNo, a.AccountName, c.DocNo, D = CONVERT(CHAR(10), c.DocDate, 23), c.CommAmount, c.Status
      FROM dbo.Cus_Commission c JOIN dbo.Cus_Party a ON a.PartyID = c.AgentID ORDER BY c.CommID DESC`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ id: n(r.CommID), agent: t(r.AccountName), cid: t(r.CustomerNo), doc: t(r.DocNo), date: day(r.D), amount: n(r.CommAmount), status: t(r.Status) })) });
  }));
  router.get('/sales-commission/api/record', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (200) c.CommID, a.AccountName, c.DocNo, c.CommAmount, c.Status
      FROM dbo.Cus_Commission c JOIN dbo.Cus_Party a ON a.PartyID = c.AgentID ORDER BY c.CommID DESC`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ id: n(r.CommID), agent: t(r.AccountName), doc: t(r.DocNo), amount: n(r.CommAmount), status: t(r.Status) })) });
  }));
  router.get('/sales-commission/api/record/:id', wrap(async (req, res) => {
    const q = await (await pool()).request().input('Id', sql.Int, n(req.params.id)).query(`
      SELECT c.CommID, a.AccountName, c.DocNo, c.CommAmount, c.Status FROM dbo.Cus_Commission c JOIN dbo.Cus_Party a ON a.PartyID = c.AgentID WHERE c.CommID = @Id`);
    const r = q.recordset[0];
    if (!r) return miss(res);
    res.json({ ok: true, id: n(r.CommID), agent: t(r.AccountName), doc: t(r.DocNo), amount: n(r.CommAmount), status: t(r.Status) });
  }));

  router.get(['/satisfaction', '/satisfaction/api/responses', '/satisfaction/api/surveys', '/post-service-review', '/post-service-review/api'], wrap(async (req, res) => { res.json({ ok: true, rows: await surveys() }); }));
  router.get(['/satisfaction/api/responses/:id', '/satisfaction/api/surveys/:id', '/post-service-review/api/:id', '/post-service-review/:id'], wrap(async (req, res) => {
    const row = (await surveys()).find(x => String(x.id) === String(req.params.id));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get(['/customer-complaint-link', '/customer-complaint-link/api'], wrap(async (req, res) => { res.json({ ok: true, rows: await complaints() }); }));
  router.get('/customer-complaint-link/api/:id', wrap(async (req, res) => {
    const row = (await complaints()).find(x => String(x.id) === String(req.params.id));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/referral-partnership', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (300) l.LinkID, Agent = a.AccountName, AgentNo = a.CustomerNo, UserName = u.AccountName, UserNo = u.CustomerNo, l.NotifyVia
      FROM dbo.Cus_AgentLink l
      JOIN dbo.Cus_Party a ON a.PartyID = l.AgentID JOIN dbo.Cus_Party u ON u.PartyID = l.EndUserID
      WHERE l.EndDate IS NULL ORDER BY a.AccountName`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ id: n(r.LinkID), agent: t(r.Agent), agentNo: t(r.AgentNo), user: t(r.UserName), userNo: t(r.UserNo), via: t(r.NotifyVia) })) });
  }));
  router.get('/referral-partnership/api/partner/:id', wrap(async (req, res) => {
    const q = await (await pool()).request().input('Id', sql.Int, n(req.params.id)).query(`
      SELECT l.LinkID, Agent = a.AccountName, UserName = u.AccountName, l.NotifyVia FROM dbo.Cus_AgentLink l
      JOIN dbo.Cus_Party a ON a.PartyID = l.AgentID JOIN dbo.Cus_Party u ON u.PartyID = l.EndUserID WHERE l.LinkID = @Id`);
    const r = q.recordset[0];
    if (!r) return miss(res);
    res.json({ ok: true, id: n(r.LinkID), agent: t(r.Agent), user: t(r.UserName), via: t(r.NotifyVia) });
  }));

  router.get(['/calibration-due-reminder', '/calibration-due-reminder/api', '/calibration-due-reminder/api/export-selection'], wrap(async (req, res) => { res.json({ ok: true, rows: await dueEquip() }); }));
  router.get('/calibration-due-reminder/api/:id', wrap(async (req, res) => {
    const row = (await dueEquip()).find(x => x.calid === req.params.id);
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get(['/customer-instruments', '/customer-instruments/api', '/customer-instruments/api/export-selection'], wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (400) e.EquipmentID, e.CalID, e.CustomerID, e.EndUserName, e.Description, e.Model, e.SerialNo, e.IsActive
      FROM dbo.Rc_Equipment e ORDER BY e.CalID`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ id: n(r.EquipmentID), calid: t(r.CalID), cid: t(r.CustomerID), name: t(r.EndUserName), desc: t(r.Description), model: t(r.Model), sn: t(r.SerialNo), active: !!r.IsActive })) });
  }));
  router.get('/customer-instruments/:id/history', wrap(async (req, res) => {
    const id = n(req.params.id);
    const q = await (await pool()).request().input('Id', sql.Int, id).query(`
      SET NOCOUNT ON;
      SELECT e.EquipmentID, e.CalID, e.Description FROM dbo.Rc_Equipment e WHERE e.EquipmentID = @Id;
      SELECT TOP (40) Due = CONVERT(CHAR(10), l.DueDate, 23), l.RecallStatus, l.Description
      FROM dbo.v_Rc_RecallList l JOIN dbo.Rc_Equipment e ON e.CalID = l.CalID WHERE e.EquipmentID = @Id ORDER BY l.DueDate DESC;
      SELECT TOP (40) d.DeliveryID, d.CertNo, D = CONVERT(CHAR(10), d.SentDate, 23), d.Channel
      FROM dbo.St_CertDelivery d JOIN dbo.Rc_Equipment e ON e.CalID = d.CalID WHERE e.EquipmentID = @Id ORDER BY d.DeliveryID DESC;`);
    if (!q.recordsets[0][0]) return miss(res);
    const e = q.recordsets[0][0];
    res.json({
      ok: true, id: n(e.EquipmentID), calid: t(e.CalID), desc: t(e.Description),
      recalls: q.recordsets[1].map(r => ({ due: day(r.Due), st: t(r.RecallStatus), desc: t(r.Description) })),
      certs: q.recordsets[2].map(r => ({ id: n(r.DeliveryID), cert: t(r.CertNo), date: day(r.D), channel: t(r.Channel) })),
    });
  }));
  router.get('/customer-instruments/api/:id', wrap(async (req, res) => {
    const q = await (await pool()).request().input('Id', sql.Int, n(req.params.id)).query(`
      SELECT e.EquipmentID, e.CalID, e.CustomerID, e.Description, e.Model FROM dbo.Rc_Equipment e WHERE e.EquipmentID = @Id`);
    const r = q.recordset[0];
    if (!r) return miss(res);
    res.json({ ok: true, id: n(r.EquipmentID), calid: t(r.CalID), cid: t(r.CustomerID), desc: t(r.Description), model: t(r.Model) });
  }));

  router.get(['/certificate-delivery-log', '/certificate-delivery-log/api', '/certificate-delivery-log/api/export-selection'], wrap(async (req, res) => { res.json({ ok: true, rows: await certs() }); }));
  router.get('/certificate-delivery-log/api/:id', wrap(async (req, res) => {
    const row = (await certs()).find(x => String(x.id) === String(req.params.id));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get(['/customer-health-score', '/customer-health-score/api/health', '/customer-health-score/api/risk'], wrap(async (req, res) => { res.json({ ok: true, rows: await healthRows() }); }));
  router.get(['/customer-health-score/api/health/:id', '/customer-health-score/api/risk/:id'], wrap(async (req, res) => {
    const row = (await healthRows()).find(x => x.cid === req.params.id);
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get('/customer-segmentation', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`SELECT PartyType, n = COUNT(*) FROM dbo.Cus_Party GROUP BY PartyType ORDER BY PartyType`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ type: t(r.PartyType), n: n(r.n) })) });
  }));

  router.get(['/owner-transfer', '/owner-transfer/api/history'], wrap(async (req, res) => { res.json({ ok: true, rows: await transfers() }); }));
  router.get('/owner-transfer/api/workload', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT sp.SaleName, n = COUNT(*) FROM dbo.Cus_Party p JOIN dbo.Kpi_SalesPerson sp ON sp.SaleID = p.SaleID GROUP BY sp.SaleName ORDER BY n DESC`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ sale: t(r.SaleName), n: n(r.n) })) });
  }));
  router.get('/owner-transfer/api/customers', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (200) p.CustomerNo, p.AccountName, sp.SaleName FROM dbo.Cus_Party p LEFT JOIN dbo.Kpi_SalesPerson sp ON sp.SaleID = p.SaleID ORDER BY p.AccountName`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ cid: t(r.CustomerNo), name: t(r.AccountName), sale: t(r.SaleName) })) });
  }));

  router.get(['/quote-approval', '/quote-approval/api/sales-quotations'], wrap(async (req, res) => { res.json({ ok: true, rows: await approvals() }); }));
  router.get('/quote-approval/api/sales-quotation/{*id}', wrap(async (req, res) => {
    const id = keyOf(req);
    const row = (await approvals()).find(x => x.no === id || String(x.id) === id);
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get('/quote-approval/api/:id', wrap(async (req, res) => {
    const id = keyOf(req);
    const row = (await approvals()).find(x => String(x.id) === id || x.no === id);
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get(['/contract-review/api/link-options', '/scope-check/api/link-options'], wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (40) QNNo, CustomerName, QStatus FROM dbo.Qt_Quotation
      WHERE QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO') ORDER BY InquiryDate DESC`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ no: t(r.QNNo), cust: t(r.CustomerName), st: t(r.QStatus) })) });
  }));
  router.get(['/contract-review', '/scope-check'], wrap(async (req, res) => { res.json({ ok: true, rows: await reviews() }); }));
  router.get(['/contract-review/api/:id', '/scope-check/api/:id'], wrap(async (req, res) => {
    const row = (await reviews()).find(x => String(x.id) === String(req.params.id));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get('/quote-contract-discrepancy/api/link-options', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (40) QNNo, CustomerName, QStatus FROM dbo.Qt_Quotation
      WHERE QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO','PO_RECEIVED') ORDER BY InquiryDate DESC`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ no: t(r.QNNo), cust: t(r.CustomerName), st: t(r.QStatus) })) });
  }));
  router.get('/quote-contract-discrepancy', wrap(async (req, res) => { res.json({ ok: true, rows: await gaps() }); }));
  router.get('/quote-contract-discrepancy/api/:id', wrap(async (req, res) => {
    const row = (await gaps()).find(x => String(x.id) === String(req.params.id));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/invoicing/api/billing-options', wrap(async (req, res) => {
    const rows = await invoices(true);
    const seen = new Map();
    rows.forEach(r => { if (r.cid && !seen.has(r.cid)) seen.set(r.cid, { cid: r.cid, cust: r.cust, open: 0 }); const x = seen.get(r.cid); if (x) x.open = Math.round((x.open + r.open) * 100) / 100; });
    res.json({ ok: true, rows: [...seen.values()] });
  }));
  router.get('/invoicing/api/orders-for-customer', wrap(async (req, res) => {
    const cid = t(req.query.cid);
    const q = await (await pool()).request().input('C', sql.NVarChar(20), cid).query(`
      SELECT TOP (40) QNNo, CustomerName, QStatus, QuoPrice FROM dbo.Qt_Quotation
      WHERE @C IS NULL OR CustomerID = @C ORDER BY InquiryDate DESC`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ no: t(r.QNNo), cust: t(r.CustomerName), st: t(r.QStatus), amount: n(r.QuoPrice) })) });
  }));
  router.get('/collection/api/invoices/:invoiceId/followups', blank('ระบบขายไม่มีบันทึกการติดตามหนี้แยกจากใบแจ้งหนี้'));
  router.get(['/invoicing', '/collection'], wrap(async (req, res) => { res.json({ ok: true, rows: await invoices(req.path.endsWith('collection')) }); }));
  router.get('/invoicing/api/:invoiceId', wrap(async (req, res) => {
    const row = (await invoices(false)).find(x => x.no === req.params.invoiceId);
    if (!row) return miss(res);
    res.json({ ok: true, ...row, print: '/account/#inv=' + encodeURIComponent(row.no) });
  }));
  router.get(['/invoicing/api/:invoiceId/print.pdf', '/invoicing/api/:invoiceId/tax-invoice.pdf'], wrap(async (req, res) => {
    const row = (await invoices(false)).find(x => x.no === req.params.invoiceId);
    if (!row) return miss(res);
    res.json({ ok: true, no: row.no, print: '/account/#inv=' + encodeURIComponent(row.no) });
  }));

  router.get(['/product-catalog', '/product-catalog/api', '/product-catalog/api/export-selection'], wrap(async (req, res) => {
    const q = await (await pool()).request().query(`SELECT TOP (200) p.ProductId, p.Sku, p.ProductName, p.ListPrice, p.Active FROM dbo.Pd_Product p ORDER BY p.Sku`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ id: n(r.ProductId), sku: t(r.Sku), name: t(r.ProductName), price: n(r.ListPrice), active: !!r.Active })) });
  }));
  router.get('/product-catalog/api/:id', wrap(async (req, res) => {
    const q = await (await pool()).request().input('Id', sql.Int, n(req.params.id)).query(`SELECT ProductId, Sku, ProductName, ListPrice FROM dbo.Pd_Product WHERE ProductId = @Id`);
    const r = q.recordset[0];
    if (!r) return miss(res);
    res.json({ ok: true, id: n(r.ProductId), sku: t(r.Sku), name: t(r.ProductName), price: n(r.ListPrice) });
  }));
  router.get('/price-quote-comparison', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (80) QNNo, CustomerName, Model, Description, NetPrice, Result FROM dbo.v_Qt_PriceHistory ORDER BY QuoDate DESC, QNNo`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ no: t(r.QNNo), cust: t(r.CustomerName), model: t(r.Model), desc: t(r.Description), price: n(r.NetPrice), result: t(r.Result) })) });
  }));

  router.get('/customer-request-clarification', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (200) p.CustomerNo, p.AccountName, i.ReqCode, i.LabelTH, r.Note
      FROM dbo.Cus_Request r
      JOIN dbo.Cus_Party p ON p.PartyID = r.PartyID
      JOIN dbo.Cus_RequestItem i ON i.ReqCode = r.ReqCode
      WHERE r.Mode = 'Y' AND r.UnitID IS NULL ORDER BY p.AccountName, i.SortNo`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ cid: t(r.CustomerNo), cust: t(r.AccountName), code: t(r.ReqCode), label: t(r.LabelTH), note: t(r.Note) || '' })) });
  }));

  router.get('/contracts/api', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (200) c.ContractId, c.CustomerNo, p.AccountName, c.Title, c.Amount, c.IsActive
      FROM dbo.Cus_ServiceContract c LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = c.CustomerNo ORDER BY c.ContractId DESC`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ id: n(r.ContractId), cid: t(r.CustomerNo), name: t(r.AccountName), title: t(r.Title), amount: n(r.Amount), active: !!r.IsActive })) });
  }));
  router.get('/invoicing/api', wrap(async (req, res) => { res.json({ ok: true, rows: await invoices(false) }); }));
  router.get(['/contract-review/api', '/scope-check/api'], wrap(async (req, res) => { res.json({ ok: true, rows: await reviews() }); }));
  router.get('/quote-approval/api', wrap(async (req, res) => { res.json({ ok: true, rows: await approvals() }); }));
  router.get('/referral-partnership/api/partner', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (300) l.LinkID, Agent = a.AccountName, UserName = u.AccountName FROM dbo.Cus_AgentLink l
      JOIN dbo.Cus_Party a ON a.PartyID = l.AgentID JOIN dbo.Cus_Party u ON u.PartyID = l.EndUserID
      WHERE l.EndDate IS NULL ORDER BY a.AccountName`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ id: n(r.LinkID), agent: t(r.Agent), user: t(r.UserName) })) });
  }));
  router.get('/customers/api/:id/activities', wrap(async (req, res) => {
    const cid = req.params.id;
    const q = await (await pool()).request().input('C', sql.NVarChar(20), cid).query(`
      SET NOCOUNT ON;
      SELECT 1 AS x FROM dbo.Cus_Party WHERE CustomerNo = @C;
      SELECT TOP (100) g.LogID, D = CONVERT(CHAR(10), g.ContactDate, 23), g.QNNo, g.Channel, g.ResultCode, g.Note, g.CreatedBy, q.CustomerID, q.CustomerName
      FROM dbo.Qt_FollowUpLog g JOIN dbo.Qt_Quotation q ON q.QNNo = g.QNNo WHERE q.CustomerID = @C ORDER BY g.LogID DESC`);
    if (!q.recordsets[0][0]) return miss(res);
    res.json({ ok: true, rows: q.recordsets[1].map(mapFollow) });
  }));
  router.get('/customers/api/:id/service-requirements', wrap(async (req, res) => {
    const q = await (await pool()).request().input('C', sql.NVarChar(20), req.params.id).query(`
      SET NOCOUNT ON;
      SELECT p.CustomerNo FROM dbo.Cus_Party p WHERE p.CustomerNo = @C;
      SELECT r.ReqID, i.ReqCode, i.LabelTH, r.Note FROM dbo.Cus_Request r
      JOIN dbo.Cus_Party p ON p.PartyID = r.PartyID JOIN dbo.Cus_RequestItem i ON i.ReqCode = r.ReqCode
      WHERE p.CustomerNo = @C AND r.Mode = 'Y' AND r.UnitID IS NULL ORDER BY i.SortNo`);
    if (!q.recordsets[0][0]) return miss(res);
    res.json({ ok: true, rows: q.recordsets[1].map(r => ({ id: n(r.ReqID), code: t(r.ReqCode), label: t(r.LabelTH), note: t(r.Note) || '' })) });
  }));
  router.get('/customer-request-clarification/api/link-options', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`SELECT TOP (40) CustomerNo, AccountName FROM dbo.Cus_Party WHERE IsActive = 1 ORDER BY AccountName`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ cid: t(r.CustomerNo), name: t(r.AccountName) })) });
  }));
  router.get('/customer-request-clarification/api/:id', wrap(async (req, res) => {
    const q = await (await pool()).request().input('Id', sql.Int, n(req.params.id)).query(`
      SELECT r.ReqID, p.CustomerNo, p.AccountName, i.ReqCode, i.LabelTH, r.Note FROM dbo.Cus_Request r
      JOIN dbo.Cus_Party p ON p.PartyID = r.PartyID JOIN dbo.Cus_RequestItem i ON i.ReqCode = r.ReqCode WHERE r.ReqID = @Id`);
    const r = q.recordset[0];
    if (!r) return miss(res);
    res.json({ ok: true, id: n(r.ReqID), cid: t(r.CustomerNo), cust: t(r.AccountName), code: t(r.ReqCode), label: t(r.LabelTH), note: t(r.Note) || '' });
  }));
  router.get('/price-quote-comparison/api/optimization', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (80) QNNo, CustomerName, Model, NetPrice, Result FROM dbo.v_Qt_PriceHistory ORDER BY QuoDate DESC, QNNo`);
    res.json({ ok: true, rows: q.recordset.map(r => ({ no: t(r.QNNo), cust: t(r.CustomerName), model: t(r.Model), price: n(r.NetPrice), result: t(r.Result) })) });
  }));
  router.get('/price-quote-comparison/api/quote/{*id}', wrap(async (req, res) => {
    const id = keyOf(req);
    const q = await (await pool()).request().input('No', sql.NVarChar(30), id).query(`
      SELECT TOP (20) QNNo, CustomerName, Model, Description, NetPrice, Result FROM dbo.v_Qt_PriceHistory WHERE QNNo = @No`);
    if (!q.recordset.length) return miss(res);
    res.json({ ok: true, no: id, rows: q.recordset.map(r => ({ model: t(r.Model), desc: t(r.Description), price: n(r.NetPrice), result: t(r.Result), cust: t(r.CustomerName) })) });
  }));
  router.get('/collection/api/followups/:followupId', wrap(async (req, res) => miss(res)));
  router.get('/customers/:customerId/followers/me', wrap(async (req, res) => miss(res)));

  ['/email-campaign', '/competitors-market', '/confidentiality-agreement', '/sales-meeting-log', '/sla-monitor',
    '/inventory-delivery', '/delivery-shipment', '/technical-communication', '/change-request', '/customer-documents',
    '/reminder-notes', '/notifications-activity', '/appointments', '/territory-management', '/flow-iso17025',
    '/customers/:customerId/followers'].forEach(p => router.get(p, blank()));
  ['/email-campaign/api/campaign/:id', '/competitors-market/api/competitor/:id', '/sales-meeting-log/api/meeting/:id',
    '/sla-monitor/api/ticket/:id', '/change-request/api/:id', '/customer-documents/api/:id', '/territory-management/api/:id',
    '/flow-iso17025/api/:id', '/appointments/api/:appointmentId',
    '/confidentiality-agreement/api/:id', '/reminder-notes/api/:noteId', '/notifications-activity/api/:notificationId',
    '/technical-communication/api/:id', '/inventory-delivery/api/product/:id', '/inventory-delivery/api/delivery/:id',
    '/delivery-packages/api/:packageRef', '/competitors-market/api/price/:id', '/competitors-market/api/opportunity/:id',
    '/email-campaign/api/consent/:customerId'].forEach(p => router.get(p, wrap(async (req, res) => miss(res))));
};

function mapFollow(r) {
  return { id: n(r.LogID), date: day(r.D), no: t(r.QNNo), channel: t(r.Channel), result: t(r.ResultCode), note: t(r.Note) || '', by: t(r.CreatedBy), cid: t(r.CustomerID), cust: t(r.CustomerName) };
}
function mapTask(r) {
  return { id: t(r.QNNo), no: t(r.QNNo), cust: t(r.CustomerName), st: t(r.QStatus), due: day(r.Due), sale: t(r.ControlBy), amount: n(r.QuoPrice) };
}
async function deals() {
  const q = await (await pool()).request().query(`
    SELECT TOP (300) p.OppID, p.Title, p.CustomerID, p.ProspectName, p.Stage, p.StageText, p.ExpectedValue, p.Probability, p.Owner, p.QNNo, p.IsClosed
    FROM dbo.v_Crm_Pipeline p ORDER BY p.SortNo, p.OppID DESC`);
  return q.recordset.map(r => ({
    id: n(r.OppID), title: t(r.Title), cid: t(r.CustomerID), name: t(r.ProspectName), stage: t(r.Stage), stageText: t(r.StageText),
    value: n(r.ExpectedValue), prob: n(r.Probability), owner: t(r.Owner), qn: t(r.QNNo), closed: !!r.IsClosed,
  }));
}
async function surveys() {
  const q = await (await pool()).request().query(`
    SELECT TOP (100) SurveyID, D = CONVERT(CHAR(10), SurveyDate, 23), CustomerID, QNNo, ScoreOverall, Comment FROM dbo.Kpi_CsatSurvey ORDER BY SurveyID DESC`);
  return q.recordset.map(r => ({ id: n(r.SurveyID), date: day(r.D), cid: t(r.CustomerID), no: t(r.QNNo), score: n(r.ScoreOverall), comment: t(r.Comment) || '' }));
}
async function complaints() {
  const q = await (await pool()).request().query(`
    SELECT TOP (100) c.ComplaintID, c.ComplaintNo, D = CONVERT(CHAR(10), c.ReceivedDate, 23), c.CustomerID, g.CategoryText, c.Status, c.Description
    FROM dbo.Kpi_Complaint c JOIN dbo.Kpi_ComplaintCategory g ON g.CategoryCode = c.CategoryCode ORDER BY c.ComplaintID DESC`);
  return q.recordset.map(r => ({ id: n(r.ComplaintID), no: t(r.ComplaintNo), date: day(r.D), cid: t(r.CustomerID), category: t(r.CategoryText), status: t(r.Status), text: t(r.Description) }));
}
async function dueEquip() {
  const q = await (await pool()).request().query(`
    SELECT TOP (200) l.CalID, l.CustomerID, l.EndUserName, l.Description, Due = CONVERT(CHAR(10), l.DueDate, 23), l.RecallStatus
    FROM dbo.v_Rc_RecallList l WHERE l.RecallStatus IN ('OPEN','OVERDUE') ORDER BY l.DueDate`);
  return q.recordset.map(r => ({ calid: t(r.CalID), cid: t(r.CustomerID), name: t(r.EndUserName), desc: t(r.Description), due: day(r.Due), st: t(r.RecallStatus) }));
}
async function certs() {
  const q = await (await pool()).request().query(`
    SELECT TOP (200) DeliveryID, CalID, CertNo, CustomerID, D = CONVERT(CHAR(10), SentDate, 23), Channel, Recipient, IsVoid
    FROM dbo.St_CertDelivery ORDER BY DeliveryID DESC`);
  return q.recordset.map(r => ({ id: n(r.DeliveryID), calid: t(r.CalID), cert: t(r.CertNo), cid: t(r.CustomerID), date: day(r.D), channel: t(r.Channel), to: t(r.Recipient), void: !!r.IsVoid }));
}
async function healthRows() {
  const q = await (await pool()).request().query(PARTY_HEALTH + ' ORDER BY p.AccountName');
  return q.recordset.map(r => {
    const openAr = Math.round(n(r.OpenAr) * 100) / 100;
    const overAr = Math.round(n(r.OverAr) * 100) / 100;
    const h = healthOf(openAr, overAr, n(r.Late), r.CreditLimit == null ? null : n(r.CreditLimit), n(r.Quotes));
    return { cid: t(r.CustomerNo), name: t(r.AccountName), type: t(r.PartyType), openAr, overAr, late: n(r.Late), ...h };
  });
}
async function transfers() {
  const q = await (await pool()).request().query(`
    SELECT TOP (100) t.TransferID, D = CONVERT(CHAR(10), t.EffectiveDate, 23), t.ReasonCode, t.PartyCount, t.Note,
           FromName = f.SaleName, ToName = s.SaleName
    FROM dbo.Cus_SaleTransfer t
    LEFT JOIN dbo.Kpi_SalesPerson f ON f.SaleID = t.FromSaleID
    LEFT JOIN dbo.Kpi_SalesPerson s ON s.SaleID = t.ToSaleID
    ORDER BY t.TransferID DESC`);
  return q.recordset.map(r => ({ id: n(r.TransferID), date: day(r.D), reason: t(r.ReasonCode), n: n(r.PartyCount), note: t(r.Note) || '', from: t(r.FromName), to: t(r.ToName) }));
}
async function approvals() {
  const q = await (await pool()).request().query(`
    SELECT TOP (200) a.ApprovalId, a.QNNo, a.Status, a.GPPct, a.MinGPPct, q.CustomerName, q.QuoPrice
    FROM dbo.Qt_QuoteApproval a JOIN dbo.Qt_Quotation q ON q.QNNo = a.QNNo ORDER BY a.ApprovalId DESC`);
  return q.recordset.map(r => ({ id: n(r.ApprovalId), no: t(r.QNNo), st: t(r.Status), gp: r.GPPct == null ? null : n(r.GPPct), minGp: n(r.MinGPPct), cust: t(r.CustomerName), amount: n(r.QuoPrice) }));
}
async function reviews() {
  const q = await (await pool()).request().query(`
    SELECT TOP (200) r.ReviewID, r.QNNo, r.Attempt, r.Result, D = CONVERT(CHAR(10), r.ReviewDate, 23), r.ReviewedBy, r.InScope, q.CustomerName
    FROM dbo.Qt_ContractReview r JOIN dbo.Qt_Quotation q ON q.QNNo = r.QNNo ORDER BY r.ReviewID DESC`);
  return q.recordset.map(r => ({ id: n(r.ReviewID), no: t(r.QNNo), attempt: n(r.Attempt), result: t(r.Result), date: day(r.D), by: t(r.ReviewedBy), inScope: !!r.InScope, cust: t(r.CustomerName) }));
}
async function gaps() {
  const q = await (await pool()).request().query(`
    SELECT TOP (200) d.DiscrepancyID, d.QNNo, D = CONVERT(CHAR(10), d.FoundDate, 23), d.Details, d.Status, q.CustomerName
    FROM dbo.Qt_Discrepancy d JOIN dbo.Qt_Quotation q ON q.QNNo = d.QNNo ORDER BY d.DiscrepancyID DESC`);
  return q.recordset.map(r => ({ id: n(r.DiscrepancyID), no: t(r.QNNo), date: day(r.D), text: t(r.Details), st: t(r.Status), cust: t(r.CustomerName) }));
}
async function invoices(openOnly) {
  const q = await (await pool()).request().query(`
    SELECT TOP (200) InvoiceNo, CustomerID = MIN(CustomerID), CustomerName = MIN(CustomerName),
           D = CONVERT(CHAR(10), MIN(InvoiceDate), 23), Amount = SUM(ISNULL(UnitPrice, 0)),
           OpenAmt = SUM(CASE WHEN TaxInvoiceNo IS NULL THEN ISNULL(UnitPrice, 0) ELSE 0 END)
    FROM dbo.St_ItemTrack
    WHERE NULLIF(LTRIM(RTRIM(InvoiceNo)), N'') IS NOT NULL
    GROUP BY InvoiceNo ORDER BY MIN(InvoiceDate) DESC`);
  return q.recordset
    .map(r => ({ no: t(r.InvoiceNo), cid: t(r.CustomerID), cust: t(r.CustomerName), date: day(r.D), amount: Math.round(n(r.Amount) * 100) / 100, open: Math.round(n(r.OpenAmt) * 100) / 100 }))
    .filter(r => !openOnly || r.open > 0);
}

const SCREEN = [
  '/', '/dashboard', '/customers', '/contacts', '/activities', '/tasks', '/leads', '/opportunities', '/sales-pipeline',
  '/my-work', '/contracts', '/kpi-dashboard', '/sales-report', '/sales-forecast', '/sales-commission',
  '/satisfaction', '/customer-complaint-link', '/post-service-review', '/referral-partnership',
  '/calibration-due-reminder', '/customer-instruments', '/certificate-delivery-log', '/customer-health-score',
  '/customer-segmentation', '/owner-transfer', '/quote-approval', '/contract-review', '/scope-check',
  '/quote-contract-discrepancy', '/invoicing', '/collection', '/product-catalog', '/price-quote-comparison',
  '/customer-request-clarification', '/timeline', '/quality',
];
