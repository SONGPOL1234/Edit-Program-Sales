/* สัญญาบริการ คำขอลูกค้า และค่าคอมตัวแทน */
function mount(router, ctx) {
  const { wrap, sql, pool, userOf, str, num, date, bad, scopeOf, mine, assertMine, t, n, d } = ctx;

  router.get('/contracts', wrap(async (req, res) => {
    const q = await (await pool()).request().input('Me', sql.NVarChar(100), scopeOf(req).me).query(`
      SET NOCOUNT ON;
      SELECT c.ContractId, c.CustomerNo, p.AccountName, c.Title,
             StartDate = CONVERT(CHAR(10), c.StartDate, 23), EndDate = CONVERT(CHAR(10), c.EndDate, 23),
             c.Amount, NextQuote = CONVERT(CHAR(10), c.NextQuote, 23), c.Note, c.IsActive
      FROM dbo.Cus_ServiceContract c
      LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = c.CustomerNo
      WHERE ${mine('c.CustomerNo')}
      ORDER BY c.IsActive DESC, c.EndDate, c.ContractId DESC;
    `);
    res.json({
      rows: q.recordset.map(r => ({
        id: n(r.ContractId), cid: t(r.CustomerNo), name: t(r.AccountName), title: t(r.Title),
        start: d(r.StartDate), end: d(r.EndDate), amount: Math.round(n(r.Amount) * 100) / 100,
        next: d(r.NextQuote), note: t(r.Note), active: !!r.IsActive,
      })),
    });
  }));

  router.post('/contract', wrap(async (req, res) => {
    const b = req.body || {};
    const cid = str(b.cid, 20) || bad('กรุณาระบุรหัสลูกค้า');
    const title = str(b.title, 200) || bad('กรุณาใส่ชื่อสัญญา');
    await assertMine(req, cid);
    /* id = แก้สัญญาที่ยังใช้งาน (ค่าเดิมเก็บใน Cus_ServiceContractHist) */
    if (b.id != null && b.id !== '') {
      const id = num(b.id, 'สัญญา', 1);
      const own = (await (await pool()).request().input('Id', sql.Int, id).query('SELECT CustomerNo FROM dbo.Cus_ServiceContract WHERE ContractId = @Id')).recordset[0];
      if (!own) bad('ไม่พบสัญญา');
      if (String(own.CustomerNo).trim() !== cid) bad('สัญญานี้ไม่ใช่ของลูกค้ารายนี้');
      await (await pool()).request()
        .input('ContractId', sql.Int, id).input('Title', sql.NVarChar(200), title)
        .input('StartDate', sql.Date, date(b.start, 'วันเริ่ม')).input('EndDate', sql.Date, date(b.end, 'วันสิ้นสุด'))
        .input('Amount', sql.Decimal(18, 2), num(b.amount, 'มูลค่า', 0)).input('NextQuote', sql.Date, date(b.next, 'รอบใบเสนอราคา'))
        .input('Note', sql.NVarChar(400), str(b.note, 400)).input('UserName', sql.NVarChar(100), userOf(req))
        .execute('dbo.sp_Cus_UpdateContract');
      return res.json({ ok: true, id });
    }
    const r = await (await pool()).request()
      .input('CustomerNo', sql.VarChar(20), cid)
      .input('Title', sql.NVarChar(200), title)
      .input('StartDate', sql.Date, date(b.start, 'วันเริ่ม'))
      .input('EndDate', sql.Date, date(b.end, 'วันสิ้นสุด'))
      .input('Amount', sql.Decimal(18, 2), num(b.amount, 'มูลค่า', 0))
      .input('NextQuote', sql.Date, date(b.next, 'รอบใบเสนอราคา'))
      .input('Note', sql.NVarChar(400), str(b.note, 400))
      .input('UserName', sql.NVarChar(100), userOf(req))
      .output('ContractId', sql.Int)
      .execute('dbo.sp_Cus_SaveContract');
    res.json({ ok: true, id: r.output.ContractId });
  }));

  router.post('/contract-end', wrap(async (req, res) => {
    const id = num(req.body && req.body.id, 'สัญญา', 1);
    if (id == null) bad('กรุณาระบุสัญญา');
    const own = (await (await pool()).request().input('Id', sql.Int, id).query('SELECT CustomerNo FROM dbo.Cus_ServiceContract WHERE ContractId = @Id')).recordset[0];
    await assertMine(req, own && own.CustomerNo);
    await (await pool()).request()
      .input('ContractId', sql.Int, id)
      .input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Cus_EndContract');
    res.json({ ok: true });
  }));

  router.get('/requests', wrap(async (req, res) => {
    const cid = str(req.query.cid, 20) || bad('กรุณาระบุรหัสลูกค้า');
    await assertMine(req, cid);
    const q = await (await pool()).request().input('C', sql.VarChar(20), cid).query(`
      SET NOCOUNT ON;
      SELECT i.ReqCode, i.Section, i.LabelTH, i.SortNo, OnFlag = CASE WHEN r.ReqCode IS NULL THEN 0 ELSE 1 END, r.Note
      FROM dbo.Cus_RequestItem i
      LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = @C
      LEFT JOIN dbo.Cus_Request r ON r.PartyID = p.PartyID AND r.UnitID IS NULL AND r.ReqCode = i.ReqCode AND r.Mode = 'Y'
      ORDER BY i.Section, i.SortNo, i.ReqCode`);
    res.json({
      cid,
      rows: q.recordset.map(r => ({ code: t(r.ReqCode), section: t(r.Section), label: t(r.LabelTH), on: n(r.OnFlag) === 1, note: t(r.Note) || '' })),
    });
  }));

  router.post('/requests', wrap(async (req, res) => {
    const cid = str(req.body && req.body.cid, 20) || bad('กรุณาระบุรหัสลูกค้า');
    const items = Array.isArray(req.body.items) ? req.body.items : bad('รายการคำขอไม่ถูกต้อง');
    if (items.length > 200) bad('รายการคำขอมากเกินไป');
    await assertMine(req, cid);
    const clean = items.filter(x => x && x.on !== false && x.code).map(x => ({ code: String(x.code).slice(0, 30), note: x.note ? String(x.note).slice(0, 500) : '' }));
    await (await pool()).request()
      .input('CustomerNo', sql.VarChar(20), cid)
      .input('Items', sql.NVarChar(sql.MAX), JSON.stringify(clean))
      .input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Cus_SaveRequests');
    res.json({ ok: true, n: clean.length });
  }));

  router.get('/commission', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SELECT TOP (200) c.CommID, AgentNo = a.CustomerNo, AgentName = a.AccountName, a.PartyType,
             EndUserNo = u.CustomerNo, EndUserName = u.AccountName, c.DocNo,
             DocDate = CONVERT(CHAR(10), c.DocDate, 23), c.BaseAmount, c.CommPct, c.CommAmount, c.WHTAmount, c.Status,
             PaidDate = CONVERT(CHAR(10), c.PaidDate, 23)
      FROM dbo.Cus_Commission c
      JOIN dbo.Cus_Party a ON a.PartyID = c.AgentID
      JOIN dbo.Cus_Party u ON u.PartyID = c.EndUserID
      ORDER BY c.CommID DESC`);
    const round = v => Math.round(n(v) * 100) / 100;
    res.json({
      rows: q.recordset.map(r => ({
        id: n(r.CommID), agentNo: t(r.AgentNo), agent: t(r.AgentName), agentType: t(r.PartyType),
        userNo: t(r.EndUserNo), user: t(r.EndUserName), doc: t(r.DocNo), date: d(r.DocDate),
        base: round(r.BaseAmount), pct: n(r.CommPct), amount: round(r.CommAmount), wht: r.WHTAmount == null ? null : round(r.WHTAmount),
        status: t(r.Status), paid: d(r.PaidDate),
      })),
    });
  }));

  /* ค่าคอมผู้ติดต่อฝั่งลูกค้าของโปรแกรมเดิม (v_CL_Commission, Legacy_Commission.sql) อ่านอย่างเดียว
     อยู่ใต้ /commission จึงใช้สิทธิ์เดียวกัน (บัญชี / ผู้จัดการ) */
  router.get('/commission/legacy', wrap(async (req, res) => {
    const q = await (await pool()).request().query(`
      SET NOCOUNT ON;
      IF OBJECT_ID('dbo.v_CL_Commission', 'V') IS NULL BEGIN SELECT TOP 0 CommNo = ''; SELECT TOP 0 CommNo = ''; RETURN; END;
      SELECT TOP (2000) CommNo, CustomerNo, CustomerName, ContactName, ContactMobile, DocDate = CONVERT(CHAR(10), DocDate, 23), CommMonth,
             Condition, CommPct, Total, CommAmount, Vat, Grand, BankName, AccountName
      FROM dbo.v_CL_Commission ORDER BY DocDate DESC, CommNo DESC;
      SELECT l.CommNo, l.ItemNo, LineDate = CONVERT(CHAR(10), l.LineDate, 23), l.Description, l.Amount
      FROM dbo.v_CL_CommissionLine l
      WHERE l.CommNo IN (SELECT TOP (2000) CommNo FROM dbo.v_CL_Commission ORDER BY DocDate DESC, CommNo DESC)
      ORDER BY l.CommNo, l.ItemNo;`);
    const round = v => Math.round(n(v) * 100) / 100;
    const lines = {};
    (q.recordsets[1] || []).forEach(l => (lines[t(l.CommNo)] = lines[t(l.CommNo)] || []).push({ item: n(l.ItemNo), date: d(l.LineDate), desc: t(l.Description), amount: round(l.Amount) }));
    res.json({
      rows: (q.recordsets[0] || []).map(r => ({
        no: t(r.CommNo), cid: t(r.CustomerNo), cust: t(r.CustomerName), contact: t(r.ContactName), mobile: t(r.ContactMobile),
        date: d(r.DocDate), month: t(r.CommMonth), cond: t(r.Condition), pct: n(r.CommPct), total: round(r.Total),
        amount: round(r.CommAmount), vat: round(r.Vat), grand: round(r.Grand), bank: t(r.BankName), account: t(r.AccountName),
        lines: lines[t(r.CommNo)] || [],
      })),
    });
  }));

  router.post('/commission', wrap(async (req, res) => {
    const b = req.body || {};
    /* id = แก้รายการที่ยังรออนุมัติ (เลขเอกสาร / วันที่ / ฐาน / % / หัก ณ ที่จ่าย) */
    if (b.id != null && b.id !== '') {
      await (await pool()).request()
        .input('CommID', sql.Int, num(b.id, 'รายการ', 1))
        .input('DocNo', sql.NVarChar(30), str(b.doc, 30) || bad('กรุณาระบุเลขที่เอกสาร'))
        .input('DocDate', sql.Date, date(b.date, 'วันที่') || bad('กรุณาใส่วันที่'))
        .input('BaseAmount', sql.Decimal(14, 2), num(b.base, 'ฐานคำนวณ', 0))
        .input('CommPct', sql.Decimal(5, 2), num(b.pct, 'เปอร์เซ็นต์', 0, 100))
        .input('WHTAmount', sql.Decimal(14, 2), b.wht === '' || b.wht == null ? null : num(b.wht, 'หัก ณ ที่จ่าย', 0))
        .input('UserName', sql.NVarChar(100), userOf(req))
        .execute('dbo.sp_Cus_UpdateCommission');
      return res.json({ ok: true });
    }
    await (await pool()).request()
      .input('AgentNo', sql.VarChar(20), str(b.agentNo, 20) || bad('กรุณาระบุตัวแทน'))
      .input('EndUserNo', sql.VarChar(20), str(b.userNo, 20) || bad('กรุณาระบุลูกค้าปลายทาง'))
      .input('DocNo', sql.NVarChar(30), str(b.doc, 30) || bad('กรุณาระบุเลขที่เอกสาร'))
      .input('DocDate', sql.Date, date(b.date, 'วันที่') || bad('กรุณาใส่วันที่'))
      .input('BaseAmount', sql.Decimal(14, 2), num(b.base, 'ฐานคำนวณ', 0))
      .input('CommPct', sql.Decimal(5, 2), num(b.pct, 'เปอร์เซ็นต์', 0, 100))
      .input('WHTAmount', sql.Decimal(14, 2), b.wht === '' || b.wht == null ? null : num(b.wht, 'หัก ณ ที่จ่าย', 0))
      .input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Cus_SaveCommission');
    res.json({ ok: true });
  }));

  router.post('/commission-status', wrap(async (req, res) => {
    const status = str(req.body && req.body.status, 10);
    if (!['APPROVED', 'PAID', 'CANCELLED'].includes(status)) bad('สถานะค่าคอมไม่ถูกต้อง');
    const id = num(req.body.id, 'รายการ', 1);
    if (id == null) bad('กรุณาระบุรายการ');
    await (await pool()).request()
      .input('CommID', sql.Int, id)
      .input('Status', sql.VarChar(10), status)
      .input('UserName', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Cus_SetCommissionStatus');
    res.json({ ok: true });
  }));
}

module.exports = { mount };
