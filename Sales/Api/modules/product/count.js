/* นับสต็อกเป็นรอบ (ฐานขั้น 51 Stock_Count.sql) ต่อที่ /api/product
   GET  /counts              รอบนับทั้งหมด (ล่าสุดก่อน)
   GET  /count?id=           รอบนับ + บรรทัด (ยอดในบัญชีตอนเปิด ยอดนับ ส่วนต่าง ของเข้าออกระหว่างนับ)
   POST /count/open          เปิดรอบ { categoryId?, note } (เจ้าหน้าที่ ผู้จัดการ)
   POST /count/set           บันทึกยอดนับ { id, lines: [{ productId, qty, note }] } (เจ้าหน้าที่ ผู้จัดการ)
   POST /count/post          ลงยอด ปรับส่วนต่างเข้าสต็อก (ผู้จัดการ และต้องไม่ใช่คนเปิดรอบ)
   POST /count/cancel        ยกเลิกรอบที่ยังเปิด { id, reason } (เจ้าหน้าที่ ผู้จัดการ) */
const { sql, pool } = require('../../db');
const { bad, userOf, str, num, wrap } = require('../../routes/util');
const { need, MANAGERS } = require('../../routes/auth');

const DESK = need('STAFF', ...MANAGERS);
const MGR = need(...MANAGERS);
const u50 = req => { const u = userOf(req); return u ? u.slice(0, 50) : null; };
const idOf = v => { const n = num(v, 'รอบนับ', 1, 2e9); if (!n || !Number.isInteger(n)) bad('รอบนับไม่ถูกต้อง'); return n; };
const dt = v => (v instanceof Date ? v.toISOString().slice(0, 16).replace('T', ' ') : v);

module.exports = function mount(router) {
  router.get('/counts', wrap(async (req, res) => {
    const r = await (await pool()).request().query('SELECT TOP 200 * FROM dbo.v_Pd_Count ORDER BY CountId DESC');
    res.json({ ok: true, rows: r.recordset.map(x => ({ ...x, CreatedAt: dt(x.CreatedAt), PostedAt: dt(x.PostedAt) })) });
  }));

  router.get('/count', wrap(async (req, res) => {
    const id = idOf(req.query.id);
    const r = await (await pool()).request().input('Id', sql.Int, id).query(`
      SELECT * FROM dbo.v_Pd_Count WHERE CountId = @Id;
      SELECT ProductId, Sku, ProductName, Brand, Model, Unit, BookQty, CountedQty, Diff, DiffValue, UnitCost, Note, CountedBy, CountedAt, MovedSince, NowQty
      FROM dbo.v_Pd_CountLine WHERE CountId = @Id ORDER BY Sku;`);
    const c = r.recordsets[0][0];
    if (!c) return res.status(404).json({ ok: false, error: 'ไม่พบรอบนับ' });
    res.json({ ok: true, count: { ...c, CreatedAt: dt(c.CreatedAt), PostedAt: dt(c.PostedAt) },
      lines: r.recordsets[1].map(x => ({ ...x, CountedAt: dt(x.CountedAt) })) });
  }));

  router.post('/count/open', DESK, wrap(async (req, res) => {
    const b = req.body || {};
    const r = await (await pool()).request()
      .input('CategoryId', sql.Int, b.categoryId ? num(b.categoryId, 'หมวด', 1, 1e6) : null)
      .input('Note', sql.NVarChar(300), str(b.note, 300)).input('User', sql.NVarChar(100), u50(req))
      .output('CountId', sql.Int).output('CountNo', sql.VarChar(20))
      .execute('dbo.sp_Pd_CountOpen');
    res.json({ ok: true, id: r.output.CountId, no: r.output.CountNo });
  }));

  router.post('/count/set', DESK, wrap(async (req, res) => {
    const b = req.body || {};
    const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 5000).map(x => ({
      productId: num(x.productId, 'สินค้า', 1, 2e9),
      qty: x.qty === '' || x.qty == null ? null : num(x.qty, 'ยอดนับ', 0, 1e9),
      note: str(x.note, 300),
    }));
    if (!lines.length) bad('ไม่มียอดนับ');
    await (await pool()).request().input('CountId', sql.Int, idOf(b.id))
      .input('Lines', sql.NVarChar(sql.MAX), JSON.stringify(lines)).input('User', sql.NVarChar(100), u50(req))
      .execute('dbo.sp_Pd_CountSet');
    res.json({ ok: true });
  }));

  router.post('/count/post', MGR, wrap(async (req, res) => {
    await (await pool()).request().input('CountId', sql.Int, idOf((req.body || {}).id)).input('User', sql.NVarChar(100), u50(req))
      .execute('dbo.sp_Pd_CountPost');
    res.json({ ok: true });
  }));

  router.post('/count/cancel', DESK, wrap(async (req, res) => {
    const b = req.body || {};
    await (await pool()).request().input('CountId', sql.Int, idOf(b.id)).input('Reason', sql.NVarChar(300), str(b.reason, 300))
      .input('User', sql.NVarChar(100), u50(req)).execute('dbo.sp_Pd_CountCancel');
    res.json({ ok: true });
  }));
};
