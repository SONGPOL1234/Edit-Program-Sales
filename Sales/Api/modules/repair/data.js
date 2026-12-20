/* ใบซ่อมของระบบขาย : ใบเสนอราคาชนิด Repair อ่านจากวิว v_Qt_RepairJob (Database/Repair_Workflow.sql)
   ขั้นงาน RECV รับเครื่อง · CHECK ตรวจเช็ค · QUOTE รอลูกค้าอนุมัติ · FIX กำลังซ่อม · PART รออะไหล่ / อยู่ที่ผู้รับเหมา
           DONE ซ่อมเสร็จ · BACK ส่งคืน · BILL วางบิล
   ไม่มีการบันทึก = NONE ยังไม่รับเครื่อง ยกเว้นใบที่ออก Invoice ครบ = BILL และใบที่แพ้งาน / ยกเลิก = CANCEL
   ขอบเขต : Sale เห็นเฉพาะใบของลูกค้าตัวเอง หรือที่ตัวเองเป็น Control By / ผู้แนะนำ (routes/scope.js) */
const fs = require('fs');
const path = require('path');
const { sql, pool } = require('../../db');
const { userOf, str, num, date, bad, inTran } = require('../../routes/util');
const { scopeOf, MY_CUST, SK, Forbidden } = require('../../routes/scope');

const STAGES = ['RECV', 'CHECK', 'QUOTE', 'FIX', 'PART', 'DONE', 'BACK', 'BILL'];
const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? 0 : Number(v);
const d = v => v == null ? null : (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);
const m2 = v => Math.round(n(v) * 100) / 100;
const has = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k);

/* เงื่อนไขขอบเขตบนวิว (alias j) */
const SCOPE = `(@Me IS NULL OR j.CustomerID IN ${MY_CUST} OR ${SK('j.ControlBy')} = @Me OR ${SK('j.ReferSaleName')} = @Me)`;

/* ช่างที่ไม่มีบทบาทอื่น เห็นเฉพาะใบที่ชื่อช่างตรงกับชื่อตัวเอง */
function techOnly(req) {
  const roles = (req.user && req.user.roles) || [];
  const broad = ['STAFF', 'ADMIN', 'ACCOUNT', 'SALE', 'SALES_MGR', 'GM', 'MD'];
  return roles.includes('TECH') && !roles.some(r => broad.includes(r));
}
async function request(req) {
  const tech = techOnly(req) ? userOf(req) : null;
  return (await pool()).request()
    .input('Me', sql.NVarChar(100), scopeOf(req).me)
    .input('TechMe', sql.NVarChar(100), tech);
}

/* ก่อนบันทึกทุกครั้ง : ใบต้องอยู่ในขอบเขตของผู้ใช้ (Sale = ลูกค้าตัวเอง)
   ช่างที่ไม่มีบทบาทอื่น บันทึกได้เฉพาะใบที่ตัวเองเป็นช่าง หรือใบที่ยังไม่มีช่าง (รับงานใหม่) */
async function assertJob(req, no) {
  if (!no) bad('กรุณาระบุเลข QN');
  const q = await (await request(req)).input('No', sql.NVarChar(30), no).query(`
    SET NOCOUNT ON;
    SELECT j.Tech,
           InScope = CASE WHEN ${SCOPE} AND (@TechMe IS NULL OR j.Tech IS NULL OR ${SK('j.Tech')} = ${SK('@TechMe')}) THEN 1 ELSE 0 END
    FROM dbo.v_Qt_RepairJob j WHERE j.QNNo = @No;`);
  const r = q.recordset[0];
  if (!r) bad('ไม่พบใบซ่อม');
  if (!r.InScope) throw new Forbidden(techOnly(req) ? 'ใบนี้เป็นงานของช่างคนอื่น' : 'ใบนี้ไม่ได้อยู่ในความดูแลของคุณ');
  return { tech: t(r.Tech) };
}
async function noOf(table, key, id) {
  const q = await (await pool()).request().input('Id', sql.Int, id)
    .query(`SELECT QNNo FROM dbo.${table} WHERE ${key} = @Id`);
  return q.recordset[0] ? t(q.recordset[0].QNNo) : null;
}
const sendJob = id => noOf('Qt_RepairSend', 'SendId', id);
const partJob = id => noOf('Qt_RepairPart', 'PartId', id);

const SELECT = `
  SELECT j.QNNo, j.CustomerID, j.CustomerName, j.QStatus, s.StatusText, j.Subject, j.QuoPrice, j.ControlBy,
         Due = CONVERT(CHAR(10), j.DueDate, 23), j.PONo, Inq = CONVERT(CHAR(10), j.InquiryDate, 23),
         j.Stage, j.RecStage, j.IsOpen, j.Approved, j.Note, j.Tech, j.UpdatedBy, UpdatedAt = CONVERT(CHAR(19), j.UpdatedAt, 120),
         j.StageDays, j.StageLimit, j.IsLate, j.ReturnLate, ReturnDue = CONVERT(CHAR(10), j.ReturnDue, 23),
         Received = CONVERT(CHAR(10), j.ReceivedDate, 23), Back = CONVERT(CHAR(10), j.BackDate, 23), j.TatDays,
         j.SerialNo, j.CalID, j.Model, j.SendCost, j.PartCost, j.LaborCost, j.LaborHours, j.ActualCost, j.HasActual, j.ActualGP,
         OnSite = CONVERT(CHAR(10), j.OnSiteDate, 23), OnArea = j.OnSiteArea,
         j.RepeatOf, RepeatBack = CONVERT(CHAR(10), j.RepeatBack, 23), j.OpenSend,
         j.Symptom, j.Accessories, j.ConditionNote, j.PhotoNote, j.PhotoFile, j.SenderName, j.SignFile,
         j.FoundNote, j.WarrantyMode, j.WarrantyReason, j.QuoteKind, j.CalQuote, j.StorageMonths, j.StorageCharge,
         StorageBilledInv = (SELECT g.StorageBilledInv FROM dbo.Qt_RepairStage g WHERE g.QNNo = j.QNNo)
  FROM dbo.v_Qt_RepairJob j
  JOIN dbo.Qt_Status s ON s.QStatus = j.QStatus
  WHERE ${SCOPE} AND (@TechMe IS NULL OR ${SK('j.Tech')} = ${SK('@TechMe')})`;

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
    sendCost: m2(r.SendCost), partCost: m2(r.PartCost), laborCost: m2(r.LaborCost), hours: r.LaborHours == null ? null : n(r.LaborHours),
    actualCost: m2(r.ActualCost), hasActual: !!r.HasActual, actualGP: m2(r.ActualGP),
    repeatOf: t(r.RepeatOf), repeatBack: d(r.RepeatBack), openSend: !!r.OpenSend,
    symptom: t(r.Symptom), accessories: t(r.Accessories), condition: t(r.ConditionNote), photoNote: t(r.PhotoNote),
    photo: t(r.PhotoFile), sender: t(r.SenderName), sign: t(r.SignFile), found: t(r.FoundNote),
    warranty: t(r.WarrantyMode), warrantyReason: t(r.WarrantyReason), quoteKind: t(r.QuoteKind), calQuote: t(r.CalQuote),
    storageMonths: n(r.StorageMonths), storageCharge: m2(r.StorageCharge), storageBilledInv: t(r.StorageBilledInv),
    onsite: onSite || onArea ? { date: onSite || '', area: onArea || '' } : null,
  };
}

async function query(req, where, no) {
  const rq = await request(req);
  if (no) rq.input('No', sql.NVarChar(30), no);
  const q = await rq.query(`SET NOCOUNT ON; ${SELECT}${where} ORDER BY j.InquiryDate DESC, j.QNNo DESC;`);
  return q.recordset.map(mapRow);
}

/* ใบที่ปิดแล้วเก่ากว่า 18 เดือนไม่ส่งในรายการรวม เปิดใบเดี่ยวด้วยเลขยังได้ */
function snapshot(req) {
  return query(req, ` AND (j.IsOpen = 1
    OR j.BackDate >= DATEADD(MONTH, -18, CAST(GETDATE() AS DATE))
    OR (j.BackDate IS NULL AND j.InquiryDate >= DATEADD(MONTH, -18, CAST(GETDATE() AS DATE))))`);
}
function one(req, no) { return query(req, ' AND j.QNNo = @No', no).then(rows => rows[0] || null); }

async function setting() {
  const r = (await (await pool()).request().query('SELECT TOP 1 * FROM dbo.Qt_RepairSetting')).recordset[0] || {};
  return {
    RECV: n(r.RecvDays), CHECK: n(r.CheckDays), QUOTE: n(r.QuoteDays), FIX: n(r.FixDays), PART: n(r.PartDays),
    DONE: n(r.DoneDays), BACK: n(r.BillDays), warranty: n(r.WarrantyDays),
    laborRate: n(r.LaborRate), storageFee: n(r.StorageFee),
  };
}
/* ตั้งค่างานซ่อม (ผู้จัดการ) body { RECV, CHECK, QUOTE, FIX, PART, DONE, BACK, warranty, laborRate, storageFee, reason } */
async function saveSetting(req) {
  const b = req.body || {};
  const day = (k, name, max = 365) => { const v = num(b[k], name, 0, max); if (v == null || !Number.isInteger(v)) bad(name + ' ต้องเป็นจำนวนวันเต็ม'); return v; };
  await (await pool()).request()
    .input('RecvDays', sql.Int, day('RECV', 'เกณฑ์รับเครื่อง'))
    .input('CheckDays', sql.Int, day('CHECK', 'เกณฑ์ตรวจเช็ค'))
    .input('QuoteDays', sql.Int, day('QUOTE', 'เกณฑ์รออนุมัติ'))
    .input('FixDays', sql.Int, day('FIX', 'เกณฑ์กำลังซ่อม'))
    .input('PartDays', sql.Int, day('PART', 'เกณฑ์รออะไหล่'))
    .input('DoneDays', sql.Int, day('DONE', 'เกณฑ์ซ่อมเสร็จ'))
    .input('BillDays', sql.Int, day('BACK', 'เกณฑ์วางบิล'))
    .input('WarrantyDays', sql.Int, day('warranty', 'ระยะประกันซ่อมซ้ำ', 3650))
    .input('LaborRate', sql.Decimal(18, 2), num(b.laborRate, 'ค่าแรงต่อชั่วโมง', 0) ?? bad('กรุณาใส่ค่าแรงต่อชั่วโมง'))
    .input('StorageFee', sql.Decimal(18, 2), num(b.storageFee, 'ค่าฝากต่อ 30 วัน', 0) ?? bad('กรุณาใส่ค่าฝากต่อ 30 วัน'))
    .input('Reason', sql.NVarChar(400), str(b.reason, 400))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_SaveRepairSetting');
}

/* บันทึกขั้นงาน  body { no, stage, note, tech?, serial?, calid?, model?, returnDue? }
   ส่ง tech มา = เปลี่ยนช่าง  ส่งช่องเครื่องช่องใดมา = เปลี่ยนข้อมูลเครื่องทั้งชุด */
async function setStage(req) {
  const b = req.body || {};
  const no = str(b.no, 30) || bad('กรุณาระบุเลข QN');
  const stage = str(b.stage, 10);
  if (!STAGES.includes(stage)) bad('สถานะงานซ่อมไม่ถูกต้อง');
  await assertJob(req, no);
  if (techOnly(req) && has(b, 'tech') && str(b.tech, 100) !== userOf(req)) throw new Forbidden('ช่างตั้งชื่อช่างได้เฉพาะตัวเอง');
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
    .input('ReturnDue', sql.Date, date(b.returnDue, 'วันนัดส่งคืน'))
    .input('ReceivedDate', sql.Date, date(b.received, 'วันรับเครื่อง'))
    .input('SetIntake', sql.Bit, ['symptom', 'accessories', 'condition', 'photoNote', 'sender'].some(k => has(b, k)) ? 1 : 0)
    .input('Symptom', sql.NVarChar(400), str(b.symptom, 400))
    .input('Accessories', sql.NVarChar(400), str(b.accessories, 400))
    .input('ConditionNote', sql.NVarChar(200), str(b.condition, 200))
    .input('PhotoNote', sql.NVarChar(400), str(b.photoNote, 400))
    .input('SenderName', sql.NVarChar(100), str(b.sender, 100))
    .input('SetWarranty', sql.Bit, has(b, 'warranty') ? 1 : 0)
    .input('WarrantyMode', sql.Char(1), str(b.warranty, 1))
    .input('WarrantyReason', sql.NVarChar(200), str(b.warrantyReason, 200));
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

async function sends(req, no) {
  const q = await (await request(req)).input('No', sql.NVarChar(30), no || null).query(`
    SET NOCOUNT ON;
    SELECT s.SendId, s.QNNo, j.CustomerName, s.SupplierCode, p.SupplierName,
           Sent = CONVERT(CHAR(10), s.SentDate, 23), s.Status, s.Note, s.Cost,
           Rec = CONVERT(CHAR(10), s.ReceivedDate, 23),
           Days = DATEDIFF(DAY, s.SentDate, ISNULL(s.ReceivedDate, CAST(GETDATE() AS DATE))), s.PoNo
    FROM dbo.Qt_RepairSend s
    JOIN dbo.v_Qt_RepairJob j ON j.QNNo = s.QNNo
    JOIN dbo.Pd_Supplier p ON p.SupplierCode = s.SupplierCode
    WHERE ${SCOPE} AND (@TechMe IS NULL OR ${SK('j.Tech')} = ${SK('@TechMe')})
      AND (@No IS NULL OR s.QNNo = @No)
    ORDER BY s.SendId DESC;`);
  return q.recordset.map(r => ({
    id: r.SendId, no: t(r.QNNo), cust: t(r.CustomerName), supplier: t(r.SupplierCode), supplierName: t(r.SupplierName),
    sent: d(r.Sent), st: t(r.Status), note: t(r.Note) || '', received: d(r.Rec), days: n(r.Days),
    cost: r.Cost == null ? null : m2(r.Cost), po: t(r.PoNo),
  }));
}

async function saveSend(req) {
  const b = req.body || {};
  const no = str(b.no, 30) || bad('กรุณาระบุเลข QN');
  const supplier = str(b.supplier, 10) || bad('กรุณาเลือกผู้ขาย');
  await assertJob(req, no);
  const out = await (await pool()).request()
    .input('QNNo', sql.NVarChar(30), no)
    .input('SupplierCode', sql.VarChar(10), supplier)
    .input('SentDate', sql.Date, date(b.date, 'วันที่ส่ง'))
    .input('Note', sql.NVarChar(400), str(b.note, 400))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .input('Cost', sql.Decimal(18, 2), num(b.cost, 'ค่าซ่อม', 0))
    .input('PoNo', sql.VarChar(20), str(b.po, 20))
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
  await assertJob(req, await sendJob(id) || bad('ไม่พบงานที่ส่งผู้รับเหมา'));
  await (await pool()).request()
    .input('SendId', sql.Int, id)
    .input('Status', sql.VarChar(10), status)
    .input('Note', sql.NVarChar(400), str(b.note, 400))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .input('SetCost', sql.Bit, has(b, 'cost') ? 1 : 0)
    .input('Cost', sql.Decimal(18, 2), num(b.cost, 'ค่าซ่อม', 0))
    .execute('dbo.sp_Qt_SetRepairSend');
}

/* ยกเลิกงานส่งผู้รับเหมา body { id, reason } */
async function cancelSend(req) {
  const b = req.body || {};
  const id = Number(b.id) || bad('ไม่พบงานที่ส่งผู้รับเหมา');
  await assertJob(req, await sendJob(id) || bad('ไม่พบงานที่ส่งผู้รับเหมา'));
  await (await pool()).request()
    .input('SendId', sql.Int, id)
    .input('Reason', sql.NVarChar(300), str(b.reason, 300))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_CancelRepairSend');
}

/* อะไหล่และค่าผู้รับเหมาของใบ (ตรวจขอบเขตผ่าน one) */
async function costs(req, no) {
  const job = await one(req, no);
  if (!job) return null;
  const q = await (await pool()).request().input('No', sql.NVarChar(30), no).query(`
    SET NOCOUNT ON;
    SELECT PartId, Description, Qty, UnitCost, CreatedBy, At = CONVERT(CHAR(10), CreatedAt, 23), ProductId, VoidReason
    FROM dbo.Qt_RepairPart WHERE QNNo = @No AND VoidAt IS NULL ORDER BY PartId;`);
  const h = await (await pool()).request().input('No', sql.NVarChar(30), no).query(`
    SET NOCOUNT ON;
    SELECT TOP (100) HistId, Tbl, RowId, Action, OldJson, Reason, ChangedBy, At = CONVERT(CHAR(16), ChangedAt, 120)
    FROM dbo.Qt_RepairEditHist WHERE QNNo = @No ORDER BY HistId DESC;`);
  return {
    job,
    hist: h.recordset.map(r => ({ id: r.HistId, tbl: t(r.Tbl), row: t(r.RowId), action: t(r.Action), old: t(r.OldJson), reason: t(r.Reason), by: t(r.ChangedBy), at: t(r.At) })),
    parts: q.recordset.map(r => ({ id: r.PartId, desc: t(r.Description), qty: n(r.Qty), unit: m2(r.UnitCost), amount: m2(n(r.Qty) * n(r.UnitCost)), by: t(r.CreatedBy), at: d(r.At), product: r.ProductId || null })),
    sends: await sends(req, no),
  };
}
async function savePart(req) {
  const b = req.body || {};
  const no = str(b.no, 30) || bad('กรุณาระบุเลข QN');
  await assertJob(req, no);
  const out = await (await pool()).request()
    .input('QNNo', sql.NVarChar(30), no)
    .input('Description', sql.NVarChar(200), str(b.desc, 200))
    .input('Qty', sql.Decimal(12, 2), num(b.qty, 'จำนวน', 0))
    .input('UnitCost', sql.Decimal(18, 2), num(b.unit, 'ราคาต่อหน่วย', 0))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .input('ProductId', sql.Int, b.product ? Number(b.product) : null)
    .output('PartId', sql.Int)
    .execute('dbo.sp_Qt_SaveRepairPart');
  return out.output.PartId;
}
async function deletePart(req) {
  const b = req.body || {};
  const id = Number(b.id) || bad('ไม่พบรายการอะไหล่');
  await assertJob(req, await partJob(id) || bad('ไม่พบรายการอะไหล่'));
  await (await pool()).request()
    .input('PartId', sql.Int, id)
    .input('Reason', sql.NVarChar(200), str(b.reason, 200))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_DeleteRepairPart');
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
           Repeat = SUM(CASE WHEN j.BackDate >= @from AND j.RepeatOf IS NOT NULL THEN 1 ELSE 0 END),
           Free = SUM(CASE WHEN j.BackDate >= @from AND j.WarrantyMode = 'F' THEN 1 ELSE 0 END),
           Charge = SUM(CASE WHEN j.BackDate >= @from AND j.WarrantyMode = 'C' THEN 1 ELSE 0 END)
    FROM dbo.v_Qt_RepairJob j
    WHERE ${SCOPE} AND j.RecStage IS NOT NULL
    GROUP BY ISNULL(j.Tech, N'(ไม่ระบุ)') ORDER BY Done DESC, Tech;
    /* รุ่นที่เข้าซ่อมบ่อย 12 เดือน : จำนวน ซ่อมซ้ำ เวลาซ่อม ต้นทุน และอาการล่าสุด ให้ช่างและ Sale เห็นปัญหาประจำรุ่น */
    SELECT TOP (30) Model = LTRIM(RTRIM(j.Model)), n = COUNT(*),
           Repeat = SUM(CASE WHEN j.RepeatOf IS NOT NULL THEN 1 ELSE 0 END),
           OpenN = SUM(CASE WHEN j.IsOpen = 1 THEN 1 ELSE 0 END),
           AvgTat = AVG(CASE WHEN j.BackDate IS NOT NULL THEN CAST(j.TatDays AS DECIMAL(9,1)) END),
           AvgCost = AVG(CASE WHEN j.HasActual = 1 THEN j.ActualCost END),
           Free = SUM(CASE WHEN j.WarrantyMode = 'F' THEN 1 ELSE 0 END),
           LastSymptom = (SELECT TOP (1) ISNULL(NULLIF(LTRIM(x.FoundNote), N''), x.Symptom) FROM dbo.v_Qt_RepairJob x
                          WHERE LTRIM(RTRIM(x.Model)) = LTRIM(RTRIM(j.Model)) AND x.ReceivedDate >= @from
                            AND ISNULL(NULLIF(LTRIM(x.FoundNote), N''), x.Symptom) IS NOT NULL ORDER BY x.ReceivedDate DESC)
    FROM dbo.v_Qt_RepairJob j
    WHERE ${SCOPE} AND j.ReceivedDate >= @from AND NULLIF(LTRIM(RTRIM(j.Model)), N'') IS NOT NULL AND j.Model <> N'-'
    GROUP BY LTRIM(RTRIM(j.Model)) ORDER BY n DESC, Repeat DESC, Model;`);
  const r1 = v => v == null ? null : Math.round(Number(v) * 10) / 10;
  return {
    months: q.recordsets[0].map(r => ({ month: t(r.Month), n: n(r.n), avgTat: r1(r.AvgTat), maxTat: n(r.MaxTat), repeat: n(r.Repeat), sales: m2(r.Sales), cost: m2(r.Cost) })),
    techs: q.recordsets[1].map(r => ({ tech: t(r.Tech), done: n(r.Done), avgTat: r1(r.AvgTat), open: n(r.OpenN), late: n(r.LateN), repeat: n(r.Repeat), free: n(r.Free), charge: n(r.Charge) })),
    models: (q.recordsets[2] || []).map(r => ({ model: t(r.Model), n: n(r.n), repeat: n(r.Repeat), open: n(r.OpenN), avgTat: r1(r.AvgTat), avgCost: r.AvgCost == null ? null : m2(r.AvgCost), free: n(r.Free), symptom: t(r.LastSymptom) })),
  };
}

/* ประกันงานซ่อม : ใบที่ส่งคืนแล้ว ประกันใกล้หมด (เหลือ <= 30 วัน) หรือเพิ่งหมด (ไม่เกิน 12 เดือนที่แล้ว)
   ระยะประกันนับจากวันส่งคืนเครื่อง + Qt_RepairSetting.WarrantyDays (v_Qt_RepairWarranty) */
async function warranty(req) {
  const q = await (await request(req)).query(`
    SET NOCOUNT ON;
    SELECT j.QNNo, j.CustomerID, j.CustomerName, j.ControlBy, j.ReferSaleName, j.QuoPrice,
           j.Model, j.SerialNo, j.CalID, Back = CONVERT(CHAR(10), j.BackDate, 23),
           j.WarrantyMode, j.WarrantyReason, j.WarrantyDays,
           WEnd = CONVERT(CHAR(10), j.WarrantyEnd, 23), j.DaysLeft, j.WarrantyState
    FROM dbo.v_Qt_RepairWarranty j
    WHERE ${SCOPE} AND j.WarrantyState IN ('EXPIRING','EXPIRED')
      AND j.WarrantyEnd >= DATEADD(MONTH, -12, CAST(GETDATE() AS DATE))
    ORDER BY CASE WHEN j.WarrantyState = 'EXPIRING' THEN 0 ELSE 1 END,
             CASE WHEN j.WarrantyState = 'EXPIRING' THEN j.WarrantyEnd END ASC,
             CASE WHEN j.WarrantyState = 'EXPIRED' THEN j.WarrantyEnd END DESC;`);
  return q.recordset.map(r => ({
    no: t(r.QNNo), cid: t(r.CustomerID), cust: t(r.CustomerName), sale: t(r.ControlBy), refer: t(r.ReferSaleName),
    amount: n(r.QuoPrice), model: t(r.Model), serial: t(r.SerialNo), calid: t(r.CalID),
    back: d(r.Back), warranty: t(r.WarrantyMode), warrantyReason: t(r.WarrantyReason),
    warrantyDays: n(r.WarrantyDays), end: d(r.WEnd), daysLeft: r.DaysLeft == null ? null : n(r.DaysLeft), state: t(r.WarrantyState),
  }));
}

async function saveHours(req) {
  const b = req.body || {};
  const no = str(b.no, 30) || bad('กรุณาระบุเลข QN');
  await assertJob(req, no);
  await (await pool()).request()
    .input('QNNo', sql.NVarChar(30), no)
    .input('Hours', sql.Decimal(8, 2), num(b.hours, 'ชั่วโมง'))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .input('Reason', sql.NVarChar(400), str(b.reason, 400))
    .execute('dbo.sp_Qt_SaveRepairHours');
}
async function assess(req) {
  const b = req.body || {};
  const no = str(b.no, 30) || bad('กรุณาระบุเลข QN');
  await assertJob(req, no);
  await (await pool()).request()
    .input('QNNo', sql.NVarChar(30), no)
    .input('Kind', sql.VarChar(10), str(b.kind, 10) || bad('กรุณาเลือกประเภทราคา'))
    .input('Found', sql.NVarChar(400), str(b.found, 400))
    .input('Labor', sql.Decimal(18, 2), num(b.labor, 'ค่าแรง', 0))
    .input('Fee', sql.Decimal(18, 2), num(b.fee, 'ค่าบริการ', 0))
    .input('WarrantyMode', sql.Char(1), str(b.warranty, 1))
    .input('WarrantyReason', sql.NVarChar(200), str(b.warrantyReason, 200))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_RepairAssess');
}
async function storageFee(req) {
  const b = req.body || {};
  const no = str(b.no, 30) || bad('กรุณาระบุเลข QN');
  await assertJob(req, no);
  await (await pool()).request()
    .input('QNNo', sql.NVarChar(30), no)
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_AddStorageFee');
}
async function techs() {
  const q = await (await pool()).request().query(`
    SELECT u.DisplayName FROM dbo.Sys_User u
    JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.RoleCode = 'TECH' AND r.IsActive = 1
    WHERE u.IsActive = 1 ORDER BY u.DisplayName`);
  return q.recordset.map(r => t(r.DisplayName));
}
async function products() {
  const q = await (await pool()).request().query(`
    SELECT TOP (300) ProductId, Sku, ProductName, OnHand, AvgCost
    FROM dbo.Pd_Product WHERE Active = 1 AND Sku <> 'SVC-REPAIR' ORDER BY Sku`);
  return q.recordset.map(r => ({ id: r.ProductId, sku: t(r.Sku), name: t(r.ProductName), onHand: n(r.OnHand), cost: m2(r.AvgCost) }));
}
async function instrument(req, no) {
  const job = await one(req, no);
  if (!job) return null;
  const q = await (await pool()).request()
    .input('C', sql.NVarChar(20), job.cid)
    .input('S', sql.NVarChar(60), job.serial)
    .input('I', sql.NVarChar(30), job.calid)
    .query(`
      SELECT TOP (5) i.CalID, i.OrderNo, i.Description, i.Model, i.SerialNo,
             Received = CONVERT(CHAR(10), i.ReceiveDate, 23), i.CertNo
      FROM dbo.v_CL_Instrument i
      WHERE i.CustomerID = @C
        AND ((@S IS NOT NULL AND i.SerialNo = @S) OR (@I IS NOT NULL AND i.CalID = @I))
      ORDER BY i.ReceiveDate DESC`);
  return { job, rows: q.recordset.map(r => ({ calid: t(r.CalID), order: t(r.OrderNo), desc: t(r.Description), model: t(r.Model), serial: t(r.SerialNo), received: d(r.Received), cert: t(r.CertNo) })) };
}
async function openCalQuote(req) {
  const b = req.body || {};
  const no = str(b.no, 30) || bad('กรุณาระบุเลข QN');
  await assertJob(req, no);
  const job = await one(req, no) || await oneAny(no);
  if (!['DONE', 'BACK', 'BILL'].includes(job.shop)) bad('เปิดใบสอบเทียบต่อได้เมื่อซ่อมเสร็จแล้ว');
  if (job.calQuote) return job.calQuote;
  /* ล็อกแถวงานซ่อมแล้วตรวจซ้ำ : กดพร้อมกันสองครั้งได้ใบเดียว ถ้าผูกไม่สำเร็จใบใหม่ไม่ค้าง */
  return inTran(async tx => {
    const cur = await new sql.Request(tx).input('No', sql.NVarChar(30), no)
      .query('SELECT CalQuote FROM dbo.Qt_RepairStage WITH (UPDLOCK, HOLDLOCK) WHERE QNNo = @No');
    if (!cur.recordset[0]) bad('ยังไม่ได้รับเครื่อง');
    if (cur.recordset[0].CalQuote) return t(cur.recordset[0].CalQuote);
    const out = await new sql.Request(tx)
      .output('QNNo', sql.NVarChar(30), null)
      .input('CustomerID', sql.NVarChar(20), job.cid)
      .input('CustomerName', sql.NVarChar(255), job.cust)
      .input('QuotationType', sql.NVarChar(30), 'Calibration')
      .input('Subject', sql.NVarChar(255), 'สอบเทียบต่อจากซ่อม ' + no)
      .input('QuoPrice', sql.Decimal(18, 2), 0)
      .input('ControlBy', sql.NVarChar(100), job.sale)
      .input('Remarks', sql.NVarChar(1000), 'เปิดจากใบซ่อม ' + no + (job.serial ? ' S/N ' + job.serial : ''))
      .input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Qt_Save');
    const cal = out.output.QNNo;
    await new sql.Request(tx).input('No', sql.NVarChar(30), no).input('Cal', sql.NVarChar(30), cal)
      .query('UPDATE dbo.Qt_RepairStage SET CalQuote = @Cal WHERE QNNo = @No');
    return cal;
  });
}
/* ใบในขอบเขตแต่ช่างยังไม่ได้ถูกตั้ง (one() ของช่างเห็นเฉพาะงานตัวเอง) */
async function oneAny(no) {
  const rq = (await pool()).request().input('Me', sql.NVarChar(100), null).input('TechMe', sql.NVarChar(100), null).input('No', sql.NVarChar(30), no);
  const q = await rq.query(`SET NOCOUNT ON; ${SELECT} AND j.QNNo = @No;`);
  return q.recordset[0] ? mapRow(q.recordset[0]) : bad('ไม่พบใบซ่อม');
}

const photoDir = path.join(__dirname, '..', '..', 'data', 'repair-photos');
/* ชื่อไฟล์มีเวลาต่อท้าย รูปใหม่ไม่ทับรูปเดิม (ชื่อเดิมเก็บใน Qt_RepairEditHist) */
function photoName(no, kind, ext) {
  return String(no).replace(/[^\w.-]/g, '_') + '-' + kind + '-' + Date.now().toString(36) + '.' + ext;
}
async function savePhoto(req) {
  const b = req.body || {};
  const no = str(b.no, 30) || bad('กรุณาระบุเลข QN');
  await assertJob(req, no);
  const kind = b.kind === 'sign' ? 'sign' : 'photo';
  const m = String(b.data || '').match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) bad('ไฟล์ต้องเป็นรูปภาพ');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > 500000) bad('รูปต้องไม่เกิน 500KB');
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const name = photoName(no, kind, ext);
  await fs.promises.mkdir(photoDir, { recursive: true });
  const file = path.join(photoDir, name);
  await fs.promises.writeFile(file, buf);
  try {
    await (await pool()).request().input('QNNo', sql.NVarChar(30), no).input('Kind', sql.VarChar(5), kind)
      .input('File', sql.NVarChar(80), name).input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Qt_SetRepairPhoto');
  } catch (e) {
    await fs.promises.unlink(file).catch(() => {});
    throw e;
  }
  return name;
}
function photoPath(name) {
  const base = path.basename(String(name || ''));
  if (!base || base !== name) return null;
  const full = path.join(photoDir, base);
  return fs.existsSync(full) ? full : null;
}

module.exports = {
  STAGES, snapshot, one, setting, saveSetting, cancelSend, assertJob, setStage, mapRow, stageLogs, sends, saveSend, setSend, costs, savePart, deletePart, report,
  saveHours, assess, storageFee, techs, products, instrument, openCalQuote, savePhoto, photoPath, warranty,
};
