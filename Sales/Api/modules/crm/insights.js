/* Phase 5 · ระบบช่วยตัดสินใจ
   GET /api/crm/insights           รวม Assistant + สรุป
   GET /api/crm/insights/health    Customer Health Score
   GET /api/crm/insights/forecast  Sales Forecast
   GET /api/crm/insights/recall    Predictive Recall
   ไม่ใช้โมเดลภายนอก — แนะนำจากกฎและประวัติในฐาน */
const { sql, pool } = require('../../db');
const { scoreOf } = require('./crmHealth');

const t = v => v == null ? null : String(v).trim() || null;
const n = v => v == null ? 0 : Number(v);
const d = v => v == null ? null : String(v).slice(0, 10);
const money = v => Math.round(n(v) * 100) / 100;

function mount(router, ctx) {
  const { wrap, scopeOf, SK, MY_CUST } = ctx;

  async function healthRows(me) {
    const q = await (await pool()).request().input('Me', sql.NVarChar(100), me).query(`
      SET NOCOUNT ON;
      SELECT p.CustomerNo, p.AccountName, p.PartyType, p.CreditLimit,
             Quotes = ISNULL(g.n, 0), OpenAmt = ISNULL(g.amt, 0),
             WonN = ISNULL(w.WonN, 0), LostN = ISNULL(w.LostN, 0), SubN = ISNULL(w.SubN, 0),
             OpenAr = ISNULL(ar.OpenAmt, 0), OverAr = ISNULL(ar.OverAmt, 0),
             LateRecall = ISNULL(rc.Late, 0),
             SaleG1 = g1.SaleName, SaleG2 = g2.SaleName
      FROM dbo.Cus_Party p
      LEFT JOIN dbo.Cus_GroupSale gs ON gs.PartyID = p.PartyID AND gs.GroupCode = 'G2'
      LEFT JOIN dbo.Kpi_SalesPerson g2 ON g2.SaleID = gs.SaleID
      LEFT JOIN dbo.Kpi_SalesPerson g1 ON g1.SaleID = p.SaleID
      LEFT JOIN (
        SELECT CustomerID, n = COUNT(*),
               amt = SUM(CASE WHEN QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO') THEN ISNULL(QuoPrice,0) ELSE 0 END)
        FROM dbo.Qt_Quotation GROUP BY CustomerID
      ) g ON g.CustomerID = p.CustomerNo
      LEFT JOIN (
        SELECT CustomerID,
               WonN = SUM(CASE WHEN QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN 1 ELSE 0 END),
               LostN = SUM(CASE WHEN QStatus = 'LOST' THEN 1 ELSE 0 END),
               SubN = SUM(CASE WHEN QStatus NOT IN ('DRAFT','CANCELLED') THEN 1 ELSE 0 END)
        FROM dbo.Qt_Quotation GROUP BY CustomerID
      ) w ON w.CustomerID = p.CustomerNo
      LEFT JOIN (
        SELECT CustomerID, OpenAmt = SUM(Amount), OverAmt = SUM(CASE WHEN IsOver = 1 THEN Amount ELSE 0 END)
        FROM dbo.v_Ac_OpenInvoice GROUP BY CustomerID
      ) ar ON ar.CustomerID = p.CustomerNo
      LEFT JOIN (
        SELECT e.CustomerID, Late = SUM(CASE WHEN t.RecallStatus IN ('OPEN','OVERDUE') AND t.DueDate < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END)
        FROM dbo.Rc_RecallTask t JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
        GROUP BY e.CustomerID
      ) rc ON rc.CustomerID = p.CustomerNo
      WHERE p.IsActive = 1 AND (@Me IS NULL OR p.CustomerNo IN ${MY_CUST})
      ORDER BY p.AccountName`);
    return q.recordset.map(r => {
      const openAr = money(r.OpenAr), overAr = money(r.OverAr), late = n(r.LateRecall);
      const limit = r.CreditLimit == null ? null : n(r.CreditLimit);
      const quotes = n(r.Quotes), won = n(r.WonN), lost = n(r.LostN), sub = n(r.SubN);
      const h = scoreOf({ quotes, openAr, overAr, late, limit });
      const winRate = sub > 0 ? Math.round((won / sub) * 1000) / 10 : null;
      return {
        cid: t(r.CustomerNo), name: t(r.AccountName), type: t(r.PartyType),
        sale: t(r.SaleG2) || t(r.SaleG1), quotes, openAmt: money(r.OpenAmt),
        openAr, overAr, late, limit, won, lost, winRate,
        score: h.score, segment: h.segment, reasons: h.reasons,
        href: '../customers/#cid=' + encodeURIComponent(t(r.CustomerNo) || ''),
      };
    }).sort((a, b) => a.score - b.score || b.openAr - a.openAr);
  }

  async function forecastPack(me) {
    const q = await (await pool()).request().input('Me', sql.NVarChar(100), me).query(`
      SET NOCOUNT ON;
      SELECT ForecastMonth, n = COUNT(DISTINCT QNNo), amt = SUM(ForecastValue)
      FROM dbo.v_Qt_Forecast
      WHERE @Me IS NULL OR QNNo IN (SELECT QNNo FROM dbo.Qt_Quotation q
            WHERE ${SK('q.ControlBy')} = @Me OR ${SK('q.ReferSaleName')} = @Me OR q.CustomerID IN ${MY_CUST})
      GROUP BY ForecastMonth ORDER BY ForecastMonth;

      SELECT Sale = ISNULL(NULLIF(LTRIM(RTRIM(ControlBy)), N''), N'(ไม่ระบุ)'),
             n = COUNT(DISTINCT QNNo), amt = SUM(ForecastValue)
      FROM dbo.v_Qt_Forecast
      WHERE @Me IS NULL OR QNNo IN (SELECT QNNo FROM dbo.Qt_Quotation q
            WHERE ${SK('q.ControlBy')} = @Me OR ${SK('q.ReferSaleName')} = @Me OR q.CustomerID IN ${MY_CUST})
      GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(ControlBy)), N''), N'(ไม่ระบุ)')
      ORDER BY amt DESC;

      SELECT OpenN = COUNT(*), OpenAmt = SUM(ISNULL(QuoPrice, 0))
      FROM dbo.Qt_Quotation
      WHERE QStatus IN ('WAIT_PO','PARTIAL_PO')
        AND (@Me IS NULL OR ${SK('ControlBy')} = @Me OR ${SK('ReferSaleName')} = @Me OR CustomerID IN ${MY_CUST});

      SELECT WonN = SUM(CASE WHEN QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN 1 ELSE 0 END),
             LostN = SUM(CASE WHEN QStatus = 'LOST' THEN 1 ELSE 0 END),
             SubN = SUM(CASE WHEN QStatus NOT IN ('DRAFT','CANCELLED') THEN 1 ELSE 0 END)
      FROM dbo.Qt_Quotation
      WHERE COALESCE(SubmitDate, InquiryDate, CAST(CreatedAt AS DATE)) >= DATEADD(MONTH, -12, CAST(GETDATE() AS DATE))
        AND (@Me IS NULL OR ${SK('ControlBy')} = @Me OR ${SK('ReferSaleName')} = @Me OR CustomerID IN ${MY_CUST});

      /* ได้งานเดือนนี้ (เทียบเป้า) */
      SELECT WonAmt = ISNULL(SUM(ISNULL(OrderReceived, QuoPrice)), 0)
      FROM dbo.Qt_Quotation
      WHERE QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED')
        AND PODate >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)
        AND (@Me IS NULL OR ${SK('ControlBy')} = @Me OR ${SK('ReferSaleName')} = @Me OR CustomerID IN ${MY_CUST});`);
    const months = q.recordsets[0].map(r => ({ month: t(r.ForecastMonth), n: n(r.n), amount: money(r.amt) }));
    const bySale = q.recordsets[1].map(r => ({ sale: t(r.Sale), n: n(r.n), amount: money(r.amt) }));
    const open = q.recordsets[2][0] || {};
    const hist = q.recordsets[3][0] || {};
    const wonMonth = money((q.recordsets[4][0] || {}).WonAmt);
    const sub = n(hist.SubN), won = n(hist.WonN);
    const winRate = sub > 0 ? Math.round((won / sub) * 1000) / 10 : null;
    const pipeAmt = money(open.OpenAmt);
    const expected = winRate == null ? null : money(pipeAmt * winRate / 100);

    let targetMonth = null;
    try {
      const y = new Date().getFullYear(), m = new Date().getMonth() + 1;
      const tg = await (await pool()).request()
        .input('Y', sql.Int, y).input('M', sql.Int, m).input('Me', sql.NVarChar(100), me)
        .query(`
          SELECT Target = SUM(ISNULL(TargetAmount, 0))
          FROM dbo.Kpi_SalesTarget
          WHERE KpiYear = @Y AND KpiMonth = @M
            AND (@Me IS NULL OR SaleName = @Me OR ${SK('SaleName')} = @Me)`);
      targetMonth = tg.recordset[0] && tg.recordset[0].Target != null ? money(tg.recordset[0].Target) : null;
    } catch (_) { targetMonth = null; }

    const projected = money((wonMonth || 0) + (expected || 0));
    const targetGap = targetMonth == null ? null : money(targetMonth - projected);
    const monthsWithTarget = months.map(x => {
      const key = String(x.month || '').slice(0, 7);
      return Object.assign({}, x, { key });
    });
    return {
      months: monthsWithTarget, bySale,
      openN: n(open.OpenN), openAmt: pipeAmt,
      winRate, won12: won, lost12: n(hist.LostN), sub12: sub,
      expected, wonMonth, targetMonth, projected, targetGap,
      totalForecast: money(months.reduce((a, x) => a + x.amount, 0)),
    };
  }

  async function recallPredict(me) {
    const q = await (await pool()).request().input('Me', sql.NVarChar(100), me).query(`
      SET NOCOUNT ON;
      SELECT TOP (200) l.RecallID, Due = CONVERT(CHAR(10), l.DueDate, 23), l.RecallStatus,
             l.CustomerID, l.EndUserName, l.SaleName, l.CalID, l.Description, l.Model,
             l.ItemPrice, l.NewQNNo, Notified = CONVERT(CHAR(10), l.LastNotifyDate, 23),
             OpenQ = CASE WHEN EXISTS (
               SELECT 1 FROM dbo.Qt_Quotation q
               WHERE q.CustomerID = l.CustomerID AND q.QStatus IN ('DRAFT','WAIT_PO','PARTIAL_PO')
             ) THEN 1 ELSE 0 END,
             WonN = ISNULL(w.WonN, 0), SubN = ISNULL(w.SubN, 0),
             OverAr = ISNULL(ar.OverAmt, 0)
      FROM dbo.v_Rc_RecallList l
      LEFT JOIN (
        SELECT CustomerID,
               WonN = SUM(CASE WHEN QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN 1 ELSE 0 END),
               SubN = SUM(CASE WHEN QStatus NOT IN ('DRAFT','CANCELLED') THEN 1 ELSE 0 END)
        FROM dbo.Qt_Quotation GROUP BY CustomerID
      ) w ON w.CustomerID = l.CustomerID
      LEFT JOIN (
        SELECT CustomerID, OverAmt = SUM(CASE WHEN IsOver = 1 THEN Amount ELSE 0 END)
        FROM dbo.v_Ac_OpenInvoice GROUP BY CustomerID
      ) ar ON ar.CustomerID = l.CustomerID
      WHERE l.RecallStatus IN ('OPEN','OVERDUE','NOTIFIED')
        AND (@Me IS NULL OR l.CustomerID IN ${MY_CUST} OR ${SK('l.SaleName')} = @Me)
      ORDER BY l.DueDate, l.RecallID`);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return q.recordset.map(r => {
      const due = d(r.Due);
      const dueDt = due ? new Date(due + 'T00:00:00') : null;
      const age = dueDt ? Math.round((today - dueDt) / 86400000) : 0;
      const sub = n(r.SubN), won = n(r.WonN);
      const winRate = sub > 0 ? Math.round((won / sub) * 1000) / 10 : 50;
      const quoted = !!r.NewQNNo || !!r.OpenQ;
      const overAr = money(r.OverAr);
      /* คะแนนโอกาส: อัตราได้งานลูกค้า − ถ้ามีใบเปิดแล้วลด − ถ้าหนี้เกินลด − อายุเลยกำหนดเพิ่มความเร่ง */
      let chance = winRate;
      if (quoted) chance -= 25;
      if (overAr > 0) chance -= 15;
      if (age > 0) chance += Math.min(20, Math.floor(age / 7));
      if (age < -14) chance -= 10; /* ยังไม่ถึงกำหนดอีกนาน */
      chance = Math.max(5, Math.min(95, Math.round(chance)));
      const urgency = age >= 30 ? 'สูง' : age >= 0 ? 'ปานกลาง' : age >= -30 ? 'ใกล้ถึง' : 'ยังไม่ถึง';
      const tips = [];
      if (age >= 14 && !r.Notified) tips.push('เลยกำหนดแล้วยังไม่แจ้ง');
      if (quoted) tips.push('มีใบเปิดอยู่แล้ว');
      if (overAr > 0) tips.push('ลูกค้ามีหนี้เกิน');
      if (winRate >= 60) tips.push('ลูกค้าปิดงานบ่อย');
      if (winRate < 30 && sub >= 3) tips.push('อัตราได้งานต่ำ');
      return {
        id: n(r.RecallID), due, age, st: t(r.RecallStatus), urgency,
        cid: t(r.CustomerID), cust: t(r.EndUserName), sale: t(r.SaleName),
        calid: t(r.CalID), desc: t(r.Description), model: t(r.Model),
        price: money(r.ItemPrice), newQn: t(r.NewQNNo), notified: d(r.Notified),
        winRate: sub > 0 ? winRate : null, chance, tips, quoted,
        href: '../recall/#id=' + n(r.RecallID),
      };
    }).sort((a, b) => b.chance - a.chance || a.age - b.age);
  }

  async function followTips(me) {
    const q = await (await pool()).request().input('Me', sql.NVarChar(100), me).query(`
      SET NOCOUNT ON;
      SELECT TOP (40) q.QNNo, q.CustomerID, q.CustomerName, q.QStatus, q.QuoPrice, q.ControlBy,
             Submit = CONVERT(CHAR(10), q.SubmitDate, 23),
             Age = DATEDIFF(DAY, q.SubmitDate, CAST(GETDATE() AS DATE)),
             LastFu = (SELECT MAX(CONVERT(CHAR(10), g.ContactDate, 23)) FROM dbo.Qt_FollowUpLog g WHERE g.QNNo = q.QNNo)
      FROM dbo.Qt_Quotation q
      WHERE q.QStatus IN ('WAIT_PO','PARTIAL_PO') AND q.SubmitDate IS NOT NULL
        AND (@Me IS NULL OR ${SK('q.ControlBy')} = @Me OR ${SK('q.ReferSaleName')} = @Me OR q.CustomerID IN ${MY_CUST})
      ORDER BY q.SubmitDate`);
    return q.recordset.map(r => ({
      no: t(r.QNNo), cid: t(r.CustomerID), cust: t(r.CustomerName), st: t(r.QStatus),
      amount: money(r.QuoPrice), sale: t(r.ControlBy), submit: d(r.Submit), age: n(r.Age),
      lastFu: d(r.LastFu),
      href: '../quotation/#qn=' + encodeURIComponent(t(r.QNNo) || ''),
    }));
  }

  function buildAssistant({ health, forecast, recall, follow }) {
    const tips = [];
    health.filter(x => x.score < 60).slice(0, 5).forEach(x => tips.push({
      kind: 'HEALTH', tone: 'danger', title: 'ลูกค้าต้องดูแล · ' + (x.name || x.cid),
      detail: (x.reasons || []).join(' · ') || ('คะแนน ' + x.score),
      href: x.href, score: x.score, cid: x.cid, cust: x.name,
      actions: [
        { id: 'open', label: 'เปิดลูกค้า', href: x.href },
        { id: 'follow', label: 'ออกพบ', href: '../m/#c=' + encodeURIComponent(x.cid || '') },
        { id: 'draft', label: 'ร่างอีเมล', draft: 'health' },
      ],
    }));
    follow.filter(x => x.age >= 7 && (!x.lastFu || x.lastFu < x.submit)).slice(0, 8).forEach(x => {
      const lv = [30, 14, 7].find(d => x.age >= d) || 7;
      tips.push({
        kind: 'FOLLOW', tone: x.age >= 14 ? 'warning' : 'info',
        title: 'ติดตาม PO · ' + x.no,
        detail: 'ส่งมาแล้ว ' + x.age + ' วัน (ครบรอบ ' + lv + ') · ' + (x.cust || '') + ' · ' + money(x.amount).toLocaleString('en-US'),
        href: '../quotation-calibration/#qn=' + encodeURIComponent(x.no || ''),
        age: x.age, no: x.no, cid: x.cid, cust: x.cust, amount: x.amount,
        actions: [
          { id: 'open', label: 'เปิดใบ', href: '../quotation-calibration/#qn=' + encodeURIComponent(x.no || '') },
          { id: 'follow', label: 'บันทึกติดตาม', href: '../m/#c=' + encodeURIComponent(x.cid || '') },
          { id: 'draft', label: 'ร่างอีเมล', draft: 'follow' },
          { id: 'portal', label: 'ลิงก์พอร์ทัล', portal: true },
        ],
      });
    });
    recall.filter(x => x.chance >= 55 && x.age >= -30 && !x.quoted).slice(0, 8).forEach(x => {
      tips.push({
        kind: 'RECALL', tone: x.age >= 0 ? 'violet' : 'info',
        title: 'Recall น่าติดตาม · ' + (x.calid || x.cust),
        detail: 'โอกาส ~' + x.chance + '% · ครบกำหนด ' + (x.due || '-') + (x.tips.length ? ' · ' + x.tips.join(' · ') : ''),
        href: x.href, chance: x.chance, cid: x.cid, cust: x.cust, calid: x.calid, id: x.id, due: x.due, price: x.price,
        actions: [
          { id: 'open', label: 'เปิด Recall', href: x.href },
          { id: 'quote', label: 'เขียนใบใหม่', href: '../quotation-calibration/#new' },
          { id: 'draft', label: 'ร่างอีเมล', draft: 'recall' },
        ],
      });
    });
    if (forecast.winRate != null && forecast.openAmt > 0) {
      const gapTxt = forecast.targetGap == null ? ''
        : (forecast.targetGap > 0 ? ' · ขาดเป้าเดือนนี้ ' + forecast.targetGap.toLocaleString('en-US')
          : ' · ถึง/เกินเป้าเดือนนี้แล้ว');
      tips.push({
        kind: 'FORECAST', tone: 'teal',
        title: 'พยากรณ์จากไปป์ไลน์รอ PO',
        detail: 'เปิดอยู่ ' + forecast.openN + ' ใบ · ' + forecast.openAmt.toLocaleString('en-US')
          + ' · อัตราได้งาน 12 เดือน ' + forecast.winRate + '% → คาดได้ประมาณ '
          + (forecast.expected == null ? '-' : forecast.expected.toLocaleString('en-US')) + gapTxt,
        href: '../pipeline/waitpo.html',
        actions: [{ id: 'open', label: 'ดูรอ PO', href: '../pipeline/waitpo.html' }],
      });
    }
    const order = { danger: 0, warning: 1, violet: 2, info: 3, teal: 4 };
    tips.sort((a, b) => (order[a.tone] ?? 9) - (order[b.tone] ?? 9));
    return tips.slice(0, 25);
  }

  function ruleDraft(kind, tip) {
    const name = tip.cust || tip.cid || 'ลูกค้า';
    if (kind === 'follow' || tip.kind === 'FOLLOW') {
      return {
        subject: `ติดตามใบเสนอราคา ${tip.no || ''}`.trim(),
        body: `เรียน ${name}\n\nขออนุญาตติดตามสถานะใบเสนอราคา ${tip.no || ''} `
          + `ที่ยอดประมาณ ${(tip.amount || 0).toLocaleString('en-US')} บาท`
          + (tip.age != null ? ` (ส่งมาแล้ว ${tip.age} วัน)` : '')
          + `\n\nหากต้องการปรับรายการหรือมี PO พร้อมแล้ว แจ้งทีมขายได้เลยครับ/ค่ะ`
          + `\n\nขอบคุณครับ/ค่ะ`,
        source: 'rules',
      };
    }
    if (kind === 'recall' || tip.kind === 'RECALL') {
      return {
        subject: `แจ้งครบกำหนดสอบเทียบ ${tip.calid || ''}`.trim(),
        body: `เรียน ${name}\n\nเครื่อง ${tip.calid || tip.desc || ''} `
          + (tip.due ? `ครบกำหนดสอบเทียบประมาณ ${tip.due}` : 'ใกล้ครบกำหนดสอบเทียบ')
          + `\n\nหากต้องการให้จัดทำใบเสนอราคา แจ้งรายละเอียดเครื่องหรือส่งรายการมาได้เลยครับ/ค่ะ\n\nขอบคุณครับ/ค่ะ`,
        source: 'rules',
      };
    }
    return {
      subject: `ติดตามคุณ ${name}`,
      body: `เรียน ${name}\n\nทีมขายขออนุญาตติดตามความคืบหน้า`
        + (tip.detail ? `\n\nสรุปจากระบบ: ${tip.detail}` : '')
        + `\n\nหากต้องการความช่วยเหลือเพิ่ม แจ้งได้เลยครับ/ค่ะ\n\nขอบคุณครับ/ค่ะ`,
      source: 'rules',
    };
  }

  /* ปรับร่างด้วย LLM ถ้าตั้ง ASSISTANT_LLM_URL (ปลายทางรับ {prompt} ตอบ {subject, body})
     ASSISTANT_LLM_KEY = Bearer token  ASSISTANT_LLM_TIMEOUT_MS = รอได้นานเท่าไร (ค่าเริ่ม 8000)
     ส่งออกไปเฉพาะร่างที่ระบบสร้าง (มีชื่อลูกค้า / เลขใบ) ไม่ส่งข้อมูลอื่น  ไม่สำเร็จใช้ร่างจากกฎตามเดิม */
  const llmTimeout = () => Math.min(Math.max(Number(process.env.ASSISTANT_LLM_TIMEOUT_MS) || 8000, 1000), 60000);
  async function maybeLlmDraft(rule) {
    const url = process.env.ASSISTANT_LLM_URL;
    if (!url) return { ...rule, why: null };
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: Object.assign(
          { 'Content-Type': 'application/json' },
          process.env.ASSISTANT_LLM_KEY ? { Authorization: 'Bearer ' + process.env.ASSISTANT_LLM_KEY } : {},
        ),
        body: JSON.stringify({
          prompt: 'Improve this Thai sales email draft. Keep meaning, keep polite Thai. Return JSON {subject,body}.\n'
            + JSON.stringify({ subject: rule.subject, body: rule.body }),
        }),
        signal: AbortSignal.timeout(llmTimeout()),
      });
      if (!r.ok) return { ...rule, source: 'fallback', why: 'HTTP ' + r.status };
      const j = await r.json();
      if (j && j.subject && j.body) return { subject: String(j.subject), body: String(j.body), source: 'llm', why: null };
      return { ...rule, source: 'fallback', why: 'คำตอบไม่มี subject/body' };
    } catch (e) {
      return { ...rule, source: 'fallback', why: e && e.name === 'TimeoutError' ? 'หมดเวลา ' + llmTimeout() + ' ms' : String(e && e.message || e).slice(0, 200) };
    }
  }
  /* บันทึกการใช้ (ไม่เก็บเนื้อความ) : ตารางยังไม่ติดตั้งก็ไม่ให้การร่างล้ม */
  async function logDraft(req, kind, source, ms, why) {
    try {
      await (await pool()).request()
        .input('U', sql.NVarChar(100), (req.user && req.user.name) || null).input('K', sql.VarChar(20), String(kind).slice(0, 20))
        .input('S', sql.VarChar(10), source).input('Ms', sql.Int, ms).input('E', sql.NVarChar(300), why ? String(why).slice(0, 300) : null)
        .query(`IF OBJECT_ID('dbo.Sys_AssistantLog') IS NOT NULL
                INSERT dbo.Sys_AssistantLog (UserName, Kind, Source, Ms, Error) VALUES (@U, @K, @S, @Ms, @E)`);
    } catch (_) { /* ไม่ให้บันทึกการใช้ทำให้ร่างล้ม */ }
  }

  router.get('/insights', wrap(async (req, res) => {
    const sc = scopeOf(req);
    const [health, forecast, recall, follow] = await Promise.all([
      healthRows(sc.me), forecastPack(sc.me), recallPredict(sc.me), followTips(sc.me),
    ]);
    const tips = buildAssistant({ health, forecast, recall, follow });
    res.json({
      seeAll: sc.seeAll, sale: sc.sale,
      summary: {
        riskCust: health.filter(x => x.score < 60).length,
        followDue: follow.filter(x => x.age >= 7).length,
        recallHot: recall.filter(x => x.chance >= 55 && !x.quoted).length,
        forecastAmt: forecast.totalForecast,
        expected: forecast.expected,
        winRate: forecast.winRate,
      },
      tips,
      health: health.slice(0, 40),
      forecast,
      recall: recall.slice(0, 40),
    });
  }));

  router.get('/insights/health', wrap(async (req, res) => {
    const sc = scopeOf(req);
    const rows = await healthRows(sc.me);
    res.json({
      seeAll: sc.seeAll,
      summary: {
        n: rows.length,
        risk: rows.filter(x => x.score < 60).length,
        quiet: rows.filter(x => x.segment === 'ยังเงียบ').length,
        avg: rows.length ? Math.round(rows.reduce((a, x) => a + x.score, 0) / rows.length) : null,
      },
      rows,
    });
  }));

  router.get('/insights/forecast', wrap(async (req, res) => {
    const sc = scopeOf(req);
    res.json({ seeAll: sc.seeAll, ...(await forecastPack(sc.me)) });
  }));

  router.get('/insights/recall', wrap(async (req, res) => {
    const sc = scopeOf(req);
    const rows = await recallPredict(sc.me);
    res.json({
      seeAll: sc.seeAll,
      summary: {
        n: rows.length,
        hot: rows.filter(x => x.chance >= 55 && !x.quoted).length,
        overdue: rows.filter(x => x.age >= 0).length,
        expected: money(rows.filter(x => !x.quoted).reduce((a, x) => a + x.price * x.chance / 100, 0)),
      },
      rows,
    });
  }));

  /* ร่างอีเมล/โน้ตจากคำแนะนำ — กฎในระบบ + optional ASSISTANT_LLM_URL */
  router.post('/insights/draft', wrap(async (req, res) => {
    const b = req.body || {};
    const tip = b.tip || b;
    const kind = String(b.kind || tip.draft || tip.kind || 'health').toLowerCase();
    const rule = ruleDraft(kind, tip);
    const t0 = Date.now();
    const { why, ...draft } = await maybeLlmDraft(rule);
    await logDraft(req, kind, draft.source, Date.now() - t0, why);
    res.json({ ok: true, ...draft });
  }));

  /* สรุปการใช้ผู้ช่วย 30 วัน : ผู้ดูแลระบบ / ผู้จัดการ  บอกว่าตั้ง LLM ไว้หรือไม่ (เฉพาะชื่อโฮสต์ ไม่แสดง key) */
  router.get('/insights/assistant-usage', wrap(async (req, res) => {
    const roles = (req.user && req.user.roles) || [];
    if (!roles.some(r => ['ADMIN', 'SALES_MGR', 'GM', 'MD'].includes(r))) { res.status(403).json({ ok: false, error: 'เฉพาะผู้ดูแลระบบหรือผู้จัดการ' }); return; }
    let host = null;
    try { host = process.env.ASSISTANT_LLM_URL ? new URL(process.env.ASSISTANT_LLM_URL).host : null; } catch (_) { host = 'ตั้งค่า URL ไม่ถูกต้อง'; }
    const r = await (await pool()).request().query(`
      SET NOCOUNT ON;
      IF OBJECT_ID('dbo.Sys_AssistantLog') IS NULL BEGIN SELECT ready = 0; RETURN; END
      SELECT ready = 1;
      SELECT Source, n = COUNT(*), avgMs = AVG(Ms), users = COUNT(DISTINCT UserName)
      FROM dbo.Sys_AssistantLog WHERE At >= DATEADD(DAY, -30, SYSDATETIME()) GROUP BY Source;
      SELECT TOP (200) At = CONVERT(CHAR(16), At, 120), UserName, Kind, Source, Ms, Error
      FROM dbo.Sys_AssistantLog ORDER BY LogId DESC;`);
    const ready = !!r.recordsets[0][0].ready;
    res.json({
      ok: true, ready, configured: !!process.env.ASSISTANT_LLM_URL, host, keySet: !!process.env.ASSISTANT_LLM_KEY, timeoutMs: llmTimeout(),
      bySource: ready ? r.recordsets[1].map(x => ({ source: x.Source, n: x.n, avgMs: x.avgMs, users: x.users })) : [],
      rows: ready ? r.recordsets[2].map(x => ({ at: x.At, user: x.UserName || '', kind: x.Kind, source: x.Source, ms: x.Ms, error: x.Error || '' })) : [],
    });
  }));
}

module.exports = { mount };
