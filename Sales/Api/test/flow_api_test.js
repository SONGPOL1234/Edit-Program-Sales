require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* กฎขั้นที่ 2 จาก E-R-P Master : อนุมัติหลายระดับ ไฟล์ PO Job Card ความไม่ตรงกับสัญญา ไทม์ไลน์ลูกค้า
   การส่งใบรับรอง และไปป์ไลน์การขาย
   เขียนผ่าน API แล้วลบของที่ทดสอบสร้างตอนจบ  เฉพาะฐาน TestKit (ต้องรัน npm start ไว้ก่อน)
   รัน : npm run test:flow        (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const fs = require('fs');
const path = require('path');
const { sql, pool } = require('../db');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const USER = 'API Test';
const STORE = path.resolve(process.env.FILES_DIR || path.join(__dirname, '..', 'storage'));
const TAG = 'ทดสอบขั้นที่ 2';
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };

async function call(p, body, user = USER, roles) {
  const h = { 'X-User': encodeURIComponent(user) };
  if (roles) h[roles === 'NONE' ? 'X-No-Auth' : 'X-Roles'] = roles;
  const r = await fetch(BASE + p, body === undefined ? { headers: h } :
    { method: 'POST', headers: Object.assign(h, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function upload(no, name, buf, kind = 'PO') {
  const r = await fetch(`${BASE}/api/quotation/file?no=${encodeURIComponent(no)}&kind=${kind}&name=${encodeURIComponent(name)}`,
    { method: 'POST', headers: { 'X-User': encodeURIComponent(USER), 'Content-Type': 'application/octet-stream' }, body: buf });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const PDF = Buffer.from('%PDF-1.4\n% ' + TAG + '\n%%EOF\n');
const enc = encodeURIComponent;
const doc = async no => (await call('/api/quotation/doc?no=' + enc(no))).body;

(async () => {
  const p = await pool();
  const guard = (await p.request().query("SELECT DB = DB_NAME(), Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!guard.Kit) { console.error(`ฐาน ${guard.DB} ไม่ได้สร้างจาก TestKit : ไม่ทดสอบ (การทดสอบเขียนข้อมูล)`); process.exit(2); }
  const oldQN = new Set((await p.request().query('SELECT QNNo FROM dbo.Qt_Quotation')).recordset.map(r => r.QNNo));
  const cid = (await p.request().query(`SELECT TOP (1) CustomerNo FROM dbo.Cus_Party
    WHERE IsActive = 1 AND PartyType = 'USER' AND CreditLimit IS NULL ORDER BY CustomerNo`)).recordset[0].CustomerNo;
  const save = async (amount, extra = {}) => call('/api/quotation/save', Object.assign({
    custId: cid, custName: TAG, amount, type: 'Product', st: 'DRAFT', sale: USER,
    version: extra.no ? (await doc(extra.no)).version : undefined }, extra));

  try {
    console.log(`ลูกค้า ${cid}`);

    console.log('1) อนุมัติหลายระดับ');
    let r = await save(750000);
    const qa = r.body.no;
    ok(r.status === 200 && qa, 'สร้างใบ 750,000', r.body);
    r = await call('/api/quotation/status', { no: qa, st: 'SUBMIT' });
    ok(r.status === 400 && /ยอดตั้งแต่ 500,000/.test(r.body.error || ''), 'ยอดถึงเกณฑ์ ส่งลูกค้าไม่ได้ก่อนอนุมัติ', r.body);
    r = await call('/api/quotation/approve-request', { no: qa, reason: TAG });
    ok(r.status === 200 && r.body.required === 2, 'ยอด 750,000 ต้องอนุมัติ 2 ระดับ', r.body);
    r = await call('/api/quotation/approve-request', { no: qa, reason: TAG });
    ok(r.status === 400, 'ขอซ้ำระหว่างรออนุมัติไม่ได้', r.body);
    r = await call('/api/quotation/approve', { no: qa, decision: 'APPROVED' }, '', 'NONE');
    ok(r.status === 401, 'อนุมัติโดยไม่เข้าระบบไม่ได้', r.body);
    r = await call('/api/quotation/approve', { no: qa, decision: 'APPROVED' }, 'Sale ทดสอบสิทธิ์', 'SALE');
    ok(r.status === 403 && /ผู้จัดการฝ่ายขาย/.test(r.body.error || ''), 'Sale อนุมัติไม่ได้', r.body);
    r = await call('/api/quotation/approve', { no: qa, decision: 'APPROVED' }, 'แอดมินทดสอบสิทธิ์', 'ADMIN');
    ok(r.status === 403, 'ผู้ดูแลระบบอนุมัติงานขายไม่ได้', r.body);
    r = await call('/api/quotation/approve', { no: qa, decision: 'APPROVED', note: 'ระดับ 1' }, 'ผู้จัดการทดสอบ');
    ok(r.status === 200 && r.body.status === 'PENDING' && r.body.current === 2, 'ระดับ 1 อนุมัติ รอระดับ 2', r.body);
    r = await call('/api/quotation/status', { no: qa, st: 'SUBMIT' });
    ok(r.status === 400 && /รออนุมัติ/.test(r.body.error || ''), 'อนุมัติยังไม่ครบ ส่งไม่ได้', r.body);
    r = await call('/api/quotation/approve', { no: qa, decision: 'APPROVED' }, 'ผู้จัดการทดสอบ');
    ok(r.status === 400 && /คนเดียว/.test(r.body.error || ''), 'คนเดียวอนุมัติสองระดับไม่ได้', r.body);
    r = await call('/api/quotation/approve', { no: qa, decision: 'APPROVED' }, 'ผจก.ขายทดสอบสิทธิ์', 'SALES_MGR');
    ok(r.status === 403 && /ระดับ 2/.test(r.body.error || ''), 'ผู้จัดการฝ่ายขายอนุมัติระดับ 2 ไม่ได้', r.body);
    r = await call('/api/quotation/approve', { no: qa, decision: 'APPROVED' }, 'ผู้อำนวยการทดสอบ');
    ok(r.status === 200 && r.body.status === 'APPROVED', 'ระดับ 2 อนุมัติ ครบ', r.body);
    r = await call('/api/quotation/approvals');
    const ar = r.body.rows.find(x => x.no === qa);
    ok(ar && ar.state === 'APPROVED' && ar.steps.length === 2 && ar.steps[1].role === 'ผู้อำนวยการ', 'รายการอนุมัติแสดงทุกระดับ', ar);
    await save(800000, { no: qa });
    let d = await doc(qa);
    ok(d.approval === 'STALE', 'แก้ยอดหลังอนุมัติ -> ต้องขอใหม่', d.approval);
    r = await call('/api/quotation/status', { no: qa, st: 'SUBMIT' });
    ok(r.status === 400 && /ขออนุมัติใหม่/.test(r.body.error || ''), 'ยอดเปลี่ยน ส่งด้วยอนุมัติเดิมไม่ได้', r.body);
    await save(1200000, { no: qa });
    r = await call('/api/quotation/approve-request', { no: qa, reason: TAG });
    ok(r.status === 200 && r.body.required === 3, 'ยอด 1,200,000 ต้องอนุมัติ 3 ระดับ', r.body);
    await save(1250000, { no: qa });
    r = await call('/api/quotation/approve', { no: qa, decision: 'APPROVED' }, 'ผู้จัดการทดสอบ');
    ok(r.status === 400 && /ขออนุมัติใหม่/.test(r.body.error || ''), 'ยอดเปลี่ยนระหว่างรออนุมัติ ตัดสินคำขอเดิมไม่ได้', r.body);
    r = await call('/api/quotation/approve-request', { no: qa, reason: TAG });
    const cancelled = (await p.request().input('N', sql.NVarChar(30), qa).query("SELECT n = COUNT(*) FROM dbo.Qt_QuoteApproval WHERE QNNo = @N AND Status = 'CANCELLED'")).recordset[0].n;
    ok(r.status === 200 && cancelled === 1, 'ขอใหม่ได้ คำขอเดิมถูกยกเลิก', { body: r.body, cancelled });
    r = await call('/api/quotation/approve', { no: qa, decision: 'REJECTED', note: 'แพงไป' }, 'ผู้จัดการทดสอบ');
    ok(r.status === 200 && r.body.status === 'REJECTED', 'ปฏิเสธระดับแรก -> จบคำขอ', r.body);

    console.log('2) ไฟล์ PO');
    r = await save(10000);
    const qb = r.body.no;
    r = await call('/api/quotation/status', { no: qb, st: 'SUBMIT' });
    ok(r.status === 200, 'ใบเล็ก ส่งลูกค้าได้', r.body);
    r = await call('/api/quotation/status', { no: qb, st: 'PO', po: 'PO-FLOW', poFile: 'พิมพ์ชื่อเอง.pdf' });
    ok(r.status === 400 && /แนบไฟล์ PO/.test(r.body.error || ''), 'พิมพ์แค่ชื่อไฟล์ ได้ PO ไม่ได้', r.body);
    r = await upload(qb, 'po.txt', Buffer.from('not a pdf'));
    ok(r.status === 400 && /PDF/.test(r.body.error || ''), 'ไฟล์ที่ไม่ใช่ PDF / รูป ถูกปฏิเสธ', r.body);
    r = await upload(qb, 'big.pdf', Buffer.concat([PDF, Buffer.alloc(11 * 1024 * 1024)]));
    ok(r.status === 413, 'ไฟล์เกิน 10 MB ถูกปฏิเสธ', r.status);
    r = await upload(qb, '../../ใบสั่งซื้อ PO-FLOW.pdf', PDF);
    ok(r.status === 200 && r.body.name === 'ใบสั่งซื้อ PO-FLOW.pdf' && r.body.type === 'application/pdf', 'แนบ PDF ได้ ตัด path ออกจากชื่อ', r.body);
    const fileId = r.body.id;
    const stored = (await p.request().input('I', sql.Int, fileId).query('SELECT StoredPath FROM dbo.Qt_QuotationFile WHERE FileID = @I')).recordset[0].StoredPath;
    ok(fs.existsSync(path.join(STORE, stored)) && !stored.includes('..'), 'ไฟล์อยู่ในโฟลเดอร์ storage', stored);
    const got = await fetch(`${BASE}/api/quotation/file?no=${enc(qb)}&kind=PO`);
    const bytes = Buffer.from(await got.arrayBuffer());
    ok(got.status === 200 && got.headers.get('content-type').startsWith('application/pdf') && bytes.equals(PDF), 'เปิดไฟล์ PO ล่าสุดได้', got.status);
    r = await call('/api/quotation/files?no=' + enc(qb));
    ok(r.status === 200 && r.body.length === 1 && r.body[0].by === USER, 'รายการไฟล์ของใบ', r.body);
    d = await doc(qb);
    ok(d.poFile === 'ใบสั่งซื้อ PO-FLOW.pdf', 'ชื่อไฟล์บนหัวใบ', d.poFile);
    r = await call('/api/quotation/status', { no: qb, st: 'PO', po: 'PO-FLOW' });
    ok(r.status === 200, 'แนบไฟล์แล้ว บันทึกได้รับ PO ได้', r.body);

    console.log('3) Job Card');
    r = await call('/api/quotation/jobcard?no=' + enc(qb));
    const txt = JSON.stringify(r.body);
    ok(r.status === 200 && r.body.no === qb && Array.isArray(r.body.lines) && !/"(up|price|amount|disc|last|total)"/.test(txt), 'Job Card ไม่มีราคา', Object.keys(r.body));

    console.log('4) ความไม่ตรงกันกับสัญญา');
    r = await call('/api/quotation/discrepancy', { no: qb, date: '2026-12-05', details: TAG + ' : PO ขอ 5 จุด ใบเสนอ 3 จุด', ref: 'PO-FLOW' });
    const did = r.body.id;
    ok(r.status === 200 && did, 'บันทึกความไม่ตรงกัน', r.body);
    r = await call('/api/quotation/discrepancy', { no: qb, date: '2026-12-05', details: '' });
    ok(r.status === 400, 'ไม่ระบุรายละเอียด -> 400', r.body);
    r = await call('/api/quotation/jobcard?no=' + enc(qb));
    ok(r.body.discrepancies.length === 1, 'Job Card เห็นเรื่องที่ยังเปิด', r.body.discrepancies);
    r = await call('/api/quotation/status', { no: qb, st: 'JOB', rn: 'RN-FLOW' });
    ok(r.status === 400 && /ไม่ตรงกับสัญญา/.test(r.body.error || ''), 'เรื่องยังเปิด รับงานไม่ได้', r.body);
    r = await call('/api/quotation/discrepancy-close', { id: did, status: 'RESOLVED', resolution: 'ลูกค้าตกลงเพิ่มเป็น 5 จุด' });
    ok(r.status === 400 && /ช่องทาง/.test(r.body.error || ''), 'แก้แล้วต้องระบุช่องทางและวันที่', r.body);
    r = await call('/api/quotation/discrepancy-close', { id: did, status: 'RESOLVED', resolution: 'ลูกค้าตกลงเพิ่มเป็น 5 จุด', ch: 'EMAIL', contactDate: '2026-12-05', summary: 'ส่งอีเมลยืนยัน' });
    ok(r.status === 200, 'ปิดเรื่องเมื่อตกลงกับลูกค้าแล้ว', r.body);
    r = await call('/api/quotation/discrepancy-close', { id: did, status: 'CANCELLED', resolution: 'x' });
    ok(r.status === 400, 'ปิดซ้ำไม่ได้', r.body);
    r = await call('/api/quotation/discrepancies?no=' + enc(qb));
    ok(r.body.rows.length === 1 && r.body.rows[0].status === 'RESOLVED' && r.body.rows[0].closedBy === USER, 'ประวัติความไม่ตรงกัน', r.body.rows);
    r = await call('/api/quotation/status', { no: qb, st: 'JOB', rn: 'RN-FLOW' });
    ok(r.status === 200, 'แก้แล้ว รับงานได้', r.body);

    console.log('7) ไปป์ไลน์');
    r = await call('/api/pipeline/save', { title: TAG + ' ลูกค้าใหม่', prospect: 'บริษัท ผู้สนใจ จำกัด', source: 'WEB', value: 200000, close: '2027-01-15', owner: USER });
    const o1 = r.body.id;
    ok(r.status === 200 && o1, 'เพิ่มผู้สนใจ (ยังไม่เป็นลูกค้า)', r.body);
    r = await call('/api/pipeline/save', { title: TAG, source: 'WEB' });
    ok(r.status === 400 && /ลูกค้า/.test(r.body.error || ''), 'ไม่มีลูกค้าหรือชื่อผู้สนใจ -> 400', r.body);
    r = await call('/api/pipeline/save', { title: TAG + ' ต่อสัญญา', cid, source: 'EXISTING', value: 100000, prob: 40, close: '2026-12-20', owner: USER });
    const o2 = r.body.id;
    r = await call('/api/pipeline/stage', { id: o2, stage: 'QUOTED' });
    ok(r.status === 400 && /ใบเสนอราคา/.test(r.body.error || ''), 'ออกใบแล้วต้องผูกใบเสนอราคา', r.body);
    r = await call('/api/pipeline/stage', { id: o2, stage: 'QUOTED', qn: qa });
    ok(r.status === 200, 'ผูกใบและย้ายเป็นออกใบแล้ว', r.body);
    r = await call('/api/pipeline/stage', { id: o2, stage: 'WON' });
    ok(r.status === 400 && /ได้ PO/.test(r.body.error || ''), 'ใบยังไม่ได้ PO ปิดเป็นได้งานไม่ได้', r.body);
    r = await call('/api/pipeline/stage', { id: o1, stage: 'LOST' });
    ok(r.status === 400 && /เหตุผล/.test(r.body.error || ''), 'ไม่ได้งานต้องมีเหตุผล', r.body);
    const reason = (await p.request().query('SELECT TOP (1) ReasonCode FROM dbo.Rc_CancelReason ORDER BY ReasonCode')).recordset[0].ReasonCode;
    r = await call('/api/pipeline/stage', { id: o1, stage: 'LOST', reason, note: TAG });
    ok(r.status === 200, 'ปิดเป็นไม่ได้งาน', r.body);
    r = await call('/api/pipeline/save', { id: o1, title: TAG + ' แก้', prospect: 'x' });
    ok(r.status === 400 && /ปิดแล้ว/.test(r.body.error || ''), 'ดีลที่ปิดแล้วแก้ไม่ได้', r.body);
    r = await call('/api/pipeline/save', { id: o2, title: TAG + ' ต่อสัญญา', cid, source: 'EXISTING', value: 100000, prob: 40, close: '2026-12-20', owner: USER, qn: qb });
    r = await call('/api/pipeline/stage', { id: o2, stage: 'WON', qn: qb });
    ok(r.status === 200, 'ใบได้ PO แล้ว ปิดเป็นได้งาน', r.body);
    r = await call('/api/pipeline/data?all=1');
    const w = r.body.rows.find(x => x.id === o2), l = r.body.rows.find(x => x.id === o1);
    ok(r.status === 200 && w && w.stage === 'WON' && w.prob === 100 && l && l.stage === 'LOST' && l.prob === 0 && l.lost === reason, 'ได้งาน 100% ไม่ได้งาน 0%', { w, l });
    r = await call('/api/pipeline/save', { title: TAG + ' เปิดอยู่', cid, source: 'PHONE', value: 300000, close: '2027-02-10', owner: USER });
    const o3 = r.body.id;
    r = await call('/api/pipeline/data');
    const feb = r.body.forecast.byMonth.find(x => x.key === '2027-02');
    const o3row = r.body.rows.find(x => x.id === o3);
    ok(feb && feb.value >= 300000 && o3row && o3row.weighted === 30000, 'ยอดคาดการณ์ = มูลค่า x โอกาสได้งาน', { feb, o3row });
    r = await call('/api/pipeline/hist?id=' + o2);
    ok(r.status === 200 && r.body.map(x => x.to).join() === 'LEAD,QUOTED,WON', 'ประวัติการย้ายขั้น', r.body);

    console.log('6) ส่งใบรับรอง');
    const item = (await p.request().query(`SELECT TOP (1) CalID, ReceiveNo, CustomerID FROM dbo.St_ItemTrack
      WHERE NULLIF(CertNo, N'') IS NOT NULL AND CertDate <= CAST(GETDATE() AS DATE) ORDER BY CertDate DESC, TrackID DESC`)).recordset[0];
    const raw = (await p.request().query("SELECT TOP (1) CalID, ReceiveNo FROM dbo.St_ItemTrack WHERE NULLIF(CertNo, N'') IS NULL")).recordset[0];
    const today = (await p.request().query('SELECT D = CONVERT(CHAR(10), CAST(GETDATE() AS DATE), 23)')).recordset[0].D;
    if (raw) {
      r = await call('/api/status/cert-delivery', { items: [{ calid: raw.CalID, rn: raw.ReceiveNo }], date: today, ch: 'EMAIL', note: TAG });
      ok(r.status === 400 && /ยังไม่ออกใบรับรอง/.test(r.body.error || ''), 'ยังไม่ออกใบรับรอง ส่งไม่ได้', r.body);
    }
    r = await call('/api/status/cert-delivery', { items: [{ calid: item.CalID, rn: item.ReceiveNo }], date: '2099-01-01', ch: 'EMAIL', note: TAG });
    ok(r.status === 400, 'วันที่ส่งในอนาคต -> 400', r.body);
    r = await call('/api/status/cert-delivery', { items: [{ calid: item.CalID, rn: item.ReceiveNo }], date: today, ch: 'FAX', note: TAG });
    ok(r.status === 400, 'ช่องทางผิด -> 400', r.body);
    r = await call('/api/status/cert-delivery', { items: [{ calid: item.CalID, rn: item.ReceiveNo }], date: today, ch: 'POST', to: 'คุณทดสอบ', track: 'EF123TH', note: TAG });
    ok(r.status === 200 && r.body.added === 1, 'บันทึกส่งใบรับรอง', r.body);
    r = await call('/api/status/data');
    const F = Object.fromEntries(r.body.fields.map((f, i) => [f, i]));
    const row = r.body.rows.find(x => x[F.CalID] === item.CalID && x[F.ReceiveNo] === item.ReceiveNo);
    ok(row && row[F.CertSent] === today, 'หน้า Status เห็นวันที่ส่งใบรับรอง', row && row[F.CertSent]);
    r = await call('/api/status/cert-delivery?calid=' + enc(item.CalID) + '&rn=' + enc(item.ReceiveNo));
    const del = r.body.rows.find(x => x.note === TAG);
    ok(del && del.ch === 'POST' && del.track === 'EF123TH' && del.by === USER, 'ประวัติการส่งของเครื่อง', del);
    r = await call('/api/status/cert-delivery-void', { id: del.id });
    ok(r.status === 400, 'ยกเลิกโดยไม่มีเหตุผลไม่ได้', r.body);
    r = await call('/api/status/cert-delivery-void', { id: del.id, reason: 'บันทึกผิดเครื่อง' });
    ok(r.status === 200, 'ยกเลิกรายการที่บันทึกผิด', r.body);
    r = await call('/api/status/cert-delivery-void', { id: del.id, reason: 'ซ้ำ' });
    ok(r.status === 400, 'ยกเลิกซ้ำไม่ได้', r.body);

    console.log('5) ไทม์ไลน์ลูกค้า');
    r = await call('/api/crm/timeline?cid=' + enc(cid));
    const kinds = new Set(r.body.rows.map(x => x.kind));
    ok(r.status === 200 && ['QUOTE', 'APPROVAL', 'DISCREPANCY', 'DEAL'].every(k => kinds.has(k)), 'ไทม์ไลน์รวมสถานะใบ อนุมัติ ความไม่ตรงกัน และดีล', [...kinds]);
    const sorted = r.body.rows.every((x, i, a) => i === 0 || a[i - 1].at >= x.at);
    ok(sorted, 'เรียงใหม่ไปเก่า');
    r = await call('/api/crm/timeline?cid=' + enc(cid) + '&kind=APPROVAL');
    ok(r.status === 200 && r.body.rows.length === 3 && r.body.rows.every(x => x.kind === 'APPROVAL'), 'กรองตามชนิด (อนุมัติ 2 ระดับ + ปฏิเสธ 1)', r.body.rows.length);
    r = await call('/api/crm/timeline?cid=' + enc(cid) + '&kind=XX');
    ok(r.status === 400, 'ชนิดผิด -> 400');
    if (item.CustomerID) {
      r = await call('/api/crm/timeline?cid=' + enc(item.CustomerID) + '&kind=CERT');
      ok(r.body.rows.some(x => /ยกเลิก: บันทึกผิดเครื่อง/.test(x.detail)), 'ไทม์ไลน์เห็นการส่งใบรับรอง', r.body.rows.slice(0, 2));
    }
  } catch (e) {
    fail++; console.error('ERROR', e);
  } finally {
    console.log('คืนค่าเดิม');
    const newQN = (await p.request().query('SELECT QNNo FROM dbo.Qt_Quotation')).recordset.map(r => r.QNNo).filter(n => !oldQN.has(n));
    const list = JSON.stringify(newQN);
    const files = (await p.request().input('L', sql.NVarChar(sql.MAX), list).query(
      'SELECT StoredPath FROM dbo.Qt_QuotationFile WHERE QNNo IN (SELECT value FROM OPENJSON(@L))')).recordset;
    for (const f of files) { try { fs.unlinkSync(path.join(STORE, f.StoredPath)); } catch (_) { /* ไม่มีไฟล์ */ } }
    await p.request().input('L', sql.NVarChar(sql.MAX), list).input('T', sql.NVarChar(50), TAG + '%').query(`
      DELETE dbo.St_CertDelivery WHERE Note = N'${TAG}';
      DELETE dbo.Crm_OppHist WHERE OppID IN (SELECT OppID FROM dbo.Crm_Opportunity WHERE Title LIKE @T);
      DELETE dbo.Crm_Opportunity WHERE Title LIKE @T;
      DELETE dbo.Qt_QuoteApprovalStep WHERE ApprovalId IN (SELECT ApprovalId FROM dbo.Qt_QuoteApproval WHERE QNNo IN (SELECT value FROM OPENJSON(@L)));`);
    const qnTables = (await p.request().query(`
      SELECT t.name FROM sys.columns c JOIN sys.tables t ON t.object_id = c.object_id
      WHERE c.name = 'QNNo' AND t.name NOT IN ('Qt_Quotation','tblFormNo') AND t.name NOT LIKE 'stg[_]%' AND t.name NOT LIKE 'zz[_]%'`)).recordset.map(r => r.name);
    for (const t of qnTables) await p.request().input('L', sql.NVarChar(sql.MAX), list).query(`DELETE dbo.${t} WHERE QNNo IN (SELECT value FROM OPENJSON(@L))`);
    await p.request().input('L', sql.NVarChar(sql.MAX), list).query('DELETE dbo.Qt_Quotation WHERE QNNo IN (SELECT value FROM OPENJSON(@L))');
    const left = (await p.request().input('L', sql.NVarChar(sql.MAX), list).input('T', sql.NVarChar(50), TAG + '%').query(`
      SELECT Q = (SELECT COUNT(*) FROM dbo.Qt_Quotation WHERE QNNo IN (SELECT value FROM OPENJSON(@L))),
             O = (SELECT COUNT(*) FROM dbo.Crm_Opportunity WHERE Title LIKE @T),
             C = (SELECT COUNT(*) FROM dbo.St_CertDelivery WHERE Note = N'${TAG}')`)).recordset[0];
    ok(left.Q === 0 && left.O === 0 && left.C === 0, `คืนค่าเดิมครบ (ลบ QN ทดสอบ ${newQN.length} ใบ)`, left);
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})().catch(e => { console.error(e); process.exit(1); });
