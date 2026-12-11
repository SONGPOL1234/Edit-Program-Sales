/* เส้นทาง /api/procurement
   แต่ละหน้าดึงเฉพาะชุดที่ใช้ หน้าสั่งและรับของยังใช้ชุดรวมที่ /api/product/purchase
   Sale ที่ไม่มีบทบาทจัดซื้อจะถูกตัดคอลัมน์ต้นทุนออก */
const { wrap } = require('../../routes/util');
const { deprecate } = require('../../routes/deprecate');
const { sql } = require('../../db');
const D = require('./data');
const { PURCHASE, APPROVE, RECEIVE, PAY, SETTING, ASK } = require('./perm');

const NONE = 'ระบบขายไม่มีทะเบียนนี้';
const old = deprecate('/procurement/');

function miss(res, error) { res.status(404).json({ ok: false, error: error || 'ไม่พบรายการ' }); }
function send(req, res, body) { res.json(D.present(req, body)); }

module.exports = function mount(router) {
  require('./legacy')(router);   // ใบขอซื้อ / ใบสั่งซื้อของโปรแกรมเดิม (อ่านอย่างเดียว)
  router.get(['/', '/dashboard'], wrap(async (req, res) => {
    const c = await D.counts();
    send(req, res, { ok: true, ...c });
  }));

  router.get('/today', wrap(async (req, res) => { send(req, res, { ok: true, ...(await D.today(req)) }); }));

  router.get('/suppliers', wrap(async (req, res) => {
    send(req, res, { ok: true, rows: await D.suppliers() });
  }));
  router.post('/suppliers/create', PURCHASE, wrap(async (req, res) => {
    res.json({ ok: true, code: await D.saveSupplier(req) });
  }));

  router.get('/request-quotation', old, wrap(async (req, res) => {
    send(req, res, { ok: true, rows: await D.suggestRows(), note: 'รายการที่ควรสั่งจากจุดสั่งซื้อ ใบขอราคาหลายผู้ขายอยู่ที่เปรียบเทียบราคา' });
  }));
  router.get(['/purchase-orders', '/po-status'], wrap(async (req, res) => {
    send(req, res, { ok: true, rows: await D.loadOrders() });
  }));
  router.post('/purchase-orders/create', PURCHASE, wrap(async (req, res) => {
    res.json({ ok: true, no: await D.createPo(req) });
  }));
  router.post('/purchase-orders/save', PURCHASE, wrap(async (req, res) => { await D.savePo(req); res.json({ ok: true }); }));
  router.post('/purchase-orders/submit', PURCHASE, wrap(async (req, res) => { res.json({ ok: true, ...(await D.submitPo(req)) }); }));
  router.post('/purchase-orders/approve', APPROVE, wrap(async (req, res) => { await D.approvePo(req); res.json({ ok: true }); }));
  router.post('/purchase-orders/send', PURCHASE, wrap(async (req, res) => { await D.sendPo(req); res.json({ ok: true }); }));
  router.post('/purchase-orders/cancel', PURCHASE, wrap(async (req, res) => { await D.cancelPo(req); res.json({ ok: true }); }));
  router.post('/purchase-orders/expense', PURCHASE, wrap(async (req, res) => { await D.addExpense(req); res.json({ ok: true }); }));
  router.post('/demand-order', PURCHASE, wrap(async (req, res) => { res.json({ ok: true, no: await D.orderDemand(req) }); }));
  router.get('/purchase-orders/:no/print', wrap(async (req, res) => {
    const row = await D.printData(req.params.no);
    if (!row) return miss(res);
    send(req, res, { ok: true, ...row });
  }));
  router.get('/late', wrap(async (req, res) => {
    send(req, res, { ok: true, rows: await D.loadOrders('WHERE p.IsLate = 1') });
  }));
  router.get('/demand', wrap(async (req, res) => { send(req, res, { ok: true, ...(await D.demand(req)) }); }));
  router.get('/settings', wrap(async (req, res) => { send(req, res, { ok: true, ...(await D.settingRow()) }); }));
  router.post('/settings', SETTING, wrap(async (req, res) => { await D.saveSetting(req); res.json({ ok: true }); }));

  router.get('/receive-goods', wrap(async (req, res) => {
    const orders = await D.loadOrders(`WHERE p.Status IN ('SENT','PARTIAL')`);
    const open = orders
      .map(o => ({ ...o, lines: o.lines.filter(l => l.qty > l.received) }))
      .filter(o => o.lines.length);
    send(req, res, { ok: true, open, receipts: await D.loadReceipts() });
  }));
  router.post('/receive-goods/create', RECEIVE, wrap(async (req, res) => {
    const out = await D.receivePo(req);
    res.json({ ok: true, id: out.id, hold: !!out.hold });
  }));
  router.post('/receipt-approve', APPROVE, wrap(async (req, res) => { await D.postHold(req); res.json({ ok: true }); }));
  router.post('/receipt-void', RECEIVE, wrap(async (req, res) => { await D.voidReceipt(req); res.json({ ok: true }); }));
  router.post('/receipt-return', RECEIVE, wrap(async (req, res) => { await D.returnVendor(req); res.json({ ok: true }); }));

  router.get('/supplier-invoices', PAY, wrap(async (req, res) => {
    res.json({ ok: true, rows: await D.payables() });
  }));
  router.post('/supplier-invoices/pay', PAY, wrap(async (req, res) => { await D.payReceipt(req); res.json({ ok: true }); }));
  router.get('/purchase-history', wrap(async (req, res) => {
    send(req, res, { ok: true, rows: await D.loadReceipts() });
  }));

  router.get(['/timeline', '/api/timeline'], wrap(async (req, res) => {
    const orders = await D.loadOrders();
    const receipts = await D.loadReceipts();
    send(req, res, {
      ok: true,
      rows: orders.map(o => ({ ...o, receipts: receipts.filter(r => r.no === o.no) })),
    });
  }));
  router.get(['/timeline/:ref', '/api/timeline/:ref'], wrap(async (req, res) => {
    const orders = await D.loadOrders('WHERE p.VendorPONo = @No', rq => rq.input('No', sql.VarChar(20), req.params.ref));
    const row = orders[0];
    if (!row) return miss(res);
    const receipts = (await D.loadReceipts()).filter(r => r.no === row.no);
    send(req, res, { ok: true, ...row, receipts });
  }));

  router.get(['/rfq-compare', '/api/rfq-compare'], wrap(async (req, res) => {
    const prices = await D.quotes();
    const bySku = new Map();
    for (const p of prices) {
      if (!bySku.has(p.sku)) bySku.set(p.sku, { sku: p.sku, name: p.name, quotes: [] });
      bySku.get(p.sku).quotes.push({ supplier: p.supplier, supplierName: p.supplierName, cost: p.price, preferred: p.preferred });
    }
    send(req, res, {
      ok: true,
      rows: [...bySku.values()],
      minQuotes: 3,
      note: prices.length ? 'ราคาที่บันทึกไว้ต่อผู้ขาย เมื่อยอดใบสั่งเกินวงเงินขอราคาต้องมีอย่างน้อย 3 ราย' : 'ยังไม่มีราคาหลายผู้ขาย บันทึกได้อย่างน้อย 3 รายก่อนส่งอนุมัติใบที่เกินวงเงิน',
    });
  }));
  router.post('/supplier-price', PURCHASE, wrap(async (req, res) => { await D.savePrice(req); res.json({ ok: true }); }));
  router.post('/pr', ASK, wrap(async (req, res) => { res.json({ ok: true, id: await D.savePr(req) }); }));
  router.post('/pr/cancel', ASK, wrap(async (req, res) => { res.json({ ok: true, id: await D.cancelPr(req) }); }));
  router.post('/pr/take', PURCHASE, wrap(async (req, res) => { res.json({ ok: true, no: await D.takePr(req) }); }));

  router.get('/api/chain-verify', old, wrap(async (req, res) => {
    const orders = await D.loadOrders();
    const receipts = await D.loadReceipts();
    send(req, res, {
      ok: true,
      rows: orders.map(o => ({
        no: o.no, st: o.st, qty: o.qty, received: o.received, open: o.open,
        receipts: receipts.filter(r => r.no === o.no).length,
      })),
    });
  }));

  router.get('/api/purchase-orders/:poNo/files', old, wrap(async (req, res) => {
    const orders = await D.loadOrders('WHERE p.VendorPONo = @No', rq => rq.input('No', sql.VarChar(20), req.params.poNo));
    const row = orders[0];
    if (!row) return miss(res);
    res.json({ ok: true, no: row.no, rows: [] });
  }));
  router.get('/api/purchase-orders/:poNo/po-file', old, wrap(async (req, res) => {
    const orders = await D.loadOrders('WHERE p.VendorPONo = @No', rq => rq.input('No', sql.VarChar(20), req.params.poNo));
    if (!orders[0]) return miss(res);
    miss(res, 'ไม่พบไฟล์');
  }));
  router.get('/api/purchase-orders/:poNo/print.pdf', old, wrap(async (req, res) => {
    const orders = await D.loadOrders('WHERE p.VendorPONo = @No', rq => rq.input('No', sql.VarChar(20), req.params.poNo));
    const row = orders[0];
    if (!row) return miss(res);
    res.json({ ok: true, no: row.no, print: '/product/po-print.html?no=' + encodeURIComponent(row.no) });
  }));
  router.get('/api/goods-receipts/:grnNo/print.pdf', old, wrap(async (req, res) => {
    const row = (await D.loadReceipts()).find(r => String(r.id) === String(req.params.grnNo));
    if (!row) return miss(res);
    send(req, res, { ok: true, ...row, print: '/product/purchase.html#po' });
  }));

  router.get('/cost-analysis', wrap(async (req, res) => {
    const rows = await D.loadReceipts();
    const landed = Math.round(rows.reduce((a, r) => a + r.landed, 0) * 100) / 100;
    send(req, res, { ok: true, landed, rows });
  }));
  router.get('/stock-balances', wrap(async (req, res) => {
    send(req, res, { ok: true, rows: await D.stock() });
  }));

  router.get('/subcontractor-register', wrap(async (req, res) => {
    send(req, res, { ok: true, rows: (await D.scores()).filter(s => s.repairSends > 0) });
  }));
  router.get(['/supplier-evaluation', '/supplier-report'], wrap(async (req, res) => {
    send(req, res, { ok: true, rows: await D.scores() });
  }));
  router.get('/supplier-contracts', old, wrap(async (req, res) => { res.json({ ok: true, rows: [], note: NONE }); }));
  router.get('/supplier-job-tracking', old, wrap(async (req, res) => { res.json({ ok: true, rows: [], note: NONE }); }));
  router.get('/outsource-request', old, wrap(async (req, res) => { res.json({ ok: true, rows: [], note: NONE }); }));
  router.get('/outsource-request/api/link-options', old, wrap(async (req, res) => { res.json({ ok: true, rows: [], note: NONE }); }));
  router.get('/outsource-request/api/:id', old, wrap(async (req, res) => { miss(res); }));
};
