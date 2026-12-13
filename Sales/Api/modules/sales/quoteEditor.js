const { sql, pool } = require('../../db');
const { bad, wrap, inTran } = require('../../routes/util');
const { need, MANAGERS } = require('../../routes/auth');

class Conflict extends Error {}
// SQL Server applies hex style 2 to binary, but not directly to rowversion.
const versionSql = column => `CONVERT(char(16),CAST(${column} AS binary(8)),2)`;
function checkVersion(actual, expected) {
  if (!actual || actual !== expected) {
    throw new Conflict('ใบนี้มีการเปลี่ยนแปลงหรือขาดเลขเวอร์ชัน กรุณาเปิดใบล่าสุดก่อนแก้ไข ข้อมูลที่พิมพ์ยังไม่ถูกบันทึกทับ');
  }
}
async function lockVersion(tx, no, expected) {
  const r = await tx.request().input('No', sql.NVarChar(30), no).query(`
    SELECT v=${versionSql('EditVersion')} FROM dbo.Qt_Quotation WITH (UPDLOCK,HOLDLOCK) WHERE QNNo=@No`);
  checkVersion(r.recordset[0]?.v, expected);
}
async function versionOf(tx, no) {
  const r = await tx.request().input('No', sql.NVarChar(30), no).query(`
    SELECT v=${versionSql('EditVersion')} FROM dbo.Qt_Quotation WHERE QNNo=@No`);
  return r.recordset[0]?.v;
}

function lineMeta(l, fee) {
  const repair = fee === 'Repair + Calibration';
  const product = fee === 'Product + Calibration' || fee === 'Sale + Calibration';
  const svc = l.svc || null, pair = l.pair || null;
  if (svc && !((repair && ['rep','cal'].includes(svc)) || (product && ['prod','cal'].includes(svc)))) bad('ประเภทบริการไม่ตรงกับชนิดใบ');
  if (!!svc !== !!pair || (pair && (typeof pair !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(pair)))) bad('รหัสคู่รายการไม่ถูกต้อง');
  const fault = String(l.fault || '').trim();
  if (fault && !(fee === 'Repair Fee' || (repair && svc === 'rep'))) bad('ระบุอาการเสียได้เฉพาะรายการซ่อม');
  if (fault.length > 2000 || String(l.desc || '').trim().length > 255) bad('รายการยาวเกิน 255 หรืออาการเสียยาวเกิน 2,000 ตัวอักษร');
  return { ServiceType: svc, PairID: pair, FaultDetail: fault || null };
}

function mount(router, { qn, assertQuote, assertOpenCust }) {
  const draft = '/editor-draft';
  router.use(draft, need('SALE', ...MANAGERS));
  const key = (db, req, no) => db.request().input('Login', sql.NVarChar(128), req.user.login)
    .input('No', sql.NVarChar(30), no);
  router.get(draft, wrap(async (req, res) => {
    const no = req.query.no ? qn(req.query.no) : '';
    if (no) await assertQuote(req, no);
    const r = await key(await pool(), req, no).query(`
      SELECT Body, at=DATEDIFF_BIG(millisecond,'19700101',SavedAt), v=${versionSql('DraftVersion')} FROM dbo.Qt_EditorDraft
      WHERE LoginName=@Login AND QNNo=@No AND SavedAt>DATEADD(day,-7,SYSUTCDATETIME())
        AND (@No=N'' OR EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo=@No))`);
    const row = r.recordset[0];
    const data = row && JSON.parse(row.Body);
    if (!no && data?.q.cid) await assertOpenCust(req, data.q.cid);
    res.set('Cache-Control', 'no-store').json(row ? { ...data, at: Number(row.at), draftVersion: row.v } : null);
  }));
  router.post(draft, wrap(async (req, res) => {
    const b = req.body || {}, no = b.no ? qn(b.no) : '';
    if (no) await assertQuote(req, no);
    if (!b.clear) {
      if (!b.q || (b.q.no || '') !== no || !Array.isArray(b.q.lines) || b.q.lines.length > 2000) bad('ร่างไม่ถูกต้อง');
      if (!no && b.q.cid) await assertOpenCust(req, b.q.cid);
    }
    const draftVersion = await inTran(async tx => {
      if (no && !b.clear) await lockVersion(tx, no, b.q.version);
      const current = await key(tx, req, no).query(`
        DELETE TOP (100) FROM dbo.Qt_EditorDraft WHERE SavedAt<=DATEADD(day,-7,SYSUTCDATETIME());
        SELECT v=${versionSql('DraftVersion')} FROM dbo.Qt_EditorDraft WITH (UPDLOCK,HOLDLOCK)
        WHERE LoginName=@Login AND QNNo=@No`);
      const v = current.recordset[0]?.v;
      if ((v || null) !== (b.draftVersion || null)) throw new Conflict('ร่างเปลี่ยนจากหน้าต่างอื่น กรุณาเปิดใบใหม่เพื่อตรวจสอบ');
      if (b.clear) {
        await key(tx, req, no).query('DELETE dbo.Qt_EditorDraft WHERE LoginName=@Login AND QNNo=@No');
        return null;
      }
      const saved = await key(tx, req, no)
        .input('Body', sql.NVarChar(sql.MAX), JSON.stringify({ q: b.q, costOnly: !!b.costOnly }))
        .query(v ? `UPDATE dbo.Qt_EditorDraft SET Body=@Body,SavedAt=SYSUTCDATETIME()
                    OUTPUT ${versionSql('inserted.DraftVersion')} AS v WHERE LoginName=@Login AND QNNo=@No`
          : `INSERT dbo.Qt_EditorDraft(LoginName,QNNo,Body)
             OUTPUT ${versionSql('inserted.DraftVersion')} AS v VALUES(@Login,@No,@Body)`);
      return saved.recordset[0].v;
    });
    res.json({ ok: true, draftVersion });
  }));
  router.use((err, req, res, next) => {
    if (!(err instanceof Conflict)) return next(err);
    res.status(409).json({ ok: false, error: err.message });
  });
}
module.exports = { mount, lineMeta, lockVersion, versionOf, versionSql, checkVersion };
