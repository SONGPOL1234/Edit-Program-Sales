/* API หน้าจอ Calibration Recall
   อ่าน : v_Rc_RecallList + ตาราง Rc_  ·  เขียน : เรียก stored procedure ใน Recall_System.sql เท่านั้น
   (ยกเว้นการล้างเลข QN ใหม่ ซึ่ง sp_Rc_UpdateTask ทำไม่ได้)                                         */
const express = require('express');
const { sql, pool } = require('../../db');
const { BadRequest, bad, userOf, str, date, inTran, wrap } = require('../../routes/util');
const { scopeOf, MY_CUST, SK, assertMine, Forbidden, mine } = require('../../routes/scope');
const { has, MANAGERS } = require('../../routes/auth');

const router = express.Router();

const STATUSES = ['OPEN', 'NOTIFIED', 'QUOTED', 'ACCEPTED', 'SCHEDULED', 'CANCELLED'];
const CHANNELS = ['PHONE', 'EMAIL', 'LINE', 'VISIT', 'OTHER'];
const RESULTS  = ['INTERESTED', 'REQUEST_QUOTE', 'NOT_READY', 'NO_ANSWER', 'CANCEL'];
const MODES    = { qn: 'QN', rn: 'RN', item: 'ITEM' };

/* Sale บันทึกได้เฉพาะงาน Recall ของลูกค้าตัวเอง หรือเครื่องที่ตัวเองเป็น Sale (เงื่อนไขเดียวกับตอนอ่านใน /data)
   ผู้จัดการ บัญชี ผู้ดูแล และบทบาทที่ไม่ใช่ Sale ผ่านทุกงาน  รหัสที่ไม่มีในฐานปล่อยให้ handler ตอบเอง */
async function assertRecalls(req, list) {
  const sc = scopeOf(req);
  if (sc.seeAll || !list.length) return;
  const r = await (await pool()).request()
    .input('Me', sql.NVarChar(100), sc.me).input('Ids', sql.NVarChar(sql.MAX), list.join(',')).query(`
    SELECT n = COUNT(*) FROM STRING_SPLIT(@Ids, ',') s
    JOIN dbo.Rc_RecallTask t ON t.RecallID = TRY_CAST(s.value AS INT)
    JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
    WHERE CASE WHEN EXISTS (SELECT 1 FROM ${MY_CUST} AS m(c) WHERE m.c = e.CustomerID)
                 OR ${SK('e.SaleName')} = @Me THEN 1 ELSE 0 END = 0`);
  if (r.recordset[0].n) throw new Forbidden('งาน Recall บางรายการไม่ได้อยู่ในความดูแลของคุณ');
}

function ids(list) {
  if (!Array.isArray(list) || !list.length) bad('ไม่ได้เลือกเครื่อง');
  const out = [...new Set(list.map(Number))];
  if (out.some(n => !Number.isInteger(n) || n <= 0)) bad('รหัสงาน Recall ไม่ถูกต้อง');
  if (out.length > 5000) bad('เลือกเครื่องมากเกินไป (สูงสุด 5,000)');
  return out;
}

/* ---------------------------------------------------------------------
   GET /api/recall/data   ข้อมูลทั้งหมดที่หน้าจอใช้ (โหลดครั้งเดียว แล้วกรองในเบราว์เซอร์)
   ?from=YYYY-MM-DD  จำกัด Due Date ตั้งแต่วันที่นี้ (ถ้าข้อมูลจริงมีหลายปี)
   --------------------------------------------------------------------- */
router.get('/data', wrap(async (req, res) => {
  const from = date(req.query.from, 'from');
  const r = (await pool()).request();
  r.input('From', sql.Date, from);
  r.input('Me', sql.NVarChar(100), scopeOf(req).me);
  const q = await r.query(`
    SET NOCOUNT ON;
    SELECT AsOf = CONVERT(CHAR(10), CAST(GETDATE() AS DATE), 23);
    /* Sale เห็นเฉพาะเครื่องของลูกค้าตัวเอง หรือที่ตัวเองเป็น Sale ของรายการ (@Me = NULL เห็นทั้งหมด) */
    IF OBJECT_ID('tempdb..#rc_ok') IS NOT NULL DROP TABLE #rc_ok;  /* ตารางชั่วคราวค้างใน connection ของ pool */
    SELECT l.RecallID INTO #rc_ok FROM dbo.v_Rc_RecallList l
    WHERE (@From IS NULL OR l.DueDate >= @From)
      AND (@Me IS NULL OR l.CustomerID IN ${MY_CUST} OR ${SK('l.SaleName')} = @Me);

    SELECT l.RecallID, Due = CONVERT(CHAR(10), l.DueDate, 23), l.RecallStatus,
           l.CustomerID, l.EndUserName, l.SaleName, l.CalID, l.Description, l.Model, l.Manuf, l.SerialNo,
           l.LastCertNo, LastCal = CONVERT(CHAR(10), l.LastCalDate, 23), l.LastReceiveNo, l.LastQNNo,
           l.ItemPrice, l.IsWeakKey, l.NewReceiveNo, NewCal = CONVERT(CHAR(10), rc.CalDate, 23),
           l.NewQNNo, Notified = CONVERT(CHAR(10), l.LastNotifyDate, 23)
    FROM dbo.v_Rc_RecallList l
    JOIN dbo.Rc_RecallTask t      ON t.RecallID = l.RecallID
    LEFT JOIN dbo.Rc_CalEvent rc  ON rc.CalEventID = t.ReturnCalEventID
    WHERE l.RecallID IN (SELECT RecallID FROM #rc_ok);

    SELECT h.RecallID, D = CONVERT(CHAR(10), h.ChangedAt, 23), h.ToStatus
    FROM dbo.Rc_RecallStatusHist h
    WHERE h.RecallID IN (SELECT RecallID FROM #rc_ok)
    ORDER BY h.ChangedAt, h.HistID;

    SELECT g.LogID, g.RecallID, D = CONVERT(CHAR(10), g.ContactDate, 23), g.ContactBy, g.ContactID, g.ContactPerson,
           g.Channel, g.Result, g.CancelReasonCode, g.Competitor, NextFU = CONVERT(CHAR(10), g.NextFollowUp, 23), g.Note,
           Created = CONVERT(VARCHAR(19), g.CreatedAt, 126)
    FROM dbo.Rc_ContactLog g
    WHERE g.RecallID IN (SELECT RecallID FROM #rc_ok)
    ORDER BY g.LogID;

    SELECT q.NewQNNo, q.SplitMode, q.EndUserName, q.SaleName, q.EstAmount, Created = CONVERT(CHAR(10), q.CreatedAt, 23)
    FROM dbo.Rc_NewQuotation q WHERE q.QStatus = 'DRAFT'   -- SENT = นำเข้าเป็นใบเสนอราคาจริงในหน้า Quotation List แล้ว
      AND (@Me IS NULL OR ${SK('q.SaleName')} = @Me
           OR EXISTS (SELECT 1 FROM dbo.Rc_NewQuotationItem qi WHERE qi.NewQNNo = q.NewQNNo AND qi.RecallID IN (SELECT RecallID FROM #rc_ok)))
    ORDER BY q.NewQNNo;

    SELECT qi.NewQNNo, qi.RecallID
    FROM dbo.Rc_NewQuotationItem qi JOIN dbo.Rc_NewQuotation q ON q.NewQNNo = qi.NewQNNo AND q.QStatus = 'DRAFT'
    WHERE qi.RecallID IN (SELECT RecallID FROM #rc_ok);

    /* ผู้ติดต่อ : ที่เคยใช้ในงาน Recall (Rc_CustomerContact) + ทะเบียนลูกค้า (Cus_Contact ถ้าติดตั้งแล้ว) */
    IF OBJECT_ID('tempdb..#rc_contact') IS NOT NULL DROP TABLE #rc_contact;  /* ตารางชั่วคราวค้างใน connection ของ pool */
    CREATE TABLE #rc_contact (Src VARCHAR(3), ContactID INT, CustomerID NVARCHAR(20), ContactName NVARCHAR(150),
                     Position NVARCHAR(100), Phone NVARCHAR(100), Email NVARCHAR(200), IsRecall BIT);
    INSERT #rc_contact SELECT 'rc', ContactID, CustomerID, ContactName, Position, Phone, Email, IsRecallContact
              FROM dbo.Rc_CustomerContact WHERE IsActive = 1 AND CustomerID IS NOT NULL AND ContactName IS NOT NULL;
    IF OBJECT_ID('dbo.Cus_Contact') IS NOT NULL AND COL_LENGTH('dbo.Cus_Party', 'LegacyCustomerID') IS NOT NULL
        EXEC sp_executesql N'
          INSERT #rc_contact SELECT ''cus'', c.ContactID, p.LegacyCustomerID, c.ContactName, c.Position,
                           COALESCE(c.Mobile, c.Phone), c.Email, c.IsRecall
          FROM dbo.Cus_Contact c JOIN dbo.Cus_Party p ON p.PartyID = c.PartyID
          WHERE c.IsActive = 1 AND p.LegacyCustomerID IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM #rc_contact x WHERE x.CustomerID = p.LegacyCustomerID AND x.ContactName = c.ContactName);';
    SELECT * FROM #rc_contact ORDER BY CustomerID, IsRecall DESC, CASE Src WHEN 'rc' THEN 0 ELSE 1 END, ContactName;

    SELECT u.CustomerNo, AgentNo = a.CustomerNo, a.AccountName, a.Phone, a.Email, l.NotifyVia
    FROM dbo.Cus_AgentLink l
    JOIN dbo.Cus_Party u ON u.PartyID = l.EndUserID
    JOIN dbo.Cus_Party a ON a.PartyID = l.AgentID
    WHERE l.EndDate IS NULL AND l.UnitID IS NULL
    ORDER BY CASE l.NotifyVia WHEN 'ENDUSER' THEN 1 ELSE 0 END, l.LinkID;
  `);
  const sets = q.recordsets;
  const [[{ AsOf }], rows, hist, logs, quotes, qitems, contacts] = sets;
  const agentRows = sets[sets.length - 1];

  /* rows เป็น array เพื่อลดขนาด : ลำดับตาม ROW_FIELDS */
  const ROW_FIELDS = ['RecallID', 'Due', 'RecallStatus', 'CustomerID', 'EndUserName', 'SaleName', 'CalID', 'Description',
    'Model', 'Manuf', 'SerialNo', 'LastCertNo', 'LastCal', 'LastReceiveNo', 'LastQNNo', 'ItemPrice', 'IsWeakKey',
    'NewReceiveNo', 'NewCal', 'NewQNNo', 'Notified'];

  /* บันทึกการติดตาม : 1 ครั้งที่กดบันทึก = หลายแถว (1 แถวต่อเครื่อง) รวมกลับเป็นรายการเดียว */
  const lg = new Map();
  for (const g of logs) {
    const k = [g.Created, g.D, g.ContactBy, g.ContactPerson, g.Channel, g.Result, g.CancelReasonCode, g.Competitor, g.NextFU, g.Note].join('\u0001');
    let L = lg.get(k);
    if (!L) {
      L = { id: g.LogID, keys: [], date: g.D, by: g.ContactBy, person: g.ContactPerson || '', personId: g.ContactID ? 'rc:' + g.ContactID : '',
            ch: g.Channel, res: g.Result, reason: g.CancelReasonCode || '', comp: g.Competitor || '', next: g.NextFU || '',
            note: g.Note || '', created: g.Created };
      lg.set(k, L);
    }
    L.keys.push(String(g.RecallID));
  }

  const qk = new Map();
  for (const i of qitems) { if (!qk.has(i.NewQNNo)) qk.set(i.NewQNNo, []); qk.get(i.NewQNNo).push(String(i.RecallID)); }

  const ct = {};
  for (const c of contacts) {
    (ct[c.CustomerID] = ct[c.CustomerID] || []).push({ id: c.Src + ':' + c.ContactID, name: c.ContactName, pos: c.Position || '',
      phone: c.Phone || '', email: c.Email || '', recall: !!c.IsRecall, src: c.Src });
  }

  res.json({
    asof: AsOf,
    fields: ROW_FIELDS,
    rows: rows.map(x => ROW_FIELDS.map(f => (f === 'IsWeakKey' ? (x[f] ? 1 : 0) : x[f]))),
    hist: hist.map(h => [String(h.RecallID), h.D, h.ToStatus]),
    logs: [...lg.values()].map(L => Object.assign(L, {
      canEdit: has(req.user, ...MANAGERS) || [userOf(req), req.user && req.user.saleName].filter(Boolean).includes(L.by) })),
    quotes: quotes.map(Q => ({ no: Q.NewQNNo, mode: Q.SplitMode.toLowerCase(), cust: Q.EndUserName, sale: Q.SaleName || '',
      amount: Number(Q.EstAmount), created: Q.Created, keys: qk.get(Q.NewQNNo) || [] })),
    contacts: ct,
    agents: agentRows.reduce((m, a) => {
      const no = String(a.CustomerNo);
      if (m[no] && m[no].via !== 'ENDUSER') return m;
      m[no] = { via: a.NotifyVia || 'ENDUSER', no: a.AgentNo, name: a.AccountName || '', phone: a.Phone || '', email: a.Email || '' };
      return m;
    }, {}),
  });
}));

/* ---------------------------------------------------------------------
   POST /api/recall/status   { ids:[RecallID], status }   เปลี่ยนสถานะ (dropdown / เลือกหลายเครื่อง / Kanban)
   OPEN = กลับไปรอดำเนินการ : ถ้าเลยกำหนดแล้วบันทึกเป็น OVERDUE ให้ตรงกับ sp_Rc_RunDaily
   --------------------------------------------------------------------- */
router.post('/status', wrap(async (req, res) => {
  const list = ids(req.body.ids), status = String(req.body.status || '');
  if (!STATUSES.includes(status)) bad('สถานะไม่ถูกต้อง');
  await assertRecalls(req, list);
  const by = userOf(req), remark = str(req.body.remark, 500);
  const done = await inTran(async tx => {
    let n = 0;
    for (const id of list) {
      const r = await new sql.Request(tx).input('RecallID', sql.Int, id).input('Action', sql.VarChar(12), status).query(
        `SELECT Action = CASE WHEN @Action = 'OPEN' AND DueDate < CAST(GETDATE() AS DATE) THEN 'OVERDUE' ELSE @Action END,
                RecallStatus
         FROM dbo.Rc_RecallTask WHERE RecallID = @RecallID`);
      if (!r.recordset.length || r.recordset[0].RecallStatus === 'RECEIVED') continue;
      await new sql.Request(tx)
        .input('RecallID', sql.Int, id)
        .input('Action', sql.VarChar(12), r.recordset[0].Action)
        .input('Remark', sql.NVarChar(500), remark)
        .input('ChangedBy', sql.NVarChar(100), by)
        .execute('dbo.sp_Rc_UpdateTask');
      n++;
    }
    return n;
  });
  res.json({ ok: true, updated: done });
}));

/* ---------------------------------------------------------------------
   POST /api/recall/qn   { id, qn }   ใส่เลข QN ใหม่เอง (สถานะเป็น QUOTED) / qn ว่าง = ล้างเลข
   --------------------------------------------------------------------- */
router.post('/qn', wrap(async (req, res) => {
  const [id] = ids([req.body.id]), qn = str(req.body.qn, 30);
  await assertRecalls(req, [id]);
  const p = await pool();
  if (qn) {
    await p.request().input('RecallID', sql.Int, id).input('Action', sql.VarChar(12), 'QUOTED')
      .input('NewQNNo', sql.NVarChar(30), qn).input('ChangedBy', sql.NVarChar(100), userOf(req))
      .execute('dbo.sp_Rc_UpdateTask');
  } else {
    await p.request().input('RecallID', sql.Int, id)
      .query(`UPDATE dbo.Rc_RecallTask SET NewQNNo = NULL, UpdatedAt = SYSDATETIME()
              WHERE RecallID = @RecallID AND RecallStatus <> 'RECEIVED'`);
  }
  res.json({ ok: true });
}));

/* ---------------------------------------------------------------------
   POST /api/recall/logs   บันทึกการติดตาม
   { ids, date, contactId: 'rc:12' | 'cus:34' | '', newContact:{name,pos,phone,email,recall},
     ch, res, reason, comp, next, note }
   ผู้ติดต่อ (ContactBy) = ผู้ที่เข้าระบบ (ชื่อ Sale ถ้ามี ไม่เช่นนั้นชื่อที่แสดง) ไม่รับชื่อจากหน้าจอ
   --------------------------------------------------------------------- */
router.post('/logs', wrap(async (req, res) => {
  const b = req.body, list = ids(b.ids);
  const d = date(b.date, 'วันที่ติดต่อ') || bad('กรุณาใส่วันที่ติดต่อ');
  const next = date(b.next, 'วันนัดติดตาม');
  const by = str((req.user && req.user.saleName) || userOf(req), 100) || bad('ไม่ทราบชื่อผู้บันทึก กรุณาเข้าระบบใหม่');
  if (!CHANNELS.includes(b.ch)) bad('ช่องทางไม่ถูกต้อง');
  if (!RESULTS.includes(b.res)) bad('ผลการคุยไม่ถูกต้อง');
  const reason = b.res === 'CANCEL' ? (str(b.reason, 20) || bad('กรุณาเลือกเหตุผลที่ยกเลิก')) : null;
  const comp = b.res === 'CANCEL' && reason === 'COMPETITOR' ? str(b.comp, 150) : null;
  await assertRecalls(req, list);

  const out = await inTran(async tx => {
    /* ลูกค้าของงานแรก ใช้ผูกผู้ติดต่อ */
    const c0 = (await new sql.Request(tx).input('RecallID', sql.Int, list[0])
      .query('SELECT CustomerID, EndUserName FROM dbo.v_Rc_RecallList WHERE RecallID = @RecallID')).recordset[0]
      || bad('ไม่พบงาน Recall');

    let contactId = null;
    const addContact = async c => {
      const r = await new sql.Request(tx)
        .input('CustomerID', sql.NVarChar(20), c0.CustomerID)
        .input('EndUserName', sql.NVarChar(255), c0.EndUserName)
        .input('ContactName', sql.NVarChar(150), c.name)
        .input('Position', sql.NVarChar(100), c.pos)
        .input('Phone', sql.NVarChar(50), c.phone)
        .input('Email', sql.NVarChar(200), c.email)
        .input('IsRecallContact', sql.Bit, c.recall ? 1 : 0)
        .output('ContactID', sql.Int)
        .execute('dbo.sp_Rc_AddCustomerContact');
      return r.output.ContactID;
    };
    const m = /^(rc|cus):(\d+)$/.exec(String(b.contactId || ''));
    if (b.newContact) {
      const n = b.newContact;
      const name = str(n.name, 150) || bad('กรุณาใส่ชื่อผู้ติดต่อใหม่');
      contactId = await addContact({ name, pos: str(n.pos, 100), phone: str(n.phone, 50), email: str(n.email, 200), recall: n.recall !== false });
    } else if (m && m[1] === 'rc') {
      const c = (await new sql.Request(tx).input('ContactID', sql.Int, +m[2])
        .query('SELECT CustomerID FROM dbo.Rc_CustomerContact WHERE ContactID = @ContactID')).recordset[0] || bad('ไม่พบผู้ติดต่อ');
      await assertMine(req, c.CustomerID);
      contactId = +m[2];
    } else if (m && m[1] === 'cus') {
      /* เลือกจากทะเบียนลูกค้า -> คัดลอกเข้า Rc_CustomerContact (ไม่ซ้ำชื่อ) เพื่อผูกกับบันทึก */
      const c = (await new sql.Request(tx).input('ContactID', sql.Int, +m[2]).query(
        `SELECT c.ContactName, c.Position, Phone = LEFT(COALESCE(c.Mobile, c.Phone), 50), c.Email, c.IsRecall, p.CustomerNo
         FROM dbo.Cus_Contact c JOIN dbo.Cus_Party p ON p.PartyID = c.PartyID WHERE c.ContactID = @ContactID`)).recordset[0] || bad('ไม่พบผู้ติดต่อ');
      await assertMine(req, c.CustomerNo);
      contactId = await addContact({ name: c.ContactName, pos: c.Position, phone: c.Phone, email: c.Email, recall: c.IsRecall });
    }

    await new sql.Request(tx)
      .input('RecallIDs', sql.NVarChar(sql.MAX), list.join(','))
      .input('ContactDate', sql.Date, d)
      .input('ContactBy', sql.NVarChar(100), by)
      .input('ContactID', sql.Int, contactId)
      .input('Channel', sql.VarChar(10), b.ch)
      .input('Result', sql.VarChar(15), b.res)
      .input('CancelReasonCode', sql.VarChar(20), reason)
      .input('Competitor', sql.NVarChar(150), comp)
      .input('NextFollowUp', sql.Date, next)
      .input('Note', sql.NVarChar(1000), str(b.note, 1000))
      .execute('dbo.sp_Rc_AddContactLog');
    return { contactId };
  });
  res.json({ ok: true, ...out });
}));

/* ---------------------------------------------------------------------
   POST /api/recall/quotes          { ids, mode: qn|rn|item }   ออกใบเสนอราคาร่าง
   POST /api/recall/quotes/cancel   { no }                       ยกเลิกใบร่าง
   --------------------------------------------------------------------- */
/* บันทึกติดตาม 1 ครั้ง = หลายแถว (1 แถวต่อเครื่อง) : หาแถวทั้งชุดจากแถวแรก แล้วตรวจว่าทุกเครื่องอยู่ในความดูแล */
async function logGroup(req, id) {
  if (!Number.isInteger(id) || id <= 0) bad('ไม่พบบันทึกติดต่อ');
  const r = (await (await pool()).request().input('Id', sql.Int, id).query(`
    SELECT g.LogID, g.RecallID FROM dbo.Rc_ContactLog b
    JOIN dbo.Rc_ContactLog g ON g.CreatedAt = b.CreatedAt AND g.ContactDate = b.ContactDate AND g.Result = b.Result AND g.Channel = b.Channel
     AND ISNULL(g.ContactBy, N'') = ISNULL(b.ContactBy, N'') AND ISNULL(g.ContactPerson, N'') = ISNULL(b.ContactPerson, N'')
     AND ISNULL(g.Note, N'') = ISNULL(b.Note, N'') AND ISNULL(g.NextFollowUp, '19000101') = ISNULL(b.NextFollowUp, '19000101')
    WHERE b.LogID = @Id`)).recordset;
  if (!r.length) bad('ไม่พบบันทึกติดต่อ (อาจถูกยกเลิกไปแล้ว)');
  await assertRecalls(req, r.map(x => x.RecallID));
  return r.map(x => x.LogID);
}
const logWho = req => ({ user: userOf(req), sale: (req.user && req.user.saleName) || null, mgr: has(req.user, ...MANAGERS) ? 1 : 0 });

/* POST /api/recall/logs-edit   { id, person, ch, next, note, reason }   แก้บันทึกติดตาม (ผลการคุยแก้ไม่ได้ ถ้าผิดให้บันทึกครั้งใหม่) */
router.post('/logs-edit', wrap(async (req, res) => {
  const b = req.body || {};
  if (!CHANNELS.includes(b.ch)) bad('ช่องทางไม่ถูกต้อง');
  const ids = await logGroup(req, Number(b.id)), w = logWho(req);
  await inTran(async tx => {
    for (const id of ids)
      await new sql.Request(tx).input('LogID', sql.Int, id).input('ContactPerson', sql.NVarChar(150), str(b.person, 150))
        .input('Channel', sql.VarChar(10), b.ch).input('NextFollowUp', sql.Date, date(b.next, 'นัดครั้งถัดไป'))
        .input('Note', sql.NVarChar(1000), str(b.note, 1000)).input('User', sql.NVarChar(100), w.user).input('Sale', sql.NVarChar(100), w.sale)
        .input('IsMgr', sql.Bit, w.mgr).input('Reason', sql.NVarChar(300), str(b.reason, 300))
        .execute('dbo.sp_Rc_EditContactLog');
  });
  res.json({ ok: true, n: ids.length });
}));

/* POST /api/recall/logs-void   { id, reason }   ยกเลิกบันทึกที่ลงผิด (ยกเว้นผล "ยกเลิกงาน") : ย้ายไปประวัติ */
router.post('/logs-void', wrap(async (req, res) => {
  const b = req.body || {};
  const ids = await logGroup(req, Number(b.id)), w = logWho(req);
  await inTran(async tx => {
    for (const id of ids)
      await new sql.Request(tx).input('LogID', sql.Int, id).input('Reason', sql.NVarChar(300), str(b.reason, 300))
        .input('User', sql.NVarChar(100), w.user).input('Sale', sql.NVarChar(100), w.sale).input('IsMgr', sql.Bit, w.mgr)
        .execute('dbo.sp_Rc_VoidContactLog');
  });
  res.json({ ok: true, n: ids.length });
}));

router.post('/quotes', wrap(async (req, res) => {
  const list = ids(req.body.ids), mode = MODES[req.body.mode] || bad('รูปแบบใบเสนอราคาไม่ถูกต้อง');
  await assertRecalls(req, list);
  const r = await (await pool()).request()
    .input('RecallIDs', sql.NVarChar(sql.MAX), list.join(','))
    .input('SplitMode', sql.VarChar(4), mode)
    .input('CreatedBy', sql.NVarChar(100), userOf(req))
    .execute('dbo.sp_Rc_CreateQuotation');
  res.json({ ok: true, created: (r.recordset || []).map(q => ({ no: q.NewQNNo, items: q.ItemCount, amount: Number(q.EstAmount) })) });
}));

router.post('/quotes/cancel', wrap(async (req, res) => {
  const no = str(req.body.no, 30) || bad('ไม่ระบุเลขที่ใบเสนอราคา');
  const items = (await (await pool()).request().input('No', sql.NVarChar(30), no)
    .query('SELECT DISTINCT RecallID FROM dbo.Rc_NewQuotationItem WHERE NewQNNo = @No')).recordset;
  await assertRecalls(req, items.map(x => x.RecallID));
  await (await pool()).request().input('NewQNNo', sql.NVarChar(30), no).execute('dbo.sp_Rc_CancelQuotation');
  res.json({ ok: true });
}));

/* ---------------------------------------------------------------------
   GET /api/recall/kpi?asof=YYYY-MM-DD&lostAfter=90   KPI จาก fn_Rc_KPI (ไว้ใช้กับ Dashboard)
   --------------------------------------------------------------------- */
router.get('/kpi', wrap(async (req, res) => {
  const asof = date(req.query.asof, 'asof');
  const lost = Math.max(1, Math.min(3650, parseInt(req.query.lostAfter, 10) || 90));
  const r = await (await pool()).request().input('AsOf', sql.Date, asof).input('Lost', sql.Int, lost)
    .query('SELECT * FROM dbo.fn_Rc_KPI(ISNULL(@AsOf, CAST(GETDATE() AS DATE)), @Lost)');
  res.json(r.recordset);
}));

/* ---------------------------------------------------------------------
   ลูกค้าขอนัดรอบสอบเทียบจากพอร์ทัล (Portal_Booking.sql)
   GET  /api/recall/bookings?status=   Sale เห็นเฉพาะลูกค้าตัวเอง
   POST /api/recall/booking  { id, status: CONFIRMED|DONE|CANCELLED, date, note }
        ยืนยันแล้วงาน Recall ของเครื่องในคำขอเป็น SCHEDULED (ยกเว้นที่รับเครื่องแล้ว)
   --------------------------------------------------------------------- */
const BOOK_ST = ['NEW', 'CONFIRMED', 'DONE', 'CANCELLED'];
router.get('/bookings', wrap(async (req, res) => {
  const st = req.query.status ? String(req.query.status).toUpperCase() : null;
  if (st && !BOOK_ST.includes(st)) bad('สถานะไม่ถูกต้อง');
  const sc = scopeOf(req);
  const r = await (await pool()).request().input('Me', sql.NVarChar(100), sc.seeAll ? null : sc.me).input('St', sql.VarChar(10), st).query(`
    SET NOCOUNT ON;
    IF OBJECT_ID('dbo.v_Cust_PortalBooking') IS NULL BEGIN SELECT TOP 0 BookingId = 0; RETURN; END
    SELECT TOP (500) BookingId, CustomerID, CustomerName, SaleName, PreferDate = CONVERT(CHAR(10), PreferDate, 23), Mode, ContactName, Phone, Note,
           Status, ConfirmDate = CONVERT(CHAR(10), ConfirmDate, 23), StaffNote, HandledBy, HandledAt = CONVERT(CHAR(16), HandledAt, 120),
           CreatedAt = CONVERT(CHAR(16), CreatedAt, 120), Items, CalIDs
    FROM dbo.v_Cust_PortalBooking
    WHERE (@St IS NULL OR Status = @St) AND ${mine('CustomerID')}
    ORDER BY CASE Status WHEN 'NEW' THEN 0 WHEN 'CONFIRMED' THEN 1 ELSE 2 END, BookingId DESC`);
  const tt = v => v == null ? '' : String(v).trim();
  res.json({ rows: r.recordset.filter(x => x.BookingId).map(x => ({
    id: x.BookingId, cid: tt(x.CustomerID), cust: tt(x.CustomerName), sale: tt(x.SaleName), prefer: tt(x.PreferDate), mode: tt(x.Mode),
    contact: tt(x.ContactName), phone: tt(x.Phone), note: tt(x.Note), status: tt(x.Status), confirm: tt(x.ConfirmDate) || null,
    staffNote: tt(x.StaffNote), by: tt(x.HandledBy), at: tt(x.HandledAt), created: tt(x.CreatedAt), items: x.Items, calids: tt(x.CalIDs),
  })) });
}));

router.post('/booking', wrap(async (req, res) => {
  const b = req.body || {};
  const id = Number(b.id);
  if (!Number.isInteger(id) || id <= 0) bad('ไม่ระบุคำขอนัด');
  const status = String(b.status || '').toUpperCase();
  const own = (await (await pool()).request().input('Id', sql.Int, id).query('SELECT CustomerID FROM dbo.Cust_PortalBooking WHERE BookingId = @Id')).recordset[0];
  if (!own) bad('ไม่พบคำขอนัด');
  await assertMine(req, own.CustomerID);
  const when = b.date ? date(b.date, 'วันนัด') : null;
  const by = userOf(req);
  await inTran(async tx => {
    await new sql.Request(tx).input('BookingId', sql.Int, id).input('Status', sql.VarChar(10), status)
      .input('ConfirmDate', sql.Date, when).input('StaffNote', sql.NVarChar(500), str(b.note, 500)).input('UserName', sql.NVarChar(100), by)
      .execute('dbo.sp_Cust_PortalBookingSet');
    if (status !== 'CONFIRMED') return;
    const items = await new sql.Request(tx).input('Id', sql.Int, id).query(`
      SELECT i.RecallID FROM dbo.Cust_PortalBookingItem i JOIN dbo.Rc_RecallTask t ON t.RecallID = i.RecallID
      WHERE i.BookingId = @Id AND t.RecallStatus NOT IN ('RECEIVED', 'SCHEDULED', 'CANCELLED')`);
    for (const x of items.recordset) {
      await new sql.Request(tx).input('RecallID', sql.Int, x.RecallID).input('Action', sql.VarChar(12), 'SCHEDULED')
        .input('Remark', sql.NVarChar(500), `ลูกค้าขอนัดจากพอร์ทัล #${id} นัดวันที่ ${when}`).input('ChangedBy', sql.NVarChar(100), by)
        .execute('dbo.sp_Rc_UpdateTask');
    }
  });
  res.json({ ok: true });
}));

router.BadRequest = BadRequest;   // เดิม server.js ใช้ตัวนี้ (คงไว้ให้โค้ดอื่นที่อ้างถึง)
module.exports = router;
