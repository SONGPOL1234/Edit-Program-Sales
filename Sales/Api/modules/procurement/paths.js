/* เส้นทางอ่านชุดเดียวกับ /api/procurement
   แดชบอร์ด ผู้ขาย ควรสั่ง ใบสั่ง สถานะ รับของ ประวัติ ไทม์ไลน์ เปรียบเทียบ ต้นทุนนำเข้า ยอดคงเหลือ
   ระบบขายไม่มีใบขอราคา ใบแจ้งหนี้ผู้ขาย สัญญา ประเมินผล ผู้รับเหมา หรือคำขอจ้างนอก
   เส้นทางเหล่านั้นตอบรายการว่าง การเปิดผู้ขาย ใบสั่ง และรับของใช้คำสั่งเดิมของระบบขาย */
const { wrap } = require('../../routes/util');
const { snapshot, stock, saveSupplier, createPo, receivePo } = require('./data');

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
      recent: d.orders.slice(0, 8),
    });
  }));

  router.get('/suppliers', wrap(async (req, res) => {
    res.json({ ok: true, rows: (await snapshot()).suppliers });
  }));
  router.post('/suppliers/create', wrap(async (req, res) => {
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
  router.post('/purchase-orders/create', wrap(async (req, res) => {
    res.json({ ok: true, no: await createPo(req) });
  }));

  router.get('/receive-goods', wrap(async (req, res) => {
    const d = await snapshot();
    const open = d.orders
      .map(o => ({ ...o, lines: o.lines.filter(l => l.qty > l.received) }))
      .filter(o => o.lines.length && o.st !== 'CANCEL');
    res.json({ ok: true, open, receipts: d.receipts });
  }));
  router.post('/receive-goods/create', wrap(async (req, res) => {
    await receivePo(req);
    res.json({ ok: true });
  }));

  router.get('/supplier-invoices', wrap(async (req, res) => {
    const d = await snapshot();
    res.json({
      ok: true,
      rows: d.receipts.map(r => ({ id: r.id, po: r.no, doc: r.doc, supplier: r.supplier, date: r.date, amount: r.landed })),
      note: 'ใช้เลขเอกสารที่บันทึกตอนรับของ ไม่มีใบแจ้งหนี้ผู้ขายแยก',
    });
  }));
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
    res.json({ ok: true, no: row.no, print: '/product/purchase.html#po' });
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

  router.get('/subcontractor-register', blank(NONE));
  router.get('/supplier-evaluation', blank(NONE));
  router.get('/supplier-report', blank(NONE));
  router.get('/supplier-contracts', blank(NONE));
  router.get('/supplier-job-tracking', blank(NONE));
  router.get('/outsource-request', blank(NONE));
  router.get('/outsource-request/api/link-options', blank(NONE));
  router.get('/outsource-request/api/:id', wrap(async (req, res) => { miss(res); }));
};
