/* โมดูล rental : เช่าเครื่องมือ (ฐานข้อมูลขั้น 49 Database/Rental.sql)
   GET  /summary              ตัวเลขหน้าแรก : เครื่องว่าง / ออกอยู่ / ซ่อม · สัญญาจอง / ออก / ใกล้คืน / เลยคืน
   GET  /units                ทะเบียนเครื่องให้เช่า (?all=1 รวมเครื่องเลิกใช้)
   GET  /available            เครื่องที่ว่างตลอดช่วง ?start=&end= (ใบรับรองไม่หมดก่อนวันคืน)
   GET  /contracts            สัญญาเช่า ?status=OPEN|BOOKED|OUT|LATE|RETURNED|CANCELLED|ALL &q=
   GET  /contract             ?no= หรือ ?id= : สัญญา + เครื่อง + ประวัติ
   GET  /customers            ค้นลูกค้าสำหรับจอง ?q= (Sale เห็นเฉพาะลูกค้าตัวเอง)
   GET  /calendar             ช่วงเช่าของแต่ละเครื่อง ?from=&to= (ค่าเริ่ม 90 วันจากวันนี้)
   POST /unit                 เพิ่ม / แก้เครื่อง (เจ้าหน้าที่ ผู้จัดการ)
   POST /book                 จอง (Sale เฉพาะลูกค้าตัวเอง เจ้าหน้าที่ ผู้จัดการ)
   POST /extend               ต่อสัญญา / เลื่อนวันคืน (เหมือนจอง)
   POST /cancel               ยกเลิกสัญญาที่ยังจองอยู่ (เหมือนจอง)
   POST /checkout             ส่งเครื่องให้ลูกค้า (เจ้าหน้าที่ ผู้จัดการ)
   POST /return               รับคืนทีละเครื่อง สภาพ OK / DAMAGED / LOST (เจ้าหน้าที่ ผู้จัดการ)
   POST /invoice              ใส่เลขใบแจ้งหนี้ค่าปรับ / ค่าเสียหาย (บัญชี ผู้จัดการ)
   Sale เห็นเฉพาะสัญญาของลูกค้าตัวเอง เครื่องที่ติดสัญญาลูกค้าอื่นไม่บอกชื่อลูกค้า */
const express = require('express');
const { sql, pool } = require('../../db');
const { wrap, bad, userOf, str, date, num, inTran } = require('../../routes/util');
const { need, has, MANAGERS } = require('../../routes/auth');
const { scopeOf, mine, assertMine } = require('../../routes/scope');

const BOOK = need('SALE', 'STAFF', ...MANAGERS);
const DESK = need('STAFF', ...MANAGERS);
const BILL = need('ACCOUNT', ...MANAGERS);

const STATUS = {
  OPEN: "c.Status IN ('BOOKED', 'OUT')",
  BOOKED: "c.Status = 'BOOKED'",
  OUT: "c.Status = 'OUT'",
  LATE: "c.Status = 'OUT' AND c.DaysToEnd < 0",
  RETURNED: "c.Status = 'RETURNED'",
  CANCELLED: "c.Status = 'CANCELLED'",
  ALL: '1 = 1',
};

const today = () => new Date().toISOString().slice(0, 10);
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const idOf = (v, name) => { const n = num(v, name, 1, 2e9); if (!n || !Number.isInteger(n)) bad(`${name} ไม่ถูกต้อง`); return n; };
const unitList = v => {
  const a = (Array.isArray(v) ? v : String(v || '').split(',')).map(x => Number(x)).filter(x => Number.isInteger(x) && x > 0);
  if (!a.length) bad('เลือกเครื่องอย่างน้อย 1 เครื่อง');
  if (a.length > 50) bad('สัญญาหนึ่งมีเครื่องได้ไม่เกิน 50 เครื่อง');
  return [...new Set(a)].join(',');
};

/* วันที่ : คอลัมน์ DATE ส่งเป็น YYYY-MM-DD · DATETIME2 ส่งเป็น YYYY-MM-DD HH:MM (เวลาที่บันทึก) */
const dt = v => (v instanceof Date
  ? (v.getUTCHours() || v.getUTCMinutes() || v.getUTCSeconds() ? v.toISOString().slice(0, 16).replace('T', ' ') : v.toISOString().slice(0, 10))
  : v);
const clean = row => (row ? Object.fromEntries(Object.entries(row).map(([k, v]) => [k, dt(v)])) : row);
const cleanAll = rows => rows.map(clean);

async function req0() {
  return (await pool()).request();
}

/* สัญญาตามรหัส และตรวจว่าเป็นลูกค้าในขอบเขต */
async function contractOf(req, id) {
  const r = await (await req0()).input('Id', sql.Int, id).query('SELECT * FROM dbo.v_Rt_Contract WHERE ContractId = @Id');
  const c = r.recordset[0];
  if (!c) bad('ไม่พบสัญญาเช่า');
  await assertMine(req, c.CustomerID);
  return clean(c);
}

const router = express.Router();

router.get('/summary', wrap(async (req, res) => {
  const s = scopeOf(req);
  const r = await (await req0()).input('Me', sql.NVarChar(100), s.me).query(`
    SELECT
      UnitsAvail = (SELECT COUNT(*) FROM dbo.Rt_Unit WHERE Status = 'AVAILABLE'),
      UnitsOut   = (SELECT COUNT(*) FROM dbo.Rt_Unit WHERE Status = 'OUT'),
      UnitsMaint = (SELECT COUNT(*) FROM dbo.Rt_Unit WHERE Status = 'MAINT'),
      CalSoon    = (SELECT COUNT(*) FROM dbo.v_Rt_Unit WHERE Status IN ('AVAILABLE', 'OUT') AND (CalDue IS NULL OR CalDays <= 30)),
      Booked     = (SELECT COUNT(*) FROM dbo.v_Rt_Contract c WHERE c.Status = 'BOOKED' AND ${mine('c.CustomerID')}),
      Out        = (SELECT COUNT(*) FROM dbo.v_Rt_Contract c WHERE c.Status = 'OUT' AND ${mine('c.CustomerID')}),
      DueSoon    = (SELECT COUNT(*) FROM dbo.v_Rt_Contract c WHERE c.Status = 'OUT' AND c.DaysToEnd BETWEEN 0 AND 3 AND ${mine('c.CustomerID')}),
      Late       = (SELECT COUNT(*) FROM dbo.v_Rt_Contract c WHERE c.Status = 'OUT' AND c.DaysToEnd < 0 AND ${mine('c.CustomerID')}),
      ToBill     = (SELECT COUNT(*) FROM dbo.v_Rt_Contract c WHERE c.Status = 'RETURNED' AND c.InvoiceNo IS NULL
                      AND c.LateFee + c.DamageFee > 0 AND ${mine('c.CustomerID')})`);
  const u = req.user;
  res.json({ ok: true, ...r.recordset[0],
    can: { book: has(u, 'ADMIN', 'SALE', 'STAFF', ...MANAGERS), desk: has(u, 'ADMIN', 'STAFF', ...MANAGERS), bill: has(u, 'ADMIN', 'ACCOUNT', ...MANAGERS) } });
}));

router.get('/customers', wrap(async (req, res) => {
  const s = scopeOf(req);
  const q = str(req.query.q, 60);
  if (!q || q.length < 2) return res.json({ ok: true, rows: [] });
  const r = await (await req0()).input('Me', sql.NVarChar(100), s.me).input('Q', sql.NVarChar(80), `%${q}%`).query(`
    SELECT TOP 20 p.CustomerNo, p.AccountName FROM dbo.Cus_Party p
    WHERE p.IsActive = 1 AND (p.CustomerNo LIKE @Q OR p.AccountName LIKE @Q OR p.NameTH LIKE @Q) AND ${mine('p.CustomerNo')}
    ORDER BY CASE WHEN p.CustomerNo LIKE @Q THEN 0 ELSE 1 END, p.AccountName`);
  res.json({ ok: true, rows: r.recordset.map(x => ({ id: x.CustomerNo, name: x.AccountName })) });
}));

router.get('/units', wrap(async (req, res) => {
  const s = scopeOf(req);
  const all = req.query.all === '1';
  const r = await (await req0()).input('Me', sql.NVarChar(100), s.me).query(`
    SELECT u.*, CurCustomerName = CASE WHEN ${mine('u.CurCustomer')} THEN p.AccountName END,
           CurCustomerID = CASE WHEN ${mine('u.CurCustomer')} THEN u.CurCustomer END
    FROM dbo.v_Rt_Unit u LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = u.CurCustomer
    ${all ? '' : "WHERE u.Status <> 'RETIRED'"}
    ORDER BY u.UnitCode`);
  res.json({ ok: true, rows: cleanAll(r.recordset).map(({ CurCustomer: _c, ...x }) => x) });
}));

router.get('/available', wrap(async (req, res) => {
  const start = date(req.query.start, 'วันเริ่ม') || today();
  const end = date(req.query.end, 'วันคืน') || addDays(start, 29);
  if (end < start) bad('วันคืนต้องไม่ก่อนวันเริ่ม');
  const skip = req.query.skip ? idOf(req.query.skip, 'สัญญา') : 0;
  const r = await (await req0()).input('S', sql.Date, start).input('E', sql.Date, end).input('Skip', sql.Int, skip).query(`
    SELECT u.UnitId, u.UnitCode, u.Description, u.Manufacturer, u.Model, u.SerialNo, u.DayRate, u.MonthRate, u.Deposit, u.CalDue, u.Status,
           Free = CASE WHEN u.Status IN ('RETIRED', 'MAINT') THEN 0
                       WHEN u.CalDue IS NULL OR u.CalDue < @E THEN 0
                       WHEN EXISTS (SELECT 1 FROM dbo.Rt_ContractUnit x JOIN dbo.Rt_Contract c ON c.ContractId = x.ContractId
                                    WHERE x.UnitId = u.UnitId AND x.ReturnedAt IS NULL AND c.ContractId <> @Skip AND c.Status IN ('BOOKED', 'OUT')
                                      AND c.StartDate <= @E AND (c.EndDate >= @S OR c.Status = 'OUT')) THEN 0 ELSE 1 END,
           Why = CASE WHEN u.Status IN ('RETIRED', 'MAINT') THEN N'ซ่อม / สอบเทียบ'
                      WHEN u.CalDue IS NULL OR u.CalDue < @E THEN N'ใบรับรองหมดก่อนวันคืน'
                      ELSE (SELECT TOP 1 N'ติดสัญญา ' + c.ContractNo FROM dbo.Rt_ContractUnit x JOIN dbo.Rt_Contract c ON c.ContractId = x.ContractId
                            WHERE x.UnitId = u.UnitId AND x.ReturnedAt IS NULL AND c.ContractId <> @Skip AND c.Status IN ('BOOKED', 'OUT')
                              AND c.StartDate <= @E AND (c.EndDate >= @S OR c.Status = 'OUT') ORDER BY c.StartDate) END
    FROM dbo.Rt_Unit u WHERE u.Status <> 'RETIRED'
    ORDER BY CASE WHEN u.Status IN ('MAINT') THEN 1 ELSE 0 END, u.UnitCode`);
  res.json({ ok: true, start, end, rows: cleanAll(r.recordset) });
}));

router.get('/contracts', wrap(async (req, res) => {
  const s = scopeOf(req);
  const st = String(req.query.status || 'OPEN').toUpperCase();
  const where = STATUS[st];
  if (!where) bad('สถานะไม่ถูกต้อง');
  const q = str(req.query.q, 60);
  const r = await (await req0()).input('Me', sql.NVarChar(100), s.me).input('Q', sql.NVarChar(80), q ? `%${q}%` : null).query(`
    SELECT TOP 500 c.* FROM dbo.v_Rt_Contract c
    WHERE ${where} AND ${mine('c.CustomerID')}
      AND (@Q IS NULL OR c.ContractNo LIKE @Q OR c.CustomerName LIKE @Q OR c.CustomerID LIKE @Q OR c.UnitCodes LIKE @Q OR c.QNNo LIKE @Q)
    ORDER BY CASE c.Status WHEN 'OUT' THEN 0 WHEN 'BOOKED' THEN 1 ELSE 2 END,
             CASE WHEN c.Status IN ('OUT', 'BOOKED') THEN c.EndDate END, c.ContractId DESC`);
  res.json({ ok: true, rows: cleanAll(r.recordset) });
}));

router.get('/contract', wrap(async (req, res) => {
  let id = req.query.id ? idOf(req.query.id, 'สัญญา') : null;
  if (!id) {
    const no = str(req.query.no, 20);
    if (!no) bad('ระบุเลขสัญญา');
    const f = await (await req0()).input('No', sql.NVarChar(20), no).query('SELECT ContractId FROM dbo.Rt_Contract WHERE ContractNo = @No');
    if (!f.recordset.length) return res.status(404).json({ ok: false, error: 'ไม่พบสัญญาเช่า' });
    id = f.recordset[0].ContractId;
  }
  const c = await contractOf(req, id);
  const r = await (await req0()).input('Id', sql.Int, id).query(`
    SELECT x.UnitId, u.UnitCode, u.Description, u.Model, u.SerialNo, u.CalDue, UnitStatus = u.Status,
           x.ReturnedAt, x.Condition, x.DamageNote, x.DamageFee
    FROM dbo.Rt_ContractUnit x JOIN dbo.Rt_Unit u ON u.UnitId = x.UnitId WHERE x.ContractId = @Id ORDER BY u.UnitCode;
    SELECT h.Action, h.Detail, h.ChangedBy, h.At, u.UnitCode
    FROM dbo.Rt_Hist h LEFT JOIN dbo.Rt_Unit u ON u.UnitId = h.UnitId WHERE h.ContractId = @Id ORDER BY h.HistId DESC;`);
  res.json({ ok: true, contract: c, units: cleanAll(r.recordsets[0]), hist: cleanAll(r.recordsets[1]) });
}));

router.get('/calendar', wrap(async (req, res) => {
  const s = scopeOf(req);
  const from = date(req.query.from, 'วันเริ่ม') || today();
  const to = date(req.query.to, 'วันสิ้นสุด') || addDays(from, 89);
  if (to < from) bad('ช่วงวันไม่ถูกต้อง');
  const r = await (await req0()).input('Me', sql.NVarChar(100), s.me).input('F', sql.Date, from).input('T', sql.Date, to).query(`
    SELECT u.UnitId, u.UnitCode, u.Description, u.Status, u.CalDue FROM dbo.Rt_Unit u WHERE u.Status <> 'RETIRED' ORDER BY u.UnitCode;
    SELECT x.UnitId, c.ContractId, c.ContractNo, c.Status, c.StartDate, c.EndDate, ReturnedAt = CAST(x.ReturnedAt AS DATE), c.DaysToEnd,
           Mine = CASE WHEN ${mine('c.CustomerID')} THEN 1 ELSE 0 END, c.CustomerName
    FROM dbo.Rt_ContractUnit x JOIN dbo.v_Rt_Contract c ON c.ContractId = x.ContractId
    WHERE c.Status IN ('BOOKED', 'OUT', 'RETURNED') AND c.StartDate <= @T
      AND COALESCE(CAST(x.ReturnedAt AS DATE), CASE WHEN c.Status = 'OUT' AND c.EndDate < CAST(GETDATE() AS DATE) THEN CAST(GETDATE() AS DATE) ELSE c.EndDate END) >= @F
    ORDER BY x.UnitId, c.StartDate;`);
  /* สัญญาของลูกค้าอื่น : Sale เห็นแค่ว่าเครื่องไม่ว่าง ไม่เห็นเลขสัญญาและชื่อลูกค้า */
  const spans = cleanAll(r.recordsets[1]).map(({ Mine, ...x }) => (Mine ? x : { ...x, ContractId: null, ContractNo: null, CustomerName: null }));
  res.json({ ok: true, from, to, units: cleanAll(r.recordsets[0]), spans });
}));

router.post('/unit', DESK, wrap(async (req, res) => {
  const b = req.body || {};
  const r = await (await req0())
    .input('UnitId', sql.Int, b.id ? idOf(b.id, 'เครื่อง') : null)
    .input('UnitCode', sql.NVarChar(30), str(b.code, 30))
    .input('Description', sql.NVarChar(200), str(b.description, 200))
    .input('Manufacturer', sql.NVarChar(100), str(b.manufacturer, 100))
    .input('Model', sql.NVarChar(100), str(b.model, 100))
    .input('SerialNo', sql.NVarChar(100), str(b.serial, 100))
    .input('CalID', sql.NVarChar(50), str(b.calId, 50))
    .input('DayRate', sql.Decimal(18, 2), num(b.dayRate, 'ค่าเช่ารายวัน', 0) || 0)
    .input('MonthRate', sql.Decimal(18, 2), num(b.monthRate, 'ค่าเช่ารายเดือน', 0) || 0)
    .input('Deposit', sql.Decimal(18, 2), num(b.deposit, 'มัดจำ', 0) || 0)
    .input('CalDue', sql.Date, date(b.calDue, 'วันครบสอบเทียบ'))
    .input('Status', sql.VarChar(10), str(b.status, 10))
    .input('Note', sql.NVarChar(500), str(b.note, 500))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .query(`DECLARE @id INT = @UnitId;
      EXEC dbo.sp_Rt_SaveUnit @UnitId = @id OUTPUT, @UnitCode = @UnitCode, @Description = @Description, @Manufacturer = @Manufacturer,
        @Model = @Model, @SerialNo = @SerialNo, @CalID = @CalID, @DayRate = @DayRate, @MonthRate = @MonthRate, @Deposit = @Deposit,
        @CalDue = @CalDue, @Status = @Status, @Note = @Note, @UserName = @UserName;
      SELECT id = @id;`);
  res.json({ ok: true, id: r.recordset[0].id });
}));

router.post('/book', BOOK, wrap(async (req, res) => {
  const b = req.body || {};
  const cid = str(b.customerId, 20);
  if (!cid) bad('เลือกลูกค้า');
  await assertMine(req, cid);
  const start = date(b.start, 'วันเริ่ม'); const end = date(b.end, 'วันคืน');
  if (!start || !end) bad('กรอกวันเริ่มและวันคืน');
  const r = await (await req0())
    .input('CustomerID', sql.NVarChar(20), cid)
    .input('QNNo', sql.NVarChar(30), str(b.qnNo, 30))
    .input('StartDate', sql.Date, start).input('EndDate', sql.Date, end)
    .input('Units', sql.NVarChar(sql.MAX), unitList(b.units))
    .input('Amount', sql.Decimal(18, 2), num(b.amount, 'ค่าเช่า', 0))
    .input('Deposit', sql.Decimal(18, 2), num(b.deposit, 'มัดจำ', 0))
    .input('LateFeeDay', sql.Decimal(18, 2), num(b.lateFeeDay, 'ค่าปรับต่อวัน', 0))
    .input('ContactName', sql.NVarChar(100), str(b.contact, 100))
    .input('Phone', sql.NVarChar(50), str(b.phone, 50))
    .input('DeliverTo', sql.NVarChar(300), str(b.deliverTo, 300))
    .input('Note', sql.NVarChar(500), str(b.note, 500))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .output('ContractId', sql.Int).output('ContractNo', sql.NVarChar(20))
    .execute('dbo.sp_Rt_Book');
  res.json({ ok: true, id: r.output.ContractId, no: r.output.ContractNo });
}));

router.post('/extend', BOOK, wrap(async (req, res) => {
  const b = req.body || {};
  const id = idOf(b.id, 'สัญญา');
  await contractOf(req, id);
  await (await req0()).input('ContractId', sql.Int, id).input('EndDate', sql.Date, date(b.end, 'วันคืน'))
    .input('AddAmount', sql.Decimal(18, 2), num(b.addAmount, 'ค่าเช่าเพิ่ม', -1e9) || 0)
    .input('Reason', sql.NVarChar(300), str(b.reason, 300)).input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Rt_Extend');
  res.json({ ok: true });
}));

router.post('/cancel', BOOK, wrap(async (req, res) => {
  const b = req.body || {};
  const id = idOf(b.id, 'สัญญา');
  await contractOf(req, id);
  await (await req0()).input('ContractId', sql.Int, id).input('Reason', sql.NVarChar(300), str(b.reason, 300))
    .input('UserName', sql.NVarChar(100), userOf(req)).execute('dbo.sp_Rt_Cancel');
  res.json({ ok: true });
}));

router.post('/checkout', DESK, wrap(async (req, res) => {
  const id = idOf((req.body || {}).id, 'สัญญา');
  await (await req0()).input('ContractId', sql.Int, id).input('UserName', sql.NVarChar(100), userOf(req)).execute('dbo.sp_Rt_CheckOut');
  res.json({ ok: true });
}));

/* รับคืนได้ทีละหลายเครื่องในครั้งเดียว : items = [{ unitId, condition, note, fee }] ทำใน transaction เดียว */
router.post('/return', DESK, wrap(async (req, res) => {
  const b = req.body || {};
  const id = idOf(b.id, 'สัญญา');
  const items = Array.isArray(b.items) ? b.items : [b];
  if (!items.length || items.length > 50) bad('เลือกเครื่องที่รับคืน');
  const when = date(b.date, 'วันคืน');
  const by = userOf(req);
  await inTran(async tx => {
    for (const it of items) {
      const cond = String(it.condition || 'OK').toUpperCase();
      await new sql.Request(tx).input('ContractId', sql.Int, id).input('UnitId', sql.Int, idOf(it.unitId, 'เครื่อง'))
        .input('Condition', sql.VarChar(10), cond).input('DamageNote', sql.NVarChar(500), str(it.note, 500))
        .input('DamageFee', sql.Decimal(18, 2), num(it.fee, 'ค่าเสียหาย', 0) || 0)
        .input('ReturnDate', sql.Date, when).input('UserName', sql.NVarChar(100), by)
        .execute('dbo.sp_Rt_Return');
    }
  });
  const r = await (await req0()).input('Id', sql.Int, id).query('SELECT Status, LateDays, LateFee, DamageFee FROM dbo.v_Rt_Contract WHERE ContractId = @Id');
  res.json({ ok: true, ...r.recordset[0] });
}));

router.post('/invoice', BILL, wrap(async (req, res) => {
  const b = req.body || {};
  const id = idOf(b.id, 'สัญญา');
  await (await req0()).input('ContractId', sql.Int, id).input('InvoiceNo', sql.NVarChar(30), str(b.invoiceNo, 30))
    .input('UserName', sql.NVarChar(100), userOf(req)).execute('dbo.sp_Rt_SetInvoice');
  res.json({ ok: true });
}));

module.exports = { api: router };
