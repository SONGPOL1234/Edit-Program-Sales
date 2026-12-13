require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบการแก้ / ยกเลิกงานจัดซื้อ (Database/Procurement_Edit.sql, modules/procurement, หน้าเจ้าหนี้)
   1 ผู้ขาย : สร้างรหัสซ้ำไม่ทับ แก้เก็บค่าเดิม ปิดใช้งานที่มีใบค้างต้องยืนยัน      2 ราคาผู้ขาย : แก้เก็บค่าเดิม ลบได้
   3 ใบสั่ง : บรรทัดบริการ ลบใบร่าง ถอนคำขออนุมัติ ถอยใบอนุมัติแล้ว ใบขอซื้อ        4 ใบเกินวงเงินขอราคาต้องมีราคา 3 รายทุกบรรทัด
   5 แก้หัวใบรับ                                                               6 จ่ายบางส่วน (มีวันที่) ยกเลิกการจ่าย เงินออกตามวันจริง
   7 คืนผู้ขายลดภาษีซื้อ ยอดจ่ายหักคืน                                            8 ค่าขนส่ง : แบ่งหน้าที่ ยกเลิกต้องมีเหตุผล ใบรับที่จ่ายค่าขนส่งแล้วยกเลิกไม่ได้
   9 เดือนที่ปิดบัญชี                                                            10 ตั้งค่าจัดซื้อ จ่ายหลายใบไม่ครึ่ง ๆ กลาง ๆ
   ข้อมูลทดสอบ : ผู้ขาย ZZPE* สินค้า ZZPE-* ผู้ใช้ "ทดสอบแก้จัดซื้อ …" ลบทิ้งตอนจบ (คืนค่าตั้งค่าจัดซื้อเดิม)
   รัน : npm run test:procurement-edit     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const TAG = 'ทดสอบแก้จัดซื้อ';
const SUP = 'ZZPE1', SUP2 = 'ZZPE2', SUP3 = 'ZZPE3';
const SKU = 'ZZPE-' + Date.now().toString(36).toUpperCase().slice(-6);
const CLOSED = '2026-04-10';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const STAFF = ['STAFF', TAG + ' จัดซื้อ'], STAFF2 = ['STAFF', TAG + ' จัดซื้อ 2'], MGR = ['SALES_MGR', TAG + ' ผู้จัดการ'];
const RA = ['STAFF,ACCOUNT', TAG + ' รับและจ่าย'], ACC = ['ACCOUNT', TAG + ' บัญชี'], GM = ['GM', TAG + ' GM'], SALE = ['SALE', TAG + ' ขาย'];
const hdr = u => ({ 'X-User': encodeURIComponent(u[1]), 'X-Roles': u[0] });
async function get(p, u = STAFF) {
  const r = await fetch(BASE + p, { headers: hdr(u) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(p, body, u = STAFF) {
  const r = await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...hdr(u) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const today = iso(new Date());
const r2 = v => Math.round(v * 100) / 100;

(async () => {
  const p = await pool();
  const q = async (text, bind) => { const rq = p.request(); if (bind) bind(rq); return (await rq.query('SET NOCOUNT ON; ' + text)).recordset; };
  const hist = async (tbl, id) => (await get(`procurement/edit-history?tbl=${tbl}&id=${encodeURIComponent(id)}`)).body.rows || [];
  const po = async no => (await get('procurement/purchase')).body.orders.find(o => o.no === no);
  const rc = async id => (await q('SELECT * FROM dbo.Pd_PoReceipt WHERE ReceiptId = @I', rq => rq.input('I', sql.Int, id)))[0];
  const payRow = async id => (await get('account/payable', ACC)).body.rows.find(x => x.src === 'PO' && x.id === id);
  const cashPo = async no => r2((await q(`SELECT A = ISNULL(SUM(Amount), 0) FROM dbo.v_Ac_CashOut WHERE Src = 'PO' AND Ref = @N`, rq => rq.input('N', sql.NVarChar(30), no)))[0].A);
  const vatPocn = async () => r2((await q(`SELECT V = ISNULL(SUM(Vat), 0) FROM dbo.v_Ac_VatMonth WHERE Src = 'POCN' AND Month = CONVERT(CHAR(7), GETDATE(), 23)`))[0].V);
  const PO = (no, u) => ({ act: (a, b) => post('procurement/purchase-orders/' + a, { no, ...(b || {}) }, u) });
  /* ใบสั่งที่ส่งผู้ขายแล้ว (ยอดไม่เกินวงเงิน อนุมัติอัตโนมัติ) */
  async function sentPo(qty, cost) {
    const r = await post('procurement/purchase-orders/create', { supplier: SUP, lines: [{ id: productId, qty, cost }] });
    await PO(r.body.no, STAFF).act('save', { lines: [{ id: productId, qty, cost }] });
    await PO(r.body.no, STAFF).act('submit');
    await PO(r.body.no, STAFF).act('send', { date: today });
    return r.body.no;
  }
  const setting = (await q('SELECT Approve1Amt, Approve2Amt, CostVarPct, RfqMinAmt FROM dbo.Pd_PurchaseSetting WHERE Id = 1'))[0];
  let productId = null;
  try {
    console.log('1 ผู้ขาย');
    let r = await post('procurement/suppliers/create', { code: SUP, name: TAG + ' ผู้ขาย 1', payDays: 30 });
    ok(r.status === 200, 'สร้างผู้ขาย', r.body);
    for (const c of [SUP2, SUP3]) await post('procurement/suppliers/create', { code: c, name: TAG + ' ' + c });
    r = await post('procurement/suppliers/create', { code: SUP, name: 'ชื่อทับ' });
    ok(r.status === 400 && /มีอยู่แล้ว/.test(r.body.error || ''), 'สร้างรหัสซ้ำ ไม่ทับผู้ขายเดิม', r.body);
    ok((await q('SELECT SupplierName FROM dbo.Pd_Supplier WHERE SupplierCode = @S', rq => rq.input('S', sql.VarChar(10), SUP)))[0].SupplierName === TAG + ' ผู้ขาย 1', 'ชื่อเดิมยังอยู่');
    r = await post('procurement/suppliers/save', { code: 'ZZPE9', name: 'ไม่มี' });
    ok(r.status === 400, 'แก้ผู้ขายที่ไม่มี = ไม่ได้', r.body);
    r = await post('procurement/suppliers/save', { code: SUP, name: TAG + ' ผู้ขาย 1 แก้', payDays: 45, reason: 'เปลี่ยนเครดิต' });
    let h = await hist('SUPPLIER', SUP);
    ok(r.status === 200 && h.length === 1 && h[0].old.SupplierName === TAG + ' ผู้ขาย 1' && h[0].old.PaymentDays === 30 && h[0].reason === 'เปลี่ยนเครดิต', 'แก้ผู้ขาย เก็บค่าเดิม', h);
    await post('procurement/suppliers/save', { code: SUP, name: TAG + ' ผู้ขาย 1 แก้', payDays: 45 });
    ok((await hist('SUPPLIER', SUP)).length === 1, 'บันทึกโดยไม่เปลี่ยนอะไร ไม่เพิ่มประวัติ');
    ok((await get('procurement/edit-history?tbl=SUPPLIER', SALE)).status === 403, 'Sale ดูประวัติแก้ไม่ได้');

    r = await post('product/product', { sku: SKU, name: TAG + ' สินค้า', categoryId: 0, price: 2000, rop: 0, cycle: 0, supplier: SUP, unit: 'ชิ้น' });
    productId = r.body.id;
    ok(r.status === 200 && productId, 'สร้างสินค้าทดสอบ', r.body);

    console.log('2 ราคาผู้ขาย');
    r = await post('procurement/supplier-price', { id: productId, supplier: SUP, price: 1000 });
    await post('procurement/supplier-price', { id: productId, supplier: SUP, price: 1100, note: 'ราคาใหม่' });
    h = await hist('PRICE', productId + '/' + SUP);
    ok(r.status === 200 && h.length === 1 && h[0].old.Price === 1000, 'แก้ราคา เก็บราคาเดิม', h);
    let pr = (await get('procurement/purchase')).body.prices.filter(x => x.id === productId);
    ok(pr.length === 1 && pr[0].price === 1100, 'หน้าจัดซื้อเห็นราคาผู้ขาย', pr);
    ok(((await get('procurement/purchase', SALE)).body.prices || []).length === 0, 'Sale ไม่เห็นราคาผู้ขาย');
    await post('procurement/supplier-price', { id: productId, supplier: SUP2, price: 1200 });
    r = await post('procurement/supplier-price/delete', { id: productId, supplier: SUP2, reason: 'ราคาหมดอายุ' });
    h = await hist('PRICE', productId + '/' + SUP2);
    ok(r.status === 200 && h[0] && h[0].action === 'DELETE' && h[0].old.Price === 1200, 'ลบราคา เก็บค่าเดิม', h);
    r = await post('procurement/supplier-price/delete', { id: productId, supplier: SUP2 });
    ok(r.status === 400, 'ลบราคาที่ไม่มี = ไม่ได้', r.body);

    console.log('3 ใบสั่ง : บรรทัดบริการ ลบใบร่าง');
    r = await post('procurement/purchase-orders/create', { supplier: SUP, lines: [{ id: productId, qty: 2, cost: 1000 }] });
    const D1 = r.body.no;
    r = await PO(D1).act('expense', { desc: 'ค่าติดตั้ง', qty: 1, cost: 500 });
    let o = await po(D1);
    const eLine = o.lines.find(l => l.kind === 'E');
    ok(r.status === 200 && eLine && eLine.desc === 'ค่าติดตั้ง', 'เพิ่มบรรทัดบริการ', o && o.lines);
    r = await PO(D1).act('expense-delete', { line: o.lines.find(l => l.kind === 'S').line });
    ok(r.status === 400, 'ลบบรรทัดสินค้าทางนี้ไม่ได้', r.body);
    r = await PO(D1).act('expense-delete', { line: eLine.line });
    ok(r.status === 200 && !(await po(D1)).lines.some(l => l.kind === 'E'), 'ลบบรรทัดบริการ', r.body);
    r = await PO(D1, SALE).act('delete');
    ok(r.status === 403, 'Sale ลบใบสั่งไม่ได้', r.status);
    r = await PO(D1).act('delete', { reason: 'สั่งผิด' });
    h = await hist('PO', D1);
    ok(r.status === 200 && !(await po(D1)) && h[0] && h[0].action === 'DELETE' && h[0].old.Lines.length === 1, 'ลบใบร่างที่ไม่เคยส่ง เก็บค่าเดิม', h);

    r = await post('procurement/pr', { desc: TAG + ' ขอซื้อ', qty: 3, id: productId });
    const prId = r.body.id;
    const takes = await Promise.all([post('procurement/pr/take', { id: prId }), post('procurement/pr/take', { id: prId })]);
    const took = takes.filter(x => x.status === 200);
    const prPo = took[0] && took[0].body.no;
    const n1 = (await q(`SELECT N = COUNT(*) FROM dbo.Pd_PurchaseOrder WHERE SupplierCode = @S AND CreatedBy LIKE @T`, rq => rq.input('S', sql.VarChar(10), SUP).input('T', sql.NVarChar(60), TAG + '%')))[0].N;
    ok(took.length === 1 && prPo && n1 === 1, 'กดเปิดใบสั่งจากใบขอซื้อพร้อมกัน ได้ใบเดียว', takes.map(x => x.body));
    r = await PO(prPo).act('delete');
    const prRow = (await q('SELECT Status, VendorPONo FROM dbo.Pd_PurchaseRequest WHERE PrId = @I', rq => rq.input('I', sql.Int, prId)))[0];
    ok(r.status === 200 && prRow.Status === 'OPEN' && prRow.VendorPONo == null, 'ลบใบร่างจากใบขอซื้อ ใบขอซื้อกลับไปรอ', prRow);

    r = await post('procurement/demand-order', { id: productId, supplier: SUP2, qty: 1, qn: 'QN-ZZPE' });
    const n2 = (await q(`SELECT N = COUNT(*) FROM dbo.Pd_PurchaseOrder WHERE SupplierCode = @S`, rq => rq.input('S', sql.VarChar(10), SUP2)))[0].N;
    ok(r.status === 400 && n2 === 0, 'สั่งจากลูกค้ารอของ ผู้ขายไม่ตรงสินค้า ไม่เกิดใบค้าง', r.body);
    r = await post('procurement/demand-order', { id: productId, supplier: SUP, qty: 1, qn: 'QN-ZZPE' });
    o = await po(r.body.no);
    ok(r.status === 200 && o && o.qn === 'QN-ZZPE', 'สั่งจากลูกค้ารอของ ผูกเลขใบเสนอราคา', o);
    await PO(r.body.no).act('delete');

    console.log('3 ใบสั่ง : ถอนคำขอ / ถอยกลับเป็นร่าง');
    r = await post('procurement/purchase-orders/create', { supplier: SUP, lines: [{ id: productId, qty: 60, cost: 1000 }] });
    const W = r.body.no;
    await PO(W).act('save', { lines: [{ id: productId, qty: 60, cost: 1000 }] });
    r = await PO(W).act('submit');
    ok(r.body.st === 'WAITAPP', 'ยอด 60,000 รออนุมัติ', r.body);
    await get('procurement/purchase', GM);   // สร้างผู้ใช้ GM ทดสอบก่อนสร้างแจ้งเตือน
    await p.request().query('EXEC dbo.sp_Sys_RefreshNotify');
    const nt = await q(`SELECT u.DisplayName, n.Href FROM dbo.Sys_Notify n JOIN dbo.Sys_User u ON u.LoginName = n.LoginName
      WHERE n.Kind = 'PO_APPROVAL' AND n.DocRef = @N`, rq => rq.input('N', sql.NVarChar(80), W));
    ok(nt.some(x => x.DisplayName === GM[1] && x.Href === '/procurement/purchase.html#no=' + W) && !nt.some(x => x.DisplayName === STAFF[1]),
      'ใบรออนุมัติแจ้ง GM พร้อมลิงก์ไปที่ใบ ไม่แจ้งผู้สร้าง', nt);
    r = await PO(W, STAFF2).act('recall', { reason: 'ขอแก้' });
    ok(r.status === 400 && /ตัวเองสร้าง/.test(r.body.error || ''), 'คนอื่นถอนคำขอไม่ได้', r.body);
    r = await PO(W).act('recall');
    ok(r.status === 400, 'ถอนต้องมีเหตุผล', r.body);
    r = await PO(W).act('recall', { reason: 'ลืมใส่หมายเหตุ' });
    o = await po(W);
    ok(r.status === 200 && o.st === 'DRAFT' && /ถอนคำขอ/.test(o.reject || ''), 'ผู้สร้างถอนคำขอ กลับเป็นร่าง', o && o.st);
    r = await PO(W).act('delete');
    ok(r.status === 400 && /ไม่เคยส่งอนุมัติ/.test(r.body.error || ''), 'ใบที่เคยส่งอนุมัติลบไม่ได้ (ให้ยกเลิก)', r.body);
    await PO(W).act('submit');
    r = await PO(W, MGR).act('recall', { reason: 'ผู้จัดการขอแก้' });
    ok(r.status === 200 && (await po(W)).st === 'DRAFT', 'ผู้จัดการถอนคำขอของคนอื่นได้', r.body);
    await PO(W).act('submit');
    await PO(W, MGR).act('approve');
    ok((await po(W)).st === 'APPROVED', 'ผู้จัดการอนุมัติ');
    r = await PO(W).act('reopen');
    ok(r.status === 400, 'ถอยกลับเป็นร่างต้องมีเหตุผล', r.body);
    r = await PO(W).act('reopen', { reason: 'ผู้ขายขึ้นราคา' });
    o = await po(W);
    const alog = await q(`SELECT Action FROM dbo.Pd_PoApproveLog WHERE VendorPONo = @N AND Action = 'REOPEN'`, rq => rq.input('N', sql.VarChar(20), W));
    h = await hist('PO', W);
    ok(r.status === 200 && o.st === 'DRAFT' && !o.approved1 && alog.length === 1 && h[0] && h[0].old.Status === 'APPROVED', 'ถอยใบอนุมัติแล้วกลับเป็นร่าง ล้างผู้อนุมัติ บันทึกไว้', o);
    r = await PO(W).act('save', { lines: [{ id: productId, qty: 60, cost: 1050 }] });
    ok(r.status === 200, 'แก้ราคาใบที่ถอยกลับมาได้', r.body);
    await PO(W).act('submit'); await PO(W, MGR).act('approve'); await PO(W).act('send', { date: today });
    r = await PO(W).act('reopen', { reason: 'ส่งแล้ว' });
    ok(r.status === 400, 'ใบที่ส่งผู้ขายแล้วถอยกลับไม่ได้', r.body);

    console.log('4 ราคา 3 รายทุกบรรทัด');
    r = await post('procurement/purchase-orders/create', { supplier: SUP, lines: [{ id: productId, qty: 250, cost: 1000 }] });
    const RQ = r.body.no;
    await PO(RQ).act('save', { lines: [{ id: productId, qty: 250, cost: 1000 }] });
    r = await PO(RQ).act('submit');
    ok(r.status === 400 && new RegExp(SKU).test(r.body.error || ''), 'ยอด 250,000 มีราคาผู้ขายรายเดียว ส่งอนุมัติไม่ได้ (บอก SKU ที่ขาด)', r.body);
    await post('procurement/supplier-price', { id: productId, supplier: SUP2, price: 1020 });
    await post('procurement/supplier-price', { id: productId, supplier: SUP3, price: 1030 });
    r = await PO(RQ).act('submit');
    ok(r.status === 200 && r.body.level === 2, 'ครบ 3 ราย ส่งอนุมัติได้', r.body);
    r = await post('procurement/suppliers/save', { code: SUP, name: TAG + ' ผู้ขาย 1 แก้', payDays: 45, active: false });
    ok(r.status === 400 && /ยืนยันอีกครั้ง/.test(r.body.error || ''), 'ปิดใช้งานผู้ขายที่มีใบค้าง ต้องยืนยัน', r.body);
    r = await post('procurement/suppliers/save', { code: SUP, name: TAG + ' ผู้ขาย 1 แก้', payDays: 45, active: false, force: true, reason: 'เลิกค้า' });
    ok(r.status === 200, 'ยืนยันแล้วปิดใช้งานได้', r.body);
    await post('procurement/suppliers/save', { code: SUP, name: TAG + ' ผู้ขาย 1 แก้', payDays: 45, active: true });
    await PO(RQ, MGR).act('approve', { approve: false, note: 'ไม่ซื้อ' });
    await PO(RQ).act('cancel', { reason: 'ทดสอบ' });

    console.log('5 แก้หัวใบรับ');
    const G = await sentPo(10, 1000);
    r = await post('procurement/receive-goods/create', { no: G, doc: 'ZZPE-D1', date: today, invoice: 'ZZPE-I1', vat: 280, wht: 40, lines: [{ line: 1, qty: 4, cost: 1000 }] });
    const R1 = r.body.id;
    ok(r.status === 200 && R1, 'รับของ 4 ชิ้น VAT 280 หัก ณ ที่จ่าย 40', r.body);
    r = await post('procurement/receive-goods/create', { no: G, doc: 'ZZPE-D2', date: today, lines: [{ line: 1, qty: 2, cost: 1000 }] });
    const R2 = r.body.id;
    let list = (await get('procurement/purchase-orders/' + G + '/receipts')).body.rows || [];
    ok(list.length === 2 && list[0].vat === 280 && list[0].lines[0].qty === 4, 'ดูใบรับของของใบสั่ง', list);
    ok((await get('procurement/purchase-orders/' + G + '/receipts', SALE)).status === 403, 'Sale ดูใบรับของ (ต้นทุน) ไม่ได้');
    r = await post('procurement/receipt-edit', { id: R1, doc: 'ZZPE-D1', invoice: 'ZZPE-I1', vat: 280, wht: 40 });
    ok(r.status === 400, 'แก้หัวใบรับต้องมีเหตุผล', r.body);
    r = await post('procurement/receipt-edit', { id: R2, doc: 'ZZPE-D1', vat: 0, wht: 0, reason: 'ใช้เลขซ้ำ' });
    ok(r.status === 400, 'เลขเอกสารรับซ้ำกับใบอื่นไม่ได้', r.body);
    r = await post('procurement/receipt-edit', { id: R1, doc: 'ZZPE-D1A', invoice: 'ZZPE-I1', vat: 280, wht: 0, reason: 'ผู้ขายไม่หัก ณ ที่จ่าย' });
    h = await hist('RECEIPT', R1);
    ok(r.status === 200 && (await rc(R1)).WhtAmt === 0 && (await rc(R1)).DocNo === 'ZZPE-D1A' && h[0] && h[0].old.WhtAmt === 40, 'แก้หัวใบรับ เก็บค่าเดิม', h);

    console.log('6 จ่ายบางส่วน / ยกเลิกการจ่าย');
    const net1 = 4000 + 280;
    r = await post('account/payable', { id: R1, paid: today, pay: 1000, ref: 'โอน 1' }, STAFF);
    ok(r.status === 403, 'จัดซื้อบันทึกจ่ายไม่ได้', r.status);
    r = await post('account/payable', { id: R1, paid: today, pay: 1000, ref: 'โอน 1' }, ACC);
    let x = await payRow(R1);
    ok(r.status === 200 && !x.isPaid && x.paidAmt === 1000 && x.amount === net1 - 1000, 'จ่ายบางส่วนพร้อมวันที่ ยังค้างส่วนที่เหลือ', x);
    ok(await cashPo(G) === 1000, 'เงินออก (v_Ac_CashOut) นับจ่ายบางส่วน', await cashPo(G));
    r = await post('procurement/receipt-void', { id: R1, reason: 'ทดสอบ' });
    ok(r.status === 400 && /จ่ายแล้ว/.test(r.body.error || ''), 'ใบที่จ่ายบางส่วนแล้ว ยกเลิกใบรับไม่ได้', r.body);
    r = await post('procurement/receipt-return', { id: R1, line: 1, qty: 1, reason: 'ทดสอบ' });
    ok(r.status === 400, 'ใบที่จ่ายบางส่วนแล้ว คืนผู้ขายไม่ได้', r.body);
    r = await post('procurement/receipt-edit', { id: R1, doc: 'ZZPE-D1A', vat: 0, wht: 0, reason: 'ทดสอบ' });
    ok(r.status === 400, 'ใบที่จ่ายบางส่วนแล้ว แก้หัวใบไม่ได้', r.body);
    r = await post('account/payable', { id: R1, invoice: 'ZZPE-I9', paid: '', reason: 'แก้เลข' }, ACC);
    ok(r.status === 400, 'จ่ายบางส่วนแล้ว เปลี่ยนเลขใบแจ้งหนี้ไม่ได้', r.body);
    r = await post('account/payable', { id: R1, void: true }, ACC);
    ok(r.status === 400, 'ยกเลิกการจ่ายต้องมีเหตุผล', r.body);
    r = await post('account/payable', { id: R1, void: true, reason: 'โอนผิดบัญชี' }, ACC);
    x = await payRow(R1);
    ok(r.status === 200 && !x.paidAmt && x.amount === net1 && await cashPo(G) === 0, 'ยกเลิกการจ่ายบางส่วน ยอดกลับ เงินออกหักคืน', { x, cash: await cashPo(G) });
    r = await post('account/payable', { id: R1, paid: today, ref: 'โอน 2' }, ACC);
    x = await payRow(R1);
    ok(r.status === 200 && x.isPaid && x.paidAmt === net1 && x.amount === net1 && (await rc(R1)).PaidAmt === net1 && await cashPo(G) === net1, 'จ่ายครบ ยอดจ่าย = สินค้า + VAT − หัก ณ ที่จ่าย ตรงกันทุกที่', { x, cash: await cashPo(G) });
    r = await post('account/payable', { id: R1, paid: '', reason: 'ยกเลิกแบบเดิม (ล้างวันที่)' }, ACC);
    ok(r.status === 200 && !(await payRow(R1)).isPaid && await cashPo(G) === 0, 'ล้างวันที่จ่ายแบบเดิมยังยกเลิกได้', r.body);
    const logs = await q(`SELECT Action, CashAmt FROM dbo.Pd_PoPayLog WHERE ReceiptId = @I AND CashAmt IS NOT NULL ORDER BY LogId`, rq => rq.input('I', sql.Int, R1));
    ok(logs.map(l => l.Action).join() === 'PART,VOID,PAY,VOID', 'ทุกการจ่าย / ยกเลิกอยู่ในบันทึกการจ่าย', logs);
    r = await post('account/payable', { ids: [R2, 99999999], invoice: 'ZZPE-I2', paid: today }, ACC);
    ok(r.status === 400 && !(await rc(R2)).PaidDate, 'จ่ายหลายใบ ใบหนึ่งไม่ผ่าน = ไม่จ่ายสักใบ', r.body);

    console.log('7 คืนผู้ขาย');
    const v0 = await vatPocn();
    r = await post('procurement/receipt-return', { id: R1, line: 1, qty: 1, reason: 'ชำรุด' });
    const v1 = await vatPocn();
    ok(r.status === 200 && r2(v1 - v0) === -70, 'คืนผู้ขาย 1 ชิ้น ลดภาษีซื้อเดือนนี้ 70 (POCN)', { v0, v1 });
    x = await payRow(R1);
    ok(x.amount === net1 - 1000, 'ยอดค้างหักคืนผู้ขาย', x);
    r = await post('account/payable', { id: R1, paid: today }, ACC);
    x = await payRow(R1);
    ok(r.status === 200 && x.isPaid && x.paidAmt === net1 - 1000 && await cashPo(G) === net1 - 1000, 'จ่ายครบหลังคืน ยอดจ่ายหักคืนแล้ว', x);
    await post('account/payable', { id: R1, void: true, reason: 'คืนค่า' }, ACC);

    console.log('8 ค่าขนส่ง / อากร');
    r = await post('procurement/receive-goods/create', { no: G, doc: 'ZZPE-D3', date: today, freight: 300, freightPayee: TAG + ' ขนส่ง', lines: [{ line: 1, qty: 1, cost: 1000 }] }, RA);
    const R3 = r.body.id;
    const ch = (await q('SELECT ChargeId FROM dbo.Pd_PoCharge WHERE ReceiptId = @I', rq => rq.input('I', sql.Int, R3)))[0];
    ok(r.status === 200 && ch, 'รับของพร้อมค่าขนส่งจ่ายแยก', r.body);
    r = await post('account/payable', { id: -ch.ChargeId, paid: today }, RA);
    ok(r.status === 400 && /ตัวเองรับ/.test(r.body.error || ''), 'คนรับของจ่ายค่าขนส่งของใบตัวเองไม่ได้', r.body);
    r = await post('account/payable', { id: -ch.ChargeId, paid: today, ref: 'เงินสด' }, ACC);
    const chLog = await q(`SELECT Action FROM dbo.Pd_PoPayLog WHERE ChargeId = @C`, rq => rq.input('C', sql.Int, ch.ChargeId));
    ok(r.status === 200 && chLog.length === 1 && chLog[0].Action === 'PAY', 'จ่ายค่าขนส่ง มีบันทึก', chLog);
    r = await post('procurement/receipt-void', { id: R3, reason: 'ทดสอบ' });
    ok(r.status === 400 && /ค่าขนส่ง/.test(r.body.error || ''), 'ค่าขนส่งจ่ายแล้ว ยกเลิกใบรับไม่ได้', r.body);
    r = await post('account/payable', { id: -ch.ChargeId, paid: '' }, ACC);
    ok(r.status === 400, 'ยกเลิกจ่ายค่าขนส่งต้องมีเหตุผล', r.body);
    r = await post('account/payable', { id: -ch.ChargeId, void: true, reason: 'จ่ายผิดเจ้า' }, ACC);
    ok(r.status === 200 && (await q(`SELECT N = COUNT(*) FROM dbo.Pd_PoPayLog WHERE ChargeId = @C AND Action = 'VOID'`, rq => rq.input('C', sql.Int, ch.ChargeId)))[0].N === 1, 'ยกเลิกจ่ายค่าขนส่งพร้อมเหตุผล มีบันทึก', r.body);
    r = await post('procurement/receipt-void', { id: R3, reason: 'รับผิดใบ' });
    ok(r.status === 200, 'ยกเลิกการจ่ายแล้ว ยกเลิกใบรับได้', r.body);

    console.log('9 เดือนที่ปิดบัญชี');
    const C = await sentPo(5, 1000);
    await q(`UPDATE dbo.Pd_PurchaseOrder SET PODate = '2026-04-01' WHERE VendorPONo = @N`, rq => rq.input('N', sql.VarChar(20), C));
    r = await post('procurement/receive-goods/create', { no: C, doc: 'ZZPE-D4', date: CLOSED, lines: [{ line: 1, qty: 1, cost: 1000 }] });
    ok(r.status === 400 && /ปิดแล้ว/.test(r.body.error || ''), 'รับของย้อนในเดือนที่ปิดไม่ได้', r.body);
    r = await post('procurement/receive-goods/create', { no: C, doc: 'ZZPE-D4', date: today, lines: [{ line: 1, qty: 1, cost: 1000 }] });
    const R4 = r.body.id;
    await q(`UPDATE dbo.Pd_PoReceipt SET ReceiptDate = '${CLOSED}' WHERE ReceiptId = @I`, rq => rq.input('I', sql.Int, R4));
    r = await post('procurement/receipt-void', { id: R4, reason: 'ทดสอบ' });
    ok(r.status === 400 && /ปิดแล้ว/.test(r.body.error || ''), 'ยกเลิกใบรับของเดือนที่ปิดไม่ได้', r.body);
    r = await post('procurement/receipt-edit', { id: R4, doc: 'ZZPE-D4', vat: 70, wht: 0, reason: 'ทดสอบ' });
    ok(r.status === 400 && /ปิดแล้ว/.test(r.body.error || ''), 'แก้ VAT ใบรับของเดือนที่ปิดไม่ได้', r.body);
    r = await post('account/payable', { id: R4, invoice: 'ZZPE-I4', paid: CLOSED }, ACC);
    ok(r.status === 400 && /ปิดแล้ว/.test(r.body.error || ''), 'บันทึกจ่ายย้อนในเดือนที่ปิดไม่ได้', r.body);
    await q(`UPDATE dbo.Pd_PoReceipt SET ReceiptDate = CAST(GETDATE() AS DATE) WHERE ReceiptId = @I`, rq => rq.input('I', sql.Int, R4));

    console.log('9b แก้วันที่ / จำนวน / ราคาใบรับ (ยกเลิกแล้วรับใหม่ในธุรกรรมเดียว)');
    const E = await sentPo(5, 1000);
    r = await post('procurement/receive-goods/create', { no: E, doc: 'ZZPE-D5', date: today, lines: [{ line: 1, qty: 5, cost: 1000 }] });
    const R5 = r.body.id;
    const stock0 = (await q('SELECT OnHand FROM dbo.Pd_Product WHERE ProductId = @P', rq => rq.input('P', sql.Int, productId)))[0].OnHand;
    r = await post('procurement/receipt-redo', { id: R5, doc: 'ZZPE-D5', date: today, lines: [{ line: 1, qty: 3, cost: 1010 }] });
    ok(r.status === 400 && /เหตุผล/.test(r.body.error || ''), 'แก้ใบรับต้องมีเหตุผล', r.body);
    r = await post('procurement/receipt-redo', { id: R5, reason: 'นับผิด', doc: 'ZZPE-D5', date: today, lines: [{ line: 1, qty: 9, cost: 1010 }] });
    const keep = (await q('SELECT Status FROM dbo.Pd_PoReceipt WHERE ReceiptId = @I', rq => rq.input('I', sql.Int, R5)))[0];
    ok(r.status === 400 && keep.Status !== 'VOID', 'รับใหม่ไม่ผ่าน (เกินยอดสั่ง) : ใบเดิมยังอยู่ ไม่ถูกยกเลิก', { r: r.body, keep });
    r = await post('procurement/receipt-redo', { id: R5, reason: 'นับผิด', doc: 'ZZPE-D5', date: today, lines: [{ line: 1, qty: 3, cost: 1010 }] });
    const R6 = r.body.id;
    const rows = await q(`SELECT ReceiptId, Status, Qty = (SELECT SUM(Qty) FROM dbo.Pd_PoReceiptLine l WHERE l.ReceiptId = r.ReceiptId) FROM dbo.Pd_PoReceipt r WHERE ReceiptId IN (@A, @B)`,
      rq => rq.input('A', sql.Int, R5).input('B', sql.Int, R6));
    const oldR = rows.find(x => x.ReceiptId === R5), newR = rows.find(x => x.ReceiptId === R6);
    const stock1 = (await q('SELECT OnHand FROM dbo.Pd_Product WHERE ProductId = @P', rq => rq.input('P', sql.Int, productId)))[0].OnHand;
    const redoH = await q(`SELECT OldJson FROM dbo.Pd_EditHist WHERE Tbl = 'RECEIPT' AND Action = 'REDO' AND RowId = @R`, rq => rq.input('R', sql.NVarChar(30), String(R6)));
    ok(r.status === 200 && R6 && R6 !== R5 && oldR.Status === 'VOID' && newR && Number(newR.Qty) === 3, 'แก้ใบรับ : ใบเดิมยกเลิก ใบใหม่ 3 ชิ้น เลขเอกสารเดิมใช้ต่อได้', { r: r.body, rows });
    ok(Number(stock1) === Number(stock0) - 2, 'สต็อกลดตามจำนวนที่แก้ (5 → 3)', { stock0, stock1 });
    ok(redoH.length === 1 && JSON.parse(redoH[0].OldJson).from === R5, 'ประวัติบอกว่าใบใหม่แก้จากใบไหน', redoH);

    console.log('10 ตั้งค่าจัดซื้อ');
    r = await post('procurement/settings', { approve1: 50000, approve2: 200000, costVar: 150, rfqMin: 200000 }, GM);
    ok(r.status === 400, '% ราคาต่างเกิน 100 ไม่ได้', r.body);
    r = await post('procurement/settings', { approve1: 60000, approve2: 250000, costVar: 8, rfqMin: 300000, reason: 'ปรับวงเงิน' }, MGR);
    ok(r.status === 403, 'ผู้จัดการขายตั้งค่าไม่ได้ (GM / MD)', r.status);
    r = await post('procurement/settings', { approve1: 60000, approve2: 250000, costVar: 8, rfqMin: 300000, reason: 'ปรับวงเงิน' }, GM);
    const st = (await get('procurement/settings')).body;
    h = await hist('SETTING', '1');
    ok(r.status === 200 && st.costVar === 8 && st.rfqMin === 300000 && h[0] && h[0].old.Approve1Amt === Number(setting.Approve1Amt), 'ตั้งค่าครบทุกช่อง เก็บค่าเดิม', { st, h: h[0] });
  } catch (e) {
    fail++; console.log('  FAIL ข้อผิดพลาด', e.stack || e.message);
  } finally {
    try {
      await p.request()
        .input('A1', sql.Decimal(14, 2), setting.Approve1Amt).input('A2', sql.Decimal(14, 2), setting.Approve2Amt)
        .input('V', sql.Decimal(6, 2), setting.CostVarPct).input('Q', sql.Decimal(14, 2), setting.RfqMinAmt)
        .input('T', sql.NVarChar(60), TAG + '%').input('K', sql.VarChar(40), SKU)
        .query(`
        UPDATE dbo.Pd_PurchaseSetting SET Approve1Amt = @A1, Approve2Amt = @A2, CostVarPct = @V, RfqMinAmt = @Q WHERE Id = 1;
        DECLARE @po TABLE (No VARCHAR(20));
        INSERT @po SELECT VendorPONo FROM dbo.Pd_PurchaseOrder WHERE SupplierCode IN ('ZZPE1','ZZPE2','ZZPE3');
        DELETE dbo.Pd_EditHist WHERE ChangedBy LIKE @T OR (Tbl = 'SUPPLIER' AND RowId LIKE 'ZZPE%') OR (Tbl = 'PO' AND RowId IN (SELECT No FROM @po))
          OR (Tbl = 'PRICE' AND RowId IN (SELECT CONVERT(NVARCHAR(12), ProductId) + N'/' + s.c FROM dbo.Pd_Product, (VALUES ('ZZPE1'),('ZZPE2'),('ZZPE3')) s(c) WHERE Sku = @K));
        DELETE g FROM dbo.Pd_PoPayLog g JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = g.ReceiptId WHERE r.VendorPONo IN (SELECT No FROM @po);
        DELETE c FROM dbo.Pd_PoCredit c JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = c.ReceiptId WHERE r.VendorPONo IN (SELECT No FROM @po);
        DELETE c FROM dbo.Pd_PoCharge c JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = c.ReceiptId WHERE r.VendorPONo IN (SELECT No FROM @po);
        DELETE rl FROM dbo.Pd_PoReceiptLine rl JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = rl.ReceiptId WHERE r.VendorPONo IN (SELECT No FROM @po);
        DELETE dbo.Pd_PoReceipt WHERE VendorPONo IN (SELECT No FROM @po);
        DELETE dbo.Pd_PoApproveLog WHERE VendorPONo IN (SELECT No FROM @po);
        DELETE dbo.Pd_PurchaseOrderLine WHERE VendorPONo IN (SELECT No FROM @po);
        DELETE dbo.Pd_PurchaseOrder WHERE VendorPONo IN (SELECT No FROM @po);
        DELETE dbo.Pd_PurchaseRequest WHERE RequestedBy LIKE @T;
        DELETE sp FROM dbo.Pd_SupplierPrice sp JOIN dbo.Pd_Product p ON p.ProductId = sp.ProductId WHERE p.Sku = @K;
        DELETE m FROM dbo.Pd_StockMove m JOIN dbo.Pd_Product p ON p.ProductId = m.ProductId WHERE p.Sku = @K;
        DELETE dbo.Pd_Product WHERE Sku = @K;
        DELETE dbo.Pd_SupplierPrice WHERE SupplierCode IN ('ZZPE1','ZZPE2','ZZPE3');
        DELETE dbo.Pd_Supplier WHERE SupplierCode IN ('ZZPE1','ZZPE2','ZZPE3');`);
      await p.request().query(`DELETE n FROM dbo.Sys_Notify n WHERE n.Kind = 'PO_APPROVAL' AND NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrder h WHERE h.VendorPONo = n.DocRef)`).catch(() => {});
    } catch (e) { console.log('ลบข้อมูลทดสอบไม่ได้', e.message); }
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    await p.close();
    process.exitCode = fail ? 1 : 0;
  }
})();
