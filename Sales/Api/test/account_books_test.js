require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : เอกสารบัญชีที่ระบบนี้ออกเอง (books.js : IVN BLN RVN CTN APN PMN)
   - บันทึกได้เมื่อผู้จัดการตั้งให้ระบบนี้ออกชนิดนั้น  วันที่ไม่ก่อนวันเริ่ม  เดือนที่ปิดงวดออกเลข / ยกเลิกไม่ได้
   - ร่าง → ออก → ยกเลิก  ลบได้เฉพาะร่าง  ใบวางบิล / ใบกำกับ / ใบลดหนี้ / ใบสำคัญจ่าย ผูกกันถูก
   - เอกสารที่ออกแล้วเข้า ลูกหนี้ค้าง (v_Ac_OpenInvoice, sp_Ac_ArAsOf) ภาษีขาย/ซื้อ (v_Ac_VatMonth) เจ้าหนี้ และเงินจ่ายออก
   ทดสอบจบแล้วลบเอกสาร Ac_* ที่สร้าง คืนตัวนับเลข และคืนผู้ออกเป็นโปรแกรมเดิม
   รัน : npm run test:account-books     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const H = (roles, who) => ({ 'X-User': encodeURIComponent(who || 'ทดสอบเอกสารระบบนี้ ' + roles), 'X-Roles': roles, 'Content-Type': 'application/json' });
async function get(path, roles = 'ACCOUNT') {
  const r = await fetch(BASE + path, { headers: H(roles) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, roles = 'ACCOUNT') {
  const r = await fetch(BASE + path, { method: 'POST', headers: H(roles), body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const r2 = v => Math.round(Number(v || 0) * 100) / 100;
const iso = d => d.toISOString().slice(0, 10);
const TODAY = iso(new Date()), YY = TODAY.slice(2, 4), MON = TODAY.slice(0, 7);
const RANGE = `from=${iso(new Date(Date.now() - 30 * 864e5))}&to=${iso(new Date(Date.now() + 30 * 864e5))}`;
const KINDS = ['IV', 'BL', 'RV', 'CT', 'AP', 'PM'];
const book = (kind, action, body = {}, roles) => post('account/book', { kind, action, ...body }, roles);
const NO = p => new RegExp('^' + p + '\\d{4}/' + YY + '$');

(async () => {
  const p = await pool();
  const guard = (await p.request().query(`SELECT Kit = OBJECT_ID('dbo.zz_TestKit'), Inv = OBJECT_ID('dbo.Ac_Inv'),
    Moved = (SELECT COUNT(*) FROM dbo.Ac_DocSeries WHERE Issuer = 'SALES'),
    Closed = (SELECT COUNT(*) FROM dbo.Ac_KpiClose WHERE KpiYear = YEAR(GETDATE()) AND KpiMonth = MONTH(GETDATE()))`)).recordset[0];
  if (!guard.Kit) { console.error('ไม่ใช่ฐาน TestKit'); process.exit(2); }
  if (!guard.Inv) { console.error('ยังไม่ได้ติดตั้ง Account_SalesDocs.sql'); process.exit(2); }
  if (guard.Moved) { console.error('มีชนิดเอกสารที่ตั้งให้ระบบนี้ออกอยู่แล้ว : ทดสอบนี้ต้องเริ่มจากโปรแกรมเดิมทุกชนิด'); process.exit(2); }
  if (guard.Closed) { console.error('เดือนนี้ปิดงวดแล้วในฐานทดสอบ'); process.exit(2); }
  const base = (await p.request().query(`SELECT i = ISNULL(MAX(InvId),0), b = (SELECT ISNULL(MAX(BillId),0) FROM dbo.Ac_Bill), r = (SELECT ISNULL(MAX(RvId),0) FROM dbo.Ac_Rv),
    c = (SELECT ISNULL(MAX(CtId),0) FROM dbo.Ac_Ct), a = (SELECT ISNULL(MAX(ApId),0) FROM dbo.Ac_Ap), m = (SELECT ISNULL(MAX(PmId),0) FROM dbo.Ac_Pm) FROM dbo.Ac_Inv`)).recordset[0];
  const counters = (await p.request().query('SELECT Kind, Yr, NextNo FROM dbo.Ac_SalesNo')).recordset;
  const before = (await p.request().query(`SET NOCOUNT ON;
    SELECT n = COUNT(*), a = SUM(Amount) FROM dbo.v_Ac_OpenInvoice;`)).recordset[0];
  const cust = (await p.request().query('SELECT TOP 2 CustomerNo c FROM dbo.v_Cus_Master WHERE IsActive=1 AND MergedInto IS NULL ORDER BY CustomerNo')).recordset.map(x => x.c.trim());
  const purge = async () => {
    await p.request().input('I', sql.Int, base.i).input('B', sql.Int, base.b).input('R', sql.Int, base.r).input('C', sql.Int, base.c).input('A', sql.Int, base.a).input('M', sql.Int, base.m).query(`
      DELETE dbo.Ac_PmLine WHERE PmId > @M OR ApId > @A; UPDATE dbo.Ac_Ap SET PmId = NULL WHERE PmId > @M; DELETE dbo.Ac_Pm WHERE PmId > @M; DELETE dbo.Ac_Ap WHERE ApId > @A;
      DELETE dbo.Ac_CtLine WHERE CtId > @C; DELETE dbo.Ac_Ct WHERE CtId > @C;
      DELETE dbo.Ac_Rv WHERE RvId > @R;
      DELETE dbo.Ac_BillLine WHERE BillId > @B OR InvId > @I; DELETE dbo.Ac_Bill WHERE BillId > @B;
      DELETE dbo.Ac_InvLine WHERE InvId > @I; DELETE dbo.Ac_Inv WHERE InvId > @I;`);
    await p.request().query('DELETE dbo.Ac_SalesNo');
    for (const c of counters) await p.request().input('K', sql.VarChar(3), c.Kind).input('Y', sql.Char(2), c.Yr).input('N', sql.Int, c.NextNo).query('INSERT dbo.Ac_SalesNo (Kind, Yr, NextNo) VALUES (@K, @Y, @N)');
  };
  let closed = false;
  try {
    console.log('ประตู : ต้องตั้งผู้ออกก่อน');
    const iv1 = { cid: cust[0], date: TODAY, vatPct: 7, discount: 0, subject: 'ทดสอบใบแจ้งหนี้ระบบนี้', payTerm: '30 วัน', due: TODAY,
      lines: [{ desc: 'สอบเทียบเครื่องมือ ก', qty: 2, price: 500, discPct: 0 }, { desc: 'สอบเทียบเครื่องมือ ข', qty: 1, price: 1000, discPct: 10 }] };
    const g0 = await book('iv', 'save', iv1);
    ok(g0.status === 400 && /โปรแกรมเดิม/.test(g0.body.error || g0.body.message || JSON.stringify(g0.body)), 'IV ยังออกในโปรแกรมเดิม = บันทึกไม่ได้', g0);
    ok((await book('iv', 'save', iv1, 'SALE')).status === 403, 'ฝ่ายขายเรียก /book ไม่ได้ (403)');
    const series = (await get('account/series')).body.rows;
    ok(KINDS.every(k => (series.find(x => x.kind === k) || {}).canMove), 'IV..PM ตั้งให้ระบบนี้ออกได้ (CanMove)', series.map(x => x.kind + ':' + x.canMove));
    for (const k of KINDS) {
      const s = await post('account/series', { kind: k, issuer: 'SALES', onFrom: TODAY, note: 'ทดสอบเอกสารระบบนี้' }, 'GM');
      ok(s.status === 200, `ผู้จัดการตั้ง ${k} ให้ระบบนี้ออก`, s.body);
    }
    const yest = iso(new Date(Date.now() - 864e5));
    ok((await book('iv', 'save', { ...iv1, date: yest })).status === 400, 'วันที่ก่อนวันเริ่ม = บันทึกไม่ได้');
    ok((await book('iv', 'save', { ...iv1, lines: [] })).status === 400, 'ไม่มีรายการ = บันทึกไม่ได้');

    console.log('ใบแจ้งหนี้ IVN');
    const s1 = await book('iv', 'save', iv1);
    const ivNo = s1.body.no;
    ok(s1.status === 200 && NO('IVN').test(ivNo), 'บันทึกร่าง ได้เลข IVN####/yy', s1.body);
    let d = (await get('account/doc/iv/' + encodeURIComponent(ivNo))).body;
    ok(d.head && d.head.book === 'D' && d.head.total === 1900 && d.head.vat === 133 && d.head.grand === 2033 && d.lines.length === 2, 'ร่าง : ยอด 1,900 VAT 133 รวม 2,033', d.head);
    const s1b = await book('iv', 'save', { ...iv1, no: ivNo, discount: 100 });
    d = (await get('account/doc/iv/' + encodeURIComponent(ivNo))).body;
    ok(s1b.status === 200 && s1b.body.no === ivNo && d.head.net === 1800 && d.head.vat === 126, 'แก้ร่าง (ส่วนลดท้ายใบ 100) เลขเดิม ยอดใหม่', d.head);
    const lst = (await get('account/doc/iv?' + RANGE)).body.rows || [];
    ok(lst.some(x => x.no === ivNo && x.src === 'SALES' && x.status === 'DRAFT'), 'รายการ IV รวมใบของระบบนี้ (สถานะร่าง)');
    let open = (await p.request().input('N', sql.NVarChar(16), ivNo).query('SELECT n = COUNT(*) FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @N')).recordset[0].n;
    ok(open === 0, 'ร่างยังไม่เข้าลูกหนี้ค้าง');

    closed = true;
    await p.request().query('INSERT dbo.Ac_KpiClose (KpiYear, KpiMonth, ClosedBy) VALUES (YEAR(GETDATE()), MONTH(GETDATE()), N\'ทดสอบเอกสารระบบนี้\')');
    ok((await book('iv', 'issue', { no: ivNo })).status === 400, 'เดือนปิดงวดแล้ว = ออกเลขไม่ได้');
    await p.request().query('DELETE dbo.Ac_KpiClose WHERE KpiYear = YEAR(GETDATE()) AND KpiMonth = MONTH(GETDATE())');
    closed = false;

    const arSum = async () => (await p.request().input('At', sql.Date, TODAY).execute('dbo.sp_Ac_ArAsOf')).recordset[0];
    const ar0 = await arSum();
    ok((await book('iv', 'issue', { no: ivNo })).status === 200, 'ออกใบแจ้งหนี้');
    ok((await book('iv', 'issue', { no: ivNo })).status === 400, 'ออกซ้ำไม่ได้');
    ok((await book('iv', 'save', { ...iv1, no: ivNo })).status === 400, 'ออกแล้วแก้ไม่ได้');
    ok((await book('iv', 'delete', { no: ivNo })).status === 400, 'ออกแล้วลบไม่ได้');
    open = (await p.request().input('N', sql.NVarChar(16), ivNo).query('SELECT Amount a, AmountSrc s FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @N')).recordset[0];
    ok(open && r2(open.a) === 1800 && open.s === 'BOOK', 'ออกแล้วเข้าลูกหนี้ค้าง ยอดก่อน VAT 1,800', open);
    const ar1 = await arSum();
    ok(ar1.OpenN === ar0.OpenN + 1 && r2(ar1.OpenAmt - ar0.OpenAmt) === 1800, 'ลูกหนี้ ณ วันนี้ (sp_Ac_ArAsOf) เพิ่ม 1 ใบ 1,800', { ar0, ar1 });

    console.log('ร่างแล้วลบ');
    const s2 = await book('iv', 'save', { ...iv1, cid: cust[1] });
    ok(s2.status === 200 && (await book('iv', 'delete', { no: s2.body.no })).status === 200, 'ลบร่างได้');
    ok(!(await get('account/doc/iv/' + encodeURIComponent(s2.body.no))).body.head, 'ร่างที่ลบหายจากรายละเอียด');

    console.log('ใบวางบิล BLN');
    ok((await book('bl', 'save', { cid: cust[1], date: TODAY, invoices: [ivNo] })).status === 400, 'วางบิลข้ามลูกค้า = ไม่ได้');
    const b1 = await book('bl', 'save', { cid: cust[0], date: TODAY, invoices: [ivNo] });
    ok(b1.status === 200 && NO('BLN').test(b1.body.no), 'บันทึกร่างใบวางบิล', b1.body);
    ok((await book('bl', 'issue', { no: b1.body.no })).status === 200, 'ออกใบวางบิล');
    d = (await get('account/doc/iv/' + encodeURIComponent(ivNo))).body;
    ok(d.head.billed && d.links.some(x => x.kind === 'bl' && x.no === b1.body.no), 'ใบแจ้งหนี้ขึ้นว่าวางบิลแล้ว');
    ok((await book('iv', 'void', { no: ivNo, reason: 'ทดสอบ' })).status === 400, 'ใบที่วางบิลแล้วยกเลิกไม่ได้');
    ok((await book('bl', 'void', { no: b1.body.no })).status === 400, 'ยกเลิกต้องใส่เหตุผล');
    ok((await book('bl', 'void', { no: b1.body.no, reason: 'ทดสอบยกเลิกวางบิล' })).status === 200, 'ยกเลิกใบวางบิล');
    d = (await get('account/doc/iv/' + encodeURIComponent(ivNo))).body;
    ok(!d.head.billed, 'ยกเลิกวางบิลแล้วใบแจ้งหนี้กลับเป็นยังไม่วางบิล');

    console.log('ใบลดหนี้ CTN อ้างใบแจ้งหนี้');
    ok((await book('ct', 'save', { date: TODAY, refKind: 'INV', refNo: ivNo, lines: [{ item: 1, price: 600 }, { item: 2, price: 1000 }] })).status === 400, 'ราคาใหม่สูงกว่าเดิม = ไม่ได้');
    ok((await book('ct', 'save', { date: TODAY, refKind: 'INV', refNo: ivNo, lines: [{ item: 1, price: 400 }] })).status === 400, 'ใส่ราคาไม่ครบทุกบรรทัด = ไม่ได้');
    const c1 = await book('ct', 'save', { date: TODAY, refKind: 'INV', refNo: ivNo, lines: [{ item: 1, price: 400 }, { item: 2, price: 1000 }] });
    ok(c1.status === 200 && NO('CTN').test(c1.body.no), 'บันทึกร่างใบลดหนี้', c1.body);
    d = (await get('account/doc/ct/' + encodeURIComponent(c1.body.no))).body;
    ok(d.head.diff === 200 && d.head.vat === 14 && d.head.grand === 214, 'ลดหนี้ 200 VAT 14', d.head);
    ok((await book('ct', 'issue', { no: c1.body.no })).status === 200, 'ออกใบลดหนี้');
    open = (await p.request().input('N', sql.NVarChar(16), ivNo).query('SELECT Amount a FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @N')).recordset[0];
    ok(open && r2(open.a) === 1600, 'ลูกหนี้ค้างลดตามใบลดหนี้ (1,800 − 200)', open);
    ok((await book('iv', 'void', { no: ivNo, reason: 'ทดสอบ' })).status === 400, 'มีใบลดหนี้แล้ว ยกเลิกใบแจ้งหนี้ไม่ได้');

    console.log('ใบกำกับ/ใบเสร็จ RVN');
    ok((await book('rv', 'save', { date: TODAY, invNo: ivNo, whtPct: 3, pay: 'ZZ' })).status === 400, 'วิธีรับเงินไม่ถูกต้อง = ไม่ได้');
    const v1 = await book('rv', 'save', { date: TODAY, invNo: ivNo, whtPct: 3, pay: 'TRANSFER', bank: 'ธนาคารทดสอบ' });
    ok(v1.status === 200 && NO('RVN').test(v1.body.no), 'บันทึกร่างใบกำกับ', v1.body);
    d = (await get('account/doc/rv/' + encodeURIComponent(v1.body.no))).body;
    ok(d.head.net === 1600 && d.head.vat === 112 && d.head.wht === 48 && d.head.grand === 1664, 'ใบกำกับหักใบลดหนี้แล้ว : 1,600 + 112 − 48 = 1,664', d.head);
    ok((await book('rv', 'save', { date: TODAY, invNo: ivNo, whtPct: 0, pay: 'CASH' })).status === 400, 'ใบแจ้งหนี้มีใบกำกับอยู่แล้ว = ออกซ้ำไม่ได้');
    ok((await book('rv', 'issue', { no: v1.body.no })).status === 200, 'ออกใบกำกับ (รับเงิน)');
    open = (await p.request().input('N', sql.NVarChar(16), ivNo).query('SELECT n = COUNT(*) FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @N')).recordset[0].n;
    ok(open === 0, 'รับเงินแล้วออกจากลูกหนี้ค้าง');
    const vat = (await p.request().input('M', sql.VarChar(7), MON).query("SELECT Src, Base = SUM(Base), Vat = SUM(Vat) FROM dbo.v_Ac_VatMonth WHERE Month = @M AND Src IN ('RVN','CTN','APN') GROUP BY Src")).recordset;
    const rvn = vat.find(x => x.Src === 'RVN');
    ok(rvn && r2(rvn.Base) === 1600 && r2(rvn.Vat) === 112, 'ภาษีขายเดือนนี้มี RVN 1,600 / 112', vat);
    ok(!vat.find(x => x.Src === 'CTN'), 'ใบลดหนี้ที่อ้างใบแจ้งหนี้ (ก่อนออกใบกำกับ) ไม่เข้าภาษีขาย');
    const tax = (await get('account/tax')).body;
    const tm = (tax.rows || []).find(x => x.month === MON);
    ok(tm && tm.vat >= 112, 'หน้าภาษี (/account/tax) รวมใบกำกับของระบบนี้', tm);

    console.log('ใบลดหนี้อ้างใบกำกับ');
    const c2 = await book('ct', 'save', { date: TODAY, refKind: 'RV', refNo: v1.body.no, lines: [{ item: 1, price: 350 }, { item: 2, price: 1000 }] });
    ok(c2.status === 200, 'บันทึกร่างใบลดหนี้อ้างใบกำกับ', c2.body);
    ok((await book('rv', 'void', { no: v1.body.no, reason: 'ทดสอบ' })).status === 400, 'มีใบลดหนี้ (ร่าง) อ้างอยู่ ยกเลิกใบกำกับไม่ได้');
    ok((await book('ct', 'issue', { no: c2.body.no })).status === 200, 'ออกใบลดหนี้อ้างใบกำกับ');
    const ctn = (await p.request().input('M', sql.VarChar(7), MON).query("SELECT Base = SUM(Base), Vat = SUM(Vat) FROM dbo.v_Ac_VatMonth WHERE Month = @M AND Src = 'CTN'")).recordset[0];
    ok(r2(ctn.Base) === -100 && r2(ctn.Vat) === -7, 'ใบลดหนี้อ้างใบกำกับลดภาษีขาย −100 / −7', ctn);
    ok((await book('ct', 'void', { no: c2.body.no, reason: 'ทดสอบยกเลิกลดหนี้' })).status === 200, 'ยกเลิกใบลดหนี้');
    ok((await book('rv', 'void', { no: v1.body.no, reason: 'ทดสอบยกเลิกใบกำกับ' })).status === 200, 'ยกเลิกใบกำกับ');
    open = (await p.request().input('N', sql.NVarChar(16), ivNo).query('SELECT Amount a FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @N')).recordset[0];
    ok(open && r2(open.a) === 1600, 'ยกเลิกใบกำกับแล้วกลับเป็นลูกหนี้ค้าง', open);

    console.log('ตั้งหนี้ APN และใบสำคัญจ่าย PMN');
    const a1 = await book('ap', 'save', { date: TODAY, supplier: 'ผู้ขายทดสอบระบบนี้', supInv: 'S-001', net: 1000, vatPct: 7, whtPct: 3, due: TODAY });
    const a2 = await book('ap', 'save', { date: TODAY, supplier: 'ผู้ขายทดสอบระบบนี้', supInv: 'S-002', net: 500, vatPct: 0, whtPct: 0 });
    const a3 = await book('ap', 'save', { date: TODAY, supplier: 'ผู้ขายอื่น', net: 200, vatPct: 7, whtPct: 0 });
    ok([a1, a2, a3].every(x => x.status === 200 && NO('APN').test(x.body.no)), 'บันทึกร่างตั้งหนี้ 3 ใบ', [a1.body, a2.body, a3.body]);
    d = (await get('account/doc/ap/' + encodeURIComponent(a1.body.no))).body;
    ok(d.head.vat === 70 && d.head.wht === 30 && d.head.grand === 1040, 'ตั้งหนี้ 1,000 + 70 − 30 = 1,040', d.head);
    const iss = []; for (const a of [a1, a2, a3]) iss.push((await book('ap', 'issue', { no: a.body.no })).status);
    ok(iss.every(x => x === 200), 'ออกตั้งหนี้ 3 ใบ', iss);
    ok((await book('pm', 'save', { date: TODAY, pay: 'TRANSFER', aps: [a1.body.no, a3.body.no] })).status === 400, 'จ่ายรวมต่างผู้ขาย = ไม่ได้');
    const pay = (await get('account/payable')).body.rows.filter(x => x.src === 'BOOK' && [a1.body.no, a2.body.no].includes(x.doc));
    ok(pay.length === 2 && pay.every(x => !x.isPaid) && r2(pay.find(x => x.doc === a1.body.no).amount) === 1040, 'เจ้าหนี้ (/account/payable) มีใบตั้งหนี้ของระบบนี้ ยังไม่จ่าย', pay);
    const m1 = await book('pm', 'save', { date: TODAY, pay: 'TRANSFER', bank: 'ธนาคารทดสอบ', aps: [a1.body.no, a2.body.no] });
    ok(m1.status === 200 && NO('PMN').test(m1.body.no), 'บันทึกร่างใบสำคัญจ่าย', m1.body);
    ok((await book('pm', 'issue', { no: m1.body.no })).status === 200, 'ออกใบสำคัญจ่าย');
    d = (await get('account/doc/pm/' + encodeURIComponent(m1.body.no))).body;
    ok(d.head.grand === 1540 && d.lines.length === 2, 'ใบสำคัญจ่าย 2 ใบ รวม 1,540', d.head);
    ok((await book('ap', 'void', { no: a1.body.no, reason: 'ทดสอบ' })).status === 400, 'ตั้งหนี้ที่จ่ายแล้วยกเลิกไม่ได้');
    const cash = (await p.request().input('N', sql.NVarChar(30), m1.body.no).query("SELECT Amount a FROM dbo.v_Ac_CashOut WHERE Src = 'PMN' AND Ref = @N")).recordset[0];
    ok(cash && r2(cash.a) === 1540, 'เงินจ่ายออก (v_Ac_CashOut) มีใบสำคัญจ่าย', cash);
    const paid = (await get('account/payable')).body.rows.filter(x => x.src === 'BOOK' && [a1.body.no, a2.body.no].includes(x.doc));
    ok(paid.length === 2 && paid.every(x => x.isPaid && x.ref === m1.body.no), 'เจ้าหนี้ขึ้นว่าจ่ายแล้วด้วยใบสำคัญจ่าย', paid);
    const apn = (await p.request().input('M', sql.VarChar(7), MON).query("SELECT n = SUM(n), Vat = SUM(Vat) FROM dbo.v_Ac_VatMonth WHERE Month = @M AND Src = 'APN'")).recordset[0];
    ok(apn.n === 2 && r2(apn.Vat) === 84, 'ภาษีซื้อมีเฉพาะใบที่มี VAT (70 + 14)', apn);
    ok((await book('pm', 'void', { no: m1.body.no, reason: 'ทดสอบยกเลิกจ่าย' })).status === 200, 'ยกเลิกใบสำคัญจ่าย');
    d = (await get('account/doc/ap/' + encodeURIComponent(a1.body.no))).body;
    ok(!d.head.paid, 'ยกเลิกจ่ายแล้วตั้งหนี้กลับเป็นยังไม่จ่าย');

    console.log('ย้ายผู้ออกกลับ');
    const back = await post('account/series', { kind: 'IV', issuer: 'CALLAB', note: 'ทดสอบย้ายกลับ' }, 'GM');
    ok(back.status === 400, 'ยังมีใบที่ระบบนี้ออกอยู่ ย้ายกลับไม่ได้', back.body);
    const ser2 = (await get('account/series')).body.rows.find(x => x.kind === 'IV');
    ok(ser2 && ser2.newN >= 1, 'หน้าผู้ออกเอกสารนับใบของระบบนี้', ser2);
    await book('iv', 'void', { no: ivNo, reason: 'x' });  /* ยังมีใบลดหนี้ : ยกเลิกไม่ได้ ต้องล้างด้วยมือในตอนจบ */
  } catch (e) {
    fail++; console.log('  FAIL ข้อผิดพลาด', e.message);
  } finally {
    if (closed) await p.request().query('DELETE dbo.Ac_KpiClose WHERE KpiYear = YEAR(GETDATE()) AND KpiMonth = MONTH(GETDATE())');
    await purge();
    let back = 0;
    for (const k of KINDS) {
      const s = await post('account/series', { kind: k, issuer: 'CALLAB', note: 'ทดสอบเสร็จ คืนโปรแกรมเดิม' }, 'GM');
      if (s.status === 200) back++;
    }
    await p.request().query(`UPDATE dbo.Ac_DocSeries SET Issuer = 'CALLAB', OnFrom = NULL WHERE Kind IN ('IV','BL','RV','CT','AP','PM') AND Issuer = 'SALES'`);
    ok(back === 6, 'ล้างเอกสารแล้วย้ายกลับโปรแกรมเดิมได้ครบ 6 ชนิด', back);
    const after = (await p.request().query('SELECT n = COUNT(*), a = SUM(Amount) FROM dbo.v_Ac_OpenInvoice')).recordset[0];
    ok(after.n === before.n && r2(after.a) === r2(before.a), 'ลูกหนี้ค้างกลับเท่าก่อนทดสอบ', { before, after });
    console.log(`\nผล : ผ่าน ${pass}  ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})();
