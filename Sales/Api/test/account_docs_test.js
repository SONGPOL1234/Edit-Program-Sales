require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : หน้าเอกสารบัญชี (ขั้น C อ่านอย่างเดียว) และการออกเอกสารจากระบบนี้ (ขั้น D : EI / EE / WH)
   - รายการ / รายละเอียด / ค้นหา ของ IV RV BL CT AP PM WH ตรงกับวิว  สิทธิ์เฉพาะบัญชีและผู้จัดการ  เลขบัตรประชาชนถูกปิดในรายการ
   - ผู้ออกเอกสาร : ผู้จัดการย้ายได้ทุกชนิด  EI / EE / WH เลขต่อจากโปรแกรมเดิม (IV..PM ทดสอบใน account_books_test)  ย้ายกลับได้เมื่อยกเลิกหมด
   ต้องมีข้อมูลตัวอย่าง TestKit/Sample_Account_Data.sql  ทดสอบจบแล้วคืนผู้ออกเป็นโปรแกรมเดิมและลบเอกสารที่สร้าง
   รัน : npm run test:account-docs     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const H = (roles, who) => ({ 'X-User': encodeURIComponent(who || 'ทดสอบเอกสารบัญชี ' + roles), 'X-Roles': roles, 'Content-Type': 'application/json' });
async function get(path, roles = 'ACCOUNT') {
  const r = await fetch(BASE + path, { headers: H(roles) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, roles = 'ACCOUNT', who) {
  const r = await fetch(BASE + path, { method: 'POST', headers: H(roles, who), body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const r2 = v => Math.round(Number(v || 0) * 100) / 100;
const sum = (rs, k) => r2(rs.reduce((a, x) => a + (+x[k] || 0), 0));
const iso = d => d.toISOString().slice(0, 10);
const day = k => iso(new Date(Date.now() + k * 864e5));
const FROM = day(-700), TO = day(30), RANGE = `from=${FROM}&to=${TO}`;

(async () => {
  const p = await pool();
  const guard = (await p.request().query(`SELECT Kit = OBJECT_ID('dbo.zz_TestKit'), Iv = (SELECT COUNT(*) FROM dbo.v_CL_Invoice),
    Issue = OBJECT_ID('dbo.Ac_DocSeries'), Moved = (SELECT COUNT(*) FROM dbo.Ac_DocSeries WHERE Issuer = 'SALES')`)).recordset[0];
  if (!guard.Kit) { console.error('ไม่ใช่ฐาน TestKit'); process.exit(2); }
  if (!guard.Iv) { console.error('ไม่มีหัว IV : รัน TestKit/Sample_Account_Data.sql ก่อน'); process.exit(2); }
  if (!guard.Issue) { console.error('ยังไม่ได้ติดตั้ง Account_Issue.sql'); process.exit(2); }
  if (guard.Moved) { console.error('มีชนิดเอกสารที่ตั้งให้ระบบนี้ออกอยู่แล้ว : ทดสอบนี้ต้องเริ่มจากโปรแกรมเดิมทุกชนิด'); process.exit(2); }
  const made = { exp: [], wh: [] };
  try {
    console.log('สิทธิ์');
    for (const [path, roles, want] of [['account/doc/iv', 'SALE', 403], ['account/doc/wh', 'STAFF', 403], ['account/doc/iv', 'ACCOUNT', 200], ['account/series', 'ACCOUNT', 200]]) {
      const r = await get(path, roles);
      ok(r.status === want, `${roles} เปิด /api/${path} ได้ ${want}`, r.status);
    }
    ok((await get('account/doc/zz')).status === 400, 'ชนิดเอกสารที่ไม่รู้จัก = 400');
    ok((await get(`account/doc/iv?from=2020-01-01&to=${TO}`)).status === 400, 'ช่วงวันที่เกิน 2 ปี = 400');

    console.log('รายการตรงกับวิว');
    const db = (await p.request().input('F', sql.Date, FROM).input('T', sql.Date, TO).query(`
      SELECT n = COUNT(*), g = SUM(Grand) FROM dbo.v_CL_Invoice WHERE InvoiceDate BETWEEN @F AND @T;
      SELECT n = COUNT(*), g = SUM(Grand) FROM dbo.v_CL_TaxInvoice WHERE ReceiptDate BETWEEN @F AND @T;
      SELECT n = COUNT(*), g = SUM(Grand) FROM dbo.v_CL_Bill WHERE DocDate BETWEEN @F AND @T;
      SELECT n = COUNT(*), g = SUM(Diff) FROM dbo.v_CL_CreditNote WHERE CreditDate BETWEEN @F AND @T;
      SELECT n = COUNT(*), g = SUM(Grand) FROM dbo.v_CL_Payable WHERE APDate BETWEEN @F AND @T;
      SELECT n = COUNT(*), g = SUM(Grand) FROM dbo.v_CL_PaymentVoucher WHERE PayDate BETWEEN @F AND @T;
      SELECT n = COUNT(*), g = SUM(Tax) FROM dbo.v_Ac_WHTaxAll WHERE WHDate BETWEEN @F AND @T;`)).recordsets.map(x => x[0]);
    const lists = {};
    for (const [i, k, f] of [[0, 'iv', 'grand'], [1, 'rv', 'grand'], [2, 'bl', 'grand'], [3, 'ct', 'diff'], [4, 'ap', 'grand'], [5, 'pm', 'grand'], [6, 'wh', 'tax']]) {
      const r = await get(`account/doc/${k}?${RANGE}`);
      lists[k] = r.body.rows || [];
      ok(r.status === 200 && lists[k].length === db[i].n && lists[k].length > 0 && sum(lists[k], f) === r2(db[i].g),
        `${k} : ${db[i].n} ใบ ยอดรวมตรงวิว`, { status: r.status, n: lists[k].length, api: sum(lists[k], f), db: db[i] });
    }

    console.log('สถานะและรายละเอียด');
    const paidIv = (await p.request().query(`
      SELECT TOP (1) x.InvoiceNo, x.ReceiptNo FROM dbo.v_CL_TaxInvoiceRef x JOIN dbo.v_CL_Invoice v ON v.InvoiceNo = x.InvoiceNo
      WHERE x.IsCancelled = 0 ORDER BY v.InvoiceDate DESC`)).recordset[0];
    const ivRow = lists.iv.find(x => x.no === paidIv.InvoiceNo);
    ok(ivRow && ivRow.status === 'PAID' && ivRow.rv, 'IV ที่มี RV ไม่ยกเลิกอ้าง = รับเงินแล้ว', ivRow);
    const over = lists.iv.find(x => x.status === 'OVER');
    ok(!over || (over.due < iso(new Date()) && !over.rv), 'เกินกำหนด = เลย Due Date และยังไม่มี RV', over);
    const ivd = (await get('account/doc/iv/' + encodeURIComponent(paidIv.InvoiceNo))).body;
    ok(ivd.head && ivd.head.no === paidIv.InvoiceNo && ivd.lines.length > 0 && ivd.links.some(l => l.kind === 'rv' && l.no === String(paidIv.ReceiptNo).trim()),
      'รายละเอียด IV มีรายการและลิงก์ RV', { head: ivd.head && ivd.head.no, lines: (ivd.lines || []).length, links: ivd.links });
    const rvd = (await get('account/doc/rv/' + encodeURIComponent(String(paidIv.ReceiptNo).trim()))).body;
    ok(rvd.head && rvd.links.some(l => l.kind === 'iv' && l.no === paidIv.InvoiceNo), 'รายละเอียด RV ลิงก์กลับ IV', rvd.links);
    const bl = lists.bl[0], bld = (await get('account/doc/bl/' + encodeURIComponent(bl.no))).body;
    ok(bld.lines && bld.lines.length === bl.lines && bld.links.every(l => l.kind === 'iv'), 'ใบวางบิลมีใบแจ้งหนี้ครบตามจำนวน', { list: bl.lines, detail: (bld.lines || []).length });
    const ct = lists.ct.find(x => x.refKind === 'INV'), ctd = ct && (await get('account/doc/ct/' + encodeURIComponent(ct.no))).body;
    ok(ctd && ctd.links[0] && ctd.links[0].kind === 'iv' && ctd.links[0].no === ct.ref, 'ใบลดหนี้ลิงก์เอกสารที่อ้าง', ctd && ctd.links);
    const pm = lists.pm.find(x => x.lines > 0), pmd = (await get('account/doc/pm/' + encodeURIComponent(pm.no))).body;
    ok(pmd.lines.length === pm.lines && r2(pmd.head.grand) === r2(pm.grand), 'ใบสำคัญจ่ายมีบรรทัดครบ', { list: pm, lines: pmd.lines.length });
    const paidAp = lists.ap.find(x => x.status === 'PAID');
    if (paidAp) {
      const apd = (await get('account/doc/ap/' + encodeURIComponent(paidAp.no))).body;
      ok(apd.links.length === 1 && apd.links[0].no === paidAp.pm, 'ตั้งหนี้ที่จ่ายแล้วลิงก์ใบสำคัญจ่าย', apd.links);
    }
    ok((await get('account/doc/iv/' + encodeURIComponent('IV99999/99'))).status === 404, 'เลขที่ไม่มี = 404');

    console.log('ค้นหาทุกช่วงวัน และปิดเลขบัตรประชาชน');
    const old = (await p.request().query('SELECT TOP (1) InvoiceNo FROM dbo.v_CL_Invoice ORDER BY InvoiceDate')).recordset[0].InvoiceNo;
    const found = (await get('account/doc/iv?q=' + encodeURIComponent(String(old).trim()))).body.rows || [];
    ok(found.some(x => x.no === String(old).trim()), 'ค้นเลขที่เจอใบเก่านอกช่วงวัน', { old, n: found.length });
    const person = lists.wh.find(x => /^[1-9]/.test(String(x.taxNo || '')));
    ok(person && /^\dx{8}\d{4}$/.test(person.taxNo), 'รายการ 50 ทวิ ปิดเลขบัตรประชาชน', person);
    if (person) {
      const whd = (await get('account/doc/wh/' + encodeURIComponent(person.no))).body;
      ok(/^\d{13}$/.test(whd.head.taxNo), 'รายละเอียด 50 ทวิ แสดงเลขเต็ม', whd.head.taxNo);
    }

    console.log('พิมพ์ A4 เป็น PDF');
    for (const kind of ['bl', 'ap']) {
      const no = ((await get('account/doc/' + kind)).body.rows || [])[0];
      if (!no) continue;
      /* เลขเอกสารมี / : ทั้งแบบเข้ารหัสและไม่เข้ารหัสต้องได้ PDF ไม่ใช่ JSON ของหน้ารายละเอียด */
      for (const path of [encodeURIComponent(no.no), no.no]) {
        const pr = await fetch(BASE + 'account/doc/' + kind + '/' + path + '/pdf', { headers: H('ACCOUNT') });
        const head = Buffer.from(await pr.arrayBuffer()).subarray(0, 5).toString();
        ok(pr.status === 200 && head === '%PDF-' && /pdf/.test(pr.headers.get('content-type') || ''), `${kind} ${path} : PDF`, { status: pr.status, head });
      }
    }
    const ivNo = ((await get('account/doc/iv')).body.rows || [])[0];
    if (ivNo) {
      const pr = await fetch(BASE + 'account/doc/iv/' + encodeURIComponent(ivNo.no) + '/pdf', { headers: H('ACCOUNT') });
      ok(pr.status === 400, 'ชนิดที่ยังไม่รองรับ PDF : 400', pr.status);
      /* e-Tax : ใบจากโปรแกรมเดิมก็ต้องได้ (อ่านจากวิวเมื่อไม่ใช่ใบที่ออกจากระบบนี้) */
      const en = encodeURIComponent(ivNo.no);
      const ej = await get('account/etax/iv/' + en);
      ok(ej.status === 200 && ej.body.no === ivNo.no && ej.body.totals && ej.body.seller, 'e-Tax : ชุดข้อมูลใบกำกับ', ej.body.error || ej.status);
      const ex = await fetch(BASE + 'account/etax/iv/' + ivNo.no + '/xml', { headers: H('ACCOUNT') });
      const xt = await ex.text();
      ok(ex.status === 200 && xt.startsWith('<?xml') && xt.includes(ivNo.no), 'e-Tax : XML (เลขมี / ไม่เข้ารหัส)', ex.status);
      const ep = await fetch(BASE + 'account/etax/iv/' + en + '/pdf', { headers: H('ACCOUNT') });
      ok(ep.status === 200 && Buffer.from(await ep.arrayBuffer()).subarray(0, 5).toString() === '%PDF-', 'e-Tax : PDF/A-3', ep.status);
      ok((await get('account/etax/iv/NOPE0000')).status === 400, 'e-Tax : ไม่พบเอกสาร = 400');
      ok((await get('account/etax/iv/' + en, 'SALE')).status === 403, 'e-Tax : Sale เปิดไม่ได้');
    }

    console.log('ภาพรวมการเงิน (พยากรณ์)');
    {
      const ins = await get('account/insights');
      const rv = ins.body.revenue || {}, cl = ins.body.collections || {};
      ok(ins.status === 200 && (rv.months || []).length === 12 && (cl.months || []).length === 12, 'insights : ครบ 12 เดือน', ins.body);
      ok([rv, cl].every(x => !x.trend || (x.next >= 0 && x.next3 >= 0 && ['UP', 'DOWN', 'FLAT'].includes(x.trend))), 'insights : พยากรณ์ไม่ติดลบ มีแนวโน้ม', { rv, cl });
      /* เดือนปัจจุบันยังไม่จบ ไม่ถูกนับในเส้นแนวโน้ม : ถ้า 11 เดือนก่อนหน้าเท่ากันหมด ค่าพยากรณ์ต้องไม่ลงตามเดือนปัจจุบัน */
      const full = rv.months.slice(0, -1).map(x => x.amt);
      if (full.length && full.every(v => v === full[0]) && full[0] > 0) ok(rv.next === full[0], 'insights : ไม่นับเดือนที่ยังไม่จบ', rv);
      ok((await get('account/insights', 'SALE')).status === 403, 'insights : SALE ห้ามดู');
    }

    console.log('ผู้ออกเอกสาร (ขั้น D)');
    const tomorrow = day(1), yy = tomorrow.slice(2, 4);
    const ser = (await get('account/series')).body.rows;
    ok(ser.length === 9 && ser.every(x => x.issuer === 'CALLAB') && ser.filter(x => x.canMove).length === 9,
      'เริ่มต้นทุกชนิดออกในโปรแกรมเดิม ย้ายได้ทุกชนิด (IV..PM ใช้เลขชุดใหม่ IVN..)', ser.map(x => x.kind + ':' + x.issuer + ':' + x.canMove));
    const iv = ser.find(x => x.kind === 'IV');
    ok(iv && 'legacyLast' in iv && iv.legacy365 >= iv.legacy30 && iv.legacy30 >= 0 && (iv.legacy365 === 0 || /^\d{4}-\d{2}-\d{2}$/.test(iv.legacyLast)),
      'ความพร้อมย้าย : ใบล่าสุดและจำนวน 30 / 365 วันในโปรแกรมเดิม', iv);
    const sw = (kind, issuer, roles = 'GM', onFrom = tomorrow, note = 'ทดสอบย้ายผู้ออก') => post('account/series', { kind, issuer, onFrom, note }, roles);
    ok((await sw('EI', 'SALES', 'ACCOUNT')).status === 403, 'บัญชีเปลี่ยนผู้ออกไม่ได้ (403)');
    ok((await sw('EI', 'SALES', 'ADMIN')).status === 403, 'ผู้ดูแลระบบเปลี่ยนผู้ออกไม่ได้ (403)');
    ok((await sw('ZZ', 'SALES')).status === 400, 'ชนิดที่ไม่รู้จักย้ายไม่ได้');
    ok((await sw('EI', 'SALES', 'GM', tomorrow, '')).status === 400, 'ต้องใส่เหตุผล');
    const lastEi = (await p.request().query('SELECT D = CONVERT(CHAR(10), MAX(Date_exp), 23) FROM dbo.tblIExpenses')).recordset[0].D;
    ok((await sw('EI', 'SALES', 'GM', lastEi)).status === 400, 'วันเริ่มก่อนใบสุดท้ายของโปรแกรมเดิม = ห้าม', lastEi);
    const s1 = await sw('EI', 'SALES');
    ok(s1.status === 200, 'ผู้จัดการตั้ง EI ให้ระบบนี้ออกได้', s1.body);

    const addExp = async (d, vat) => {
      const r = await post('account/expense', { date: d, payee: 'ผู้ขายทดสอบเอกสาร', title: 'รายการทดสอบเลขเอกสาร', amount: 1070, vat });
      if (r.body.id) made.exp.push(r.body.id);
      return r.body.id;
    };
    const code = (await get('account/expcodes')).body.rows[0].code;
    const e1 = await addExp(tomorrow, 70);
    ok((await post('account/expense-doc', { id: e1, expCode: '', supInv: 'INV-T1' })).status === 400, 'ไม่มีรหัสค่าใช้จ่าย = ห้าม');
    ok((await post('account/expense-doc', { id: e1, expCode: code })).status === 400, 'EI ไม่มีเลขใบกำกับผู้ขาย = ห้าม');
    const maxEi = (await p.request().input('Y', sql.Char(2), yy).query(`
      SELECT m = MAX(x) FROM (SELECT x = dbo.fn_Ac_DocRun(IExpID, 'EI', @Y) FROM dbo.tblIExpenses
                              UNION ALL SELECT dbo.fn_Ac_DocRun(DocNo, 'EI', @Y) FROM dbo.Ac_Expense) a`)).recordset[0].m || 0;
    const i1 = await post('account/expense-doc', { id: e1, expCode: code, supInv: 'INV-T1' });
    const want = 'EI' + String(maxEi + 1).padStart(4, '0') + '/' + yy;
    ok(i1.status === 200 && i1.body.no === want, 'ออก EI เลขต่อจากเลขสูงสุดของปี', { got: i1.body, want });
    ok((await post('account/expense-doc', { id: e1, expCode: code, supInv: 'INV-T1' })).status === 400, 'ออกเลขซ้ำไม่ได้');
    const exp = (await get('account/expenses')).body.rows.find(x => x.id === e1);
    ok(exp && exp.no === want && exp.expCode === code && exp.doc === 'INV-T1', 'หน้าค่าใช้จ่ายเห็นเลขเอกสาร', exp);
    const e0 = await addExp(iso(new Date()), 70);
    ok((await post('account/expense-doc', { id: e0, expCode: code, supInv: 'INV-T0' })).status === 400, 'รายจ่ายก่อนวันเริ่ม = ออกในโปรแกรมเดิม');
    const e2 = await addExp(tomorrow, 0);
    ok((await post('account/expense-doc', { id: e2, expCode: code })).status === 400, 'EE ยังออกในโปรแกรมเดิม = ห้าม');
    ok((await sw('EI', 'CALLAB')).status === 400, 'ย้าย EI กลับไม่ได้เมื่อยังมีเอกสารใช้งาน');
    await post('account/expense-void', { id: e1, reason: 'ทดสอบย้ายกลับ' }, 'SALES_MGR');   // ออกเลขแล้ว ยกเลิกได้เฉพาะผู้จัดการ
    ok((await sw('EI', 'CALLAB')).status === 200, 'ยกเลิกรายจ่ายแล้วย้าย EI กลับได้');

    console.log('50 ทวิ ออกจากระบบนี้');
    ok((await post('account/wht', { date: tomorrow, payee: 'x', taxNo: '0105560036543', income: 'ค่าบริการ', base: 1000, pct: 3 })).status === 400, 'WH ยังออกในโปรแกรมเดิม = ห้าม');
    ok((await sw('WH', 'SALES')).status === 200, 'ผู้จัดการตั้ง WH ให้ระบบนี้ออก');
    const taxBefore = sum((await get('account/tax')).body.wht, 'tax');
    ok((await post('account/wht', { date: tomorrow, payee: 'บริษัททดสอบ', taxNo: '01055', income: 'ค่าบริการ', base: 1000, pct: 3 })).status === 400, 'เลขผู้เสียภาษีไม่ครบ 13 หลัก = ห้าม');
    const e3 = await addExp(tomorrow, 0);
    const maxWh = (await p.request().input('Y', sql.Char(2), yy).query(`
      SELECT m = MAX(x) FROM (SELECT x = dbo.fn_Ac_DocRun(WHID, 'WH', @Y) FROM dbo.tblWHTax UNION ALL SELECT dbo.fn_Ac_DocRun(WHNo, 'WH', @Y) FROM dbo.Ac_WHCert) a`)).recordset[0].m || 0;
    const w1 = await post('account/wht', { date: tomorrow, payee: 'บริษัททดสอบ จำกัด', taxNo: '0-1055-60036-54-3', income: 'ค่าบริการ', base: 1234.5, pct: 3, srcKind: 'EXP', srcRef: String(e3) });
    if (w1.body.id) made.wh.push(w1.body.id);
    ok(w1.status === 200 && w1.body.no === 'WH' + String(maxWh + 1).padStart(4, '0') + '/' + yy, 'ออก WH เลขต่อจากโปรแกรมเดิม', w1.body);
    ok((await post('account/wht', { date: tomorrow, payee: 'ซ้ำ', taxNo: '0105560036543', income: 'ค่าบริการ', base: 100, pct: 3, srcKind: 'EXP', srcRef: String(e3) })).status === 400,
      'รายจ่ายเดียวออก 50 ทวิ ซ้ำไม่ได้');
    const w2 = await post('account/wht', { date: tomorrow, payee: 'นาย ทดสอบ', taxNo: '1104200215818', income: 'ค่าจ้างทำของ', base: 500, pct: 3 });
    if (w2.body.id) made.wh.push(w2.body.id);
    const cert = (await get('account/wht-cert/' + w1.body.id)).body;
    ok(cert.cert && cert.cert.form === 7 && cert.cert.formName === 'ภ.ง.ด.53' && cert.cert.tax === 37.04 && cert.cert.taxNo === '0105560036543',
      'นิติบุคคล = ภ.ง.ด.53 ภาษี = ฐาน × อัตรา ปัดสองตำแหน่ง', cert.cert);
    const w2d = (await get('account/doc/wh/' + encodeURIComponent(w2.body.no))).body.head;
    ok(w2d && w2d.form === 4 && w2d.src === 'SALES', 'บุคคลธรรมดา = ภ.ง.ด.3', w2d);
    const taxAfter = sum((await get('account/tax')).body.wht, 'tax');
    ok(r2(taxAfter - taxBefore) === r2(37.04 + 15), 'ภ.ง.ด. รายเดือนนับฉบับที่ระบบนี้ออก', { taxBefore, taxAfter });
    const whList = (await get(`account/doc/wh?${RANGE}`)).body.rows;
    ok(whList.some(x => x.no === w2.body.no && x.src === 'SALES' && x.taxNo === '1xxxxxxxx5818'), 'รายการ 50 ทวิ รวมของระบบนี้ และปิดเลขบัตร');
    ok((await sw('WH', 'CALLAB')).status === 400, 'ย้าย WH กลับไม่ได้เมื่อยังมีฉบับใช้งาน');
    ok((await post('account/wht-void', { id: w1.body.id, reason: '' })).status === 400, 'ยกเลิกต้องมีเหตุผล');
    for (const w of [w1, w2]) await post('account/wht-void', { id: w.body.id, reason: 'ทดสอบยกเลิก' });
    ok(r2(sum((await get('account/tax')).body.wht, 'tax')) === taxBefore, 'ฉบับที่ยกเลิกไม่นับในภาษีรายเดือน');
    ok((await sw('WH', 'CALLAB')).status === 200, 'ยกเลิกหมดแล้วย้าย WH กลับได้');
    const hist = (await get('account/series')).body.hist;
    ok(hist.length >= 4 && hist[0].kind === 'WH' && hist[0].to === 'CALLAB', 'เก็บประวัติการเปลี่ยนผู้ออก', hist.slice(0, 2));
  } catch (e) {
    fail++; console.log('  FAIL ข้อผิดพลาด', e.stack || e.message);
  } finally {
    /* คืนสภาพ : ผู้ออกกลับเป็นโปรแกรมเดิม ลบเอกสารที่ทดสอบสร้าง (ฐาน TestKit เท่านั้น) */
    const ids = list => list.length ? list.join(',') : '0';
    await p.request().query(`
      UPDATE dbo.Ac_DocSeries SET Issuer = 'CALLAB', OnFrom = NULL WHERE Issuer = 'SALES';
      DELETE dbo.Ac_WHCert WHERE WHCertId IN (${ids(made.wh)});
      DELETE dbo.Ac_EditHist WHERE Tbl = 'EXPENSE' AND RowId IN (${ids(made.exp)});
      DELETE dbo.Ac_Expense WHERE ExpenseId IN (${ids(made.exp)});
      DELETE dbo.Ac_DocSeriesHist WHERE Note = N'ทดสอบย้ายผู้ออก';`);
  }
  console.log(`\nผล : ผ่าน ${pass} ไม่ผ่าน ${fail}`);
  process.exit(fail ? 1 : 0);
})();
