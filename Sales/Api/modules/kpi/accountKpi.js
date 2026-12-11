/* KPI บัญชีของผู้จัดการ : สกอร์การ์ดรายแผนก รายคน และลูกหนี้ค้างจาก v_Ac_OpenInvoice */
const express = require('express');
const { sql, pool } = require('../../db');
const { userOf, str, date, bad, wrap, inTran } = require('../../routes/util');

const router = express.Router();
const num = v => Math.round((Number(v) || 0) * 100) / 100;
const text = v => v == null ? '' : String(v).trim();
const day = v => v == null ? '' : String(v).slice(0, 10);
const BUCKETS = ['CURRENT', 'A30', 'A60', 'A90', 'A90P'];
const LETTER = { 5: 'A', 4: 'B', 3: 'C', 2: 'D', 1: 'E' };

function bandLow(pct, edges = [0.2, 0.4, 0.6, 0.8]) {
  if (pct <= edges[0]) return 5;
  if (pct <= edges[1]) return 4;
  if (pct <= edges[2]) return 3;
  if (pct <= edges[3]) return 2;
  return 1;
}
function bandHigh(pct, a, b, c, d) {
  if (pct >= a) return 5;
  if (pct >= b) return 4;
  if (pct >= c) return 3;
  if (pct >= d) return 2;
  return 1;
}
function rate(part, all) {
  return all ? Math.round(part * 10000 / all) / 100 : null;
}
function kpiItem(row) {
  let points = null;
  let score = null;
  let grade = '';
  if (row.scored && row.actual != null) {
    points = row.dir === 'L' ? bandLow(row.actual, row.low) : bandHigh(row.actual, ...(row.high || [90, 80, 70, 60]));
    grade = LETTER[points];
    score = Math.round(points / 5 * row.weight * 10) / 10;
  }
  return {
    code: row.code, name: row.name, weight: row.weight, dir: row.dir,
    formula: row.formula, target: row.target,
    actual: row.scored ? row.actual : null,
    num: row.num, den: row.den, grade, points, score,
    scored: !!(row.scored && row.actual != null),
    reason: row.scored && row.actual != null ? '' : row.reason,
  };
}
function scoreOf(items) {
  const used = items.filter(x => x.scored);
  const weightUsed = used.reduce((s, x) => s + x.weight, 0);
  const weightAll = items.reduce((s, x) => s + x.weight, 0);
  const total = Math.round(used.reduce((s, x) => s + x.score, 0) * 10) / 10;
  const pct = weightUsed ? Math.round(total * 1000 / weightUsed) / 10 : null;
  let grade = '';
  if (weightUsed >= 50 && pct != null) {
    if (pct >= 95) grade = 'A';
    else if (pct >= 85) grade = 'B';
    else if (pct >= 70) grade = 'C';
    else grade = 'D';
  }
  return { total, weightUsed, weightAll, pct, grade };
}

const BUILTIN_ORDER = ['INT_ERR', 'EXT_ERR', 'TAX_ERR', 'COLLECT', 'BAD_DEBT', 'CHASE'];
const BUILTINS = {
  INT_ERR: { name: 'ความผิดพลาดภายใน', weight: 15, dir: 'L', manual: false, numLabel: 'ใบที่จับได้ก่อนส่ง', denLabel: 'ใบแจ้งหนี้ที่ออก', formula: 'ใบที่บันทึกว่าบัญชีออกผิดก่อนส่งลูกค้า ÷ ใบแจ้งหนี้ที่ออกในปีนี้ คิดจากระบบ', target: 'ไม่เกิน 0.20%' },
  EXT_ERR: { name: 'ความผิดพลาดภายนอก', weight: 20, dir: 'L', manual: false, numLabel: 'ใบที่ถูกตีกลับ', denLabel: 'ใบแจ้งหนี้ที่ออก', formula: 'ใบที่บันทึกว่าลูกค้าหรือเซลตีกลับเพราะบัญชี ÷ ใบแจ้งหนี้ที่ออกในปีนี้ คิดจากระบบ', target: 'ไม่เกิน 0.20%' },
  TAX_ERR: { name: 'ใบกำกับภาษี', weight: 15, dir: 'L', manual: false, numLabel: 'ใบกำกับที่ออกใหม่', denLabel: 'ใบกำกับที่ออก', formula: 'ใบกำกับที่บันทึกว่าต้องออกใหม่เพราะบัญชี ÷ ใบกำกับที่ออกในปีนี้ คิดจากระบบ', target: 'ไม่เกิน 0.20%' },
  COLLECT: { name: 'เก็บเงินภายในเครดิต', weight: 25, dir: 'H', high: [90, 80, 70, 60], manual: false, numLabel: '', denLabel: '', formula: 'ใบสอบเทียบที่รับเงินไม่เกินวันครบกำหนด ÷ ใบที่ครบกำหนดในปีนี้ คิดจากระบบ', target: 'ตั้งแต่ 90%' },
  BAD_DEBT: { name: 'หนี้สูญที่บัญชีรับผิดชอบ', weight: 15, dir: 'L', low: [0.05, 0.1, 0.2, 0.3], manual: false, numLabel: 'ยอดตัดสูญ (บาท)', denLabel: 'ยอดวางบิล (บาท)', formula: 'ยอดที่อนุมัติตัดหนี้ในปีนี้ ÷ ยอดวางบิลในปีนี้ คิดจากระบบ คำขอที่ยังไม่อนุมัติไม่นับ', target: 'ไม่เกิน 0.05%' },
  CHASE: { name: 'ทวงภายใน 7 วัน', weight: 10, dir: 'H', high: [95, 90, 80, 70], manual: false, numLabel: 'ใบที่ทวงทัน', denLabel: 'ใบที่เลยกำหนด', formula: 'ใบที่เลยกำหนดและมีบันทึกทวงภายใน 7 วัน ÷ ใบที่เลยกำหนด คิดจากระบบ', target: 'ตั้งแต่ 95%' },
};

router.get('/account-kpi', wrap(async (req, res) => {
  const nowY = new Date().getFullYear();
  let year = Number(req.query.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) year = nowY;
  const db = await pool();
  const q = await db.request().input('Year', sql.Int, year).query(`
    SET NOCOUNT ON;
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    DECLARE @from DATE = DATEFROMPARTS(@Year, 1, 1);
    DECLARE @to DATE = CASE WHEN @Year = YEAR(@today) THEN @today ELSE DATEFROMPARTS(@Year, 12, 31) END;

    IF OBJECT_ID('tempdb..#open') IS NOT NULL DROP TABLE #open;
    SELECT InvoiceNo, Biz, CustomerID, CustomerName, SaleName, Amount, Due, DaysOver, IsOver
    INTO #open FROM dbo.v_Ac_OpenInvoice;

    SELECT AsOf = CONVERT(CHAR(10), @today, 23),
           YearFrom = CONVERT(CHAR(10), @from, 23), YearTo = CONVERT(CHAR(10), @to, 23),
           OpenN = COUNT(*), OpenAmt = ISNULL(SUM(Amount), 0),
           OverN = ISNULL(SUM(CASE WHEN IsOver = 1 THEN 1 ELSE 0 END), 0),
           OverAmt = ISNULL(SUM(CASE WHEN IsOver = 1 THEN Amount ELSE 0 END), 0),
           MaxDays = ISNULL(MAX(CASE WHEN IsOver = 1 THEN DaysOver END), 0),
           CurN = ISNULL(SUM(CASE WHEN IsOver = 0 THEN 1 ELSE 0 END), 0),
           CurAmt = ISNULL(SUM(CASE WHEN IsOver = 0 THEN Amount ELSE 0 END), 0)
    FROM #open;

    SELECT Bucket, n = COUNT(*), amt = SUM(Amount)
    FROM (
      SELECT Amount, Bucket = CASE WHEN IsOver = 0 THEN 'CURRENT'
                                    WHEN DaysOver <= 30 THEN 'A30'
                                    WHEN DaysOver <= 60 THEN 'A60'
                                    WHEN DaysOver <= 90 THEN 'A90'
                                    ELSE 'A90P' END
      FROM #open
    ) a
    GROUP BY Bucket;

    SELECT Sale = ISNULL(NULLIF(LTRIM(RTRIM(SaleName)), N''), N'(ไม่ระบุ)'),
           OpenN = COUNT(*), OpenAmt = SUM(Amount),
           OverN = ISNULL(SUM(CASE WHEN IsOver = 1 THEN 1 ELSE 0 END), 0),
           OverAmt = ISNULL(SUM(CASE WHEN IsOver = 1 THEN Amount ELSE 0 END), 0),
           MaxDays = ISNULL(MAX(CASE WHEN IsOver = 1 THEN DaysOver END), 0)
    FROM #open
    GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(SaleName)), N''), N'(ไม่ระบุ)');

    SELECT Biz, OpenN = COUNT(*), OpenAmt = SUM(Amount),
           OverN = ISNULL(SUM(CASE WHEN IsOver = 1 THEN 1 ELSE 0 END), 0),
           OverAmt = ISNULL(SUM(CASE WHEN IsOver = 1 THEN Amount ELSE 0 END), 0)
    FROM #open
    GROUP BY Biz;

    SELECT TOP (200) InvoiceNo, Biz, CustomerID, CustomerName, SaleName, Amount,
           Due = CONVERT(CHAR(10), Due, 23), DaysOver
    FROM #open WHERE IsOver = 1
    ORDER BY DaysOver DESC, Amount DESC;

    SELECT p.CustomerNo, Name = COALESCE(p.AccountName, p.CustomerNo),
           LimitAmt = p.CreditLimit, OpenAmt = SUM(o.Amount),
           Sale = MIN(ISNULL(NULLIF(LTRIM(RTRIM(o.SaleName)), N''), N''))
    FROM dbo.Cus_Party p
    JOIN #open o ON o.CustomerID = p.CustomerNo
    WHERE p.IsActive = 1 AND p.CreditLimit > 0
    GROUP BY p.CustomerNo, p.AccountName, p.CreditLimit
    HAVING SUM(o.Amount) > p.CreditLimit;

    /* เก็บได้ภายในเครดิต : ใบสอบเทียบที่วันครบกำหนดอยู่ในปี เทียบวันที่มีเลข RV กับวันครบกำหนด
       (DueDate ในหัว IV จริง ถ้ามี ไม่งั้นวันที่ใบ + เทอมของรหัสบนใบ นิยามเดียวกับ v_Ac_OpenInvoice) */
    ;WITH cfg AS (
      SELECT PayDays = ISNULL((SELECT TOP (1) PayFollowDays FROM dbo.St_Setting), 30)
    ), inv AS (
      SELECT InvoiceNo = t.InvoiceNo, InvoiceDate = MIN(t.InvoiceDate), CustomerID = MIN(t.CustomerID),
             Paid = CASE WHEN SUM(CASE WHEN NULLIF(LTRIM(RTRIM(t.TaxInvoiceNo)), N'') IS NULL THEN 1 ELSE 0 END) = 0 THEN 1 ELSE 0 END,
             PaidDate = MAX(CASE WHEN NULLIF(LTRIM(RTRIM(t.TaxInvoiceNo)), N'') IS NOT NULL THEN t.TaxInvoiceDate END)
      FROM dbo.St_ItemTrack t
      WHERE NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL
      GROUP BY t.InvoiceNo
    )
    SELECT DueN = COUNT(*),
           OnTime = ISNULL(SUM(CASE WHEN i.Paid = 1 AND i.PaidDate <= d.Due THEN 1 ELSE 0 END), 0),
           Late = ISNULL(SUM(CASE WHEN i.Paid = 1 AND (i.PaidDate IS NULL OR i.PaidDate > d.Due) THEN 1 ELSE 0 END), 0),
           Still = ISNULL(SUM(CASE WHEN i.Paid = 0 THEN 1 ELSE 0 END), 0)
    FROM inv i
    CROSS JOIN cfg
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = i.CustomerID
    OUTER APPLY (SELECT TOP (1) v.DueDate FROM dbo.v_CL_Invoice v WHERE v.InvoiceNo = i.InvoiceNo) h
    CROSS APPLY (SELECT Due = COALESCE(h.DueDate, DATEADD(DAY, ISNULL(p.CreditDays, cfg.PayDays), i.InvoiceDate))) d
    WHERE d.Due >= @from AND d.Due <= @to;

    IF OBJECT_ID('tempdb..#docs') IS NOT NULL DROP TABLE #docs;
    SELECT InvoiceNo, InvoiceDate, CustomerID, PaidDate, OpenLeft
    INTO #docs
    FROM (
      SELECT InvoiceNo = t.InvoiceNo, InvoiceDate = MIN(t.InvoiceDate), CustomerID = MIN(t.CustomerID),
             PaidDate = MAX(CASE WHEN NULLIF(LTRIM(RTRIM(t.TaxInvoiceNo)), N'') IS NOT NULL THEN t.TaxInvoiceDate END),
             OpenLeft = SUM(CASE WHEN NULLIF(LTRIM(RTRIM(t.TaxInvoiceNo)), N'') IS NULL THEN 1 ELSE 0 END)
      FROM dbo.St_ItemTrack t
      WHERE NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL
      GROUP BY t.InvoiceNo
      UNION ALL
      SELECT CONVERT(NVARCHAR(30), s.InvoiceNo), MIN(s.InvoiceDate), CONVERT(NVARCHAR(20), MIN(s.CustomerId)),
             CONVERT(DATE, NULL), CONVERT(INT, 1)
      FROM dbo.Pd_SaleLine s
      WHERE NOT EXISTS (SELECT 1 FROM dbo.St_ItemTrack t WHERE t.InvoiceNo = s.InvoiceNo)
      GROUP BY s.InvoiceNo
      UNION ALL
      SELECT k.InvoiceNo, MIN(COALESCE(g.InvoiceDate, c.EndDate, c.StartDate)),
             CONVERT(NVARCHAR(20), MIN(g.CustomerId)),
             MAX(CASE WHEN g.PayStatus = 'PAID' THEN g.PaidDate END),
             SUM(CASE WHEN g.PayStatus = 'INV' THEN 1 ELSE 0 END)
      FROM dbo.Tr_Registration g
      JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
      CROSS APPLY (SELECT InvoiceNo = CONVERT(NVARCHAR(30), COALESCE(NULLIF(LTRIM(RTRIM(g.InvoiceNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), g.RegId)))) k
      WHERE (g.PayStatus = 'INV' OR (g.PayStatus = 'PAID' AND g.InvoiceDate IS NOT NULL)) AND c.Status <> 'CANCEL'
      GROUP BY k.InvoiceNo
    ) d;

    SELECT Billed = ISNULL((
             SELECT SUM(x.Amt) FROM (
               /* สอบเทียบ : ยอดก่อน VAT ของหัว IV จริง หักใบลดหนี้ ถ้ามี */
               SELECT Amt = CASE WHEN hv.Net IS NOT NULL THEN hv.Net - ISNULL(hc.Diff, 0) ELSE g.Amt END
               FROM (
                 SELECT t.InvoiceNo, Amt = SUM(ISNULL(t.UnitPrice, 0))
                 FROM dbo.St_ItemTrack t
                 WHERE NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL
                 GROUP BY t.InvoiceNo
                 HAVING MIN(t.InvoiceDate) >= @from AND MIN(t.InvoiceDate) <= @to
               ) g
               OUTER APPLY (SELECT TOP (1) v.Net FROM dbo.v_CL_Invoice v WHERE v.InvoiceNo = g.InvoiceNo) hv
               OUTER APPLY (SELECT Diff = SUM(c.Diff) FROM dbo.v_CL_CreditNote c WHERE c.RefKind = 'INV' AND c.RefNo = g.InvoiceNo) hc
               UNION ALL
               SELECT SUM(s.Qty * s.UnitPrice)
               FROM dbo.Pd_SaleLine s
               WHERE NOT EXISTS (SELECT 1 FROM dbo.St_ItemTrack t2 WHERE t2.InvoiceNo = s.InvoiceNo)
               GROUP BY s.InvoiceNo
               HAVING MIN(s.InvoiceDate) >= @from AND MIN(s.InvoiceDate) <= @to
               UNION ALL
               SELECT SUM(ISNULL(g.Amount, 0))
               FROM dbo.Tr_Registration g
               JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
               WHERE (g.PayStatus = 'INV' OR (g.PayStatus = 'PAID' AND g.InvoiceDate IS NOT NULL)) AND c.Status <> 'CANCEL'
                 AND COALESCE(g.InvoiceDate, c.EndDate, c.StartDate) >= @from
                 AND COALESCE(g.InvoiceDate, c.EndDate, c.StartDate) <= @to
             ) x), 0),
           WriteN = (SELECT COUNT(*) FROM dbo.St_WriteOff WHERE Status = 'A' AND ApprovedAt >= @from AND ApprovedAt < DATEADD(DAY, 1, @to)),
           WriteAmt = (SELECT ISNULL(SUM(Amount), 0) FROM dbo.St_WriteOff WHERE Status = 'A' AND ApprovedAt >= @from AND ApprovedAt < DATEADD(DAY, 1, @to)),
           WriteAny = (SELECT COUNT(*) FROM dbo.St_WriteOff),
           LogAny = (SELECT COUNT(*) FROM dbo.Ac_CollectLog);

    SELECT ClosedN = (SELECT COUNT(*) FROM dbo.Ac_KpiClose WHERE KpiYear = @Year),
           IntN = COUNT(DISTINCT CASE WHEN e.DocKind = 'INV' AND e.Found = 'INTERNAL' AND e.Cause = 'ACCOUNT' THEN e.DocNo END),
           ExtN = COUNT(DISTINCT CASE WHEN e.DocKind = 'INV' AND e.Found = 'EXTERNAL' AND e.Cause = 'ACCOUNT' THEN e.DocNo END),
           TaxN = COUNT(DISTINCT CASE WHEN e.DocKind = 'TAX' AND e.Cause = 'ACCOUNT' THEN e.DocNo END)
    FROM dbo.Ac_DocError e
    WHERE e.DocDate >= @from AND e.DocDate <= @to;

    SELECT IssuedInv = COUNT(*)
    FROM #docs d
    WHERE d.InvoiceDate >= @from AND d.InvoiceDate <= @to;

    SELECT IssuedTax = COUNT(*)
    FROM (
      SELECT Dt = MIN(t.TaxInvoiceDate)
      FROM dbo.St_ItemTrack t
      WHERE NULLIF(LTRIM(RTRIM(t.TaxInvoiceNo)), N'') IS NOT NULL
      GROUP BY t.TaxInvoiceNo
    ) t
    WHERE t.Dt >= @from AND t.Dt <= @to;

    ;WITH cfg AS (
      SELECT PayDays = ISNULL((SELECT TOP (1) PayFollowDays FROM dbo.St_Setting), 30)
    )
    SELECT ChaseDen = COUNT(*),
           ChaseNum = ISNULL(SUM(CASE WHEN lg.FirstDate IS NOT NULL AND lg.FirstDate <= DATEADD(DAY, 7, x.Due) THEN 1 ELSE 0 END), 0)
    FROM (
      SELECT d.InvoiceNo, Due = COALESCE(h.DueDate, DATEADD(DAY, ISNULL(p.CreditDays, cfg.PayDays), d.InvoiceDate)), d.PaidDate, d.OpenLeft
      FROM #docs d
      CROSS JOIN cfg
      LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = d.CustomerID
      OUTER APPLY (SELECT TOP (1) v.DueDate FROM dbo.v_CL_Invoice v WHERE v.InvoiceNo = d.InvoiceNo) h
    ) x
    OUTER APPLY (
      SELECT FirstDate = MIN(l.ContactDate) FROM dbo.Ac_CollectLog l WHERE l.InvoiceNo = x.InvoiceNo
    ) lg
    WHERE x.Due >= @from AND x.Due <= @to AND x.Due < CAST(GETDATE() AS DATE)
      AND (x.OpenLeft > 0 OR x.PaidDate > x.Due);

    SELECT KpiMonth FROM dbo.Ac_KpiClose WHERE KpiYear = @Year ORDER BY KpiMonth;
    SELECT ErrorId, DocKind, Found, Cause, DocNo, DocDate = CONVERT(CHAR(10), DocDate, 23), Note
    FROM dbo.Ac_DocError
    WHERE DocDate >= @from AND DocDate <= @to
    ORDER BY DocDate, ErrorId;

    SELECT KpiMonth, KpiCode, PersonId, Numerator, Denominator, Note
    FROM dbo.Ac_KpiEntry
    WHERE KpiYear = @Year
    ORDER BY PersonId, KpiMonth, KpiCode;

    SELECT KpiCode, KpiName, NumLabel, DenLabel, Direction, TargetPct, Weight, IsActive, OwnerPersonId
    FROM dbo.Ac_KpiTopic
    ORDER BY TopicId;

    SELECT PersonId, PersonName, PositionName, IsActive
    FROM dbo.Ac_KpiPerson
    ORDER BY PersonName, PersonId;

    SELECT PersonId, KpiCode, Weight, IsActive
    FROM dbo.Ac_KpiAssign;

    DROP TABLE #docs;
    DROP TABLE #open;
    SET NOCOUNT OFF;
  `);
  const head = q.recordsets[0][0] || {};
  const age = new Map(q.recordsets[1].map(r => [text(r.Bucket), { n: Number(r.n) || 0, amount: num(r.amt) }]));
  const col = q.recordsets[6][0] || {};
  const dueN = Number(col.DueN) || 0;
  const onTime = Number(col.OnTime) || 0;
  const book = q.recordsets[7][0] || {};
  const closed = (q.recordsets[12] || []).map(r => Number(r.KpiMonth));
  const collectPct = dueN ? Math.round(onTime * 1000 / dueN) / 10 : null;
  const allEntries = (q.recordsets[14] || []).map(r => ({
    person: Number(r.PersonId) || 0, month: Number(r.KpiMonth), code: text(r.KpiCode),
    num: num(r.Numerator), den: num(r.Denominator), note: text(r.Note),
  }));
  const allTopics = (q.recordsets[15] || []).map(r => ({
    code: text(r.KpiCode), name: text(r.KpiName), numLabel: text(r.NumLabel), denLabel: text(r.DenLabel),
    dir: text(r.Direction), target: Number(r.TargetPct), weight: Number(r.Weight), active: !!r.IsActive,
    owner: Number(r.OwnerPersonId) || 0,
  }));
  const peopleRows = (q.recordsets[16] || []).map(r => ({
    id: Number(r.PersonId), name: text(r.PersonName), position: text(r.PositionName), active: !!r.IsActive,
  }));
  const assignRows = (q.recordsets[17] || []).map(r => ({
    person: Number(r.PersonId), code: text(r.KpiCode), weight: Number(r.Weight), active: !!r.IsActive,
  }));
  let scopeId = Number(req.query.person) || 0;
  if (!Number.isInteger(scopeId) || scopeId < 0) scopeId = 0;
  const scopeRow = peopleRows.find(p => p.id === scopeId);
  if (scopeId && !scopeRow) bad('ไม่พบผู้ถูกประเมิน');
  const savedOf = (list, code) => {
    const rows = list.filter(e => e.code === code);
    const part = rows.reduce((s, e) => s + e.num, 0);
    const all = rows.reduce((s, e) => s + e.den, 0);
    if (!rows.length) return { num: 0, den: 0, actual: null, scored: false, reason: 'ยังไม่ได้บันทึกค่า' };
    if (!(all > 0)) return { num: part, den: all, actual: null, scored: false, reason: 'ตัวหารที่บันทึกเป็นศูนย์' };
    return { num: Math.round(part * 100) / 100, den: Math.round(all * 100) / 100, actual: rate(part, all), scored: true, reason: '' };
  };
  const customItem = (t, list) => {
    const bands = t.dir === 'L'
      ? { low: [t.target, t.target * 2, t.target * 3, t.target * 4] }
      : { high: [t.target, Math.round(t.target * 90) / 100, Math.round(t.target * 80) / 100, Math.round(t.target * 70) / 100] };
    return kpiItem({
      code: t.code, name: t.name, weight: t.weight, dir: t.dir, ...bands,
      formula: `${t.numLabel} ÷ ${t.denLabel} จากค่าที่บันทึกรายเดือน`,
      target: (t.dir === 'L' ? 'ไม่เกิน ' : 'ตั้งแต่ ') + t.target + '%',
      ...savedOf(list, t.code),
    });
  };
  const errs = q.recordsets[8][0] || {};
  const issuedInv = Number((q.recordsets[9][0] || {}).IssuedInv) || 0;
  const issuedTax = Number((q.recordsets[10][0] || {}).IssuedTax) || 0;
  const chase = q.recordsets[11][0] || {};
  const chaseDen = Number(chase.ChaseDen) || 0;
  const chaseNum = Number(chase.ChaseNum) || 0;
  const billed = num(book.Billed);
  const writeAmt = num(book.WriteAmt);
  const autoOf = (code) => {
    if (code === 'INT_ERR') return { num: Number(errs.IntN) || 0, den: issuedInv, empty: 'ยังไม่มีใบแจ้งหนี้ในปีนี้' };
    if (code === 'EXT_ERR') return { num: Number(errs.ExtN) || 0, den: issuedInv, empty: 'ยังไม่มีใบแจ้งหนี้ในปีนี้' };
    if (code === 'TAX_ERR') return { num: Number(errs.TaxN) || 0, den: issuedTax, empty: 'ยังไม่มีใบกำกับในปีนี้' };
    if (code === 'BAD_DEBT') return { num: writeAmt, den: billed, empty: 'ยังไม่มียอดวางบิลในปีนี้' };
    if (code === 'CHASE') return { num: chaseNum, den: chaseDen, empty: 'ยังไม่มีใบที่เลยกำหนดในปีนี้' };
    return null;
  };
  const builtinItem = (code, weight) => {
    const b = BUILTINS[code];
    if (code === 'COLLECT') return kpiItem({
      code, name: b.name, weight, dir: 'H', high: b.high, formula: b.formula, target: b.target,
      num: onTime, den: dueN, actual: collectPct, scored: dueN > 0, reason: 'ยังไม่มีใบที่ครบกำหนดในปีนี้',
    });
    const a = autoOf(code);
    const den = a.den;
    return kpiItem({
      code, name: b.name, weight, dir: b.dir, low: b.low, high: b.high, formula: b.formula, target: b.target,
      num: a.num, den, actual: den > 0 ? rate(a.num, den) : null, scored: den > 0, reason: den > 0 ? '' : a.empty,
    });
  };
  const deptItems = () => {
    const list = allEntries.filter(e => e.person === 0);
    const items = BUILTIN_ORDER.map(code => builtinItem(code, BUILTINS[code].weight, list));
    for (const t of allTopics.filter(t => t.owner === 0 && t.active)) items.push(customItem(t, list));
    return items;
  };
  const personItems = pid => {
    const list = allEntries.filter(e => e.person === pid);
    const mine = assignRows.filter(a => a.person === pid && a.active);
    const items = BUILTIN_ORDER.filter(code => mine.some(a => a.code === code)).map(code => builtinItem(code, mine.find(a => a.code === code).weight, list));
    for (const t of allTopics.filter(t => t.owner === pid && t.active)) items.push(customItem(t, list));
    return items;
  };
  const dept = deptItems();
  const kpis = scopeId ? personItems(scopeId) : dept;
  const entries = allEntries.filter(e => e.person === scopeId).map(({ month, code, num, den, note }) => ({ month, code, num, den, note }));
  const topics = allTopics.filter(t => t.owner === scopeId);
  const assigns = assignRows.filter(a => a.person === scopeId).map(a => {
    const b = BUILTINS[a.code] || {};
    return { code: a.code, name: b.name || a.code, numLabel: b.numLabel || '', denLabel: b.denLabel || '', weight: a.weight, active: a.active };
  });
  const manuals = topics.filter(t => t.active).map(t => ({ code: t.code, name: t.name, numLabel: t.numLabel, denLabel: t.denLabel }));
  const people = peopleRows.filter(p => p.active).map(p => ({ id: p.id, name: p.name, position: p.position, score: scoreOf(personItems(p.id)) }));
  const scope = scopeId ? { id: scopeId, name: scopeRow.name, position: scopeRow.position } : { id: 0, name: 'แผนก', position: '' };
  const standards = BUILTIN_ORDER.map(code => ({ code, name: BUILTINS[code].name, weight: BUILTINS[code].weight }));
  res.json({
    ok: true,
    asof: day(head.AsOf),
    year,
    from: day(head.YearFrom),
    to: day(head.YearTo),
    target: 90,
    open: { n: Number(head.OpenN) || 0, amount: num(head.OpenAmt) },
    overdue: { n: Number(head.OverN) || 0, amount: num(head.OverAmt), maxDays: Number(head.MaxDays) || 0 },
    current: { n: Number(head.CurN) || 0, amount: num(head.CurAmt) },
    aging: BUCKETS.map(b => ({ bucket: b, n: (age.get(b) || {}).n || 0, amount: (age.get(b) || {}).amount || 0 })),
    sales: q.recordsets[2].map(r => ({
      sale: text(r.Sale), openN: Number(r.OpenN) || 0, openAmt: num(r.OpenAmt),
      overN: Number(r.OverN) || 0, overAmt: num(r.OverAmt), maxDays: Number(r.MaxDays) || 0,
    })).sort((a, b) => b.overAmt - a.overAmt || b.openAmt - a.openAmt),
    biz: q.recordsets[3].map(r => ({
      biz: text(r.Biz), openN: Number(r.OpenN) || 0, openAmt: num(r.OpenAmt),
      overN: Number(r.OverN) || 0, overAmt: num(r.OverAmt),
    })),
    overdueRows: q.recordsets[4].map(r => ({
      invoice: text(r.InvoiceNo), biz: text(r.Biz), cid: text(r.CustomerID), cust: text(r.CustomerName),
      sale: text(r.SaleName), amount: num(r.Amount), due: day(r.Due), days: Number(r.DaysOver) || 0,
    })),
    limits: q.recordsets[5].map(r => ({
      cid: text(r.CustomerNo), name: text(r.Name), sale: text(r.Sale),
      limit: num(r.LimitAmt), open: num(r.OpenAmt),
    })).sort((a, b) => (b.open - b.limit) - (a.open - a.limit)),
    collect: {
      due: dueN, onTime, late: Number(col.Late) || 0, still: Number(col.Still) || 0,
      pct: collectPct,
    },
    billed: num(book.Billed),
    writeOff: { n: Number(book.WriteN) || 0, amount: num(book.WriteAmt) },
    closes: closed,
    entries,
    topics,
    scope,
    people,
    deptScore: scoreOf(dept),
    manuals,
    assigns,
    standards,
    errors: (q.recordsets[13] || []).map(r => ({
      id: Number(r.ErrorId), kind: text(r.DocKind), found: text(r.Found), cause: text(r.Cause),
      doc: text(r.DocNo), date: day(r.DocDate), note: text(r.Note),
    })),
    kpis,
    score: scoreOf(kpis),
  });
}));

const KINDS = new Set(['INV', 'TAX']);
const FOUND = new Set(['INTERNAL', 'EXTERNAL']);
const CAUSE = new Set(['ACCOUNT', 'OTHER']);

function yearMonth(v) {
  const year = Number(v && v.year);
  const month = Number(v && v.month);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) bad('ปีไม่ถูกต้อง');
  if (!Number.isInteger(month) || month < 1 || month > 12) bad('เดือนไม่ถูกต้อง');
  const start = new Date(year, month - 1, 1);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (start > today) bad('เดือนในอนาคตยังบันทึกไม่ได้');
  return { year, month };
}

router.post('/account-kpi/error', wrap(async (req, res) => {
  const b = req.body || {};
  const kind = str(b.kind, 4);
  const found = str(b.found, 8);
  const cause = str(b.cause, 8);
  const docNo = str(b.doc, 30);
  const docDate = date(b.date, 'วันที่เอกสาร');
  if (!KINDS.has(kind) || !FOUND.has(found) || !CAUSE.has(cause)) bad('ประเภทใบ ที่พบ หรือสาเหตุไม่ถูกต้อง');
  if (!docNo || !docDate) bad('กรุณาใส่เลขที่เอกสารและวันที่');
  const db = await pool();
  const closed = await db.request().input('D', sql.Date, docDate).query(`
    SELECT n = COUNT(*) FROM dbo.Ac_KpiClose WHERE KpiYear = YEAR(@D) AND KpiMonth = MONTH(@D)`);
  if (Number(closed.recordset[0].n)) bad('เดือนนี้ยืนยันแล้ว เปิดเดือนก่อนจึงจะเพิ่มบันทึกได้');
  const ins = await db.request()
    .input('Kind', sql.VarChar(4), kind)
    .input('Found', sql.VarChar(8), found)
    .input('Cause', sql.VarChar(8), cause)
    .input('Doc', sql.NVarChar(30), docNo)
    .input('Dt', sql.Date, docDate)
    .input('Note', sql.NVarChar(400), str(b.note, 400))
    .input('By', sql.NVarChar(100), userOf(req))
    .query(`INSERT dbo.Ac_DocError (DocKind, Found, Cause, DocNo, DocDate, Note, CreatedBy)
            OUTPUT INSERTED.ErrorId VALUES (@Kind, @Found, @Cause, @Doc, @Dt, @Note, @By)`);
  res.json({ ok: true, id: Number(ins.recordset[0].ErrorId) });
}));

router.post('/account-kpi/error/remove', wrap(async (req, res) => {
  const id = Number(req.body && req.body.id);
  if (!Number.isInteger(id) || id <= 0) bad('ไม่พบรายการ');
  const db = await pool();
  const row = await db.request().input('Id', sql.Int, id).query(`
    SELECT DocDate FROM dbo.Ac_DocError WHERE ErrorId = @Id`);
  if (!row.recordset.length) bad('ไม่พบรายการ');
  const closed = await db.request().input('D', sql.Date, row.recordset[0].DocDate).query(`
    SELECT n = COUNT(*) FROM dbo.Ac_KpiClose WHERE KpiYear = YEAR(@D) AND KpiMonth = MONTH(@D)`);
  if (Number(closed.recordset[0].n)) bad('เดือนนี้ยืนยันแล้ว เปิดเดือนก่อนจึงจะลบได้');
  await db.request().input('Id', sql.Int, id).query('DELETE dbo.Ac_DocError WHERE ErrorId = @Id');
  res.json({ ok: true });
}));

const ENTRY_CODES = ['INT_ERR', 'EXT_ERR', 'TAX_ERR', 'BAD_DEBT', 'CHASE'];

async function ownerId(db, person) {
  const id = Number(person) || 0;
  if (!Number.isInteger(id) || id < 0) bad('ไม่พบผู้ถูกประเมิน');
  if (!id) return 0;
  const hit = await db.request().input('P', sql.Int, id).query(`SELECT n = COUNT(*) FROM dbo.Ac_KpiPerson WHERE PersonId = @P AND IsActive = 1`);
  if (!Number(hit.recordset[0].n)) bad('ไม่พบผู้ถูกประเมิน');
  return id;
}

async function allowedCodes(db, person) {
  if (!person) {
    const extra = await db.request().query(`SELECT KpiCode FROM dbo.Ac_KpiTopic WHERE IsActive = 1 AND OwnerPersonId = 0`);
    return new Set([...ENTRY_CODES, ...extra.recordset.map(r => text(r.KpiCode))]);
  }
  const extra = await db.request().input('P', sql.Int, person).query(`
    SELECT KpiCode FROM dbo.Ac_KpiTopic WHERE IsActive = 1 AND OwnerPersonId = @P
    UNION
    SELECT KpiCode FROM dbo.Ac_KpiAssign WHERE IsActive = 1 AND PersonId = @P AND KpiCode <> 'COLLECT'`);
  return new Set(extra.recordset.map(r => text(r.KpiCode)));
}

router.post('/account-kpi/topic', wrap(async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 80);
  const numLabel = str(b.numLabel, 40);
  const denLabel = str(b.denLabel, 40);
  const dir = str(b.dir, 1);
  const target = Number(b.target);
  const weight = Number(b.weight);
  if (!name || !numLabel || !denLabel) bad('กรุณาใส่ชื่อหัวข้อ ตัวตั้ง และตัวหาร');
  if (dir !== 'H' && dir !== 'L') bad('ทิศทางไม่ถูกต้อง');
  if (!Number.isFinite(target) || target <= 0 || target > 100) bad('เป้าเกรด A ต้องมากกว่า 0 และไม่เกิน 100');
  if (!Number.isFinite(weight) || weight < 1 || weight > 30) bad('น้ำหนักต้องอยู่ระหว่าง 1 ถึง 30');
  const db = await pool();
  const owner = await ownerId(db, b.person);
  const next = Number((await db.request().query(`SELECT n = ISNULL(MAX(TopicId), 0) + 1 FROM dbo.Ac_KpiTopic`)).recordset[0].n);
  const code = 'U' + String(next).padStart(3, '0');
  await db.request()
    .input('C', sql.VarChar(12), code)
    .input('N', sql.NVarChar(80), name)
    .input('Up', sql.NVarChar(40), numLabel)
    .input('Dn', sql.NVarChar(40), denLabel)
    .input('Dir', sql.Char(1), dir)
    .input('T', sql.Decimal(9, 2), Math.round(target * 100) / 100)
    .input('W', sql.Decimal(5, 1), Math.round(weight * 10) / 10)
    .input('By', sql.NVarChar(100), userOf(req))
    .input('P', sql.Int, owner)
    .query(`INSERT dbo.Ac_KpiTopic (KpiCode, KpiName, NumLabel, DenLabel, Direction, TargetPct, Weight, CreatedBy, OwnerPersonId)
            VALUES (@C, @N, @Up, @Dn, @Dir, @T, @W, @By, @P)`);
  res.json({ ok: true, code });
}));

router.post('/account-kpi/topic/active', wrap(async (req, res) => {
  const code = str(req.body && req.body.code, 12);
  const active = Number(req.body && req.body.active) ? 1 : 0;
  if (!code || ENTRY_CODES.includes(code)) bad('หัวข้อนี้ปิดไม่ได้');
  const r = await (await pool()).request()
    .input('C', sql.VarChar(12), code)
    .input('A', sql.Bit, active)
    .query(`SET NOCOUNT OFF; UPDATE dbo.Ac_KpiTopic SET IsActive = @A WHERE KpiCode = @C; SELECT n = @@ROWCOUNT`);
  if (!Number(r.recordset[0].n)) bad('ไม่พบหัวข้อ');
  res.json({ ok: true, code, active: !!active });
}));


router.post('/account-kpi/person', wrap(async (req, res) => {
  const name = str(req.body && req.body.name, 80);
  const position = str(req.body && req.body.position, 80);
  if (!name || !position) bad('กรุณาใส่ชื่อและตำแหน่ง');
  const ins = await (await pool()).request()
    .input('N', sql.NVarChar(80), name)
    .input('P', sql.NVarChar(80), position)
    .input('By', sql.NVarChar(100), userOf(req))
    .query(`INSERT dbo.Ac_KpiPerson (PersonName, PositionName, CreatedBy) OUTPUT INSERTED.PersonId VALUES (@N, @P, @By)`);
  res.json({ ok: true, id: Number(ins.recordset[0].PersonId) });
}));

router.post('/account-kpi/assign', wrap(async (req, res) => {
  const db = await pool();
  const person = await ownerId(db, req.body && req.body.person);
  if (!person) bad('เลือกคนก่อนจึงจะใส่หัวข้อมาตรฐานได้');
  const code = str(req.body && req.body.code, 12);
  if (!BUILTINS[code]) bad('รหัส KPI ไม่ถูกต้อง');
  const weight = Number(req.body && req.body.weight);
  const w = Number.isFinite(weight) && weight >= 1 && weight <= 30 ? Math.round(weight * 10) / 10 : BUILTINS[code].weight;
  await db.request()
    .input('P', sql.Int, person).input('C', sql.VarChar(12), code).input('W', sql.Decimal(5, 1), w)
    .query(`UPDATE dbo.Ac_KpiAssign SET Weight = @W, IsActive = 1 WHERE PersonId = @P AND KpiCode = @C;
            IF @@ROWCOUNT = 0 INSERT dbo.Ac_KpiAssign (PersonId, KpiCode, Weight) VALUES (@P, @C, @W)`);
  res.json({ ok: true, code });
}));

router.post('/account-kpi/assign/active', wrap(async (req, res) => {
  const db = await pool();
  const person = await ownerId(db, req.body && req.body.person);
  const code = str(req.body && req.body.code, 12);
  const active = Number(req.body && req.body.active) ? 1 : 0;
  if (!person || !BUILTINS[code]) bad('ไม่พบหัวข้อ');
  const r = await db.request()
    .input('P', sql.Int, person).input('C', sql.VarChar(12), code).input('A', sql.Bit, active)
    .query(`SET NOCOUNT OFF; UPDATE dbo.Ac_KpiAssign SET IsActive = @A WHERE PersonId = @P AND KpiCode = @C; SELECT n = @@ROWCOUNT`);
  if (!Number(r.recordset[0].n)) bad('ไม่พบหัวข้อ');
  res.json({ ok: true, code, active: !!active });
}));

router.post('/account-kpi/entry', wrap(async (req, res) => {
  const { year, month } = yearMonth(req.body);
  const rows = Array.isArray(req.body && req.body.rows) ? req.body.rows : [];
  const by = userOf(req);
  const db = await pool();
  const locked = await db.request().input('Y', sql.Int, year).input('M', sql.Int, month)
    .query('SELECT 1 AS x FROM dbo.Ac_KpiClose WHERE KpiYear = @Y AND KpiMonth = @M');
  if (locked.recordset.length) bad('เดือนนี้ปิดแล้ว เปิดใหม่ได้ที่ GM หรือ MD พร้อมเหตุผล');
  const person = await ownerId(db, req.body && req.body.person);
  const allow = await allowedCodes(db, person);
  const clean = rows.map(r => {
    const code = str(r && r.code, 12);
    if (ENTRY_CODES.includes(code) || code === 'COLLECT') bad('หัวข้อนี้คิดจากระบบ ไม่ต้องกรอก');
    if (!allow.has(code)) bad('รหัส KPI ไม่ถูกต้อง');
    const blankN = r.num === '' || r.num == null;
    const blankD = r.den === '' || r.den == null;
    if (blankN && blankD) return { code, clear: true };
    if (blankN || blankD) bad('กรอกทั้งตัวตั้งและตัวหาร');
    const part = Number(r.num);
    const all = Number(r.den);
    if (!Number.isFinite(part) || !Number.isFinite(all) || part < 0 || all <= 0 || part > all) bad('ตัวเลขไม่ถูกต้อง ตัวตั้งต้องไม่เกินตัวหาร');
    return { code, clear: false, num: Math.round(part * 100) / 100, den: Math.round(all * 100) / 100, note: str(r.note, 400) };
  });
  await inTran(async tx => {
    for (const r of clean) {
      const rq = new sql.Request(tx).input('Y', sql.Int, year).input('M', sql.Int, month).input('C', sql.VarChar(12), r.code).input('P', sql.Int, person);
      if (r.clear) {
        await rq.query('DELETE dbo.Ac_KpiEntry WHERE KpiYear = @Y AND KpiMonth = @M AND KpiCode = @C AND PersonId = @P');
      } else {
        await rq.input('N', sql.Decimal(18, 2), r.num).input('D', sql.Decimal(18, 2), r.den)
          .input('Note', sql.NVarChar(400), r.note).input('By', sql.NVarChar(100), by)
          .query(`UPDATE dbo.Ac_KpiEntry SET Numerator = @N, Denominator = @D, Note = @Note, UpdatedBy = @By, UpdatedAt = SYSDATETIME()
                  WHERE KpiYear = @Y AND KpiMonth = @M AND KpiCode = @C AND PersonId = @P;
                  IF @@ROWCOUNT = 0
                    INSERT dbo.Ac_KpiEntry (KpiYear, KpiMonth, KpiCode, PersonId, Numerator, Denominator, Note, UpdatedBy)
                    VALUES (@Y, @M, @C, @P, @N, @D, @Note, @By)`);
      }
    }
  });
  res.json({ ok: true, year, month, n: clean.filter(r => !r.clear).length });
}));

router.post('/account-kpi/close', wrap(async (req, res) => {
  const { year, month } = yearMonth(req.body);
  const by = userOf(req);
  const reason = str(req.body && req.body.reason, 300);
  await (await pool()).request()
    .input('Y', sql.Int, year).input('M', sql.Int, month).input('By', sql.NVarChar(100), by).input('Reason', sql.NVarChar(300), reason)
    .query(`IF NOT EXISTS (SELECT 1 FROM dbo.Ac_KpiClose WHERE KpiYear = @Y AND KpiMonth = @M)
              INSERT dbo.Ac_KpiClose (KpiYear, KpiMonth, ClosedBy) VALUES (@Y, @M, @By);
            INSERT dbo.Ac_KpiCloseHist (KpiYear, KpiMonth, Action, ByName, Reason) VALUES (@Y, @M, 'CLOSE', @By, @Reason)`);
  res.json({ ok: true, year, month });
}));

router.post('/account-kpi/reopen', wrap(async (req, res) => {
  const roles = (req.user && req.user.roles) || [];
  if (!roles.includes('GM') && !roles.includes('MD') && !roles.includes('ADMIN')) bad('เปิดเดือนได้เฉพาะ GM หรือ MD');
  const { year, month } = yearMonth(req.body);
  const reason = str(req.body && req.body.reason, 300);
  if (!reason) bad('เปิดเดือนต้องใส่เหตุผล');
  const by = userOf(req);
  await (await pool()).request()
    .input('Y', sql.Int, year).input('M', sql.Int, month).input('By', sql.NVarChar(100), by).input('Reason', sql.NVarChar(300), reason)
    .query(`INSERT dbo.Ac_KpiCloseHist (KpiYear, KpiMonth, Action, ByName, Reason) VALUES (@Y, @M, 'REOPEN', @By, @Reason);
            DELETE dbo.Ac_KpiClose WHERE KpiYear = @Y AND KpiMonth = @M`);
  res.json({ ok: true, year, month });
}));

module.exports = router;
