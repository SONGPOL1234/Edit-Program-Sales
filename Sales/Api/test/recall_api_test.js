require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ API Recall กับฐานทดสอบ (ต้องรัน npm start ไว้ก่อน)
   เขียนข้อมูลจริงผ่าน API แล้วคืนค่าเดิมทั้งหมดตอนจบ  ใช้ได้เฉพาะฐานที่สร้างจาก TestKit (มี dbo.zz_TestKit)
   รัน : npm test        (BASE_URL=http://localhost:3000 ค่าเริ่มต้น)                                    */
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/recall/';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };

async function call(path, body, user = 'API Test') {
  const r = await fetch(BASE + path, body === undefined ? { headers: { 'X-User': encodeURIComponent(user) } } :
    { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User': encodeURIComponent(user) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
async function data() {
  const d = (await call('data')).body, F = {};
  d.fields.forEach((f, i) => F[f] = i);
  const row = id => { const r = d.rows.find(r => r[F.RecallID] === id); const o = {}; d.fields.forEach((f, i) => o[f] = r && r[i]); return o; };
  return { d, row };
}

(async () => {
  const p = await pool();
  const guard = await p.request().query("SELECT DB = DB_NAME(), Kit = OBJECT_ID('dbo.zz_TestKit')");
  if (!guard.recordset[0].Kit) { console.error(`ฐาน ${guard.recordset[0].DB} ไม่ได้สร้างจาก TestKit : ไม่ทดสอบ (การทดสอบเขียนข้อมูล)`); process.exit(2); }

  /* เลือกงาน : ลูกค้าที่มีงานยังไม่ครบกำหนด >= 3 เครื่อง + งานเกินกำหนด 1 เครื่อง (ยังไม่มีการแก้ไข) */
  const pick = await p.request().query(`
    SELECT TOP 1 CustomerID FROM dbo.Rc_RecallTask t JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
    WHERE t.RecallStatus = 'OPEN' AND t.NewQNNo IS NULL AND e.CustomerID IS NOT NULL
    GROUP BY e.CustomerID HAVING COUNT(*) >= 3 ORDER BY COUNT(*) DESC, e.CustomerID;`);
  const cid = pick.recordset[0].CustomerID;
  const t = await p.request().input('c', sql.NVarChar(20), cid).query(`
    SELECT TOP 3 t.RecallID FROM dbo.Rc_RecallTask t JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
    WHERE e.CustomerID = @c AND t.RecallStatus = 'OPEN' AND t.NewQNNo IS NULL ORDER BY t.DueDate, t.RecallID;
    SELECT TOP 1 t.RecallID FROM dbo.Rc_RecallTask t WHERE t.RecallStatus = 'OVERDUE' AND t.NewQNNo IS NULL ORDER BY t.RecallID;
    SELECT TOP 1 c.ContactID FROM dbo.Cus_Contact c JOIN dbo.Cus_Party p ON p.PartyID = c.PartyID WHERE p.LegacyCustomerID = @c;`);
  const [a, b, c] = t.recordsets[0].map(r => r.RecallID), over = t.recordsets[1][0].RecallID;
  const cusContact = t.recordsets[2][0] && t.recordsets[2][0].ContactID;
  const all = [a, b, c, over];
  console.log(`ลูกค้า ${cid} งาน ${all.join(', ')}`);

  /* เก็บค่าเดิมไว้คืน */
  const idList = all.join(',');
  const snap = (await p.request().query(`
    SELECT RecallID, RecallStatus, NotifyLevel, LastNotifyDate = CONVERT(VARCHAR(10), LastNotifyDate, 23), NewQNNo, Remark, UpdatedAt = CONVERT(VARCHAR(19), UpdatedAt, 126) FROM dbo.Rc_RecallTask WHERE RecallID IN (${idList});
    SELECT e.EquipmentID, e.IsActive, e.InactiveReason FROM dbo.Rc_Equipment e WHERE e.EquipmentID IN (SELECT EquipmentID FROM dbo.Rc_RecallTask WHERE RecallID IN (${idList}));
    SELECT MaxHist = ISNULL(MAX(HistID),0) FROM dbo.Rc_RecallStatusHist;
    SELECT MaxLog = ISNULL(MAX(LogID),0) FROM dbo.Rc_ContactLog;
    SELECT MaxContact = ISNULL(MAX(ContactID),0) FROM dbo.Rc_CustomerContact;
    SELECT NewQNNo FROM dbo.Rc_NewQuotation;`)).recordsets;
  const oldQuotes = new Set(snap[5].map(r => r.NewQNNo));

  try {
    console.log('อ่านข้อมูล');
    let { d, row } = await data();
    ok(/^\d{4}-\d{2}-\d{2}$/.test(d.asof) && d.rows.length > 0, 'GET data คืนแถวและวันที่', d.rows.length);
    ok(row(a).RecallStatus === 'OPEN' && row(over).RecallStatus === 'OVERDUE', 'สถานะตั้งต้นตรงกับฐาน');

    console.log('เปลี่ยนสถานะ');
    let r = await call('status', { ids: [a], status: 'NOTIFIED' });
    ({ d, row } = await data());
    ok(r.status === 200 && row(a).RecallStatus === 'NOTIFIED' && row(a).Notified === d.asof, 'NOTIFIED + วันที่แจ้ง', r.body);
    ok(d.hist.some(h => h[0] === String(a) && h[2] === 'NOTIFIED'), 'มีประวัติเปลี่ยนสถานะ (Timeline)');
    const by = (await p.request().query(`SELECT TOP 1 ChangedBy FROM dbo.Rc_RecallStatusHist WHERE RecallID = ${a} ORDER BY HistID DESC`)).recordset[0];
    ok(by && by.ChangedBy === 'API Test', 'ChangedBy = ชื่อจาก X-User', by);

    await call('status', { ids: [over], status: 'SCHEDULED' });
    r = await call('status', { ids: [over], status: 'OPEN' });
    ({ d, row } = await data());
    ok(row(over).RecallStatus === 'OVERDUE', 'ล้างสถานะงานเลยกำหนด -> OVERDUE', row(over).RecallStatus);

    console.log('QN ใหม่ใส่เอง');
    await call('qn', { id: b, qn: 'QN-TEST/26' });
    ({ d, row } = await data());
    ok(row(b).RecallStatus === 'QUOTED' && row(b).NewQNNo === 'QN-TEST/26', 'ใส่ QN -> QUOTED');
    await call('qn', { id: b, qn: '' });
    ({ d, row } = await data());
    ok(row(b).NewQNNo === null, 'ล้าง QN');

    console.log('ใบเสนอราคาร่าง');
    await call('status', { ids: [b], status: 'OPEN' });
    r = await call('quotes', { ids: [a, b, c], mode: 'item' });
    ok(r.status === 200 && r.body.created.length === 3, 'สร้างแยกใบละเครื่อง = 3 ใบ', r.body);
    ({ d, row } = await data());
    const mine = d.quotes.filter(q => !oldQuotes.has(q.no));
    ok(mine.length === 3 && mine.every(q => q.keys.length === 1 && q.mode === 'item'), 'ใบร่างอยู่ใน data พร้อมเครื่อง');
    ok([a, b, c].every(id => row(id).RecallStatus === 'QUOTED' && /^QN-NEW/.test(row(id).NewQNNo)), 'งานเป็น QUOTED + เลข QN-NEW');
    r = await call('quotes', { ids: [a], mode: 'qn' });
    ok(r.status === 200 && r.body.created.length === 0, 'ออกซ้ำไม่ได้ (เครื่องอยู่ในใบร่างแล้ว)', r.body);
    for (const q of mine) await call('quotes/cancel', { no: q.no });
    ({ d, row } = await data());
    ok(!d.quotes.some(q => mine.some(m => m.no === q.no)), 'ยกเลิกใบร่างแล้วหายจากรายการ');
    ok([a, b, c].every(id => ['OPEN', 'OVERDUE'].includes(row(id).RecallStatus) && row(id).NewQNNo === null), 'ยกเลิกใบร่าง -> งานกลับเป็น OPEN/OVERDUE');
    r = await call('quotes', { ids: [a, b], mode: 'qn' });
    ok(r.status === 200 && r.body.created.length >= 1, 'สร้างแบบรวมตาม QN เดิม', r.body);
    for (const q of r.body.created) await call('quotes/cancel', { no: q.no });

    console.log('บันทึกการติดตาม');
    r = await call('logs', { ids: [a, b], date: d.asof, by: 'Test Sale', ch: 'PHONE', res: 'INTERESTED', next: d.asof, note: 'ทดสอบ API',
      newContact: { name: 'คุณทดสอบ API', pos: 'QA', phone: '02-111-1111', email: 'qa@example.com', recall: true } });
    ok(r.status === 200 && r.body.contactId > 0, 'บันทึก + เพิ่มผู้ติดต่อใหม่', r.body);
    ({ d, row } = await data());
    const L = d.logs.find(l => l.note === 'ทดสอบ API');
    ok(L && L.keys.length === 2 && L.person.startsWith('คุณทดสอบ API') && L.next === d.asof, 'บันทึกรวมเป็น 1 ครั้ง 2 เครื่อง', L);
    ok(row(a).RecallStatus === 'NOTIFIED' && row(b).RecallStatus === 'NOTIFIED', 'ติดต่อแล้ว -> NOTIFIED');
    ok((d.contacts[cid] || []).some(x => x.src === 'rc' && x.name === 'คุณทดสอบ API'), 'ผู้ติดต่อใหม่อยู่ในรายชื่อลูกค้า (★)');

    if (cusContact) {
      r = await call('logs', { ids: [c], date: d.asof, by: 'Test Sale', ch: 'EMAIL', res: 'REQUEST_QUOTE', contactId: 'cus:' + cusContact, note: 'ทดสอบ cus' });
      ({ d, row } = await data());
      ok(r.status === 200 && (d.contacts[cid] || []).some(x => x.src === 'rc') && d.logs.some(l => l.note === 'ทดสอบ cus' && l.personId.startsWith('rc:')),
        'เลือกผู้ติดต่อจากทะเบียนลูกค้า -> คัดลอกเข้า Rc_CustomerContact', r.body);
    }

    r = await call('logs', { ids: [c], date: d.asof, by: 'Test Sale', ch: 'PHONE', res: 'CANCEL' });
    ok(r.status === 400 && /เหตุผล/.test(r.body.error), 'ยกเลิกโดยไม่ใส่เหตุผล -> 400', r.body);
    r = await call('logs', { ids: [c], date: d.asof, by: 'Test Sale', ch: 'PHONE', res: 'CANCEL', reason: 'DISCONTINUED', note: 'ทดสอบยกเลิก' });
    ({ d, row } = await data());
    const eq = (await p.request().query(`SELECT e.IsActive FROM dbo.Rc_Equipment e JOIN dbo.Rc_RecallTask t ON t.EquipmentID = e.EquipmentID WHERE t.RecallID = ${c}`)).recordset[0];
    ok(r.status === 200 && row(c).RecallStatus === 'CANCELLED' && eq.IsActive === false, 'ยกเลิก (เลิกใช้) -> CANCELLED + ไม่ recall รอบหน้า', { r: r.body, eq });

    console.log('ข้อมูลไม่ถูกต้อง');
    ok((await call('status', { ids: [a], status: 'RECEIVED' })).status === 400, 'ตั้ง RECEIVED เองไม่ได้');
    ok((await call('status', { ids: [], status: 'OPEN' })).status === 400, 'ไม่เลือกเครื่อง -> 400');
    ok((await call('status', { ids: ['1;DROP'], status: 'OPEN' })).status === 400, 'รหัสไม่ใช่ตัวเลข -> 400');
    ok((await call('logs', { ids: [a], date: '05/12/2026', by: 'x', ch: 'PHONE', res: 'INTERESTED' })).status === 400, 'รูปแบบวันที่ผิด -> 400');
    ok((await call('quotes', { ids: [a], mode: 'xx' })).status === 400, 'รูปแบบใบเสนอราคาผิด -> 400');
    ok((await call('kpi')).status === 200, 'GET kpi (fn_Rc_KPI)');
  } finally {
    /* คืนค่าเดิม */
    const tx = new sql.Transaction(p); await tx.begin();
    const q = s => new sql.Request(tx).query(s);
    const mh = snap[2][0].MaxHist, ml = snap[3][0].MaxLog, mc = snap[4][0].MaxContact;
    await q(`DELETE FROM dbo.Rc_ContactLog WHERE LogID > ${ml};
             DELETE FROM dbo.Rc_CustomerContact WHERE ContactID > ${mc};
             DELETE FROM dbo.Rc_RecallStatusHist WHERE HistID > ${mh};
             DELETE qi FROM dbo.Rc_NewQuotationItem qi WHERE qi.NewQNNo NOT IN (${[...oldQuotes].map(n => `N'${n.replace(/'/g, "''")}'`).join(',') || "N''"});
             DELETE FROM dbo.Rc_NewQuotation WHERE NewQNNo NOT IN (${[...oldQuotes].map(n => `N'${n.replace(/'/g, "''")}'`).join(',') || "N''"});`);
    for (const s of snap[0]) {
      await new sql.Request(tx).input('id', sql.Int, s.RecallID).input('st', sql.VarChar(12), s.RecallStatus)
        .input('nl', sql.SmallInt, s.NotifyLevel).input('ln', sql.VarChar(10), s.LastNotifyDate).input('qn', sql.NVarChar(30), s.NewQNNo)
        .input('rm', sql.NVarChar(500), s.Remark).input('up', sql.VarChar(19), s.UpdatedAt)
        .query('UPDATE dbo.Rc_RecallTask SET RecallStatus=@st, NotifyLevel=@nl, LastNotifyDate=@ln, NewQNNo=@qn, Remark=@rm, UpdatedAt=@up WHERE RecallID=@id');
    }
    for (const e of snap[1]) {
      await new sql.Request(tx).input('id', sql.Int, e.EquipmentID).input('a', sql.Bit, e.IsActive).input('r', sql.NVarChar(255), e.InactiveReason)
        .query('UPDATE dbo.Rc_Equipment SET IsActive=@a, InactiveReason=@r WHERE EquipmentID=@id');
    }
    await tx.commit();
    console.log('คืนข้อมูลเดิมแล้ว');
  }
  console.log(`\nผล : ผ่าน ${pass} · ไม่ผ่าน ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
