/* API ไปป์ไลน์การขาย : โอกาสขายก่อนมีใบเสนอราคา (Lead -> คัดกรอง -> ออกใบ -> ต่อรอง -> ได้ / ไม่ได้งาน)
   อ่าน : v_Crm_Pipeline, Crm_OppStage, Crm_OppHist  ·  เขียน : sp_Crm_SaveOpportunity, sp_Crm_SetOppStage
   ยอดคาดการณ์ = มูลค่า x โอกาสได้งาน ของดีลที่ยังเปิด แยกตามเดือนที่คาดว่าจะปิด และตาม Sale */
const express = require('express');
const { sql, pool } = require('../../db');
const { userOf, str, num, date, bad, wrap } = require('../../routes/util');
const { scopeOf, SK, Forbidden } = require('../../routes/scope');
const { has, MANAGERS } = require('../../routes/auth');

const router = express.Router();
const SOURCES = ['REFERRAL', 'WEB', 'PHONE', 'EMAIL', 'EXHIBITION', 'RECALL', 'EXISTING', 'AGENT', 'OTHER'];
const SERVICES = ['Calibration', 'Repair', 'Product', 'Training', 'Other'];
const t = v => v == null ? '' : String(v).trim();
const n = v => v == null ? 0 : Number(v);
const d10 = c => `CONVERT(CHAR(10), ${c}, 23)`;

/* Sale เห็นและแก้ได้เฉพาะดีลที่ตัวเองเป็นเจ้าของ */
async function assertOwner(req, id) {
  const sc = scopeOf(req);
  if (sc.seeAll || !id) return;
  const r = await (await pool()).request().input('Id', sql.Int, id).input('Me', sql.NVarChar(100), sc.me)
    .query(`SELECT ok = CASE WHEN ${SK('Owner')} = @Me THEN 1 ELSE 0 END FROM dbo.Crm_Opportunity WHERE OppID = @Id`);
  if (r.recordset[0] && !r.recordset[0].ok) throw new Forbidden('โอกาสขายนี้ไม่ใช่ของคุณ');
}

/* GET /api/pipeline/data?all=1   ดีลที่เปิดอยู่ + ที่ปิดใน 180 วัน (all=1 = ทั้งหมด) */
router.get('/data', wrap(async (req, res) => {
  const all = req.query.all === '1';
  const sc = scopeOf(req);
  const q = await (await pool()).request().input('All', sql.Bit, all ? 1 : 0).input('Me', sql.NVarChar(100), sc.me).query(`
    SET NOCOUNT ON;
    SELECT AsOf = ${d10('CAST(GETDATE() AS DATE)')};
    SELECT Stage, StageText, SortNo, DefaultProb, IsClosed FROM dbo.Crm_OppStage ORDER BY SortNo;
    SELECT ReasonCode, ReasonText FROM dbo.Rc_CancelReason ORDER BY ReasonCode;
    IF OBJECT_ID('dbo.Kpi_SalesPerson') IS NOT NULL
        EXEC sp_executesql N'SELECT DISTINCT SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 AND NULLIF(SaleName, N'''') IS NOT NULL ORDER BY SaleName';
    ELSE SELECT SaleName = N'' WHERE 1 = 0;
    SELECT p.OppID, p.Title, p.CustomerID, p.ProspectName, p.Party, p.ContactName, p.ContactTel, p.Source, p.ServiceType,
           p.Stage, p.StageText, p.IsClosed, p.ExpectedValue, p.Probability, p.Weighted, CloseD = ${d10('p.ExpectedClose')},
           p.Owner, p.QNNo, p.QStatus, p.QuoPrice, p.LostReasonCode, p.Note, p.Hint,
           Created = ${d10('p.CreatedAt')}, Updated = ${d10('p.UpdatedAt')}, Closed = ${d10('p.ClosedAt')}
    FROM dbo.v_Crm_Pipeline p
    WHERE (@All = 1 OR p.IsClosed = 0 OR p.ClosedAt >= DATEADD(DAY, -180, SYSDATETIME()))
      AND (@Me IS NULL OR ${SK('p.Owner')} = @Me)
    ORDER BY p.SortNo, p.ExpectedClose, p.OppID DESC;`);
  const [[h], stages, reasons, sales, rows] = q.recordsets;
  const list = rows.map(r => ({
    id: r.OppID, title: t(r.Title), cid: t(r.CustomerID), prospect: t(r.ProspectName), party: t(r.Party),
    contact: t(r.ContactName), tel: t(r.ContactTel), source: r.Source, service: t(r.ServiceType),
    stage: r.Stage, stageText: t(r.StageText), closed: !!r.IsClosed, value: n(r.ExpectedValue), prob: n(r.Probability),
    weighted: n(r.Weighted), close: r.CloseD || '', owner: t(r.Owner), qn: t(r.QNNo), qst: t(r.QStatus), qamt: r.QuoPrice == null ? null : n(r.QuoPrice),
    lost: t(r.LostReasonCode), note: t(r.Note), hint: r.Hint || '', created: r.Created, updated: r.Updated, closedAt: r.Closed || '',
  }));
  /* ยอดคาดการณ์ของดีลที่ยังเปิด */
  const add = (m, k, x) => { const o = m.get(k) || { key: k, deals: 0, value: 0, weighted: 0 }; o.deals++; o.value += x.value; o.weighted += x.weighted; m.set(k, o); };
  const byMonth = new Map(), byOwner = new Map();
  for (const x of list.filter(x => !x.closed)) { add(byMonth, x.close ? x.close.slice(0, 7) : '', x); add(byOwner, x.owner, x); }
  const r2 = o => ({ ...o, value: Math.round(o.value * 100) / 100, weighted: Math.round(o.weighted * 100) / 100 });
  res.json({
    asof: h.AsOf, seeAll: sc.seeAll, me: sc.sale,
    stages: stages.map(s => ({ code: s.Stage, text: t(s.StageText), prob: s.DefaultProb, closed: !!s.IsClosed })),
    reasons: Object.fromEntries(reasons.map(x => [x.ReasonCode, t(x.ReasonText)])),
    sales: sc.seeAll ? sales.map(s => t(s.SaleName)) : [sc.sale], sources: SOURCES, services: SERVICES,
    rows: list,
    forecast: {
      byMonth: [...byMonth.values()].sort((a, b) => (a.key || '9999').localeCompare(b.key || '9999')).map(r2),
      byOwner: [...byOwner.values()].sort((a, b) => b.weighted - a.weighted).map(r2),
    },
  });
}));

/* GET /api/pipeline/hist?id=   ประวัติการย้ายขั้น */
router.get('/hist', wrap(async (req, res) => {
  const id = num(req.query.id, 'โอกาสขาย', 1) || bad('ไม่ได้ระบุโอกาสขาย');
  await assertOwner(req, id);
  const r = await (await pool()).request().input('Id', sql.Int, id).query(`
    SELECT FromStage, ToStage, Note, ChangedBy, At = CONVERT(CHAR(16), ChangedAt, 120) FROM dbo.Crm_OppHist WHERE OppID = @Id ORDER BY HistID`);
  res.json(r.recordset.map(x => ({ from: x.FromStage || '', to: x.ToStage, note: t(x.Note), by: t(x.ChangedBy), at: x.At })));
}));

/* POST /api/pipeline/save   { id (ว่าง = ใหม่), title, cid, prospect, contact, tel, source, service, value, prob, close, owner, qn, note } */
router.post('/save', wrap(async (req, res) => {
  const b = req.body || {};
  const source = str(b.source, 12) || 'OTHER';
  if (!SOURCES.includes(source)) bad('แหล่งที่มาไม่ถูกต้อง');
  const service = str(b.service, 30) || 'Calibration';
  if (!SERVICES.includes(service)) bad('ประเภทงานไม่ถูกต้อง');
  const sc = scopeOf(req);
  const id = b.id == null || b.id === '' ? null : num(b.id, 'โอกาสขาย', 1);
  await assertOwner(req, id);
  const J = {
    title: str(b.title, 200), cid: str(b.cid, 20), prospect: str(b.prospect, 255), contact: str(b.contact, 150), tel: str(b.tel, 50),
    source, service, value: num(b.value, 'มูลค่า', 0) || 0, prob: b.prob === '' || b.prob == null ? null : num(b.prob, 'โอกาสได้งาน', 0, 100),
    close: date(b.close, 'วันที่คาดว่าจะปิด'), owner: sc.seeAll ? str(b.owner, 100) : sc.sale, qn: str(b.qn, 30), note: str(b.note, 1000),
  };
  const r = await (await pool()).request()
    .input('OppID', sql.Int, id)
    .input('Json', sql.NVarChar(sql.MAX), JSON.stringify(J))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Crm_SaveOpportunity');
  res.json({ ok: true, id: r.recordset[0].OppID });
}));

/* POST /api/pipeline/stage   { id, stage, qn, reason, note } */
router.post('/stage', wrap(async (req, res) => {
  const b = req.body || {};
  await assertOwner(req, num(b.id, 'โอกาสขาย', 1));
  await (await pool()).request()
    .input('OppID', sql.Int, num(b.id, 'โอกาสขาย', 1) || bad('ไม่ได้ระบุโอกาสขาย'))
    .input('Stage', sql.VarChar(10), str(b.stage, 10) || bad('ไม่ได้ระบุขั้น'))
    .input('QNNo', sql.NVarChar(30), str(b.qn, 30))
    .input('LostReasonCode', sql.VarChar(20), str(b.reason, 20))
    .input('Note', sql.NVarChar(500), str(b.note, 500))
    .input('UserName', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Crm_SetOppStage');
  res.json({ ok: true });
}));

/* POST /api/pipeline/reopen   { id, reason }   เปิดดีลที่ปิดแล้ว (ได้งาน / ไม่ได้งาน) กลับไปขั้นก่อนปิด : ผู้จัดการ (server.js) + เหตุผล */
router.post('/reopen', wrap(async (req, res) => {
  const b = req.body || {}, id = num(b.id, 'โอกาสขาย', 1) || bad('ไม่ได้ระบุโอกาสขาย');
  await assertOwner(req, id);
  const r = await (await pool()).request().input('OppID', sql.Int, id).input('Reason', sql.NVarChar(300), str(b.reason, 300))
    .input('UserName', sql.NVarChar(100), userOf(req)).input('IsMgr', sql.Bit, has(req.user, ...MANAGERS) ? 1 : 0)
    .execute('dbo.sp_Crm_ReopenOpp');
  res.json({ ok: true, stage: r.recordset[0].Stage });
}));

/* POST /api/pipeline/void   { id, reason }   ยกเลิกดีลที่สร้างผิด (ไม่นับเป็นไม่ได้งาน) : เจ้าของดีลที่ยังเปิด หรือผู้จัดการ  ย้ายไป Crm_OppVoid */
router.post('/void', wrap(async (req, res) => {
  const b = req.body || {}, id = num(b.id, 'โอกาสขาย', 1) || bad('ไม่ได้ระบุโอกาสขาย');
  await assertOwner(req, id);
  await (await pool()).request().input('OppID', sql.Int, id).input('Reason', sql.NVarChar(300), str(b.reason, 300))
    .input('UserName', sql.NVarChar(100), userOf(req)).input('IsMgr', sql.Bit, has(req.user, ...MANAGERS) ? 1 : 0)
    .execute('dbo.sp_Crm_VoidOpp');
  res.json({ ok: true });
}));

module.exports = router;
