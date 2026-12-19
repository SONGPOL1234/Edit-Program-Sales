require('./_auth');   // เข้าระบบแทนผู้ใช้ทดสอบ (ดู test/_auth.js)
/* ทดสอบ : งานซ่อม (Database/Repair_Workflow.sql, modules/repair)
   สิทธิ์ ขอบเขต Sale กติกาขั้นงาน ส่ง / รับคืนผู้รับเหมา ต้นทุนจริง เวลาค้าง ซ่อมซ้ำในประกัน รายงาน หน้าลูกค้า 360 การเงิน และงานของฉัน
   สร้างใบซ่อมทดสอบ 3 ใบ แล้วลบทิ้งตอนจบ (sp_Qt_DeleteDraft)
   รัน : npm run test:repair     (BASE_URL=http://127.0.0.1:3000 ค่าเริ่มต้น) */
const { sql, pool } = require('../db');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/api/';
const USER = 'ทดสอบซ่อม';

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const H = roles => roles ? { 'X-User': encodeURIComponent(USER + ' ' + roles), 'X-Roles': roles } : { 'X-User': encodeURIComponent(USER) };
async function get(path, roles) {
  const r = await fetch(BASE + path, { headers: H(roles) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function post(path, body, roles) {
  const r = await fetch(BASE + path, { method: 'POST', headers: { ...H(roles), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const today = iso(new Date());
const SN = 'TSN-' + Date.now().toString(36).toUpperCase();

(async () => {
  const p = await pool();
  const made = [];
  const setQ = (no, st) => p.request().input('No', sql.NVarChar(30), no).input('St', sql.VarChar(12), st).query('UPDATE dbo.Qt_Quotation SET QStatus = @St WHERE QNNo = @No');
  const job = async no => (await get('repair/phase3/api/rep-requests/' + encodeURIComponent(no))).body;
  try {
    const me = (await p.request().query('SELECT TOP 1 SaleName FROM dbo.Kpi_SalesPerson WHERE IsActive = 1 ORDER BY SaleID')).recordset[0].SaleName;
    const { MY_CUST, saleKey } = require('../routes/scope');
    const mineSet = new Set((await p.request().input('Me', sql.NVarChar(100), saleKey(me)).query(`SELECT CustomerNo FROM ${MY_CUST} x`)).recordset.map(x => String(x.CustomerNo).trim()));
    const cust = (await p.request().query('SELECT CustomerNo, AccountName FROM dbo.Cus_Party WHERE IsActive = 1 ORDER BY CustomerNo')).recordset
      .find(c => !mineSet.has(String(c.CustomerNo).trim()));
    const sup = (await p.request().query('SELECT TOP 1 SupplierCode FROM dbo.Pd_Supplier WHERE Active = 1 ORDER BY SupplierCode')).recordset[0];
    const open = async () => {
      const r = await post('quotation/save', { custId: cust.CustomerNo, custName: cust.AccountName, type: 'Repair', subject: 'ทดสอบซ่อม ' + SN, amount: 10000, sale: USER, st: 'DRAFT' });
      if (r.body.no) made.push(r.body.no);
      return r.body.no;
    };
    const A = await open(), B = await open(), C = await open();
    ok(A && B && C, 'เปิดใบซ่อมทดสอบ 3 ใบ', made);

    console.log('สิทธิ์');
    for (const [path, roles, want] of [['repair/stage', 'SALE', 403], ['repair/stage', 'ACCOUNT', 403], ['crm/repair-stage', 'SALE', 403],
      ['repair/part', 'SALE', 403], ['repair/send', 'SALE', 403], ['repair/send-status', 'ACCOUNT', 403], ['repair/stage', 'STAFF', 400]]) {
      const r = await post(path, { no: A, stage: 'XX' }, roles);
      ok(r.status === want, `${roles} POST /api/${path} ได้ ${want}`, r);
    }

    console.log('Sale เห็นเฉพาะลูกค้าตัวเอง');
    const all = (await get('repair/requests', 'GM')).body.rows;
    const sale = (await get('repair/requests', 'SALE')).body.rows;
    const own = x => mineSet.has(String(x.cid || '').trim()) || saleKey(x.sale) === saleKey(me);
    ok(sale.every(own) && sale.length === all.filter(own).length, 'รายการของ Sale = ใบของลูกค้าตัวเองครบ', { sale: sale.length });
    ok(!sale.some(x => x.no === A), 'ใบของลูกค้าคนอื่นไม่ขึ้นให้ Sale');
    let r = await get('repair/costs?no=' + encodeURIComponent(A), 'SALE');
    ok(r.status === 404, 'Sale เปิดต้นทุนใบของคนอื่นไม่ได้', r.status);

    console.log('ขั้นงานจริงจากสถานะใบ');
    const v = (await p.request().query(`SELECT Bad = SUM(CASE WHEN RecStage IS NULL AND QStatus = 'INVOICED' AND Stage <> 'BILL' THEN 1
      WHEN RecStage IS NULL AND QStatus IN ('LOST','CANCELLED') AND Stage <> 'CANCEL' THEN 1 WHEN Stage IN ('BILL','CANCEL','BACK') AND IsOpen = 1 THEN 1 ELSE 0 END) FROM dbo.v_Qt_RepairJob`)).recordset[0];
    ok(v.Bad === 0, 'ออก Invoice ครบ = วางบิล · แพ้งาน = ยกเลิก · ไม่นับเป็นงานเปิด', v);

    console.log('กติกาขั้นงาน');
    const stage = (body, roles = 'STAFF') => post('repair/stage', { no: A, ...body }, roles);
    r = await stage({ stage: 'RECV' });
    ok(r.status === 400, 'รับเครื่องต้องมีชื่อช่าง', r.body);
    r = await stage({ stage: 'RECV', tech: 'ช่างทดสอบ', model: 'Fluke 87V', serial: SN, returnDue: '2000-01-01' });
    ok(r.status === 400, 'วันนัดส่งคืนก่อนวันรับเรื่องไม่ได้', r.body);
    r = await stage({ stage: 'RECV', tech: 'ช่างทดสอบ', sender: 'ผู้ส่งทดสอบ', symptom: 'เปิดไม่ติด' });
    ok(r.status === 400, 'รับเครื่องต้องมี S/N หรือ Cal. ID', r.body);
    r = await stage({ stage: 'RECV', tech: 'ช่างทดสอบ', model: 'Fluke 87V', serial: SN, sender: 'ผู้ส่งทดสอบ', symptom: 'เปิดไม่ติด', accessories: 'สาย กล่อง', condition: 'มีรอย' });
    let j = await job(A);
    ok(r.status === 200 && j.shop === 'RECV' && j.received === today && j.serial === SN && j.tech === 'ช่างทดสอบ' && j.sender === 'ผู้ส่งทดสอบ', 'รับเครื่อง + ข้อมูลเครื่อง', j);
    r = await stage({ stage: 'BACK' });
    ok(r.status === 400, 'ส่งคืนก่อนซ่อมเสร็จไม่ได้', r.body);
    r = await stage({ stage: 'BILL' });
    ok(r.status === 400, 'ยังไม่ถึงขั้นวางบิล', r.body);
    r = await stage({ stage: 'FIX' });
    ok(r.status === 400, 'ยังไม่ได้ PO เริ่มซ่อมไม่ได้', r.body);
    r = await stage({ stage: 'CHECK' });
    ok(r.status === 200, 'ตรวจเช็คได้โดยไม่ข้ามขั้น', r.body);
    r = await stage({ stage: 'QUOTE' });
    ok(r.status === 200, 'รอลูกค้าอนุมัติ (ช่างเดิมคงอยู่)', r.body);
    r = await post('repair/send', { no: A, supplier: sup.SupplierCode }, 'STAFF');
    ok(r.status === 400, 'ยังไม่อนุมัติ ส่งผู้รับเหมาไม่ได้', r.body);
    await setQ(A, 'PO_RECEIVED');
    r = await stage({ stage: 'FIX' });
    ok(r.status === 200, 'ได้ PO แล้วเริ่มซ่อมได้', r.body);
    r = await stage({ stage: 'CHECK' });
    ok(r.status === 400, 'ถอยสถานะไม่ใส่เหตุผลไม่ได้', r.body);
    r = await stage({ stage: 'CHECK', note: 'ตรวจใหม่ พบอาการเพิ่ม' });
    ok(r.status === 200, 'ถอยสถานะพร้อมเหตุผลได้', r.body);
    await stage({ stage: 'QUOTE', note: 'ซ่อมต่อ' });
    await stage({ stage: 'FIX' });

    console.log('ผู้รับเหมาและต้นทุนจริง');
    r = await post('repair/send', { no: A, supplier: sup.SupplierCode, cost: -1 }, 'STAFF');
    ok(r.status === 400, 'ค่าซ่อมติดลบไม่ได้', r.body);
    r = await post('repair/send', { no: A, supplier: sup.SupplierCode, cost: 500, note: 'เปลี่ยนจอ' }, 'STAFF');
    const sendId = r.body.id;
    j = await job(A);
    ok(r.status === 200 && j.shop === 'PART' && /ส่งผู้รับเหมา/.test(j.shopNote), 'ส่งผู้รับเหมาแล้วขั้นงานเป็นรออะไหล่', j);
    r = await post('repair/send', { no: A, supplier: sup.SupplierCode }, 'STAFF');
    ok(r.status === 400, 'ส่งซ้ำระหว่างยังไม่รับคืนไม่ได้', r.body);
    r = await post('repair/send-status', { id: sendId, status: 'BACK' }, 'STAFF');
    j = await job(A);
    ok(r.status === 200 && j.shop === 'FIX', 'รับคืนแล้วขั้นงานกลับเป็นกำลังซ่อม', j.shop);
    r = await post('repair/send-status', { id: sendId, status: 'READY' }, 'STAFF');
    ok(r.status === 400, 'รับคืนแล้วแก้สถานะไม่ได้', r.body);
    r = await post('repair/send-status', { id: sendId, status: 'BACK', cost: 800 }, 'STAFF');
    ok(r.status === 200, 'รับคืนแล้วยังแก้ค่าซ่อมได้', r.body);
    r = await post('repair/part', { no: A, desc: 'ฟิวส์', qty: 0, unit: 10 }, 'STAFF');
    ok(r.status === 400, 'จำนวนอะไหล่ต้องมากกว่า 0', r.body);
    r = await post('repair/part', { no: A, desc: 'ฟิวส์', qty: 2, unit: 100 }, 'STAFF');
    const partId = r.body.id;
    r = await post('repair/part', { no: A, desc: 'สายวัด', qty: 1, unit: 50 }, 'STAFF');
    await post('repair/part-delete', { id: r.body.id, reason: 'ทดสอบยกเลิก' }, 'STAFF');
    r = await get('repair/costs?no=' + encodeURIComponent(A), 'ACCOUNT');
    ok(r.status === 200 && r.body.parts.length === 1 && r.body.parts[0].id === partId && r.body.sends[0].cost === 800, 'ต้นทุน : อะไหล่ 1 รายการ ค่าผู้รับเหมา 800', r.body);
    j = await job(A);
    ok(j.actualCost === 1000 && j.actualGP === 9000 && j.hasActual, 'ต้นทุนจริง 1,000 กำไรจริง 9,000', { cost: j.actualCost, gp: j.actualGP });
    r = await get('account/board', 'ACCOUNT');
    ok(r.status === 200 && r.body.repair && r.body.repair.n >= 1 && r.body.repair.cost >= 1000, 'การเงิน : กำไรงานซ่อมจากต้นทุนจริง', r.body.repair);

    console.log('เวลาค้างและงานของฉัน');
    await stage({ stage: 'DONE', returnDue: today, model: 'Fluke 87V', serial: SN });
    r = await post('repair/cal-quote', { no: A }, 'STAFF');
    ok(r.status === 200 && r.body.no, 'เปิดใบสอบเทียบต่อได้', r.body);
    if (r.body.no) made.push(r.body.no);
    await p.request().input('No', sql.NVarChar(30), A).query('UPDATE dbo.Qt_RepairStage SET StageSince = DATEADD(DAY, -30, StageSince), ReturnDue = DATEADD(DAY, -1, CAST(GETDATE() AS DATE)) WHERE QNNo = @No');
    j = await job(A);
    ok(j.late && j.stageDays === 30 && j.stageLimit > 0 && j.returnLate, 'ซ่อมเสร็จค้าง 30 วัน เกินเกณฑ์ และเลยวันนัดส่งคืน', j);
    r = await get('crm/my-work?user=' + encodeURIComponent(USER));
    ok((r.body.due || []).some(x => x.kind === 'REPAIR' && x.title === A), 'งานของฉัน : ซ่อมเสร็จแล้วยังไม่ส่งคืน', (r.body.due || []).filter(x => x.kind === 'REPAIR'));
    /* แจ้งเตือนเกิน SLA (Notify.sql) : เจ้าหน้าที่และผู้จัดการขายได้ เพราะเลยวันสัญญาคืน */
    if ((await p.request().query("SELECT ok = CASE WHEN OBJECT_DEFINITION(OBJECT_ID('dbo.sp_Sys_RefreshNotify')) LIKE '%REPAIR_LATE%' THEN 1 ELSE 0 END")).recordset[0].ok) {
      await p.request().execute('dbo.sp_Sys_RefreshNotify');
      const nr = (await p.request().input('No', sql.NVarChar(80), A).query(`
        SELECT r.RoleCode, n = COUNT(*) FROM dbo.Sys_Notify n JOIN dbo.Sys_UserRole r ON r.LoginName = n.LoginName AND r.IsActive = 1
        WHERE n.Kind = 'REPAIR_LATE' AND n.DocRef = @No GROUP BY r.RoleCode`)).recordset;
      const has = code => nr.some(x => x.RoleCode === code && x.n > 0);
      ok(has('STAFF') && has('SALES_MGR'), 'แจ้งเตือนงานซ่อมเลยวันสัญญาคืน : เจ้าหน้าที่ ผู้จัดการขาย', nr);
    }
    r = await stage({ stage: 'BACK' });
    j = await job(A);
    ok(r.status === 200 && j.back === today && !j.open && j.tat === 0 && !j.late, 'ส่งคืน : ปิดงาน มีวันส่งคืนและเวลาซ่อม', j);
    r = await stage({ stage: 'BILL' });
    ok(r.status === 400 && /Invoice/.test(r.body.error || ''), 'ยังไม่มี Invoice วางบิลไม่ได้', r.body);
    r = await get('repair/report', 'GM');
    ok(r.status === 200 && r.body.months.some(m => m.month === today.slice(0, 7) && m.n >= 1) && r.body.techs.some(t => t.tech === 'ช่างทดสอบ' && t.done >= 1), 'รายงานเวลาซ่อมรายเดือนและรายช่าง', r.body.techs);
    const fm = (r.body.models || []).find(x => x.model === 'Fluke 87V');
    ok(fm && fm.n >= 1 && fm.symptom, 'รายงานรุ่นที่เข้าซ่อมบ่อย มีอาการล่าสุด', fm);

    console.log('ซ่อมซ้ำในประกัน');
    r = await post('repair/stage', { no: B, stage: 'RECV', tech: 'ช่างทดสอบ', serial: SN, sender: 'ผู้ส่งทดสอบ', symptom: 'เสียซ้ำ' }, 'STAFF');
    j = await job(B);
    ok(r.status === 200 && j.repeatOf === A && j.repeatBack === today, 'เครื่องเดิมกลับมาภายในระยะประกัน = ซ่อมซ้ำ', j);
    r = await post('repair/stage', { no: B, stage: 'CHECK' }, 'STAFF');
    ok(r.status === 200, 'ตรวจเครื่องซ้ำได้', r.body);
    r = await post('repair/stage', { no: B, stage: 'QUOTE' }, 'STAFF');
    ok(r.status === 400, 'ซ่อมซ้ำต้องเลือกฟรีหรือคิดเงินก่อนส่งราคา', r.body);
    r = await post('repair/stage', { no: B, stage: 'QUOTE', warranty: 'C', warrantyReason: 'ลูกค้าทำตกเอง' }, 'STAFF');
    ok(r.status === 200, 'เลือกคิดเงินพร้อมเหตุผลแล้วส่งราคาได้', r.body);
    r = await get('crm/customer?cid=' + encodeURIComponent(cust.CustomerNo), 'GM');
    const rs = r.body.repairs || [];
    ok(rs.some(x => x.no === A && x.stage === 'BACK') && rs.some(x => x.no === B && x.repeatOf === A), 'ลูกค้า 360 : ประวัติซ่อมและซ่อมซ้ำ', rs.slice(0, 3));

    console.log('ใบที่แพ้งาน');
    await setQ(C, 'LOST');
    j = await job(C);
    ok(j.shop === 'CANCEL' && !j.open, 'แพ้งานไม่นับเป็นงานเปิด', j.shop);
    r = await post('repair/stage', { no: C, stage: 'RECV', tech: 'ช่างทดสอบ' }, 'STAFF');
    ok(r.status === 400, 'ใบแพ้งานบันทึกขั้นอื่นไม่ได้', r.body);
    r = await post('repair/stage', { no: C, stage: 'BACK', note: 'คืนเครื่องที่ไม่ได้ซ่อม' }, 'STAFF');
    ok(r.status === 200, 'ใบแพ้งานบันทึกส่งคืนได้', r.body);
  } catch (e) { fail++; console.log('ERROR', e); }
  finally {
    for (const no of made) {
      const pos = (await p.request().input('No', sql.NVarChar(30), no).query(`SELECT PoNo FROM dbo.Qt_RepairSend WHERE QNNo = @No AND PoNo IS NOT NULL`)).recordset;
      await p.request().input('No', sql.NVarChar(30), no).query(`DELETE dbo.Qt_RepairSend WHERE QNNo = @No; DELETE dbo.Qt_RepairPart WHERE QNNo = @No;
        UPDATE dbo.Qt_Quotation SET QStatus = 'DRAFT', SubmitDate = NULL WHERE QNNo = @No; EXEC dbo.sp_Qt_DeleteDraft @QNNo = @No;`)
        .catch(e => console.log('ลบใบทดสอบไม่ได้', no, e.message));
      for (const row of pos) {
        await p.request().input('Po', sql.VarChar(20), row.PoNo).query(`
          DELETE l FROM dbo.Pd_PurchaseOrderLine l JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = l.VendorPONo
          WHERE h.VendorPONo = @Po AND h.Status = 'DRAFT' AND h.Remark LIKE N'ค่าซ่อมผู้รับเหมา %';
          DELETE FROM dbo.Pd_PurchaseOrder WHERE VendorPONo = @Po AND Status = 'DRAFT' AND Remark LIKE N'ค่าซ่อมผู้รับเหมา %';`)
          .catch(e => console.log('ลบใบสั่งทดสอบไม่ได้', row.PoNo, e.message));
      }
    }
    console.log(`\nผล: ผ่าน ${pass} ไม่ผ่าน ${fail}`);
    await p.close();
    process.exitCode = fail ? 1 : 0;
  }
})();
