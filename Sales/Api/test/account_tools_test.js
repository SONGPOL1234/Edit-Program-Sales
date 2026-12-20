require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : เครื่องมือบัญชีรอบห้า (Database/Account_Tools.sql ขั้น 63)
   ค่าตั้ง (ผู้จัดการ) · พร้อมเพย์ · ปิดงวด + ตรวจก่อนปิด · ภาษีรายใบ / ตรวจภาษีซื้อ / ภ.พ.30 / ไฟล์ยื่น / ทะเบียนผู้ขาย
   รอบจ่ายผู้ขาย (สร้าง อนุมัติ ไฟล์โอน ยกเลิก) · ใบแจ้งยอด (ส่งเข้าคิว) · สมุดรายวันสมดุล · สินทรัพย์และค่าเสื่อม · เงินสดย่อย · e-Tax อีเมล (ปิดอยู่)
   ข้อมูลที่สร้างลบทิ้งตอนจบ และคืนค่าตั้งเดิม
   รัน : npm run test:account-tools     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { sql, pool } = require('../db');
const promptpay = require('../lib/promptpay');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/account/';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const H = (roles, who) => ({ 'X-User': encodeURIComponent(who || 'ทดสอบบัญชี ' + roles), 'X-Roles': roles, 'Content-Type': 'application/json' });
async function get(p, roles = 'ACCOUNT', who) {
  const r = await fetch(BASE + p, { headers: H(roles, who) });
  const type = r.headers.get('content-type') || '';
  return { status: r.status, type, body: type.includes('json') ? await r.json() : await r.text() };
}
async function post(p, body, roles = 'ACCOUNT', who) {
  const r = await fetch(BASE + p, { method: 'POST', headers: H(roles, who), body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const today = () => { const x = new Date(); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const r2 = v => Math.round(v * 100) / 100;

(async () => {
  const p = await pool();
  const old = (await p.request().query('SELECT * FROM dbo.Ac_Setting WHERE SettingId = 1')).recordset[0];
  const runIds = [], assetIds = [], voucherIds = [], replIds = [];
  const PARTY = 'zz ทดสอบผู้ขายบัญชี', AP_NO = 'APN9990/99', MAIL = 'zz-account-tools@example.com', TEST_YEAR = 2001;
  try {
    console.log('ตรวจเลขผู้เสียภาษีและพร้อมเพย์');
    const sq = (await p.request().query("SELECT a = dbo.fn_Ac_TaxIdOk('0105536000313'), b = dbo.fn_Ac_TaxIdOk('0105536000314'), c = dbo.fn_Ac_TaxIdOk('0-1055-36000-31-3')")).recordset[0];
    ok(sq.a === true && sq.b === false && sq.c === true, 'fn_Ac_TaxIdOk : หลักตรวจสอบ 13 หลัก (ตัดขีดได้)', sq);
    ok(promptpay.crc16('123456789') === '29B1', 'CRC16-CCITT ของ QR ตรงค่ามาตรฐาน');
    const pl = promptpay.payload('0812345678', 100.5);
    ok(pl.includes('0016A000000677010111') && pl.includes('01130066812345678') && pl.includes('5406100.50') && pl.slice(-4) === promptpay.crc16(pl.slice(0, -4)), 'ข้อความพร้อมเพย์มีรหัสผู้รับ ยอด และ CRC', pl);

    console.log('ค่าตั้ง');
    let r = await get('tools/setting');
    ok(r.status === 200 && r.body.canEdit === false && 'promptPayOn' in r.body, 'บัญชีอ่านค่าตั้งได้ แต่แก้ไม่ได้');
    r = await post('tools/setting', { pettyFloat: 1 }, 'ACCOUNT');
    ok(r.status === 403, 'บัญชีบันทึกค่าตั้งไม่ได้ (ผู้จัดการเท่านั้น)', r);
    r = await post('tools/setting', { promptPayId: '0105536000314', promptPayOn: true }, 'SALES_MGR');
    ok(r.status === 400, 'เลขพร้อมเพย์ 13 หลักที่หลักตรวจสอบผิดถูกปฏิเสธ', r);
    r = await get('promptpay.svg?amount=10');
    if (!old.PromptPayOn) ok(r.status === 404, 'พร้อมเพย์ปิดอยู่ = ไม่มี QR', r.status);
    r = await post('tools/setting', { promptPayId: '0105536000313', promptPayOn: true, etaxMailOn: false, etaxMailCc: old.EtaxMailCc, statementMailOn: false, statementDay: 5, pettyFloat: 1000 }, 'SALES_MGR');
    ok(r.status === 200 && r.body.promptPayOn && r.body.pettyFloat === 1000, 'ผู้จัดการบันทึกค่าตั้งได้', r.body);
    r = await get('promptpay.svg?amount=1234.5');
    ok(r.status === 200 && /image\/svg/.test(r.type) && String(r.body).includes('<svg'), 'เปิดพร้อมเพย์แล้วได้ QR เป็น SVG', r.status);

    console.log('ปิดงวด');
    r = await get('close?year=' + new Date().getFullYear());
    ok(r.status === 200 && r.body.months.length === 12, 'รายการงวด 12 เดือน');
    const m = today().slice(0, 7);
    r = await get('close/check?month=' + m);
    const keys = (r.body.items || []).map(i => i.key);
    ok(r.status === 200 && ['bank', 'expense', 'draft', 'vatBlock', 'journal', 'payrun', 'whtCert', 'writeoff', 'petty', 'prev', 'vatWarn'].every(k => keys.includes(k)), 'ตรวจก่อนปิดครบทุกหัวข้อ', keys);
    ok(r.body.items.find(i => i.key === 'journal').n === 0, 'สมุดรายวันเดือนนี้สมดุลและมีรหัสบัญชีครบ', r.body.items.find(i => i.key === 'journal'));
    await p.request().input('Y', sql.Int, TEST_YEAR).query('DELETE dbo.Ac_KpiClose WHERE KpiYear=@Y; DELETE dbo.Ac_KpiCloseHist WHERE KpiYear=@Y');
    r = await post('close', { month: TEST_YEAR + '-01' });
    ok(r.status === 200, 'ปิดเดือนที่ไม่มีรายการค้างได้ (มีแค่คำเตือนเดือนก่อน)', r);
    r = await post('close', { month: TEST_YEAR + '-01' });
    ok(r.status === 400, 'ปิดซ้ำไม่ได้');
    r = await post('asset', { code: 'ZZ-CLOSED', name: 'ทดสอบเดือนปิด', acquire: TEST_YEAR + '-01-15', cost: 1000, life: 12 });
    ok(r.status === 400, 'บันทึกเอกสารลงวันที่ในเดือนที่ปิดไม่ได้', r);
    r = await post('close-reopen', { month: TEST_YEAR + '-01', reason: 'ทดสอบ' }, 'SALES_MGR');
    ok(r.status === 400, 'SALES_MGR เปิดงวดไม่ได้ (GM / MD เท่านั้น)', r);
    r = await post('close-reopen', { month: TEST_YEAR + '-01' }, 'GM');
    ok(r.status === 400, 'เปิดงวดต้องใส่เหตุผล');
    r = await post('close-reopen', { month: TEST_YEAR + '-01', reason: 'ทดสอบ' }, 'GM');
    const hist = (await p.request().input('Y', sql.Int, TEST_YEAR).query('SELECT Action FROM dbo.Ac_KpiCloseHist WHERE KpiYear=@Y ORDER BY HistId')).recordset.map(x => x.Action);
    ok(r.status === 200 && hist.join() === 'CLOSE,REOPEN', 'GM เปิดงวดได้ และมีประวัติปิด/เปิด', hist);

    console.log('ภาษี');
    const vm = (await p.request().query("SELECT TOP 1 Month FROM dbo.v_Ac_VatLine ORDER BY Month DESC")).recordset[0];
    const vmon = vm ? vm.Month : m;
    r = await get('tax/vat-lines?month=' + vmon);
    const db = (await p.request().input('M', sql.Char(7), vmon).query("SELECT n = COUNT(*), vat = ISNULL(SUM(Vat), 0) FROM dbo.v_Ac_VatLine WHERE Month=@M")).recordset[0];
    ok(r.status === 200 && r.body.rows.length === db.n && r2(r.body.rows.reduce((a, x) => a + x.vat, 0)) === r2(db.vat), 'ภาษีรายใบตรงกับวิว', { api: r.body.rows && r.body.rows.length, db });
    const vmCheck = (await p.request().input('M', sql.Char(7), vmon).query("SELECT a = (SELECT ISNULL(SUM(Vat),0) FROM dbo.v_Ac_VatLine WHERE Month=@M), b = (SELECT ISNULL(SUM(Vat),0) FROM dbo.v_Ac_VatMonth WHERE Month=@M)")).recordset[0];
    ok(r2(vmCheck.a) === r2(vmCheck.b), 'ภาษีรายใบรวมเท่ากับภาษีรายเดือนเดิม (v_Ac_VatMonth)', vmCheck);
    r = await get('tax/issues');
    ok(r.status === 200 && Array.isArray(r.body.rows) && r.body.rows.every(x => x.blocking === ['DUP', 'OLD'].includes(x.issue)), 'ตรวจภาษีซื้อ : ซ้ำ / เกิน 6 เดือน = ใช้สิทธิ์ไม่ได้');
    r = await get('tax/pp30?year=' + vmon.slice(0, 4));
    const pp = r.body.months || [];
    ok(r.status === 200 && pp.length === 12 && pp.every((x, i) => i === 0 ? x.carryIn === 0 : x.carryIn === pp[i - 1].carryOut), 'ภ.พ.30 : เครดิตยกไปต่อเนื่องทุกเดือน');
    ok(pp.every(x => r2(x.pay - x.carryOut) === r2(x.outVat - x.inVat - x.carryIn)), 'ภ.พ.30 : ชำระ − ยกไป = ภาษีขาย − ภาษีซื้อ − ยกมา');
    r = await get('tax/vat-report?side=IN&month=' + vmon);
    ok(r.status === 200 && /text\/csv/.test(r.type) && String(r.body).includes('เลขประจำตัวผู้เสียภาษี'), 'รายงานภาษีซื้อเป็น CSV');
    const wm = (await p.request().query("SELECT TOP 1 M = CONVERT(CHAR(7), WHDate, 23), F = FormNo FROM dbo.v_Ac_WHTaxAll WHERE IsVoid = 0 AND FormNo IN (4,7) ORDER BY WHDate DESC")).recordset[0];
    if (wm) {
      r = await get(`tax/wht-file?form=${wm.F === 4 ? 3 : 53}&month=${wm.M}`);
      const line = String(r.body).split('\r\n')[0].split('|');
      ok(r.status === 200 && line.length === 12 && /^\d{13}$/.test(line[1]) && /^\d{2}\/\d{2}\/25\d{2}$/.test(line[5]), 'ไฟล์ ภ.ง.ด. คั่นด้วย | 12 ช่อง เลขภาษี 13 หลัก วันที่ พ.ศ.', line);
    }
    r = await post('tax/parties', { name: PARTY, taxId: '0105536000314' });
    ok(r.status === 400, 'ทะเบียนผู้ขาย : เลขภาษีผิดหลักตรวจสอบถูกปฏิเสธ');
    r = await post('tax/parties', { name: PARTY, taxId: '0-1055-36000-31-3', branch: '0', bank: 'ทดสอบ', acct: '123-4-56789-0' });
    const pi = (await p.request().input('N', sql.NVarChar(200), PARTY).query('SELECT TaxId, Branch, BankAcct FROM dbo.Ac_PartyInfo WHERE PartyName=@N')).recordset[0];
    ok(r.status === 200 && pi && pi.TaxId === '0105536000313' && pi.Branch === '00000' && pi.BankAcct === '1234567890', 'ทะเบียนผู้ขาย : เก็บเลขล้วน สาขา 5 หลัก', pi);
    const pt = (await p.request().input('N', sql.NVarChar(200), PARTY).query('SELECT TaxId FROM dbo.fn_Ac_PartyTax(@N)')).recordset[0];
    ok(pt && pt.TaxId === '0105536000313', 'fn_Ac_PartyTax ใช้ทะเบียนผู้ขายก่อน', pt);

    console.log('รอบจ่ายผู้ขาย');
    /* ใบตั้งหนี้ทดสอบที่ออกแล้วยังไม่จ่าย (ลบตอนจบ) */
    await p.request().input('N', sql.NVarChar(16), AP_NO).input('S', sql.NVarChar(200), PARTY).input('D', sql.Date, today())
      .query("DELETE dbo.Ac_Ap WHERE ApNo=@N; INSERT dbo.Ac_Ap (ApNo, Status, ApDate, SupplierName, SupInvoiceNo, DueDate, Net, VatPct, Vat, WhtPct, Wht, Grand, CreatedBy) VALUES (@N, 'O', @D, @S, N'ZZ-INV-1', @D, 100, 7, 7, 0, 0, 107, N'ทดสอบบัญชี')");
    r = await get('payrun/candidates');
    ok(r.status === 200 && Array.isArray(r.body.rows), 'รายการค้างจ่าย');
    const c = (r.body.rows || []).find(x => x.src === 'BOOK' && x.ref === AP_NO);
    ok(c && c.amount === 107 && c.supInv === 'ZZ-INV-1', 'ใบตั้งหนี้ที่ออกแล้วยังไม่จ่ายอยู่ในรายการค้างจ่าย', c);
    r = await post('payrun', { payDate: today(), items: [] });
    ok(r.status === 400, 'รอบจ่ายต้องมีรายการ');
    if (c) {
      r = await post('payrun', { payDate: today(), note: 'ทดสอบ', items: [{ src: c.src, ref: c.ref, amount: 1 }] }, 'ACCOUNT,SALES_MGR', 'ผู้สร้างรอบ');
      if (r.body.id) runIds.push(r.body.id);
      ok(r.status === 200 && /^PRN\d{4,}\/\d{2}$/.test(r.body.no) && r.body.lines[0].amount === c.amount, 'สร้างรอบ (เลข PRN ยอดจากระบบ ไม่ใช่จากหน้าจอ)', r.body);
      const id = r.body.id;
      r = await post('payrun', { payDate: today(), items: [{ src: c.src, ref: c.ref }] });
      ok(r.status === 400, 'ใบเดียวกันอยู่สองรอบที่ยังไม่จ่ายไม่ได้');
      r = await post('payrun-pay', { id });
      ok(r.status === 400, 'ยังไม่อนุมัติ จ่ายไม่ได้');
      r = await get('payrun/' + id + '/bank.csv');
      ok(r.status === 400, 'ไฟล์โอนเงินออกได้หลังอนุมัติ');
      r = await post('payrun-approve', { id }, 'ACCOUNT');
      ok(r.status === 403, 'บัญชีอนุมัติรอบไม่ได้');
      r = await post('payrun-approve', { id }, 'ACCOUNT,SALES_MGR', 'ผู้สร้างรอบ');
      ok(r.status === 400, 'ผู้สร้างอนุมัติรอบตัวเองไม่ได้');
      r = await post('payrun-approve', { id }, 'SALES_MGR', 'ผู้อนุมัติรอบ');
      ok(r.status === 200, 'ผู้จัดการคนอื่นอนุมัติได้');
      r = await get('payrun/' + id + '/bank.csv');
      ok(r.status === 200 && /text\/csv/.test(r.type) && String(r.body).includes('เลขบัญชี'), 'ไฟล์โอนเงิน CSV หลังอนุมัติ');
      const pmIssuer = (await p.request().query("SELECT Issuer FROM dbo.Ac_DocSeries WHERE Kind='PM'")).recordset[0];
      if (!pmIssuer || pmIssuer.Issuer !== 'SALES') {
        r = await post('payrun-pay', { id });
        ok(r.status === 200 && r.body.status === 'APPROVED' && !r.body.lines[0].ok && /โปรแกรมเดิม/.test(r.body.lines[0].result || ''), 'PM ยังออกในโปรแกรมเดิม : บรรทัดไม่ผ่านพร้อมเหตุ รอบยังรอจ่าย', r.body.lines);
        const ap = (await p.request().input('N', sql.NVarChar(16), AP_NO).query('SELECT Paid FROM dbo.Ac_Ap WHERE ApNo=@N')).recordset[0];
        ok(ap && !ap.Paid, 'จ่ายไม่ผ่าน = ใบตั้งหนี้ยังไม่จ่าย');
      }
      r = await post('payrun-void', { id });
      ok(r.status === 400, 'ยกเลิกรอบต้องใส่เหตุผล');
      r = await post('payrun-void', { id, reason: 'ทดสอบ' });
      ok(r.status === 200 && (await get('payrun/' + id)).body.status === 'VOID', 'ยกเลิกรอบที่ยังไม่จ่ายได้');
    }

    console.log('ใบแจ้งยอดลูกค้า');
    r = await get('statement/list');
    ok(r.status === 200 && Array.isArray(r.body.rows), 'รายชื่อลูกค้าที่มียอดค้าง');
    const cust = (r.body.rows || [])[0];
    if (cust) {
      r = await get('statement?cid=' + encodeURIComponent(cust.cid));
      const ag = r.body.aging || {};
      ok(r.status === 200 && r2(ag.cur + ag.d30 + ag.d60 + ag.d90 + ag.d90p) === r.body.balance && r.body.balance === cust.amount, 'อายุหนี้รวม = ยอดค้าง = ยอดในรายชื่อ', { ag, bal: r.body.balance, list: cust.amount });
      r = await post('statement/send', { cid: cust.cid, to: 'ไม่ใช่อีเมล' });
      ok(r.status === 400, 'ส่งใบแจ้งยอดต้องมีอีเมลที่ถูกต้อง');
      r = await post('statement/send', { cid: cust.cid, to: MAIL });
      const q = (await p.request().input('E', sql.NVarChar(200), '%' + MAIL + '%').query("SELECT TOP 1 EventType, Payload FROM dbo.Sys_Outbox WHERE Payload LIKE @E ORDER BY OutboxID DESC")).recordset[0];
      ok(r.status === 200 && q && q.EventType === 'STATEMENT' && JSON.parse(q.Payload).mailOnly === true, 'ส่งใบแจ้งยอดเข้าคิว outbox (อีเมลอย่างเดียว)', q);
      r = await post('statement/optin', { cid: cust.cid, email: MAIL, on: true });
      ok(r.status === 200 && (await get('statement?cid=' + encodeURIComponent(cust.cid))).body.customer.optIn === true, 'เปิดรับใบแจ้งยอดอัตโนมัติ');
      await p.request().input('C', sql.NVarChar(20), cust.cid).input('E', sql.NVarChar(200), MAIL)
        .query("DELETE dbo.Ac_StatementMail WHERE CustomerNo=@C AND Email=@E; DELETE dbo.Ac_StatementLog WHERE CustomerNo=@C AND SentTo=@E; DELETE dbo.Sys_Outbox WHERE EventType='STATEMENT' AND Payload LIKE N'%' + @E + N'%'");
    }

    console.log('สมุดรายวัน');
    const jm = (await p.request().query("SELECT TOP 1 Month FROM dbo.v_Ac_Journal ORDER BY Month DESC")).recordset[0];
    if (jm) {
      r = await get('journal?month=' + jm.Month);
      ok(r.status === 200 && r.body.rows.length > 0 && r.body.dr === r.body.cr, 'สมุดรายวันเดือนล่าสุด เดบิต = เครดิต', { dr: r.body.dr, cr: r.body.cr });
      r = await get('journal/tb?month=' + jm.Month);
      ok(r.status === 200 && r2(r.body.rows.reduce((a, x) => a + x.bal, 0)) === 0, 'งบทดลองสะสมรวมเป็นศูนย์');
      r = await get('journal?fmt=csv&month=' + jm.Month);
      ok(r.status === 200 && /text\/csv/.test(r.type), 'ส่งออกสมุดรายวัน CSV');
    }
    r = await get('gl');
    ok(r.status === 200 && r.body.accounts.length >= 18 && r.body.maps.some(x => x.key === 'VAT_IN'), 'ผังบัญชีและคู่บัญชีตั้งต้น');
    r = await post('gl/account', { code: 'ZZ1', name: 'ทดสอบ', type: 'E' });
    ok(r.status === 403, 'บัญชีแก้ผังบัญชีไม่ได้');

    console.log('สินทรัพย์');
    r = await post('asset', { code: 'ZZ-TEST-1', name: 'เครื่องทดสอบ', acquire: today(), cost: 12001, salvage: 1, life: 12 });
    if (r.body.id) assetIds.push(r.body.id);
    ok(r.status === 200, 'เพิ่มสินทรัพย์', r);
    r = await post('asset', { code: 'ZZ-TEST-1', name: 'ซ้ำ', acquire: today(), cost: 100, life: 12 });
    ok(r.status === 400, 'รหัสสินทรัพย์ซ้ำไม่ได้');
    r = await post('asset', { code: 'ZZ-TEST-2', name: 'ซากเกินทุน', acquire: today(), cost: 100, salvage: 100, life: 12 });
    ok(r.status === 400, 'ราคาซากต้องน้อยกว่าราคาทุน');
    if (assetIds[0]) {
      r = await get('assets/' + assetIds[0]);
      const sch = r.body.rows || [];
      ok(sch.length === 12 && sch[0].dep === 1000 && sch[11].acc === 12000, 'ค่าเสื่อม 12 เดือน เดือนละ 1,000 สะสมครบทุนหักซาก', sch.slice(0, 2));
      r = await get('assets');
      const a = (r.body.rows || []).find(x => x.id === assetIds[0]);
      ok(a && a.monthDep === 1000 && a.book === 11001, 'ทะเบียน : ค่าเสื่อมเดือนนี้และมูลค่าสุทธิ', a);
      r = await post('asset-dispose', { id: assetIds[0], date: today(), amount: 5000 });
      ok(r.status === 200, 'บันทึกจำหน่าย');
      r = await get('assets/' + assetIds[0]);
      ok((r.body.rows || []).length === 0, 'จำหน่ายเดือนที่ได้มา = ไม่มีค่าเสื่อม');
      r = await post('asset-dispose', { id: assetIds[0], date: today() });
      ok(r.status === 400, 'จำหน่ายซ้ำไม่ได้');
    }

    console.log('เงินสดย่อย');
    const before = (await get('petty')).body;
    r = await post('petty-voucher', { date: today(), payee: 'ทดสอบ', title: 'ค่าส่งของ', amount: r2(Math.max(1, before.balance - 0.5)) });
    if (r.status === 200) voucherIds.push(r.body.no);
    ok(r.status === 200 && /^PCV\d{4,}\/\d{2}$/.test(r.body.no), 'จ่ายเงินสดย่อยได้ไม่เกินคงเหลือ (เลข PCV)', r);
    r = await post('petty-voucher', { date: today(), payee: 'ทดสอบ', title: 'เกินวงเงิน', amount: 1 });
    ok(r.status === 400, 'จ่ายเกินคงเหลือไม่ได้', r);
    r = await post('petty-replenish', { date: today(), bankRef: 'ZZTEST' });
    if (r.body.id) replIds.push(r.body.id);
    ok(r.status === 200 && r.body.amount > 0, 'เบิกชดเชยรวมใบที่รอทั้งหมด', r.body);
    r = await get('petty');
    ok(r.body.balance === r.body.float && r.body.pending === 0, 'หลังชดเชย เงินในมือ = วงเงิน', r.body.balance);

    console.log('e-Tax ทางอีเมล');
    r = await post('etax-mail', { kind: 'iv', no: 'IVN0001/26', to: MAIL });
    ok(r.status === 400 && /ยังไม่เปิด/.test(r.body.error || ''), 'ปิดอยู่ (ค่าเริ่มต้น) = ส่งไม่ได้', r.body);
    const rv = (await p.request().query('SELECT TOP 1 ReceiptNo FROM dbo.v_Ac_Receipt WHERE ReceiptNo IS NOT NULL ORDER BY PaidDate DESC')).recordset[0];
    if (rv) {
      await post('tools/setting', { promptPayId: '0105536000313', promptPayOn: true, etaxMailOn: true, etaxMailCc: 'zz-cc@example.com', pettyFloat: 1000 }, 'SALES_MGR');
      r = await post('etax-mail', { kind: 'rv', no: rv.ReceiptNo, to: MAIL });
      const q = (await p.request().input('N', sql.NVarChar(100), rv.ReceiptNo).query("SELECT TOP 1 Payload FROM dbo.Sys_Outbox WHERE EventType='ETAX' AND RefNo=@N ORDER BY OutboxID DESC")).recordset[0];
      const pl = q ? JSON.parse(q.Payload) : {};
      ok(r.status === 200 && pl.to === MAIL && pl.cc === 'zz-cc@example.com' && pl.etax && pl.etax.kind === 'rv' && pl.mailOnly && !/object Object/.test(pl.text), 'เปิดแล้ว : เข้าคิวพร้อมสำเนาและแนบ PDF ตอนส่ง', pl);
      await p.request().input('N', sql.NVarChar(100), rv.ReceiptNo).input('E', sql.NVarChar(200), MAIL)
        .query("DELETE dbo.Sys_Outbox WHERE EventType='ETAX' AND RefNo=@N AND Payload LIKE N'%' + @E + N'%'; DELETE dbo.Ac_EtaxMail WHERE DocNo=@N AND SentTo=@E");
    }
  } catch (e) {
    fail++; console.log('  FAIL ข้อผิดพลาด', e.stack || e.message);
  } finally {
    const q = p.request();
    q.input('N', sql.NVarChar(200), PARTY).input('Y', sql.Int, TEST_YEAR).input('AP', sql.NVarChar(16), AP_NO);
    await q.query(`
      DELETE dbo.Ac_Ap WHERE ApNo=@AP AND Status='O' AND Paid=0;
      DELETE dbo.Ac_PartyInfo WHERE PartyName=@N;
      DELETE dbo.Ac_KpiClose WHERE KpiYear=@Y; DELETE dbo.Ac_KpiCloseHist WHERE KpiYear=@Y;
      ${runIds.length ? `DELETE dbo.Ac_PayRunLine WHERE RunId IN (${runIds.map(Number).join(',')}); DELETE dbo.Ac_PayRun WHERE RunId IN (${runIds.map(Number).join(',')});` : ''}
      ${assetIds.length ? `DELETE dbo.Ac_Asset WHERE AssetId IN (${assetIds.map(Number).join(',')});` : ''}
      DELETE dbo.Ac_Asset WHERE AssetCode LIKE N'ZZ-%';
      ${replIds.length ? `UPDATE dbo.Ac_PettyVoucher SET ReplenishId = NULL WHERE ReplenishId IN (${replIds.map(Number).join(',')}); DELETE dbo.Ac_PettyReplenish WHERE ReplenishId IN (${replIds.map(Number).join(',')});` : ''}
      DELETE dbo.Ac_PettyVoucher WHERE Payee = N'ทดสอบ' AND CreatedBy LIKE N'ทดสอบบัญชี%';`);
    await p.request().input('P', sql.VarChar(15), old.PromptPayId).input('PO', sql.Bit, old.PromptPayOn).input('EO', sql.Bit, old.EtaxMailOn).input('CC', sql.NVarChar(200), old.EtaxMailCc)
      .input('SO', sql.Bit, old.StatementMailOn).input('SD', sql.TinyInt, old.StatementDay).input('PF', sql.Decimal(18, 2), old.PettyFloat).input('UB', sql.NVarChar(100), old.UpdatedBy).input('UA', sql.DateTime2, old.UpdatedAt)
      .query('UPDATE dbo.Ac_Setting SET PromptPayId=@P, PromptPayOn=@PO, EtaxMailOn=@EO, EtaxMailCc=@CC, StatementMailOn=@SO, StatementDay=@SD, PettyFloat=@PF, UpdatedBy=@UB, UpdatedAt=@UA WHERE SettingId=1');
    console.log(`\nผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})();
