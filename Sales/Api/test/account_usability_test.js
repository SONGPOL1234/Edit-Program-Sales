require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : งานบัญชีใช้ง่ายขึ้น (Database/Account_Usability.sql ขั้น 67)
   ชื่อคู่ค้าจากทะเบียน · สรุปงานวันนี้ · ลิงก์ตรวจปิดงวดพร้อมตัวกรอง · แจ้งเตือนรอบจ่าย / กำหนดยื่นภาษี
   ส่งใบแจ้งยอดหลายราย · อ่านไฟล์ statement ธนาคาร (bankfile.js) + นำเข้า + รูปแบบที่บันทึก · ไฟล์แนบ + เกณฑ์บังคับแนบ
   ข้อมูลที่สร้างลบทิ้งตอนจบ และคืนค่าตั้งเดิม
   รัน : npm run test:account-usability     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const fs = require('fs');
const path = require('path');
const { sql, pool } = require('../db');
const BankFile = require('../modules/finance/public/finance/bankfile');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/account/';
const FILES_DIR = path.resolve(process.env.FILES_DIR || path.join(__dirname, '..', 'storage'));

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const ACC = ['ACCOUNT', 'ทดสอบใช้ง่าย บัญชี'], MGR = ['SALES_MGR', 'ทดสอบใช้ง่าย ผู้จัดการ'];
const H = (u, type) => ({ 'X-User': encodeURIComponent(u[1]), 'X-Roles': u[0], 'Content-Type': type || 'application/json' });
async function get(p, u = ACC) {
  const r = await fetch(BASE + p, { headers: H(u) });
  const type = r.headers.get('content-type') || '';
  return { status: r.status, type, body: type.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
async function post(p, body, u = ACC) {
  const r = await fetch(BASE + p, { method: 'POST', headers: H(u), body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function upload(kind, id, buf, type, u = ACC) {
  const r = await fetch(`${BASE}attach?kind=${kind}&id=${id}&name=${encodeURIComponent('ใบเสร็จ.jpg')}`, { method: 'POST', headers: H(u, type), body: buf });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const today = () => { const x = new Date(); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
const TAG = 'zz ใช้ง่าย';

(async () => {
  const p = await pool();
  const old = (await p.request().query('SELECT * FROM dbo.Ac_Setting WHERE SettingId = 1')).recordset[0];
  const made = { exp: [], pcv: [], att: [], runs: [] };
  const PARTY = TAG + ' ผู้ขาย', MAIL = 'zz-account-usability@example.com', PROFILE = TAG + ' ธนาคาร', FILE = 'zz-usability.csv';
  try {
    console.log('อ่านไฟล์ statement ธนาคาร (bankfile.js)');
    ok(BankFile.date('05/01/2569', 'DMY') === '2026-01-05' && BankFile.date('5-1-26', 'DMY') === '2026-01-05' && BankFile.date('01/05/2026', 'MDY') === '2026-01-05', 'วันที่ วัน/เดือน/ปี พ.ศ. ปี 2 หลัก และ เดือน/วัน/ปี');
    ok(BankFile.date('5 ม.ค. 69', 'DMY') === '2026-01-05' && BankFile.date('05 Jan 2026 14:30', 'DMY') === '2026-01-05' && BankFile.date('2026-01-05', 'DMY') === '2026-01-05', 'ชื่อเดือนไทย / อังกฤษ มีเวลาต่อท้าย และ ISO');
    ok(BankFile.date('31/02/2026', 'DMY') === null && BankFile.date('ยอดยกมา', 'DMY') === null, 'วันที่ไม่มีจริงหรือข้อความ = อ่านไม่ได้');
    ok(BankFile.amount('1,234.50') === 1234.5 && BankFile.amount('(500.00)') === -500 && BankFile.amount('500.00-') === -500 && BankFile.amount('฿ 12') === 12 && BankFile.amount('') === null, 'ยอดมีจุลภาค วงเล็บ ลบท้าย และสัญลักษณ์เงิน');
    const text = '\uFEFFวันที่,รายการ,ถอน,ฝาก,ยอดคงเหลือ,ช่องทาง\r\n01/03/2544,"โอนเข้า, บจก. ทดสอบ",,"1,000.00","5,000.00",ATM\r\n02/03/2544,ค่าธรรมเนียม,15.00,,4985.00,\r\nยอดยกไป,,,,4985.00,\r\n';
    ok(BankFile.guessSep(text) === ',', 'เดาตัวคั่นจากบรรทัดแรก');
    const cells = BankFile.split(text, ',');
    ok(cells.length === 4 && cells[1][1] === 'โอนเข้า, บจก. ทดสอบ' && cells[1][3] === '1,000.00', 'แยกช่องที่มีจุลภาคในเครื่องหมายคำพูด', cells[1]);
    const pr = BankFile.rows(cells, { skip: 1, date: 0, detail: 1, debit: 2, credit: 3, ref: 5, dateFmt: 'DMY' });
    ok(pr.ok.length === 2 && pr.ok[0].amount === 1000 && pr.ok[1].amount === -15 && pr.ok[0].date === '2001-03-01' && pr.ok[0].ref === 'ATM' && pr.bad.length === 1, 'ถอน / ฝาก แยกคอลัมน์ → ยอดบวกลบ และข้ามแถวสรุป', pr);

    console.log('ค่าตั้งเกณฑ์แนบรูปและการยื่นภาษี');
    let r = await post('tools/setting', { ...settingBody(old), attachRequiredOver: 900, taxEFiling: false }, MGR);
    ok(r.status === 200 && r.body.attachRequiredOver === 900 && r.body.taxEFiling === false, 'ผู้จัดการตั้งเกณฑ์แนบรูป 900 บาท และยื่นกระดาษ', r.body);

    console.log('ชื่อคู่ค้าจากทะเบียน');
    await post('tax/parties', { name: PARTY, taxId: '0105536000313', branch: '0' });
    r = await get('parties/suggest?q=' + encodeURIComponent(TAG));
    const pp = (r.body.rows || []).find(x => x.name === PARTY);
    ok(r.status === 200 && pp && pp.registered && pp.taxOk && pp.taxId === '0105536000313' && pp.src === 'REG', 'ค้นชื่อแล้วได้ผู้ขายในทะเบียนพร้อมเลขภาษีที่ผ่านหลักตรวจสอบ', pp);
    r = await get('parties/suggest?q=' + encodeURIComponent('%'));
    ok(r.status === 200 && !(r.body.rows || []).some(x => x.name === PARTY), 'อักษร % ในคำค้นไม่ใช่ตัวแทนทุกชื่อ');

    console.log('สรุปงานวันนี้');
    r = await get('assist/today');
    const t = r.body;
    ok(r.status === 200 && t.payrun && t.vat && t.petty && t.close && t.tax && Array.isArray(t.tax.due), 'มีรอบจ่าย ภาษีซื้อ เงินสดย่อย ปิดงวดเดือนก่อน และกำหนดยื่น', t);
    const pp30 = t.tax.due.find(x => x.key === 'PP30');
    const dd = Number(today().slice(8, 10));
    ok(dd <= 15 ? pp30 && pp30.due.slice(8) === '15' : !pp30, 'ยื่นกระดาษ : ภ.พ.30 ครบวันที่ 15 (เลยแล้วไม่แสดง)', t.tax.due);
    ok(t.close.closed || t.close.open.every(i => !i.link || /^[a-z]+\.html/.test(i.link)), 'ลิงก์ปิดงวดเป็นหน้าในแผนกบัญชี', t.close.open);
    r = await get('close/check?month=2001-03');
    const L = Object.fromEntries((r.body.items || []).map(i => [i.key, i.link]));
    ok(/bank\.html\?year=2001&from=2001-03-01&to=2001-03-31&quick=/.test(L.bank) && /expense\.html\?from=2001-03-01&to=2001-03-31&chip=BOOK/.test(L.expense) && /tax\.html\?month=2001-03#issues/.test(L.vatBlock)
      && /journal\.html\?month=2001-03/.test(L.journal) && /petty\.html\?to=2001-03-31&chip=WAIT/.test(L.petty), 'ลิงก์ตรวจก่อนปิดพาไปหน้าที่กรองเดือนนั้นแล้ว', L);

    console.log('แจ้งเตือนรอบจ่ายและกำหนดยื่นภาษี');
    const run = (await p.request().input('U', sql.NVarChar(100), ACC[1]).query(`
      INSERT dbo.Ac_PayRun (RunNo, PayDate, Status, CreatedBy) OUTPUT inserted.RunId id, inserted.RunNo no VALUES (N'ZZU' + RIGHT(CONVERT(VARCHAR(20), ABS(CHECKSUM(NEWID()))), 9), CAST(GETDATE() AS DATE), 'D', @U)`)).recordset[0];
    made.runs.push(run.id);
    const nq = (await p.request().query(`
      CREATE TABLE #n (LoginName NVARCHAR(128) NOT NULL, Kind VARCHAR(20) NOT NULL, Title NVARCHAR(200) NOT NULL, Body NVARCHAR(500) NULL, Href NVARCHAR(300) NULL, DocRef NVARCHAR(80) NULL, DueDate DATE NULL);
      EXEC dbo.sp_Ac_NotifyAdd;
      SELECT Kind, DocRef, Href, n = COUNT(*) FROM #n GROUP BY Kind, DocRef, Href;
      SELECT Mgr = COUNT(DISTINCT u.LoginName) FROM dbo.Sys_User u JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.IsActive = 1 AND r.RoleCode IN ('SALES_MGR','GM','MD') WHERE u.IsActive = 1;
      SELECT Acc = COUNT(DISTINCT u.LoginName) FROM dbo.Sys_User u JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.IsActive = 1 AND r.RoleCode = 'ACCOUNT' WHERE u.IsActive = 1;
      DROP TABLE #n;`)).recordsets;
    const rows = nq[0], mgrN = nq[1][0].Mgr, accN = nq[2][0].Acc;
    const ap = rows.find(x => x.Kind === 'PAYRUN_APPROVAL' && x.DocRef === run.no);
    ok(mgrN ? ap && ap.Href === '/finance/payrun.html?id=' + run.id : !ap, 'รอบจ่ายร่างแจ้งผู้จัดการพร้อมลิงก์เปิดรอบ', rows.filter(x => x.Kind.startsWith('PAYRUN')));
    const pp30n = rows.find(x => x.Kind === 'TAX_DUE' && /^PP30:/.test(x.DocRef));
    ok(accN && dd <= 15 ? pp30n && /\/finance\/tax\.html\?month=\d{4}-\d{2}#files/.test(pp30n.Href) : !pp30n || dd <= 15, 'กำหนดยื่น ภ.พ.30 แจ้งแผนกบัญชีถึงวันครบกำหนด', rows.filter(x => x.Kind === 'TAX_DUE'));
    const def = (await p.request().query("SELECT d = OBJECT_DEFINITION(OBJECT_ID('dbo.sp_Sys_RefreshNotify'))")).recordset[0].d;
    ok(/sp_Ac_NotifyAdd/.test(def), 'sp_Sys_RefreshNotify เรียกแจ้งเตือนงานบัญชี');

    console.log('ไฟล์แนบและเกณฑ์บังคับแนบ');
    r = await post('expense', { date: today(), payee: PARTY, title: TAG + ' ซื้อเครื่องมือ', amount: 25000, vat: 0 });
    const expId = r.body.id; if (expId) made.exp.push(expId);
    ok(r.status === 200 && expId > 0, 'บันทึกรายจ่ายที่ต้องอนุมัติ', r.body);
    r = await post('expense-approve', { id: expId }, MGR);
    ok(r.status === 400 && /แนบรูป/.test(r.body.error || ''), 'ยอดถึงเกณฑ์ยังไม่มีรูป = อนุมัติไม่ได้', r.body);
    r = await upload('EXP', expId, Buffer.from('ไม่ใช่รูป'), 'text/plain');
    ok(r.status === 400, 'ไฟล์ที่ไม่ใช่รูปหรือ PDF ถูกปฏิเสธ', r.body);
    r = await upload('EXP', 999999999, JPG, 'image/jpeg');
    ok(r.status === 400, 'แนบกับเอกสารที่ไม่มีไม่ได้', r.body);
    r = await upload('EXP', expId, JPG, 'image/jpeg');
    if (r.body.id) made.att.push(r.body.id);
    ok(r.status === 200 && r.body.type === 'image/jpeg' && r.body.size === JPG.length, 'แนบรูป JPG ได้', r.body);
    r = await get(`attach/list?kind=EXP&id=${expId}`, MGR);
    ok(r.status === 200 && r.body.rows.length === 1 && r.body.rows[0].canRemove === true, 'ผู้จัดการเห็นไฟล์และเอาออกได้', r.body);
    r = await get(`attach/file?id=${made.att[0]}`);
    ok(r.status === 200 && r.type === 'image/jpeg' && Buffer.compare(r.body, JPG) === 0, 'เปิดไฟล์ได้ตรงกับที่ส่ง');
    r = await get('attach/count?kind=EXP');
    ok(r.status === 200 && r.body.counts[expId] === 1 && r.body.requiredOver === 900, 'นับไฟล์ต่อรายจ่ายและบอกเกณฑ์', r.body.requiredOver);
    r = await post('attach-remove', { id: made.att[0] }, ['ACCOUNT', 'ทดสอบใช้ง่าย คนอื่น']);
    ok(r.status === 400, 'คนอื่นที่ไม่ใช่ผู้แนบหรือผู้จัดการเอาออกไม่ได้', r.body);
    r = await post('expense-approve', { id: expId }, MGR);
    ok(r.status === 200, 'มีรูปแล้ว = อนุมัติได้', r.body);

    const pf = Math.max(old.PettyFloat || 0, 5000);
    await post('tools/setting', { ...settingBody(old), pettyFloat: pf, attachRequiredOver: 900, taxEFiling: false }, MGR);
    const pend = (await get('petty')).body;
    if (pend.balance >= 950) {
      r = await post('petty-voucher', { date: today(), payee: PARTY, title: TAG + ' ค่าซ่อม', amount: 950 });
      if (r.body.id) made.pcv.push(r.body.id);
      ok(r.status === 200 && r.body.id > 0 && /^PCV/.test(r.body.no), 'จ่ายเงินสดย่อยได้เลขและรหัสใบ', r.body);
      r = await post('petty-replenish', { date: today(), bankRef: 'ZZU' });
      ok(r.status === 400 && new RegExp('แนบรูป').test(r.body.error || ''), 'ใบที่ยอดถึงเกณฑ์ยังไม่มีรูป = เบิกชดเชยไม่ได้', r.body);
      r = await upload('PCV', made.pcv[0], JPG, 'image/jpeg');
      if (r.body.id) made.att.push(r.body.id);
      ok(r.status === 200, 'แนบรูปให้ใบสำคัญ', r.body);
    }
    r = await post('attach-remove', { id: made.att[0] });
    ok(r.status === 200 && (await get(`attach/list?kind=EXP&id=${expId}`)).body.rows.length === 0, 'ผู้แนบเอาไฟล์ออกได้');

    console.log('นำเข้า statement ธนาคาร');
    r = await post('bank/profiles', { name: PROFILE, map: { skip: 1, date: 0, detail: 1, debit: 2, credit: 3, ref: 5, dateFmt: 'DMY', sep: ',' } });
    ok(r.status === 200 && r.body.map.debit === 2, 'บันทึกรูปแบบคอลัมน์ของธนาคาร', r.body);
    r = await post('bank/profiles', { name: PROFILE + 'x', map: { date: 0 } });
    ok(r.status === 400, 'รูปแบบต้องมีคอลัมน์รายการและยอด', r.body);
    const imp = pr.ok.map(x => ({ date: x.date, amount: x.amount, detail: TAG + ' ' + x.detail, ref: x.ref }));
    r = await post('bank-import', { rows: imp, fileName: FILE, profile: PROFILE, autoMatch: true });
    ok(r.status === 200 && r.body.n === 2 && r.body.skipped === 0 && r.body.matched != null && r.body.from === '2001-03-01', 'นำเข้าแถวที่อ่านแล้ว และจับคู่อัตโนมัติต่อ', r.body);
    r = await post('bank-import', { rows: imp, fileName: FILE, profile: PROFILE });
    ok(r.status === 200 && r.body.n === 0 && r.body.skipped === 2, 'นำเข้าไฟล์เดิมซ้ำ = ข้ามทั้งหมด', r.body);
    r = await post('bank-import', { rows: [{ date: '2001-02-30', amount: 1, detail: 'x' }] });
    ok(r.status === 400 && /แถว 1/.test(r.body.error || ''), 'วันที่ไม่ถูกต้องบอกแถว', r.body);
    r = await get('bank/profiles');
    ok(r.status === 200 && r.body.rows.some(x => x.name === PROFILE) && r.body.imports.filter(x => x.file === FILE).length === 2, 'รายการรูปแบบและประวัติการนำเข้า', r.body.imports.slice(0, 2));

    console.log('ส่งใบแจ้งยอดหลายราย');
    r = await post('statement/send-bulk', { cids: [] });
    ok(r.status === 400, 'ต้องเลือกลูกค้า');
    const cust = ((await get('statement/list')).body.rows || [])[0];
    if (cust) {
      await post('statement/optin', { cid: cust.cid, email: MAIL, on: false });
      r = await post('statement/send-bulk', { cids: [cust.cid, 'ZZ-NO-CUST'] });
      ok(r.status === 200 && r.body.sent.length === 1 && r.body.sent[0].to === MAIL && r.body.skipped.length === 1 && r.body.skipped[0].cid === 'ZZ-NO-CUST', 'ส่งรายที่มีอีเมล ข้ามรายที่ไม่มี พร้อมเหตุผล', r.body);
      await p.request().input('C', sql.NVarChar(20), cust.cid).input('E', sql.NVarChar(200), MAIL)
        .query("DELETE dbo.Ac_StatementMail WHERE CustomerNo=@C AND Email=@E; DELETE dbo.Ac_StatementLog WHERE CustomerNo=@C AND SentTo=@E; DELETE dbo.Sys_Outbox WHERE EventType='STATEMENT' AND Payload LIKE N'%' + @E + N'%'");
    }
  } catch (e) {
    fail++; console.log('  FAIL ข้อผิดพลาด', e.stack || e.message);
  } finally {
    const files = (await p.request().query(`SELECT StoredPath FROM dbo.Ac_Attach WHERE UploadedBy LIKE N'ทดสอบใช้ง่าย%'`)).recordset;
    for (const f of files) await fs.promises.unlink(path.join(FILES_DIR, f.StoredPath)).catch(() => {});
    const ids = a => a.length ? a.map(Number).join(',') : '0';
    await p.request().input('T', sql.NVarChar(100), TAG + '%').input('N', sql.NVarChar(200), PARTY).input('F', sql.NVarChar(200), FILE).input('P', sql.NVarChar(60), PROFILE).query(`
      DELETE dbo.Ac_Attach WHERE UploadedBy LIKE N'ทดสอบใช้ง่าย%';
      DELETE dbo.Ac_EditHist WHERE Tbl = 'EXPENSE' AND RowId IN (${ids(made.exp)});
      DELETE dbo.Ac_Expense WHERE ExpenseId IN (${ids(made.exp)});
      DELETE dbo.Ac_PettyVoucher WHERE VoucherId IN (${ids(made.pcv)}) AND ReplenishId IS NULL;
      DELETE dbo.Ac_PayRun WHERE RunId IN (${ids(made.runs)});
      DELETE dbo.Ac_BankLine WHERE Detail LIKE @T;
      DELETE dbo.Ac_BankImport WHERE FileName = @F;
      DELETE dbo.Ac_BankProfile WHERE Name LIKE @T;
      DELETE dbo.Ac_PartyInfo WHERE PartyName = @N;`);
    await p.request().input('PF', sql.Decimal(18, 2), old.PettyFloat).input('AO', sql.Decimal(18, 2), old.AttachRequiredOver).input('EF', sql.Bit, old.TaxEFiling)
      .input('UB', sql.NVarChar(100), old.UpdatedBy).input('UA', sql.DateTime2, old.UpdatedAt)
      .query('UPDATE dbo.Ac_Setting SET PettyFloat=@PF, AttachRequiredOver=@AO, TaxEFiling=@EF, UpdatedBy=@UB, UpdatedAt=@UA WHERE SettingId=1');
    console.log(`\nผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})();

/* ค่าตั้งเดิมทุกช่อง (POST /tools/setting รับทั้งก้อน) */
function settingBody(o) {
  return { promptPayId: o.PromptPayId, promptPayOn: o.PromptPayOn, etaxMailOn: o.EtaxMailOn, etaxMailCc: o.EtaxMailCc, statementMailOn: o.StatementMailOn,
    statementDay: o.StatementDay, pettyFloat: o.PettyFloat, attachRequiredOver: o.AttachRequiredOver, taxEFiling: o.TaxEFiling };
}
