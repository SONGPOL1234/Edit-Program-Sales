require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบทะเบียนลูกค้า (Customer Master) กับฐานทดสอบ (ต้องรัน npm start ไว้ก่อน)
   สร้างลูกค้า N/B ทดสอบ แล้วลบทิ้งตอนจบ  คืนค่าลูกค้าจาก CalLAB ที่แก้ระหว่างทดสอบ
   ใช้ได้เฉพาะฐานที่สร้างจาก TestKit (มี dbo.zz_TestKit)
   รัน : npm run test:customer     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const crypto = require('crypto');
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const TAG = 'ทดสอบทะเบียนลูกค้า';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };
async function call(path, body, roles) {
  const h = roles ? { 'X-User': encodeURIComponent('ทดสอบลูกค้า ' + roles), 'X-Roles': roles } : {};
  const r = await fetch(BASE + path, body === undefined ? { headers: h } :
    { method: 'POST', headers: Object.assign(h, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
/* เลขผู้เสียภาษีที่ถูกต้อง (หลักสุดท้ายเป็นเลขตรวจสอบ) */
function taxId() {
  const d = Array.from({ length: 12 }, (_, i) => (i === 0 ? 0 : crypto.randomInt(10)));
  const sum = d.reduce((s, x, i) => s + x * (13 - i), 0);
  return d.join('') + ((11 - (sum % 11)) % 10);
}
const RUN = crypto.randomBytes(3).toString('hex');

async function cleanup(p) {
  await p.request().input('T', sql.NVarChar(100), '%' + TAG + '%').query(`
    DECLARE @p TABLE (PartyID INT, No VARCHAR(20));
    INSERT @p SELECT PartyID, CustomerNo FROM dbo.Cus_Party WHERE LegacyCustomerID IS NULL AND (AccountName LIKE @T OR Note LIKE @T);
    DELETE dbo.Crm_OppHist WHERE OppID IN (SELECT OppID FROM dbo.Crm_Opportunity WHERE Title LIKE @T);
    DELETE dbo.Crm_Opportunity WHERE Title LIKE @T;
    DELETE dbo.Cus_DataReview WHERE PartyID IN (SELECT PartyID FROM @p);
    DELETE dbo.Cus_AgentLink WHERE AgentID IN (SELECT PartyID FROM @p) OR EndUserID IN (SELECT PartyID FROM @p);
    DELETE dbo.Cus_AgentProfile WHERE PartyID IN (SELECT PartyID FROM @p);
    DELETE dbo.Cus_Contact WHERE PartyID IN (SELECT PartyID FROM @p);
    DELETE dbo.Cus_Unit WHERE PartyID IN (SELECT PartyID FROM @p);
    DELETE dbo.Cus_Address WHERE PartyID IN (SELECT PartyID FROM @p);
    IF OBJECT_ID('dbo.Cus_PartyHist') IS NOT NULL DELETE dbo.Cus_PartyHist WHERE PartyID IN (SELECT PartyID FROM @p) OR OldValue LIKE @T OR NewValue LIKE @T;
    DELETE dbo.Cus_StatusHist WHERE PartyID IN (SELECT PartyID FROM @p);
    DELETE dbo.Cus_MergeLog WHERE FromNo IN (SELECT No FROM @p) OR IntoNo IN (SELECT No FROM @p);
    DELETE dbo.Cus_Party WHERE PartyID IN (SELECT PartyID FROM @p);`);
}

(async () => {
  const p = await pool();
  const guard = (await p.request().query("SELECT DB = DB_NAME(), Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!guard.Kit) { console.error(`ฐาน ${guard.DB} ไม่ได้สร้างจาก TestKit : ไม่ทดสอบ`); process.exit(2); }
  await cleanup(p);
  /* ลูกค้าจาก CalLAB หนึ่งราย : เก็บค่าเดิมไว้คืน */
  const legacy = (await p.request().query(`
    SELECT TOP 1 PartyID, CustomerNo, AccountName, CreditDays, CreditLimit, Note, UpdatedAt, UpdatedBy
    FROM dbo.Cus_Party WHERE LegacyCustomerID IS NOT NULL AND IsActive = 1 ORDER BY PartyID`)).recordset[0];
  const legacyContacts = (await p.request().input('P', sql.Int, legacy.PartyID)
    .query('SELECT ContactID, IsRecall, IsActive, UpdatedAt, UpdatedBy FROM dbo.Cus_Contact WHERE PartyID = @P')).recordset;
  const tax1 = taxId();
  let A, B;
  try {
    console.log('ค่าตั้งต้น');
    let r = await call('customer/lookups');
    ok(r.status === 200 && r.body.canCredit === true && r.body.types.length >= 3, 'ผู้จัดการแก้เครดิตได้', r.body.canCredit);
    r = await call('customer/lookups', undefined, 'SALE');
    ok(r.status === 200 && r.body.canCredit === false && r.body.canMerge === false && r.body.mySaleId, 'Sale แก้เครดิต / รวมลูกค้าไม่ได้ และรู้รหัส Sale ตัวเอง', r.body);

    console.log('สร้างลูกค้าใหม่');
    const nameA = `บริษัท ${TAG} เอ ${RUN} จำกัด`;
    r = await call('customer/save', { name: nameA, type: 'USER', legal: 'C', tax: tax1.slice(0, 12) + ((+tax1[12] + 1) % 10), contact: { name: 'คุณทดสอบ' } });
    ok(r.status === 400 && /13 หลัก/.test(r.body.error || ''), 'เลขผู้เสียภาษีผิดหลักตรวจสอบ ไม่รับ', r.body);
    r = await call('customer/save', { name: '', type: 'USER' });
    ok(r.status === 400 && /ชื่อลูกค้า/.test(r.body.error || ''), 'ต้องมีชื่อ', r.body);
    r = await call('customer/save', { name: nameA, type: 'USER', legal: 'C', tax: tax1, phone: '02-000-0000', phoneExt: '123', email: `a${RUN}@example.com`,
      creditTerm: 'CREDIT', creditDays: 30, contact: { name: 'คุณทดสอบ เอ', email: `c${RUN}@example.com`, phone: '081' } });
    ok(r.status === 200 && /^N\d{5}$/.test(r.body.cid || '') && r.body.created, 'สร้างลูกค้า รหัส N + 5 หลัก', r.body);
    A = r.body.cid;
    r = await call('customer/get?cid=' + A);
    const ca = r.body.customer || {};
    ok(ca.source === 'NEW' && ca.status === 'PROSPECT' && ca.branch === '00000' && ca.creditDays === 30 && ca.phoneExt === '123' && ca.createdBy && r.body.locked.length === 0,
      'ข้อมูลลูกค้าใหม่ : สาขา 00000 สถานะผู้มุ่งหวัง แก้ได้ทุกช่อง', ca);
    ok(r.body.contacts.length === 1 && r.body.contacts[0].isDefault && r.body.contacts[0].isRecall, 'ผู้ติดต่อแรกเป็นผู้ติดต่อหลักและรับ Recall', r.body.contacts);
    ok(r.body.units.length === 1 && r.body.units[0].name === 'หลัก' && r.body.units[0].isDefault && r.body.contacts[0].unitId === r.body.units[0].id,
      'ลูกค้าใหม่มีแผนกหลัก และผู้ติดต่อแรกอยู่แผนกนั้น', r.body.units);

    console.log('กันลูกค้าซ้ำ');
    r = await call('customer/save', { name: `${TAG} เอ ${RUN} Co., Ltd.`, type: 'USER' });
    ok(r.status === 409 && r.body.dup.some(x => x.cid === A), 'ชื่อคล้ายกัน ต้องยืนยันก่อน', r.body);
    r = await call('customer/save', { name: `${TAG} บี ${RUN}`, type: 'USER', tax: tax1, confirmDup: true });
    ok(r.status === 400 && /มีในทะเบียนแล้ว/.test(r.body.error || '') && r.body.error.includes(A), 'เลขผู้เสียภาษี + สาขาเดียวกันไม่ได้ แม้ยืนยัน', r.body);
    r = await call('customer/save', { name: `${TAG} บี ${RUN}`, type: 'USER', tax: tax1, branch: '00001', confirmDup: true });
    ok(r.status === 200, 'เลขเดียวกันคนละสาขาได้', r.body);
    B = r.body.cid;
    r = await call(`customer/dup?name=${encodeURIComponent('บจก. ' + TAG + ' เอ ' + RUN)}`);
    ok(r.body.rows.some(x => x.cid === A && x.why === 'ชื่อเดียวกัน'), 'ตรวจซ้ำ : บจก. กับ บริษัท...จำกัด เป็นชื่อเดียวกัน', r.body.rows);

    console.log('สิทธิ์เงื่อนไขเครดิต');
    r = await call('customer/save', { name: `${TAG} ซี ${RUN}`, type: 'USER', creditDays: 30, confirmDup: true }, 'SALE');
    ok(r.status === 400 && /เครดิต/.test(r.body.error || ''), 'Sale ตั้งเครดิตตอนสร้างไม่ได้', r.body);
    r = await call('customer/save', { cid: A, name: nameA, creditDays: 60 }, 'SALE');
    ok(r.status === 400 && /เครดิต/.test(r.body.error || ''), 'Sale แก้เครดิตไม่ได้', r.body);
    r = await call('customer/save', { cid: A, name: nameA + ' ', phone: '02-111-1111' }, 'SALE');
    ok(r.status === 200, 'Sale แก้ข้อมูลอื่นได้ (ไม่ส่งช่องเครดิต = คงค่าเดิม)', r.body);
    r = await call('customer/save', { cid: A, name: nameA, creditLimit: 50000, creditDays: 45 }, 'ACCOUNT');
    const after = (await call('customer/get?cid=' + A)).body.customer;
    ok(r.status === 200 && after.creditLimit === 50000 && after.creditDays === 45 && after.phone === '02-111-1111' && after.creditTerm === 'CREDIT' && after.tax === tax1 && after.email === `a${RUN}@example.com`, 'บัญชีตั้งวงเงินได้ ช่องที่ไม่ได้ส่งคงค่าเดิม', after);

    console.log('ลูกค้าจาก CalLAB');
    r = await call('customer/get?cid=' + legacy.CustomerNo);
    ok(r.body.customer.source === 'CALLAB' && r.body.locked.includes('name'), 'ชื่อ / ที่อยู่ ล็อกไว้ แก้ใน CalLAB', r.body.locked);
    r = await call('customer/save', { cid: legacy.CustomerNo, name: 'ชื่อที่ไม่ควรถูกบันทึก', creditDays: 15, note: TAG });
    const lg = (await call('customer/get?cid=' + legacy.CustomerNo)).body.customer;
    ok(r.status === 200 && lg.name === String(legacy.AccountName).trim() && lg.creditDays === 15 && lg.note === TAG, 'แก้ได้เฉพาะส่วนของระบบขาย ชื่อไม่เปลี่ยน', lg);
    r = await call('customer/address', { cid: legacy.CustomerNo, type: 'BILL', text: 'ที่อยู่ใหม่' });
    ok(r.status === 400 && /CalLAB/.test(r.body.error || ''), 'ที่อยู่ออกบิลของลูกค้า CalLAB แก้ไม่ได้', r.body);
    r = await call('customer/address', { cid: legacy.CustomerNo, type: 'DELIVERY', text: `${TAG} ส่งที่โกดัง`, postCode: '10110' });
    ok(r.status === 200, 'ที่อยู่จัดส่งของลูกค้า CalLAB เพิ่มได้', r.body);
    r = await call('customer/address', { cid: legacy.CustomerNo, type: 'DELIVERY', text: '' });
    ok(r.status === 200, 'ลบที่อยู่จัดส่ง (ข้อความว่าง)', r.body);
    const lc = (await call('customer/get?cid=' + legacy.CustomerNo)).body.contacts.find(c => c.legacy);
    if (lc) {
      r = await call('customer/contact', { cid: legacy.CustomerNo, id: lc.id, name: 'ชื่อปลอม', email: lc.email, isRecall: !lc.isRecall, active: true });
      const lc2 = (await call('customer/get?cid=' + legacy.CustomerNo)).body.contacts.find(c => c.id === lc.id);
      ok(r.status === 200 && lc2.name === lc.name && lc2.isRecall === !lc.isRecall, 'ผู้ติดต่อจาก CalLAB : แก้ได้เฉพาะรับ Recall / ใช้งาน', lc2);
    }

    console.log('ผู้ติดต่อ และที่อยู่ของลูกค้าใหม่');
    r = await call('customer/contact', { cid: A, name: 'คุณบัญชี', email: 'not-an-email' });
    ok(r.status === 400 && /อีเมล/.test(r.body.error || ''), 'อีเมลผิดรูปแบบไม่รับ', r.body);
    r = await call('customer/contact', { cid: A, name: 'คุณบัญชี', isRecall: true });
    ok(r.status === 400 && /Recall/.test(r.body.error || ''), 'รับ Recall ต้องมีอีเมล', r.body);
    r = await call('customer/contact', { cid: A, name: 'คุณบัญชี', position: 'บัญชี', email: `acc${RUN}@example.com`, isDefault: true });
    ok(r.status === 200 && r.body.id, 'เพิ่มผู้ติดต่อ', r.body);
    r = await call('customer/unit', { cid: A, name: 'QA', code: 'QA' });
    ok(r.status === 200 && r.body.id, 'เพิ่มแผนก', r.body);
    const qa = r.body.id;
    r = await call('customer/contact', { cid: A, name: 'คุณคิวเอ', unitId: qa, email: `qa${RUN}@example.com` });
    let g = (await call('customer/get?cid=' + A)).body;
    ok(r.status === 200 && g.units.some(u => u.id === qa && u.name === 'QA') && g.contacts.some(c => c.name === 'คุณคิวเอ' && c.unitId === qa),
      'ผู้ติดต่อผูกกับแผนกที่เพิ่ม', { units: g.units, contacts: g.contacts });
    ok(g.contacts.filter(c => c.isDefault).length === 1 && g.contacts.find(c => c.isDefault).name === 'คุณบัญชี', 'ผู้ติดต่อหลักมีคนเดียว', g.contacts);
    r = await call('customer/address', { cid: A, type: 'BILL', text: '1 ถนนทดสอบ', province: 'กรุงเทพฯ', postCode: '1011' });
    ok(r.status === 400, 'รหัสไปรษณีย์ต้อง 5 หลัก', r.body);
    r = await call('customer/address', { cid: A, type: 'BILL', text: '1 ถนนทดสอบ', province: 'กรุงเทพฯ', postCode: '10110' });
    await call('customer/address', { cid: A, type: 'BILL', text: '2 ถนนทดสอบ', province: 'กรุงเทพฯ', postCode: '10110' });
    g = (await call('customer/get?cid=' + A)).body;
    ok(r.status === 200 && g.addresses.filter(a => a.type === 'BILL').length === 1 && g.addresses[0].text === '2 ถนนทดสอบ', 'ที่อยู่ออกบิลแก้ทับ ไม่ซ้ำแถว', g.addresses);

    console.log('ผู้สนใจในไปป์ไลน์ → ลูกค้า');
    r = await call('pipeline/save', { title: `${TAG} ดีล ${RUN}`, prospect: `${TAG} ผู้สนใจ ${RUN}`, contact: 'คุณผู้สนใจ', tel: '089', value: 10000 });
    const opp = r.body.id;
    ok(r.status === 200 && opp, 'มีดีลของผู้สนใจ', r.body);
    r = await call('customer/save', { name: `${TAG} ผู้สนใจ ${RUN}`, type: 'USER', fromOpp: opp, confirmDup: true, contact: { name: 'คุณผู้สนใจ', phone: '089' } });
    const C = r.body.cid;
    const oc = (await p.request().input('I', sql.Int, opp).query('SELECT CustomerID FROM dbo.Crm_Opportunity WHERE OppID = @I')).recordset[0];
    ok(r.status === 200 && oc.CustomerID === C, 'แปลงแล้ว ดีลผูกกับรหัสลูกค้าใหม่', { r: r.body, oc });
    r = await call('customer/save', { name: `${TAG} อีกราย ${RUN}`, type: 'USER', fromOpp: opp, confirmDup: true });
    ok(r.status === 400 && /ผูกกับลูกค้าแล้ว/.test(r.body.error || ''), 'แปลงดีลเดิมซ้ำไม่ได้', r.body);

    console.log('ใช้ในใบเสนอราคา');
    r = await call('quotation/lookups');
    ok(r.status === 200 && r.body.cust.some(c => c[0] === A), 'ลูกค้าใหม่อยู่ในรายชื่อใบเสนอราคา');
    r = await call('customer/list');
    ok(r.body.rows.some(x => x.cid === A && x.source === 'NEW') && r.body.rows.some(x => x.source === 'CALLAB'), 'ทะเบียนแสดงทั้งลูกค้าใหม่และจาก CalLAB');

    console.log('รวมลูกค้า');
    r = await call('customer/merge', { from: C, into: A }, 'SALE');
    ok(r.status === 403, 'Sale รวมลูกค้าไม่ได้', r.status);
    r = await call('customer/merge', { from: legacy.CustomerNo, into: A });
    ok(r.status === 400 && /ระบบใหม่/.test(r.body.error || ''), 'รวมลูกค้าจาก CalLAB ออกไม่ได้', r.body);
    r = await call('customer/merge', { from: C, into: A });
    ok(r.status === 200 && r.body.moved.some(x => x.t === 'Crm_Opportunity') && r.body.moved.some(x => x.t === 'Cus_Contact'), 'รวมแล้ว ย้ายดีลและผู้ติดต่อ', r.body);
    const oc2 = (await p.request().input('I', sql.Int, opp).query('SELECT CustomerID FROM dbo.Crm_Opportunity WHERE OppID = @I')).recordset[0];
    g = (await call('customer/get?cid=' + C)).body.customer;
    ok(oc2.CustomerID === A && g.mergedInto === A && !g.active, 'ดีลย้ายไปรหัสปลายทาง รหัสเดิมปิด', { oc2, g });
    r = await call('customer/save', { cid: C, name: 'แก้หลังรวม' });
    ok(r.status === 400 && /รวมเข้ากับ/.test(r.body.error || ''), 'แก้ลูกค้าที่รวมไปแล้วไม่ได้', r.body);
    r = await call('customer/merge', { from: C, into: B });
    ok(r.status === 400, 'รวมซ้ำไม่ได้', r.body);
    r = await call('customer/get?cid=' + A);
    ok(r.body.contacts.filter(c => c.isDefault).length === 1 && r.body.merges.some(m => m.from === C), 'ปลายทางยังมีผู้ติดต่อหลักคนเดียว และมีประวัติการรวม', r.body.merges);
    r = await call('customer/list');
    ok(!r.body.rows.some(x => x.cid === C), 'รหัสที่รวมแล้วไม่อยู่ในรายชื่อปกติ');

    console.log('ตรวจข้อมูลก่อนย้าย และนายหน้าในรายชื่อ');
    r = await call('customer/review');
    ok(r.status === 200 && Array.isArray(r.body.rows) && Array.isArray(r.body.agents), 'โหลดรายการตรวจได้', r.body);
    const X = (await call('customer/save', { name: `${TAG} นายหน้า ${RUN}`, type: 'BROKER', confirmDup: true })).body.cid;
    const Y = (await call('customer/save', { name: `${TAG} ลูกค้านายหน้า ${RUN}`, type: 'USER', confirmDup: true })).body.cid;
    const Z = (await call('customer/save', { name: `${TAG} ฟรีแลนซ์ ${RUN}`, type: 'USER', confirmDup: true })).body.cid;
    ok(X && Y && Z, 'สร้างนายหน้าและลูกค้าทดสอบ', { X, Y, Z });
    r = await call('customer/review', { cid: Y, type: 'USER', agentNo: X, done: true, note: TAG });
    ok(r.status === 200, 'ตรวจแล้ว พร้อมผูกนายหน้า', r.body);
    r = await call('customer/list');
    const ly = r.body.rows.find(x => x.cid === Y), lx = r.body.rows.find(x => x.cid === X);
    ok(ly && ly.agents.includes(X) && lx && lx.clients === 1, 'รายชื่อลูกค้าบอกนายหน้าที่พามา และจำนวนลูกค้าของนายหน้า', { ly, lx });
    const rv = (await p.request().input('C', sql.VarChar(20), Y).query(
      'SELECT r.ReviewedBy, r.Note FROM dbo.Cus_DataReview r JOIN dbo.Cus_Party p ON p.PartyID = r.PartyID WHERE p.CustomerNo = @C')).recordset[0];
    ok(rv && rv.Note === TAG && rv.ReviewedBy, 'บันทึกผู้ตรวจและหมายเหตุ', rv);
    r = await call('customer/review', { cid: Y, type: 'BROKER', done: true });
    ok(r.status === 400 && /ผูกกับนายหน้า/.test(r.body.error || ''), 'ลูกค้าที่ผูกนายหน้าอยู่ เปลี่ยนเป็น Broker ไม่ได้', r.body);
    r = await call('customer/review', { cid: X, type: 'USER', done: true });
    ok(r.status === 400 && /ดูแลลูกค้าอยู่/.test(r.body.error || ''), 'นายหน้าที่มีลูกค้า เปลี่ยนเป็นลูกค้าปลายทางไม่ได้', r.body);
    r = await call('customer/review', { cid: X, agentNo: X, done: true });
    ok(r.status === 400, 'นายหน้าผูกนายหน้าไม่ได้', r.body);
    r = await call('customer/review', { cid: Y, type: 'ABC' });
    ok(r.status === 400, 'ประเภทผิด ไม่รับ', r.body);
    r = await call('customer/review', { cid: Z, type: 'FREELANCE', done: true });
    const fz = (await p.request().input('C', sql.VarChar(20), Z).query(
      'SELECT p.PartyType, p.LegalForm, a.WHTPct FROM dbo.Cus_Party p LEFT JOIN dbo.Cus_AgentProfile a ON a.PartyID = p.PartyID WHERE p.CustomerNo = @C')).recordset[0];
    ok(r.status === 200 && fz.PartyType === 'FREELANCE' && fz.LegalForm === 'P' && +fz.WHTPct === 3, 'เปลี่ยนเป็น Freelance : บุคคลธรรมดา หัก ณ ที่จ่าย 3%', { b: r.body, fz });
    r = await call('customer/review', { cid: Y, done: false });
    const rv2 = (await p.request().input('C', sql.VarChar(20), Y).query(
      'SELECT n = COUNT(*) FROM dbo.Cus_DataReview r JOIN dbo.Cus_Party p ON p.PartyID = r.PartyID WHERE p.CustomerNo = @C')).recordset[0].n;
    ok(r.status === 200 && rv2 === 0, 'ยกเลิกสถานะตรวจแล้ว', { b: r.body, rv2 });
    const q = (await call('customer/review')).body.rows.find(x => !x.done);
    if (q) {
      r = await call('customer/review', { cid: q.cid, type: q.type, done: true });
      const q2 = (await call('customer/review')).body.rows.find(x => x.cid === q.cid);
      ok(r.status === 200 && q2 && q2.done && q2.reviewedBy, 'ลูกค้าในคิวตรวจ ตรวจแล้วแสดงผู้ตรวจ', q2);
      await call('customer/review', { cid: q.cid, done: false });
    }
  } catch (e) { fail++; console.log('ERROR', e); }
  finally {
    await cleanup(p);
    await p.request().input('P', sql.Int, legacy.PartyID).input('D', sql.SmallInt, legacy.CreditDays).input('L', sql.Decimal(18, 2), legacy.CreditLimit)
      .input('N', sql.NVarChar(500), legacy.Note).input('U', sql.DateTime2(0), legacy.UpdatedAt).input('B', sql.NVarChar(100), legacy.UpdatedBy)
      .query(`UPDATE dbo.Cus_Party SET CreditDays = @D, CreditLimit = @L, Note = @N, UpdatedAt = @U, UpdatedBy = @B WHERE PartyID = @P;
              DELETE dbo.Cus_Address WHERE PartyID = @P AND AddrType = 'DELIVERY' AND AddressText LIKE N'%${TAG}%';`);
    for (const c of legacyContacts)
      await p.request().input('I', sql.Int, c.ContactID).input('R', sql.Bit, c.IsRecall).input('A', sql.Bit, c.IsActive)
        .input('U', sql.DateTime2(0), c.UpdatedAt).input('B', sql.NVarChar(100), c.UpdatedBy)
        .query('UPDATE dbo.Cus_Contact SET IsRecall = @R, IsActive = @A, UpdatedAt = @U, UpdatedBy = @B WHERE ContactID = @I');
    const left = (await p.request().query(`SELECT n = COUNT(*) FROM dbo.Cus_Party WHERE AccountName LIKE N'%${TAG}%'`)).recordset[0].n;
    ok(left === 0, 'ลบข้อมูลทดสอบและคืนค่าลูกค้า CalLAB แล้ว', left);
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    await p.close();
    process.exitCode = fail ? 1 : 0;
  }
})();
