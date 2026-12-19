/* รายงานแต่ละโมดูลสำหรับผู้จัดการฝ่ายขาย : GET /api/ops/modules?from=&to=
   ตัวเลขหลักของ sales crm บัญชี อบรม ซ่อม จัดซื้อ ในช่วงที่เลือก (บางตัวเป็นยอด ณ วันนี้ เช่น งานค้าง หนี้ค้าง)
   และการแก้ / ยกเลิกในช่วงนั้นจากตารางประวัติของทุกโมดูล (ค่าเดิมอยู่ในตาราง *Hist) */
const express = require('express');
const { sql, pool } = require('../../db');
const { wrap, date, bad } = require('../../routes/util');

const router = express.Router();
const n = v => (v == null ? 0 : Number(v));
const r2 = v => Math.round(n(v) * 100) / 100;

/* การแก้ / ยกเลิกทุกโมดูล : Mod Tbl Ref Action Who At Reason */
const EDITS = `
  SELECT Mod = 'sales', Tbl = 'FOLLOWUP', Ref = CONVERT(NVARCHAR(60), QNNo), Action = CONVERT(VARCHAR(12), Action), Who = ChangedBy, At = ChangedAt, Reason = CONVERT(NVARCHAR(400), Reason) FROM dbo.Qt_FollowUpLogHist
  UNION ALL SELECT 'sales', 'FILE', CONVERT(NVARCHAR(60), QNNo), 'DELETE', RemovedBy, RemovedAt, CONVERT(NVARCHAR(400), Reason) FROM dbo.Qt_QuotationFileRemoved
  UNION ALL SELECT 'sales', 'REVISION', CONVERT(NVARCHAR(60), QNNo + N' R' + CONVERT(NVARCHAR(5), Revision)), 'REVISE', CreatedBy, CreatedAt, NULL FROM dbo.Qt_QuotationRevision
  UNION ALL SELECT 'crm', 'ACTIVITY', CONVERT(NVARCHAR(60), ActivityID), Action, ChangedBy, ChangedAt, CONVERT(NVARCHAR(400), Reason) FROM dbo.Crm_ActivityHist
  UNION ALL SELECT 'crm', 'CSAT', CONVERT(NVARCHAR(60), SurveyID), Action, ChangedBy, ChangedAt, CONVERT(NVARCHAR(400), Reason) FROM dbo.Kpi_CsatSurveyHist
  UNION ALL SELECT 'crm', 'CONTRACT', CONVERT(NVARCHAR(60), ContractId), 'EDIT', ChangedBy, ChangedAt, NULL FROM dbo.Cus_ServiceContractHist
  UNION ALL SELECT 'crm', Tbl, CONVERT(NVARCHAR(60), RowId), Action, ChangedBy, ChangedAt, CONVERT(NVARCHAR(400), Reason) FROM dbo.Kpi_SalesCalHist
  UNION ALL SELECT 'crm', 'OPP', CONVERT(NVARCHAR(60), Title), 'VOID', VoidBy, VoidAt, CONVERT(NVARCHAR(400), Reason) FROM dbo.Crm_OppVoid
  UNION ALL SELECT 'finance', Tbl, CONVERT(NVARCHAR(60), RowId), Action, ChangedBy, ChangedAt, CONVERT(NVARCHAR(400), Reason) FROM dbo.Ac_EditHist
  UNION ALL SELECT 'training', Tbl, CONVERT(NVARCHAR(60), RowId), Action, ChangedBy, ChangedAt, CONVERT(NVARCHAR(400), Reason) FROM dbo.Tr_EditHist
  UNION ALL SELECT 'repair', Tbl, CONVERT(NVARCHAR(60), QNNo), Action, ChangedBy, ChangedAt, CONVERT(NVARCHAR(400), Reason) FROM dbo.Qt_RepairEditHist
  UNION ALL SELECT 'procurement', Tbl, CONVERT(NVARCHAR(60), RowId), Action, ChangedBy, ChangedAt, CONVERT(NVARCHAR(400), Reason) FROM dbo.Pd_EditHist
  UNION ALL SELECT 'procurement', CASE WHEN ChargeId IS NULL THEN 'PAY' ELSE 'CHARGE' END, CONVERT(NVARCHAR(60), r.VendorPONo),
         CASE l.Action WHEN 'VOIDGR' THEN 'VOIDGR' ELSE 'VOIDPAY' END, l.ByName, l.At, CONVERT(NVARCHAR(400), l.Reason)
  FROM dbo.Pd_PoPayLog l JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = l.ReceiptId WHERE l.Action IN ('VOID', 'VOIDGR')`;

async function report(from, to) {
  const q = await (await pool()).request()
    .input('F', sql.Date, from).input('T', sql.Date, to)
    .query(`
    SET NOCOUNT ON;
    DECLARE @T1 DATE = DATEADD(DAY, 1, @T), @today DATE = CAST(GETDATE() AS DATE);
    DECLARE @d7 DATE = DATEADD(DAY, 7, @today);
    /* 0 sales */
    SELECT
      /* วันที่ทางธุรกิจแบบเดียวกับแดชบอร์ดขาย (CreatedAt / Qt_StatusHist เป็นวันที่ซิงก์จากโปรแกรมเดิม) */
      QNew = (SELECT COUNT(*) FROM dbo.Qt_Quotation WHERE QStatus NOT IN ('DRAFT', 'CANCELLED') AND SubmitDate >= @F AND SubmitDate < @T1),
      QNewAmt = (SELECT ISNULL(SUM(QuoPrice), 0) FROM dbo.Qt_Quotation WHERE QStatus NOT IN ('DRAFT', 'CANCELLED') AND SubmitDate >= @F AND SubmitDate < @T1),
      Won = (SELECT COUNT(*) FROM dbo.Qt_Quotation WHERE QStatus NOT IN ('DRAFT', 'CANCELLED', 'LOST') AND PODate >= @F AND PODate < @T1),
      WonAmt = (SELECT ISNULL(SUM(QuoPrice), 0) FROM dbo.Qt_Quotation WHERE QStatus NOT IN ('DRAFT', 'CANCELLED', 'LOST') AND PODate >= @F AND PODate < @T1),
      Lost = (SELECT COUNT(*) FROM dbo.Qt_Quotation WHERE QStatus = 'LOST' AND SubmitDate >= @F AND SubmitDate < @T1),
      WaitPo = (SELECT COUNT(*) FROM dbo.Qt_Quotation WHERE QStatus = 'WAIT_PO'),
      WaitPoAmt = (SELECT ISNULL(SUM(QuoPrice), 0) FROM dbo.Qt_Quotation WHERE QStatus = 'WAIT_PO'),
      Revs = (SELECT COUNT(*) FROM dbo.Qt_QuotationRevision WHERE CreatedAt >= @F AND CreatedAt < @T1);
    /* 1 crm */
    SELECT
      Acts = (SELECT COUNT(*) FROM dbo.Crm_Activity WHERE VoidAt IS NULL AND ActDate >= @F AND ActDate < @T1),
      Done = (SELECT COUNT(*) FROM dbo.Crm_Activity WHERE VoidAt IS NULL AND DoneAt >= @F AND DoneAt < @T1),
      Overdue = (SELECT COUNT(*) FROM dbo.Crm_Activity WHERE VoidAt IS NULL AND DoneAt IS NULL AND NextDate < @today),
      Voided = (SELECT COUNT(*) FROM dbo.Crm_Activity WHERE VoidAt >= @F AND VoidAt < @T1);
    /* 2 บัญชี */
    SELECT
      CashIn = (SELECT ISNULL(SUM(Amount), 0) FROM dbo.v_Ac_Receipt WHERE PaidDate >= @F AND PaidDate < @T1),
      CashOut = (SELECT ISNULL(SUM(Amount), 0) FROM dbo.v_Ac_CashOut WHERE PaidDate >= @F AND PaidDate < @T1),
      OpenAr = (SELECT ISNULL(SUM(Amount), 0) FROM dbo.v_Ac_OpenInvoice),
      OverAr = (SELECT ISNULL(SUM(Amount), 0) FROM dbo.v_Ac_OpenInvoice WHERE IsOver = 1),
      OverArN = (SELECT COUNT(*) FROM dbo.v_Ac_OpenInvoice WHERE IsOver = 1),
      ApDue = (SELECT ISNULL(SUM(Amount), 0) FROM dbo.v_Ac_PayableAll WHERE IsPaid = 0 AND DueDate <= @d7),
      ApDueN = (SELECT COUNT(*) FROM dbo.v_Ac_PayableAll WHERE IsPaid = 0 AND DueDate <= @d7);
    /* 3 อบรม */
    SELECT
      Classes = (SELECT COUNT(*) FROM dbo.Tr_Class WHERE StartDate >= @F AND StartDate < @T1 AND ISNULL(Status, '') <> 'CANCEL'),
      ClassCancel = (SELECT COUNT(*) FROM dbo.Tr_Class WHERE StartDate >= @F AND StartDate < @T1 AND Status = 'CANCEL'),
      Regs = (SELECT COUNT(*) FROM dbo.Tr_Registration WHERE RegDate >= @F AND RegDate < @T1),
      RegAmt = (SELECT ISNULL(SUM(Amount), 0) FROM dbo.Tr_Registration WHERE RegDate >= @F AND RegDate < @T1),
      Unpaid = (SELECT ISNULL(SUM(Amount), 0) FROM dbo.Tr_Registration WHERE PayStatus = 'INV'),
      UnpaidN = (SELECT COUNT(*) FROM dbo.Tr_Registration WHERE PayStatus = 'INV');
    /* 4 ซ่อม */
    SELECT
      Recv = (SELECT COUNT(*) FROM dbo.v_Qt_RepairJob WHERE ReceivedDate >= @F AND ReceivedDate < @T1),
      Back = (SELECT COUNT(*) FROM dbo.v_Qt_RepairJob WHERE BackDate >= @F AND BackDate < @T1),
      GP = (SELECT ISNULL(SUM(ActualGP), 0) FROM dbo.v_Qt_RepairJob WHERE BackDate >= @F AND BackDate < @T1 AND HasActual = 1),
      OpenJobs = (SELECT COUNT(*) FROM dbo.v_Qt_RepairJob WHERE IsOpen = 1),
      Late = (SELECT COUNT(*) FROM dbo.v_Qt_RepairJob WHERE IsOpen = 1 AND IsLate = 1),
      Repeat = (SELECT COUNT(*) FROM dbo.v_Qt_RepairJob WHERE ReceivedDate >= @F AND ReceivedDate < @T1 AND RepeatOf IS NOT NULL);
    /* 5 จัดซื้อ */
    SELECT
      Po = (SELECT COUNT(*) FROM dbo.v_Pd_POStatus WHERE PODate >= @F AND PODate < @T1 AND Status <> 'CANCEL'),
      PoAmt = (SELECT ISNULL(SUM(AmountThb), 0) FROM dbo.v_Pd_POStatus WHERE PODate >= @F AND PODate < @T1 AND Status <> 'CANCEL'),
      WaitApp = (SELECT COUNT(*) FROM dbo.Pd_PurchaseOrder WHERE Status = 'WAITAPP'),
      Late = (SELECT COUNT(*) FROM dbo.v_Pd_POStatus WHERE IsLate = 1),
      Recv = (SELECT ISNULL(SUM(GoodsThb), 0) FROM dbo.Pd_PoReceipt WHERE Status = 'OK' AND ReceiptDate >= @F AND ReceiptDate < @T1),
      Hold = (SELECT COUNT(*) FROM dbo.Pd_PoReceipt WHERE Status = 'HOLD'),
      ApDue = (SELECT ISNULL(SUM(Amount), 0) FROM dbo.v_Pd_Payable WHERE IsPaid = 0 AND DueDate <= @d7);
    /* 6 การแก้ / ยกเลิกในช่วง */
    SELECT TOP (500) Mod, Tbl, Ref, Action, Who, At = CONVERT(CHAR(16), At, 120), Reason
    FROM (${EDITS}) e WHERE At >= @F AND At < @T1 ORDER BY e.At DESC;
    SELECT Mod, N = COUNT(*) FROM (${EDITS}) e WHERE At >= @F AND At < @T1 GROUP BY Mod;
  `);
  const [s, c, a, t, rp, pd] = q.recordsets.slice(0, 6).map(x => x[0] || {});
  const editN = Object.fromEntries(q.recordsets[7].map(x => [x.Mod, n(x.N)]));
  return {
    from, to,
    modules: {
      sales: { qNew: n(s.QNew), qNewAmt: r2(s.QNewAmt), won: n(s.Won), wonAmt: r2(s.WonAmt), lost: n(s.Lost), waitPo: n(s.WaitPo), waitPoAmt: r2(s.WaitPoAmt), revs: n(s.Revs) },
      crm: { acts: n(c.Acts), done: n(c.Done), overdue: n(c.Overdue), voided: n(c.Voided) },
      finance: { cashIn: r2(a.CashIn), cashOut: r2(a.CashOut), openAr: r2(a.OpenAr), overAr: r2(a.OverAr), overArN: n(a.OverArN), apDue: r2(a.ApDue), apDueN: n(a.ApDueN) },
      training: { classes: n(t.Classes), classCancel: n(t.ClassCancel), regs: n(t.Regs), regAmt: r2(t.RegAmt), unpaid: r2(t.Unpaid), unpaidN: n(t.UnpaidN) },
      repair: { recv: n(rp.Recv), back: n(rp.Back), gp: r2(rp.GP), open: n(rp.OpenJobs), late: n(rp.Late), repeat: n(rp.Repeat) },
      procurement: { po: n(pd.Po), poAmt: r2(pd.PoAmt), waitApp: n(pd.WaitApp), late: n(pd.Late), recv: r2(pd.Recv), hold: n(pd.Hold), apDue: r2(pd.ApDue) },
    },
    editN,
    edits: q.recordsets[6].map(e => ({ mod: e.Mod, tbl: e.Tbl, ref: e.Ref, action: (e.Action || '').trim(), by: e.Who || '', at: e.At, reason: e.Reason || '' })),
  };
}

router.get('/modules', wrap(async (req, res) => {
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const from = date(req.query.from, 'ตั้งแต่') || today.slice(0, 8) + '01';
  const to = date(req.query.to, 'ถึง') || today;
  if (from > to) bad('วันเริ่มต้องไม่หลังวันสิ้นสุด');
  res.json({ ok: true, ...(await report(from, to)) });
}));

module.exports = router;
module.exports.report = report;
