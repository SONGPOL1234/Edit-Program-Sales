/* เส้นทาง /api/procurement
   แดชบอร์ด ผู้ขาย ควรสั่ง ใบสั่ง (ร่าง → อนุมัติ → ส่ง → รับ / ยกเลิก) รับของ เจ้าหนี้ ผลงานผู้ขาย ความต้องการจากใบเสนอราคา
   ระบบขายไม่มีใบขอราคา สัญญา หรือคำขอจ้างนอก เส้นทางเหล่านั้นตอบรายการว่าง  สิทธิ์ดู perm.js */
const { wrap } = require('../../routes/util');
const D = require('./data');
const { snapshot, stock, saveSupplier, createPo, receivePo } = D;
const { PURCHASE, APPROVE, RECEIVE, PAY, SETTING } = require('./perm');

const NONE = 'ระบบขายไม่มีทะเบียนนี้';

function miss(res, error) { res.status(404).json({ ok: false, error: error || 'ไม่พบรายการ' }); }
function blank(note) {
  return wrap(async (req, res) => { res.json({ ok: true, rows: [], note }); });
}
function orderOf(d, no) { return d.orders.find(o => o.no === no) || null; }

module.exports = function mount(router) {
  router.get(['/', '/dashboard'], wrap(async (req, res) => {
    const d = await snapshot();
    const open = d.orders.filter(o => o.st !== 'RECEIVED' && o.st !== 'CANCEL');
    const landed = Math.round(d.receipts.reduce((a, r) => a + r.landed, 0) * 100) / 100;
    res.json({
      ok: true,
      suppliers: d.suppliers.length,
      suggest: d.suggest.length,
      orders: d.orders.length,
      open: open.length,
      receipts: d.receipts.length,
      landed,
      waitApprove: d.orders.filter(o => o.st === 'WAITAPP').length,
      late: open.filter(o => o.late).length,
      urgent: d.suggest.filter(s => s.urgent).length,
      settings: d.settings,
      recent: d.orders.slice(0, 8),
    });
  }));

  router.get('/suppliers', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await snapshot()).suppliers });
  }));
  router.post('/suppliers/create', PURCHASE, wrap(async (req, res) => {
    res.json({ ok: true, code: await saveSupplier(req) });
  }));

  router.get('/request-quotation', wrap(async (req, res) => {
    const d = await snapshot();
    res.json({ ok: true, rows: d.suggest, note: 'รายการที่ควรสั่งจากจุดสั่งซื้อ ไม่มีเอกสารใบขอราคา' });
  }));
  router.get(['/purchase-orders', '/po-status'], wrap(async (req, res) => {
    const d = await snapshot();
    res.json({ ok: true, rows: d.orders });
  }));
  router.post('/purchase-orders/create', PURCHASE, wrap(async (req, res) => {
    res.json({ ok: true, no: await createPo(req) });
  }));
  router.post('/purchase-orders/save', PURCHASE, wrap(async (req, res) => { await D.savePo(req); res.json({ ok: true }); }));
  router.post('/purchase-orders/submit', PURCHASE, wrap(async (req, res) => { res.json({ ok: true, ...(await D.submitPo(req)) }); }));
  router.post('/purchase-orders/approve', APPROVE, wrap(async (req, res) => { await D.approvePo(req); res.json({ ok: true }); }));
  router.post('/purchase-orders/send', PURCHASE, wrap(async (req, res) => { await D.sendPo(req); res.json({ ok: true }); }));
  router.post('/purchase-orders/cancel', PURCHASE, wrap(async (req, res) => { await D.cancelPo(req); res.json({ ok: true }); }));
  router.get('/purchase-orders/:no/print', wrap(async (req, res) => {
    const row = await D.printData(req.params.no);
    if (!row) return miss(res);
    res.json({ ok: true, ...row });
  }));
  router.get('/late', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await snapshot()).orders.filter(o => o.late) });
  }));
  router.get('/demand', wrap(async (req, res) => { res.json({ ok: true, ...(await D.demand(req)) }); }));
  router.get('/settings', wrap(async (req, res) => { res.json({ ok: true, ...(await snapshot()).settings }); }));
  router.post('/settings', SETTING, wrap(async (req, res) => { await D.saveSetting(req); res.json({ ok: true }); }));

  router.get('/receive-goods', wrap(async (req, res) => {
    const d = await snapshot();
    const open = d.orders
      .map(o => ({ ...o, lines: o.lines.filter(l => l.qty > l.received) }))
      .filter(o => o.lines.length && o.st !== 'CANCEL');
    res.json({ ok: true, open, receipts: d.receipts });
  }));
  router.post('/receive-goods/create', RECEIVE, wrap(async (req, res) => {
    res.json({ ok: true, id: await receivePo(req) });
  }));

  /* เจ้าหนี้ผู้ขาย : 1 ใบรับของ = 1 ยอดค้างจ่าย */
  router.get('/supplier-invoices', PAY, wrap(async (req, res) => {
    res.json({ ok: true, rows: await D.payables() });
  }));
  router.post('/supplier-invoices/pay', PAY, wrap(async (req, res) => { await D.payReceipt(req); res.json({ ok: true }); }));
  router.get('/purchase-history', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await snapshot()).receipts });
  }));

  router.get(['/timeline', '/api/timeline'], wrap(async (req, res) => {
    const d = await snapshot();
    res.json({
      ok: true,
      rows: d.orders.map(o => ({ ...o, receipts: d.receipts.filter(r => r.no === o.no) })),
    });
  }));
  router.get(['/timeline/:ref', '/api/timeline/:ref'], wrap(async (req, res) => {
    const d = await snapshot();
    const row = orderOf(d, req.params.ref);
    if (!row) return miss(res);
    res.json({ ok: true, ...row, receipts: d.receipts.filter(r => r.no === row.no) });
  }));

  router.get(['/rfq-compare', '/api/rfq-compare'], wrap(async (req, res) => {
    const d = await snapshot();
    res.json({
      ok: true,
      rows: d.suggest.map(s => ({
        sku: s.sku, name: s.name,
        quotes: [{ supplier: s.supplier, supplierName: s.supplierName, cost: s.cost, qty: s.suggest }],
      })),
      note: 'แต่ละสินค้ามีผู้ขายที่ผูกไว้รายเดียว',
    });
  }));
  router.get('/api/chain-verify', wrap(async (req, res) => {
    const d = await snapshot();
    res.json({
      ok: true,
      rows: d.orders.map(o => {
        const qty = o.lines.reduce((a, l) => a + l.qty, 0);
        const received = o.lines.reduce((a, l) => a + l.received, 0);
        return { no: o.no, st: o.st, qty, received, open: Math.round((qty - received) * 100) / 100, receipts: d.receipts.filter(r => r.no === o.no).length };
      }),
    });
  }));

  router.get('/api/purchase-orders/:poNo/files', wrap(async (req, res) => {
    const row = orderOf(await snapshot(), req.params.poNo);
    if (!row) return miss(res);
    res.json({ ok: true, no: row.no, rows: [] });
  }));
  router.get('/api/purchase-orders/:poNo/po-file', wrap(async (req, res) => {
    const row = orderOf(await snapshot(), req.params.poNo);
    if (!row) return miss(res);
    miss(res, 'ไม่พบไฟล์');
  }));
  router.get('/api/purchase-orders/:poNo/print.pdf', wrap(async (req, res) => {
    const row = orderOf(await snapshot(), req.params.poNo);
    if (!row) return miss(res);
    res.json({ ok: true, no: row.no, print: '/product/po-print.html?no=' + encodeURIComponent(row.no) });
  }));
  router.get('/api/goods-receipts/:grnNo/print.pdf', wrap(async (req, res) => {
    const row = (await snapshot()).receipts.find(r => String(r.id) === String(req.params.grnNo));
    if (!row) return miss(res);
    res.json({ ok: true, ...row, print: '/product/purchase.html#po' });
  }));

  router.get('/cost-analysis', wrap(async (req, res) => {
    const rows = (await snapshot()).receipts;
    const landed = Math.round(rows.reduce((a, r) => a + r.landed, 0) * 100) / 100;
    res.json({ ok: true, landed, rows });
  }));
  router.get('/stock-balances', wrap(async (req, res) => {
    res.json({ ok: true, rows: await stock() });
  }));

  router.get('/subcontractor-register', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await D.scores()).filter(s => s.repairSends > 0) });
  }));
  router.get(['/supplier-evaluation', '/supplier-report'], wrap(async (req, res) => {
    res.json({ ok: true, rows: await D.scores() });
  }));
  router.get('/supplier-contracts', blank(NONE));
  router.get('/supplier-job-tracking', blank(NONE));
  router.get('/outsource-request', blank(NONE));
  router.get('/outsource-request/api/link-options', blank(NONE));
  router.get('/outsource-request/api/:id', wrap(async (req, res) => { miss(res); }));
};
