/* เป้าลูกค้าหลัก การเช็กอินเข้าพบ และการข้ามงานแนะนำ (ตารางใน Database/Sales_Growth.sql ขั้น 61)
   GET  /api/crm/account-plan?year=           เป้ายอดต่อปีของลูกค้าหลักเทียบยอดจริง (v_Cus_AccountPlan) Sale เห็นลูกค้าของตัวเอง
   POST /api/crm/account-plan  { cid, year, target, note? }   ตั้ง / แก้เป้า (ผู้จัดการ หรือ Sale ที่ดูแลลูกค้า)
   POST /api/crm/account-plan-delete { cid, year }
   POST /api/crm/activity/photo?id=           รูปประกอบการเข้าพบ (JPG / PNG ไม่เกิน 5 MB) เฉพาะบันทึกที่ตัวเองสร้าง
   GET  /api/crm/activity/photo?id=           เปิดรูป
   GET  /api/crm/nearby?lat=&lng=&km=         ลูกค้าของฉันที่มีพิกัด เรียงตามระยะทาง (คำนวณที่เซิร์ฟเวอร์ ไม่ส่งพิกัดออกนอก)
   POST /api/crm/customer-geo { cid, lat, lng } | { cid, clear: true }   ตั้ง / ล้างพิกัดลูกค้า
   GET  /api/crm/visits?from=&to=&sale=       รายงานการเข้าพบ (VISIT) พร้อมระยะจากพิกัดลูกค้า
   POST /api/crm/suggest-dismiss { kind, ref, days, reason? }   ข้ามงานแนะนำไว้ 7 / 30 / 90 วัน (ของผู้ใช้คนนั้นเท่านั้น)
   พิกัดถูกเก็บเฉพาะตอนผู้ใช้กดเช็กอินเอง ระบบไม่ติดตามตำแหน่ง */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');

const FILES_DIR = path.resolve(process.env.FILES_DIR || path.join(__dirname, '..', '..', 'storage'));
const MAX_PHOTO = 5 * 1024 * 1024;
const SUGGEST_KINDS = ['WINBACK', 'CROSS', 'RECALL', 'ACCOUNT', 'OPENED'];

function sniff(buf) {
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a) return ['image/png', '.png'];
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return ['image/jpeg', '.jpg'];
  return null;
}
/* ระยะทางบนผิวโลก (กม.) */
function km(lat1, lng1, lat2, lng2) {
  const r = Math.PI / 180, a = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lng2 - lng1) * r / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}
function geo(lat, lng, bad) {
  const a = Number(lat), b = Number(lng);
  if (lat == null || lng == null || lat === '' || lng === '' || !Number.isFinite(a) || !Number.isFinite(b) || a < -90 || a > 90 || b < -180 || b > 180) bad('พิกัดไม่ถูกต้อง');
  return [Math.round(a * 1e6) / 1e6, Math.round(b * 1e6) / 1e6];
}
/* สถานะเทียบเป้าตามสัดส่วนเวลาที่ผ่านไปของปี */
function pace(target, actual, elapsed) {
  const expected = target * Math.max(0, Math.min(1, elapsed));
  if (actual >= target) return ['DONE', expected];
  if (!expected) return ['ON', expected];
  const r = actual / expected;
  return [r >= 0.9 ? 'ON' : r >= 0.6 ? 'BEHIND' : 'FAR', expected];
}

function mount(router, ctx) {
  const { wrap, sql, pool, userOf, str, date, bad, scopeOf, mine, assertMine, t, n, d } = ctx;
  const m2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const yearOf = v => { const y = Number(v || new Date().getFullYear()); return Number.isInteger(y) && y >= 2020 && y <= 2100 ? y : bad('ปีไม่ถูกต้อง'); };

  /* ---------- เป้าลูกค้าหลัก ---------- */
  async function planRows(me, year) {
    const q = await (await pool()).request().input('Me', sql.NVarChar(100), me).input('Y', sql.SmallInt, year).query(`
      SELECT v.CustomerNo, v.AccountName, v.Sale, v.Sale2, v.PlanYear, v.Target, v.Note, v.UpdatedBy, At = CONVERT(CHAR(10), v.UpdatedAt, 23),
             v.Elapsed, v.Actual, v.PrevSame, v.PrevYear, LastDate = CONVERT(CHAR(10), v.LastDate, 23),
             v.OpenQuote, v.OpenQuoteN, v.RecallDue, v.RecallDueN
      FROM dbo.v_Cus_AccountPlan v
      WHERE v.PlanYear = @Y AND ${mine('v.CustomerNo')}
      ORDER BY v.Target DESC`);
    const LBL = { DONE: 'ถึงเป้าแล้ว', ON: 'ตามแผน', BEHIND: 'ช้ากว่าแผน', FAR: 'ห่างแผนมาก' };
    return q.recordset.map(r => {
      const target = m2(r.Target), actual = m2(r.Actual), [st, expected] = pace(target, actual, Number(r.Elapsed) || 0);
      return {
        cid: t(r.CustomerNo), cust: t(r.AccountName), sale: t(r.Sale) || '', sale2: t(r.Sale2) || '', year: r.PlanYear,
        target, note: t(r.Note) || '', by: t(r.UpdatedBy) || '', at: d(r.At),
        actual, expected: m2(expected), gap: m2(Math.max(0, target - actual)), behind: m2(Math.max(0, expected - actual)),
        pct: target ? Math.round(actual * 1000 / target) / 10 : null, prevSame: m2(r.PrevSame), prevYear: m2(r.PrevYear),
        growth: n(r.PrevSame) > 0 ? Math.round((actual - n(r.PrevSame)) * 1000 / n(r.PrevSame)) / 10 : null,
        last: d(r.LastDate), openQuote: m2(r.OpenQuote), openQuoteN: r.OpenQuoteN || 0, recallDue: m2(r.RecallDue), recallDueN: r.RecallDueN || 0,
        st, stText: LBL[st],
      };
    });
  }
  router.get('/account-plan', wrap(async (req, res) => {
    const year = yearOf(req.query.year);
    const sc = scopeOf(req);
    res.json({ ok: true, year, seeAll: sc.seeAll, canEdit: true, rows: await planRows(sc.me, year) });
  }));
  router.post('/account-plan', wrap(async (req, res) => {
    const b = req.body || {};
    const cid = str(b.cid, 30) || bad('ไม่ระบุลูกค้า');
    const year = yearOf(b.year);
    const target = Number(b.target);
    if (!Number.isFinite(target) || target <= 0 || target > 1e11) bad('เป้ายอดต้องมากกว่า 0');
    const note = str(b.note, 500);
    await assertMine(req, cid);
    const db = await pool();
    const ok = (await db.request().input('C', sql.NVarChar(30), cid).query('SELECT n = COUNT(*) FROM dbo.Cus_Party WHERE CustomerNo = @C')).recordset[0].n;
    if (!ok) bad('ไม่พบลูกค้า');
    await db.request().input('C', sql.NVarChar(30), cid).input('Y', sql.SmallInt, year).input('T', sql.Decimal(18, 2), m2(target))
      .input('N', sql.NVarChar(500), note).input('By', sql.NVarChar(100), userOf(req) || bad('ไม่ทราบชื่อผู้บันทึก')).query(`
        UPDATE dbo.Cus_AccountPlan SET Target = @T, Note = @N, UpdatedBy = @By, UpdatedAt = SYSDATETIME() WHERE CustomerNo = @C AND PlanYear = @Y;
        IF @@ROWCOUNT = 0 INSERT dbo.Cus_AccountPlan (CustomerNo, PlanYear, Target, Note, UpdatedBy) VALUES (@C, @Y, @T, @N, @By);`);
    res.json({ ok: true });
  }));
  router.post('/account-plan-delete', wrap(async (req, res) => {
    const b = req.body || {};
    const cid = str(b.cid, 30) || bad('ไม่ระบุลูกค้า');
    const year = yearOf(b.year);
    await assertMine(req, cid);
    const r = await (await pool()).request().input('C', sql.NVarChar(30), cid).input('Y', sql.SmallInt, year)
      .query('DELETE dbo.Cus_AccountPlan WHERE CustomerNo = @C AND PlanYear = @Y; SELECT n = @@ROWCOUNT;');
    if (!r.recordset[0].n) bad('ไม่พบเป้าของลูกค้ารายนี้ในปีนั้น');
    res.json({ ok: true });
  }));

  /* ---------- รูปประกอบการเข้าพบ ---------- */
  async function actOf(req, id) {
    const r = (await (await pool()).request().input('Id', sql.Int, id).query(
      'SELECT ActivityID, CustomerNo, CreatedBy, CreatedLogin, PhotoPath, PhotoType, VoidAt FROM dbo.Crm_Activity WHERE ActivityID = @Id')).recordset[0];
    if (!r) bad('ไม่พบบันทึกการติดต่อ');
    await assertMine(req, t(r.CustomerNo));
    return r;
  }
  const idOf = v => { const x = Number(v); return Number.isInteger(x) && x > 0 ? x : bad('ไม่ระบุบันทึกการติดต่อ'); };
  router.post('/activity/photo', express.raw({ type: () => true, limit: MAX_PHOTO }), wrap(async (req, res) => {
    const id = idOf(req.query.id);
    const r = await actOf(req, id);
    const login = req.user && req.user.login;
    if (!((login && t(r.CreatedLogin) === login) || t(r.CreatedBy) === userOf(req))) bad('แนบรูปได้เฉพาะบันทึกที่ตัวเองสร้าง');
    if (r.VoidAt) bad('บันทึกนี้ถูกยกเลิกแล้ว');
    if (r.PhotoPath) bad('บันทึกนี้มีรูปแล้ว');
    const buf = Buffer.isBuffer(req.body) ? req.body : null;
    if (!buf || !buf.length) bad('ไม่ได้เลือกรูป');
    const k = sniff(buf);
    if (!k) bad('รับเฉพาะรูป JPG หรือ PNG');
    const rel = `visit/${String(t(r.CustomerNo)).replace(/[^A-Za-z0-9-]/g, '_')}/${id}-${crypto.randomBytes(4).toString('hex')}${k[1]}`;
    const abs = path.join(FILES_DIR, rel);
    await fs.promises.mkdir(path.dirname(abs), { recursive: true });
    await fs.promises.writeFile(abs, buf, { flag: 'wx' });
    try {
      const u = await (await pool()).request().input('Id', sql.Int, id).input('P', sql.NVarChar(400), rel).input('T', sql.VarChar(30), k[0])
        .query('UPDATE dbo.Crm_Activity SET PhotoPath = @P, PhotoType = @T WHERE ActivityID = @Id AND PhotoPath IS NULL; SELECT n = @@ROWCOUNT;');
      if (!u.recordset[0].n) bad('บันทึกนี้มีรูปแล้ว');
    } catch (e) { await fs.promises.unlink(abs).catch(() => {}); throw e; }
    res.json({ ok: true, size: buf.length });
  }));
  router.get('/activity/photo', wrap(async (req, res) => {
    const r = await actOf(req, idOf(req.query.id));
    if (!r.PhotoPath) { res.status(404).json({ ok: false, error: 'ไม่มีรูป' }); return; }
    const abs = path.join(FILES_DIR, t(r.PhotoPath));
    if (!abs.startsWith(FILES_DIR + path.sep)) bad('ที่เก็บรูปไม่ถูกต้อง');
    res.set('Content-Type', t(r.PhotoType) || 'application/octet-stream');
    res.set('Cache-Control', 'private, max-age=3600');
    res.send(await fs.promises.readFile(abs));
  }));

  /* ---------- ลูกค้าใกล้ฉัน / พิกัดลูกค้า ---------- */
  router.get('/nearby', wrap(async (req, res) => {
    const [lat, lng] = geo(req.query.lat, req.query.lng, bad);
    const within = Math.min(Math.max(Number(req.query.km) || 30, 1), 500);
    const sc = scopeOf(req);
    const q = await (await pool()).request().input('Me', sql.NVarChar(100), sc.me).query(`
      SELECT p.CustomerNo, p.AccountName, p.GeoLat, p.GeoLng, p.MapUrl, p.Phone, Sale = s1.SaleName,
             LastVisit = (SELECT CONVERT(CHAR(10), MAX(a.ActDate), 23) FROM dbo.Crm_Activity a WHERE a.CustomerNo = p.CustomerNo AND a.Kind = 'VISIT' AND a.VoidAt IS NULL),
             OpenQ = (SELECT COUNT(*) FROM dbo.Qt_Quotation q WHERE q.CustomerID = p.CustomerNo AND q.QStatus IN ('WAIT_PO','PARTIAL_PO')),
             Recall = (SELECT COUNT(*) FROM dbo.v_Rc_RecallList r WHERE r.CustomerID = p.CustomerNo AND r.RecallStatus IN ('OPEN','OVERDUE','NOTIFIED') AND r.NewQNNo IS NULL
                         AND r.DueDate <= DATEADD(DAY, 60, CAST(GETDATE() AS DATE)))
      FROM dbo.Cus_Party p LEFT JOIN dbo.Kpi_SalesPerson s1 ON s1.SaleID = p.SaleID
      WHERE p.IsActive = 1 AND p.GeoLat IS NOT NULL AND ${mine('p.CustomerNo')};
      SELECT n = COUNT(*) FROM dbo.Cus_Party p WHERE p.IsActive = 1 AND p.GeoLat IS NULL AND ${mine('p.CustomerNo')};`);
    const rows = q.recordsets[0].map(r => {
      const la = Number(r.GeoLat), lo = Number(r.GeoLng);
      return { cid: t(r.CustomerNo), cust: t(r.AccountName), lat: la, lng: lo, km: Math.round(km(lat, lng, la, lo) * 10) / 10,
        map: t(r.MapUrl) || '', phone: t(r.Phone) || '', sale: t(r.Sale) || '', lastVisit: d(r.LastVisit), openQ: r.OpenQ, recall: r.Recall };
    }).filter(x => x.km <= within).sort((a, b) => a.km - b.km).slice(0, 100);
    res.json({ ok: true, km: within, rows, noGeo: q.recordsets[1][0].n });
  }));
  router.post('/customer-geo', wrap(async (req, res) => {
    const b = req.body || {};
    const cid = str(b.cid, 30) || bad('ไม่ระบุลูกค้า');
    await assertMine(req, cid);
    const [lat, lng] = b.clear ? [null, null] : geo(b.lat, b.lng, bad);
    const r = await (await pool()).request().input('C', sql.NVarChar(30), cid).input('La', sql.Decimal(9, 6), lat).input('Lo', sql.Decimal(9, 6), lng)
      .input('By', sql.NVarChar(100), userOf(req)).query(`
        UPDATE dbo.Cus_Party SET GeoLat = @La, GeoLng = @Lo, GeoSetBy = CASE WHEN @La IS NULL THEN NULL ELSE @By END,
               GeoSetAt = CASE WHEN @La IS NULL THEN NULL ELSE SYSDATETIME() END
        WHERE CustomerNo = @C; SELECT n = @@ROWCOUNT;`);
    if (!r.recordset[0].n) bad('ไม่พบลูกค้า');
    res.json({ ok: true });
  }));

  /* ---------- รายงานการเข้าพบ ---------- */
  router.get('/visits', wrap(async (req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const from = date(req.query.from, 'วันที่เริ่ม') || new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const to = date(req.query.to, 'วันที่สิ้นสุด') || today;
    const sc = scopeOf(req);
    const pick = sc.seeAll ? str(req.query.sale, 100) : null;
    const q = await (await pool()).request().input('Me', sql.NVarChar(100), sc.me).input('F', sql.Date, from).input('T', sql.Date, to)
      .input('Pick', sql.NVarChar(100), pick).query(`
      SELECT TOP (1000) a.ActivityID, a.CustomerNo, p.AccountName, ActDate = CONVERT(CHAR(10), a.ActDate, 23), a.Subject, a.ContactName,
             Sale = ISNULL(a.SaleName, a.CreatedBy), a.GeoLat, a.GeoLng, a.GeoAcc, HasPhoto = CASE WHEN a.PhotoPath IS NULL THEN 0 ELSE 1 END,
             CustLat = p.GeoLat, CustLng = p.GeoLng, At = CONVERT(CHAR(16), a.CreatedAt, 120), a.QNNo
      FROM dbo.Crm_Activity a LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = a.CustomerNo
      WHERE a.Kind = 'VISIT' AND a.VoidAt IS NULL AND a.ActDate BETWEEN @F AND @T AND ${mine('a.CustomerNo')}
        AND (@Pick IS NULL OR ISNULL(a.SaleName, a.CreatedBy) = @Pick)
      ORDER BY a.ActDate DESC, a.ActivityID DESC`);
    const rows = q.recordset.map(r => {
      const has = r.GeoLat != null, hasC = r.CustLat != null;
      const dist = has && hasC ? Math.round(km(Number(r.GeoLat), Number(r.GeoLng), Number(r.CustLat), Number(r.CustLng)) * 1000) : null;
      return { id: r.ActivityID, cid: t(r.CustomerNo), cust: t(r.AccountName) || '', date: d(r.ActDate), subject: t(r.Subject) || '',
        contact: t(r.ContactName) || '', sale: t(r.Sale) || '', qn: t(r.QNNo) || '', at: t(r.At),
        checkin: has, acc: r.GeoAcc, photo: !!r.HasPhoto, dist,
        geoSt: !has ? 'NONE' : !hasC ? 'NOCUST' : dist <= 1000 ? 'NEAR' : 'FAR' };
    });
    res.json({ ok: true, from, to, seeAll: sc.seeAll, sale: pick || '', rows });
  }));

  /* ---------- ข้ามงานแนะนำ ---------- */
  router.post('/suggest-dismiss', wrap(async (req, res) => {
    const b = req.body || {};
    const kind = str(b.kind, 12);
    if (!SUGGEST_KINDS.includes(kind)) bad('ชนิดงานแนะนำไม่ถูกต้อง');
    const ref = str(b.ref, 60) || bad('ไม่ระบุงานแนะนำ');
    const days = [7, 30, 90].includes(Number(b.days)) ? Number(b.days) : bad('เลือกข้าม 7, 30 หรือ 90 วัน');
    const login = (req.user && req.user.login) || bad('ไม่ทราบผู้ใช้ กรุณาเข้าระบบใหม่');
    await (await pool()).request().input('L', sql.NVarChar(100), login).input('K', sql.VarChar(12), kind).input('R', sql.NVarChar(60), ref)
      .input('D', sql.Int, days).input('Why', sql.NVarChar(200), str(b.reason, 200)).query(`
        DECLARE @u DATE = DATEADD(DAY, @D, CAST(GETDATE() AS DATE));
        UPDATE dbo.Crm_SuggestDismiss SET Until = @u, Reason = @Why, CreatedAt = SYSDATETIME() WHERE LoginName = @L AND Kind = @K AND RefKey = @R;
        IF @@ROWCOUNT = 0 INSERT dbo.Crm_SuggestDismiss (LoginName, Kind, RefKey, Until, Reason) VALUES (@L, @K, @R, @u, @Why);`);
    res.json({ ok: true, days });
  }));
}

module.exports = { mount, km, pace, SUGGEST_KINDS };
