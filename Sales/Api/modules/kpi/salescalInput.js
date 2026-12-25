/* ข้อมูล KPI เซลล์สอบเทียบที่ระบบยังไม่มี (Database/Kpi_SalesCal.sql) : หน้า /kpi/salescal.html
   On-site   : เซลล์บันทึกงานของตัวเอง ติ๊กเตรียมครบ 5 ข้อ  ผู้จัดการเห็น / แก้ได้ทุกคน
   Road Map  : ผู้จัดการ / ผู้ดูแลระบบ ตั้งหัวข้อของแต่ละคนและบันทึกวันที่อบรมแล้ว  เซลล์เห็นของตัวเอง
   Cert ผิด  : ผู้จัดการระบุว่าใบรับรองที่ยกเลิกเกิดจากฝ่ายขายหรือไม่ และยอดเงิน
   รายงาน QA : ผู้จัดการ / ผู้ดูแลระบบ กรอก % Cert. Error และ % Complaint รายเดือน + ทั้งปี (Average %) และผล Questionnaire (ข้อ 2.1 2.2 2.4)  ว่าง = ยังไม่มีข้อมูล ไม่ใช่ 0
   Part D/E  : ผู้จัดการ / ผู้ดูแลระบบ กรอกสถิติหยุดงานและวินัยรายเดือน (ข้อมูลฝ่ายบุคคล)  เซลล์ดูได้เฉพาะของตัวเอง
   ค่าเดิมก่อนแก้ / ยกเลิกอยู่ใน Kpi_SalesCalHist (แสดงในรายงานแต่ละโมดูลที่ /ops/)
   เส้นทางยังเป็น /api/crm/... เพราะ Sale ต้องบันทึกงานของตัวเองได้ ส่วน /api/kpi เปิดเฉพาะผู้จัดการ (server.js ต่อ router นี้ที่ /api/crm) */
const express = require('express');
const { sql, pool } = require('../../db');
const { userOf, str, num, date, bad, wrap } = require('../../routes/util');
const { scopeOf, mine, assertMine } = require('../../routes/scope');
const { has, MANAGERS } = require('../../routes/auth');
const { minSurvey, criteria } = require('./salescal');

const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? 0 : Number(v);
const d = v => v == null ? null : String(v).slice(0, 10);

function mount(router) {
  const isMgr = req => has(req.user, ...MANAGERS);
  const canPlan = req => has(req.user, ...MANAGERS, 'ADMIN');
  const SK = c => `REPLACE(REPLACE(LOWER(${c}), N' ', N''), N'.', N'')`;
  const bit = v => (v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0);

  /* GET /api/crm/salescal?year=   งาน On-site หัวข้อ Road Map และใบรับรองที่ยกเลิกของปี */
  router.get('/salescal', wrap(async (req, res) => {
    const now = new Date().getFullYear();
    const year = req.query.year ? num(req.query.year, 'ปี', 2000, now + 1) : now;
    const sc = scopeOf(req);
    const q = await (await pool()).request().input('Y', sql.SmallInt, year).input('Me', sql.NVarChar(100), sc.me).query(`
      SELECT j.JobId, D = CONVERT(CHAR(10), j.OnSiteDate, 23), j.CustomerID, CustomerName = p.NameTH, j.QNNo, j.SaleName,
             j.ChkDate, j.ChkPin, j.ChkTrain, j.ChkList, j.ChkOther, j.Note, j.CreatedBy, Closed = dbo.fn_Kpi_MonthClosed(j.OnSiteDate)
      FROM dbo.Kpi_OnSiteJob j LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = j.CustomerID
      WHERE j.IsVoid = 0 AND YEAR(j.OnSiteDate) = @Y AND (@Me IS NULL OR ${SK('j.SaleName')} = @Me)
      ORDER BY j.OnSiteDate DESC, j.JobId DESC;
      SELECT r.TopicId, r.KpiYear, r.SaleName, r.Topic, r.DueMonth, Done = CONVERT(CHAR(10), r.DoneDate, 23), r.Note,
             Closed = dbo.fn_Kpi_MonthClosed(DATEFROMPARTS(r.KpiYear, r.DueMonth, 1))
      FROM dbo.Kpi_RoadMap r
      WHERE r.IsVoid = 0 AND r.KpiYear = @Y AND (@Me IS NULL OR ${SK('r.SaleName')} = @Me)
      ORDER BY r.SaleName, r.DueMonth, r.Topic;
      SELECT TOP (500) c.DeliveryID, D = CONVERT(CHAR(10), c.SentDate, 23), c.CustomerID, c.CalID, c.ReceiveNo, c.CertNo, c.VoidReason,
             c.SalesCaused, c.ErrValue, c.CauseBy, Item = it.Amt, Sale = it.Sale, Closed = dbo.fn_Kpi_MonthClosed(c.SentDate)
      FROM dbo.St_CertDelivery c
      OUTER APPLY (SELECT Amt = SUM(x.UnitPrice), Sale = MIN(x.ControlBy) FROM dbo.St_ItemTrack x WHERE x.CalID = c.CalID AND x.ReceiveNo = c.ReceiveNo) it
      WHERE c.IsVoid = 1 AND YEAR(c.SentDate) = @Y AND ${mine('c.CustomerID')}
      ORDER BY c.SentDate DESC, c.DeliveryID DESC;
      SELECT p.SaleName FROM dbo.Kpi_SalesPerson p
      OUTER APPLY dbo.fn_Kpi_SaleGroupAt(p.SaleName, GETDATE()) g
      WHERE p.IsActive = 1 AND ISNULL(g.GroupCode, 'G1') = 'G1' ORDER BY p.SaleName`);
    const me = userOf(req), mgr = isMgr(req);
    const key = s => String(s || '').toLowerCase().replace(/[\s.]+/g, '');
    res.json({
      year, isMgr: mgr, canPlan: canPlan(req), mySale: sc.sale, ...criteria(),
      onsite: q.recordsets[0].map(r => ({
        id: n(r.JobId), date: d(r.D), cid: t(r.CustomerID), cust: t(r.CustomerName) || '', qn: t(r.QNNo) || '', sale: t(r.SaleName),
        chk: { date: !!r.ChkDate, pin: !!r.ChkPin, train: !!r.ChkTrain, list: !!r.ChkList, other: !!r.ChkOther },
        ok: !!(r.ChkDate && r.ChkPin && r.ChkTrain && r.ChkList && r.ChkOther), note: t(r.Note) || '', by: t(r.CreatedBy) || '',
        canEdit: !r.Closed && (mgr || t(r.CreatedBy) === me || (sc.me && key(r.SaleName) === sc.me)),
      })),
      roadmap: q.recordsets[1].map(r => ({
        id: n(r.TopicId), year: n(r.KpiYear), sale: t(r.SaleName), topic: t(r.Topic), month: n(r.DueMonth),
        done: d(r.Done) || '', note: t(r.Note) || '', canEdit: !r.Closed && canPlan(req),
      })),
      certs: q.recordsets[2].map(r => ({
        id: n(r.DeliveryID), date: d(r.D), cid: t(r.CustomerID) || '', calid: t(r.CalID), rn: t(r.ReceiveNo), cert: t(r.CertNo),
        reason: t(r.VoidReason) || '', sales: r.SalesCaused == null ? null : !!r.SalesCaused, value: r.ErrValue == null ? null : Number(r.ErrValue),
        item: r.Item == null ? null : Number(r.Item), sale: t(r.Sale) || '', by: t(r.CauseBy) || '', canEdit: !r.Closed && mgr,
      })),
      sales: q.recordsets[3].map(r => t(r.SaleName)),
    });
  }));

  /* POST /api/crm/onsite  {id?, date, cid, qn, sale, chk:{date,pin,train,list,other}, note, reason} */
  router.post('/onsite', wrap(async (req, res) => {
    const b = req.body || {}, sc = scopeOf(req), c = b.chk || {};
    const id = b.id == null || b.id === '' ? null : num(b.id, 'งาน', 1);
    const cid = str(b.cid, 20) || bad('กรุณาระบุรหัสลูกค้า');
    await assertMine(req, cid);
    /* เซลล์บันทึกได้เฉพาะงานของตัวเอง */
    const sale = sc.seeAll ? str(b.sale, 100) : (sc.sale || bad('บัญชีนี้ยังไม่ผูกชื่อเซลล์'));
    const r = await (await pool()).request()
      .input('JobId', sql.Int, id)
      .input('OnSiteDate', sql.Date, date(b.date, 'วันที่ออกงาน') || bad('กรุณาใส่วันที่ออกงาน'))
      .input('CustomerID', sql.NVarChar(20), cid)
      .input('QNNo', sql.NVarChar(30), str(b.qn, 30))
      .input('SaleName', sql.NVarChar(100), sale)
      .input('ChkDate', sql.Bit, bit(c.date)).input('ChkPin', sql.Bit, bit(c.pin)).input('ChkTrain', sql.Bit, bit(c.train))
      .input('ChkList', sql.Bit, bit(c.list)).input('ChkOther', sql.Bit, bit(c.other))
      .input('Note', sql.NVarChar(500), str(b.note, 500))
      .input('User', sql.NVarChar(100), userOf(req)).input('IsMgr', sql.Bit, isMgr(req) ? 1 : 0)
      .input('Reason', sql.NVarChar(300), str(b.reason, 300))
      .execute('dbo.sp_Kpi_SaveOnSite');
    res.json({ ok: true, id: r.recordset[0].JobId });
  }));

  router.post('/onsite-void', wrap(async (req, res) => {
    const b = req.body || {};
    await (await pool()).request()
      .input('JobId', sql.Int, num(b.id, 'งาน', 1) || bad('ไม่ระบุงาน'))
      .input('Reason', sql.NVarChar(300), str(b.reason, 300))
      .input('User', sql.NVarChar(100), userOf(req)).input('IsMgr', sql.Bit, isMgr(req) ? 1 : 0)
      .execute('dbo.sp_Kpi_VoidOnSite');
    res.json({ ok: true });
  }));

  /* POST /api/crm/roadmap  {id?, year, sale, topic, month, done, note, reason}  ผู้จัดการ / ผู้ดูแลระบบ */
  router.post('/roadmap', wrap(async (req, res) => {
    if (!canPlan(req)) return res.status(403).json({ ok: false, error: 'ตั้งหัวข้อ Road Map ได้เฉพาะผู้จัดการและผู้ดูแลระบบ' });
    const b = req.body || {};
    const r = await (await pool()).request()
      .input('TopicId', sql.Int, b.id == null || b.id === '' ? null : num(b.id, 'หัวข้อ', 1))
      .input('KpiYear', sql.SmallInt, num(b.year, 'ปี', 2000, 2100) || bad('กรุณาระบุปี'))
      .input('SaleName', sql.NVarChar(100), str(b.sale, 100) || bad('กรุณาเลือกเซลล์'))
      .input('Topic', sql.NVarChar(200), str(b.topic, 200))
      .input('DueMonth', sql.TinyInt, num(b.month, 'เดือน', 1, 12) || bad('กรุณาเลือกเดือนที่ถึงกำหนด'))
      .input('DoneDate', sql.Date, date(b.done, 'วันที่อบรม'))
      .input('Note', sql.NVarChar(300), str(b.note, 300))
      .input('User', sql.NVarChar(100), userOf(req))
      .input('Reason', sql.NVarChar(300), str(b.reason, 300))
      .execute('dbo.sp_Kpi_SaveRoadMap');
    res.json({ ok: true, id: r.recordset[0].TopicId });
  }));

  router.post('/roadmap-void', wrap(async (req, res) => {
    if (!canPlan(req)) return res.status(403).json({ ok: false, error: 'ตั้งหัวข้อ Road Map ได้เฉพาะผู้จัดการและผู้ดูแลระบบ' });
    const b = req.body || {};
    await (await pool()).request()
      .input('TopicId', sql.Int, num(b.id, 'หัวข้อ', 1) || bad('ไม่ระบุหัวข้อ'))
      .input('Reason', sql.NVarChar(300), str(b.reason, 300))
      .input('User', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Kpi_VoidRoadMap');
    res.json({ ok: true });
  }));

  /* POST /api/crm/cert-cause  {id, sales: true/false, value, reason}  ผู้จัดการ */
  router.post('/cert-cause', wrap(async (req, res) => {
    if (!isMgr(req)) return res.status(403).json({ ok: false, error: 'ระบุสาเหตุใบรับรองผิดได้เฉพาะผู้จัดการ' });
    const b = req.body || {};
    if (b.sales !== true && b.sales !== false) bad('กรุณาระบุว่าผิดจากฝ่ายขายหรือไม่');
    await (await pool()).request()
      .input('DeliveryID', sql.Int, num(b.id, 'รายการ', 1) || bad('ไม่ระบุรายการ'))
      .input('SalesCaused', sql.Bit, b.sales ? 1 : 0)
      .input('ErrValue', sql.Decimal(18, 2), num(b.value, 'ยอดเงิน', 0))
      .input('User', sql.NVarChar(100), userOf(req))
      .input('Reason', sql.NVarChar(300), str(b.reason, 300))
      .execute('dbo.sp_Kpi_MarkCertError');
    res.json({ ok: true });
  }));

  /* ---------- รายงาน QA (ข้อ 2.1 2.2 2.4) ---------- */
  const QA = { CertErrPct: '% Cert. Error', ComplaintPct: '% Complaint', SvPeople: 'จำนวนผู้ตอบ', SvSum: 'ผลรวมคะแนน', SvAnswers: 'จำนวนคำตอบ' };
  const PCT = ['CertErrPct', 'ComplaintPct'];
  const pct = (v, label) => num(v, label, 0, 100);
  const SYS = { SYS_CERT: 'CertAll', SYS_ERR: 'CertErr', SYS_CMP: 'Complaint' };

  /* GET /api/crm/qa?year=&sale=   ที่กรอกไว้ + จำนวนฉบับที่ระบบนับเอง (ไว้เทียบ ไม่ใช้คิดเกรด) + ฐานลูกค้าปีก่อน */
  router.get('/qa', wrap(async (req, res) => {
    const now = new Date().getFullYear();
    const year = req.query.year ? num(req.query.year, 'ปี', 2000, now + 1) : now;
    const sc = scopeOf(req);
    const sale = sc.seeAll ? str(req.query.sale, 100) : (sc.sale || bad('บัญชีนี้ยังไม่ผูกชื่อเซลล์'));
    const p = await pool();
    const q = await p.request().input('Y', sql.SmallInt, year).input('S', sql.NVarChar(100), sale).query(`
      SELECT KpiMonth, ${Object.keys(QA).join(', ')}, UpdatedBy, At = CONVERT(CHAR(16), UpdatedAt, 120) FROM dbo.Kpi_QaMonth WHERE KpiYear = @Y AND SaleName = @S;
      SELECT M = KpiMonth FROM dbo.Kpi_MonthGate WHERE Status = 'C' AND KpiYear = @Y;
      SELECT Y = YEAR(GETDATE()), M = MONTH(GETDATE());
      SELECT ${PCT.join(', ')}, UpdatedBy, At = CONVERT(CHAR(16), UpdatedAt, 120) FROM dbo.Kpi_QaYear WHERE KpiYear = @Y AND SaleName = @S;`);
    const cur = q.recordsets[2][0], closed = new Set(q.recordsets[1].map(r => r.M));
    const months = Array.from({ length: 12 }, (_, i) => ({ m: i + 1, closed: closed.has(i + 1), future: year > cur.Y || (year === cur.Y && i + 1 > cur.M), sys: {} }));
    for (const r of q.recordsets[0]) {
      const x = months[r.KpiMonth - 1];
      for (const c of Object.keys(QA)) x[c] = r[c] == null ? null : Number(r[c]);
      x.by = t(r.UpdatedBy) || ''; x.at = t(r.At) || '';
    }
    const yr = q.recordsets[3][0] || {}, whole = { closed: closed.has(12), future: year > cur.Y, by: t(yr.UpdatedBy) || '', at: t(yr.At) || '' };
    for (const c of PCT) whole[c] = yr[c] == null ? null : Number(yr[c]);
    let base = null;
    if (year <= cur.Y) {
      const s = await p.request().input('Year', sql.SmallInt, year).execute('dbo.sp_Kpi_SalesCal');
      for (const r of s.recordsets[0]) {
        if (r.SaleName !== sale) continue;
        if (r.Code === 'BCUST') base = Number(r.Val);
        else if (SYS[r.Code] && r.M > 0) months[r.M - 1].sys[SYS[r.Code]] = Number(r.Val);
      }
    }
    res.json({ year, sale, canEdit: canPlan(req), months, whole, base, minPeople: minSurvey(base) });
  }));

  /* POST /api/crm/qa  {year, sale, months:[{m, CertErrPct, ComplaintPct, SvPeople, SvSum, SvAnswers}], whole:{CertErrPct, ComplaintPct}, reason}  ผู้จัดการ / ผู้ดูแลระบบ
     หน่วย % ตามรายงาน QA (0.12 = 0.12%)  ช่องว่าง / null = ยังไม่มีข้อมูล   0 = QA รายงาน 0   ไม่ส่ง whole = ไม่แตะ % ทั้งปี */
  router.post('/qa', wrap(async (req, res) => {
    if (!canPlan(req)) return res.status(403).json({ ok: false, error: 'บันทึกตัวเลขจากรายงาน QA ได้เฉพาะผู้จัดการและผู้ดูแลระบบ' });
    const b = req.body || {};
    if (!Array.isArray(b.months) || b.months.length > 12) bad('ข้อมูลรายเดือนไม่ถูกต้อง');
    const rows = b.months.map(x => {
      const o = { m: num(x && x.m, 'เดือน', 1, 12) || bad('เดือนไม่ถูกต้อง') };
      for (const [c, label] of Object.entries(QA)) {
        o[c] = PCT.includes(c) ? pct(x[c], label) : num(x[c], label, 0, 999999);
        if (o[c] != null && c !== 'SvSum' && !PCT.includes(c) && !Number.isInteger(o[c])) bad(label + 'ต้องเป็นจำนวนเต็ม');
      }
      return o;
    });
    if (new Set(rows.map(x => x.m)).size !== rows.length) bad('มีเดือนซ้ำ');
    const whole = b.whole ? Object.fromEntries(PCT.map(c => [c, pct(b.whole[c], QA[c] + ' ทั้งปี')])) : null;
    const r = await (await pool()).request()
      .input('KpiYear', sql.SmallInt, num(b.year, 'ปี', 2000, 2100) || bad('กรุณาระบุปี'))
      .input('SaleName', sql.NVarChar(100), str(b.sale, 100) || bad('กรุณาเลือกเซลล์'))
      .input('Json', sql.NVarChar(sql.MAX), JSON.stringify(rows))
      .input('YearJson', sql.NVarChar(sql.MAX), whole && JSON.stringify(whole))
      .input('User', sql.NVarChar(100), userOf(req))
      .input('Reason', sql.NVarChar(300), str(b.reason, 300))
      .execute('dbo.sp_Kpi_SaveQaMonth');
    res.json({ ok: true, changed: r.recordset[0].Changed, wholeChanged: !!r.recordset[0].YearChanged });
  }));

  /* ---------- Part D/E : หยุดงานและวินัย ---------- */
  const HR = ['Late', 'SickCert', 'SickNoCert', 'BizAdv', 'BizNoAdv', 'UnpaidAdv', 'UnpaidNoAdv', 'OtherLeave', 'Vacation', 'Ordain', 'WarnVerbal', 'WarnWritten', 'Suspend'];

  /* GET /api/crm/hr?year=&sale=   ตัวเลขรายเดือนของคนหนึ่ง สิทธิ์ลาพักร้อน และตัวคูณตัดคะแนน */
  router.get('/hr', wrap(async (req, res) => {
    const now = new Date().getFullYear();
    const year = req.query.year ? num(req.query.year, 'ปี', 2000, now + 1) : now;
    const sc = scopeOf(req);
    const sale = sc.seeAll ? str(req.query.sale, 100) : (sc.sale || bad('บัญชีนี้ยังไม่ผูกชื่อเซลล์'));
    const q = await (await pool()).request().input('Y', sql.SmallInt, year).input('S', sql.NVarChar(100), sale).query(`
      SELECT KpiMonth, ${HR.join(', ')}, UpdatedBy, At = CONVERT(CHAR(16), UpdatedAt, 120) FROM dbo.Kpi_HrMonth WHERE KpiYear = @Y AND SaleName = @S ORDER BY KpiMonth;
      SELECT VacationRight FROM dbo.Kpi_HrYear WHERE KpiYear = @Y AND SaleName = @S;
      SELECT Code, Part, Label, Unit, Factor FROM dbo.Kpi_HrFactor ORDER BY SortNo;
      SELECT M = KpiMonth FROM dbo.Kpi_MonthGate WHERE Status = 'C' AND KpiYear = @Y;`);
    const months = Array.from({ length: 12 }, (_, i) => ({ m: i + 1 }));
    for (const r of q.recordsets[0]) { const x = months[r.KpiMonth - 1]; for (const c of HR) x[c] = Number(r[c]); x.by = t(r.UpdatedBy) || ''; x.at = t(r.At) || ''; }
    const closed = new Set(q.recordsets[3].map(r => r.M));
    months.forEach(x => { x.closed = closed.has(x.m); });
    res.json({ year, sale, canEdit: canPlan(req), months,
      vacRight: q.recordsets[1][0] ? Number(q.recordsets[1][0].VacationRight) : 10,
      factors: q.recordsets[2].map(r => ({ code: t(r.Code), part: t(r.Part), label: t(r.Label), unit: t(r.Unit), factor: Number(r.Factor) })) });
  }));

  /* POST /api/crm/hr  {year, sale, months:[{m, Late, ...}], vacRight, reason}  ผู้จัดการ / ผู้ดูแลระบบ */
  router.post('/hr', wrap(async (req, res) => {
    if (!canPlan(req)) return res.status(403).json({ ok: false, error: 'บันทึกสถิติหยุดงานและวินัยได้เฉพาะผู้จัดการและผู้ดูแลระบบ' });
    const b = req.body || {};
    if (!Array.isArray(b.months) || b.months.length > 12) bad('ข้อมูลรายเดือนไม่ถูกต้อง');
    const rows = b.months.map(x => {
      const o = { m: num(x && x.m, 'เดือน', 1, 12) || bad('เดือนไม่ถูกต้อง') };
      for (const c of HR) o[c] = num(x[c], 'จำนวน', 0, 99) || 0;
      return o;
    });
    const r = await (await pool()).request()
      .input('KpiYear', sql.SmallInt, num(b.year, 'ปี', 2000, 2100) || bad('กรุณาระบุปี'))
      .input('SaleName', sql.NVarChar(100), str(b.sale, 100) || bad('กรุณาเลือกเซลล์'))
      .input('Json', sql.NVarChar(sql.MAX), JSON.stringify(rows))
      .input('VacationRight', sql.Decimal(6, 2), num(b.vacRight, 'สิทธิ์ลาพักร้อน', 0, 60))
      .input('User', sql.NVarChar(100), userOf(req))
      .input('Reason', sql.NVarChar(300), str(b.reason, 300))
      .execute('dbo.sp_Kpi_SaveHrMonth');
    res.json({ ok: true, changed: r.recordset[0].Changed });
  }));

  /* POST /api/crm/hr-factor  {factors:[{code, factor}], reason}  ผู้จัดการ (GM / MD / SALES_MGR) */
  router.post('/hr-factor', wrap(async (req, res) => {
    if (!isMgr(req)) return res.status(403).json({ ok: false, error: 'แก้ตัวคูณตัดคะแนนได้เฉพาะผู้จัดการ' });
    const b = req.body || {};
    if (!Array.isArray(b.factors) || !b.factors.length) bad('ไม่มีตัวคูณ');
    const rows = b.factors.map(x => ({ Code: str(x && x.code, 12) || bad('รายการไม่ถูกต้อง'), Factor: num(x.factor, 'ตัวคูณ', 0, 100) }));
    await (await pool()).request()
      .input('Json', sql.NVarChar(sql.MAX), JSON.stringify(rows))
      .input('User', sql.NVarChar(100), userOf(req))
      .input('Reason', sql.NVarChar(300), str(b.reason, 300))
      .execute('dbo.sp_Kpi_SaveHrFactor');
    res.json({ ok: true });
  }));
}

const router = express.Router();
mount(router);
module.exports = router;
