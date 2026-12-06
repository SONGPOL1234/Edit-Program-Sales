/* เส้นทางอ่านชุดเดียวกับ /api/scheduling/repair
   /  /dashboard  /requests  /status  /history  /internal  /external
   /supplier-tracking  /receive  /api/quality-context
   /phase3/api/rep-requests  /rep-work-orders  /rep-history
   ใบซ่อมในระบบขายคือใบเสนอราคาชนิด Repair สถานะงานมีค่าเดียวล่าสุด
   ในแล็บ = ไม่มีวันออกไซต์ · นอกสถานที่ = มีวันหรือพื้นที่ออกไซต์
   ติดตามผู้ขาย = สถานะรออะไหล่ · รับเครื่อง = สถานะรับเครื่อง
   การเปิดใบร่างยังใช้ POST /api/quotation/save ชนิด Repair
   การบันทึกสถานะยังใช้ POST /api/crm/repair-stage */
const { wrap } = require('../../routes/util');
const { snapshot, one, stageLogs, sends, saveSend, setSend } = require('./data');

const STEP = [
  ['NONE', 'ยังไม่รับเครื่อง'], ['RECV', 'รับเครื่อง'], ['PART', 'รออะไหล่'],
  ['DONE', 'ซ่อมเสร็จ'], ['BACK', 'ส่งคืน'], ['BILL', 'วางบิล'],
];

function miss(res) { res.status(404).json({ ok: false, error: 'ไม่พบรายการ' }); }
function keyOf(req) {
  const raw = req.params.id;
  const id = Array.isArray(raw) ? raw.map(s => String(s)).join('/') : String(raw || '');
  try { return decodeURIComponent(id); } catch (_) { return id; }
}
function counts(rows) {
  const shop = {};
  STEP.forEach(([k]) => { shop[k] = 0; });
  rows.forEach(r => { shop[r.shop] = (shop[r.shop] || 0) + 1; });
  return shop;
}
function board(rows) {
  const shop = counts(rows);
  const amount = Math.round(rows.reduce((a, r) => a + r.amount, 0) * 100) / 100;
  return {
    ok: true,
    total: rows.length,
    amount,
    open: rows.filter(r => !['BACK', 'BILL'].includes(r.shop)).length,
    internal: rows.filter(r => !r.onsite).length,
    external: rows.filter(r => r.onsite).length,
    waitingParts: shop.PART,
    received: shop.RECV,
    shop,
  };
}

module.exports = function mount(router) {
  router.get(['/', '/dashboard'], wrap(async (req, res) => {
    const rows = await snapshot();
    res.json({ ...board(rows), recent: rows.slice(0, 8) });
  }));

  router.get('/requests', wrap(async (req, res) => {
    res.json({ ok: true, rows: await snapshot() });
  }));
  router.get('/status', wrap(async (req, res) => {
    const rows = await snapshot();
    res.json({ ok: true, shop: counts(rows), rows });
  }));
  router.get('/history', wrap(async (req, res) => {
    const rows = (await snapshot()).filter(r => r.shop !== 'NONE');
    res.json({ ok: true, rows });
  }));
  router.get('/internal', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await snapshot()).filter(r => !r.onsite) });
  }));
  router.get('/external', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await snapshot()).filter(r => r.onsite) });
  }));
  router.get('/supplier-tracking', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await snapshot()).filter(r => r.shop === 'PART') });
  }));
  router.get('/receive', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await snapshot()).filter(r => r.shop === 'RECV') });
  }));
  router.get('/api/quality-context', wrap(async (req, res) => {
    const no = String(req.query.jobNo || req.query.no || '');
    if (!no) {
      const rows = await snapshot();
      return res.json({ ok: true, ...board(rows) });
    }
    const row = await one(no);
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/phase3/api/rep-requests/{*id}', wrap(async (req, res) => {
    const row = await one(keyOf(req));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get('/phase3/api/rep-work-orders/{*id}/print.pdf', wrap(async (req, res) => {
    const row = await one(keyOf(req));
    if (!row) return miss(res);
    const q = encodeURIComponent(row.no);
    res.json({ ok: true, no: row.no, print: '/quotation/jobcard.html#qn=' + q, jobcard: '/api/quotation/jobcard?no=' + q });
  }));
  router.get('/phase3/api/rep-work-orders/{*id}/lifecycle', wrap(async (req, res) => {
    const row = await one(keyOf(req));
    if (!row) return miss(res);
    const at = STEP.findIndex(([k]) => k === row.shop);
    res.json({
      ok: true, no: row.no, shop: row.shop, shopNote: row.shopNote, st: row.st,
      steps: STEP.map(([code, name], i) => ({ code, name, done: i <= at })),
    });
  }));
  router.get('/phase3/api/rep-work-orders/{*id}', wrap(async (req, res) => {
    const row = await one(keyOf(req));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get('/stage-log', wrap(async (req, res) => {
    res.json({ ok: true, rows: await stageLogs() });
  }));
  router.get('/sends', wrap(async (req, res) => {
    res.json({ ok: true, rows: await sends() });
  }));
  router.post('/send', wrap(async (req, res) => {
    res.json({ ok: true, id: await saveSend(req) });
  }));
  router.post('/send-status', wrap(async (req, res) => {
    await setSend(req);
    res.json({ ok: true });
  }));

  router.get('/phase3/api/rep-history/{*id}', wrap(async (req, res) => {
    const row = await one(keyOf(req));
    if (!row || row.shop === 'NONE') return miss(res);
    res.json({ ok: true, no: row.no, shop: row.shop, shopNote: row.shopNote, shopBy: row.shopBy, shopAt: row.shopAt });
  }));
};
