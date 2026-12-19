/* =====================================================================
   Procurement_Edit.sql : ปิดช่องแก้ / ยกเลิกงานจัดซื้อที่ทำให้เจ้าหนี้ เงินออก ภาษีซื้อ และสต็อกไม่ตรงกับบัญชี
   ลำดับติดตั้ง 41 (ต้องมี Procurement_Workflow, Procurement_Rules, Finance_Books, Account_Bridge, Repair_Edit ก่อน)  รันซ้ำได้
   รันด้วย sqlcmd ต้องใส่ -I -f 65001

   หลักเดียวกับรอบก่อน : ค่าเดิมเก็บใน Pd_EditHist (OldJson) ต้องมีเหตุผล เดือนที่ปิดบัญชีแล้ว (sp_Ac_AssertOpen) บันทึกย้อนไม่ได้

   1. จ่ายเจ้าหนี้ : จ่ายบางส่วนมีวันที่จริง ยกเลิกการจ่ายบางส่วนได้ ยอดที่จ่าย = สินค้า + VAT − หัก ณ ที่จ่าย − คืนผู้ขาย ทุกที่
      ทุกการจ่าย / ยกเลิกเก็บใน Pd_PoPayLog (CashAmt CashDate) · v_Ac_CashOut อ่านเงินออกจากบันทึกนี้ตามวันจ่ายจริง
   2. ใบรับที่จ่ายแล้วแม้บางส่วน ยกเลิก / คืนผู้ขายไม่ได้ · ค่าขนส่ง / อากรที่จ่ายแล้วต้องยกเลิกการจ่ายก่อน
   3. เดือนที่ปิดบัญชี : รับของ อนุมัติราคาค้าง ยกเลิกใบรับ คืนผู้ขาย จ่าย / ยกเลิกจ่าย แก้หัวใบรับ
   4. คืนผู้ขายลดภาษีซื้อ (v_Ac_VatMonth) ตามวันที่คืน · เงินออกค่าขนส่ง / อากรไม่นับใบรับที่ยกเลิก
      จ่ายค่าขนส่ง / อากร : แบ่งหน้าที่ บันทึก และเหตุผลเมื่อยกเลิก
   5. แก้หัวใบรับ (เลขเอกสาร ใบแจ้งหนี้ ครบกำหนด VAT หัก ณ ที่จ่าย) ก่อนจ่าย เก็บค่าเดิม
   6. ใบสั่ง : ถอนคำขออนุมัติ · ถอยใบที่อนุมัติแล้ว (ยังไม่ส่ง) กลับเป็นร่าง · ลบใบร่างที่ไม่เคยส่ง · ลบบรรทัดค่าบริการ
   7. ผู้ขาย : แยกสร้าง / แก้ (รหัสซ้ำไม่ทับ) เก็บค่าเดิม ปิดใช้งานที่มีใบสั่งค้างต้องยืนยัน · ราคาผู้ขายลบได้ เก็บค่าเดิม
   8. ใบเกินวงเงินขอราคา : สินค้าทุกบรรทัดต้องมีราคาผู้ขายอย่างน้อย 3 ราย
   9. เปิดใบสั่งจากใบขอซื้อล็อกและอยู่ในธุรกรรมเดียว · ตั้งค่าจัดซื้อแก้ได้ครบ เก็บค่าเดิม · เลขใบสั่งใช้ TRY_CAST

   THROW 51700–51735
   ===================================================================== */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID(N'dbo.Pd_EditHist') IS NULL
CREATE TABLE dbo.Pd_EditHist (
    HistId    INT IDENTITY(1,1) CONSTRAINT PK_Pd_EditHist PRIMARY KEY,
    Tbl       VARCHAR(10) NOT NULL,       -- SUPPLIER PRICE RECEIPT PO SETTING
    RowId     NVARCHAR(40) NOT NULL,
    Action    VARCHAR(10) NOT NULL,       -- EDIT DELETE REOPEN
    OldJson   NVARCHAR(MAX) NULL,
    Reason    NVARCHAR(400) NULL,
    ChangedBy NVARCHAR(100) NULL,
    ChangedAt DATETIME2(0) NOT NULL CONSTRAINT DF_Pd_EditHist_At DEFAULT SYSDATETIME());
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Pd_EditHist_Row' AND object_id = OBJECT_ID('dbo.Pd_EditHist'))
    CREATE INDEX IX_Pd_EditHist_Row ON dbo.Pd_EditHist (Tbl, RowId, HistId);
GO

/* บันทึกการจ่าย : เงินออกจริงต่อครั้ง (บวก = จ่าย ลบ = ยกเลิก)  ChargeId = จ่ายค่าขนส่ง / อากร */
IF COL_LENGTH('dbo.Pd_PoPayLog', 'CashAmt') IS NULL ALTER TABLE dbo.Pd_PoPayLog ADD CashAmt DECIMAL(14,2) NULL;
IF COL_LENGTH('dbo.Pd_PoPayLog', 'CashDate') IS NULL ALTER TABLE dbo.Pd_PoPayLog ADD CashDate DATE NULL;
IF COL_LENGTH('dbo.Pd_PoPayLog', 'ChargeId') IS NULL ALTER TABLE dbo.Pd_PoPayLog ADD ChargeId INT NULL;
GO

/* ย้ายของเดิมครั้งเดียว : ใบที่จ่ายแล้ว / จ่ายบางส่วนก่อนติดตั้งไฟล์นี้ ยังไม่มีบันทึกเงินออก
   PaidAmt ของใบที่จ่ายครบเดิมเก็บ สินค้า + VAT  แก้เป็นยอดสุทธิ (− หัก ณ ที่จ่าย − คืนผู้ขาย) และเงินออกเท่ากับที่ v_Ac_CashOut เดิมนับ */
INSERT dbo.Pd_PoPayLog (ReceiptId, Action, Amount, InvoiceNo, PaidDate, Reason, ByName, CashAmt, CashDate)
SELECT r.ReceiptId, 'OPEN',
       c.Cash, r.SupInvoiceNo, r.PaidDate, N'ยอดจ่ายก่อนติดตั้ง Procurement_Edit', N'ระบบ', c.Cash,
       COALESCE(r.PaidDate, (SELECT MAX(CAST(l.At AS DATE)) FROM dbo.Pd_PoPayLog l WHERE l.ReceiptId = r.ReceiptId AND l.Action = 'PART'), CAST(r.CreatedAt AS DATE))
FROM dbo.Pd_PoReceipt r
CROSS APPLY (SELECT Cash = CAST(CASE WHEN r.PaidDate IS NOT NULL THEN r.GoodsThb + r.VatAmt - r.WhtAmt ELSE r.PaidAmt END AS DECIMAL(14,2))) c
WHERE (r.PaidDate IS NOT NULL OR r.PaidAmt > 0)
  AND NOT EXISTS (SELECT 1 FROM dbo.Pd_PoPayLog l WHERE l.ReceiptId = r.ReceiptId AND l.CashAmt IS NOT NULL AND l.ChargeId IS NULL);
GO
UPDATE r SET PaidAmt = r.GoodsThb + r.VatAmt - r.WhtAmt - ISNULL(cr.Amt, 0)
FROM dbo.Pd_PoReceipt r
LEFT JOIN (SELECT ReceiptId, Amt = SUM(Amount) FROM dbo.Pd_PoCredit GROUP BY ReceiptId) cr ON cr.ReceiptId = r.ReceiptId
WHERE r.PaidDate IS NOT NULL AND r.PaidAmt <> r.GoodsThb + r.VatAmt - r.WhtAmt - ISNULL(cr.Amt, 0)
  AND NOT EXISTS (SELECT 1 FROM dbo.Pd_PoPayLog l WHERE l.ReceiptId = r.ReceiptId AND l.Action IN ('PAY','PART','VOID') AND l.CashAmt IS NOT NULL);
GO

/* ---------------------------------------------------------------------
   ยอดสุทธิของใบรับ : สินค้า + VAT − หัก ณ ที่จ่าย − คืนผู้ขาย
   --------------------------------------------------------------------- */
CREATE OR ALTER FUNCTION dbo.fn_Pd_ReceiptNet (@ReceiptId INT)
RETURNS DECIMAL(14,2)
AS
BEGIN
    RETURN (SELECT CAST(r.GoodsThb + r.VatAmt - r.WhtAmt
                        - ISNULL((SELECT SUM(c.Amount) FROM dbo.Pd_PoCredit c WHERE c.ReceiptId = r.ReceiptId), 0) AS DECIMAL(14,2))
            FROM dbo.Pd_PoReceipt r WHERE r.ReceiptId = @ReceiptId);
END;
GO

/* v_Pd_Payable (Procurement_Rules) : ยอดค้าง = สุทธิ − จ่ายแล้ว  ใบที่จ่ายครบแสดงยอดสุทธิ  เพิ่ม PaidAmt */
CREATE OR ALTER VIEW dbo.v_Pd_Payable AS
SELECT r.ReceiptId, r.VendorPONo, h.SupplierCode, s.SupplierName, s.PaymentDays, r.ReceiptDate, r.DocNo, r.SupInvoiceNo,
       Kind = CAST('GOODS' AS VARCHAR(10)),
       Amount = CAST(
         CASE WHEN r.PaidDate IS NULL
              THEN r.GoodsThb + r.VatAmt - r.WhtAmt - ISNULL(cr.Amt, 0) - r.PaidAmt
              ELSE r.GoodsThb + r.VatAmt - r.WhtAmt - ISNULL(cr.Amt, 0) END AS DECIMAL(14,2)),
       ImportCost = CAST(CASE WHEN ch.N > 0 THEN 0 ELSE r.LandedThb - r.GoodsThb END AS DECIMAL(14,2)),
       r.DueDate, r.PaidDate, r.PayRef, r.PaidBy,
       IsPaid = CASE WHEN r.PaidDate IS NULL THEN 0 ELSE 1 END,
       IsOver = CASE WHEN r.PaidDate IS NULL AND r.DueDate < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END,
       DaysOver = CASE WHEN r.PaidDate IS NULL AND r.DueDate < CAST(GETDATE() AS DATE)
                       THEN DATEDIFF(DAY, r.DueDate, CAST(GETDATE() AS DATE)) ELSE 0 END,
       PaidAmt = CAST(r.PaidAmt AS DECIMAL(14,2))
FROM dbo.Pd_PoReceipt r
JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode
LEFT JOIN (SELECT ReceiptId, Amt = SUM(Amount) FROM dbo.Pd_PoCredit GROUP BY ReceiptId) cr ON cr.ReceiptId = r.ReceiptId
LEFT JOIN (SELECT ReceiptId, N = COUNT(*) FROM dbo.Pd_PoCharge GROUP BY ReceiptId) ch ON ch.ReceiptId = r.ReceiptId
WHERE r.Status = 'OK'
UNION ALL
SELECT ReceiptId = -c.ChargeId, r.VendorPONo, h.SupplierCode, SupplierName = c.Payee, s.PaymentDays,
       r.ReceiptDate, DocNo = c.Kind, SupInvoiceNo = r.SupInvoiceNo, Kind = c.Kind,
       Amount = c.Amount, ImportCost = CAST(0 AS DECIMAL(14,2)),
       r.DueDate, c.PaidDate, c.PayRef, c.PaidBy,
       IsPaid = CASE WHEN c.PaidDate IS NULL THEN 0 ELSE 1 END,
       IsOver = CASE WHEN c.PaidDate IS NULL AND r.DueDate < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END,
       DaysOver = CASE WHEN c.PaidDate IS NULL AND r.DueDate < CAST(GETDATE() AS DATE)
                       THEN DATEDIFF(DAY, r.DueDate, CAST(GETDATE() AS DATE)) ELSE 0 END,
       PaidAmt = CAST(CASE WHEN c.PaidDate IS NULL THEN 0 ELSE c.Amount END AS DECIMAL(14,2))
FROM dbo.Pd_PoCharge c
JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = c.ReceiptId AND r.Status = 'OK'
JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode;
GO

/* v_Ac_VatMonth (Account_Bridge) + คืนผู้ขาย (POCN) ลดภาษีซื้อ */
CREATE OR ALTER VIEW dbo.v_Ac_VatMonth
AS
WITH x AS (
    SELECT Side = 'OUT', Src = 'RV', D = ReceiptDate, Base = Net, Vat,
           Biz = CASE WHEN Subject LIKE N'%Product%' THEN 'PRD' WHEN Subject LIKE N'%Train%' THEN 'TRN' ELSE 'CAL' END
    FROM dbo.v_CL_TaxInvoice WHERE IsCancelled = 0
    UNION ALL
    SELECT 'OUT', 'CN', CreditDate, -Diff, -Vat,
           CASE WHEN Subject LIKE N'%Product%' THEN 'PRD' WHEN Subject LIKE N'%Train%' THEN 'TRN' ELSE 'CAL' END
    FROM dbo.v_CL_CreditNote WHERE RefKind = 'RV'
    UNION ALL
    /* เอกสารที่ระบบนี้ออก (Account_SalesDocs.sql) : RVN ภาษีขาย, CTN ที่อ้าง RVN ลดภาษีขาย, APN ภาษีซื้อ */
    SELECT 'OUT', 'RVN', r.RvDate, r.Net, r.Vat,
           CASE WHEN i.Subject LIKE N'%Product%' THEN 'PRD' WHEN i.Subject LIKE N'%Train%' THEN 'TRN' ELSE 'CAL' END
    FROM dbo.Ac_Rv r JOIN dbo.Ac_Inv i ON i.InvId = r.InvId WHERE r.Status = 'O'
    UNION ALL
    SELECT 'OUT', 'CTN', CtDate, -Diff, -Vat,
           CASE WHEN Subject LIKE N'%Product%' THEN 'PRD' WHEN Subject LIKE N'%Train%' THEN 'TRN' ELSE 'CAL' END
    FROM dbo.Ac_Ct WHERE Status = 'O' AND RefKind = 'RV'
    UNION ALL
    SELECT 'IN', 'APN', ApDate, Net, Vat, NULL FROM dbo.Ac_Ap WHERE Status = 'O' AND Vat <> 0
    UNION ALL
    SELECT 'IN', 'AP', APDate, Total - Discount, Vat, NULL FROM dbo.v_CL_Payable WHERE Vat <> 0
    UNION ALL
    SELECT 'IN', 'EI', ExpDate, Net, Vat, NULL FROM dbo.v_CL_Expense WHERE Src = 'EI' AND Vat <> 0
    UNION ALL
    /* สมุดรายจ่าย : Amount คือเงินที่จ่ายจริง (รวมภาษีซื้อ) */
    SELECT 'IN', 'EXP', ExpenseDate, Amount - VatAmt, VatAmt, NULL FROM dbo.Ac_Expense WHERE IsActive = 1 AND Status = 'A' AND VatAmt <> 0
    UNION ALL
    SELECT 'IN', 'PO', r.ReceiptDate, r.GoodsThb, r.VatAmt, NULL
    FROM dbo.Pd_PoReceipt r
    WHERE r.Status = 'OK' AND r.VatAmt <> 0
      AND NOT EXISTS (SELECT 1 FROM dbo.tblPayable a WHERE LTRIM(RTRIM(a.PoNo)) = r.VendorPONo)
    UNION ALL
    /* คืนผู้ขาย (Procurement_Edit) : ลดภาษีซื้อตามสัดส่วน VAT ของใบรับ ในวันที่คืน */
    SELECT 'IN', 'POCN', CAST(c.At AS DATE), -c.Amount, -CAST(c.Amount * r.VatAmt / r.GoodsThb AS DECIMAL(14,2)), NULL
    FROM dbo.Pd_PoCredit c
    JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = c.ReceiptId
    WHERE r.Status = 'OK' AND r.VatAmt <> 0 AND r.GoodsThb > 0
      AND NOT EXISTS (SELECT 1 FROM dbo.tblPayable a WHERE LTRIM(RTRIM(a.PoNo)) = r.VendorPONo)
)
SELECT Month = CONVERT(CHAR(7), D, 23), Side, Src, Biz, n = COUNT(*),
       Base = CAST(SUM(Base) AS DECIMAL(18,2)), Vat = CAST(SUM(Vat) AS DECIMAL(18,2))
FROM x
WHERE D IS NOT NULL
GROUP BY CONVERT(CHAR(7), D, 23), Side, Src, Biz;
GO

/* v_Ac_CashOut (Account_Bridge) : จ่ายผู้ขายอ่านจาก Pd_PoPayLog (จ่ายบางส่วน / ยกเลิกจ่ายตามวันจริง) ค่าขนส่ง / อากรไม่นับใบรับที่ยกเลิก */
CREATE OR ALTER VIEW dbo.v_Ac_CashOut
AS
SELECT Src = CAST('EXP' AS VARCHAR(6)), Ref = CONVERT(NVARCHAR(30), ExpenseId), PaidDate = ExpenseDate,
       Payee = CONVERT(NVARCHAR(200), Payee), Title = CONVERT(NVARCHAR(250), Title),
       ExpCode = CAST(NULL AS NVARCHAR(15)), Category = CONVERT(NVARCHAR(250), Category), Amount = CAST(Amount AS DECIMAL(18,2))
FROM dbo.Ac_Expense WHERE IsActive = 1 AND Status = 'A'
UNION ALL
SELECT 'PO', CONVERT(NVARCHAR(30), r.VendorPONo), l.CashDate, s.SupplierName,
       CONVERT(NVARCHAR(250), CASE WHEN l.CashAmt < 0 THEN N'ยกเลิกจ่ายผู้ขาย ' WHEN l.Action = 'PART' THEN N'จ่ายผู้ขายบางส่วน ' ELSE N'จ่ายผู้ขาย ' END + r.VendorPONo),
       NULL, N'จัดซื้อ', CAST(l.CashAmt AS DECIMAL(18,2))
FROM dbo.Pd_PoPayLog l
JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = l.ReceiptId
JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode
WHERE l.CashAmt IS NOT NULL AND l.CashAmt <> 0 AND l.ChargeId IS NULL
UNION ALL
SELECT 'POCHG', CONVERT(NVARCHAR(30), c.ChargeId), c.PaidDate, CONVERT(NVARCHAR(200), c.Payee), CONVERT(NVARCHAR(250), c.Kind),
       NULL, N'จัดซื้อ', CAST(c.Amount AS DECIMAL(18,2))
FROM dbo.Pd_PoCharge c JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = c.ReceiptId AND r.Status = 'OK'
WHERE c.PaidDate IS NOT NULL
UNION ALL
SELECT 'PM', p.PaymentNo, p.PayDate, p.SuppName, p.Subject, p.ExpCode, e.ExpName, p.Grand
FROM dbo.v_CL_PaymentVoucher p
LEFT JOIN dbo.v_CL_ExpCode e ON e.ExpCode = p.ExpCode
WHERE NOT EXISTS (SELECT 1 FROM dbo.tblPaymentVList l JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = LTRIM(RTRIM(l.PoNo))
                  WHERE l.PaymentNo = p.PaymentNo)
UNION ALL
SELECT Src, ExpNo, ExpDate, Payee, Title, ExpCode, ExpName, Amount FROM dbo.v_CL_Expense
UNION ALL
/* ใบสำคัญจ่ายที่ระบบนี้ออก (PMN) */
SELECT 'PMN', p.PmNo, p.PayDate, p.SupplierName, CONVERT(NVARCHAR(250), COALESCE(p.Note, N'จ่ายเจ้าหนี้ ' + p.PmNo)), NULL, N'เจ้าหนี้', p.Grand
FROM dbo.Ac_Pm p WHERE p.Status = 'O';
GO

/* ---------------------------------------------------------------------
   1) จ่ายเจ้าหนี้
   @ReceiptId < 0 = ค่าขนส่ง / อากร / พิธีการ (ChargeId)
   ยกเลิกการจ่าย : @Void = 1 (หรือส่งวันจ่ายว่างของใบที่จ่ายครบแล้ว แบบเดิม) ต้องมีเหตุผล ยกเลิกทุกครั้งที่จ่ายของใบนั้น
   แก้เลขใบแจ้งหนี้ / ครบกำหนด : ไม่ส่งวันจ่ายและยอดจ่าย
   จ่าย : @PayAmt ว่าง = จ่ายยอดค้างทั้งหมด  น้อยกว่ายอดค้าง = จ่ายบางส่วน (วันจ่าย = @PaidDate หรือวันนี้)
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_PayReceipt
  @ReceiptId INT, @SupInvoiceNo VARCHAR(30) = NULL, @DueDate DATE = NULL, @PaidDate DATE = NULL,
  @PayRef NVARCHAR(60) = NULL, @User NVARCHAR(50) = NULL,
  @Reason NVARCHAR(300) = NULL, @InvoiceAmt DECIMAL(14,2) = NULL, @PayAmt DECIMAL(14,2) = NULL, @PayBatch VARCHAR(40) = NULL,
  @Void BIT = 0
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  DECLARE @today DATE = CAST(GETDATE() AS DATE);
  SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
  BEGIN TRAN;
  IF @ReceiptId < 0
  BEGIN
    DECLARE @cid INT = -@ReceiptId, @cPaid DATE, @cAmt DECIMAL(14,2), @cRid INT, @cBy NVARCHAR(50), @cSt VARCHAR(8);
    SELECT @cPaid = c.PaidDate, @cAmt = c.Amount, @cRid = c.ReceiptId, @cBy = r.CreatedBy, @cSt = r.Status
    FROM dbo.Pd_PoCharge c WITH (UPDLOCK, HOLDLOCK) JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = c.ReceiptId
    WHERE c.ChargeId = @cid;
    IF @cRid IS NULL THROW 50729, N'ไม่พบค่าใช้จ่ายนี้', 1;
    IF @cPaid IS NOT NULL AND (@Void = 1 OR @PaidDate IS NULL)
    BEGIN
      IF @Reason IS NULL THROW 50743, N'ยกเลิกการจ่ายต้องใส่เหตุผล', 1;
      EXEC dbo.sp_Ac_AssertOpen @D = @cPaid;
      INSERT dbo.Pd_PoPayLog (ReceiptId, Action, Amount, PaidDate, Reason, ByName, ChargeId)
      VALUES (@cRid, 'VOID', @cAmt, @cPaid, @Reason, @User, @cid);
      UPDATE dbo.Pd_PoCharge SET PaidDate = NULL, PayRef = NULL, PaidBy = NULL WHERE ChargeId = @cid;
    END
    ELSE IF @cPaid IS NULL AND (@PaidDate IS NOT NULL OR @PayAmt IS NOT NULL) AND @Void = 0
    BEGIN
      DECLARE @cd DATE = ISNULL(@PaidDate, @today);
      IF @cSt <> 'OK' THROW 50748, N'จ่ายได้เฉพาะใบรับที่เข้าสต็อกแล้ว', 1;
      IF @cd > @today THROW 50722, N'วันจ่ายเป็นวันอนาคตไม่ได้', 1;
      IF NULLIF(@User, N'') IS NOT NULL AND @User = @cBy THROW 50744, N'คนรับของจ่ายใบที่ตัวเองรับไม่ได้', 1;
      EXEC dbo.sp_Ac_AssertOpen @D = @cd;
      UPDATE dbo.Pd_PoCharge SET PaidDate = @cd, PayRef = @PayRef, PaidBy = @User WHERE ChargeId = @cid;
      INSERT dbo.Pd_PoPayLog (ReceiptId, Action, Amount, PaidDate, Reason, ByName, ChargeId)
      VALUES (@cRid, 'PAY', @cAmt, @cd, @PayRef, @User, @cid);
    END
    ELSE IF @cPaid IS NOT NULL
      THROW 50742, N'จ่ายแล้ว ถ้าจะแก้ให้ยกเลิกการจ่ายก่อน', 1;
    COMMIT;
    RETURN;
  END

  DECLARE @rd DATE, @curPaid DATE, @curInv VARCHAR(30), @by NVARCHAR(50), @goods DECIMAL(14,2), @vat DECIMAL(14,2), @paidAmt DECIMAL(14,2);
  DECLARE @sup VARCHAR(10), @st VARCHAR(8), @pct DECIMAL(6,2), @inv VARCHAR(30), @batch VARCHAR(40), @expect DECIMAL(14,2);
  DECLARE @curDue DATE, @curRef NVARCHAR(60);
  SELECT @rd = r.ReceiptDate, @curPaid = r.PaidDate, @curInv = r.SupInvoiceNo, @by = r.CreatedBy, @curDue = r.DueDate, @curRef = r.PayRef,
         @goods = r.GoodsThb, @vat = r.VatAmt, @paidAmt = r.PaidAmt, @st = r.Status, @sup = h.SupplierCode
  FROM dbo.Pd_PoReceipt r WITH (UPDLOCK, HOLDLOCK)
  JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
  WHERE r.ReceiptId = @ReceiptId;
  IF @rd IS NULL THROW 50729, N'ไม่พบใบรับของ', 1;
  IF @st <> 'OK' THROW 50748, N'จ่ายได้เฉพาะใบรับที่เข้าสต็อกแล้ว', 1;
  IF @DueDate IS NOT NULL AND @DueDate < @rd THROW 50722, N'วันครบกำหนดต้องไม่ก่อนวันรับของ', 1;

  /* ยกเลิกการจ่ายทั้งหมดของใบ (จ่ายครบหรือบางส่วน) : เงินกลับเข้าในวันนี้ */
  IF @Void = 1 OR (@PaidDate IS NULL AND @PayAmt IS NULL AND @curPaid IS NOT NULL)
  BEGIN
    IF @curPaid IS NULL AND ISNULL(@paidAmt, 0) = 0 THROW 51700, N'ใบนี้ยังไม่มีการจ่าย', 1;
    IF @Reason IS NULL THROW 50743, N'ยกเลิกการจ่ายต้องใส่เหตุผล', 1;
    EXEC dbo.sp_Ac_AssertOpen @D = @today;
    DECLARE @back DECIMAL(14,2) = ISNULL((SELECT SUM(CashAmt) FROM dbo.Pd_PoPayLog WHERE ReceiptId = @ReceiptId AND ChargeId IS NULL AND CashAmt IS NOT NULL), 0);
    INSERT dbo.Pd_PoPayLog (ReceiptId, Action, Amount, InvoiceNo, PaidDate, Reason, ByName, CashAmt, CashDate)
    VALUES (@ReceiptId, 'VOID', @back, @curInv, @curPaid, @Reason, @User, -@back, @today);
    UPDATE dbo.Pd_PoReceipt
       SET DueDate = ISNULL(@DueDate, DueDate), PaidDate = NULL, PayRef = NULL, PaidBy = NULL, PaidAmt = 0, PayBatch = NULL
     WHERE ReceiptId = @ReceiptId;
    COMMIT;
    RETURN;
  END
  IF @curPaid IS NOT NULL THROW 50742, N'ใบนี้จ่ายครบแล้ว ถ้าจะแก้ให้ยกเลิกการจ่ายก่อน', 1;

  /* แก้เลขใบแจ้งหนี้ / ครบกำหนด : เลขใบแจ้งหนี้แก้ไม่ได้ถ้าจ่ายไปบางส่วนแล้ว */
  IF @PaidDate IS NULL AND @PayAmt IS NULL
  BEGIN
    DECLARE @newInv VARCHAR(30) = NULLIF(LTRIM(RTRIM(ISNULL(@SupInvoiceNo, @curInv))), '');
    IF ISNULL(@newInv, '') <> ISNULL(@curInv, '') AND ISNULL(@paidAmt, 0) > 0
      THROW 51705, N'จ่ายไปบางส่วนแล้ว เปลี่ยนเลขใบแจ้งหนี้ไม่ได้ ยกเลิกการจ่ายก่อน', 1;
    IF ISNULL(@newInv, '') <> ISNULL(@curInv, '') OR ISNULL(@DueDate, @curDue) <> @curDue
      INSERT dbo.Pd_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
      VALUES ('RECEIPT', CONVERT(NVARCHAR(40), @ReceiptId), 'EDIT',
              (SELECT SupInvoiceNo = @curInv, DueDate = @curDue FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES), @Reason, @User);
    UPDATE dbo.Pd_PoReceipt SET SupInvoiceNo = @newInv, DueDate = ISNULL(@DueDate, DueDate) WHERE ReceiptId = @ReceiptId;
    COMMIT;
    RETURN;
  END

  DECLARE @d DATE = ISNULL(@PaidDate, @today);
  IF @d > @today OR @d < @rd THROW 50722, N'วันจ่ายต้องไม่เป็นวันอนาคตและไม่ก่อนวันรับของ', 1;
  EXEC dbo.sp_Ac_AssertOpen @D = @d;
  SET @inv = NULLIF(LTRIM(RTRIM(ISNULL(@SupInvoiceNo, @curInv))), '');
  IF @inv IS NULL THROW 50745, N'ต้องมีเลขใบแจ้งหนี้ผู้ขาย', 1;
  IF ISNULL(@paidAmt, 0) > 0 AND ISNULL(@curInv, '') <> @inv THROW 51705, N'จ่ายไปบางส่วนแล้ว เปลี่ยนเลขใบแจ้งหนี้ไม่ได้ ยกเลิกการจ่ายก่อน', 1;
  IF NULLIF(@User, N'') IS NOT NULL AND @User = @by THROW 50744, N'คนรับของจ่ายใบที่ตัวเองรับไม่ได้', 1;
  SET @batch = ISNULL(NULLIF(LTRIM(RTRIM(@PayBatch)), ''), CONVERT(VARCHAR(40), NEWID()));
  IF EXISTS (SELECT 1 FROM dbo.Pd_PoReceipt r
             JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
             WHERE h.SupplierCode = @sup AND r.ReceiptId <> @ReceiptId AND r.Status = 'OK'
               AND r.SupInvoiceNo = @inv AND ISNULL(r.PayBatch, '') <> @batch)
    THROW 50746, N'เลขใบแจ้งหนี้ผู้ขายนี้ใช้กับใบรับอื่นแล้ว', 1;
  SET @expect = @goods + ISNULL(@vat, 0);
  SET @pct = ISNULL((SELECT CostVarPct FROM dbo.Pd_PurchaseSetting WHERE Id = 1), 5);
  IF @InvoiceAmt IS NOT NULL AND @expect > 0 AND ABS(@InvoiceAmt - @expect) * 100.0 > @expect * @pct
    THROW 50747, N'ยอดตามใบแจ้งหนี้ไม่ใกล้ยอดรับของ', 1;
  DECLARE @net DECIMAL(14,2) = dbo.fn_Pd_ReceiptNet(@ReceiptId);
  DECLARE @remain DECIMAL(14,2) = @net - ISNULL(@paidAmt, 0);
  IF @remain < 0 SET @remain = 0;
  DECLARE @pay DECIMAL(14,2) = ISNULL(@PayAmt, @remain);
  IF @pay < 0 THROW 50755, N'ยอดจ่ายติดลบไม่ได้', 1;
  IF @pay > @remain + 0.009 THROW 50755, N'จ่ายเกินยอดค้าง', 1;
  IF @pay <= 0 AND @remain > 0.009 THROW 50755, N'ยอดจ่ายต้องมากกว่า 0', 1;
  IF @pay < @remain - 0.009
  BEGIN
    UPDATE dbo.Pd_PoReceipt
       SET SupInvoiceNo = @inv, DueDate = ISNULL(@DueDate, DueDate), InvoiceAmt = ISNULL(@InvoiceAmt, InvoiceAmt),
           PaidAmt = PaidAmt + @pay, PayRef = @PayRef, PayBatch = @batch
     WHERE ReceiptId = @ReceiptId;
    INSERT dbo.Pd_PoPayLog (ReceiptId, Action, Amount, InvoiceNo, PaidDate, Reason, ByName, CashAmt, CashDate)
    VALUES (@ReceiptId, 'PART', @pay, @inv, @d, @PayRef, @User, @pay, @d);
    COMMIT;
    RETURN;
  END
  UPDATE dbo.Pd_PoReceipt
     SET SupInvoiceNo = @inv, DueDate = ISNULL(@DueDate, DueDate), InvoiceAmt = ISNULL(@InvoiceAmt, @expect),
         PaidDate = @d, PayRef = @PayRef, PaidBy = @User, PaidAmt = ISNULL(@paidAmt, 0) + @pay, PayBatch = @batch
   WHERE ReceiptId = @ReceiptId;
  INSERT dbo.Pd_PoPayLog (ReceiptId, Action, Amount, InvoiceNo, PaidDate, Reason, ByName, CashAmt, CashDate)
  VALUES (@ReceiptId, 'PAY', @pay, @inv, @d, @PayRef, @User, @pay, @d);
  COMMIT;
END
GO

/* sp_Pd_ReceivePO (Procurement_Rules) + วันที่รับต้องอยู่ในเดือนที่ยังไม่ปิด */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_ReceivePO
  @VendorPONo VARCHAR(20), @Lines NVARCHAR(MAX), @DocNo VARCHAR(30) = NULL, @User NVARCHAR(50) = NULL,
  @Fx DECIMAL(12,6) = NULL, @Freight DECIMAL(14,2) = 0, @Insurance DECIMAL(14,2) = 0, @Clearance DECIMAL(14,2) = 0, @Other DECIMAL(14,2) = 0,
  @ReceiptDate DATE = NULL, @SupInvoiceNo VARCHAR(30) = NULL, @ReceiptId INT = NULL OUTPUT,
  @AcceptVar BIT = 0, @VatAmt DECIMAL(14,2) = 0, @WhtAmt DECIMAL(14,2) = 0,
  @FreightPayee NVARCHAR(200) = NULL, @DutyPayee NVARCHAR(200) = NULL, @ClearPayee NVARCHAR(200) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  DECLARE @st VARCHAR(10), @pd DATE, @sup VARCHAR(10), @payDays SMALLINT, @d DATE = ISNULL(@ReceiptDate, CAST(GETDATE() AS DATE));
  SELECT @st = h.Status, @pd = h.PODate, @sup = h.SupplierCode, @payDays = s.PaymentDays
  FROM dbo.Pd_PurchaseOrder h JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode
  WHERE h.VendorPONo = @VendorPONo;
  IF @st IS NULL THROW 50705, N'ไม่พบใบสั่งซื้อ', 1;
  IF @st NOT IN ('SENT','PARTIAL') THROW 50721, N'รับของได้เฉพาะใบสั่งที่ส่งผู้ขายแล้ว', 1;
  IF @d > CAST(GETDATE() AS DATE) OR @d < @pd THROW 50722, N'วันที่รับต้องไม่เป็นวันอนาคตและไม่ก่อนวันสั่ง', 1;
  EXEC dbo.sp_Ac_AssertOpen @D = @d;
  SET @DocNo = NULLIF(LTRIM(RTRIM(@DocNo)), '');
  IF @DocNo IS NULL THROW 50723, N'ต้องใส่เลขเอกสารรับของ (ใบส่งของ / ใบกำกับของผู้ขาย)', 1;
  IF EXISTS (SELECT 1 FROM dbo.Pd_PoReceipt r JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
             WHERE h.SupplierCode = @sup AND r.DocNo = @DocNo AND r.Status <> 'VOID')
    THROW 50724, N'เลขเอกสารรับของนี้ของผู้ขายรายนี้บันทึกไปแล้ว', 1;
  IF ISNULL(@Freight,0)<0 OR ISNULL(@Insurance,0)<0 OR ISNULL(@Clearance,0)<0 OR ISNULL(@Other,0)<0
     OR ISNULL(@VatAmt,0)<0 OR ISNULL(@WhtAmt,0)<0
    THROW 50000, N'ค่าใช้จ่ายนำเข้าติดลบไม่ได้', 1;
  DECLARE @rate DECIMAL(12,6) = CASE WHEN @Fx IS NULL OR @Fx<=0 THEN 1 ELSE @Fx END;
  DECLARE @ch DECIMAL(18,4) = ISNULL(@Freight,0)+ISNULL(@Insurance,0)+ISNULL(@Clearance,0)+ISNULL(@Other,0);
  DECLARE @pct DECIMAL(6,2) = ISNULL((SELECT CostVarPct FROM dbo.Pd_PurchaseSetting WHERE Id = 1), 5);
  DECLARE @r TABLE([LineNo] SMALLINT, Qty DECIMAL(12,2), Cost DECIMAL(14,4), Duty DECIMAL(6,2), Thb DECIMAL(18,4), Landed DECIMAL(14,4),
                   OrderCost DECIMAL(14,4), ProductId INT);
  INSERT @r([LineNo], Qty, Cost, Duty)
  SELECT j.line, j.qty, j.cost, ISNULL(j.duty,0)
  FROM OPENJSON(@Lines) WITH (line SMALLINT, qty DECIMAL(12,2), cost DECIMAL(14,4), duty DECIMAL(6,2)) j
  WHERE j.qty>0;
  IF NOT EXISTS (SELECT 1 FROM @r) THROW 50725, N'ไม่มีรายการที่รับ', 1;
  IF EXISTS (SELECT 1 FROM @r WHERE Duty<0 OR Duty>100) THROW 50000, N'ภาษีนำเข้าต้องอยู่ระหว่าง 0 ถึง 100', 1;
  IF EXISTS (SELECT [LineNo] FROM @r GROUP BY [LineNo] HAVING COUNT(*) > 1) THROW 50726, N'บรรทัดเดียวกันส่งมาซ้ำ', 1;
  IF EXISTS (SELECT 1 FROM @r r WHERE NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine l WHERE l.VendorPONo=@VendorPONo AND l.[LineNo]=r.[LineNo]))
    THROW 50727, N'มีบรรทัดที่ไม่อยู่ในใบสั่งนี้', 1;
  DECLARE @rst VARCHAR(8), @over BIT = 0, @dutyThb DECIMAL(14,2);
  BEGIN TRAN;
    UPDATE r SET Cost = ISNULL(r.Cost, ISNULL(l.OrderCost, l.UnitCost)), OrderCost = ISNULL(l.OrderCost, l.UnitCost), ProductId = l.ProductId
    FROM @r r JOIN dbo.Pd_PurchaseOrderLine l WITH (UPDLOCK) ON l.VendorPONo=@VendorPONo AND l.[LineNo]=r.[LineNo];
    IF EXISTS (SELECT 1 FROM @r r JOIN dbo.Pd_PurchaseOrderLine l ON l.VendorPONo=@VendorPONo AND l.[LineNo]=r.[LineNo]
               WHERE r.Qty > l.Qty - l.QtyReceived)
      THROW 50728, N'รับเกินยอดค้างของใบสั่ง (ถ้าผู้ขายส่งเกิน ให้แก้ใบสั่งก่อน)', 1;
    IF EXISTS (SELECT 1 FROM @r WHERE ISNULL(OrderCost,0) > 0 AND ABS(ISNULL(Cost,0) - OrderCost) * 100.0 > OrderCost * @pct)
      SET @over = 1;
    SET @rst = CASE WHEN @over = 1 AND ISNULL(@AcceptVar, 0) = 0 THEN 'HOLD' ELSE 'OK' END;
    UPDATE @r SET Thb = Qty * ISNULL(Cost,0) * @rate;
    DECLARE @tot DECIMAL(18,4) = ISNULL((SELECT SUM(Thb) FROM @r), 0);
    UPDATE @r SET Landed = CAST(CASE WHEN Qty>0
      THEN (Thb + CASE WHEN @tot>0 THEN @ch*Thb/@tot ELSE 0 END + Thb*Duty/100.0) / Qty
      ELSE 0 END AS DECIMAL(14,4));
    SET @dutyThb = CAST(ISNULL((SELECT SUM(Thb*Duty/100.0) FROM @r),0) AS DECIMAL(14,2));
    INSERT dbo.Pd_PoReceipt(VendorPONo,ReceiptDate,DocNo,FxRate,Freight,Insurance,Clearance,OtherCost,GoodsThb,DutyThb,LandedThb,CreatedBy,DueDate,SupInvoiceNo,Status,VatAmt,WhtAmt)
    SELECT @VendorPONo, @d, @DocNo, @rate,
           ISNULL(@Freight,0), ISNULL(@Insurance,0), ISNULL(@Clearance,0), ISNULL(@Other,0),
           CAST(@tot AS DECIMAL(14,2)), @dutyThb,
           CAST(@tot + @ch + @dutyThb AS DECIMAL(14,2)),
           @User, DATEADD(DAY, ISNULL(@payDays, 30), @d), NULLIF(LTRIM(RTRIM(@SupInvoiceNo)), ''),
           @rst, ISNULL(@VatAmt,0), ISNULL(@WhtAmt,0);
    SET @ReceiptId = SCOPE_IDENTITY();
    INSERT dbo.Pd_PoReceiptLine (ReceiptId, [LineNo], ProductId, Qty, OrderCost, Cost, Landed)
    SELECT @ReceiptId, [LineNo], ProductId, Qty, OrderCost, Cost, Landed FROM @r;
    IF NULLIF(LTRIM(RTRIM(@FreightPayee)), N'') IS NOT NULL AND ISNULL(@Freight,0) > 0
      INSERT dbo.Pd_PoCharge (ReceiptId, Kind, Payee, Amount) VALUES (@ReceiptId, 'FREIGHT', @FreightPayee, @Freight);
    IF NULLIF(LTRIM(RTRIM(@FreightPayee)), N'') IS NOT NULL AND ISNULL(@Insurance,0) > 0
      INSERT dbo.Pd_PoCharge (ReceiptId, Kind, Payee, Amount) VALUES (@ReceiptId, 'INSURANCE', @FreightPayee, @Insurance);
    IF NULLIF(LTRIM(RTRIM(@ClearPayee)), N'') IS NOT NULL AND ISNULL(@Clearance,0) > 0
      INSERT dbo.Pd_PoCharge (ReceiptId, Kind, Payee, Amount) VALUES (@ReceiptId, 'CLEAR', @ClearPayee, @Clearance);
    IF NULLIF(LTRIM(RTRIM(@DutyPayee)), N'') IS NOT NULL AND @dutyThb > 0
      INSERT dbo.Pd_PoCharge (ReceiptId, Kind, Payee, Amount) VALUES (@ReceiptId, 'DUTY', @DutyPayee, @dutyThb);
    IF NULLIF(LTRIM(RTRIM(@ClearPayee)), N'') IS NOT NULL AND ISNULL(@Other,0) > 0
      INSERT dbo.Pd_PoCharge (ReceiptId, Kind, Payee, Amount) VALUES (@ReceiptId, 'OTHER', @ClearPayee, @Other);
    IF @rst = 'OK' EXEC dbo.sp_Pd_ApplyReceipt @ReceiptId = @ReceiptId, @User = @User;
  COMMIT;
  SELECT ReceiptId = @ReceiptId, Hold = CASE WHEN @rst = 'HOLD' THEN 1 ELSE 0 END;
END
GO

/* ผู้จัดการรับราคาที่ต่างจากใบสั่งเกินเกณฑ์ : เข้าสต็อกตามวันรับ เดือนนั้นต้องยังไม่ปิด */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_PostHold
  @ReceiptId INT, @User NVARCHAR(50) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  BEGIN TRAN;
    DECLARE @rd DATE;
    SELECT @rd = ReceiptDate FROM dbo.Pd_PoReceipt WITH (UPDLOCK) WHERE ReceiptId = @ReceiptId AND Status = 'HOLD';
    IF @rd IS NULL THROW 50748, N'ไม่มีใบรับที่รออนุมัติส่วนต่างราคา', 1;
    EXEC dbo.sp_Ac_AssertOpen @D = @rd;
    UPDATE dbo.Pd_PoReceipt SET Status = 'OK' WHERE ReceiptId = @ReceiptId;
    EXEC dbo.sp_Pd_ApplyReceipt @ReceiptId = @ReceiptId, @User = @User;
  COMMIT;
END
GO

/* sp_Pd_VoidReceipt (Procurement_Rules) + จ่ายบางส่วน / ค่าขนส่งที่จ่ายแล้ว / เดือนที่ปิด */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_VoidReceipt
  @ReceiptId INT, @User NVARCHAR(50) = NULL, @Reason NVARCHAR(300) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50750, N'ยกเลิกใบรับต้องใส่เหตุผล', 1;
  DECLARE @no VARCHAR(20), @st VARCHAR(8), @paid DATE, @doc VARCHAR(30), @rdt DATE, @pamt DECIMAL(14,2);
  BEGIN TRAN;
    SELECT @no = VendorPONo, @st = Status, @paid = PaidDate, @doc = DocNo, @rdt = ReceiptDate, @pamt = PaidAmt
    FROM dbo.Pd_PoReceipt WITH (UPDLOCK, HOLDLOCK) WHERE ReceiptId = @ReceiptId;
    IF @no IS NULL THROW 50729, N'ไม่พบใบรับของ', 1;
    IF @st = 'VOID' THROW 50748, N'ใบรับนี้ยกเลิกไปแล้ว', 1;
    IF @st = 'HOLD'
    BEGIN
      UPDATE dbo.Pd_PoReceipt SET Status = 'VOID' WHERE ReceiptId = @ReceiptId;
      COMMIT;
      RETURN;
    END
    IF @paid IS NOT NULL OR ISNULL(@pamt, 0) > 0 THROW 50749, N'จ่ายแล้ว (ทั้งหมดหรือบางส่วน) ยกเลิกการจ่ายก่อนจึงยกเลิกใบรับได้', 1;
    IF EXISTS (SELECT 1 FROM dbo.Pd_PoCharge WHERE ReceiptId = @ReceiptId AND PaidDate IS NOT NULL)
      THROW 51702, N'ค่าขนส่ง / อากรของใบรับนี้จ่ายแล้ว ยกเลิกการจ่ายก่อนจึงยกเลิกใบรับได้', 1;
    EXEC dbo.sp_Ac_AssertOpen @D = @rdt;
    DECLARE @tdy DATE = CAST(GETDATE() AS DATE);
    EXEC dbo.sp_Ac_AssertOpen @D = @tdy;
    DECLARE @ln SMALLINT, @q DECIMAL(12,2), @landed DECIMAL(14,4), @pid INT, @kind CHAR(1), @sku VARCHAR(40);
    DECLARE @oh DECIMAL(12,2), @avg DECIMAL(14,4), @new DECIMAL(14,4);
    DECLARE cur CURSOR LOCAL FAST_FORWARD FOR
      SELECT rl.[LineNo], rl.Qty, rl.Landed, rl.ProductId, l.LineKind, p.Sku
      FROM dbo.Pd_PoReceiptLine rl
      JOIN dbo.Pd_PurchaseOrderLine l ON l.VendorPONo = @no AND l.[LineNo] = rl.[LineNo]
      LEFT JOIN dbo.Pd_Product p ON p.ProductId = rl.ProductId
      WHERE rl.ReceiptId = @ReceiptId;
    OPEN cur; FETCH NEXT FROM cur INTO @ln, @q, @landed, @pid, @kind, @sku;
    WHILE @@FETCH_STATUS = 0
    BEGIN
      IF @kind <> 'E' AND ISNULL(@sku, '') <> 'SVC-REPAIR'
      BEGIN
        SELECT @oh = OnHand, @avg = AvgCost FROM dbo.Pd_Product WITH (UPDLOCK) WHERE ProductId = @pid;
        IF ISNULL(@oh, 0) < @q THROW 50751, N'สต็อกถูกจ่ายออกแล้ว ยกเลิกใบรับทั้งใบไม่ได้ ให้คืนผู้ขายเท่าที่เหลือ', 1;
        SET @new = CASE WHEN @oh - @q > 0 THEN (@oh * @avg - @q * @landed) / (@oh - @q) ELSE 0 END;
        UPDATE dbo.Pd_Product SET OnHand = OnHand - @q, AvgCost = @new, UpdatedAt = SYSDATETIME() WHERE ProductId = @pid;
        INSERT dbo.Pd_StockMove (MoveDate, MoveType, ProductId, Qty, UnitCost, DocNo, VendorPONo, Note, CreatedBy)
        VALUES (CAST(GETDATE() AS DATE), 'ADJ', @pid, -@q, @landed, @doc, @no, LEFT(N'ยกเลิกใบรับ ' + ISNULL(@Reason, N''), 300), @User);
      END
      UPDATE dbo.Pd_PurchaseOrderLine
         SET QtyReceived = CASE WHEN QtyReceived - @q < 0 THEN 0 ELSE QtyReceived - @q END
       WHERE VendorPONo = @no AND [LineNo] = @ln;
      FETCH NEXT FROM cur INTO @ln, @q, @landed, @pid, @kind, @sku;
    END
    CLOSE cur; DEALLOCATE cur;
    UPDATE dbo.Pd_PoReceipt SET Status = 'VOID', PaidAmt = 0 WHERE ReceiptId = @ReceiptId;
    UPDATE dbo.Pd_PurchaseOrder
       SET Status = CASE
             WHEN EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @no AND QtyReceived > 0)
                  AND EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @no AND QtyReceived < Qty)
               THEN 'PARTIAL'
             WHEN EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @no AND QtyReceived > 0)
               THEN 'RECEIVED'
             ELSE 'SENT' END
     WHERE VendorPONo = @no AND Status IN ('PARTIAL','RECEIVED','SENT');
    INSERT dbo.Pd_PoPayLog (ReceiptId, Action, Reason, ByName) VALUES (@ReceiptId, 'VOIDGR', @Reason, @User);
  COMMIT;
END
GO

/* sp_Pd_ReturnVendor (Procurement_Rules) + จ่ายบางส่วนแล้วคืนไม่ได้ / เดือนที่ปิด */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_ReturnVendor
  @ReceiptId INT, @LineNo SMALLINT, @Qty DECIMAL(12,2), @User NVARCHAR(50) = NULL, @Reason NVARCHAR(300) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50750, N'คืนผู้ขายต้องใส่เหตุผล', 1;
  IF ISNULL(@Qty, 0) <= 0 THROW 50752, N'จำนวนที่คืนต้องมากกว่า 0', 1;
  DECLARE @no VARCHAR(20), @st VARCHAR(8), @paid DATE, @rate DECIMAL(12,6), @cost DECIMAL(14,4), @landed DECIMAL(14,4);
  DECLARE @pid INT, @have DECIMAL(12,2), @back DECIMAL(12,2), @kind CHAR(1), @sku VARCHAR(40);
  DECLARE @oh DECIMAL(12,2), @avg DECIMAL(14,4), @new DECIMAL(14,4), @amt DECIMAL(14,2);
  BEGIN TRAN;
    SELECT @no = r.VendorPONo, @st = r.Status, @paid = CASE WHEN r.PaidAmt > 0 THEN ISNULL(r.PaidDate, '19000101') ELSE r.PaidDate END, @rate = r.FxRate
    FROM dbo.Pd_PoReceipt r WITH (UPDLOCK, HOLDLOCK) WHERE r.ReceiptId = @ReceiptId;
    IF @no IS NULL THROW 50729, N'ไม่พบใบรับของ', 1;
    IF @st <> 'OK' THROW 50748, N'คืนได้เฉพาะใบรับที่เข้าสต็อกแล้ว', 1;
    IF @paid IS NOT NULL THROW 50749, N'จ่ายแล้ว (ทั้งหมดหรือบางส่วน) ยกเลิกการจ่ายก่อนจึงคืนผู้ขายได้', 1;
    DECLARE @tdy DATE = CAST(GETDATE() AS DATE);
    EXEC dbo.sp_Ac_AssertOpen @D = @tdy;
    SELECT @cost = rl.Cost, @landed = rl.Landed, @pid = rl.ProductId, @have = rl.Qty, @kind = l.LineKind, @sku = p.Sku
    FROM dbo.Pd_PoReceiptLine rl
    JOIN dbo.Pd_PurchaseOrderLine l ON l.VendorPONo = @no AND l.[LineNo] = rl.[LineNo]
    LEFT JOIN dbo.Pd_Product p ON p.ProductId = rl.ProductId
    WHERE rl.ReceiptId = @ReceiptId AND rl.[LineNo] = @LineNo;
    IF @have IS NULL THROW 50727, N'ไม่มีบรรทัดนี้ในใบรับ', 1;
    SELECT @back = ISNULL(SUM(Qty), 0) FROM dbo.Pd_PoCredit WHERE ReceiptId = @ReceiptId AND [LineNo] = @LineNo;
    IF @Qty > @have - @back THROW 50752, N'คืนเกินจำนวนที่รับในใบนี้', 1;
    IF @kind <> 'E' AND ISNULL(@sku, '') <> 'SVC-REPAIR'
    BEGIN
      SELECT @oh = OnHand, @avg = AvgCost FROM dbo.Pd_Product WITH (UPDLOCK) WHERE ProductId = @pid;
      IF ISNULL(@oh, 0) < @Qty THROW 50751, N'สต็อกไม่พอสำหรับจำนวนที่คืน', 1;
      SET @new = CASE WHEN @oh - @Qty > 0 THEN (@oh * @avg - @Qty * @landed) / (@oh - @Qty) ELSE 0 END;
      UPDATE dbo.Pd_Product SET OnHand = OnHand - @Qty, AvgCost = @new, UpdatedAt = SYSDATETIME() WHERE ProductId = @pid;
      INSERT dbo.Pd_StockMove (MoveDate, MoveType, ProductId, Qty, UnitCost, DocNo, VendorPONo, Note, CreatedBy)
      VALUES (CAST(GETDATE() AS DATE), 'ADJ', @pid, -@Qty, @landed, LEFT(@no, 30), @no, LEFT(N'คืนผู้ขาย ' + @Reason, 300), @User);
    END
    SET @amt = CAST(@Qty * ISNULL(@cost, 0) * ISNULL(@rate, 1) AS DECIMAL(14,2));
    INSERT dbo.Pd_PoCredit (ReceiptId, [LineNo], Qty, Amount, Reason, ByName) VALUES (@ReceiptId, @LineNo, @Qty, @amt, @Reason, @User);
    UPDATE dbo.Pd_PurchaseOrderLine
       SET QtyReceived = CASE WHEN QtyReceived - @Qty < 0 THEN 0 ELSE QtyReceived - @Qty END
     WHERE VendorPONo = @no AND [LineNo] = @LineNo;
    UPDATE dbo.Pd_PurchaseOrder
       SET Status = CASE
             WHEN EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @no AND QtyReceived > 0)
                  AND EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @no AND QtyReceived < Qty)
               THEN 'PARTIAL'
             WHEN NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @no AND QtyReceived > 0)
               THEN 'SENT'
             ELSE Status END
     WHERE VendorPONo = @no AND Status IN ('PARTIAL','RECEIVED');
  COMMIT;
END
GO

/* ---------------------------------------------------------------------
   5) แก้หัวใบรับก่อนจ่าย : เลขเอกสาร ใบแจ้งหนี้ ครบกำหนด VAT หัก ณ ที่จ่าย (วันที่ อัตราแลกเปลี่ยน และจำนวน : ยกเลิกแล้วรับใหม่)
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_EditReceipt
  @ReceiptId INT, @DocNo VARCHAR(30), @SupInvoiceNo VARCHAR(30) = NULL, @DueDate DATE = NULL,
  @VatAmt DECIMAL(14,2) = 0, @WhtAmt DECIMAL(14,2) = 0, @Reason NVARCHAR(400) = NULL, @User NVARCHAR(50) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
  SET @DocNo = NULLIF(LTRIM(RTRIM(@DocNo)), '');
  SET @SupInvoiceNo = NULLIF(LTRIM(RTRIM(@SupInvoiceNo)), '');
  IF @Reason IS NULL THROW 51706, N'แก้ใบรับต้องใส่เหตุผล', 1;
  IF @DocNo IS NULL THROW 50723, N'ต้องใส่เลขเอกสารรับของ (ใบส่งของ / ใบกำกับของผู้ขาย)', 1;
  IF ISNULL(@VatAmt, 0) < 0 OR ISNULL(@WhtAmt, 0) < 0 THROW 51707, N'VAT และหัก ณ ที่จ่ายติดลบไม่ได้', 1;
  BEGIN TRAN;
  DECLARE @st VARCHAR(8), @rd DATE, @paid DATE, @paidAmt DECIMAL(14,2), @sup VARCHAR(10), @goods DECIMAL(14,2), @old NVARCHAR(MAX);
  SELECT @st = r.Status, @rd = r.ReceiptDate, @paid = r.PaidDate, @paidAmt = r.PaidAmt, @sup = h.SupplierCode, @goods = r.GoodsThb,
         @old = (SELECT r.DocNo, r.SupInvoiceNo, r.DueDate, r.VatAmt, r.WhtAmt FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES)
  FROM dbo.Pd_PoReceipt r WITH (UPDLOCK, HOLDLOCK) JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
  WHERE r.ReceiptId = @ReceiptId;
  IF @st IS NULL THROW 50729, N'ไม่พบใบรับของ', 1;
  IF @st = 'VOID' THROW 50748, N'ใบรับนี้ยกเลิกแล้ว', 1;
  IF @paid IS NOT NULL OR ISNULL(@paidAmt, 0) > 0 THROW 51703, N'ใบรับนี้มีการจ่ายแล้ว (ทั้งหมดหรือบางส่วน) ยกเลิกการจ่ายก่อน', 1;
  IF @DueDate IS NOT NULL AND @DueDate < @rd THROW 50722, N'วันครบกำหนดต้องไม่ก่อนวันรับของ', 1;
  IF ISNULL(@WhtAmt, 0) > @goods THROW 51707, N'หัก ณ ที่จ่ายเกินมูลค่าสินค้า', 1;
  EXEC dbo.sp_Ac_AssertOpen @D = @rd;
  IF EXISTS (SELECT 1 FROM dbo.Pd_PoReceipt r JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
             WHERE h.SupplierCode = @sup AND r.DocNo = @DocNo AND r.Status <> 'VOID' AND r.ReceiptId <> @ReceiptId)
    THROW 50724, N'เลขเอกสารรับของนี้ของผู้ขายรายนี้บันทึกไปแล้ว', 1;
  IF @SupInvoiceNo IS NOT NULL AND EXISTS (SELECT 1 FROM dbo.Pd_PoReceipt r JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
             WHERE h.SupplierCode = @sup AND r.SupInvoiceNo = @SupInvoiceNo AND r.Status = 'OK' AND r.ReceiptId <> @ReceiptId AND r.PaidDate IS NOT NULL)
    THROW 50746, N'เลขใบแจ้งหนี้ผู้ขายนี้ใช้กับใบรับที่จ่ายแล้ว', 1;
  INSERT dbo.Pd_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
  VALUES ('RECEIPT', CONVERT(NVARCHAR(40), @ReceiptId), 'EDIT', @old, @Reason, @User);
  UPDATE dbo.Pd_PoReceipt
     SET DocNo = @DocNo, SupInvoiceNo = @SupInvoiceNo, DueDate = ISNULL(@DueDate, DueDate), VatAmt = ISNULL(@VatAmt, 0), WhtAmt = ISNULL(@WhtAmt, 0)
   WHERE ReceiptId = @ReceiptId;
  COMMIT;
END
GO

/* ---------------------------------------------------------------------
   6) ใบสั่ง : ถอนคำขออนุมัติ / ถอยใบที่อนุมัติแล้วกลับเป็นร่าง / ลบใบร่างที่ไม่เคยส่ง / ลบบรรทัดค่าบริการ
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_RecallPO
  @VendorPONo VARCHAR(20), @User NVARCHAR(50) = NULL, @Reason NVARCHAR(300) = NULL, @CanAll BIT = 0
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
  IF @Reason IS NULL THROW 51710, N'ถอนคำขออนุมัติต้องใส่เหตุผล', 1;
  BEGIN TRAN;
  DECLARE @st VARCHAR(10), @by NVARCHAR(50);
  SELECT @st = Status, @by = CreatedBy FROM dbo.Pd_PurchaseOrder WITH (UPDLOCK, HOLDLOCK) WHERE VendorPONo = @VendorPONo;
  IF @st IS NULL THROW 50705, N'ไม่พบใบสั่งซื้อ', 1;
  IF @st <> 'WAITAPP' THROW 51711, N'ถอนได้เฉพาะใบที่รออนุมัติ', 1;
  IF ISNULL(@CanAll, 0) = 0 AND ISNULL(@by, N'') <> ISNULL(@User, N'') THROW 51712, N'ถอนได้เฉพาะใบที่ตัวเองสร้าง', 1;
  UPDATE dbo.Pd_PurchaseOrder
     SET Status = 'DRAFT', RejectNote = LEFT(N'ถอนคำขอ : ' + @Reason + N' (' + ISNULL(@User, N'') + N')', 300),
         Approved1By = NULL, Approved1At = NULL, Approved2By = NULL, Approved2At = NULL
   WHERE VendorPONo = @VendorPONo;
  COMMIT;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Pd_ReopenPO
  @VendorPONo VARCHAR(20), @User NVARCHAR(50) = NULL, @Reason NVARCHAR(300) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
  IF @Reason IS NULL THROW 51713, N'ถอยใบสั่งกลับเป็นร่างต้องใส่เหตุผล', 1;
  BEGIN TRAN;
  DECLARE @st VARCHAR(10), @old NVARCHAR(MAX);
  SELECT @st = Status,
         @old = (SELECT Status, ApproveLevel, Approved1By, Approved1At, Approved2By, Approved2At FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES)
  FROM dbo.Pd_PurchaseOrder WITH (UPDLOCK, HOLDLOCK) WHERE VendorPONo = @VendorPONo;
  IF @st IS NULL THROW 50705, N'ไม่พบใบสั่งซื้อ', 1;
  IF @st <> 'APPROVED' THROW 51714, N'ถอยกลับเป็นร่างได้เฉพาะใบที่อนุมัติแล้วแต่ยังไม่ส่งผู้ขาย', 1;
  INSERT dbo.Pd_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy) VALUES ('PO', @VendorPONo, 'REOPEN', @old, @Reason, @User);
  INSERT dbo.Pd_PoApproveLog (VendorPONo, Action, ByName, Note) VALUES (@VendorPONo, 'REOPEN', @User, @Reason);
  UPDATE dbo.Pd_PurchaseOrder
     SET Status = 'DRAFT', ApproveLevel = NULL, Approved1By = NULL, Approved1At = NULL, Approved2By = NULL, Approved2At = NULL,
         RejectNote = LEFT(N'ถอยกลับเป็นร่าง : ' + @Reason + N' (' + ISNULL(@User, N'') + N')', 300)
   WHERE VendorPONo = @VendorPONo;
  COMMIT;
END
GO

/* ลบใบร่างที่ไม่เคยส่งอนุมัติ ไม่มีการรับของ ไม่ผูกงานซ่อมหรือหนังสือรับรองหัก ณ ที่จ่าย  ใบขอซื้อที่เปิดใบนี้กลับเป็นรอเปิดใบสั่ง */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_DeleteDraftPO
  @VendorPONo VARCHAR(20), @User NVARCHAR(50) = NULL, @Reason NVARCHAR(300) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  BEGIN TRAN;
  DECLARE @st VARCHAR(10), @sub DATETIME2(0), @old NVARCHAR(MAX);
  SELECT @st = h.Status, @sub = h.SubmitAt,
         @old = (SELECT h.SupplierCode, h.PODate, h.ETA, h.Remark, h.CreatedBy, h.QNNo,
                        Lines = (SELECT l.[LineNo], l.ProductId, l.Qty, l.UnitCost, l.LineKind, l.Description
                                 FROM dbo.Pd_PurchaseOrderLine l WHERE l.VendorPONo = h.VendorPONo FOR JSON PATH)
                 FOR JSON PATH, WITHOUT_ARRAY_WRAPPER)
  FROM dbo.Pd_PurchaseOrder h WITH (UPDLOCK, HOLDLOCK) WHERE h.VendorPONo = @VendorPONo;
  IF @st IS NULL THROW 50705, N'ไม่พบใบสั่งซื้อ', 1;
  IF @st <> 'DRAFT' OR @sub IS NOT NULL
    THROW 51715, N'ลบได้เฉพาะใบร่างที่ไม่เคยส่งอนุมัติ ใบอื่นให้ยกเลิกพร้อมเหตุผล', 1;
  IF EXISTS (SELECT 1 FROM dbo.Pd_PoReceipt WHERE VendorPONo = @VendorPONo)
    THROW 51715, N'ใบนี้มีการรับของแล้ว ลบไม่ได้', 1;
  IF OBJECT_ID('dbo.Qt_RepairSend') IS NOT NULL AND EXISTS (SELECT 1 FROM dbo.Qt_RepairSend WHERE PoNo = @VendorPONo AND Status <> 'CANCEL')
    THROW 51716, N'ใบสั่งนี้ผูกกับงานส่งซ่อมผู้รับเหมา ยกเลิกงานส่งที่หน้างานซ่อมแทน', 1;
  IF OBJECT_ID('dbo.Ac_WHCert') IS NOT NULL AND EXISTS (SELECT 1 FROM dbo.Ac_WHCert WHERE SrcKind = 'PO' AND SrcRef = @VendorPONo AND IsVoid = 0)
    THROW 51716, N'ใบสั่งนี้ออกหนังสือรับรองหัก ณ ที่จ่ายแล้ว ลบไม่ได้', 1;
  INSERT dbo.Pd_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
  VALUES ('PO', @VendorPONo, 'DELETE', @old, NULLIF(LTRIM(RTRIM(@Reason)), N''), @User);
  UPDATE dbo.Pd_PurchaseRequest SET Status = 'OPEN', VendorPONo = NULL, UpdatedBy = @User, UpdatedAt = SYSDATETIME()
   WHERE VendorPONo = @VendorPONo AND Status = 'PO';
  DELETE dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @VendorPONo;
  DELETE dbo.Pd_PoApproveLog WHERE VendorPONo = @VendorPONo;
  DELETE dbo.Pd_PurchaseOrder WHERE VendorPONo = @VendorPONo;
  COMMIT;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Pd_DeleteExpenseLine
  @VendorPONo VARCHAR(20), @LineNo SMALLINT, @User NVARCHAR(50) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  BEGIN TRAN;
  DECLARE @st VARCHAR(10);
  SELECT @st = Status FROM dbo.Pd_PurchaseOrder WITH (UPDLOCK, HOLDLOCK) WHERE VendorPONo = @VendorPONo;
  IF @st IS NULL THROW 50705, N'ไม่พบใบสั่งซื้อ', 1;
  IF @st <> 'DRAFT' THROW 50706, N'ลบบรรทัดค่าบริการได้เฉพาะใบร่าง', 1;
  IF NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @VendorPONo AND [LineNo] = @LineNo AND LineKind = 'E')
    THROW 51717, N'ไม่พบบรรทัดค่าบริการนี้ (บรรทัดสินค้าแก้ในตารางรายการของใบร่าง)', 1;
  DELETE dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @VendorPONo AND [LineNo] = @LineNo AND LineKind = 'E';
  COMMIT;
END
GO

/* sp_Pd_CreatePOFromSuggest (Procurement_Workflow) : เลขใบสั่งใช้ TRY_CAST (เลขที่ไม่ใช่ตัวเลขไม่ทำให้สร้างใบไม่ได้) */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_CreatePOFromSuggest
  @SupplierCode VARCHAR(10), @User NVARCHAR(50)=NULL, @VendorPONo VARCHAR(20)=NULL OUTPUT, @Lines NVARCHAR(MAX)=NULL
AS
BEGIN
  SET XACT_ABORT ON;
  IF NOT EXISTS (SELECT 1 FROM dbo.Pd_Supplier WHERE SupplierCode = @SupplierCode) THROW 50703, N'ไม่พบผู้ขาย', 1;
  IF EXISTS (SELECT 1 FROM dbo.Pd_Supplier WHERE SupplierCode = @SupplierCode AND Active = 0)
    THROW 50704, N'ผู้ขายนี้ปิดใช้งานแล้ว สั่งซื้อไม่ได้', 1;
  DECLARE @src TABLE(ProductId INT, Qty DECIMAL(12,2), Cost DECIMAL(14,4), Sku VARCHAR(20));
  IF @Lines IS NULL
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM dbo.v_Pd_ReorderSuggest WHERE SupplierCode=@SupplierCode) RETURN;
    INSERT @src SELECT ProductId, SuggestQty, AvgCost, Sku
      FROM dbo.v_Pd_ReorderSuggest WHERE SupplierCode=@SupplierCode AND SuggestQty>0;
  END
  ELSE
  BEGIN
    INSERT @src
    SELECT p.ProductId, j.qty, ISNULL(j.cost, p.AvgCost), p.Sku
    FROM OPENJSON(@Lines) WITH (id INT, qty DECIMAL(12,2), cost DECIMAL(14,4)) j
    JOIN dbo.Pd_Product p ON p.ProductId = j.id
    WHERE p.SupplierCode = @SupplierCode AND j.qty > 0;
  END
  IF NOT EXISTS (SELECT 1 FROM @src) RETURN;
  DECLARE @yy CHAR(2)=RIGHT(CAST(YEAR(GETDATE()) AS VARCHAR),2);
  BEGIN TRAN;
    SELECT @VendorPONo='PO-V'+@yy+RIGHT('0000'+CAST(ISNULL(MAX(TRY_CAST(RIGHT(VendorPONo,4) AS INT)),0)+1 AS VARCHAR),4)
      FROM dbo.Pd_PurchaseOrder WITH (TABLOCKX) WHERE VendorPONo LIKE 'PO-V'+@yy+'%';
    IF @VendorPONo IS NULL SET @VendorPONo = 'PO-V' + @yy + '0001';
    INSERT dbo.Pd_PurchaseOrder(VendorPONo,SupplierCode,PODate,ETA,Status,CreatedBy)
    SELECT @VendorPONo,@SupplierCode,CAST(GETDATE() AS DATE),DATEADD(DAY,LeadDays,CAST(GETDATE() AS DATE)),'DRAFT',@User
      FROM dbo.Pd_Supplier WHERE SupplierCode=@SupplierCode;
    INSERT dbo.Pd_PurchaseOrderLine(VendorPONo,[LineNo],ProductId,Qty,UnitCost,OrderCost)
    SELECT @VendorPONo, ROW_NUMBER() OVER (ORDER BY Sku), ProductId, Qty, Cost, Cost FROM @src;
  COMMIT;
END
GO

/* ---------------------------------------------------------------------
   8) ส่งอนุมัติ : ยอดเกินวงเงินขอราคา สินค้าทุกบรรทัดต้องมีราคาผู้ขายอย่างน้อย 3 ราย
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_SubmitPO
  @VendorPONo VARCHAR(20), @User NVARCHAR(50) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  DECLARE @st VARCHAR(10), @amt DECIMAL(14,2), @lv TINYINT, @a1 DECIMAL(14,2), @a2 DECIMAL(14,2), @rfq DECIMAL(14,2), @miss NVARCHAR(400);
  BEGIN TRAN;
  SELECT @st = Status FROM dbo.Pd_PurchaseOrder WITH (UPDLOCK, HOLDLOCK) WHERE VendorPONo = @VendorPONo;
  IF @st IS NULL THROW 50705, N'ไม่พบใบสั่งซื้อ', 1;
  IF @st <> 'DRAFT' THROW 50712, N'ส่งอนุมัติได้เฉพาะใบร่าง', 1;
  IF NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @VendorPONo) THROW 50709, N'ใบสั่งต้องมีอย่างน้อย 1 รายการ', 1;
  SELECT @amt = AmountThb FROM dbo.v_Pd_POStatus WHERE VendorPONo = @VendorPONo;
  SELECT @a1 = Approve1Amt, @a2 = Approve2Amt, @rfq = RfqMinAmt FROM dbo.Pd_PurchaseSetting WHERE Id = 1;
  IF @amt > ISNULL(@rfq, 200000)
  BEGIN
    SELECT @miss = STRING_AGG(CONVERT(NVARCHAR(40), p.Sku), N', ')
    FROM dbo.Pd_PurchaseOrderLine l
    JOIN dbo.Pd_Product p ON p.ProductId = l.ProductId
    WHERE l.VendorPONo = @VendorPONo AND l.LineKind = 'S'
      AND (SELECT COUNT(DISTINCT pr.SupplierCode) FROM dbo.Pd_SupplierPrice pr WHERE pr.ProductId = l.ProductId) < 3;
    IF @miss IS NOT NULL
    BEGIN
      DECLARE @msg NVARCHAR(600) = LEFT(N'ยอดเกินวงเงินขอราคา สินค้าทุกบรรทัดต้องมีราคาผู้ขายอย่างน้อย 3 ราย ยังขาด : ' + @miss, 600);
      THROW 50741, @msg, 1;
    END
  END
  SET @lv = CASE WHEN @amt > ISNULL(@a2, 200000) THEN 2 WHEN @amt > ISNULL(@a1, 50000) THEN 1 ELSE 0 END;
  UPDATE dbo.Pd_PurchaseOrder
     SET Status = CASE WHEN @lv = 0 THEN 'APPROVED' ELSE 'WAITAPP' END, ApproveLevel = @lv, SubmitAt = SYSDATETIME(),
         Approved1By = CASE WHEN @lv = 0 THEN N'อัตโนมัติ (ไม่เกินวงเงิน)' END, Approved1At = CASE WHEN @lv = 0 THEN SYSDATETIME() END,
         Approved2By = NULL, Approved2At = NULL, RejectNote = NULL
   WHERE VendorPONo = @VendorPONo;
  COMMIT;
  SELECT Status, ApproveLevel, Amount = @amt FROM dbo.Pd_PurchaseOrder WHERE VendorPONo = @VendorPONo;
END
GO

/* ---------------------------------------------------------------------
   7) ผู้ขาย : @IsNew = 1 สร้างใหม่ (รหัสซ้ำไม่ทับ)  แก้เก็บค่าเดิม  ปิดใช้งานที่มีใบสั่งค้างต้อง @Force = 1
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_SaveSupplier
  @SupplierCode VARCHAR(10), @SupplierName NVARCHAR(200), @LeadDays SMALLINT = 14,
  @TaxId VARCHAR(20) = NULL, @ContactName NVARCHAR(100) = NULL, @Tel VARCHAR(50) = NULL, @Email VARCHAR(150) = NULL,
  @PaymentTerm NVARCHAR(50) = NULL, @PaymentDays SMALLINT = NULL, @Address NVARCHAR(400) = NULL, @Active BIT = 1,
  @IsNew BIT = 0, @Force BIT = 0, @User NVARCHAR(50) = NULL, @Reason NVARCHAR(400) = NULL
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  SET @SupplierCode = NULLIF(LTRIM(RTRIM(@SupplierCode)), '');
  IF @SupplierCode IS NULL OR NULLIF(LTRIM(RTRIM(@SupplierName)), '') IS NULL
    THROW 50020, N'ต้องมีรหัสและชื่อผู้ขาย', 1;
  IF @TaxId IS NOT NULL AND @TaxId NOT LIKE '%[^0-9]%' AND LEN(@TaxId) <> 13
    THROW 50700, N'เลขผู้เสียภาษีต้องมี 13 หลัก', 1;
  IF @Email IS NOT NULL AND @Email NOT LIKE '%_@_%._%' THROW 50701, N'อีเมลผู้ขายไม่ถูกต้อง', 1;
  IF @PaymentDays IS NOT NULL AND (@PaymentDays < 0 OR @PaymentDays > 365) THROW 50702, N'เครดิตต้องอยู่ระหว่าง 0 ถึง 365 วัน', 1;
  BEGIN TRAN;
  DECLARE @has BIT = 0, @wasActive BIT, @old NVARCHAR(MAX);
  SELECT @has = 1, @wasActive = Active,
         @old = (SELECT SupplierName, LeadDays, TaxId, ContactName, Tel, Email, PaymentTerm, PaymentDays, Address, Active
                 FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES)
  FROM dbo.Pd_Supplier WITH (UPDLOCK, HOLDLOCK) WHERE SupplierCode = @SupplierCode;
  IF @has = 1 AND @IsNew = 1 THROW 51720, N'รหัสผู้ขายนี้มีอยู่แล้ว ใช้รหัสอื่น หรือเปิดผู้ขายเดิมเพื่อแก้', 1;
  IF @has = 0 AND @IsNew = 0 THROW 50703, N'ไม่พบผู้ขาย', 1;
  IF @has = 1
  BEGIN
    DECLARE @open INT = (SELECT COUNT(*) FROM dbo.Pd_PurchaseOrder WHERE SupplierCode = @SupplierCode
                         AND Status IN ('DRAFT','WAITAPP','APPROVED','SENT','PARTIAL'));
    IF @wasActive = 1 AND ISNULL(@Active, 1) = 0 AND @open > 0 AND ISNULL(@Force, 0) = 0
    BEGIN
      DECLARE @m NVARCHAR(300) = N'ผู้ขายนี้มีใบสั่งที่ยังไม่ปิด ' + CONVERT(NVARCHAR(10), @open) + N' ใบ ยืนยันอีกครั้งเพื่อปิดใช้งาน (ใบเดิมรับของต่อได้ แต่เปิดใบใหม่ไม่ได้)';
      THROW 51721, @m, 1;
    END
    UPDATE dbo.Pd_Supplier
       SET SupplierName = @SupplierName, LeadDays = ISNULL(@LeadDays, LeadDays), TaxId = @TaxId, ContactName = @ContactName,
           Tel = @Tel, Email = @Email, PaymentTerm = @PaymentTerm, PaymentDays = ISNULL(@PaymentDays, PaymentDays),
           Address = @Address, Active = ISNULL(@Active, Active)
     WHERE SupplierCode = @SupplierCode;
    IF @old <> (SELECT SupplierName, LeadDays, TaxId, ContactName, Tel, Email, PaymentTerm, PaymentDays, Address, Active
                FROM dbo.Pd_Supplier WHERE SupplierCode = @SupplierCode FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES)
      INSERT dbo.Pd_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
      VALUES ('SUPPLIER', @SupplierCode, 'EDIT', @old, NULLIF(LTRIM(RTRIM(@Reason)), N''), @User);
  END
  ELSE
    INSERT dbo.Pd_Supplier (SupplierCode, SupplierName, LeadDays, TaxId, ContactName, Tel, Email, PaymentTerm, PaymentDays, Address, Active)
    VALUES (@SupplierCode, @SupplierName, ISNULL(@LeadDays, 14), @TaxId, @ContactName, @Tel, @Email, @PaymentTerm,
            ISNULL(@PaymentDays, 30), @Address, ISNULL(@Active, 1));
  COMMIT;
  SELECT SupplierCode FROM dbo.Pd_Supplier WHERE SupplierCode = @SupplierCode;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Pd_SaveSupplierPrice
  @ProductId INT, @SupplierCode VARCHAR(10), @Price DECIMAL(14,4), @Note NVARCHAR(200) = NULL, @User NVARCHAR(50) = NULL
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  IF @Price IS NULL OR @Price < 0 THROW 50710, N'ราคาต้องไม่ติดลบ', 1;
  IF NOT EXISTS (SELECT 1 FROM dbo.Pd_Product WHERE ProductId = @ProductId) THROW 50711, N'ไม่พบสินค้า', 1;
  IF NOT EXISTS (SELECT 1 FROM dbo.Pd_Supplier WHERE SupplierCode = @SupplierCode AND Active = 1) THROW 50703, N'ไม่พบผู้ขาย', 1;
  BEGIN TRAN;
  DECLARE @old NVARCHAR(MAX) = (SELECT Price, Note, UpdatedBy, UpdatedAt FROM dbo.Pd_SupplierPrice WITH (UPDLOCK, HOLDLOCK)
                                WHERE ProductId = @ProductId AND SupplierCode = @SupplierCode FOR JSON PATH, WITHOUT_ARRAY_WRAPPER);
  IF @old IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Pd_SupplierPrice WHERE ProductId = @ProductId AND SupplierCode = @SupplierCode
                                      AND Price = @Price AND ISNULL(Note, N'') = ISNULL(@Note, N''))
    INSERT dbo.Pd_EditHist (Tbl, RowId, Action, OldJson, ChangedBy)
    VALUES ('PRICE', CONVERT(NVARCHAR(12), @ProductId) + N'/' + @SupplierCode, 'EDIT', @old, @User);
  MERGE dbo.Pd_SupplierPrice AS t
  USING (SELECT @ProductId AS ProductId, @SupplierCode AS SupplierCode) AS s
  ON t.ProductId = s.ProductId AND t.SupplierCode = s.SupplierCode
  WHEN MATCHED THEN UPDATE SET Price = @Price, Note = @Note, UpdatedBy = @User, UpdatedAt = SYSDATETIME()
  WHEN NOT MATCHED THEN INSERT (ProductId, SupplierCode, Price, Note, UpdatedBy) VALUES (@ProductId, @SupplierCode, @Price, @Note, @User);
  COMMIT;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Pd_DeleteSupplierPrice
  @ProductId INT, @SupplierCode VARCHAR(10), @User NVARCHAR(50) = NULL, @Reason NVARCHAR(400) = NULL
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  BEGIN TRAN;
  DECLARE @old NVARCHAR(MAX) = (SELECT Price, Note, UpdatedBy, UpdatedAt FROM dbo.Pd_SupplierPrice WITH (UPDLOCK, HOLDLOCK)
                                WHERE ProductId = @ProductId AND SupplierCode = @SupplierCode FOR JSON PATH, WITHOUT_ARRAY_WRAPPER);
  IF @old IS NULL THROW 51722, N'ไม่พบราคาผู้ขายนี้', 1;
  INSERT dbo.Pd_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
  VALUES ('PRICE', CONVERT(NVARCHAR(12), @ProductId) + N'/' + @SupplierCode, 'DELETE', @old, NULLIF(LTRIM(RTRIM(@Reason)), N''), @User);
  DELETE dbo.Pd_SupplierPrice WHERE ProductId = @ProductId AND SupplierCode = @SupplierCode;
  COMMIT;
END
GO

/* ---------------------------------------------------------------------
   9) เปิดใบสั่งจากใบขอซื้อ : ล็อกใบขอซื้อ ทั้งหมดในธุรกรรมเดียว (กดซ้ำพร้อมกันได้ใบเดียว)
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_TakePR
  @PrId INT, @User NVARCHAR(50) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  DECLARE @st VARCHAR(10), @pid INT, @qty DECIMAL(12,2), @qn NVARCHAR(30), @sup VARCHAR(10), @cost DECIMAL(14,4), @lines NVARCHAR(MAX), @no VARCHAR(20);
  BEGIN TRAN;
  SELECT @st = Status, @pid = ProductId, @qty = Qty, @qn = QNNo FROM dbo.Pd_PurchaseRequest WITH (UPDLOCK, HOLDLOCK) WHERE PrId = @PrId;
  IF @st IS NULL THROW 50754, N'ไม่พบใบขอซื้อ', 1;
  IF @st = 'CANCEL' THROW 50754, N'ใบขอซื้อนี้ถูกยกเลิกแล้ว', 1;
  IF @st <> 'OPEN' THROW 50754, N'ใบขอซื้อนี้ถูกนำไปเปิดใบสั่งแล้ว', 1;
  IF @pid IS NULL THROW 50753, N'คำขอค่าบริการ ให้เปิดใบสั่งร่างแล้วเพิ่มบรรทัดบริการ', 1;
  SELECT @sup = SupplierCode, @cost = AvgCost FROM dbo.Pd_Product WHERE ProductId = @pid;
  IF @sup IS NULL THROW 50711, N'สินค้านี้ยังไม่ได้ผูกผู้ขาย', 1;
  SET @lines = N'[{"id":' + CAST(@pid AS VARCHAR(12)) + N',"qty":' + CONVERT(VARCHAR(20), @qty) + N',"cost":' + CONVERT(VARCHAR(30), ISNULL(@cost, 0)) + N'}]';
  EXEC dbo.sp_Pd_CreatePOFromSuggest @SupplierCode = @sup, @User = @User, @VendorPONo = @no OUTPUT, @Lines = @lines;
  IF @no IS NULL THROW 50704, N'สร้างใบสั่งจากคำขอไม่ได้', 1;
  UPDATE dbo.Pd_PurchaseRequest SET Status = 'PO', VendorPONo = @no WHERE PrId = @PrId;
  IF @qn IS NOT NULL UPDATE dbo.Pd_PurchaseOrder SET QNNo = @qn WHERE VendorPONo = @no;
  COMMIT;
  SELECT VendorPONo = @no;
END
GO

/* ตั้งค่าจัดซื้อ : วงเงินอนุมัติ 2 ขั้น % ราคาต่างที่ต้องรออนุมัติ วงเงินที่ต้องมีราคา 3 ราย  เก็บค่าเดิม */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_SavePurchaseSetting
  @Approve1Amt DECIMAL(14,2), @Approve2Amt DECIMAL(14,2), @User NVARCHAR(50) = NULL,
  @CostVarPct DECIMAL(6,2) = NULL, @RfqMinAmt DECIMAL(14,2) = NULL, @Reason NVARCHAR(400) = NULL
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  IF @Approve1Amt IS NULL OR @Approve2Amt IS NULL OR @Approve1Amt < 0 OR @Approve2Amt < @Approve1Amt
    THROW 50700, N'วงเงินขั้น 2 ต้องไม่น้อยกว่าขั้น 1', 1;
  IF @CostVarPct IS NOT NULL AND (@CostVarPct < 0 OR @CostVarPct > 100) THROW 51725, N'% ราคาต่างต้องอยู่ระหว่าง 0 ถึง 100', 1;
  IF @RfqMinAmt IS NOT NULL AND @RfqMinAmt < 0 THROW 51725, N'วงเงินขอราคาติดลบไม่ได้', 1;
  BEGIN TRAN;
  DECLARE @old NVARCHAR(MAX) = (SELECT Approve1Amt, Approve2Amt, CostVarPct, RfqMinAmt FROM dbo.Pd_PurchaseSetting WITH (UPDLOCK, HOLDLOCK)
                                WHERE Id = 1 FOR JSON PATH, WITHOUT_ARRAY_WRAPPER);
  INSERT dbo.Pd_EditHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
  VALUES ('SETTING', N'1', 'EDIT', @old, NULLIF(LTRIM(RTRIM(@Reason)), N''), @User);
  UPDATE dbo.Pd_PurchaseSetting
     SET Approve1Amt = @Approve1Amt, Approve2Amt = @Approve2Amt,
         CostVarPct = ISNULL(@CostVarPct, CostVarPct), RfqMinAmt = ISNULL(@RfqMinAmt, RfqMinAmt),
         UpdatedBy = @User, UpdatedAt = SYSDATETIME()
   WHERE Id = 1;
  COMMIT;
END
GO
