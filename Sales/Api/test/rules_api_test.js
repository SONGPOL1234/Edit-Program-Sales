require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทบทวนสัญญา อนุมัติกำไร คำขอลูกค้า ค่าคอม ภาษีขาย วงเงิน และคุณภาพ
   เขียนแล้วลบของที่ทดสอบสร้าง เฉพาะฐาน TestKit */
const { sql, pool } = require('../db');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const USER = 'API Test';
let pass = 0, fail = 0, cid = null, oldLimit, qn = null;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };

async function call(path, body) {
  const r = await fetch(BASE + path, body === undefined ? { headers: { 'X-User': encodeURIComponent(USER) } } :
    { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-User': encodeURIComponent(USER) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}

(async () => {
  const p = await pool();
  const guard = (await p.request().query("SELECT Kit = OBJECT_ID('dbo.zz_TestKit')")).recordset[0];
  if (!guard.Kit) { console.error('ไม่ใช่ฐาน TestKit'); process.exit(2); }
  try {
    const party = (await p.request().query("SELECT TOP (1) CustomerNo, CreditLimit FROM dbo.Cus_Party WHERE IsActive = 1 AND PartyType = 'USER' ORDER BY CustomerNo")).recordset[0];
    cid = party.CustomerNo;
    oldLimit = party.CreditLimit;
    const list = await call('/api/crm/customers');
    const row = list.body.rows.find(x => x.cid === cid);
    ok(list.status === 200 && row && typeof row.score === 'number' && row.segment, 'รายชื่อลูกค้ามีคะแนนสุขภาพ', row && row.segment);

    const tax = await call('/api/account/tax');
    /* เดือนที่มีแต่ใบลดหนี้อ้าง RV ภาษีขายติดลบได้ จึงตรวจแค่รูปแบบ  ยอดตรงกับวิวตรวจใน account_bridge_test.js */
    ok(tax.status === 200 && typeof tax.body.vatRate === 'number' && Array.isArray(tax.body.rows) && tax.body.rows.every(x => typeof x.vat === 'number')
      && Array.isArray(tax.body.input) && Array.isArray(tax.body.wht), 'ภาษีอ่านอย่างเดียว (ขาย ซื้อ หัก ณ ที่จ่าย)', tax.body.vatRate);
    const board = await call('/api/account/board');
    ok(board.status === 200 && board.body.training && typeof board.body.training.sales === 'number', 'แดชบอร์ดมียอดอบรม', board.body.training);

    await call('/api/account/credit', { cid, limit: 1 });
    const blocked = await call('/api/quotation/save', { custId: cid, custName: 'ทดสอบวงเงิน', amount: 1000, sale: USER, st: 'DRAFT' });
    ok(blocked.status === 400 && /วงเงิน/.test(blocked.body.error || ''), 'หนี้หรือยอดใบเกินวงเงิน เปิดใบไม่ได้', blocked.body);
    qn = blocked.body.no || null;

    const code = (await p.request().query("SELECT TOP (1) ReqCode FROM dbo.Cus_RequestItem ORDER BY SortNo")).recordset[0].ReqCode;
    const savedReq = await call('/api/crm/requests', { cid, items: [{ code, on: true, note: 'ทดสอบคำขอ' }] });
    const got = await call('/api/crm/requests?cid=' + encodeURIComponent(cid));
    ok(savedReq.status === 200 && got.body.rows.some(x => x.code === code && x.on && x.note === 'ทดสอบคำขอ'), 'บันทึกคำขอลูกค้า', savedReq.body);
    const onQuote = await call('/api/quotation/customer?cid=' + encodeURIComponent(cid));
    ok(onQuote.status === 200 && onQuote.body.requests.some(x => x.label), 'ใบเสนอราคาอ่านคำขอลูกค้า', onQuote.body.requests);
    await call('/api/crm/requests', { cid, items: [] });
    const cleared = await call('/api/crm/requests?cid=' + encodeURIComponent(cid));
    ok(cleared.body.rows.every(x => !x.on), 'ล้างคำขอได้');

    const badAgent = await call('/api/crm/commission', { agentNo: cid, userNo: cid, doc: 'T-COM', date: '2026-12-05', base: 100, pct: 5 });
    ok(badAgent.status === 400, 'ลูกค้าทั่วไปรับค่าคอมไม่ได้', badAgent.body);
    const broker = (await p.request().query("SELECT TOP (1) CustomerNo FROM dbo.Cus_Party WHERE PartyType = 'BROKER' AND IsActive = 1 ORDER BY CustomerNo")).recordset[0];
    if (broker) {
      const made = await call('/api/crm/commission', { agentNo: broker.CustomerNo, userNo: cid, doc: 'T-COM-OK', date: '2026-12-05', base: 1000, pct: 10, wht: 30 });
      const rows = await call('/api/crm/commission');
      const item = rows.body.rows.find(x => x.doc === 'T-COM-OK');
      ok(made.status === 200 && item && item.amount === 100 && item.status === 'PENDING', 'บันทึกค่าคอมตัวแทน', item);
      if (item) ok((await call('/api/crm/commission-status', { id: item.id, status: 'CANCELLED' })).status === 200, 'ยกเลิกค่าคอมที่ยังไม่อนุมัติ');
    }

    const csat = await call('/api/crm/csat', { date: '2026-12-05', cid, overall: 4, channel: 'PHONE', comment: 'ทดสอบความพึงพอใจ' });
    ok(csat.status === 200, 'บันทึกความพึงพอใจ', csat.body);
    const comp = await call('/api/crm/complaint', { date: '2026-12-05', cid, category: 'NO_RESPONSE', text: 'ทดสอบข้อร้องเรียน', status: 'OPEN' });
    ok(comp.status === 200, 'รับข้อร้องเรียน', comp.body);
    const badScore = await call('/api/crm/csat', { date: '2026-12-05', cid, overall: 9, channel: 'EMAIL' });
    ok(badScore.status === 400, 'คะแนนนอกช่วงถูกปฏิเสธ', badScore.body);
    const quality = await call('/api/crm/quality');
    ok(quality.body.surveys.some(x => x.comment === 'ทดสอบความพึงพอใจ') && quality.body.complaints.some(x => x.text === 'ทดสอบข้อร้องเรียน'), 'หน้ารายการเห็นของที่บันทึก');
    const openOne = quality.body.complaints.find(x => x.text === 'ทดสอบข้อร้องเรียน');
    const noCause = await call('/api/crm/complaint', { id: openOne && openOne.id, status: 'CLOSED' });
    ok(noCause.status === 400 && /สาเหตุ/.test(noCause.body.error || ''), 'ปิดข้อร้องเรียนโดยไม่ระบุสาเหตุไม่ได้', noCause.body);
    const closed = await call('/api/crm/complaint', { id: openOne && openOne.id, status: 'CLOSED', cause: 'ทดสอบสาเหตุ' });
    const after = await call('/api/crm/quality');
    ok(closed.status === 200 && after.body.complaints.some(x => x.id === openOne.id && x.status === 'CLOSED' && x.cause === 'ทดสอบสาเหตุ'), 'ปิดข้อร้องเรียนเมื่อมีสาเหตุ', closed.body);

    const work = await call('/api/crm/my-work');
    ok(work.status === 200 && Array.isArray(work.body.rows) && work.body.rows.every(x => x.no && x.st) && Array.isArray(work.body.due) && Array.isArray(work.body.training), 'คิวงานของฉันยังมีใบที่เปิดอยู่', work.body.error);
    const everyone = await fetch(BASE + '/api/crm/my-work').then(r => r.json());
    ok(Array.isArray(everyone.due) && everyone.due.some(x => x.kind === 'INVOICE' && x.title && /เกินกำหนด/.test(x.why || '')), 'คิวงานมีใบแจ้งหนี้ที่ต้องทวง', everyone.due && everyone.due.filter(x => x.kind === 'INVOICE').slice(0, 2));
    const detail = await call('/api/crm/customer?cid=' + encodeURIComponent(cid));
    ok(detail.status === 200 && Array.isArray(detail.body.requests) && Array.isArray(detail.body.instruments) && Array.isArray(detail.body.complaints) && Array.isArray(detail.body.agents), 'รายละเอียดลูกค้ามีคำขอ เครื่อง คะแนน และนายหน้า', detail.body.error);

    const notBroker = await call('/api/crm/agents', { agentNo: cid, userNo: cid, via: 'AGENT', remark: 'ทดสอบนายหน้า' });
    ok(notBroker.status === 400, 'ลูกค้าทั่วไปเป็นนายหน้าไม่ได้', notBroker.body);
    if (broker) {
      const linked = await call('/api/crm/agents', { agentNo: broker.CustomerNo, userNo: cid, via: 'AGENT', remark: 'ทดสอบนายหน้า' });
      const links = await call('/api/crm/agents');
      const link = links.body.rows.find(x => x.agentNo === broker.CustomerNo && x.userNo === cid);
      ok(linked.status === 200 && link && link.via === 'AGENT', 'ผูกนายหน้ากับลูกค้า', linked.body);
      const recall = await call('/api/recall/data');
      ok(recall.status === 200 && recall.body.agents && recall.body.agents[cid] && recall.body.agents[cid].no === broker.CustomerNo && recall.body.agents[cid].via === 'AGENT', 'Recall รู้ว่าต้องแจ้งนายหน้า', recall.body.agents && recall.body.agents[cid]);
      if (link) ok((await call('/api/crm/agent-end', { id: link.id })).status === 200, 'สิ้นสุดความสัมพันธ์นายหน้า');
    }
  } catch (e) {
    fail++; console.error('ERROR', e);
  } finally {
    if (cid) await p.request().input('C', sql.VarChar(20), cid).input('L', sql.Decimal(18, 2), oldLimit).query('UPDATE dbo.Cus_Party SET CreditLimit=@L WHERE CustomerNo=@C');
    if (qn) await p.request().input('N', sql.NVarChar(30), qn).query('DELETE dbo.Qt_Quotation WHERE QNNo=@N');
    await p.request().input('C', sql.NVarChar(20), cid).query(`
      DELETE dbo.Cus_Request WHERE PartyID = (SELECT PartyID FROM dbo.Cus_Party WHERE CustomerNo=@C) AND Note = N'ทดสอบคำขอ';
      DELETE dbo.Kpi_CsatSurvey WHERE CustomerID=@C AND Comment = N'ทดสอบความพึงพอใจ';
      DELETE dbo.Kpi_Complaint WHERE CustomerID=@C AND Description = N'ทดสอบข้อร้องเรียน';
      DELETE dbo.Cus_Commission WHERE DocNo = N'T-COM-OK';
      DELETE dbo.Cus_AgentLink WHERE Remark = N'ทดสอบนายหน้า';`);
    const left = cid ? (await p.request().input('C', sql.VarChar(20), cid).query('SELECT CreditLimit FROM dbo.Cus_Party WHERE CustomerNo=@C')).recordset[0].CreditLimit : null;
    ok(left === oldLimit || (left == null && oldLimit == null), 'วงเงินกลับเป็นค่าเดิม', { left, oldLimit });
    console.log(fail ? `ไม่ผ่าน ${fail} จาก ${pass + fail}` : `ผ่าน ${pass}/${pass}`);
    process.exit(fail ? 1 : 0);
  }
})().catch(e => { console.error(e); process.exit(1); });
