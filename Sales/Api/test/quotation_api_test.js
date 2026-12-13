require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ API Quotation (หน้า Quotation List + Quotation Calibration) กับฐานทดสอบ (ต้องรัน npm start ไว้ก่อน)
   เขียนข้อมูลจริงผ่าน API แล้วคืนค่าเดิมตอนจบ : ลบ QN ที่สร้างระหว่างทดสอบ, คืน Rc_RecallTask, แบบฟอร์ม, เบอร์ Sale
   ใช้ได้เฉพาะฐานที่สร้างจาก TestKit (มี dbo.zz_TestKit)
   รัน : npm run test:quotation        (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น)                             */
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/quotation/';
const USER = 'API Test';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };

async function call(path, body, user = USER) {
  if (body?.no && !('version' in body) && ['save','doc','cost'].includes(path)) {
    body = { ...body, version: (await call('doc?no=' + encodeURIComponent(body.no), undefined, user)).body.version };
  }
  const h = { 'X-User': encodeURIComponent(user) };
  const r = await fetch(BASE + path, body === undefined ? { headers: h } :
    { method: 'POST', headers: Object.assign(h, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
const doc = async no => (await call('doc?no=' + encodeURIComponent(no))).body;
/* แนบไฟล์ PO จริง (PDF เล็ก ๆ) : ได้ PO ต้องมีไฟล์ที่อัปโหลดแล้ว */
async function upload(no, name, kind = 'PO') {
  const r = await fetch(BASE + `file?no=${encodeURIComponent(no)}&kind=${kind}&name=${encodeURIComponent(name)}`, {
    method: 'POST', headers: { 'X-User': encodeURIComponent(USER), 'Content-Type': 'application/octet-stream' },
    body: Buffer.from('%PDF-1.4\n% test\n%%EOF\n') });
  return { status: r.status, body: await r.json() };
}
async function allowSend(no) {
  let r = await call('review', { no, scope: true, points: true, method: true, req: true, cap: true, note: 'ทดสอบ' });
  ok(r.status === 200 && r.body.result === 'PASS', 'ทบทวนสัญญาผ่าน ' + no, r.body);
  r = await call('status', { no, st: 'SUBMIT' });
  if (r.status === 400 && /กำไรต่ำกว่า|ยอดตั้งแต่ 500,000|ขออนุมัติใหม่/.test((r.body && r.body.error) || '')) {
    const ask = await call('approve-request', { no, reason: 'ทดสอบกำไรต่ำกว่าเป้า' });
    ok(ask.status === 200, 'ขออนุมัติกำไร ' + no, ask.body);
    /* อนุมัติทีละระดับ คนละคน */
    let dec;
    for (let lv = 1; lv <= (ask.body.required || 1); lv++) dec = await call('approve', { no, decision: 'APPROVED' }, `${USER} L${lv}`);
    ok(dec && dec.status === 200 && dec.body.status === 'APPROVED', 'อนุมัติกำไร ' + no, dec && dec.body);
    r = await call('status', { no, st: 'SUBMIT' });
  }
  return r;
}

/* ตารางสำรอง (ลบทิ้งตอนคืนค่า) */
const BAK = { task: 'zz_QtTest_RecallTask', form: 'zz_QtTest_FormSetting', sale: 'zz_QtTest_SaleProfile', kpi: 'zz_QtTest_KpiMobile' };

async function cols(p, table) {
  return (await p.request().input('T', sql.NVarChar(128), table).query(`
    SELECT c.name, c.is_identity FROM sys.columns c WHERE c.object_id = OBJECT_ID('dbo.' + @T)
      AND c.is_computed = 0 AND TYPE_NAME(c.system_type_id) NOT IN ('timestamp') ORDER BY c.column_id`)).recordset;
}

(async () => {
  const p = await pool();
  const guard = (await p.request().query("SELECT DB = DB_NAME(), Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!guard.Kit) { console.error(`ฐาน ${guard.DB} ไม่ได้สร้างจาก TestKit : ไม่ทดสอบ (การทดสอบเขียนข้อมูล)`); process.exit(2); }

  /* ลูกค้าที่มีงาน Recall ว่าง (ยังไม่อยู่ใน QN ใด) อย่างน้อย 6 เครื่อง */
  const cid = (await p.request().query(`
    SELECT TOP 1 l.CustomerID FROM dbo.v_Rc_RecallList l
    WHERE l.RecallStatus IN ('OPEN','OVERDUE') AND l.NewQNNo IS NULL AND l.CustomerID IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM dbo.Qt_QuotationItem qi JOIN dbo.Qt_Quotation q ON q.QNNo = qi.QNNo
                      WHERE qi.RecallID = l.RecallID AND q.QStatus NOT IN ('LOST','CANCELLED'))
    GROUP BY l.CustomerID HAVING COUNT(*) >= 6 ORDER BY COUNT(*) DESC, l.CustomerID`)).recordset[0].CustomerID;

  /* สำรอง */
  for (const t of Object.values(BAK)) await p.request().query(`IF OBJECT_ID('dbo.${t}') IS NOT NULL DROP TABLE dbo.${t}`);
  await p.request().query(`
    SELECT * INTO dbo.${BAK.task} FROM dbo.Rc_RecallTask;
    SELECT * INTO dbo.${BAK.form} FROM dbo.Qt_FormSetting;
    SELECT * INTO dbo.${BAK.sale} FROM dbo.Qt_SaleProfile;
    IF OBJECT_ID('dbo.Kpi_SalesPerson') IS NOT NULL EXEC('SELECT SaleName, MobileNo INTO dbo.${BAK.kpi} FROM dbo.Kpi_SalesPerson');`);
  const snap = (await p.request().query(`
    SELECT QNNo FROM dbo.Qt_Quotation;
    SELECT H = ISNULL(MAX(HistID), 0) FROM dbo.Rc_RecallStatusHist;
    SELECT NewQNNo FROM dbo.Rc_NewQuotation;`)).recordsets;
  const oldQN = new Set(snap[0].map(r => r.QNNo)), maxRcHist = snap[1][0].H, oldDrafts = new Set(snap[2].map(r => r.NewQNNo));
  const TEST_DRAFT = 'RCTEST-QT/99';

  try {
    console.log(`ลูกค้า ${cid}`);
    console.log('อ่านข้อมูล');
    const L = (await call('lookups')).body;
    ok(/^\d{4}-\d{2}-\d{2}$/.test(L.asof) && L.sale.length && L.cust.length, 'GET lookups', { asof: L.asof });
    const D = (await call('data')).body;
    ok(Array.isArray(D.q) && D.q.length > 0 && Array.isArray(D.it), 'GET data', D.q && D.q.length);
    const N = (await call('numbers')).body;
    ok(Array.isArray(N) && N.length > 0, 'GET numbers');
    const cand = (await call(`recall-candidates?cid=${encodeURIComponent(cid)}`)).body.filter(x => !x.inQn);
    ok(cand.length >= 6, 'GET recall-candidates', cand.length);
    const [k1, k2, k3, k4, k5, k6] = cand.map(x => x.id);
    const sale = L.sale.find(s => !s.includes(',')) || L.sale[0];
    const H = { date: L.asof, quoteBy: sale, cid, cust: 'Test Customer', contact: 'Khun Test (081-000-0000)', fee: 'Calibration Fee',
      credit: 'Credit', term: 'Credit 30 Days', due: L.asof, special: 100, curr: 'THB', discPerItem: true, addr: 'Addr', telC: '02-000', email: 'a@b.c' };
    const line = (o) => Object.assign({ ln: null, k: null, desc: 'Test Item', manuf: 'ACME', model: 'T-1', sn: 'SN1', disc: 0, qty: 1, up: 1000, last: null,
      tisi: 'Not', anab: 'ANAB', type: '-', cert: 'Not' }, o);
    const cost0 = { onDate: '', area: '', eng: 0, engN: 0, lead: 0, leadN: 0, oil: 0, km: 0, trans: '', transC: 0, transN: 0, hotel: '', hotelC: 0, hotelN: 0,
      com: 0, others: 0, sub: 0, remark: '', pCost: 0, pCom: 0, pTax: 0, pOthers: 0, pRemark: '' };

    console.log('หน้า Calibration : บันทึกใบ');
    let r = await call('doc', { no: null, h: H, lines: [line({ desc: 'A', up: 1000, qty: 2, disc: 10 }), line({ desc: 'B', up: 500 })], cost: cost0, costNew: true });
    const q1 = r.body.no;
    ok(r.status === 200 && /^QN\d{5}\/\d\d$/.test(q1), 'สร้างใบใหม่ได้เลข QN', r.body);
    let d = await doc(q1);
    ok(d.st === 'DRAFT' && d.lines.length === 2 && d.amount === 1800 + 500 - 100 && d.specialMode === 'baht', 'ใบร่าง 2 บรรทัด ยอด = รวม - ส่วนลดพิเศษ', { st: d.st, amount: d.amount, mode: d.specialMode });
    const sameLines = () => [line({ ln: d.lines[0].ln, desc: 'A', up: 1000, qty: 2, disc: 10 }), line({ ln: d.lines[1].ln, desc: 'B', up: 500 })];
    r = await call('doc', { no: q1, h: Object.assign({}, H, { specialMode: 'pct', specialPct: 10 }), lines: sameLines(), cost: cost0, costNew: true });
    d = await doc(q1);
    ok(r.status === 200 && d.specialMode === 'pct' && d.specialPct === 10 && d.special === 230 && d.amount === 2070, 'ส่วนลดทั้งใบ 10%', { mode: d.specialMode, pct: d.specialPct, special: d.special, amount: d.amount });
    r = await call('doc', { no: q1, h: Object.assign({}, H, { specialMode: 'pct', specialPct: 150 }), lines: sameLines() });
    ok(r.status === 400, 'ส่วนลดทั้งใบเกิน 100% ถูกปฏิเสธ', r.body);
    r = await call('doc', { no: q1, h: Object.assign({}, H, { special: 999999 }), lines: sameLines() });
    ok(r.status === 400, 'ส่วนลดทั้งใบเกินยอดถูกปฏิเสธ', r.body);
    r = await call('doc', { no: q1, h: H, lines: sameLines(), cost: cost0, costNew: true });
    d = await doc(q1);
    ok(r.status === 200 && d.specialMode === 'baht' && d.amount === 2200, 'กลับไปส่วนลดทั้งใบเป็นบาท', { mode: d.specialMode, amount: d.amount });
    r = await call('doc', { no: q1, h: H, lines: [line({ ln: d.lines[0].ln, desc: 'A', up: 1000, qty: 2, disc: 10, custId: 'C99999' }), line({ ln: d.lines[1].ln, desc: 'B', up: 500 })], cost: cost0, costNew: true });
    d = await doc(q1);
    ok(r.status === 200 && d.lines[0].custId === 'C99999' && d.lines[1].custId === '', 'Customer ID รายบรรทัด คนละรหัสกับหัวใบ', d.lines.map(l => l.custId));
    ok(d.hasCost === false, 'ไม่กรอกต้นทุน = ไม่สร้างแถว Qt_CostDetail');
    ok(d.contact === 'Khun Test (081-000-0000)' && d.addr === 'Addr' && d.credit === 'Credit', 'ผู้ติดต่อ / ที่อยู่ / Credit กลับมาครบ', { c: d.contact, a: d.addr, cr: d.credit });

    const lnA = d.lines[0].ln;
    r = await call('doc', { no: q1, h: H, lines: [line({ ln: lnA, desc: 'A2', up: 1000, qty: 2, disc: 10 }), line({ desc: 'C', up: 300 }),
      line({ k: k1, desc: 'Recall 1', up: 700 })], cost: Object.assign({}, cost0, { eng: 1000, engN: 2 }), costNew: true });
    d = await doc(q1);
    ok(r.status === 200 && d.lines.map(l => l.desc).join() === 'A2,C,Recall 1', 'แก้ / ลบ / เพิ่มบรรทัด', d.lines.map(l => l.desc));
    ok(d.hasCost === true && d.cost.eng === 1000, 'บันทึกต้นทุน', d.cost);
    ok(d.recall === true && d.lines[2].k === k1 && d.lines[2].rc && d.lines[2].rc.calid, 'บรรทัด Recall มี Cal. ID', d.lines[2]);
    let t = (await p.request().query(`SELECT NewQNNo, RecallStatus FROM dbo.Rc_RecallTask WHERE RecallID = ${k1}`)).recordset[0];
    ok(t.NewQNNo === q1 && t.RecallStatus !== 'QUOTED', 'งาน Recall ผูกกับใบร่าง (ยังไม่ QUOTED)', t);
    ok(d.hist.some(h => /แก้ไขใบเสนอราคา/.test(h.t) && h.by === USER), 'ประวัติการแก้ไข โดย X-User', d.hist);

    r = await call('doc', { no: null, h: H, lines: [line({ k: k1, desc: 'dup', up: 1 })] });
    ok(r.status === 400, 'งาน Recall อยู่ในใบอื่นแล้ว -> 400', r.body);
    r = await call('doc', { no: q1, h: H, lines: [] });
    ok(r.status === 400, 'ไม่มีรายการ -> 400', r.body);
    r = await call('doc', { no: q1, h: Object.assign({}, H, { quoteBy: '' }), lines: [line({})] });
    ok(r.status === 400, 'ไม่มี Quote By -> 400', r.body);

    /* ลบบรรทัด Recall ออก -> คืนงาน แล้วใส่กลับ */
    const keep = d.lines.slice(0, 2).map(l => line({ ln: l.ln, desc: l.desc, up: l.up, qty: l.qty, disc: l.disc }));
    await call('doc', { no: q1, h: H, lines: keep, cost: d.cost });
    t = (await p.request().query(`SELECT NewQNNo FROM dbo.Rc_RecallTask WHERE RecallID = ${k1}`)).recordset[0];
    ok(t.NewQNNo === null, 'ลบบรรทัด Recall -> ล้าง NewQNNo ของงาน', t);
    d = await doc(q1);
    await call('doc', { no: q1, h: H, lines: d.lines.map(l => line({ ln: l.ln, desc: l.desc, up: l.up, qty: l.qty, disc: l.disc })).concat(line({ k: k1, desc: 'Recall 1', up: 700 })), cost: d.cost });

    console.log('ส่งลูกค้า / สถานะรายบรรทัด');
    r = await call('status', { no: q1, st: 'SUBMIT' });
    ok(r.status === 400 && /ทบทวนสัญญา/.test(r.body.error || ''), 'ยังไม่ทบทวนสัญญา ส่งลูกค้าไม่ได้', r.body);
    r = await allowSend(q1);
    d = await doc(q1);
    t = (await p.request().query(`SELECT NewQNNo, RecallStatus FROM dbo.Rc_RecallTask WHERE RecallID = ${k1}`)).recordset[0];
    ok(r.status === 200 && d.st === 'WAIT' && d.lines.every(l => l.st === 'SUBMIT'), 'ส่งลูกค้าแล้ว -> WAIT', d.st);
    ok(t.NewQNNo === q1 && t.RecallStatus === 'QUOTED', 'งาน Recall -> QUOTED', t);
    /* ใบที่ส่งแล้ว แก้ราคา / รายการผ่าน Revision (ทำก่อนได้ PO) */
    r = await call('revision', { no: q1 });
    d = await doc(q1);
    ok(r.status === 200 && d.rev === 1 && d.revs.length === 1 && d.revs[0].lines.length === 3, 'New Revision เก็บฉบับเดิม', { rev: d.rev, revs: d.revs.length });
    r = await call('status', { no: q1, st: 'SUBMIT' });
    ok(r.status === 400 && /Revision/.test(r.body.error || ''), 'Revision ใหม่ส่งซ้ำก่อนทบทวนอีกครั้งไม่ได้', r.body);
    r = await call('review', { no: q1, scope: true, points: true, method: true, req: true, cap: true, note: 'ทบทวนหลัง Revision' });
    ok(r.status === 200 && r.body.result === 'PASS', 'ทบทวนสัญญาหลัง Revision', r.body);
    d = await doc(q1);
    r = await call('lines', { no: q1, lines: [d.lines[0].ln], st: 'PO', po: 'PO-T1', poDate: L.asof });
    ok(r.status === 400 && /ไฟล์ PO/.test(r.body.error || ''), 'PO รายบรรทัดโดยไม่แนบไฟล์ไม่ได้', r.body);
    r = await upload(q1, 'PO-T1.pdf');
    ok(r.status === 200 && r.body.name === 'PO-T1.pdf', 'แนบไฟล์ PO', r.body);
    r = await call('lines', { no: q1, lines: [d.lines[0].ln], st: 'PO', po: 'PO-T1', poDate: L.asof });
    d = await doc(q1);
    ok(r.status === 200 && d.lines[0].st === 'PO' && d.lines[0].po === 'PO-T1' && d.st === 'PARTIAL', 'PO บางบรรทัด -> PARTIAL', { st: d.st, l: d.lines[0] });
    r = await call('lines', { no: q1, lines: [d.lines[1].ln], st: 'LOST', reason: Object.keys(L.reasons)[0] });
    ok(r.status === 200, 'บรรทัดไม่ได้งาน + เหตุผล', r.body);
    r = await call('lines', { no: q1, lines: [d.lines[2].ln], st: 'PO' });
    ok(r.status === 400, 'PO ไม่มีเลข PO -> 400', r.body);
    r = await call('doc', { no: q1, h: H, lines: d.lines.slice(1).map(l => line({ ln: l.ln, k: l.k, desc: l.desc, up: l.up })) });
    ok(r.status === 400, 'ลบบรรทัดที่ได้ PO แล้ว -> 400', r.body);

    console.log('ติดตาม / Revision / Copy / Delete');
    r = await call('followup', { no: q1, date: L.asof, ch: 'PHONE', res: 'CONSIDER', next: L.asof, who: 'Khun A', note: 'n1' });
    d = await doc(q1);
    ok(r.status === 200 && d.logs.length === 1 && d.logs[0].by === USER, 'บันทึกการติดตาม', d.logs);
    r = await call('followup', { no: q1, date: L.asof, ch: 'XX', res: 'CONSIDER' });
    ok(r.status === 400, 'ช่องทางผิด -> 400');
    /* ได้ PO บางบรรทัดแล้ว (PARTIAL) : ออก Revision ไม่ได้ (Quotation_Lock.sql) */
    r = await call('revision', { no: q1 });
    ok(r.status === 400 && (await doc(q1)).rev === 1, 'ได้ PO แล้ว ออก Revision ไม่ได้', r.body);
    r = await call('copy', { no: q1 });
    const q2 = r.body.no;
    const c = await doc(q2);
    ok(r.status === 200 && q2 !== q1 && c.st === 'DRAFT' && c.lines.length === 3 && c.lines.every(l => !l.k && l.st === 'SUBMIT') && c.addr === 'Addr',
      'Copy -> ใบร่างใหม่ ไม่มีงาน Recall / สถานะ', { no: q2, st: c.st, n: c.lines.length });
    r = await call('delete', { no: q2 });
    ok(r.status === 200 && (await call('doc?no=' + encodeURIComponent(q2))).status !== 200, 'ลบใบร่าง', r.body);
    r = await call('delete', { no: q1 });
    ok(r.status === 400, 'ลบใบที่ส่งแล้ว -> 400', r.body);
    const legacy = (await p.request().query("SELECT TOP 1 QNNo FROM dbo.Qt_Quotation WHERE CreatedBy = 'CalLAB' AND QStatus = 'DRAFT'")).recordset[0];
    if (legacy) { r = await call('delete', { no: legacy.QNNo }); ok(r.status === 400, 'ลบใบจากโปรแกรมเดิม -> 400', r.body); }

    console.log('สถานะทั้งใบ (cascade รายบรรทัด)');
    r = await call('doc', { no: null, h: H, lines: [line({ desc: 'X' }), line({ desc: 'Y' })] });
    const q3 = r.body.no;
    r = await allowSend(q3);
    r = await call('revision', { no: q3 });
    d = await doc(q3);
    ok(r.status === 200 && d.st === 'WAIT' && d.unsentRev === true, 'หลัง Revision ใบที่รอ PO ส่งฉบับแก้ไขได้', { st: d.st, unsent: d.unsentRev });
    r = await call('status', { no: q3, st: 'SUBMIT' });
    ok(r.status === 400 && /Revision/.test(r.body.error || ''), 'ส่งฉบับแก้ไขก่อนทบทวนอีกครั้งไม่ได้', r.body);
    await new Promise(done => setTimeout(done, 1100));
    r = await call('review', { no: q3, scope: true, points: true, method: true, req: true, cap: true, note: 'ทบทวนหลัง Revision' });
    ok(r.status === 200 && r.body.result === 'PASS', 'ทบทวนก่อนส่งฉบับแก้ไข', r.body);
    r = await call('status', { no: q3, st: 'SUBMIT' });
    d = await doc(q3);
    ok(r.status === 200 && d.st === 'WAIT' && d.unsentRev === false, 'ส่งฉบับแก้ไขแล้ว', { st: d.st, unsent: d.unsentRev });
    r = await call('status', { no: q3, st: 'JOB', rn: 'RN-EARLY' });
    ok(r.status === 400, 'รับงานก่อนมี PO ต้องเป็นลูกค้าประจำและมีเหตุผล', r.body);
    r = await call('status', { no: q3, st: 'PO', po: 'PO-T3', poDate: L.asof });
    ok(r.status === 400 && /ไฟล์ PO/.test(r.body.error || ''), 'ได้ PO โดยไม่มีไฟล์ไม่ได้', r.body);
    r = await upload(q3, 'PO-T3.pdf');
    ok(r.status === 200 && (await doc(q3)).poFile === 'PO-T3.pdf', 'แนบไฟล์ PO -> ชื่อไฟล์บนหัวใบ', r.body);
    r = await call('status', { no: q3, st: 'PO', po: 'PO-T3', poDate: L.asof });
    d = await doc(q3);
    ok(r.status === 200 && d.st === 'PO' && d.lines.every(l => l.st === 'PO' && l.po === 'PO-T3'), 'ได้ PO ทั้งใบ -> ทุกบรรทัด PO', d.lines.map(l => [l.st, l.po]));
    r = await call('status', { no: q3, st: 'JOB', rn: 'RN-T3' });
    d = await doc(q3);
    ok(r.status === 200 && d.st === 'JOB' && d.lines.every(l => l.st === 'JOB' && l.rn === 'RN-T3'), 'รับงาน -> ทุกบรรทัด JOB + RN', d.lines.map(l => [l.st, l.rn]));
    r = await call('status', { no: q3, st: 'LOST' });
    ok(r.status === 400, 'ไม่ได้งานไม่มีเหตุผล -> 400');
    r = await call('status', { no: q3, st: 'INV' });
    ok(r.status === 400, 'ตั้ง INV เองไม่ได้ -> 400');

    console.log('สร้างจาก Recall / นำเข้าใบร่างจากหน้า Recall');
    r = await call('from-recall', { ids: [k2, k3], mode: 'qn' });
    ok(r.status === 200 && r.body.created.length >= 1, 'from-recall สร้างใบ', r.body);
    if (r.body.created && r.body.created[0]) {
      d = await doc(r.body.created[0]);
      ok(d.st === 'DRAFT' && d.lines.some(l => l.k === k2) && d.fee === 'Calibration Fee', 'ใบจาก Recall: ร่าง + บรรทัด Recall + Calibration Fee', { st: d.st, fee: d.fee });
    }
    r = await call('from-recall', { ids: [k2], mode: 'zz' });
    ok(r.status === 400, 'รูปแบบแยกใบผิด -> 400');
    await p.request().input('No', sql.NVarChar(30), TEST_DRAFT).input('C', sql.NVarChar(20), cid).query(`
      INSERT dbo.Rc_NewQuotation (NewQNNo, SplitMode, EndUserName, SaleName, ItemCount, EstAmount, QStatus, CreatedBy)
      VALUES (@No, 'QN', N'Test', NULL, 2, 0, 'DRAFT', N'API Test');
      INSERT dbo.Rc_NewQuotationItem (NewQNNo, RecallID, ItemPrice) VALUES (@No, ${k4}, 100), (@No, ${k5}, 200);`);
    r = await call('import-recall-drafts', {});
    ok(r.status === 200 && r.body.created.length >= 1, 'นำเข้าใบร่างจาก Recall', r.body);
    const dr = (await p.request().query(`SELECT QStatus FROM dbo.Rc_NewQuotation WHERE NewQNNo = '${TEST_DRAFT}'`)).recordset[0];
    ok(dr && dr.QStatus === 'SENT', 'ใบร่าง Recall -> SENT', dr);
    if (r.body.created && r.body.created[0]) {
      const rm = (await p.request().input('No', sql.NVarChar(30), r.body.created[0]).query('SELECT Remarks FROM dbo.Qt_Quotation WHERE QNNo = @No')).recordset[0];
      ok(rm && rm.Remarks.includes(TEST_DRAFT), 'Remarks อ้างใบร่าง Recall', rm);
    }
    r = await call('import-recall-drafts', {});
    ok(r.status === 200 && !r.body.created.length, 'นำเข้าซ้ำ -> ไม่สร้างใหม่', r.body);

    console.log('หน้า List : บันทึกหัวใบ');
    r = await call('save', { custId: cid, custName: 'List Test', inq: L.asof, sale, amount: 1234.5, st: 'DRAFT', reqNo: 'RN-L1, RN-L2', remark: 'r' });
    const q4 = r.body.no;
    ok(r.status === 200 && q4, 'save ใบใหม่', r.body);
    let D2 = (await call('data')).body, row = D2.q.find(x => x[0] === q4);
    ok(row && row[6] === 1234.5 && row[12] && row[12].includes('RN-L1'), 'ใบใหม่อยู่ใน data พร้อม RN', row);
    r = await call('save', { no: q4, custId: cid, custName: 'List Test', inq: L.asof, sub: L.asof, sale, amount: 1234.5, st: 'LOST', reqNo: 'RN-L1' });
    ok(r.status === 400, 'LOST ไม่มีเหตุผล -> 400');
    r = await call('save', { no: q4, custId: cid, custName: 'List Test', inq: L.asof, sub: L.asof, sale, amount: 1234.5, st: 'LOST', lostReason: Object.keys(L.reasons)[0], reqNo: 'RN-L1' });
    D2 = (await call('data')).body; row = D2.q.find(x => x[0] === q4);
    ok(r.status === 200 && row && row[7] === 'LOST' && !row[12].includes('RN-L2'), 'save เปลี่ยนสถานะ LOST + แทน RN', row && [row[7], row[12]]);
    r = await call('hist?no=' + encodeURIComponent(q4));
    ok(r.status === 200 && r.body.length >= 1, 'GET hist', r.body);

    console.log('ข้อมูลประกอบ');
    r = await call('customer?cid=' + encodeURIComponent(cid));
    ok(r.status === 200 && r.body.cid === cid, 'GET customer', r.body.name);
    r = await call('catalog?desc=a');
    ok(r.status === 200 && Array.isArray(r.body), 'GET catalog', r.body.length);
    /* ช่องค้นหาเดียว q : ตรงกับชื่อเครื่อง รุ่น หรือยี่ห้อ */
    if (r.body.length) {
      const c = r.body.find(x => x.model && x.model !== '-') || r.body[0], key = (c.model && c.model !== '-' ? c.model : c.desc).slice(0, 6);
      const rq = await call('catalog?q=' + encodeURIComponent(key));
      ok(rq.status === 200 && rq.body.some(x => [x.desc, x.model, x.manuf].some(v => String(v || '').toLowerCase().includes(key.toLowerCase()))), 'GET catalog?q= ค้นได้ทั้งชื่อ รุ่น ยี่ห้อ', key);
    }
    r = await call('price-history?model=' + encodeURIComponent(cand[0].model || 'X'));
    ok(r.status === 200 && Array.isArray(r.body.rows) && r.body.rows.every(x => typeof x.disc === 'number' && typeof x.up === 'number'), 'GET price-history มีส่วนลดรายการ', r.body.rows && r.body.rows.length);

    console.log('แบบฟอร์มใบเสนอราคา');
    const F0 = (await call('form')).body;
    r = await call('form', Object.assign({}, F0, { coTh: 'บริษัท ทดสอบ', vat: 8, saleMobile: sale + '=089-999-9999' }));
    const F1 = (await call('form')).body;
    ok(r.status === 200 && F1.coTh === 'บริษัท ทดสอบ' && +F1.vat === 8 && F1.saleMobile.includes('089-999-9999'), 'บันทึกแบบฟอร์ม + เบอร์ Sale', r.body);
    r = await call('form', Object.assign({}, F0, { vat: 120 }));
    ok(r.status === 400, 'VAT เกิน 100 -> 400');
    r = await call('form', F0);
    const F2 = (await call('form')).body;
    ok(r.status === 200 && F2.coTh === F0.coTh && F2.saleMobile === F0.saleMobile, 'บันทึกค่าเดิมกลับได้', r.body);
  } catch (e) {
    fail++; console.error('ERROR', e);
  } finally {
    console.log('คืนค่าเดิม');
    const newQN = (await p.request().query('SELECT QNNo FROM dbo.Qt_Quotation')).recordset.map(r => r.QNNo).filter(n => !oldQN.has(n));
    const qnTables = (await p.request().query(`
      SELECT t.name FROM sys.columns c JOIN sys.tables t ON t.object_id = c.object_id
      WHERE c.name = 'QNNo' AND t.name NOT IN ('Qt_Quotation','tblFormNo') AND t.name NOT LIKE 'stg[_]%' AND t.name NOT LIKE 'zz[_]%'`)).recordset.map(r => r.name);
    const list = JSON.stringify(newQN);
    /* ไฟล์แนบบนดิสก์ และแถวลูกที่ไม่มีคอลัมน์ QNNo */
    const files = (await p.request().input('L', sql.NVarChar(sql.MAX), list).query(
      'SELECT StoredPath FROM dbo.Qt_QuotationFile WHERE QNNo IN (SELECT value FROM OPENJSON(@L))')).recordset;
    const store = require('path').resolve(process.env.FILES_DIR || require('path').join(__dirname, '..', 'storage'));
    for (const f of files) { try { require('fs').unlinkSync(require('path').join(store, f.StoredPath)); } catch (_) { /* ไม่มีไฟล์ */ } }
    await p.request().input('L', sql.NVarChar(sql.MAX), list).query(`
      DELETE dbo.Qt_QuoteApprovalStep WHERE ApprovalId IN (SELECT ApprovalId FROM dbo.Qt_QuoteApproval WHERE QNNo IN (SELECT value FROM OPENJSON(@L)));
      DELETE dbo.Crm_OppHist WHERE OppID IN (SELECT OppID FROM dbo.Crm_Opportunity WHERE QNNo IN (SELECT value FROM OPENJSON(@L)));`);
    for (const t of qnTables) await p.request().input('L', sql.NVarChar(sql.MAX), list).query(`DELETE dbo.${t} WHERE QNNo IN (SELECT value FROM OPENJSON(@L))`);
    await p.request().input('L', sql.NVarChar(sql.MAX), list).query(`
      UPDATE dbo.Rc_RecallTask SET NewQNNo = NULL WHERE NewQNNo IN (SELECT value FROM OPENJSON(@L));
      DELETE dbo.Qt_Quotation WHERE QNNo IN (SELECT value FROM OPENJSON(@L));
      DELETE dbo.Rc_RecallStatusHist WHERE HistID > ${maxRcHist};`);
    const drafts = (await p.request().query('SELECT NewQNNo FROM dbo.Rc_NewQuotation')).recordset.map(r => r.NewQNNo).filter(n => !oldDrafts.has(n));
    await p.request().input('L', sql.NVarChar(sql.MAX), JSON.stringify(drafts)).query(`
      DELETE dbo.Rc_NewQuotationItem WHERE NewQNNo IN (SELECT value FROM OPENJSON(@L));
      DELETE dbo.Rc_NewQuotation WHERE NewQNNo IN (SELECT value FROM OPENJSON(@L));`);

    /* Rc_RecallTask : คืนทุกคอลัมน์ของแถวเดิม */
    const tc = (await cols(p, 'Rc_RecallTask')).filter(c => !c.is_identity && c.name !== 'RecallID').map(c => c.name);
    await p.request().query(`UPDATE t SET ${tc.map(c => `[${c}] = b.[${c}]`).join(', ')} FROM dbo.Rc_RecallTask t JOIN dbo.${BAK.task} b ON b.RecallID = t.RecallID`);
    /* แบบฟอร์ม / เบอร์ Sale : แทนทั้งตาราง */
    const fc = await cols(p, 'Qt_FormSetting'), fl = fc.map(c => `[${c.name}]`).join(', '), fid = fc.some(c => c.is_identity);
    await p.request().query(`DELETE dbo.Qt_FormSetting; ${fid ? 'SET IDENTITY_INSERT dbo.Qt_FormSetting ON;' : ''}
      INSERT dbo.Qt_FormSetting (${fl}) SELECT ${fl} FROM dbo.${BAK.form}; ${fid ? 'SET IDENTITY_INSERT dbo.Qt_FormSetting OFF;' : ''}
      DELETE dbo.Qt_SaleProfile; INSERT dbo.Qt_SaleProfile SELECT * FROM dbo.${BAK.sale};
      IF OBJECT_ID('dbo.${BAK.kpi}') IS NOT NULL
        EXEC('UPDATE p SET MobileNo = b.MobileNo FROM dbo.Kpi_SalesPerson p JOIN dbo.${BAK.kpi} b ON b.SaleName = p.SaleName');`);
    const left = (await p.request().input('L', sql.NVarChar(sql.MAX), list).query(`
      SELECT Q = (SELECT COUNT(*) FROM dbo.Qt_Quotation WHERE QNNo IN (SELECT value FROM OPENJSON(@L))),
             T = (SELECT COUNT(*) FROM dbo.Rc_RecallTask t JOIN dbo.${BAK.task} b ON b.RecallID = t.RecallID
                  WHERE ISNULL(t.NewQNNo, N'') <> ISNULL(b.NewQNNo, N'') OR t.RecallStatus <> b.RecallStatus)`)).recordset[0];
    ok(left.Q === 0 && left.T === 0, `คืนค่าเดิมครบ (ลบ QN ทดสอบ ${newQN.length} ใบ)`, left);
    for (const t of Object.values(BAK)) await p.request().query(`IF OBJECT_ID('dbo.${t}') IS NOT NULL DROP TABLE dbo.${t}`);
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    process.exit(fail ? 1 : 0);
  }
})();
