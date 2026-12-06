/* ใบซ่อมของระบบขาย : ใบเสนอราคาชนิด Repair และสถานะที่ฝ่ายขายบันทึก
   RECV รับเครื่อง · PART รออะไหล่ · DONE ซ่อมเสร็จ · BACK ส่งคืน · BILL วางบิล
   ไม่มีแถวสถานะ = ยังไม่รับเครื่อง */
const { sql, pool } = require('../../db');
const { userOf, str, bad } = require('../../routes/util');

const STAGES = ['RECV', 'PART', 'DONE', 'BACK', 'BILL'];
const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? 0 : Number(v);
const d = v => v == null ? null : String(v).slice(0, 10);

const SELECT = `
  SELECT TOP (400) q.QNNo, q.CustomerID, q.CustomerName, q.QStatus, s.StatusText, q.Subject, q.QuoPrice, q.ControlBy,
         Due = CONVERT(CHAR(10), q.DueDate, 23), q.PONo, Inq = CONVERT(CHAR(10), q.InquiryDate, 23),
         Shop = g.Stage, ShopNote = g.Note, ShopBy = g.UpdatedBy, ShopAt = CONVERT(CHAR(19), g.UpdatedAt, 120),
         Tech = g.Tech,
         OnSite = CONVERT(CHAR(10), c.OnSiteDate, 23), OnArea = c.OnSiteArea
  FROM dbo.Qt_Quotation q
  JOIN dbo.Qt_Status s ON s.QStatus = q.QStatus
  LEFT JOIN dbo.Qt_RepairStage g ON g.QNNo = q.QNNo
  LEFT JOIN dbo.Qt_CostDetail c ON c.QNNo = q.QNNo
  WHERE q.QuotationType = N'Repair'`;

function mapRow(r) {
  const onSite = d(r.OnSite);
  const onArea = t(r.OnArea);
  return {
    no: t(r.QNNo), cid: t(r.CustomerID), cust: t(r.CustomerName), st: t(r.QStatus), stText: t(r.StatusText),
    subject: t(r.Subject), amount: n(r.QuoPrice), sale: t(r.ControlBy), due: d(r.Due), po: t(r.PONo), inq: d(r.Inq),
    shop: t(r.Shop) || 'NONE', shopNote: t(r.ShopNote), shopBy: t(r.ShopBy), shopAt: t(r.ShopAt), tech: t(r.Tech),
    onsite: onSite || onArea ? { date: onSite || '', area: onArea || '' } : null,
  };
}

async function query(where, no) {
  const req = (await pool()).request();
  if (no) req.input('No', sql.NVarChar(30), no);
  const q = await req.query(`SET NOCOUNT ON; ${SELECT}${where} ORDER BY q.InquiryDate DESC, q.QNNo DESC;`);
  return q.recordset.map(mapRow);
}

function snapshot() { return query(''); }
function one(no) { return query(' AND q.QNNo = @No', no).then(rows => rows[0] || null); }

async function setStage(req) {
  const no = str(req.body && req.body.no, 30) || bad('กรุณาระบุเลข QN');
  const stage = str(req.body.stage, 10);
  if (!STAGES.includes(stage)) bad('สถานะงานซ่อมไม่ถูกต้อง');
  const q = (await pool()).request()
    .input('QNNo', sql.NVarChar(30), no)
    .input('Stage', sql.VarChar(10), stage)
    .input('Note', sql.NVarChar(400), str(req.body.note, 400))
    .input('UserName', sql.NVarChar(100), userOf(req));
  if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'tech')) {
    q.input('Tech', sql.NVarChar(100), str(req.body.tech, 100));
    q.input('SetTech', sql.Bit, 1);
  }
  await q.execute('dbo.sp_Qt_SetRepairStage');
}

async function stageLogs() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT TOP (400) l.LogId, l.QNNo, q.CustomerName, l.Stage, l.Note, l.Tech, l.UpdatedBy,
           At = CONVERT(CHAR(19), l.UpdatedAt, 120)
    FROM dbo.Qt_RepairStageLog l
    JOIN dbo.Qt_Quotation q ON q.QNNo = l.QNNo
    WHERE q.QuotationType = N'Repair'
    ORDER BY l.LogId DESC;`);
  return q.recordset.map(r => ({
    id: r.LogId, no: t(r.QNNo), cust: t(r.CustomerName), shop: t(r.Stage),
    note: t(r.Note) || '', tech: t(r.Tech) || '', by: t(r.UpdatedBy) || '', at: t(r.At),
  }));
}

async function sends() {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT s.SendId, s.QNNo, q.CustomerName, s.SupplierCode, p.SupplierName,
           Sent = CONVERT(CHAR(10), s.SentDate, 23), s.Status, s.Note,
           Rec = CONVERT(CHAR(10), s.ReceivedDate, 23)
    FROM dbo.Qt_RepairSend s
    JOIN dbo.Qt_Quotation q ON q.QNNo = s.QNNo
    JOIN dbo.Pd_Supplier p ON p.SupplierCode = s.SupplierCode
    ORDER BY s.SendId DESC;`);
  return q.recordset.map(r => ({
    id: r.SendId, no: t(r.QNNo), cust: t(r.CustomerName), supplier: t(r.SupplierCode), supplierName: t(r.SupplierName),
    sent: d(r.Sent), st: t(r.Status), note: t(r.Note) || '', received: d(r.Rec),
  }));
}

async function saveSend(req) {
  const no = str(req.body && req.body.no, 30) || bad('กรุณาระบุเลข QN');
  const supplier = str(req.body.supplier, 10) || bad('กรุณาเลือกผู้ขาย');
  const out = await (await pool()).request()
    .input('QNNo', sql.NVarChar(30), no)
    .input('SupplierCode', sql.VarChar(10), supplier)
    .input('SentDate', sql.Date, req.body.date || null)
    .input('Note', sql.NVarChar(400), str(req.body.note, 400))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .output('SendId', sql.Int)
    .execute('dbo.sp_Qt_SaveRepairSend');
  return out.output.SendId;
}

async function setSend(req) {
  const id = Number(req.body && req.body.id);
  const status = str(req.body && req.body.status, 10);
  if (!id) bad('ไม่พบงานที่ส่งผู้รับเหมา');
  if (!status) bad('กรุณาเลือกสถานะ');
  await (await pool()).request()
    .input('SendId', sql.Int, id)
    .input('Status', sql.VarChar(10), status)
    .input('Note', sql.NVarChar(400), str(req.body.note, 400))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Qt_SetRepairSend');
}

module.exports = { STAGES, snapshot, one, setStage, mapRow, stageLogs, sends, saveSend, setSend };
