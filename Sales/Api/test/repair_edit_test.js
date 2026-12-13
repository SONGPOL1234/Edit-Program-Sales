require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบการแก้ / ยกเลิกงานซ่อม (Database/Repair_Edit.sql, modules/repair)
   1 ช่างบันทึกได้เฉพาะงานตัวเอง / งานที่ยังไม่มีช่าง ตั้งช่างได้เฉพาะตัวเอง      2 รูปไม่ทับไฟล์เดิม แนบรูปก่อนรับเครื่องไม่ได้ ประวัติเครื่อง ชั่วโมง
   3 ผลตรวจเช็คแก้ราคาผ่านกติกา Revision ซ่อมฟรีไม่ลดราคาใบที่ล็อก            4 ยกเลิกงานส่งผู้รับเหมา ใบสั่งร่างยกเลิกด้วย ค่าซ่อมล็อกหลังวางบิล
   5 ตั้งค่างานซ่อม (ผู้จัดการ) ค่าฝากไม่คิดซ้ำ เป็นรายได้                    6 เปิดใบสอบเทียบต่อพร้อมกันได้ใบเดียว
   7 ลบใบร่างที่มีอะไหล่ / งานส่งไม่ได้
   ข้อมูลทดสอบ : ใบซ่อมเรื่อง "ทดสอบแก้ซ่อม …" ผู้ใช้ "ทดสอบแก้ซ่อม …" ลบทิ้งตอนจบ (คืนค่าตั้งค่างานซ่อมเดิม)
   รัน : npm run test:repair-edit     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const fs = require('fs');
const path = require('path');
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const TAG = 'ทดสอบแก้ซ่อม';
const SN = 'ZZRE-' + Date.now().toString(36).toUpperCase();
const PHOTO_DIR = path.join(__dirname, '..', 'data', 'repair-photos');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const STAFF = ['STAFF', TAG + ' เจ้าหน้าที่'], GM = ['GM', TAG + ' ผู้จัดการ'];
const T1 = ['TECH', TAG + ' ช่าง'], T2 = ['TECH', TAG + ' ช่าง 2'];
const hdr = u => ({ 'X-User': encodeURIComponent(u[1]), 'X-Roles': u[0] });
async function get(p, u = GM) {
  const r = await fetch(BASE + p, { headers: hdr(u) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(p, body, u = STAFF) {
  const r = await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...hdr(u) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const today = iso(new Date());

(async () => {
  const p = await pool();
  const made = [];
  let setting0 = null;
  const q = (text, no) => p.request().input('No', sql.NVarChar(30), no).query(text);
  const job = async no => (await get('repair/job?no=' + encodeURIComponent(no))).body;
  const hist = async (no, action) => (await q(`SELECT * FROM dbo.Qt_RepairEditHist WHERE QNNo = @No AND Action = '${action}' ORDER BY HistId`, no)).recordset;
  const files = no => (fs.existsSync(PHOTO_DIR) ? fs.readdirSync(PHOTO_DIR) : []).filter(f => f.startsWith(no.replace(/[^\w.-]/g, '_') + '-'));
  try {
    setting0 = (await p.request().query('SELECT * FROM dbo.Qt_RepairSetting WHERE Id = 1')).recordset[0];
    const cust = (await p.request().query('SELECT TOP 1 CustomerNo, AccountName FROM dbo.Cus_Party WHERE IsActive = 1 ORDER BY CustomerNo')).recordset[0];
    const sup = (await p.request().query('SELECT TOP 1 SupplierCode FROM dbo.Pd_Supplier WHERE Active = 1 ORDER BY SupplierCode')).recordset[0].SupplierCode;
    const open = async () => {
      const r = await post('quotation/save', { custId: cust.CustomerNo, custName: cust.AccountName, type: 'Repair', subject: TAG + ' ' + SN, amount: 10000, sale: GM[1], st: 'DRAFT' }, GM);
      if (r.body.no) made.push(r.body.no);
      return r.body.no;
    };
    const J = await open(), K = await open();
    ok(J && K, 'เปิดใบซ่อมทดสอบ 2 ใบ', made);
    await get('repair/settings', T1); await get('repair/settings', T2);   // สร้างผู้ใช้ช่างทั้งสองคน

    console.log('1 ช่างบันทึกได้เฉพาะงานตัวเอง');
    const recv = { no: J, stage: 'RECV', serial: SN, model: 'Fluke 87V', sender: 'ผู้ส่ง', symptom: 'เปิดไม่ติด' };
    let r = await post('repair/stage', { ...recv, tech: T2[1] }, T1);
    ok(r.status === 403, 'ช่างตั้งชื่อช่างเป็นคนอื่นไม่ได้', r);
    r = await post('repair/stage', { ...recv, tech: T1[1] }, T1);
    ok(r.status === 200, 'ช่างรับงานที่ยังไม่มีช่างเป็นของตัวเองได้', r.body);
    r = await post('repair/stage', { no: J, stage: 'CHECK' }, T2);
    ok(r.status === 403, 'ช่างอีกคนบันทึกขั้นงานของคนอื่นไม่ได้', r);
    r = await post('repair/part', { no: J, desc: 'ฟิวส์', qty: 1, unit: 100 }, T2);
    ok(r.status === 403, 'ช่างอีกคนเพิ่มอะไหล่ใบของคนอื่นไม่ได้', r);
    r = await post('repair/hours', { no: J, hours: 1 }, T2);
    ok(r.status === 403, 'ช่างอีกคนบันทึกชั่วโมงใบของคนอื่นไม่ได้', r);
    r = await post('repair/photo', { no: J, kind: 'photo', data: PNG }, T2);
    ok(r.status === 403 && files(J).length === 0, 'ช่างอีกคนแนบรูปใบของคนอื่นไม่ได้ (ไม่มีไฟล์ค้าง)', r);
    r = await post('repair/stage', { no: J, stage: 'CHECK' }, T1);
    ok(r.status === 200, 'ช่างเจ้าของงานเดินขั้นต่อได้', r.body);
    r = await post('repair/stage', { no: 'ZZ-NOJOB', stage: 'RECV' }, STAFF);
    ok(r.status === 400, 'ใบที่ไม่มีอยู่ตอบ 400', r);

    console.log('2 รูป ประวัติข้อมูลเครื่อง ชั่วโมง');
    r = await post('repair/photo', { no: K, kind: 'photo', data: PNG });
    ok(r.status === 400 && files(K).length === 0, 'ยังไม่รับเครื่องแนบรูปไม่ได้ และไม่มีไฟล์ค้าง', r);
    const f1 = (await post('repair/photo', { no: J, kind: 'photo', data: PNG })).body.file;
    const f2 = (await post('repair/photo', { no: J, kind: 'photo', data: PNG })).body.file;
    let h = await hist(J, 'PHOTO');
    ok(f1 && f2 && f1 !== f2 && files(J).includes(f1) && files(J).includes(f2), 'รูปใหม่ไม่ทับไฟล์เดิม', { f1, f2 });
    ok(h.length === 1 && JSON.parse(h[0].OldJson).File === f1 && (await job(J)).photo === f2, 'เก็บชื่อรูปเดิมในประวัติ', h);
    r = await get('repair/photo?no=' + encodeURIComponent(J));
    ok(r.status === 200, 'เปิดรูปล่าสุดได้', r.status);
    r = await post('repair/stage', { no: J, stage: 'CHECK', serial: SN + 'X', model: 'Fluke 87V', note: 'S/N ผิด' });
    h = await hist(J, 'DEVICE');
    ok(r.status === 200 && h.length === 1 && JSON.parse(h[0].OldJson).SerialNo === SN && h[0].Reason === 'S/N ผิด', 'แก้ S/N เก็บค่าเดิมพร้อมเหตุผล', h);
    r = await post('repair/stage', { no: J, stage: 'CHECK', symptom: 'เปิดไม่ติด จอดับ', sender: 'ผู้ส่ง' });
    ok(r.status === 200 && (await hist(J, 'INTAKE')).length === 1, 'แก้ข้อมูลรับเครื่องเก็บค่าเดิม');
    r = await post('repair/stage', { no: J, stage: 'CHECK', serial: SN + 'X', model: 'Fluke 87V' });
    ok(r.status === 200 && (await hist(J, 'DEVICE')).length === 1, 'บันทึกค่าเดิมซ้ำไม่เกิดประวัติ');
    await post('repair/hours', { no: J, hours: 2 });
    r = await post('repair/hours', { no: J, hours: 3, reason: 'ลืมรวมเวลาทดสอบ' });
    h = await hist(J, 'HOURS');
    ok(r.status === 200 && h.length === 1 && JSON.parse(h[0].OldJson).LaborHours === 2 && h[0].Reason === 'ลืมรวมเวลาทดสอบ', 'แก้ชั่วโมงช่างเก็บค่าเดิม', h);

    console.log('3 ผลตรวจเช็คและราคา');
    const partId = (await post('repair/part', { no: J, desc: 'ฟิวส์', qty: 1, unit: 100 })).body.id;
    r = await post('repair/assess', { no: J, kind: 'REPAIR', labor: 900, found: 'ฟิวส์ขาด' });
    let jj = await job(J);
    h = await hist(J, 'PRICE');
    ok(r.status === 200 && jj.amount === 1000 && jj.shop === 'QUOTE', 'ผลตรวจเช็คใบร่าง : ราคา 1,000 รออนุมัติ', { st: r.status, amount: jj.amount, shop: jj.shop });
    ok(h.length === 1 && JSON.parse(h[0].OldJson).QuoPrice === 10000, 'ราคาเดิมเก็บในประวัติ', h);
    await q(`UPDATE dbo.Qt_Quotation SET QStatus = 'WAIT_PO', SubmitDate = CAST(GETDATE() AS DATE) WHERE QNNo = @No`, J);
    await post('repair/stage', { no: J, stage: 'CHECK', note: 'ตรวจใหม่' });
    r = await post('repair/assess', { no: J, kind: 'REPAIR', labor: 1900 });
    ok(r.status === 400 && /Revision/.test(r.body.error || '') && (await job(J)).amount === 1000, 'ส่งลูกค้าแล้ว แก้ราคาจากผลตรวจไม่ได้จนกว่าจะออก Revision', r.body);
    r = await post('repair/stage', { no: J, stage: 'QUOTE', warranty: 'F' });
    ok(r.status === 200 && (await job(J)).amount === 1000 && (await hist(J, 'PRICE')).length === 1, 'ซ่อมฟรีไม่ลดราคาใบที่ส่งลูกค้าแล้ว', r.body);
    r = await post('repair/stage', { no: K, stage: 'RECV', tech: T1[1], serial: SN + 'K', sender: 'ผู้ส่ง', symptom: 'เสีย' });
    await post('repair/stage', { no: K, stage: 'CHECK' });
    r = await post('repair/stage', { no: K, stage: 'QUOTE', warranty: 'F' });
    jj = await job(K);
    ok(r.status === 200 && jj.amount === 0 && (await hist(K, 'PRICE')).length === 1, 'ซ่อมฟรีใบร่าง : ราคา 0 และเก็บราคาเดิม', jj.amount);

    console.log('4 ยกเลิกงานส่งผู้รับเหมา');
    await q(`UPDATE dbo.Qt_Quotation SET QStatus = 'PO_RECEIVED' WHERE QNNo = @No`, J);
    r = await post('repair/stage', { no: J, stage: 'FIX' });
    ok(r.status === 200, 'ได้ PO แล้วเริ่มซ่อม', r.body);
    r = await post('repair/send', { no: J, supplier: sup, cost: 500 }, T2);
    ok(r.status === 403, 'ช่างอีกคนส่งผู้รับเหมาใบของคนอื่นไม่ได้', r);
    const s1 = (await post('repair/send', { no: J, supplier: sup, cost: 500 })).body.id;
    const po1 = (await q('SELECT PoNo FROM dbo.Qt_RepairSend WHERE SendId = ' + Number(s1), J)).recordset[0].PoNo;
    r = await post('repair/send-cancel', { id: s1 });
    ok(r.status === 400, 'ยกเลิกงานส่งต้องใส่เหตุผล', r.body);
    r = await post('repair/send-cancel', { id: s1, reason: 'ส่งผิดเจ้า' }, T2);
    ok(r.status === 403, 'ช่างอีกคนยกเลิกงานส่งใบของคนอื่นไม่ได้', r);
    r = await post('repair/send-cancel', { id: s1, reason: 'ส่งผิดเจ้า' });
    const sRow = (await q('SELECT s.Status, h.Status AS PoSt, h.CancelReason FROM dbo.Qt_RepairSend s JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = s.PoNo WHERE s.SendId = ' + Number(s1), J)).recordset[0];
    jj = await job(J);
    ok(r.status === 200 && sRow.Status === 'CANCEL' && sRow.PoSt === 'CANCEL' && /ส่งผิดเจ้า/.test(sRow.CancelReason), 'ยกเลิกงานส่ง : ใบสั่งร่างยกเลิกด้วย', sRow);
    ok(jj.shop === 'FIX' && !jj.openSend && jj.sendCost === 0, 'ขั้นงานกลับเป็นกำลังซ่อม งานที่ยกเลิกไม่นับต้นทุน', { shop: jj.shop, open: jj.openSend, cost: jj.sendCost });
    ok((await hist(J, 'CANCEL')).length === 1, 'เก็บข้อมูลงานส่งเดิมในประวัติ');
    r = await post('repair/send-status', { id: s1, status: 'BACK' });
    ok(r.status === 400, 'งานส่งที่ยกเลิกแล้วแก้สถานะไม่ได้', r.body);
    r = await post('repair/send-cancel', { id: s1, reason: 'ซ้ำ' });
    ok(r.status === 400, 'ยกเลิกซ้ำไม่ได้', r.body);
    r = await post('repair/send-status', { id: s1, status: 'CANCEL' });
    ok(r.status === 400, 'ตั้งสถานะ CANCEL ตรง ๆ ไม่ได้ ต้องใช้ปุ่มยกเลิก', r.body);
    r = await post('repair/send', { no: J, supplier: sup, cost: 700 });
    const s2 = r.body.id;
    ok(r.status === 200 && s2, 'ส่งใหม่ได้หลังยกเลิกงานเดิม', r.body);
    const po2 = (await q('SELECT PoNo FROM dbo.Qt_RepairSend WHERE SendId = ' + Number(s2), J)).recordset[0].PoNo;
    await p.request().input('Po', sql.VarChar(20), po2).query(`UPDATE dbo.Pd_PurchaseOrder SET Status = 'SENT' WHERE VendorPONo = @Po`);
    r = await post('repair/send-cancel', { id: s2, reason: 'ทดสอบ' });
    ok(r.status === 400 && /จัดซื้อ/.test(r.body.error || ''), 'ใบสั่งส่งผู้ขายแล้ว ยกเลิกงานส่งไม่ได้', r.body);
    await p.request().input('Po', sql.VarChar(20), po2).query(`UPDATE dbo.Pd_PurchaseOrder SET Status = 'DRAFT' WHERE VendorPONo = @Po`);
    const sends = (await get('repair/sends')).body.rows.filter(x => x.no === J);
    ok(sends.length === 2 && sends.some(x => x.id === s1 && x.st === 'CANCEL'), 'รายการงานส่งแสดงงานที่ยกเลิก', sends);
    r = await post('repair/send-status', { id: s2, status: 'BACK' });
    ok(r.status === 200 && (await job(J)).shop === 'FIX', 'รับคืนแล้วกลับเป็นกำลังซ่อม', r.body);
    r = await post('repair/send-cancel', { id: s2, reason: 'ทดสอบ' });
    ok(r.status === 400, 'รับคืนแล้วยกเลิกไม่ได้', r.body);
    r = await post('repair/send-status', { id: s2, status: 'BACK', cost: 800, note: 'ใบแจ้งหนี้จริง' });
    h = await hist(J, 'COST');
    ok(r.status === 200 && h.length === 1 && JSON.parse(h[0].OldJson).Cost === 700, 'แก้ค่าซ่อมหลังรับคืนเก็บค่าเดิม', h);
    const sc = (await p.request().input('S', sql.VarChar(10), sup).query(`
      SELECT v = (SELECT RepairSends FROM dbo.v_Pd_SupplierScore WHERE SupplierCode = @S),
             n = (SELECT COUNT(*) FROM dbo.Qt_RepairSend WHERE SupplierCode = @S AND SentDate IS NOT NULL AND Status <> 'CANCEL')`)).recordset[0];
    ok(sc.v === sc.n, 'สถิติผู้รับเหมาไม่นับงานที่ยกเลิก', sc);
    await q(`UPDATE dbo.Qt_Quotation SET QStatus = 'INVOICED' WHERE QNNo = @No`, J);
    r = await post('repair/send-status', { id: s2, status: 'BACK', cost: 900 });
    ok(r.status === 400, 'ออก Invoice แล้วแก้ค่าซ่อมผู้รับเหมาไม่ได้', r.body);
    r = await post('repair/send-status', { id: s2, status: 'BACK', cost: 800 });
    ok(r.status === 200, 'ค่าเดิมไม่เปลี่ยนบันทึกได้', r.body);
    await q(`UPDATE dbo.Qt_Quotation SET QStatus = 'PO_RECEIVED' WHERE QNNo = @No`, J);

    console.log('5 ตั้งค่างานซ่อมและค่าฝากเครื่อง');
    const limits = (await get('repair/settings')).body.limits;
    const body = { ...limits, storageFee: 100, reason: TAG };
    r = await post('repair/settings', body, STAFF);
    ok(r.status === 403, 'เจ้าหน้าที่แก้ตั้งค่างานซ่อมไม่ได้', r);
    r = await post('repair/settings', { ...body, RECV: -1 }, GM);
    ok(r.status === 400, 'เกณฑ์วันติดลบไม่ได้', r.body);
    r = await post('repair/settings', { ...body, laborRate: '' }, GM);
    ok(r.status === 400, 'ต้องกรอกค่าแรง', r.body);
    r = await post('repair/settings', body, GM);
    const sh = (await p.request().query(`SELECT TOP 1 * FROM dbo.Qt_RepairEditHist WHERE Tbl = 'SETTING' ORDER BY HistId DESC`)).recordset[0];
    ok(r.status === 200 && r.body.limits.storageFee === 100 && sh && sh.ChangedBy === GM[1], 'ผู้จัดการตั้งค่าฝาก 100 บาท เก็บค่าเดิม', r.body);
    r = await post('repair/storage', { no: J });
    ok(r.status === 400, 'ยังไม่ซ่อมเสร็จคิดค่าฝากไม่ได้', r.body);
    await post('repair/stage', { no: J, stage: 'DONE' });
    await q('UPDATE dbo.Qt_RepairStage SET StageSince = DATEADD(DAY, -65, SYSDATETIME()) WHERE QNNo = @No', J);
    r = await post('repair/storage', { no: J });
    jj = await job(J);
    ok(r.status === 200 && jj.storageMonths === 2 && jj.storageCharge === 200, 'ค้าง 65 วัน : ค่าฝาก 2 รอบ 200 บาท', { m: jj.storageMonths, c: jj.storageCharge });
    ok(Math.abs(jj.actualGP - (jj.amount + 200 - jj.actualCost)) < 0.01, 'กำไรจริงรวมค่าฝากเป็นรายได้ ไม่ใช่ต้นทุน', { gp: jj.actualGP, amt: jj.amount, cost: jj.actualCost });
    r = await post('repair/storage', { no: J });
    ok(r.status === 400 && (await job(J)).storageCharge === 200, 'กดซ้ำไม่คิดค่าฝากซ้ำ', r.body);
    await q('UPDATE dbo.Qt_RepairStage SET StageSince = DATEADD(DAY, -95, SYSDATETIME()) WHERE QNNo = @No', J);
    r = await post('repair/storage', { no: J });
    jj = await job(J);
    ok(r.status === 200 && jj.storageMonths === 3 && jj.storageCharge === 300 && (await hist(J, 'STORAGE')).length === 2, 'ครบรอบถัดไปคิดเพิ่มเฉพาะรอบใหม่', { m: jj.storageMonths, c: jj.storageCharge });

    console.log('5b ค่าฝากรอเรียกเก็บ (หน้าบัญชี)');
    const ACC = ['ACCOUNT', TAG + ' บัญชี'];
    const sb = async () => ((await get('account/storage-bill', ACC)).body.rows || []).find(x => x.qn === J);
    let row = await sb();
    ok(row && row.status === 'HOLD' && row.amount === 300, 'ยังไม่ส่งคืน : อยู่ในรายการเป็น รอส่งคืน 300 บาท', row);
    r = await get('account/storage-bill', STAFF);
    ok(r.status === 403, 'เจ้าหน้าที่ดูหน้าค่าฝากรอเรียกเก็บไม่ได้ (บัญชี / ผู้จัดการ)', r.status);
    await q(`UPDATE dbo.Qt_RepairStage SET Stage = 'BACK', BackDate = CAST(GETDATE() AS DATE) WHERE QNNo = @No`, J);
    row = await sb();
    ok(row && row.status === 'DUE', 'ส่งคืนแล้ว : ต้องเรียกเก็บ', row);
    await p.request().query('EXEC dbo.sp_Sys_RefreshNotify');
    const nt = (await p.request().input('No', sql.NVarChar(80), J).query(`SELECT n = COUNT(*) FROM dbo.Sys_Notify n JOIN dbo.Sys_User u ON u.LoginName = n.LoginName
      WHERE n.Kind = 'STORAGE_BILL' AND n.DocRef = @No AND u.DisplayName = N'${ACC[1]}'`)).recordset[0].n;
    ok(nt === 1, 'แจ้งเตือนบัญชีให้เรียกเก็บค่าฝาก', nt);
    r = await post('account/storage-bill', { qn: J, invoice: 'IVZZ-' + SN }, ACC);
    row = await sb();
    ok(r.status === 200 && row.status === 'BILLED' && row.billedInv === 'IVZZ-' + SN && row.billedBy === ACC[1], 'บัญชีบันทึกเลขใบแจ้งหนี้ค่าฝาก', { r: r.body, row });
    ok((await job(J)).storageBilledInv === 'IVZZ-' + SN, 'หน้างานซ่อมเห็นเลขใบแจ้งหนี้ค่าฝาก');
    await q(`UPDATE dbo.Qt_RepairStage SET Stage = 'DONE', StageSince = DATEADD(DAY, -130, SYSDATETIME()) WHERE QNNo = @No`, J);
    r = await post('repair/storage', { no: J });
    ok(r.status === 400 && (await job(J)).storageCharge === 300, 'บันทึกเลขแล้วคิดค่าฝากเพิ่มไม่ได้', r.body);
    r = await post('account/storage-bill', { qn: J, invoice: 'IVZZ-OTHER' }, ACC);
    ok(r.status === 400, 'บัญชีเปลี่ยนเลขที่บันทึกแล้วไม่ได้', r.body);
    r = await post('account/storage-bill', { qn: J, invoice: '' }, GM);
    ok(r.status === 400, 'ผู้จัดการล้างเลขต้องมีเหตุผล', r.body);
    r = await post('account/storage-bill', { qn: J, invoice: '', reason: 'ใส่ผิดใบ' }, GM);
    row = await sb();
    ok(r.status === 200 && !row.billedInv && (await hist(J, 'STORBILL')).length === 1, 'ผู้จัดการล้างเลขพร้อมเหตุผล เก็บค่าเดิม', { r: r.body, row });
    await q(`UPDATE dbo.Qt_RepairStage SET StageSince = DATEADD(DAY, -95, SYSDATETIME()) WHERE QNNo = @No`, J);

    console.log('6 เปิดใบสอบเทียบต่อ');
    const [c1, c2] = await Promise.all([post('repair/cal-quote', { no: J }), post('repair/cal-quote', { no: J })]);
    [c1, c2].forEach(x => { if (x.body.no && !made.includes(x.body.no)) made.push(x.body.no); });
    const calN = (await p.request().input('S', sql.NVarChar(255), 'สอบเทียบต่อจากซ่อม ' + J).query('SELECT n = COUNT(*) FROM dbo.Qt_Quotation WHERE Subject = @S')).recordset[0].n;
    ok(c1.status === 200 && c2.status === 200 && c1.body.no === c2.body.no && calN === 1, 'กดพร้อมกันสองครั้งได้ใบสอบเทียบใบเดียว', { c1: c1.body, c2: c2.body, calN });
    r = await post('repair/cal-quote', { no: J }, T2);
    ok(r.status === 403, 'ช่างอีกคนเปิดใบสอบเทียบจากใบของคนอื่นไม่ได้', r);

    console.log('7 ลบใบร่าง');
    await q(`UPDATE dbo.Qt_Quotation SET QStatus = 'DRAFT', SubmitDate = NULL WHERE QNNo = @No`, J);
    let err = await q('EXEC dbo.sp_Qt_DeleteDraft @QNNo = @No', J).then(() => null, e => e.message);
    ok(/อะไหล่/.test(err || ''), 'มีอะไหล่ที่ยังไม่ยกเลิก ลบใบร่างไม่ได้', err);
    r = await post('repair/part-delete', { id: partId, reason: 'ทดสอบ' });
    err = await q('EXEC dbo.sp_Qt_DeleteDraft @QNNo = @No', J).then(() => null, e => e.message);
    ok(r.status === 200 && /ผู้รับเหมา/.test(err || ''), 'มีงานส่งผู้รับเหมา ลบใบร่างไม่ได้', err);
    await q(`UPDATE dbo.Qt_Quotation SET QStatus = 'DRAFT', SubmitDate = NULL WHERE QNNo = @No`, K);
    err = await q('EXEC dbo.sp_Qt_DeleteDraft @QNNo = @No', K).then(() => null, e => e.message);
    const left = (await q('SELECT n = (SELECT COUNT(*) FROM dbo.Qt_RepairStage WHERE QNNo = @No) + (SELECT COUNT(*) FROM dbo.Qt_RepairEditHist WHERE QNNo = @No)', K)).recordset[0].n;
    ok(err === null && left === 0, 'ใบร่างที่ไม่มีอะไหล่ / งานส่ง ลบได้พร้อมประวัติ', { err, left });

    console.log('8 สิทธิ์อ่านและหน้าจอ');
    r = await get('repair/costs?no=' + encodeURIComponent(J), STAFF);
    ok(r.status === 200 && r.body.hist.length >= 6 && r.body.sends.length === 2, 'ต้นทุนแสดงประวัติการแก้และงานส่งที่ยกเลิก', r.body.hist && r.body.hist.length);
    void po1;
  } catch (e) { fail++; console.log('ERROR', e); }
  finally {
    for (const no of made) {
      for (const f of files(no)) fs.unlinkSync(path.join(PHOTO_DIR, f));
      await q(`
        DECLARE @po TABLE (PoNo VARCHAR(20));
        INSERT @po SELECT PoNo FROM dbo.Qt_RepairSend WHERE QNNo = @No AND PoNo IS NOT NULL;
        DELETE dbo.Qt_RepairSend WHERE QNNo = @No;
        DELETE dbo.Qt_RepairPart WHERE QNNo = @No;
        DELETE l FROM dbo.Pd_PurchaseOrderLine l JOIN @po x ON x.PoNo = l.VendorPONo
        JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = l.VendorPONo WHERE h.Remark = N'ค่าซ่อมผู้รับเหมา ' + @No;
        DELETE h FROM dbo.Pd_PurchaseOrder h JOIN @po x ON x.PoNo = h.VendorPONo WHERE h.Remark = N'ค่าซ่อมผู้รับเหมา ' + @No;
        DELETE dbo.Crm_Activity WHERE Subject LIKE N'ซ่อม% ' + @No;
        DELETE dbo.Sys_Notify WHERE Kind = 'STORAGE_BILL' AND DocRef = @No;
        UPDATE dbo.Qt_Quotation SET QStatus = 'DRAFT', SubmitDate = NULL WHERE QNNo = @No;
        IF EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @No) EXEC dbo.sp_Qt_DeleteDraft @QNNo = @No;`, no)
        .catch(e => console.log('ลบใบทดสอบไม่ได้', no, e.message));
    }
    if (setting0) {
      await p.request().input('L', sql.Decimal(18, 2), setting0.LaborRate).input('F', sql.Decimal(18, 2), setting0.StorageFee)
        .input('R', sql.Int, setting0.RecvDays).input('C', sql.Int, setting0.CheckDays).input('Q', sql.Int, setting0.QuoteDays)
        .input('X', sql.Int, setting0.FixDays).input('P', sql.Int, setting0.PartDays).input('D', sql.Int, setting0.DoneDays)
        .input('B', sql.Int, setting0.BillDays).input('W', sql.Int, setting0.WarrantyDays).input('T', sql.NVarChar(100), TAG + '%')
        .query(`UPDATE dbo.Qt_RepairSetting SET LaborRate = @L, StorageFee = @F, RecvDays = @R, CheckDays = @C, QuoteDays = @Q, FixDays = @X,
                  PartDays = @P, DoneDays = @D, BillDays = @B, WarrantyDays = @W WHERE Id = 1;
                DELETE dbo.Qt_RepairEditHist WHERE Tbl = 'SETTING' AND ChangedBy LIKE @T;`)
        .catch(e => console.log('คืนค่าตั้งค่าไม่ได้', e.message));
    }
    /* ช่างทดสอบต้องไม่ค้างเป็นช่างที่ใช้งานอยู่ (กติกาชื่อช่างของชุดทดสอบอื่น) */
    await p.request().query(`DELETE dbo.Sys_UserRole WHERE LoginName LIKE 'zz[_]t[_]%' AND RoleCode = 'TECH'`).catch(() => {});
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    await p.close();
    process.exitCode = fail ? 1 : 0;
  }
})();
