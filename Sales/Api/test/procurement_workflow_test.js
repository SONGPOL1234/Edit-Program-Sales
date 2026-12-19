require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : จัดซื้อ (Database/Procurement_Workflow.sql, modules/procurement, เจ้าหนี้ใน finance)
   สิทธิ์ ทะเบียนผู้ขาย ใบสั่ง ร่าง → อนุมัติตามวงเงิน → ส่ง → รับ / ยกเลิก การรับของ (วันที่ เลขเอกสาร รับเกิน)
   เลยกำหนดส่ง ผลงานผู้ขายรวมผู้รับเหมาซ่อม เจ้าหนี้และเงินออก ลูกค้ารอของ ด่วน และงานของฉัน
   สร้างผู้ขาย สินค้า ใบเสนอราคาสินค้า 1 ใบ แล้วลบทิ้งตอนจบ
   รัน : npm run test:procurement     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const USER = 'ทดสอบจัดซื้อ';
const SUP = 'SUP-PW';
const SKU = 'SKU-PW-' + Date.now().toString(36).toUpperCase().slice(-5);
const DESC = 'สินค้าทดสอบจัดซื้อ ' + SKU;

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const H = roles => roles ? { 'X-User': encodeURIComponent(USER + ' ' + roles), 'X-Roles': roles } : { 'X-User': encodeURIComponent(USER) };
async function get(path, roles) {
  const r = await fetch(BASE + path, { headers: H(roles) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, roles) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { ...H(roles), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const today = iso(new Date());
const addDays = (s, n) => iso(new Date(new Date(s + 'T00:00:00').getTime() + n * 864e5));

(async () => {
  const p = await pool();
  let productId, qn = null;
  const purchase = async () => (await get('product/purchase')).body;
  const order = async no => (await purchase()).orders.find(o => o.no === no);
  const PO = (no, roles) => ({ act: (a, b) => post('procurement/purchase-orders/' + a, { no, ...(b || {}) }, roles) });
  try {
    console.log('ผู้ขาย');
    let r = await post('product/supplier', { code: SUP, name: 'ผู้ขายทดสอบจัดซื้อ' }, 'SALE');
    ok(r.status === 403, 'Sale เพิ่มผู้ขายไม่ได้', r.status);
    r = await post('product/supplier', { code: SUP, name: 'ผู้ขายทดสอบจัดซื้อ', email: 'ไม่ใช่อีเมล' }, 'STAFF');
    ok(r.status === 400, 'อีเมลผิดรูปแบบไม่รับ', r.body);
    r = await post('product/supplier', { code: SUP, name: 'ผู้ขายทดสอบจัดซื้อ', lead: 10, taxId: '0105555000001', contact: 'คุณทดสอบ',
      tel: '02-000-0000', email: 'test@example.com', payDays: 45, term: 'เครดิต 45 วัน', address: 'กรุงเทพ', active: true }, 'STAFF');
    ok(r.status === 200, 'เจ้าหน้าที่บันทึกผู้ขายครบทุกช่อง', r.body);
    let s = (await purchase()).allSuppliers.find(x => x.code === SUP);
    ok(s && s.taxId === '0105555000001' && s.payDays === 45 && s.email === 'test@example.com' && s.contact === 'คุณทดสอบ' && s.active, 'อ่านทะเบียนผู้ขายกลับได้', s);

    r = await post('product/product', { sku: SKU, name: DESC, categoryId: 0, price: 9000, rop: 5, cycle: 0, supplier: SUP, unit: 'ชิ้น' });
    productId = r.body.id;
    ok(r.status === 200 && productId, 'สร้างสินค้าทดสอบ', r.body);

    console.log('ลูกค้ารอของ');
    r = await post('quotation/save', { custId: (await p.request().query('SELECT TOP 1 CustomerNo FROM dbo.Cus_Party WHERE IsActive = 1 ORDER BY CustomerNo')).recordset[0].CustomerNo,
      custName: 'ลูกค้าทดสอบจัดซื้อ', type: 'Product', subject: 'ทดสอบจัดซื้อ ' + SKU, amount: 27000, sale: USER, st: 'DRAFT' });
    qn = r.body.no;
    ok(!!qn, 'เปิดใบเสนอราคาสินค้า', r.body);
    await p.request().input('No', sql.NVarChar(30), qn).input('D', sql.NVarChar(150), DESC).input('Id', sql.Int, productId).query(`
      UPDATE dbo.Qt_Quotation SET QStatus = 'PO_RECEIVED' WHERE QNNo = @No;
      INSERT dbo.Qt_QuotationItem (QNNo, LineNum, Description, Model, Qty, UnitPrice, LineStatus, PONo, PODate)
      VALUES (@No, 1, @D, N'', 3, 9000, 'JOB', N'PO-CUST-PW', CAST(GETDATE() AS DATE));
      INSERT dbo.Pd_ProductAlias (ProductId, Description, Model) VALUES (@Id, @D, N'');`);
    let sg = (await purchase()).suggest.find(x => x.sku === SKU);
    ok(sg && sg.urgent && sg.demand === 3 && sg.short === 3 && sg.suggest >= 3, 'ลูกค้ารอ 3 ชิ้น ของไม่มี = ด่วน แนะนำสั่งพอส่ง', sg);
    let dm = (await get('procurement/demand', 'GM')).body.rows.find(x => x.sku === SKU);
    ok(dm && dm.no === qn && dm.qty === 3 && !dm.ready, 'ผู้จัดการเห็นลูกค้าที่รอของ', dm);
    dm = (await get('procurement/demand', 'SALE')).body.rows.find(x => x.sku === SKU);
    ok(dm && dm.no == null && !dm.mine, 'Sale ไม่เห็นเลขใบและชื่อลูกค้าของ Sale อื่น', dm);

    console.log('สิทธิ์');
    for (const [path, roles, want] of [['product/po', 'SALE', 403], ['product/po', 'ACCOUNT', 403], ['procurement/purchase-orders/create', 'SALE', 403],
      ['product/receive-po', 'SALE', 403], ['procurement/purchase-orders/approve', 'ADMIN', 403], ['procurement/purchase-orders/approve', 'STAFF', 403],
      ['procurement/purchase-orders/send', 'ACCOUNT', 403], ['procurement/supplier-invoices/pay', 'STAFF', 403], ['account/payable', 'SALE', 403],
      ['procurement/settings', 'SALES_MGR', 403]]) {
      r = await post(path, { supplier: SUP, no: 'X' }, roles);
      ok(r.status === want, `${roles} POST /api/${path} ได้ ${want}`, r.status);
    }
    r = await get('procurement/supplier-invoices', 'SALE');
    ok(r.status === 403, 'Sale ดูเจ้าหนี้ไม่ได้', r.status);
    r = await get('procurement/purchase-orders', 'SALE');
    ok(r.status === 200, 'Sale ดูใบสั่งได้ (อ่านอย่างเดียว)', r.status);

    console.log('ผู้ขายปิดใช้งานสั่งไม่ได้');
    await post('product/supplier', { code: SUP, name: 'ผู้ขายทดสอบจัดซื้อ', lead: 10, payDays: 45, active: false }, 'STAFF');
    r = await post('product/po', { supplier: SUP, lines: [{ id: productId, qty: 1 }] }, 'STAFF');
    ok(r.status === 400, 'ผู้ขายปิดใช้งาน สร้างใบสั่งไม่ได้', r.body);
    await post('product/supplier', { code: SUP, name: 'ผู้ขายทดสอบจัดซื้อ', lead: 10, taxId: '0105555000001', payDays: 45, active: true }, 'STAFF');

    console.log('ใบสั่งขั้น 1 : ผู้จัดการอนุมัติ');
    const MAKER = 'STAFF,SALES_MGR';
    r = await post('product/po', { supplier: SUP, lines: [{ id: productId, qty: 10 }] }, MAKER);
    const A = r.body.no;
    ok(r.status === 200 && A, 'สร้างใบสั่งร่าง', r.body);
    sg = (await purchase()).suggest.find(x => x.sku === SKU);
    ok(!sg || !sg.urgent, 'มีใบสั่งกำลังมาแล้ว ไม่ด่วนอีก', sg);
    r = await PO(A, MAKER).act('save', { eta: addDays(today, -400) });
    ok(r.status === 400, 'วันนัดส่งก่อนวันสั่งไม่ได้', r.body);
    r = await PO(A, MAKER).act('save', { eta: addDays(today, 10), remark: 'ส่งที่คลัง', lines: [{ id: productId, qty: 10, cost: 6000 }] });
    ok(r.status === 200, 'แก้ราคาใบร่าง', r.body);
    r = await post('product/receive-po', { no: A, doc: 'D-A1', lines: [{ line: 1, qty: 1 }] }, 'STAFF');
    ok(r.status === 400, 'ใบร่างรับของไม่ได้', r.body);
    r = await PO(A, MAKER).act('send');
    ok(r.status === 400, 'ยังไม่อนุมัติ ส่งผู้ขายไม่ได้', r.body);
    r = await PO(A, MAKER).act('submit');
    ok(r.status === 200 && r.body.st === 'WAITAPP' && r.body.level === 1 && r.body.amount === 60000, 'ยอด 60,000 รอผู้จัดการอนุมัติ', r.body);
    r = await PO(A, MAKER).act('save', { remark: 'แก้หลังส่ง' });
    ok(r.status === 400, 'ส่งอนุมัติแล้วแก้ไม่ได้', r.body);
    r = await PO(A, MAKER).act('approve');
    ok(r.status === 400, 'ผู้สร้างอนุมัติใบตัวเองไม่ได้', r.body);
    r = await PO(A, 'SALES_MGR').act('approve');
    ok(r.status === 200 && (await order(A)).st === 'APPROVED', 'ผู้จัดการอนุมัติ', r.body);
    r = await PO(A, 'STAFF').act('send', { date: addDays(today, 1) });
    ok(r.status === 400, 'วันส่งเป็นวันอนาคตไม่ได้', r.body);
    r = await PO(A, 'STAFF').act('send', { date: today });
    let o = await order(A);
    ok(r.status === 200 && o.st === 'SENT' && o.sent === today && o.eta === addDays(today, 10), 'ส่งผู้ขายแล้ว เก็บวันส่ง', o);
    const myWork = async () => (await get('crm/my-work?user=' + encodeURIComponent(USER))).body.due || [];
    let eta = (await myWork()).find(x => x.kind === 'ETA' && x.title === qn);
    const dmy = addDays(today, 10).split('-').reverse().join('/');
    ok(eta && eta.when === addDays(today, 10) && eta.why.includes('กำหนดเข้า ' + dmy) && eta.why.includes(A), 'Sale เห็นกำหนดของเข้าจากใบสั่งซื้อผู้ขาย', eta);

    console.log('รับของ');
    r = await post('product/receive-po', { no: A, lines: [{ line: 1, qty: 4 }] }, 'ACCOUNT');
    ok(r.status === 400, 'ไม่มีเลขเอกสารรับไม่ได้', r.body);
    r = await post('product/receive-po', { no: A, doc: 'D-A1', date: addDays(today, 1), lines: [{ line: 1, qty: 4 }] }, 'ACCOUNT');
    ok(r.status === 400, 'วันรับเป็นวันอนาคตไม่ได้', r.body);
    r = await post('product/receive-po', { no: A, doc: 'D-A1', lines: [{ line: 1, qty: 11 }] }, 'ACCOUNT');
    ok(r.status === 400 && /เกิน/.test(r.body.error || ''), 'รับเกินยอดค้างแจ้งข้อผิดพลาด ไม่ตัดเงียบ', r.body);
    r = await post('product/receive-po', { no: A, doc: 'D-A1', date: today, invoice: 'INV-A1', lines: [{ line: 1, qty: 4, cost: 6300 }] }, 'ACCOUNT');
    const rc1 = r.body.id;
    o = await order(A);
    ok(r.status === 200 && rc1 && o.st === 'PARTIAL' && o.received === 4, 'บัญชีรับของบางส่วน', { body: r.body, st: o && o.st });
    r = await post('product/receive-po', { no: A, doc: 'D-A1', lines: [{ line: 1, qty: 1 }] }, 'STAFF');
    ok(r.status === 400, 'เลขเอกสารรับซ้ำในผู้ขายเดียวกันไม่ได้', r.body);
    let rcpt = (await p.request().input('Id', sql.Int, rc1).query(`SELECT Due = CONVERT(CHAR(10), DueDate, 23), D = CONVERT(CHAR(10), ReceiptDate, 23), SupInvoiceNo,
      Lines = (SELECT COUNT(*) FROM dbo.Pd_PoReceiptLine WHERE ReceiptId = @Id) FROM dbo.Pd_PoReceipt WHERE ReceiptId = @Id`)).recordset[0];
    ok(rcpt.D === today && rcpt.Due === addDays(today, 45) && rcpt.SupInvoiceNo === 'INV-A1' && rcpt.Lines === 1, 'ครบกำหนดจ่าย = วันรับ + เครดิต 45 วัน', rcpt);
    const w = (await get('crm/my-work?user=' + encodeURIComponent(USER))).body.due.find(x => x.kind === 'STOCK' && x.title === qn);
    ok(!!w, 'ของเข้าพอส่ง Sale เห็นในงานของฉัน', w);
    eta = (await myWork()).find(x => x.kind === 'ETA' && x.title === qn);
    ok(!eta, 'ของเข้าพอแล้ว ไม่แสดงรอของเข้า', eta);
    dm = (await get('procurement/demand', 'GM')).body.rows.find(x => x.sku === SKU);
    ok(dm && dm.ready, 'ลูกค้าที่รอ พร้อมส่งแล้ว', dm);
    r = await post('product/receive-po', { no: A, doc: 'D-A2', date: today, lines: [{ line: 1, qty: 6, cost: 6300 }] }, 'STAFF');
    o = await order(A);
    ok(r.status === 200 && o.st === 'RECEIVED' && o.lines[0].orderCost === 6000 && o.lines[0].cost === 6300, 'รับครบ ราคาตอนสั่งยังอยู่', o && o.lines);
    /* จับคู่สามทาง (ขั้น 52) : รับราคา 6,300 ทั้งสองครั้ง สั่งไว้ 6,000 = ราคาต่าง 5% */
    r = await get('procurement/three-way?status=ALL', 'SALE');
    ok(r.status === 403, 'Sale ดูจับคู่สามทางไม่ได้', r.status);
    r = await get('procurement/three-way?status=XX', 'ACCOUNT');
    ok(r.status === 400, 'สถานะจับคู่ผิด : 400', r.status);
    r = await get('procurement/three-way', 'ACCOUNT');
    const tw = (r.body.rows || []).filter(x => x.VendorPONo === A);
    const tw1 = tw.find(x => x.ReceiptId === rc1) || {};
    ok(r.status === 200 && tw.length === 2 && tw.every(x => x.MatchStatus === 'PRICE' && +x.PriceVarPct === 5 && x.PoOpenQty === 0),
      'จับคู่สามทาง : สองใบรับ ราคาต่าง 5% ไม่ค้างส่ง', tw.map(x => [x.MatchStatus, x.PriceVarPct, x.PoOpenQty]));
    ok(tw1.PoAmt === 24000 && tw1.RecAmt === 25200 && tw1.SupInvoiceNo === 'INV-A1', 'ใบรับแรก : ตามใบสั่ง 24,000 รับจริง 25,200', tw1);
    r = await get('procurement/three-way?status=NO_INV', 'GM');
    ok(r.status === 200 && !r.body.rows.some(x => x.VendorPONo === A), 'ราคาต่างมาก่อนไม่มีใบแจ้งหนี้', r.status);
    r = await post('product/receive-po', { no: A, doc: 'D-A3', lines: [{ line: 1, qty: 1 }] }, 'STAFF');
    ok(r.status === 400, 'ใบรับครบแล้วรับซ้ำไม่ได้', r.body);
    r = await PO(A, 'STAFF').act('cancel', { reason: 'ทดสอบ' });
    ok(r.status === 400, 'ใบรับครบยกเลิกไม่ได้', r.body);

    console.log('ใบสั่งขั้น 2 : GM / MD');
    r = await post('product/po', { supplier: SUP, lines: [{ id: productId, qty: 50, cost: 5000 }] }, 'STAFF');
    const B = r.body.no;
    r = await PO(B, 'STAFF').act('submit');
    ok(r.status === 400 && /3 ราย/.test(r.body.error || ''), 'เกินวงเงินขอราคา ยังไม่มีราคา 3 ราย ส่งอนุมัติไม่ได้', r.body);
    {   /* ราคาผู้ขาย 3 ราย (Procurement_Edit : สินค้าทุกบรรทัด) */
      const others = (await p.request().input('S', sql.VarChar(10), SUP).query(`SELECT TOP 2 SupplierCode FROM dbo.Pd_Supplier WHERE Active = 1 AND SupplierCode <> @S ORDER BY SupplierCode`)).recordset;
      for (const [i, code] of [SUP, ...others.map(x => x.SupplierCode)].entries()) await post('procurement/supplier-price', { id: productId, supplier: code, price: 5000 + i * 100 }, 'STAFF');
    }
    r = await PO(B, 'STAFF').act('submit');
    ok(r.status === 200 && r.body.st === 'WAITAPP' && r.body.level === 2, 'ยอด 250,000 ต้อง GM / MD', r.body);
    r = await PO(B, 'SALES_MGR').act('approve');
    o = await order(B);
    ok(r.status === 200 && o.st === 'WAITAPP' && o.approved1, 'ผู้จัดการอนุมัติขั้นแรก ยังรอ GM', o);
    r = await PO(B, 'SALES_MGR').act('approve');
    ok(r.status === 400, 'ผู้จัดการอนุมัติซ้ำไม่ได้', r.body);
    r = await PO(B, 'GM').act('approve');
    o = await order(B);
    ok(r.status === 200 && o.st === 'APPROVED' && o.approved2, 'GM อนุมัติ', o);
    r = await get('procurement/purchase-orders/' + encodeURIComponent(B) + '/print', 'STAFF');
    ok(r.status === 200 && r.body.supplierInfo && r.body.supplierInfo.taxId === '0105555000001' && r.body.lines.length === 1, 'ข้อมูลพิมพ์ใบสั่งมีผู้ขายครบ', r.body.supplierInfo);
    r = await get('procurement/purchase-orders/' + encodeURIComponent(B) + '/print', 'SALE');
    ok(r.status === 200 && r.body.lines.length === 1 && !(r.body.supplierInfo && r.body.supplierInfo.taxId) && r.body.lines[0].cost == null, 'Sale ไม่เห็นต้นทุนและเลขภาษีผู้ขาย', r.body.supplierInfo);
    await PO(B, 'STAFF').act('send', { date: today });
    await p.request().input('No', sql.VarChar(20), B).query(`UPDATE dbo.Pd_PurchaseOrder SET PODate = DATEADD(DAY, -20, PODate), SentDate = DATEADD(DAY, -20, SentDate), ETA = DATEADD(DAY, -5, CAST(GETDATE() AS DATE)) WHERE VendorPONo = @No`);
    const late = (await get('procurement/late', 'SALE')).body.rows.find(x => x.no === B);
    ok(late && late.daysLate === 5, 'ใบส่งแล้วเลยกำหนด 5 วัน ขึ้นรายการเลยกำหนด', late);
    r = await PO(B, 'STAFF').act('cancel', {});
    ok(r.status === 400, 'ยกเลิกต้องมีเหตุผล', r.body);
    r = await PO(B, 'STAFF').act('cancel', { reason: 'ผู้ขายของหมด' });
    o = await order(B);
    ok(r.status === 200 && o.st === 'CANCEL' && o.cancel === 'ผู้ขายของหมด', 'ยกเลิกพร้อมเหตุผล', o);

    console.log('ตีกลับ');
    r = await post('product/po', { supplier: SUP, lines: [{ id: productId, qty: 20, cost: 5000 }] }, 'STAFF');
    const C = r.body.no;
    await PO(C, 'STAFF').act('submit');
    r = await PO(C, 'SALES_MGR').act('approve', { approve: false });
    ok(r.status === 400, 'ตีกลับต้องมีเหตุผล', r.body);
    r = await PO(C, 'SALES_MGR').act('approve', { approve: false, note: 'ราคาแพงไป' });
    o = await order(C);
    ok(r.status === 200 && o.st === 'DRAFT' && /ราคาแพงไป/.test(o.reject || ''), 'ตีกลับเป็นร่างพร้อมเหตุผล', o);

    console.log('ผลงานผู้ขาย');
    const rq = (await p.request().query(`SELECT TOP 1 QNNo FROM dbo.Qt_Quotation ORDER BY QNNo`)).recordset[0].QNNo;
    await p.request().input('Q', sql.NVarChar(30), rq).input('S', sql.VarChar(10), SUP).query(`
      INSERT dbo.Qt_RepairSend (QNNo, SupplierCode, SentDate, Status, ReceivedDate, Cost, UpdatedBy)
      VALUES (@Q, @S, DATEADD(DAY, -12, CAST(GETDATE() AS DATE)), 'BACK', DATEADD(DAY, -4, CAST(GETDATE() AS DATE)), 1500, N'ทดสอบจัดซื้อ'),
             (@Q, @S, DATEADD(DAY, -30, CAST(GETDATE() AS DATE)), 'SENT', NULL, NULL, N'ทดสอบจัดซื้อ');`);
    const sc = (await get('procurement/supplier-evaluation', 'STAFF')).body.rows.find(x => x.code === SUP);
    ok(sc && sc.done === 1 && sc.onTimePct === 100 && sc.avgLead === 0 && sc.priceVar === 5, 'ใบรับครบตรงเวลา 100% ราคาเบี่ยง +5%', sc);
    ok(sc && sc.repairSends === 2 && sc.repairBack === 1 && sc.repairDays === 8 && sc.repairOnTimePct === 100 && sc.repairLate === 1 && sc.repairCost === 1500,
      'ผู้รับเหมาซ่อม : ส่ง 2 กลับ 1 ใช้ 8 วัน ค้างเกินกำหนด 1', sc);
    const scSale = (await get('procurement/supplier-evaluation', 'SALE')).body.rows.find(x => x.code === SUP);
    ok(scSale && scSale.done === 1 && scSale.priceVar == null && scSale.repairCost == null && scSale.name == null, 'Sale ไม่เห็นต้นทุนผู้ขาย', scSale);

    console.log('เจ้าหนี้และเงินออก');
    const ap = (await get('account/payable', 'ACCOUNT')).body.rows.filter(x => x.supplier === SUP);
    ok(ap.length === 2 && ap.every(x => !x.isPaid && x.amount === 25200 || x.amount === 37800), 'รับของ 2 ครั้ง = เจ้าหนี้ 2 ใบ', ap.map(x => x.amount));
    const one = ap.find(x => x.id === rc1);
    const rc2 = ap.find(x => x.id !== rc1).id;
    r = await post('account/payable', { id: rc1, paid: addDays(today, 1) }, 'GM');
    ok(r.status === 400, 'วันจ่ายเป็นวันอนาคตไม่ได้', r.body);
    const before = ((await get('finance/cash-flow', 'ACCOUNT')).body.rows.find(x => x.id === today.slice(0, 7)) || { supplier: 0 }).supplier;
    r = await post('account/payable', { id: rc1, invoice: 'INV-A1', paid: today, ref: 'โอน 001' }, 'ACCOUNT');
    ok(r.status === 400 && /ตัวเอง/.test((r.body && r.body.error) || ''), 'คนรับของจ่ายใบตัวเองไม่ได้', r.body);
    r = await post('account/payable', { id: rc1, invoice: 'INV-A1', paid: today, ref: 'โอน 001' }, 'GM');
    const paid = (await get('account/payable', 'ACCOUNT')).body.rows.find(x => x.id === rc1);
    ok(r.status === 200 && paid.isPaid && paid.paid === today && paid.ref === 'โอน 001', 'บัญชีบันทึกจ่าย', paid);
    const after = ((await get('finance/cash-flow', 'ACCOUNT')).body.rows.find(x => x.id === today.slice(0, 7)) || { supplier: 0 }).supplier;
    ok(Math.round((after - before) * 100) === Math.round(one.amount * 100), 'ยอดจ่ายเป็นเงินออกเดือนนี้', { before, after, amount: one.amount });
    const board = (await get('account/board', 'ACCOUNT')).body.payable;
    ok(board && board.open >= 37800, 'แดชบอร์ดการเงินมียอดเจ้าหนี้ค้างจ่าย', board);
    r = await post('account/payable', { id: rc1, paid: '' }, 'GM');
    ok(r.status === 400, 'ยกเลิกการจ่ายต้องมีเหตุผล', r.body);
    r = await post('account/payable', { id: rc1, paid: '', reason: 'บันทึกผิด' }, 'GM');
    ok(r.status === 200 && !(await get('account/payable', 'ACCOUNT')).body.rows.find(x => x.id === rc1).isPaid, 'ยกเลิกการจ่ายพร้อมเหตุผล', r.body);
    const voids = (await p.request().input('Id', sql.Int, rc1).query(`SELECT n = COUNT(*) FROM dbo.Pd_PoPayLog WHERE ReceiptId = @Id AND Action = 'VOID'`)).recordset[0].n;
    ok(voids === 1, 'มีประวัติการยกเลิกจ่าย', voids);
    r = await post('account/payable', { id: rc2, invoice: 'INV-A1', paid: today, ref: 'ซ้ำ' }, 'GM');
    ok(r.status === 400 && /ใบแจ้งหนี้/.test((r.body && r.body.error) || ''), 'เลขใบแจ้งหนี้ซ้ำในผู้ขายเดียวกันไม่ได้', r.body);
    r = await post('account/payable', { id: rc2, invoice: 'INV-A2', paid: today, amount: 1 }, 'GM');
    ok(r.status === 400 && /ไม่ใกล้/.test((r.body && r.body.error) || ''), 'ยอดใบแจ้งหนี้ต้องใกล้ยอดรับ', r.body);

    console.log('ราคาเกินเกณฑ์ ปิดยอดค้าง ประวัติอนุมัติ');
    const oh0 = (await p.request().input('K', sql.VarChar(20), SKU).query(`SELECT OnHand FROM dbo.Pd_Product WHERE Sku = @K`)).recordset[0].OnHand;
    r = await post('product/po', { supplier: SUP, lines: [{ id: productId, qty: 1, cost: 6000 }] }, 'STAFF');
    const V = r.body.no;
    await PO(V, 'STAFF').act('submit');
    await PO(V, 'STAFF').act('send', { date: today });
    r = await post('product/receive-po', { no: V, doc: 'D-VAR', lines: [{ line: 1, qty: 1, cost: 9000 }] }, 'STAFF');
    const oh1 = (await p.request().input('K', sql.VarChar(20), SKU).query(`SELECT OnHand FROM dbo.Pd_Product WHERE Sku = @K`)).recordset[0].OnHand;
    ok(r.status === 200 && r.body.hold && Number(oh1) === Number(oh0), 'ราคาเกิน 5% ค้างรอ ไม่เข้าสต็อก', { body: r.body, oh0, oh1 });
    const hid = r.body.id;
    r = await post('procurement/receipt-approve', { id: hid }, 'STAFF');
    ok(r.status === 403, 'เจ้าหน้าที่อนุมัติส่วนต่างไม่ได้', r.status);
    r = await post('procurement/receipt-approve', { id: hid }, 'GM');
    const oh2 = (await p.request().input('K', sql.VarChar(20), SKU).query(`SELECT OnHand FROM dbo.Pd_Product WHERE Sku = @K`)).recordset[0].OnHand;
    ok(r.status === 200 && Number(oh2) === Number(oh0) + 1, 'ผู้จัดการอนุมัติแล้วของเข้าสต็อก', { oh0, oh2 });
    r = await post('product/po', { supplier: SUP, lines: [{ id: productId, qty: 2, cost: 6000 }] }, 'STAFF');
    const P = r.body.no;
    await PO(P, 'STAFF').act('submit');
    await PO(P, 'STAFF').act('send', { date: today });
    r = await post('product/receive-po', { no: P, doc: 'D-CLOSE', lines: [{ line: 1, qty: 1, cost: 6000 }] }, 'STAFF');
    ok(r.status === 200 && (await order(P)).st === 'PARTIAL', 'รับบางส่วนก่อนปิดยอด', r.body);
    r = await PO(P, 'STAFF').act('cancel', { reason: 'ไม่เอาที่เหลือ' });
    o = await order(P);
    ok(r.status === 200 && o.st === 'CLOSED' && o.open === 0 && o.received === 1, 'ปิดยอดค้าง ไม่ยกเลิกของที่รับแล้ว', o);
    const rej = (await p.request().input('No', sql.VarChar(20), C).query(`SELECT n = COUNT(*) FROM dbo.Pd_PoApproveLog WHERE VendorPONo = @No AND Action = 'REJECT'`)).recordset[0].n;
    ok(rej >= 1, 'ตีกลับยังมีประวัติผู้อนุมัติ', rej);
  } catch (e) {
    ok(false, 'ข้อผิดพลาดระหว่างทดสอบ', e.stack);
  } finally {
    try {
      await p.request().input('S', sql.VarChar(10), SUP).input('K', sql.VarChar(20), SKU).input('No', sql.NVarChar(30), qn).query(`
        DELETE dbo.Qt_RepairSend WHERE SupplierCode = @S;
        DELETE h FROM dbo.Pd_EditHist h WHERE (h.Tbl = 'SUPPLIER' AND h.RowId = @S) OR (h.Tbl = 'PO' AND h.RowId IN (SELECT VendorPONo FROM dbo.Pd_PurchaseOrder WHERE SupplierCode = @S))
          OR (h.Tbl = 'PRICE' AND h.RowId IN (SELECT CONVERT(NVARCHAR(12), p.ProductId) + N'/' + sp.SupplierCode FROM dbo.Pd_SupplierPrice sp JOIN dbo.Pd_Product p ON p.ProductId = sp.ProductId WHERE p.Sku = @K));
        DELETE g FROM dbo.Pd_PoPayLog g JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = g.ReceiptId JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo WHERE h.SupplierCode = @S;
        DELETE c FROM dbo.Pd_PoCredit c JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = c.ReceiptId JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo WHERE h.SupplierCode = @S;
        DELETE ch FROM dbo.Pd_PoCharge ch JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = ch.ReceiptId JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo WHERE h.SupplierCode = @S;
        DELETE a FROM dbo.Pd_PoApproveLog a JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = a.VendorPONo WHERE h.SupplierCode = @S;
        DELETE sp FROM dbo.Pd_SupplierPrice sp JOIN dbo.Pd_Product p ON p.ProductId = sp.ProductId WHERE p.Sku = @K;
        DELETE dbo.Pd_PurchaseRequest WHERE RequestedBy LIKE N'ทดสอบจัดซื้อ%';
        DELETE rl FROM dbo.Pd_PoReceiptLine rl JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = rl.ReceiptId JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo WHERE h.SupplierCode = @S;
        DELETE r FROM dbo.Pd_PoReceipt r JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo WHERE h.SupplierCode = @S;
        DELETE l FROM dbo.Pd_PurchaseOrderLine l JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = l.VendorPONo WHERE h.SupplierCode = @S;
        DELETE dbo.Pd_PurchaseOrder WHERE SupplierCode = @S;
        DELETE a FROM dbo.Pd_ProductAlias a JOIN dbo.Pd_Product p ON p.ProductId = a.ProductId WHERE p.Sku = @K;
        DELETE m FROM dbo.Pd_StockMove m JOIN dbo.Pd_Product p ON p.ProductId = m.ProductId WHERE p.Sku = @K;
        DELETE dbo.Pd_Product WHERE Sku = @K;
        DELETE dbo.Pd_Supplier WHERE SupplierCode = @S;
        IF @No IS NOT NULL
        BEGIN
          DELETE dbo.Qt_QuotationItem WHERE QNNo = @No;
          UPDATE dbo.Qt_Quotation SET QStatus = 'DRAFT', SubmitDate = NULL WHERE QNNo = @No;
          EXEC dbo.sp_Qt_DeleteDraft @QNNo = @No;
        END`);
      const left = (await p.request().input('S', sql.VarChar(10), SUP).input('K', sql.VarChar(20), SKU).input('No', sql.NVarChar(30), qn).query(`
        SELECT n = (SELECT COUNT(*) FROM dbo.Pd_Supplier WHERE SupplierCode = @S) + (SELECT COUNT(*) FROM dbo.Pd_Product WHERE Sku = @K)
                 + (SELECT COUNT(*) FROM dbo.Pd_PurchaseOrder WHERE SupplierCode = @S) + (SELECT COUNT(*) FROM dbo.Qt_Quotation WHERE QNNo = @No)`)).recordset[0].n;
      ok(left === 0, 'ลบข้อมูลทดสอบแล้ว', left);
    } catch (e) { ok(false, 'ลบข้อมูลทดสอบไม่ได้', e.message); }
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})().catch(e => { console.error(e); process.exit(1); });
