/* บันทึกการติดต่อลูกค้ากลาง (Crm_Activity ใน Database/Crm_Activity.sql)
   โทร เยี่ยม อีเมล LINE ประชุม หมายเหตุ พร้อมวันนัดติดตาม : แสดงในไทม์ไลน์ลูกค้า นับใน KPI ACTIVITY
   นัดที่ถึงกำหนดขึ้นใน "วันนี้ต้องทำ" ของ My Work (crm.js /my-work) จนกว่าจะกดเสร็จหรือบันทึกผลการติดต่อครั้งถัดไป
   Sale บันทึกได้เฉพาะลูกค้าของตัวเอง (assertMine) ชื่อผู้บันทึกมาจากการเข้าระบบ ไม่รับจากหน้าจอ */
const KINDS = ['CALL', 'VISIT', 'EMAIL', 'LINE', 'MEET', 'NOTE'];
const { km } = require('./crmGrowth');

function mount(router, ctx) {
  const { wrap, sql, pool, userOf, str, date, bad, scopeOf, assertMine, t, d } = ctx;
  const today = () => { const x = new Date(); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
  const ymd = v => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10));

  /* แถวเดียวพร้อมรหัสลูกค้า : ใช้ตรวจขอบเขตก่อนแก้ */
  async function rowOf(req, id) {
    const r = (await (await pool()).request().input('Id', sql.Int, id).query(
      'SELECT ActivityID, CustomerNo, CreatedLogin, CreatedBy, DoneAt, VoidAt, NextDate FROM dbo.Crm_Activity WHERE ActivityID = @Id')).recordset[0];
    if (!r) bad('ไม่พบบันทึกการติดต่อ');
    await assertMine(req, t(r.CustomerNo));
    return r;
  }
  const idOf = v => { const x = Number(v); return Number.isInteger(x) && x > 0 ? x : bad('ไม่ระบุบันทึกการติดต่อ'); };

  /* GET /api/crm/activity?cid=   บันทึกการติดต่อของลูกค้า (ใหม่ไปเก่า) + ผู้ติดต่อ + ใบเสนอราคาที่ยังเปิด สำหรับหน้าต่างบันทึก */
  router.get('/activity', wrap(async (req, res) => {
    const cid = str(req.query.cid, 20) || bad('ไม่ระบุลูกค้า');
    await assertMine(req, cid);
    const q = await (await pool()).request().input('Cid', sql.NVarChar(20), cid).query(`
      SET NOCOUNT ON;
      SELECT p.CustomerNo, p.AccountName FROM dbo.Cus_Party p WHERE p.CustomerNo = @Cid;
      SELECT TOP (100) a.ActivityID, a.Kind, ActDate = CONVERT(CHAR(10), a.ActDate, 23), a.ContactID, a.ContactName, a.Subject, a.Detail,
             a.QNNo, NextDate = CONVERT(CHAR(10), a.NextDate, 23), a.NextAction, a.SaleName, a.CreatedBy, a.CreatedLogin,
             CreatedAt = CONVERT(CHAR(16), a.CreatedAt, 120), DoneAt = CONVERT(CHAR(16), a.DoneAt, 120), a.DoneBy,
             VoidAt = CONVERT(CHAR(16), a.VoidAt, 120), a.VoidBy, a.VoidReason, Closed = dbo.fn_Kpi_MonthClosed(a.ActDate)
      FROM dbo.Crm_Activity a WHERE a.CustomerNo = @Cid
      ORDER BY a.ActDate DESC, a.ActivityID DESC;
      SELECT TOP (30) c.ContactID, c.ContactName, c.Position, c.Phone, c.Mobile, c.Email FROM dbo.Cus_Contact c
      JOIN dbo.Cus_Party p ON p.PartyID = c.PartyID
      WHERE p.CustomerNo = @Cid AND c.IsActive = 1 ORDER BY c.IsDefault DESC, c.ContactName;
      SELECT TOP (30) QNNo, QStatus FROM dbo.Qt_Quotation
      WHERE CustomerID = @Cid AND QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO') ORDER BY InquiryDate DESC;`);
    const p = q.recordsets[0][0];
    if (!p) bad('ไม่พบลูกค้า');
    const all = scopeOf(req).seeAll, login = req.user && req.user.login, me = userOf(req);
    const canVoid = r => all || (login && t(r.CreatedLogin) === login) || t(r.CreatedBy) === me;
    res.json({
      cid, name: t(p.AccountName),
      rows: q.recordsets[1].map(r => ({
        id: r.ActivityID, kind: r.Kind, date: d(r.ActDate), contactId: r.ContactID, contact: t(r.ContactName) || '',
        subject: t(r.Subject) || '', detail: t(r.Detail) || '', qn: t(r.QNNo) || '', next: d(r.NextDate), nextAction: t(r.NextAction) || '',
        sale: t(r.SaleName) || '', by: t(r.CreatedBy) || '', at: t(r.CreatedAt),
        doneAt: t(r.DoneAt), doneBy: t(r.DoneBy) || '', voidAt: t(r.VoidAt), voidBy: t(r.VoidBy) || '', voidReason: t(r.VoidReason) || '', canVoid: !!canVoid(r) && !r.VoidAt && !r.Closed, canEdit: !!canVoid(r) && !r.VoidAt && !r.Closed,
      })),
      contacts: q.recordsets[2].map(r => ({
        id: r.ContactID, name: t(r.ContactName) || '', position: t(r.Position) || '', phone: t(r.Mobile) || t(r.Phone) || '', email: t(r.Email) || '',
      })),
      quotes: q.recordsets[3].map(r => ({ no: t(r.QNNo), st: t(r.QStatus) })),
    });
  }));

  /* POST /api/crm/activity  { cid, kind, date, contactId?, contact?, subject, detail?, qn?, next?, nextAction?, closeId? }
     closeId = นัดเดิมที่การติดต่อครั้งนี้ทำแล้ว (ปิดในธุรกรรมเดียวกัน) */
  router.post('/activity', wrap(async (req, res) => {
    const b = req.body || {};
    const cid = str(b.cid, 20) || bad('ไม่ระบุลูกค้า');
    const kind = str(b.kind, 10) || bad('กรุณาเลือกช่องทาง');
    if (!KINDS.includes(kind)) bad('ช่องทางไม่ถูกต้อง');
    const actDate = date(b.date, 'วันที่ติดต่อ') || today();
    if (ymd(actDate) > today()) bad('วันที่ติดต่อต้องไม่เกินวันนี้');
    const subject = str(b.subject, 200) || bad('กรุณาใส่เรื่องที่คุย');
    const detail = str(b.detail, 2000);
    const qn = str(b.qn, 30);
    const next = date(b.next, 'วันนัดติดตาม');
    const nextAction = str(b.nextAction, 200);
    if (next && ymd(next) < ymd(actDate)) bad('วันนัดติดตามต้องไม่ก่อนวันที่ติดต่อ');
    if (nextAction && !next) bad('กรุณาใส่วันนัดติดตาม');
    const contactId = b.contactId == null || b.contactId === '' ? null : idOf(b.contactId);
    let contact = str(b.contact, 150);
    const closeId = b.closeId == null || b.closeId === '' ? null : idOf(b.closeId);
    /* เช็กอินเข้าพบ (มือถือ) : พิกัดตอนกดบันทึก ใช้ได้เฉพาะการเข้าพบของวันนี้ */
    let lat = null, lng = null, acc = null;
    if (b.lat != null && b.lat !== '') {
      if (kind !== 'VISIT') bad('พิกัดใช้กับการเข้าพบเท่านั้น');
      if (ymd(actDate) !== today()) bad('เช็กอินได้เฉพาะการเข้าพบวันนี้');
      lat = Number(b.lat); lng = Number(b.lng); acc = b.acc == null || b.acc === '' ? null : Math.round(Number(b.acc));
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) bad('พิกัดไม่ถูกต้อง');
      if (acc != null && (!Number.isFinite(acc) || acc < 0)) acc = null;
      lat = Math.round(lat * 1e6) / 1e6; lng = Math.round(lng * 1e6) / 1e6;
    }
    const by = userOf(req) || bad('ไม่ทราบชื่อผู้บันทึก กรุณาเข้าระบบใหม่');
    const login = (req.user && req.user.login) || null;
    const sale = (req.user && req.user.saleName) || null;
    await assertMine(req, cid);

    const db = await pool();
    const chk = await db.request().input('Cid', sql.NVarChar(20), cid).input('Qn', sql.NVarChar(30), qn).input('Ct', sql.Int, contactId).query(`
      SET NOCOUNT ON;
      SELECT ok = COUNT(*) FROM dbo.Cus_Party WHERE CustomerNo = @Cid;
      SELECT ok = COUNT(*) FROM dbo.Qt_Quotation WHERE QNNo = @Qn AND CustomerID = @Cid;
      SELECT c.ContactName FROM dbo.Cus_Contact c JOIN dbo.Cus_Party p ON p.PartyID = c.PartyID WHERE c.ContactID = @Ct AND p.CustomerNo = @Cid;`);
    if (!chk.recordsets[0][0].ok) bad('ไม่พบลูกค้า');
    if (qn && !chk.recordsets[1][0].ok) bad('ใบเสนอราคานี้ไม่ใช่ของลูกค้ารายนี้');
    if (contactId) {
      const c = chk.recordsets[2][0];
      if (!c) bad('ผู้ติดต่อนี้ไม่ใช่ของลูกค้ารายนี้');
      contact = contact || t(c.ContactName);
    }
    if (closeId) {
      const old = await rowOf(req, closeId);
      if (t(old.CustomerNo) !== cid) bad('นัดเดิมไม่ใช่ของลูกค้ารายนี้');
    }

    const tx = new sql.Transaction(db);
    await tx.begin();
    try {
      const r = await new sql.Request(tx)
        .input('Cid', sql.NVarChar(30), cid).input('Kind', sql.VarChar(10), kind).input('D', sql.Date, actDate)
        .input('Ct', sql.Int, contactId).input('Cn', sql.NVarChar(150), contact)
        .input('S', sql.NVarChar(200), subject).input('Dt', sql.NVarChar(2000), detail).input('Qn', sql.NVarChar(30), qn)
        .input('Nx', sql.Date, next).input('Na', sql.NVarChar(200), nextAction)
        .input('Sale', sql.NVarChar(100), sale).input('By', sql.NVarChar(100), by).input('Login', sql.NVarChar(100), login)
        .input('Close', sql.Int, closeId)
        .input('La', sql.Decimal(9, 6), lat).input('Lo', sql.Decimal(9, 6), lng).input('Acc', sql.Int, acc).query(`
        DECLARE @id TABLE (ActivityID INT);
        INSERT dbo.Crm_Activity (CustomerNo, Kind, ActDate, ContactID, ContactName, Subject, Detail, QNNo, NextDate, NextAction, SaleName, CreatedBy, CreatedLogin,
                                 GeoLat, GeoLng, GeoAcc)
        OUTPUT inserted.ActivityID INTO @id
        VALUES (@Cid, @Kind, @D, @Ct, @Cn, @S, @Dt, @Qn, @Nx, @Na, @Sale, @By, @Login, @La, @Lo, @Acc);
        /* เช็กอินครั้งแรกที่แม่นพอ (≤ 150 ม.) ตั้งเป็นพิกัดลูกค้า */
        DECLARE @set INT = 0;
        IF @La IS NOT NULL AND ISNULL(@Acc, 0) <= 150
        BEGIN
          UPDATE dbo.Cus_Party SET GeoLat = @La, GeoLng = @Lo, GeoSetBy = @By, GeoSetAt = SYSDATETIME()
          WHERE CustomerNo = @Cid AND GeoLat IS NULL;
          SET @set = @@ROWCOUNT;
        END
        SELECT i.ActivityID, p.GeoLat, p.GeoLng, GeoSetHere = CASE WHEN @set > 0 THEN 1 ELSE 0 END
        FROM @id i CROSS JOIN dbo.Cus_Party p WHERE p.CustomerNo = @Cid;
        IF @Close IS NOT NULL
          UPDATE dbo.Crm_Activity SET DoneAt = SYSDATETIME(), DoneBy = @By
          WHERE ActivityID = @Close AND DoneAt IS NULL AND VoidAt IS NULL;`);
      await tx.commit();
      const x = r.recordset[0];
      const out = { ok: true, id: x.ActivityID };
      if (lat != null) {
        out.geoSet = !!x.GeoSetHere;
        if (x.GeoLat != null && !x.GeoSetHere) out.dist = Math.round(km(lat, lng, Number(x.GeoLat), Number(x.GeoLng)) * 1000);
      }
      res.json(out);
    } catch (e) { await tx.rollback().catch(() => {}); throw e; }
  }));

  /* POST /api/crm/activity/done  { id }   ปิดนัดติดตามโดยไม่บันทึกการติดต่อใหม่ */
  router.post('/activity/done', wrap(async (req, res) => {
    const id = idOf((req.body || {}).id);
    const r = await rowOf(req, id);
    if (r.VoidAt) bad('บันทึกนี้ถูกยกเลิกแล้ว');
    if (!r.NextDate) bad('บันทึกนี้ไม่มีนัดติดตาม');
    if (r.DoneAt) return res.json({ ok: true, id });
    await (await pool()).request().input('Id', sql.Int, id).input('By', sql.NVarChar(100), userOf(req))
      .query('UPDATE dbo.Crm_Activity SET DoneAt = SYSDATETIME(), DoneBy = @By WHERE ActivityID = @Id AND DoneAt IS NULL');
    res.json({ ok: true, id });
  }));

  /* POST /api/crm/activity/edit  { id, kind, date, contactId?, contact?, subject, detail?, qn?, next?, nextAction?, reason? }
     แก้บันทึกที่ลงผิด : ผู้บันทึกเอง หรือผู้ที่เห็นทั้งหมด  เดือนที่ปิด KPI แล้วไม่ได้  ค่าเดิมเก็บใน Crm_ActivityHist */
  router.post('/activity/edit', wrap(async (req, res) => {
    const b = req.body || {};
    const id = idOf(b.id);
    const old = await rowOf(req, id);
    const cid = t(old.CustomerNo);
    const kind = str(b.kind, 10) || bad('กรุณาเลือกช่องทาง');
    if (!KINDS.includes(kind)) bad('ช่องทางไม่ถูกต้อง');
    const actDate = date(b.date, 'วันที่ติดต่อ') || bad('กรุณาใส่วันที่ติดต่อ');
    if (ymd(actDate) > today()) bad('วันที่ติดต่อต้องไม่เกินวันนี้');
    const subject = str(b.subject, 200) || bad('กรุณาใส่เรื่องที่คุย');
    const qn = str(b.qn, 30), next = date(b.next, 'วันนัดติดตาม'), nextAction = str(b.nextAction, 200);
    if (next && ymd(next) < ymd(actDate)) bad('วันนัดติดตามต้องไม่ก่อนวันที่ติดต่อ');
    if (nextAction && !next) bad('กรุณาใส่วันนัดติดตาม');
    const contactId = b.contactId == null || b.contactId === '' ? null : idOf(b.contactId);
    let contact = str(b.contact, 150);
    const db = await pool();
    const chk = await db.request().input('Cid', sql.NVarChar(20), cid).input('Qn', sql.NVarChar(30), qn).input('Ct', sql.Int, contactId).query(`
      SET NOCOUNT ON;
      SELECT ok = COUNT(*) FROM dbo.Qt_Quotation WHERE QNNo = @Qn AND CustomerID = @Cid;
      SELECT c.ContactName FROM dbo.Cus_Contact c JOIN dbo.Cus_Party p ON p.PartyID = c.PartyID WHERE c.ContactID = @Ct AND p.CustomerNo = @Cid;`);
    if (qn && !chk.recordsets[0][0].ok) bad('ใบเสนอราคานี้ไม่ใช่ของลูกค้ารายนี้');
    if (contactId) { const ct = chk.recordsets[1][0]; if (!ct) bad('ผู้ติดต่อนี้ไม่ใช่ของลูกค้ารายนี้'); contact = contact || t(ct.ContactName); }
    await db.request().input('Id', sql.Int, id).input('Kind', sql.VarChar(10), kind).input('ActDate', sql.Date, actDate)
      .input('ContactID', sql.Int, contactId).input('ContactName', sql.NVarChar(150), contact)
      .input('Subject', sql.NVarChar(200), subject).input('Detail', sql.NVarChar(2000), str(b.detail, 2000)).input('QNNo', sql.NVarChar(30), qn)
      .input('NextDate', sql.Date, next).input('NextAction', sql.NVarChar(200), nextAction)
      .input('User', sql.NVarChar(100), userOf(req)).input('Login', sql.NVarChar(100), (req.user && req.user.login) || null)
      .input('CanAll', sql.Bit, scopeOf(req).seeAll ? 1 : 0).input('Reason', sql.NVarChar(300), str(b.reason, 300))
      .execute('dbo.sp_Crm_EditActivity');
    res.json({ ok: true, id });
  }));

  /* POST /api/crm/activity/void  { id, reason }   ยกเลิกบันทึกที่ผิด (ไม่ลบ) : ผู้บันทึกเอง หรือผู้ที่เห็นทั้งหมด  เดือนที่ปิด KPI แล้วไม่ได้ */
  router.post('/activity/void', wrap(async (req, res) => {
    const b = req.body || {};
    const id = idOf(b.id);
    const reason = str(b.reason, 200) || bad('กรุณาใส่เหตุผลที่ยกเลิก');
    await rowOf(req, id);
    await (await pool()).request().input('Id', sql.Int, id).input('Reason', sql.NVarChar(200), reason)
      .input('User', sql.NVarChar(100), userOf(req)).input('Login', sql.NVarChar(100), (req.user && req.user.login) || null)
      .input('CanAll', sql.Bit, scopeOf(req).seeAll ? 1 : 0)
      .execute('dbo.sp_Crm_VoidActivity');
    res.json({ ok: true, id });
  }));
}

module.exports = { mount, KINDS };
