/* เครื่องมือเพิ่มยอดขายของใบเสนอราคา (ตารางและวิวใน Database/Sales_Growth.sql ขั้น 61)
   GET  /api/quotation/followup-report?sale=      ใบรอ PO ทุกใบกับสถานะการติดตาม (v_Qt_FollowState) + วินัยการติดตามราย Sale
                                                   + อีเมลที่ส่งล่าสุด และลูกค้าเปิดดูทางพอร์ทัลแล้วหรือยัง (hot = เปิดแล้วยังไม่ได้ติดต่อ)
   GET  /api/quotation/winloss?months=12&sale=    วิเคราะห์ชนะ / แพ้ : ที่มาใบ ลูกค้าใหม่ / เดิม ช่วงมูลค่า จำนวนครั้งที่ติดตาม เวลาปิด ไปป์ไลน์ตามที่มา
   GET  /api/quotation/kits?cid=                  ชุดรายการสำเร็จรูป (ทั่วไป + ของลูกค้ารายนั้น)
   POST /api/quotation/kit       { id?, name, cid?, note?, lines[], fromQn? }   สร้าง / แก้ชุด (แก้ได้เฉพาะผู้สร้างหรือผู้จัดการ)
   POST /api/quotation/kit-void  { id }            เลิกใช้ชุด
   POST /api/quotation/kit-used  { id }            นับว่าใช้ชุดนี้ (เรียงชุดที่ใช้บ่อยขึ้นก่อน)
   ขอบเขต : Sale เห็นใบของตัวเอง (Control By / ผู้แนะนำ / ลูกค้าของตัวเอง) ผู้จัดการ บัญชี ผู้ดูแลเลือก Sale ได้ */
const quoteMoney = require('../../public/shared/quote-money');

const BANDS = [['A', 'ต่ำกว่า 10,000', 10000], ['B', '10,000 – 49,999', 50000], ['C', '50,000 – 199,999', 200000], ['D', '200,000 ขึ้นไป', null]];
const SOURCE = { R: 'จาก Recall', M: 'เขียนเอง' };
const OPP_SOURCE = { REFERRAL: 'แนะนำต่อ', WEB: 'เว็บไซต์', PHONE: 'โทรเข้า', EMAIL: 'อีเมล', EXHIBITION: 'งานแสดงสินค้า', RECALL: 'Recall', EXISTING: 'ลูกค้าเดิม', AGENT: 'ตัวแทน', OTHER: 'อื่น ๆ' };
const MAX_LINES = 300;

function mount(router, ctx) {
  const { wrap, sql, pool, userOf, str, bad, scopeOf, saleKey, SK, MY_CUST, assertMine, isMgr } = ctx;
  const m2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const t = v => v == null ? '' : String(v).trim();
  const d = v => v == null ? '' : (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);
  const rate = (won, lost) => won + lost ? Math.round(won * 1000 / (won + lost)) / 10 : null;

  /* Sale เห็นของตัวเองเท่านั้น : คืน @Me (กุญแจชื่อ) และ @Pick (Sale ที่ผู้จัดการเลือกดู) */
  function who(req) {
    const sc = scopeOf(req);
    const pick = sc.seeAll ? str(req.query.sale, 100) : null;
    return { sc, me: sc.me, pick: pick ? saleKey(pick) : null, pickName: pick || '' };
  }

  /* ---------- รายงานติดตามใบเสนอราคา ---------- */
  router.get('/followup-report', wrap(async (req, res) => {
    const w = who(req);
    const q = await (await pool()).request().input('Me', sql.NVarChar(100), w.me).input('Pick', sql.NVarChar(100), w.pick).query(`
      SET NOCOUNT ON;
      SELECT f.QNNo, f.CustomerID, f.CustomerName, f.ControlBy, f.QuotationType, f.QuoPrice, f.QStatus,
             Submit = CONVERT(CHAR(10), f.SubmitDate, 23), f.Age, f.Lv, f.Touches,
             FirstC = CONVERT(CHAR(10), f.FirstContact, 23), LastC = CONVERT(CHAR(10), f.LastContact, 23),
             NextF = CONVERT(CHAR(10), f.NextFollow, 23), f.IsDue, f.Why, DueD = CONVERT(CHAR(10), f.DueDate, 23),
             Mailed = CONVERT(CHAR(16), f.MailedAt, 120), f.MailedTo,
             OpenLast = CONVERT(CHAR(16), f.OpenLast, 120), f.Opens
      FROM dbo.v_Qt_FollowState f
      WHERE (@Me IS NULL OR f.CustomerID IN ${MY_CUST} OR ${SK('f.ControlBy')} = @Me OR ${SK('f.ReferSaleName')} = @Me)
        AND (@Pick IS NULL OR ${SK('f.ControlBy')} = @Pick)
      ORDER BY f.IsDue DESC, f.QuoPrice DESC;
      SELECT DISTINCT Sale = LTRIM(RTRIM(ControlBy)) FROM dbo.v_Qt_FollowState
      WHERE NULLIF(LTRIM(RTRIM(ControlBy)), N'') IS NOT NULL ORDER BY Sale;`);
    const rows = q.recordsets[0].map(r => {
      const age = Number(r.Age) || 0, last = d(r.LastC);
      return {
        no: t(r.QNNo), cid: t(r.CustomerID), cust: t(r.CustomerName), sale: t(r.ControlBy) || '(ไม่ระบุ)', type: t(r.QuotationType),
        amount: m2(r.QuoPrice), st: r.QStatus === 'PARTIAL_PO' ? 'PARTIAL' : 'WAIT', submit: d(r.Submit), age, lv: Number(r.Lv) || 0,
        touches: Number(r.Touches) || 0, first: d(r.FirstC), last, next: d(r.NextF), due: !!r.IsDue, why: t(r.Why), dueDate: d(r.DueD),
        silent: last ? Math.round((Date.now() - new Date(last + 'T00:00:00')) / 864e5) : age,
        /* ติดต่อครั้งแรกภายใน 3 วันหลังส่ง (นับเฉพาะใบที่ส่งมาแล้ว 3 วันขึ้นไป) */
        quick: age < 3 ? null : !!(r.FirstC && (new Date(d(r.FirstC)) - new Date(d(r.Submit))) / 864e5 <= 3),
        mailed: t(r.Mailed), mailTo: t(r.MailedTo), opened: t(r.OpenLast), opens: Number(r.Opens) || 0,
        /* ลูกค้าเปิดดูใบแล้ว แต่ยังไม่มีการติดต่อตั้งแต่วันที่เปิด : ควรโทรตอนลูกค้ากำลังสนใจ */
        hot: !!r.OpenLast && (!last || last < d(r.OpenLast)),
      };
    });
    const by = new Map();
    for (const x of rows) {
      const s = by.get(x.sale) || { sale: x.sale, n: 0, amount: 0, due: 0, dueAmt: 0, never: 0, quickN: 0, quickOf: 0, touches: 0, mailed: 0, opened: 0, hot: 0 };
      s.n++; s.amount += x.amount; s.touches += x.touches;
      if (x.due) { s.due++; s.dueAmt += x.amount; }
      if (!x.touches && x.age >= 3) s.never++;
      if (x.quick != null) { s.quickOf++; if (x.quick) s.quickN++; }
      if (x.mailed) s.mailed++; if (x.opens) s.opened++; if (x.hot) s.hot++;
      by.set(x.sale, s);
    }
    const sales = [...by.values()].map(s => ({
      sale: s.sale, n: s.n, amount: m2(s.amount), due: s.due, dueAmt: m2(s.dueAmt), never: s.never,
      quickPct: s.quickOf ? Math.round(s.quickN * 1000 / s.quickOf) / 10 : null, avgTouches: s.n ? Math.round(s.touches * 10 / s.n) / 10 : 0,
      mailed: s.mailed, opened: s.opened, hot: s.hot,
    })).sort((a, b) => b.due - a.due || b.amount - a.amount);
    res.json({ ok: true, seeAll: w.sc.seeAll, sale: w.pickName, sales: w.sc.seeAll ? q.recordsets[1].map(r => r.Sale) : [], rows, bySale: sales });
  }));

  /* ---------- วิเคราะห์ชนะ / แพ้ ---------- */
  router.get('/winloss', wrap(async (req, res) => {
    const months = Math.min(Math.max(parseInt(req.query.months, 10) || 12, 1), 36);
    const w = who(req);
    const q = await (await pool()).request().input('M', sql.Int, months).input('Me', sql.NVarChar(100), w.me).input('Pick', sql.NVarChar(100), w.pick).query(`
      SET NOCOUNT ON;
      DECLARE @today DATE = CAST(GETDATE() AS DATE);
      DECLARE @from DATE = DATEADD(MONTH, -@M, @today);
      IF OBJECT_ID('tempdb..#w') IS NOT NULL DROP TABLE #w;
      SELECT q.QNNo, q.CustomerID, q.CustomerName, q.QStatus, q.SourceType, q.LostReasonCode, q.LostReason, q.ControlBy,
             Type = ISNULL(NULLIF(q.QuotationType, N''), N'Calibration'),
             Amt = ISNULL(q.QuoPrice, 0), Disc = ISNULL(q.SpecialDiscountPct, 0), q.SubmitDate, q.PODate, q.UpdatedAt,
             Won = CASE WHEN q.QStatus IN ('PARTIAL_PO','PO_RECEIVED','JOB_RECEIVED','INVOICED') THEN 1 ELSE 0 END,
             Lost = CASE WHEN q.QStatus = 'LOST' THEN 1 ELSE 0 END,
             NewCust = CASE WHEN EXISTS (SELECT 1 FROM dbo.Qt_Quotation o WHERE o.CustomerID = q.CustomerID AND o.QNNo <> q.QNNo
                                           AND o.QStatus IN ('PARTIAL_PO','PO_RECEIVED','JOB_RECEIVED','INVOICED') AND o.SubmitDate < q.SubmitDate)
                            THEN 0 ELSE 1 END,
             Touches = (SELECT COUNT(*) FROM dbo.Qt_FollowUpLog f WHERE f.QNNo = q.QNNo)
                     + (SELECT COUNT(*) FROM dbo.Crm_Activity a WHERE a.QNNo = q.QNNo AND a.VoidAt IS NULL)
      INTO #w
      FROM dbo.Qt_Quotation q
      WHERE q.SubmitDate >= @from AND q.QStatus NOT IN ('DRAFT', 'CANCELLED')
        AND (@Me IS NULL OR q.CustomerID IN ${MY_CUST} OR ${SK('q.ControlBy')} = @Me OR ${SK('q.ReferSaleName')} = @Me)
        AND (@Pick IS NULL OR ${SK('q.ControlBy')} = @Pick);
      SELECT N = COUNT(*), Won = SUM(Won), Lost = SUM(Lost), Amt = SUM(Amt), WonAmt = SUM(CASE WHEN Won = 1 THEN Amt ELSE 0 END),
             LostAmt = SUM(CASE WHEN Lost = 1 THEN Amt ELSE 0 END),
             WonDays = AVG(CASE WHEN Won = 1 AND PODate >= SubmitDate THEN CAST(DATEDIFF(DAY, SubmitDate, PODate) AS DECIMAL(9,1)) END),
             LostDays = AVG(CASE WHEN Lost = 1 AND UpdatedAt >= SubmitDate THEN CAST(DATEDIFF(DAY, SubmitDate, UpdatedAt) AS DECIMAL(9,1)) END),
             WonDisc = AVG(CASE WHEN Won = 1 THEN CAST(Disc AS DECIMAL(9,2)) END), LostDisc = AVG(CASE WHEN Lost = 1 THEN CAST(Disc AS DECIMAL(9,2)) END),
             FromDate = CONVERT(CHAR(10), @from, 23)
      FROM #w;
      SELECT K = ISNULL(SourceType, 'M'), N = COUNT(*), Won = SUM(Won), Lost = SUM(Lost), WonAmt = SUM(CASE WHEN Won = 1 THEN Amt ELSE 0 END) FROM #w GROUP BY ISNULL(SourceType, 'M');
      SELECT K = NewCust, N = COUNT(*), Won = SUM(Won), Lost = SUM(Lost), WonAmt = SUM(CASE WHEN Won = 1 THEN Amt ELSE 0 END) FROM #w GROUP BY NewCust;
      SELECT K = CASE WHEN Amt < 10000 THEN 'A' WHEN Amt < 50000 THEN 'B' WHEN Amt < 200000 THEN 'C' ELSE 'D' END,
             N = COUNT(*), Won = SUM(Won), Lost = SUM(Lost), WonAmt = SUM(CASE WHEN Won = 1 THEN Amt ELSE 0 END),
             LostPrice = SUM(CASE WHEN Lost = 1 AND LostReasonCode IN ('PRICE', 'COMPETITOR') THEN 1 ELSE 0 END)
      FROM #w GROUP BY CASE WHEN Amt < 10000 THEN 'A' WHEN Amt < 50000 THEN 'B' WHEN Amt < 200000 THEN 'C' ELSE 'D' END;
      SELECT K = CASE WHEN Touches >= 3 THEN 3 ELSE Touches END, N = COUNT(*), Won = SUM(Won), Lost = SUM(Lost)
      FROM #w WHERE Won = 1 OR Lost = 1 GROUP BY CASE WHEN Touches >= 3 THEN 3 ELSE Touches END;
      SELECT K = Type, N = COUNT(*), Won = SUM(Won), Lost = SUM(Lost), WonAmt = SUM(CASE WHEN Won = 1 THEN Amt ELSE 0 END) FROM #w GROUP BY Type;
      SELECT K = ISNULL(w.LostReasonCode, N''), Text = ISNULL(r.ReasonText, N'ไม่ระบุเหตุผล'), N = COUNT(*), Amt = SUM(w.Amt)
      FROM #w w LEFT JOIN dbo.Rc_CancelReason r ON r.ReasonCode = w.LostReasonCode
      WHERE w.Lost = 1 GROUP BY ISNULL(w.LostReasonCode, N''), ISNULL(r.ReasonText, N'ไม่ระบุเหตุผล');
      SELECT TOP (50) w.QNNo, w.CustomerID, w.CustomerName, w.ControlBy, w.Type, w.Amt, w.Disc, w.Touches,
             Sub = CONVERT(CHAR(10), w.SubmitDate, 23), Code = w.LostReasonCode, Text = ISNULL(r.ReasonText, N'ไม่ระบุเหตุผล'), w.LostReason
      FROM #w w LEFT JOIN dbo.Rc_CancelReason r ON r.ReasonCode = w.LostReasonCode
      WHERE w.Lost = 1 ORDER BY w.Amt DESC;
      /* ไปป์ไลน์ (โอกาสขายก่อนมีใบ) ตามที่มา : ปิดแล้วในช่วง */
      SELECT K = o.Source, N = COUNT(*), Won = SUM(CASE WHEN o.Stage = 'WON' THEN 1 ELSE 0 END), Lost = SUM(CASE WHEN o.Stage = 'LOST' THEN 1 ELSE 0 END),
             OpenN = SUM(CASE WHEN o.Stage NOT IN ('WON','LOST') THEN 1 ELSE 0 END),
             Days = AVG(CASE WHEN o.ClosedAt IS NOT NULL THEN CAST(DATEDIFF(DAY, o.CreatedAt, o.ClosedAt) AS DECIMAL(9,1)) END)
      FROM dbo.Crm_Opportunity o
      WHERE o.CreatedAt >= @from
        AND (@Me IS NULL OR ${SK('o.Owner')} = @Me OR o.CustomerID IN ${MY_CUST})
        AND (@Pick IS NULL OR ${SK('o.Owner')} = @Pick)
      GROUP BY o.Source;
      SELECT DISTINCT Sale = LTRIM(RTRIM(ControlBy)) FROM dbo.Qt_Quotation WHERE NULLIF(LTRIM(RTRIM(ControlBy)), N'') IS NOT NULL ORDER BY Sale;
      DROP TABLE #w;`);
    const [[sum], src, cust, band, touch, type, lost, lostRows, opp, sales] = q.recordsets;
    const grp = (rs, label) => rs.map(r => ({ key: String(r.K), label: label(r.K), n: r.N, won: r.Won || 0, lost: r.Lost || 0,
      open: r.N - (r.Won || 0) - (r.Lost || 0), rate: rate(r.Won || 0, r.Lost || 0), wonAmt: m2(r.WonAmt) }));
    const bandOf = Object.fromEntries(BANDS.map(b => [b[0], b[1]]));
    res.json({
      ok: true, months, from: sum.FromDate, seeAll: w.sc.seeAll, sale: w.pickName, sales: w.sc.seeAll ? sales.map(r => r.Sale) : [],
      summary: {
        n: sum.N || 0, won: sum.Won || 0, lost: sum.Lost || 0, open: (sum.N || 0) - (sum.Won || 0) - (sum.Lost || 0),
        rate: rate(sum.Won || 0, sum.Lost || 0), amount: m2(sum.Amt), wonAmt: m2(sum.WonAmt), lostAmt: m2(sum.LostAmt),
        wonDays: sum.WonDays == null ? null : Number(sum.WonDays), lostDays: sum.LostDays == null ? null : Number(sum.LostDays),
        wonDisc: sum.WonDisc == null ? null : m2(sum.WonDisc), lostDisc: sum.LostDisc == null ? null : m2(sum.LostDisc),
      },
      bySource: grp(src, k => SOURCE[k] || k),
      byCustomer: grp(cust, k => (+k ? 'ลูกค้าใหม่ (ยังไม่เคยได้งาน)' : 'ลูกค้าเดิม')),
      byBand: grp(band.sort((a, b) => a.K.localeCompare(b.K)), k => bandOf[k] || k).map((x, i) => ({ ...x, lostPrice: band[i].LostPrice || 0 })),
      byTouch: grp(touch.sort((a, b) => a.K - b.K), k => (+k >= 3 ? 'ติดตาม 3 ครั้งขึ้นไป' : +k === 0 ? 'ไม่เคยติดตาม' : 'ติดตาม ' + k + ' ครั้ง')),
      byType: grp(type.sort((a, b) => b.N - a.N), k => k),
      lostReasons: lost.sort((a, b) => b.N - a.N).map(r => ({ code: t(r.K), text: t(r.Text), n: r.N, amount: m2(r.Amt) })),
      lostRows: lostRows.map(r => ({ no: t(r.QNNo), cid: t(r.CustomerID), cust: t(r.CustomerName), sale: t(r.ControlBy), type: t(r.Type),
        amount: m2(r.Amt), disc: m2(r.Disc), touches: r.Touches, submit: d(r.Sub), code: t(r.Code), reason: t(r.Text), note: t(r.LostReason) })),
      pipeline: opp.map(r => ({ key: t(r.K), label: OPP_SOURCE[t(r.K)] || t(r.K), n: r.N, won: r.Won || 0, lost: r.Lost || 0, open: r.OpenN || 0,
        rate: rate(r.Won || 0, r.Lost || 0), days: r.Days == null ? null : Number(r.Days) })).sort((a, b) => b.n - a.n),
    });
  }));

  /* ---------- ชุดรายการสำเร็จรูป ---------- */
  const cleanLine = l => {
    const s = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
    const qty = Number(l.qty), up = Number(l.up), disc = Number(l.disc || 0);
    if (!Number.isFinite(qty) || qty <= 0 || qty > 100000) bad('จำนวนในชุดรายการไม่ถูกต้อง');
    if (!Number.isFinite(up) || up < 0 || up > 1e10) bad('ราคาในชุดรายการไม่ถูกต้อง');
    if (!Number.isFinite(disc) || disc < 0 || disc > 100) bad('ส่วนลดในชุดรายการต้องอยู่ระหว่าง 0–100%');
    const x = { desc: s(l.desc, 300), manuf: s(l.manuf, 100), model: s(l.model, 100), sn: s(l.sn, 100), qty, up: m2(up), disc: m2(disc),
      calid: s(l.calid, 50), fault: s(l.fault, 300), svc: s(l.svc, 10),
      type: s(l.type, 20), anab: s(l.anab, 10), tisi: s(l.tisi, 10), cert: s(l.cert, 10) };
    if (!x.desc && !x.model) bad('ทุกบรรทัดในชุดต้องมีชื่อรายการหรือรุ่น');
    return x;
  };
  async function kitRow(id) {
    const r = (await (await pool()).request().input('Id', sql.Int, id)
      .query('SELECT KitID, CustomerID, CreatedBy, CreatedLogin, IsActive FROM dbo.Qt_Kit WHERE KitID = @Id')).recordset[0];
    if (!r) bad('ไม่พบชุดรายการ');
    return r;
  }
  const canEdit = (req, r) => isMgr(req) || (req.user && req.user.login && t(r.CreatedLogin) === req.user.login) || t(r.CreatedBy) === userOf(req);
  const idOf = v => { const x = Number(v); return Number.isInteger(x) && x > 0 ? x : bad('ไม่ระบุชุดรายการ'); };

  router.get('/kits', wrap(async (req, res) => {
    const cid = str(req.query.cid, 20);
    if (cid) await assertMine(req, cid);
    const r = await (await pool()).request().input('Cid', sql.NVarChar(20), cid).query(`
      SELECT k.KitID, k.Name, k.CustomerID, CustName = p.AccountName, k.Note, k.Lines, k.LineCount, k.Amount, k.FromQNNo,
             k.UsedCount, LastUsed = CONVERT(CHAR(10), k.LastUsedAt, 23), k.CreatedBy, k.CreatedLogin, At = CONVERT(CHAR(10), k.CreatedAt, 23)
      FROM dbo.Qt_Kit k LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = k.CustomerID
      WHERE k.IsActive = 1 AND (k.CustomerID IS NULL OR k.CustomerID = @Cid)
      ORDER BY CASE WHEN k.CustomerID IS NULL THEN 1 ELSE 0 END, k.UsedCount DESC, k.Name`);
    res.json({
      ok: true, rows: r.recordset.map(x => ({
        id: x.KitID, name: t(x.Name), cid: t(x.CustomerID), cust: t(x.CustName), note: t(x.Note), lines: JSON.parse(x.Lines || '[]'),
        n: x.LineCount, amount: m2(x.Amount), fromQn: t(x.FromQNNo), used: x.UsedCount, lastUsed: d(x.LastUsed), by: t(x.CreatedBy), at: d(x.At),
        canEdit: !!canEdit(req, x),
      })),
    });
  }));

  router.post('/kit', wrap(async (req, res) => {
    const b = req.body || {};
    const name = str(b.name, 150) || bad('กรุณาตั้งชื่อชุดรายการ');
    const cid = str(b.cid, 20);
    const note = str(b.note, 300);
    const fromQn = str(b.fromQn, 30);
    if (!Array.isArray(b.lines) || !b.lines.length) bad('ชุดรายการต้องมีอย่างน้อย 1 บรรทัด');
    if (b.lines.length > MAX_LINES) bad('ชุดรายการมีได้ไม่เกิน ' + MAX_LINES + ' บรรทัด');
    const lines = b.lines.map(cleanLine);
    const amount = lines.reduce((a, l) => a + quoteMoney.line(l), 0);
    const by = userOf(req) || bad('ไม่ทราบชื่อผู้บันทึก กรุณาเข้าระบบใหม่');
    if (cid) {
      await assertMine(req, cid);
      const ok = (await (await pool()).request().input('C', sql.NVarChar(20), cid).query('SELECT n = COUNT(*) FROM dbo.Cus_Party WHERE CustomerNo = @C')).recordset[0].n;
      if (!ok) bad('ไม่พบลูกค้า');
    }
    const id = b.id == null || b.id === '' ? null : idOf(b.id);
    if (id) {
      const r = await kitRow(id);
      if (!r.IsActive) bad('ชุดรายการนี้เลิกใช้แล้ว');
      if (!canEdit(req, r)) bad('แก้ได้เฉพาะผู้สร้างชุดหรือผู้จัดการ');
    }
    const r = await (await pool()).request()
      .input('Id', sql.Int, id).input('N', sql.NVarChar(150), name).input('C', sql.NVarChar(20), cid).input('Note', sql.NVarChar(300), note)
      .input('L', sql.NVarChar(sql.MAX), JSON.stringify(lines)).input('Cnt', sql.Int, lines.length).input('Amt', sql.Decimal(18, 2), m2(amount))
      .input('Qn', sql.NVarChar(30), fromQn).input('By', sql.NVarChar(100), by).input('Login', sql.NVarChar(100), (req.user && req.user.login) || null).query(`
        IF @Id IS NULL
          INSERT dbo.Qt_Kit (Name, CustomerID, Note, Lines, LineCount, Amount, FromQNNo, CreatedBy, CreatedLogin)
          OUTPUT inserted.KitID VALUES (@N, @C, @Note, @L, @Cnt, @Amt, @Qn, @By, @Login);
        ELSE
          UPDATE dbo.Qt_Kit SET Name = @N, CustomerID = @C, Note = @Note, Lines = @L, LineCount = @Cnt, Amount = @Amt,
                 UpdatedBy = @By, UpdatedAt = SYSDATETIME()
          OUTPUT inserted.KitID WHERE KitID = @Id AND IsActive = 1;`);
    res.json({ ok: true, id: r.recordset[0].KitID, n: lines.length, amount: m2(amount) });
  }));

  router.post('/kit-void', wrap(async (req, res) => {
    const id = idOf((req.body || {}).id);
    const r = await kitRow(id);
    if (!canEdit(req, r)) bad('เลิกใช้ได้เฉพาะผู้สร้างชุดหรือผู้จัดการ');
    await (await pool()).request().input('Id', sql.Int, id).input('By', sql.NVarChar(100), userOf(req))
      .query('UPDATE dbo.Qt_Kit SET IsActive = 0, UpdatedBy = @By, UpdatedAt = SYSDATETIME() WHERE KitID = @Id');
    res.json({ ok: true });
  }));

  router.post('/kit-used', wrap(async (req, res) => {
    const id = idOf((req.body || {}).id);
    const r = await kitRow(id);
    if (r.CustomerID) await assertMine(req, t(r.CustomerID));
    await (await pool()).request().input('Id', sql.Int, id)
      .query('UPDATE dbo.Qt_Kit SET UsedCount = UsedCount + 1, LastUsedAt = SYSDATETIME() WHERE KitID = @Id AND IsActive = 1');
    res.json({ ok: true });
  }));
}

module.exports = { mount };
