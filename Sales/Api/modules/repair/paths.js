/* เส้นทางอ่านชุดเดียวกับ /api/scheduling/repair
   /  /dashboard  /requests  /status  /history  /internal  /external
   /supplier-tracking  /receive  /api/quality-context
   /phase3/api/rep-requests  /rep-work-orders  /rep-history
   ใบซ่อมในระบบขายคือใบเสนอราคาชนิด Repair สถานะงานมีค่าเดียวล่าสุด
   ในแล็บ = ไม่มีวันออกไซต์ · นอกสถานที่ = มีวันหรือพื้นที่ออกไซต์
   ติดตามผู้ขาย = สถานะรออะไหล่ · รับเครื่อง = สถานะรับเครื่อง
   การเปิดใบร่างยังใช้ POST /api/quotation/save ชนิด Repair
   การบันทึกสถานะใช้ POST /stage (หรือ /api/crm/repair-stage เดิม)
   สิทธิ์ : อ่านได้ทุกคน (Sale เห็นเฉพาะลูกค้าตัวเอง)  บันทึกขั้นงาน ส่ง / รับคืน / ยกเลิกงานผู้รับเหมา อะไหล่ = เจ้าหน้าที่ ช่าง และผู้จัดการ
   ทุกเส้นที่บันทึกตรวจขอบเขตใบก่อน (data.assertJob) : ช่างที่ไม่มีบทบาทอื่นบันทึกได้เฉพาะงานตัวเองหรืองานที่ยังไม่มีช่าง
   ตั้งค่างานซ่อม (POST /settings) = ผู้จัดการ */
const { wrap } = require('../../routes/util');
const { deprecate } = require('../../routes/deprecate');
const { need, MANAGERS } = require('../../routes/auth');
const D = require('./data');
const { one, stageLogs, sends, saveSend, setSend } = D;
const snapshot = D.snapshot;
const EDIT = need('STAFF', 'TECH', ...MANAGERS);
const MGR = need(...MANAGERS);
const old = deprecate('/repair/');

const STEP = [
  ['NONE', 'ยังไม่รับเครื่อง'], ['RECV', 'รับเครื่อง'], ['CHECK', 'ตรวจเช็ค'], ['QUOTE', 'รอลูกค้าอนุมัติ'],
  ['FIX', 'กำลังซ่อม'], ['PART', 'รออะไหล่'], ['DONE', 'ซ่อมเสร็จ'], ['BACK', 'ส่งคืน'], ['BILL', 'วางบิล'],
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
    open: rows.filter(r => r.open).length,
    late: rows.filter(r => r.open && r.late).length,
    internal: rows.filter(r => !r.onsite).length,
    external: rows.filter(r => r.onsite).length,
    waitingParts: shop.PART,
    received: shop.RECV,
    shop,
  };
}

module.exports = function mount(router) {
  router.get(['/', '/dashboard'], wrap(async (req, res) => {
    const rows = await snapshot(req);
    res.json({ ...board(rows), recent: rows.slice(0, 8) });
  }));

  router.get('/requests', wrap(async (req, res) => {
    res.json({ ok: true, rows: await snapshot(req) });
  }));
  router.get('/status', wrap(async (req, res) => {
    const rows = await snapshot(req);
    res.json({ ok: true, shop: counts(rows), rows });
  }));
  router.get('/history', wrap(async (req, res) => {
    const rows = (await snapshot(req)).filter(r => r.shop !== 'NONE');
    res.json({ ok: true, rows });
  }));
  router.get('/internal', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await snapshot(req)).filter(r => !r.onsite) });
  }));
  router.get('/external', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await snapshot(req)).filter(r => r.onsite) });
  }));
  router.get('/supplier-tracking', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await snapshot(req)).filter(r => r.shop === 'PART') });
  }));
  router.get('/receive', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await snapshot(req)).filter(r => r.shop === 'RECV') });
  }));
  router.get('/api/quality-context', wrap(async (req, res) => {
    const no = String(req.query.jobNo || req.query.no || '');
    if (!no) {
      const rows = await snapshot(req);
      return res.json({ ok: true, ...board(rows) });
    }
    const row = await one(req, no);
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));

  router.get('/phase3/api/rep-requests/{*id}', old, wrap(async (req, res) => {
    const row = await one(req, keyOf(req));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get('/phase3/api/rep-work-orders/{*id}/print.pdf', old, wrap(async (req, res) => {
    const row = await one(req, keyOf(req));
    if (!row) return miss(res);
    const q = encodeURIComponent(row.no);
    res.json({ ok: true, no: row.no, print: '/quotation/jobcard.html#qn=' + q, jobcard: '/api/quotation/jobcard?no=' + q });
  }));
  router.get('/phase3/api/rep-work-orders/{*id}/lifecycle', old, wrap(async (req, res) => {
    const row = await one(req, keyOf(req));
    if (!row) return miss(res);
    const at = STEP.findIndex(([k]) => k === (row.shop === 'PART' ? 'FIX' : row.shop));
    res.json({
      ok: true, no: row.no, shop: row.shop, shopNote: row.shopNote, st: row.st,
      steps: STEP.map(([code, name], i) => ({ code, name, done: i <= at })),
    });
  }));
  router.get('/phase3/api/rep-work-orders/{*id}', old, wrap(async (req, res) => {
    const row = await one(req, keyOf(req));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get('/stage-log', wrap(async (req, res) => {
    res.json({ ok: true, rows: await stageLogs(req) });
  }));
  router.get('/sends', wrap(async (req, res) => {
    res.json({ ok: true, rows: await sends(req) });
  }));
  router.post('/send', EDIT, wrap(async (req, res) => {
    res.json({ ok: true, id: await saveSend(req) });
  }));
  router.post('/send-status', EDIT, wrap(async (req, res) => {
    await setSend(req);
    res.json({ ok: true });
  }));
  router.post('/send-cancel', EDIT, wrap(async (req, res) => {
    await D.cancelSend(req);
    res.json({ ok: true });
  }));

  router.post('/stage', EDIT, wrap(async (req, res) => {
    await D.setStage(req);
    res.json({ ok: true });
  }));
  router.get('/settings', wrap(async (req, res) => {
    res.json({ ok: true, limits: await D.setting() });
  }));
  router.post('/settings', MGR, wrap(async (req, res) => {
    await D.saveSetting(req);
    res.json({ ok: true, limits: await D.setting() });
  }));
  router.get('/costs', wrap(async (req, res) => {
    const r = await D.costs(req, String(req.query.no || ''));
    if (!r) return miss(res);
    res.json({ ok: true, ...r });
  }));
  router.post('/part', EDIT, wrap(async (req, res) => {
    res.json({ ok: true, id: await D.savePart(req) });
  }));
  router.post('/part-delete', EDIT, wrap(async (req, res) => {
    await D.deletePart(req);
    res.json({ ok: true });
  }));
  router.get('/report', wrap(async (req, res) => {
    res.json({ ok: true, ...(await D.report(req)), limits: await D.setting() });
  }));
  router.get('/warranty', wrap(async (req, res) => {
    const rows = await D.warranty(req);
    res.json({
      ok: true, rows,
      expiring: rows.filter(r => r.state === 'EXPIRING').length,
      expired: rows.filter(r => r.state === 'EXPIRED').length,
    });
  }));

  router.post('/hours', EDIT, wrap(async (req, res) => { await D.saveHours(req); res.json({ ok: true }); }));
  router.post('/assess', EDIT, wrap(async (req, res) => { await D.assess(req); res.json({ ok: true }); }));
  router.post('/storage', EDIT, wrap(async (req, res) => { await D.storageFee(req); res.json({ ok: true }); }));
  router.post('/cal-quote', EDIT, wrap(async (req, res) => { res.json({ ok: true, no: await D.openCalQuote(req) }); }));
  router.get('/techs', wrap(async (req, res) => { res.json({ ok: true, rows: await D.techs() }); }));
  router.get('/products', wrap(async (req, res) => { res.json({ ok: true, rows: await D.products() }); }));
  router.get('/job', wrap(async (req, res) => {
    const row = await one(req, String(req.query.no || ''));
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get('/instrument', wrap(async (req, res) => {
    const r = await D.instrument(req, String(req.query.no || ''));
    if (!r) return miss(res);
    res.json({ ok: true, rows: r.rows });
  }));
  router.post('/photo', EDIT, wrap(async (req, res) => { res.json({ ok: true, file: await D.savePhoto(req) }); }));
  router.get('/photo', wrap(async (req, res) => {
    const r = await D.instrument(req, String(req.query.no || ''));
    if (!r) return miss(res);
    const name = req.query.kind === 'sign' ? r.job.sign : r.job.photo;
    const file = D.photoPath(name);
    if (!file) return miss(res);
    res.sendFile(file);
  }));

  router.get('/phase3/api/rep-history/{*id}', old, wrap(async (req, res) => {
    const row = await one(req, keyOf(req));
    if (!row || row.shop === 'NONE') return miss(res);
    res.json({ ok: true, no: row.no, shop: row.shop, shopNote: row.shopNote, shopBy: row.shopBy, shopAt: row.shopAt });
  }));
};
