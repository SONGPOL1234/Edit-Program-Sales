/* ใบซ่อมของระบบขาย : ใบเสนอราคาชนิด Repair อ่านจากวิว v_Qt_RepairJob (Database/Repair_Workflow.sql)
   ขั้นงาน RECV รับเครื่อง · CHECK ตรวจเช็ค · QUOTE รอลูกค้าอนุมัติ · FIX กำลังซ่อม · PART รออะไหล่ / อยู่ที่ผู้รับเหมา
           DONE ซ่อมเสร็จ · BACK ส่งคืน · BILL วางบิล
   ไม่มีการบันทึก = NONE ยังไม่รับเครื่อง ยกเว้นใบที่ออก Invoice ครบ = BILL และใบที่แพ้งาน / ยกเลิก = CANCEL
   ขอบเขต : Sale เห็นเฉพาะใบของลูกค้าตัวเอง หรือที่ตัวเองเป็น Control By / ผู้แนะนำ (modules/crm/scope.js) */
const { sql, pool } = require('../../db');
const { userOf, str, num, date, bad } = require('../../routes/util');
const { scopeOf, MY_CUST, SK } = require('../crm/scope');

const STAGES = ['RECV', 'CHECK', 'QUOTE', 'FIX', 'PART', 'DONE', 'BACK', 'BILL'];
const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? 0 : Number(v);
const d = v => v == null ? null : (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);
const m2 = v => Math.round(n(v) * 100) / 100;
const has = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k);

/* เงื่อนไขขอบเขตบนวิว (alias j) */
const SCOPE = `(@Me IS NULL OR j.CustomerID IN ${MY_CUST} OR ${SK('j.ControlBy')} = @Me OR ${SK('j.ReferSaleName')} = @Me)`;

async function request(req) {
  return (await pool()).request().input('Me', sql.NVarChar(100), scopeOf(req).me);
}

const SELECT = `
  SELECT j.QNNo, j.CustomerID, j.CustomerName, j.QStatus, s.StatusText, j.Subject, j.QuoPrice, j.ControlBy,
         Due = CONVERT(CHAR(10), j.DueDate, 23), j.PONo, Inq = CONVERT(CHAR(10), j.InquiryDate, 23),
         j.Stage, j.RecStage, j.IsOpen, j.Approved, j.Note, j.Tech, j.UpdatedBy, UpdatedAt = CONVERT(CHAR(19), j.UpdatedAt, 120),
         j.StageDays, j.StageLimit, j.IsLate, j.ReturnLate, ReturnDue = CONVERT(CHAR(10), j.ReturnDue, 23),
         Received = CONVERT(CHAR(10), j.ReceivedDate, 23), Back = CONVERT(CHAR(10), j.BackDate, 23), j.TatDays,
         j.SerialNo, j.CalID, j.Model, j.SendCost, j.PartCost, j.ActualCost, j.HasActual, j.ActualGP,
         OnSite = CONVERT(CHAR(10), j.OnSiteDate, 23), OnArea = j.OnSiteArea,
         j.RepeatOf, RepeatBack = CONVERT(CHAR(10), j.RepeatBack, 23)
  FROM dbo.v_Qt_RepairJob j
  JOIN dbo.Qt_Status s ON s.QStatus = j.QStatus
  WHERE ${SCOPE}`;

function mapRow(r) {
  const onSite = d(r.OnSite);
  const onArea = t(r.OnArea);
  return {
    no: t(r.QNNo), cid: t(r.CustomerID), cust: t(r.CustomerName), st: t(r.QStatus), stText: t(r.StatusText),
    subject: t(r.Subject), amount: n(r.QuoPrice), sale: t(r.ControlBy), due: d(r.Due), po: t(r.PONo), inq: d(r.Inq),
    shop: t(r.Stage) || 'NONE', recorded: !!r.RecStage, open: !!r.IsOpen, approved: !!r.Approved,
    shopNote: t(r.Note), shopBy: t(r.UpdatedBy), shopAt: t(r.UpdatedAt), tech: t(r.Tech),
    stageDays: r.StageDays == null ? null : n(r.StageDays), stageLimit: r.StageLimit == null ? null : n(r.StageLimit),
    late: !!r.IsLate, returnDue: d(r.ReturnDue), returnLate: !!r.ReturnLate,
    received: d(r.Received), back: d(r.Back), tat: r.TatDays == null ? null : n(r.TatDays),
    serial: t(r.SerialNo), calid: t(r.CalID), model: t(r.Model),
    sendCost: m2(r.SendCost), partCost: m2(r.PartCost), actualCost: m2(r.ActualCost), hasActual: !!r.HasActual, actualGP: m2(r.ActualGP),
    repeatOf: t(r.RepeatOf), repeatBack: d(r.RepeatBack),
    onsite: onSite || onArea ? { date: onSite || '', area: onArea || '' } : null,
  };
}

async function query(req, where, no) {
  const rq = await request(req);
  if (no) rq.input('No', sql.NVarChar(30), no);
  const q = await rq.query(`SET NOCOUNT ON; ${SELECT}${where} ORDER BY j.InquiryDate DESC, j.QNNo DESC;`);
  return q.recordset.map(mapRow);
}

function snapshot(req) { return query(req, ''); }
function one(req, no) { return query(req, ' AND j.QNNo = @No', no).then(rows => rows[0] || null); }

async function setting() {
  const r = (await (await pool()).request().query('SELECT TOP 1 * FROM dbo.Qt_RepairSetting')).recordset[0] || {};
  return {
    RECV: n(r.RecvDays), CHECK: n(r.CheckDays), QUOTE: n(r.QuoteDays), FIX: n(r.FixDays), PART: n(r.PartDays),
    DONE: n(r.DoneDays), BACK: n(r.BillDays), warranty: n(r.WarrantyDays),
  };
}

/* บันทึกขั้นงาน  body { no, stage, note, tech?, serial?, calid?, model?, returnDue? }
   ส่ง tech มา = เปลี่ยนช่าง  ส่งช่องเครื่องช่องใดมา = เปลี่ยนข้อมูลเครื่องทั้งชุด */
async function setStage(req) {
  const b = req.body || {};
  const no = str(b.no, 30) || bad('กรุณาระบุเลข QN');
  const stage = str(b.stage, 10);
  if (!STAGES.includes(stage)) bad('สถานะงานซ่อมไม่ถูกต้อง');
  const dev = ['serial', 'calid', 'model', 'returnDue'].some(k => has(b, k));
  const q = (await pool()).request()
    .input('QNNo', sql.NVarChar(30), no)
    .input('Stage', sql.VarChar(10), stage)
    .input('Note', sql.NVarChar(400), str(b.note, 400))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .input('SetTech', sql.Bit, has(b, 'tech') ? 1 : 0)
    .input('Tech', sql.NVarChar(100), str(b.tech, 100))
    .input('SetDevice', sql.Bit, dev ? 1 : 0)
    .input('SerialNo', sql.NVarChar(60), str(b.serial, 60))
    .input('CalID', sql.NVarChar(30), str(b.calid, 30))
    .input('Model', sql.NVarChar(120), str(b.model, 120))
    .input('ReturnDue', sql.Date, date(b.returnDue, 'วันนัดส่งคืน'));
  await q.execute('dbo.sp_Qt_SetRepairStage');
}

async function stageLogs(req) {
  const q = await (await request(req)).query(`
    SET NOCOUNT ON;
    SELECT TOP (1000) l.LogId, l.QNNo, j.CustomerName, l.Stage, l.Note, l.Tech, l.UpdatedBy,
           At = CONVERT(CHAR(19), l.UpdatedAt, 120)
    FROM dbo.Qt_RepairStageLog l
    JOIN dbo.v_Qt_RepairJob j ON j.QNNo = l.QNNo
    WHERE ${SCOPE}
    ORDER BY l.LogId DESC;`);
  return q.recordset.map(r => ({
    id: r.LogId, no: t(r.QNNo), cust: t(r.CustomerName), shop: t(r.Stage),
    note: t(r.Note) || '', tech: t(r.Tech) || '', by: t(r.UpdatedBy) || '', at: t(r.At),
  }));
}

async function sends(req) {
  const q = await (await request(req)).query(`
    SET NOCOUNT ON;
    SELECT s.SendId, s.QNNo, j.CustomerName, s.SupplierCode, p.SupplierName,
           Sent = CONVERT(CHAR(10), s.SentDate, 23), s.Status, s.Note, s.Cost,
           Rec = CONVERT(CHAR(10), s.ReceivedDate, 23),
           Days = DATEDIFF(DAY, s.SentDate, ISNULL(s.ReceivedDate, CAST(GETDATE() AS DATE)))
    FROM dbo.Qt_RepairSend s
    JOIN dbo.v_Qt_RepairJob j ON j.QNNo = s.QNNo
    JOIN dbo.Pd_Supplier p ON p.SupplierCode = s.SupplierCode
    WHERE ${SCOPE}
    ORDER BY s.SendId DESC;`);
  return q.recordset.map(r => ({
    id: r.SendId, no: t(r.QNNo), cust: t(r.CustomerName), supplier: t(r.SupplierCode), supplierName: t(r.SupplierName),
    sent: d(r.Sent), st: t(r.Status), note: t(r.Note) || '', received: d(r.Rec), days: n(r.Days),
    cost: r.Cost == null ? null : m2(r.Cost),
  }));
}

async function saveSend(req) {
  const b = req.body || {};
  const no = str(b.no, 30) || bad('กรุณาระบุเลข QN');
  const supplier = str(b.supplier, 10) || bad('กรุณาเลือกผู้ขาย');
  const out = await (await pool()).request()
    .input('QNNo', sql.NVarChar(30), no)
    .input('SupplierCode', sql.VarChar(10), supplier)
    .input('SentDate', sql.Date, date(b.date, 'วันที่ส่ง'))
    .input('Note', sql.NVarChar(400), str(b.note, 400))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .input('Cost', sql.Decimal(18, 2), num(b.cost, 'ค่าซ่อม', 0))
    .output('SendId', sql.Int)
    .execute('dbo.sp_Qt_SaveRepairSend');
  return out.output.SendId;
}

/* body { id, status, note?, cost? }  ส่ง cost มา = บันทึกค่าซ่อม (ค่าว่าง = ล้าง) */
async function setSend(req) {
  const b = req.body || {};
  const id = Number(b.id);
  const status = str(b.status, 10);
  if (!id) bad('ไม่พบงานที่ส่งผู้รับเหมา');
  if (!status) bad('กรุณาเลือกสถานะ');
  await (await pool()).request()
    .input('SendId', sql.Int, id)
    .input('Status', sql.VarChar(10), status)
    .input('Note', sql.NVarChar(400), str(b.note, 400))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .input('SetCost', sql.Bit, has(b, 'cost') ? 1 : 0)
    .input('Cost', sql.Decimal(18, 2), num(b.cost, 'ค่าซ่อม', 0))
    .execute('dbo.sp_Qt_SetRepairSend');
}

/* อะไหล่และค่าผู้รับเหมาของใบ (ตรวจขอบเขตผ่าน one) */
async function costs(req, no) {
  const job = await one(req, no);
  if (!job) return null;
  const q = await (await pool()).request().input('No', sql.NVarChar(30), no).query(`
    SET NOCOUNT ON;
    SELECT PartId, Description, Qty, UnitCost, CreatedBy, At = CONVERT(CHAR(10), CreatedAt, 23)
    FROM dbo.Qt_RepairPart WHERE QNNo = @No ORDER BY PartId;`);
  return {
    job,
    parts: q.recordset.map(r => ({ id: r.PartId, desc: t(r.Description), qty: n(r.Qty), unit: m2(r.UnitCost), amount: m2(n(r.Qty) * n(r.UnitCost)), by: t(r.CreatedBy), at: d(r.At) })),
    sends: (await sends(req)).filter(s => s.no === no),
  };
}
async function savePart(req) {
  const b = req.body || {};
  const out = await (await pool()).request()
    .input('QNNo', sql.NVarChar(30), str(b.no, 30) || bad('กรุณาระบุเลข QN'))
    .input('Description', sql.NVarChar(200), str(b.desc, 200))
    .input('Qty', sql.Decimal(12, 2), num(b.qty, 'จำนวน', 0))
    .input('UnitCost', sql.Decimal(18, 2), num(b.unit, 'ราคาต่อหน่วย'))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .output('PartId', sql.Int)
    .execute('dbo.sp_Qt_SaveRepairPart');
  return out.output.PartId;
}
async function deletePart(req) {
  const id = Number(req.body && req.body.id) || bad('ไม่พบรายการอะไหล่');
  await (await pool()).request().input('PartId', sql.Int, id).execute('dbo.sp_Qt_DeleteRepairPart');
}

/* รายงานเวลาซ่อม : ใบที่ส่งคืนแล้วใน 12 เดือน รายเดือน (ตามวันส่งคืน) และรายช่าง */
async function report(req) {
  const q = await (await request(req)).query(`
    SET NOCOUNT ON;
    DECLARE @from DATE = DATEADD(MONTH, -11, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1));
    SELECT Month = CONVERT(CHAR(7), j.BackDate, 23), n = COUNT(*), AvgTat = AVG(CAST(j.TatDays AS DECIMAL(9,1))),
           MaxTat = MAX(j.TatDays), Repeat = SUM(CASE WHEN j.RepeatOf IS NOT NULL THEN 1 ELSE 0 END),
           Sales = SUM(j.QuoPrice), Cost = SUM(CASE WHEN j.HasActual = 1 THEN j.ActualCost ELSE 0 END)
    FROM dbo.v_Qt_RepairJob j
    WHERE ${SCOPE} AND j.BackDate >= @from AND j.TatDays IS NOT NULL
    GROUP BY CONVERT(CHAR(7), j.BackDate, 23) ORDER BY Month;
    SELECT Tech = ISNULL(j.Tech, N'(ไม่ระบุ)'),
           Done = SUM(CASE WHEN j.BackDate >= @from AND j.TatDays IS NOT NULL THEN 1 ELSE 0 END),
           AvgTat = AVG(CASE WHEN j.BackDate >= @from THEN CAST(j.TatDays AS DECIMAL(9,1)) END),
           OpenN = SUM(CASE WHEN j.IsOpen = 1 AND j.RecStage IS NOT NULL THEN 1 ELSE 0 END),
           LateN = SUM(CASE WHEN j.IsOpen = 1 AND j.IsLate = 1 THEN 1 ELSE 0 END),
           Repeat = SUM(CASE WHEN j.BackDate >= @from AND j.RepeatOf IS NOT NULL THEN 1 ELSE 0 END)
    FROM dbo.v_Qt_RepairJob j
    WHERE ${SCOPE} AND j.RecStage IS NOT NULL
    GROUP BY ISNULL(j.Tech, N'(ไม่ระบุ)') ORDER BY Done DESC, Tech;`);
  const r1 = v => v == null ? null : Math.round(Number(v) * 10) / 10;
  return {
    months: q.recordsets[0].map(r => ({ month: t(r.Month), n: n(r.n), avgTat: r1(r.AvgTat), maxTat: n(r.MaxTat), repeat: n(r.Repeat), sales: m2(r.Sales), cost: m2(r.Cost) })),
    techs: q.recordsets[1].map(r => ({ tech: t(r.Tech), done: n(r.Done), avgTat: r1(r.AvgTat), open: n(r.OpenN), late: n(r.LateN), repeat: n(r.Repeat) })),
  };
}

module.exports = { STAGES, snapshot, one, setting, setStage, mapRow, stageLogs, sends, saveSend, setSend, costs, savePart, deletePart, report };
