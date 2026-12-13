require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : กติกาแก้ใบเสนอราคา (Quotation_Lock.sql + quotation.js)
   1 ล็อกหัวใบ / ราคา / ต้นทุน ตามสถานะ  ใบที่ส่งแล้วแก้ผ่าน Revision  ต้นทุนแก้แยกได้
   2 ทิศทางสถานะ : เดินหน้าได้ ย้อน / เปิดใบปิด ต้องผู้จัดการ + เหตุผล  ออก Invoice แล้วเปลี่ยนไม่ได้  กลับเป็นร่างไม่ได้  (หัวใบและรายบรรทัด)
   3 ใบจากโปรแกรมเดิม : หัวใบ / รายการ / Revision ไม่ได้  ต้นทุน / สถานะได้
   4 บันทึกการติดตาม : แก้ / ยกเลิก โดยผู้บันทึกหรือผู้จัดการ  เก็บค่าเดิม
   5 ไฟล์แนบ : เอาไฟล์ผิดออก  ใบที่ได้ PO ต้องเหลือไฟล์ PO
   6 ถอนคำขออนุมัติ
   ใช้เฉพาะใบที่สร้างในการทดสอบ ("ใบจากโปรแกรมเดิม" จำลองด้วย CreatedBy = CalLAB บนใบทดสอบ) และลบทิ้งตอนจบ  เฉพาะฐาน TestKit
   รัน : npm run test:quotation-lock     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const fs = require('fs');
const path = require('path');
const { sql, pool } = require('../db');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const STORE = path.resolve(process.env.FILES_DIR || path.join(__dirname, '..', 'storage'));
const TAG = 'ทดสอบล็อกใบเสนอราคา';
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const enc = encodeURIComponent;
/* ผู้ใช้ : GM = ผู้จัดการ  ADMIN = บันทึกได้ เห็นทุกใบ แต่ไม่ใช่ผู้จัดการ */
const MGR = ['ผู้จัดการทดสอบล็อก', 'GM'], A1 = ['ผู้ดูแลทดสอบล็อก', 'ADMIN'], A2 = ['ผู้ดูแลอีกคนทดสอบล็อก', 'ADMIN'];
async function call(p, body, who = MGR) {
  if (body?.no && !('version' in body) && /^\/api\/quotation\/(save|doc|cost)$/.test(p)) {
    body = { ...body, version: (await call('/api/quotation/doc?no=' + enc(body.no), undefined, who)).body.version };
  }
  const h = { 'X-User': enc(who[0] + ' ' + who[1]), 'X-Roles': who[1] };
  const r = await fetch(BASE + p, body === undefined ? { headers: h } :
    { method: 'POST', headers: Object.assign(h, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function upload(no, who = MGR) {
  const r = await fetch(`${BASE}/api/quotation/file?no=${enc(no)}&kind=PO&name=po-${Date.now()}.pdf`, { method: 'POST',
    headers: { 'X-User': enc(who[0] + ' ' + who[1]), 'X-Roles': who[1], 'Content-Type': 'application/octet-stream' }, body: Buffer.from('%PDF-1.4\n%' + TAG + '\n%%EOF\n') });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const err = (r, re) => r.status === 400 && re.test(r.body.error || '');

(async () => {
  const p = await pool();
  const guard = (await p.request().query("SELECT DB = DB_NAME(), Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!guard.Kit) { console.error(`ฐาน ${guard.DB} ไม่ได้สร้างจาก TestKit : ไม่ทดสอบ (การทดสอบเขียนข้อมูล)`); process.exit(2); }
  const oldQN = new Set((await p.request().query('SELECT QNNo FROM dbo.Qt_Quotation')).recordset.map(r => r.QNNo));
  const Q = no => p.request().input('N', sql.NVarChar(30), no);
  const row = async no => (await Q(no).query('SELECT QStatus, QuoPrice, Revision, POFile, Remarks FROM dbo.Qt_Quotation WHERE QNNo = @N')).recordset[0];
  const lock = async no => (await call(`/api/quotation/doc?no=${enc(no)}`)).body.lock;
  try {
    const cid = (await p.request().query(`SELECT TOP 1 CustomerNo FROM dbo.Cus_Party WHERE IsActive = 1 AND PartyType = 'USER'
      AND CustomerStatus = 'ACTIVE' AND CreditLimit IS NULL ORDER BY CustomerNo DESC`)).recordset[0].CustomerNo;
    const base = { custId: cid, custName: TAG, amount: 1000, type: 'Product', subject: 'Product', st: 'DRAFT', inq: '2026-12-01' };
    const NEW = Object.assign({}, base);
    const save = (no, f, who) => call('/api/quotation/save', Object.assign({}, base, { no }, f), who);   /* แก้ใบ qa : ส่งค่าเดิมทุกช่องเหมือนหน้า List */
    const create = f => call('/api/quotation/save', Object.assign({}, NEW, f));

    console.log('1 ล็อกหัวใบ ราคา และต้นทุนตามสถานะ');
    let r = await create({});
    const qa = r.body.no;
    base.sale = (await Q(qa).query('SELECT ControlBy FROM dbo.Qt_Quotation WHERE QNNo = @N')).recordset[0].ControlBy;   /* sp_Qt_Save เติมจากลูกค้า */
    ok(r.status === 200 && qa, 'สร้างใบร่าง', r.body);
    ok(await lock(qa) === '', 'ใบร่างไม่ล็อก');
    r = await save(qa, { amount: 1200 });
    ok(r.status === 200 && Number((await row(qa)).QuoPrice) === 1200, 'ใบร่างแก้ยอดได้', r.body);
    base.amount = 1200;
    r = await call('/api/quotation/status', { no: qa, st: 'WAIT' });
    ok(r.status === 200 && (await row(qa)).QStatus === 'WAIT_PO', 'ส่งลูกค้า (เดินหน้า) ได้', r.body);
    base.sub = (await Q(qa).query(`SELECT S = CONVERT(CHAR(10), SubmitDate, 23), D = CONVERT(CHAR(10), DueDate, 23) FROM dbo.Qt_Quotation WHERE QNNo = @N`)).recordset[0].S;
    base.due = (await Q(qa).query(`SELECT D = CONVERT(CHAR(10), DueDate, 23) FROM dbo.Qt_Quotation WHERE QNNo = @N`)).recordset[0].D;
    base.st = 'WAIT';
    ok(await lock(qa) === 'REV', 'ใบที่ส่งแล้ว ล็อกแบบต้องออก Revision');
    const data = await call('/api/quotation/data');
    const dq = (data.body.q || []).find(x => x[0] === qa);
    ok(dq && dq[32] === 'REV', 'หน้า List ได้ค่า lock ในแถว (ช่องที่ 32)', dq && dq.slice(28));
    r = await save(qa, { amount: 5000 });
    ok(err(r, /Revision/) && Number((await row(qa)).QuoPrice) === 1200, 'ใบที่ส่งแล้ว แก้ยอดจากหน้า List ไม่ได้', r.body);
    r = await save(qa, { remark: TAG + ' หมายเหตุ' });
    ok(r.status === 200 && (await row(qa)).Remarks === TAG + ' หมายเหตุ', 'ใบที่ส่งแล้ว แก้หมายเหตุ / ผู้ติดต่อได้', r.body);
    r = await call('/api/quotation/doc', { no: qa, h: { cid, cust: TAG, quoteBy: 'x' }, lines: [{ desc: TAG, qty: 1, up: 1 }] });
    ok(err(r, /Revision/), 'ใบที่ส่งแล้ว บันทึกหน้าเขียนใบไม่ได้', r.body);
    r = await call('/api/quotation/cost', { no: qa, cost: { pCost: 300, pRemark: TAG } });
    const cost = (await Q(qa).query('SELECT ProdCost FROM dbo.Qt_CostDetail WHERE QNNo = @N')).recordset[0];
    ok(r.status === 200 && cost && Number(cost.ProdCost) === 300, 'ใบที่ส่งแล้ว แก้ต้นทุนแยกได้', r.body);
    const costNote = (await Q(qa).query(`SELECT n = COUNT(*) FROM dbo.Qt_StatusHist WHERE QNNo = @N AND Note LIKE N'แก้ต้นทุน%'`)).recordset[0].n;
    ok(costNote === 1, 'แก้ต้นทุนมีบันทึกในประวัติ', costNote);
    r = await call('/api/quotation/revision', { no: qa });
    ok(r.status === 200 && (await row(qa)).Revision === 1 && await lock(qa) === '', 'ออก Revision แล้วแก้ได้อีกครั้ง', r.body);
    r = await save(qa, { amount: 1100 });
    ok(r.status === 200 && Number((await row(qa)).QuoPrice) === 1100, 'ฉบับ Revision ที่ยังไม่ส่ง แก้ยอดได้', r.body);
    base.amount = 1100;

    console.log('2 ทิศทางสถานะของหัวใบ');
    r = await call('/api/quotation/status', { no: qa, st: 'DRAFT' });
    ok(err(r, /กลับเป็นร่างไม่ได้/), 'ใบที่ส่งแล้วกลับเป็นร่างไม่ได้', r.body);
    r = await save(qa, { st: 'DRAFT' });
    ok(err(r, /กลับเป็นร่างไม่ได้/), 'หน้า List เลือกกลับเป็นร่างไม่ได้', r.body);
    ok((await upload(qa)).status === 200, 'แนบไฟล์ PO');
    r = await call('/api/quotation/status', { no: qa, st: 'PO', po: 'PO-LOCK', poDate: '2026-12-02', order: 1100 });
    ok(r.status === 200 && (await row(qa)).QStatus === 'PO_RECEIVED', 'ได้ PO (เดินหน้า)', r.body);
    base.st = 'PO'; base.po = 'PO-LOCK'; base.poDate = '2026-12-02';
    ok(await lock(qa) === 'STATUS', 'ได้ PO แล้ว ล็อกตามสถานะ');
    r = await call('/api/quotation/cost', { no: qa, cost: { pCost: 999 } });
    ok(err(r, /แก้หัวใบ ราคา และต้นทุนไม่ได้/), 'ได้ PO แล้ว แก้ต้นทุนไม่ได้', r.body);
    r = await call('/api/quotation/revision', { no: qa });
    ok(r.status === 400 && (await row(qa)).Revision === 1, 'ได้ PO แล้ว ออก Revision ไม่ได้', r.body);
    r = await save(qa, { custName: TAG + ' เปลี่ยนชื่อ' });
    ok(err(r, /แก้หัวใบ ราคา/), 'ได้ PO แล้ว เปลี่ยนลูกค้าไม่ได้', r.body);
    r = await call('/api/quotation/status', { no: qa, st: 'WAIT' }, A1);
    ok(err(r, /ผู้จัดการ/), 'ไม่ใช่ผู้จัดการ ย้อนสถานะไม่ได้', r.body);
    r = await call('/api/quotation/status', { no: qa, st: 'WAIT' });
    ok(err(r, /ระบุเหตุผล/), 'ผู้จัดการย้อนสถานะต้องมีเหตุผล', r.body);
    r = await call('/api/quotation/status', { no: qa, st: 'WAIT', reopenReason: 'ลูกค้าส่ง PO ผิดใบ' });
    const back = (await Q(qa).query(`SELECT TOP 1 Note FROM dbo.Qt_StatusHist WHERE QNNo = @N AND ToStatus = 'WAIT_PO' ORDER BY HistID DESC`)).recordset[0];
    ok(r.status === 200 && (await row(qa)).QStatus === 'WAIT_PO' && /ย้อนสถานะ: ลูกค้าส่ง PO ผิดใบ/.test(back && back.Note), 'ผู้จัดการย้อนสถานะพร้อมเหตุผล เก็บในประวัติ', { r: r.body, back });
    r = await call('/api/quotation/status', { no: qa, st: 'PO', po: 'PO-LOCK', poDate: '2026-12-02', order: 1100 });
    ok(r.status === 200, 'กลับไปได้ PO อีกครั้ง', r.body);
    r = await call('/api/quotation/status', { no: qa, st: 'CANCEL' }, A1);
    ok(r.status === 200 && (await row(qa)).QStatus === 'CANCELLED', 'ปิดเป็นยกเลิกก่อนออก Invoice ได้', r.body);
    r = await call('/api/quotation/status', { no: qa, st: 'PO', po: 'PO-LOCK', poDate: '2026-12-02', order: 1100 }, A1);
    ok(err(r, /ผู้จัดการ/), 'เปิดใบที่ยกเลิกแล้ว ต้องผู้จัดการ', r.body);
    r = await call('/api/quotation/status', { no: qa, st: 'PO', po: 'PO-LOCK', poDate: '2026-12-02', order: 1100, reopenReason: 'ยกเลิกผิดใบ' });
    ok(r.status === 200 && (await row(qa)).QStatus === 'PO_RECEIVED', 'ผู้จัดการเปิดใบที่ยกเลิกพร้อมเหตุผลได้', r.body);
    r = await create({ amount: 500 });
    const qi = r.body.no;
    await Q(qi).query(`UPDATE dbo.Qt_Quotation SET QStatus = 'INVOICED' WHERE QNNo = @N`);
    r = await call('/api/quotation/status', { no: qi, st: 'CANCEL', reopenReason: 'ทดสอบ' });
    ok(err(r, /ออก Invoice แล้ว/) && (await row(qi)).QStatus === 'INVOICED', 'ใบที่ออก Invoice แล้ว ผู้จัดการก็เปลี่ยนสถานะไม่ได้', r.body);

    console.log('2b ทิศทางสถานะรายบรรทัด');
    r = await call('/api/quotation/doc', { no: null, h: { cid, cust: TAG, quoteBy: 'ผู้จัดการทดสอบล็อก', fee: 'Product', date: '2026-12-01' },
      lines: [{ desc: TAG + ' 1', qty: 1, up: 100 }, { desc: TAG + ' 2', qty: 1, up: 200 }] });
    const ql = r.body.no;
    ok(r.status === 200 && ql, 'สร้างใบ 2 บรรทัด', r.body);
    await upload(ql);
    r = await call('/api/quotation/lines', { no: ql, lines: [1], st: 'PO', po: 'PO-L1', poDate: '2026-12-02' });
    ok(r.status === 200, 'บรรทัด 1 ได้ PO', r.body);
    r = await call('/api/quotation/lines', { no: ql, lines: [1], st: 'INV', inv: 'INV-L1', invDate: '2026-12-03' });
    ok(r.status === 200, 'บรรทัด 1 ออก Invoice', r.body);
    r = await call('/api/quotation/lines', { no: ql, lines: [1], st: 'LOST', reason: 'PRICE', reopenReason: 'ทดสอบ' });
    ok(err(r, /ออก Invoice แล้ว/), 'บรรทัดที่ออก Invoice แล้วเปลี่ยนไม่ได้', r.body);
    const reason = (await p.request().query('SELECT TOP 1 ReasonCode FROM dbo.Rc_CancelReason ORDER BY ReasonCode')).recordset[0].ReasonCode;
    r = await call('/api/quotation/lines', { no: ql, lines: [2], st: 'LOST', reason }, A1);
    ok(r.status === 200, 'บรรทัด 2 ปิดเป็นไม่ได้งาน (ไม่ต้องผู้จัดการ)', r.body);
    r = await call('/api/quotation/lines', { no: ql, lines: [2], st: 'SUBMIT' }, A1);
    ok(err(r, /ผู้จัดการ/), 'เปิดบรรทัดที่ไม่ได้งานแล้ว ต้องผู้จัดการ', r.body);
    r = await call('/api/quotation/lines', { no: ql, lines: [2], st: 'SUBMIT' });
    ok(err(r, /ระบุเหตุผล/), 'ผู้จัดการเปิดบรรทัดต้องมีเหตุผล', r.body);
    r = await call('/api/quotation/lines', { no: ql, lines: [2], st: 'SUBMIT', reopenReason: 'ลูกค้ากลับมาสั่ง' });
    const ln2 = (await Q(ql).query('SELECT LineStatus FROM dbo.Qt_QuotationItem WHERE QNNo = @N AND LineNum = 2')).recordset[0].LineStatus;
    ok(r.status === 200 && ln2 === 'SUBMIT', 'ผู้จัดการเปิดบรรทัดพร้อมเหตุผลได้', { r: r.body, ln2 });

    console.log('3 ใบจากโปรแกรมเดิม (จำลองบนใบทดสอบ)');
    r = await create({ amount: 700 });
    const qg = r.body.no;
    await Q(qg).query(`UPDATE dbo.Qt_Quotation SET CreatedBy = N'CalLAB', QStatus = 'WAIT_PO', SubmitDate = '2026-12-01' WHERE QNNo = @N`);
    ok(await lock(qg) === 'LEGACY', 'ใบจากโปรแกรมเดิม ล็อกแบบ LEGACY');
    r = await call('/api/quotation/doc', { no: qg, h: { cid, cust: TAG, quoteBy: 'x' }, lines: [{ desc: TAG, qty: 1, up: 1 }] });
    ok(err(r, /โปรแกรมเดิม/), 'ใบจากโปรแกรมเดิม บันทึกหัวใบ / รายการไม่ได้', r.body);
    r = await call('/api/quotation/revision', { no: qg });
    ok(err(r, /โปรแกรมเดิม/) && (await row(qg)).Revision === 0, 'ใบจากโปรแกรมเดิม ออก Revision ไม่ได้', r.body);
    r = await call('/api/quotation/cost', { no: qg, cost: { pCost: 100 } });
    ok(r.status === 200, 'ใบจากโปรแกรมเดิม แก้ต้นทุนได้', r.body);
    r = await call('/api/quotation/status', { no: qg, st: 'LOST', reason });
    ok(r.status === 200 && (await row(qg)).QStatus === 'LOST', 'ใบจากโปรแกรมเดิม บันทึกสถานะได้', r.body);

    console.log('4 บันทึกการติดตาม');
    r = await create({ amount: 800 });
    const qf = r.body.no;
    await Q(qf).query(`UPDATE dbo.Qt_Quotation SET QStatus = 'WAIT_PO', SubmitDate = DATEADD(DAY, -10, CAST(GETDATE() AS DATE)) WHERE QNNo = @N`);
    const today = (await p.request().query('SELECT D = CONVERT(CHAR(10), GETDATE(), 23)')).recordset[0].D;
    r = await call('/api/quotation/followup', { no: qf, date: today, ch: 'PHONE', res: 'CONSIDER', note: TAG }, A1);
    const logId = (await Q(qf).query('SELECT TOP 1 LogID FROM dbo.Qt_FollowUpLog WHERE QNNo = @N ORDER BY LogID DESC')).recordset[0].LogID;
    ok(r.status === 200 && logId, 'เพิ่มบันทึกการติดตาม', r.body);
    const doc = await call(`/api/quotation/doc?no=${enc(qf)}`, undefined, A1);
    const lg = (doc.body.logs || []).find(x => x.id === logId);
    ok(lg && lg.canEdit === true, 'หน้าเขียนใบได้รหัสบันทึกและสิทธิ์แก้', lg);
    r = await call('/api/quotation/followup-edit', { id: logId, date: today, ch: 'EMAIL', res: 'PO_SOON', note: 'แก้' }, A2);
    ok(err(r, /บันทึกของตัวเอง/), 'คนอื่นที่ไม่ใช่ผู้จัดการ แก้บันทึกไม่ได้', r.body);
    r = await call('/api/quotation/followup-edit', { id: logId, date: '2099-01-01', ch: 'EMAIL', res: 'PO_SOON' }, A1);
    ok(r.status === 400, 'แก้เป็นวันที่อนาคตไม่ได้', r.body);
    r = await call('/api/quotation/followup-edit', { id: logId, date: today, ch: 'EMAIL', res: 'PO_SOON', note: TAG + ' แก้', reason: 'ลงช่องทางผิด' }, A1);
    const after = (await p.request().input('I', sql.Int, logId).query('SELECT Channel, ResultCode FROM dbo.Qt_FollowUpLog WHERE LogID = @I')).recordset[0];
    const h1 = (await p.request().input('I', sql.Int, logId).query(`SELECT Action, OldJson, Reason FROM dbo.Qt_FollowUpLogHist WHERE LogID = @I`)).recordset;
    ok(r.status === 200 && after.Channel === 'EMAIL' && after.ResultCode === 'PO_SOON', 'ผู้บันทึกแก้ได้', { r: r.body, after });
    ok(h1.length === 1 && h1[0].Action === 'EDIT' && /PHONE/.test(h1[0].OldJson) && h1[0].Reason === 'ลงช่องทางผิด', 'เก็บค่าเดิมและเหตุผลในประวัติ', h1);
    r = await call('/api/quotation/followup-void', { id: logId }, A1);
    ok(err(r, /เหตุผล/), 'ยกเลิกบันทึกต้องมีเหตุผล', r.body);
    r = await call('/api/quotation/followup-void', { id: logId, reason: 'ลงผิดใบ' });
    const gone = (await p.request().input('I', sql.Int, logId).query('SELECT n = COUNT(*) FROM dbo.Qt_FollowUpLog WHERE LogID = @I')).recordset[0].n;
    const h2 = (await p.request().input('I', sql.Int, logId).query(`SELECT n = COUNT(*) FROM dbo.Qt_FollowUpLogHist WHERE LogID = @I AND Action = 'VOID'`)).recordset[0].n;
    ok(r.status === 200 && gone === 0 && h2 === 1, 'ผู้จัดการยกเลิกบันทึกของคนอื่นได้ ย้ายไปประวัติ', { r: r.body, gone, h2 });
    r = await call('/api/quotation/followup-void', { id: logId, reason: 'ซ้ำ' });
    ok(r.status === 400, 'ยกเลิกซ้ำไม่ได้ (ไม่พบแล้ว)', r.body);

    console.log('5 ไฟล์แนบ');
    const f2 = await upload(qa, A1);
    ok(f2.status === 200, 'แนบไฟล์ PO ฉบับที่ 2 (ผู้ดูแล)', f2.body);
    const files = (await call(`/api/quotation/files?no=${enc(qa)}`, undefined, A1)).body;
    const mine = files.find(f => f.id === f2.body.id), theirs = files.find(f => f.id !== f2.body.id && f.kind === 'PO');
    ok(mine && mine.canRemove && theirs && !theirs.canRemove, 'รายการไฟล์บอกสิทธิ์เอาออก', files);
    r = await call('/api/quotation/file-remove', { id: theirs.id, reason: 'ผิด' }, A1);
    ok(err(r, /ตัวเองแนบ/), 'เอาไฟล์ที่คนอื่นแนบออกไม่ได้', r.body);
    r = await call('/api/quotation/file-remove', { id: mine.id }, A1);
    ok(err(r, /เหตุผล/), 'เอาไฟล์ออกต้องมีเหตุผล', r.body);
    r = await call('/api/quotation/file-remove', { id: mine.id, reason: 'แนบผิดใบ' }, A1);
    const rem = (await p.request().input('I', sql.Int, mine.id).query('SELECT n = COUNT(*) FROM dbo.Qt_QuotationFileRemoved WHERE FileID = @I')).recordset[0].n;
    ok(r.status === 200 && rem === 1 && (await row(qa)).POFile === theirs.name, 'ผู้แนบเอาไฟล์ออกได้ ชื่อไฟล์บนหัวใบชี้ไฟล์ที่เหลือ', { r: r.body, rem, po: (await row(qa)).POFile });
    r = await call('/api/quotation/file-remove', { id: theirs.id, reason: 'ผิด' });
    ok(err(r, /ไฟล์ PO อย่างน้อยหนึ่งไฟล์/), 'ใบที่ได้ PO เอาไฟล์ PO ไฟล์สุดท้ายออกไม่ได้', r.body);

    console.log('6 ถอนคำขออนุมัติ');
    r = await create({ amount: 600000 });
    const qp = r.body.no;
    r = await call('/api/quotation/approve-request', { no: qp, reason: TAG }, A1);
    ok(r.status === 200, 'ขออนุมัติใบยอดสูง', r.body);
    const ap = (await call('/api/quotation/approvals', undefined, A1)).body.rows.find(x => x.no === qp);
    ok(ap && ap.canWithdraw === true, 'รายการอนุมัติบอกว่าผู้ขอถอนได้', ap);
    r = await call('/api/quotation/approve-withdraw', { no: qp }, A2);
    ok(err(r, /ตัวเองส่ง/), 'คนอื่นถอนคำขอไม่ได้', r.body);
    r = await call('/api/quotation/approve-withdraw', { no: qp, reason: 'จะแก้ราคา' }, A1);
    const st = (await Q(qp).query(`SELECT TOP 1 Status FROM dbo.Qt_QuoteApproval WHERE QNNo = @N ORDER BY ApprovalId DESC`)).recordset[0].Status;
    ok(r.status === 200 && st === 'CANCELLED', 'ผู้ขอถอนคำขอได้', { r: r.body, st });
    r = await call('/api/quotation/approve-withdraw', { no: qp }, A1);
    ok(err(r, /ไม่มีคำขออนุมัติที่รออยู่/), 'ไม่มีคำขอค้าง ถอนซ้ำไม่ได้', r.body);
  } catch (e) {
    ok(false, 'ข้อผิดพลาดระหว่างทดสอบ', e.stack);
  } finally {
    try {
      const newQN = (await p.request().query('SELECT QNNo FROM dbo.Qt_Quotation')).recordset.map(r => r.QNNo).filter(n => !oldQN.has(n));
      const list = JSON.stringify(newQN);
      const files = (await p.request().input('L', sql.NVarChar(sql.MAX), list).query(`
        SELECT StoredPath FROM dbo.Qt_QuotationFile WHERE QNNo IN (SELECT value FROM OPENJSON(@L))
        UNION ALL SELECT StoredPath FROM dbo.Qt_QuotationFileRemoved WHERE QNNo IN (SELECT value FROM OPENJSON(@L))`)).recordset;
      for (const f of files) { try { fs.unlinkSync(path.join(STORE, f.StoredPath)); } catch (_) { /* ไม่มีไฟล์ */ } }
      await p.request().input('L', sql.NVarChar(sql.MAX), list).query(
        'DELETE dbo.Qt_QuoteApprovalStep WHERE ApprovalId IN (SELECT ApprovalId FROM dbo.Qt_QuoteApproval WHERE QNNo IN (SELECT value FROM OPENJSON(@L)))');
      const qnTables = (await p.request().query(`
        SELECT t.name FROM sys.columns c JOIN sys.tables t ON t.object_id = c.object_id
        WHERE c.name = 'QNNo' AND t.name NOT IN ('Qt_Quotation','tblFormNo') AND t.name NOT LIKE 'stg[_]%' AND t.name NOT LIKE 'zz[_]%'`)).recordset.map(r => r.name);
      for (const t of qnTables) await p.request().input('L', sql.NVarChar(sql.MAX), list).query(`DELETE dbo.${t} WHERE QNNo IN (SELECT value FROM OPENJSON(@L))`);
      await p.request().input('L', sql.NVarChar(sql.MAX), list).query('DELETE dbo.Qt_Quotation WHERE QNNo IN (SELECT value FROM OPENJSON(@L))');
      const left = (await p.request().input('L', sql.NVarChar(sql.MAX), list).query('SELECT n = COUNT(*) FROM dbo.Qt_Quotation WHERE QNNo IN (SELECT value FROM OPENJSON(@L))')).recordset[0].n;
      ok(left === 0, `ลบใบทดสอบ ${newQN.length} ใบแล้ว`, left);
    } catch (e) { ok(false, 'ลบข้อมูลทดสอบไม่ได้', e.message); }
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})().catch(e => { console.error(e); process.exit(1); });
