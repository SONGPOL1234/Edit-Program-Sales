/* =====================================================================
   Finance_Books.sql : รับเงินจริง รายได้แหล่งเดียว หัก ณ ที่จ่าย และล็อกเดือนที่ปิด
   ลำดับติดตั้ง 27 (ต้องมี Finance_Collect, Account_Kpi, สินค้า และอบรมก่อน)  รันซ้ำได้
   รันด้วย sqlcmd ต้องใส่ -I -f 65001

   Ac_CashIn       รับเงินที่บันทึกในระบบ (สินค้า รับบางส่วน หัก ณ ที่จ่าย 3%)
                   ยอดที่ตัดลูกหนี้ = Amount + Discount    Wht คือส่วนของ Amount ที่ไม่เข้าธนาคาร
                   Fee คือค่าธรรมเนียมโอน ไม่ตัดลูกหนี้
   v_Ac_Receipt    เงินที่รับแล้วทุกธุรกิจ : สอบเทียบจากเลข RV, สินค้าจาก Ac_CashIn, อบรมจากวันรับเงิน
   v_Ac_OpenInvoice ถูกทับให้หักเงินที่รับแล้ว และไม่นับใบที่อนุมัติตัดหนี้ (ทำไว้ใน Finance_Collect ด้วย)
   ===================================================================== */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID('dbo.Ac_CashIn') IS NULL
CREATE TABLE dbo.Ac_CashIn (
    CashId      INT IDENTITY PRIMARY KEY,
    Biz         CHAR(3)        NOT NULL CHECK (Biz IN ('CAL','PRD','TRN')),
    InvoiceNo   NVARCHAR(30)   NOT NULL,
    ReceiptNo   NVARCHAR(30)   NULL,
    PaidDate    DATE           NOT NULL,
    Amount      DECIMAL(18,2)  NOT NULL,
    Discount    DECIMAL(18,2)  NOT NULL CONSTRAINT DF_Ac_CashIn_Disc DEFAULT 0,
    Fee         DECIMAL(18,2)  NOT NULL CONSTRAINT DF_Ac_CashIn_Fee DEFAULT 0,
    Wht         DECIMAL(18,2)  NOT NULL CONSTRAINT DF_Ac_CashIn_Wht DEFAULT 0,
    WhtCertNo   NVARCHAR(40)   NULL,
    WhtCertDate DATE           NULL,
    Note        NVARCHAR(400)  NULL,
    IsActive    BIT            NOT NULL CONSTRAINT DF_Ac_CashIn_On DEFAULT 1,
    UpdatedBy   NVARCHAR(100)  NULL,
    UpdatedAt   DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_CashIn_At DEFAULT SYSDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Ac_CashIn_Inv' AND object_id = OBJECT_ID('dbo.Ac_CashIn'))
    CREATE INDEX IX_Ac_CashIn_Inv ON dbo.Ac_CashIn (InvoiceNo, Biz) WHERE IsActive = 1;
GO

IF OBJECT_ID('dbo.Cus_CreditHist') IS NULL
CREATE TABLE dbo.Cus_CreditHist (
    HistId     INT IDENTITY PRIMARY KEY,
    CustomerNo VARCHAR(20)    NOT NULL,
    OldLimit   DECIMAL(18,2)  NULL,
    NewLimit   DECIMAL(18,2)  NULL,
    UpdatedBy  NVARCHAR(100)  NULL,
    UpdatedAt  DATETIME2(0)   NOT NULL CONSTRAINT DF_Cus_CreditHist_At DEFAULT SYSDATETIME()
);
GO

IF COL_LENGTH('dbo.Ac_Expense', 'Category') IS NULL ALTER TABLE dbo.Ac_Expense ADD Category NVARCHAR(40) NULL;
IF COL_LENGTH('dbo.Ac_Expense', 'VatAmt') IS NULL ALTER TABLE dbo.Ac_Expense ADD VatAmt DECIMAL(18,2) NOT NULL CONSTRAINT DF_Ac_Expense_Vat DEFAULT 0;
IF COL_LENGTH('dbo.Ac_Expense', 'Status') IS NULL ALTER TABLE dbo.Ac_Expense ADD Status CHAR(1) NOT NULL CONSTRAINT DF_Ac_Expense_St DEFAULT 'A';
GO
IF COL_LENGTH('dbo.Ac_BankLine', 'MatchKind') IS NULL ALTER TABLE dbo.Ac_BankLine ADD MatchKind VARCHAR(10) NULL;
IF COL_LENGTH('dbo.Ac_BankLine', 'MatchRef') IS NULL ALTER TABLE dbo.Ac_BankLine ADD MatchRef NVARCHAR(60) NULL;
GO

IF OBJECT_ID('dbo.Ac_BudgetCat') IS NULL
CREATE TABLE dbo.Ac_BudgetCat (
    CatId       INT IDENTITY PRIMARY KEY,
    BudgetYear  SMALLINT      NOT NULL,
    BudgetMonth TINYINT       NOT NULL,
    Category    NVARCHAR(40)  NOT NULL,
    Income      DECIMAL(18,2) NOT NULL,
    ExpenseAmt  DECIMAL(18,2) NOT NULL,
    UpdatedBy   NVARCHAR(100) NULL,
    UpdatedAt   DATETIME2(0)  NOT NULL CONSTRAINT DF_Ac_BudgetCat_At DEFAULT SYSDATETIME(),
    CONSTRAINT UQ_Ac_BudgetCat UNIQUE (BudgetYear, BudgetMonth, Category),
    CONSTRAINT CK_Ac_BudgetCat_Month CHECK (BudgetMonth BETWEEN 1 AND 12)
);
GO

/* ใบที่อนุมัติตัดหนี้แล้วไม่อยู่ในลูกหนี้ และหักเงินที่บันทึกรับแล้ว (สินค้าจึงปิดเป็นรับเงินได้) */
CREATE OR ALTER VIEW dbo.v_Ac_OpenInvoice
AS
WITH cfg AS (
    SELECT PayDays = ISNULL((SELECT TOP (1) PayFollowDays FROM dbo.St_Setting), 30),
           Today = CAST(GETDATE() AS DATE)
), cash AS (
    SELECT InvoiceNo, Biz, Settle = SUM(Amount + Discount)
    FROM dbo.Ac_CashIn
    WHERE IsActive = 1
    GROUP BY InvoiceNo, Biz
), iv AS (
    SELECT InvoiceNo = t.InvoiceNo, Biz = CONVERT(CHAR(3), 'CAL'), InvoiceDate = MIN(t.InvoiceDate),
           CustomerID = MIN(t.CustomerID), CustomerName = MIN(t.CustomerName), SaleName = MIN(t.ControlBy),
           Items = COUNT(*), Amount = SUM(ISNULL(t.UnitPrice, 0))
    FROM dbo.St_ItemTrack t
    WHERE NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL AND t.TaxInvoiceNo IS NULL
      AND NOT EXISTS (SELECT 1 FROM dbo.St_WriteOff w WHERE w.InvoiceNo = t.InvoiceNo AND w.Status = 'A')
    GROUP BY t.InvoiceNo
    UNION ALL
    SELECT CONVERT(NVARCHAR(30), s.InvoiceNo), 'PRD', MIN(s.InvoiceDate),
           CONVERT(NVARCHAR(20), MIN(s.CustomerId)), MIN(COALESCE(p.AccountName, s.CustomerId)), MIN(s.SaleName),
           COUNT(*), SUM(s.Qty * s.UnitPrice)
    FROM dbo.Pd_SaleLine s
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = s.CustomerId
    WHERE NOT EXISTS (SELECT 1 FROM dbo.St_ItemTrack t WHERE t.InvoiceNo = s.InvoiceNo)
      AND NOT EXISTS (SELECT 1 FROM dbo.St_WriteOff w WHERE w.InvoiceNo = s.InvoiceNo AND w.Status = 'A')
    GROUP BY s.InvoiceNo
    UNION ALL
    SELECT k.InvoiceNo, 'TRN', MIN(COALESCE(g.InvoiceDate, c.EndDate, c.StartDate)),
           CONVERT(NVARCHAR(20), MIN(g.CustomerId)), MIN(COALESCE(p.AccountName, g.CustomerId)), MIN(g.ReferSaleName),
           COUNT(*), SUM(ISNULL(g.Amount, 0))
    FROM dbo.Tr_Registration g
    JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = g.CustomerId
    CROSS APPLY (SELECT InvoiceNo = CONVERT(NVARCHAR(30), COALESCE(NULLIF(LTRIM(RTRIM(g.InvoiceNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), g.RegId)))) k
    WHERE g.PayStatus = 'INV' AND c.Status <> 'CANCEL'
      AND NOT EXISTS (SELECT 1 FROM dbo.St_WriteOff w WHERE w.InvoiceNo = k.InvoiceNo AND w.Status = 'A')
    GROUP BY k.InvoiceNo
)
SELECT iv.InvoiceNo, iv.Biz, iv.InvoiceDate,
       CustomerID = CONVERT(NVARCHAR(20), COALESCE(sc.DebtorNo, iv.CustomerID)), iv.CustomerName, OrigCustomerID = iv.CustomerID,
       SaleName = COALESCE(NULLIF(LTRIM(RTRIM(iv.SaleName)), N''), sp.SaleName), OwnerSale = sp.SaleName,
       iv.Items, Amount = CAST(iv.Amount - ISNULL(cash.Settle, 0) AS DECIMAL(18,2)),
       CreditDays = p.CreditDays, CreditLimit = p.CreditLimit,
       Due = d.Due,
       DaysOver = DATEDIFF(DAY, d.Due, cfg.Today),
       IsOver = CASE WHEN d.Due < cfg.Today THEN 1 ELSE 0 END,
       Contacts = ISNULL(n.Contacts, 0),
       LastContact = c.ContactDate, LastChannel = c.Channel, LastResult = c.Result, LastNote = c.Note, LastBy = c.CreatedBy,
       PromiseDate = c.PromiseDate, PromiseAmt = c.PromiseAmt,
       ExpectDate = COALESCE(c.PromiseDate, d.Due)
FROM iv
CROSS JOIN cfg
LEFT JOIN cash ON cash.InvoiceNo = iv.InvoiceNo AND cash.Biz = iv.Biz
LEFT JOIN dbo.Cus_Succession sc ON sc.FromNo = iv.CustomerID AND sc.DebtMode = 'TRANSFER'
LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = COALESCE(sc.DebtorNo, iv.CustomerID)
LEFT JOIN dbo.Kpi_SalesPerson sp ON sp.SaleID = p.SaleID
CROSS APPLY (SELECT Due = DATEADD(DAY, ISNULL(p.CreditDays, cfg.PayDays), iv.InvoiceDate)) d
OUTER APPLY (SELECT TOP (1) l.ContactDate, l.Channel, l.Result, l.Note, l.CreatedBy, l.PromiseDate, l.PromiseAmt
             FROM dbo.Ac_CollectLog l WHERE l.InvoiceNo = iv.InvoiceNo
             ORDER BY l.ContactDate DESC, l.LogID DESC) c
OUTER APPLY (SELECT Contacts = COUNT(*) FROM dbo.Ac_CollectLog l WHERE l.InvoiceNo = iv.InvoiceNo) n
WHERE iv.Amount - ISNULL(cash.Settle, 0) > 0.009;
GO

/* เงินที่รับแล้ว : ทุกหน้ารายได้ งบ และธนาคารอ่านจากที่นี่
   สอบเทียบใช้เลข RV ที่ซิงก์  สินค้าใช้ Ac_CashIn  อบรมใช้วันรับเงิน
   รับบางส่วนของสอบเทียบก่อนมีเลข RV นับจาก Ac_CashIn และตัดออกเมื่อเลข RV มาแล้ว เพื่อไม่นับสองครั้ง */
CREATE OR ALTER VIEW dbo.v_Ac_Receipt
AS
SELECT Biz = CONVERT(CHAR(3), 'CAL'), InvoiceNo = t.InvoiceNo, ReceiptNo = MIN(t.TaxInvoiceNo),
       PaidDate = MIN(t.TaxInvoiceDate), Amount = CAST(SUM(ISNULL(t.UnitPrice, 0)) AS DECIMAL(18,2)),
       Wht = CAST(ISNULL(MAX(w.Wht), 0) AS DECIMAL(18,2)),
       Discount = CAST(0 AS DECIMAL(18,2)), Fee = CAST(ISNULL(MAX(w.Fee), 0) AS DECIMAL(18,2)),
       CustomerID = MIN(t.CustomerID),
       Kind = CASE WHEN MAX(CASE WHEN qn.QuotationType = 'Repair' THEN 1 ELSE 0 END) = 1 THEN 'repair'
                   WHEN MAX(CASE WHEN cd.OnSiteDate IS NOT NULL THEN 1 ELSE 0 END) = 1 THEN 'onSite'
                   ELSE 'inLab' END
FROM dbo.St_ItemTrack t
OUTER APPLY (SELECT TOP (1) qn.QuotationType FROM dbo.Qt_Quotation qn WHERE qn.QNNo = t.QNNo) qn
OUTER APPLY (SELECT TOP (1) cd.OnSiteDate FROM dbo.Qt_CostDetail cd WHERE cd.QNNo = t.QNNo AND cd.OnSiteDate IS NOT NULL) cd
LEFT JOIN (
    SELECT InvoiceNo, Wht = SUM(Wht), Fee = SUM(Fee) FROM dbo.Ac_CashIn WHERE IsActive = 1 AND Biz = 'CAL' GROUP BY InvoiceNo
) w ON w.InvoiceNo = t.InvoiceNo
WHERE NULLIF(LTRIM(RTRIM(t.TaxInvoiceNo)), N'') IS NOT NULL AND t.TaxInvoiceDate IS NOT NULL
GROUP BY t.InvoiceNo
UNION ALL
SELECT Biz, InvoiceNo, ReceiptNo, PaidDate, Amount, Wht, Discount, Fee, NULL, 'product'
FROM dbo.Ac_CashIn
WHERE IsActive = 1 AND Biz = 'PRD'
UNION ALL
SELECT 'CAL', InvoiceNo, ReceiptNo, PaidDate, Amount, Wht, Discount, Fee, NULL, 'inLab'
FROM dbo.Ac_CashIn c
WHERE c.IsActive = 1 AND c.Biz = 'CAL'
  AND NOT EXISTS (SELECT 1 FROM dbo.St_ItemTrack t WHERE t.InvoiceNo = c.InvoiceNo AND NULLIF(LTRIM(RTRIM(t.TaxInvoiceNo)), N'') IS NOT NULL)
UNION ALL
SELECT 'TRN', k.InvoiceNo,
       MIN(CONVERT(NVARCHAR(30), COALESCE(NULLIF(LTRIM(RTRIM(g.ReceiptNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), g.RegId)))),
       MIN(g.PaidDate), CAST(SUM(ISNULL(g.Amount, 0)) AS DECIMAL(18,2)),
       CAST(ISNULL(MAX(w.Wht), 0) AS DECIMAL(18,2)), CAST(0 AS DECIMAL(18,2)), CAST(ISNULL(MAX(w.Fee), 0) AS DECIMAL(18,2)),
       CONVERT(NVARCHAR(20), MIN(g.CustomerId)), 'training'
FROM dbo.Tr_Registration g
JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
CROSS APPLY (SELECT InvoiceNo = CONVERT(NVARCHAR(30), COALESCE(NULLIF(LTRIM(RTRIM(g.InvoiceNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), g.RegId)))) k
LEFT JOIN (
    SELECT InvoiceNo, Wht = SUM(Wht), Fee = SUM(Fee) FROM dbo.Ac_CashIn WHERE IsActive = 1 AND Biz = 'TRN' GROUP BY InvoiceNo
) w ON w.InvoiceNo = k.InvoiceNo
WHERE g.PayStatus = 'PAID' AND g.PaidDate IS NOT NULL AND c.Status <> 'CANCEL'
GROUP BY k.InvoiceNo;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_AssertOpen @D DATE
AS
BEGIN
    SET NOCOUNT ON;
    IF @D IS NULL RETURN;
    IF OBJECT_ID('dbo.Ac_KpiClose') IS NOT NULL
       AND EXISTS (SELECT 1 FROM dbo.Ac_KpiClose WHERE KpiYear = YEAR(@D) AND KpiMonth = MONTH(@D))
        THROW 50490, N'เดือนนี้ปิดแล้ว บันทึกย้อนหลังไม่ได้', 1;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_SaveCashIn
    @Biz CHAR(3), @InvoiceNo NVARCHAR(30), @PaidDate DATE, @Amount DECIMAL(18,2),
    @Discount DECIMAL(18,2) = 0, @Fee DECIMAL(18,2) = 0, @Wht DECIMAL(18,2) = 0,
    @ReceiptNo NVARCHAR(30) = NULL, @WhtCertNo NVARCHAR(40) = NULL, @WhtCertDate DATE = NULL,
    @Note NVARCHAR(400) = NULL, @UserName NVARCHAR(100) = NULL, @CashId INT = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    IF @Biz NOT IN ('CAL','PRD','TRN') THROW 50470, N'ธุรกิจไม่ถูกต้อง', 1;
    IF NULLIF(LTRIM(@InvoiceNo), N'') IS NULL THROW 50471, N'กรุณาระบุใบแจ้งหนี้', 1;
    IF @PaidDate IS NULL OR @PaidDate > CAST(GETDATE() AS DATE) THROW 50472, N'วันรับเงินต้องไม่เกินวันนี้', 1;
    EXEC dbo.sp_Ac_AssertOpen @PaidDate;
    SET @Amount = ISNULL(@Amount, 0); SET @Discount = ISNULL(@Discount, 0); SET @Fee = ISNULL(@Fee, 0); SET @Wht = ISNULL(@Wht, 0);
    IF @Amount < 0 OR @Discount < 0 OR @Fee < 0 OR @Wht < 0 THROW 50473, N'ยอดติดลบไม่ได้', 1;
    IF @Amount + @Discount <= 0 THROW 50474, N'ต้องมียอดรับหรือส่วนลด', 1;
    IF @Wht > @Amount THROW 50475, N'ภาษีหัก ณ ที่จ่ายห้ามเกินยอดที่รับ', 1;
    DECLARE @open DECIMAL(18,2), @have CHAR(3);
    SELECT @open = Amount, @have = Biz FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @InvoiceNo;
    IF @open IS NULL THROW 50476, N'ไม่พบใบที่ยังค้างชำระ', 1;
    IF @have <> @Biz THROW 50477, N'ธุรกิจไม่ตรงกับใบนี้', 1;
    IF @Amount + @Discount > @open + 0.009 THROW 50478, N'รับเกินยอดที่ยังค้าง', 1;
    INSERT dbo.Ac_CashIn (Biz, InvoiceNo, ReceiptNo, PaidDate, Amount, Discount, Fee, Wht, WhtCertNo, WhtCertDate, Note, UpdatedBy)
    VALUES (@Biz, LTRIM(@InvoiceNo), NULLIF(LTRIM(@ReceiptNo), N''), @PaidDate, @Amount, @Discount, @Fee, @Wht,
            NULLIF(LTRIM(@WhtCertNo), N''), @WhtCertDate, NULLIF(LTRIM(@Note), N''), @UserName);
    SET @CashId = SCOPE_IDENTITY();
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_SaveBankLine
    @TxnDate DATE, @Detail NVARCHAR(200), @Amount DECIMAL(18,2),
    @RefNo NVARCHAR(60) = NULL, @Note NVARCHAR(400) = NULL,
    @MatchKind VARCHAR(10) = NULL, @MatchRef NVARCHAR(60) = NULL,
    @UserName NVARCHAR(100) = NULL, @LineId INT = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    IF @TxnDate IS NULL THROW 50480, N'กรุณาระบุวันที่', 1;
    EXEC dbo.sp_Ac_AssertOpen @TxnDate;
    IF NULLIF(LTRIM(@Detail), N'') IS NULL THROW 50481, N'กรุณาระบุรายการ', 1;
    IF @Amount IS NULL OR @Amount = 0 THROW 50482, N'ยอดต้องไม่เป็นศูนย์', 1;
    IF @MatchKind IS NOT NULL AND @MatchKind NOT IN ('RV','EXP','PAY','CASH') THROW 50483, N'ชนิดที่จับคู่ไม่ถูกต้อง', 1;
    INSERT dbo.Ac_BankLine (TxnDate, Detail, Amount, RefNo, Note, MatchKind, MatchRef, UpdatedBy)
    VALUES (@TxnDate, LTRIM(@Detail), @Amount, NULLIF(LTRIM(@RefNo), N''), NULLIF(LTRIM(@Note), N''), @MatchKind, NULLIF(LTRIM(@MatchRef), N''), @UserName);
    SET @LineId = SCOPE_IDENTITY();
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_MatchBank
    @LineId INT, @MatchKind VARCHAR(10) = NULL, @MatchRef NVARCHAR(60) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF @MatchKind IS NOT NULL AND @MatchKind NOT IN ('RV','EXP','PAY','CASH') THROW 50483, N'ชนิดที่จับคู่ไม่ถูกต้อง', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Ac_BankLine WHERE LineId = @LineId AND IsActive = 1)
        THROW 50484, N'ไม่พบรายการเดินบัญชี', 1;
    UPDATE dbo.Ac_BankLine
    SET MatchKind = @MatchKind, MatchRef = NULLIF(LTRIM(@MatchRef), N''), UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE LineId = @LineId;
END;
GO

/* รายจ่ายเกิน 20,000 บาท เริ่มที่สถานะรออนุมัติ และยังไม่นับในงบจนกว่าผู้จัดการจะอนุมัติ */
CREATE OR ALTER PROCEDURE dbo.sp_Ac_SaveExpense
    @ExpenseDate DATE, @Payee NVARCHAR(200), @Title NVARCHAR(200), @Amount DECIMAL(18,2),
    @QNNo NVARCHAR(30) = NULL, @ClassNo VARCHAR(20) = NULL, @Note NVARCHAR(400) = NULL,
    @UserName NVARCHAR(100) = NULL, @ExpenseId INT = NULL OUTPUT,
    @Category NVARCHAR(40) = NULL, @VatAmt DECIMAL(18,2) = 0
AS
BEGIN
    SET NOCOUNT ON;
    IF @ExpenseDate IS NULL THROW 50450, N'กรุณาระบุวันที่จ่าย', 1;
    EXEC dbo.sp_Ac_AssertOpen @ExpenseDate;
    IF NULLIF(LTRIM(@Payee), N'') IS NULL THROW 50451, N'กรุณาระบุผู้รับเงิน', 1;
    IF NULLIF(LTRIM(@Title), N'') IS NULL THROW 50452, N'กรุณาใส่รายการ', 1;
    IF @Amount IS NULL OR @Amount < 0 THROW 50453, N'ยอดจ่ายต้องไม่ติดลบ', 1;
    IF ISNULL(@VatAmt, 0) < 0 THROW 50458, N'ภาษีซื้อติดลบไม่ได้', 1;
    IF NULLIF(LTRIM(@QNNo), N'') IS NOT NULL AND NULLIF(LTRIM(@ClassNo), '') IS NOT NULL
        THROW 50454, N'ผูกได้ใบเสนอราคาหรือรุ่นอบรมอย่างใดอย่างหนึ่ง', 1;
    IF NULLIF(LTRIM(@QNNo), N'') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @QNNo)
        THROW 50455, N'ไม่พบใบเสนอราคา', 1;
    IF NULLIF(LTRIM(@ClassNo), '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Tr_Class WHERE ClassNo = @ClassNo)
        THROW 50456, N'ไม่พบรุ่นอบรม', 1;
    INSERT dbo.Ac_Expense (ExpenseDate, Payee, Title, Amount, QNNo, ClassNo, Note, UpdatedBy, Category, VatAmt, Status)
    VALUES (@ExpenseDate, LTRIM(@Payee), LTRIM(@Title), @Amount, NULLIF(LTRIM(@QNNo), N''), NULLIF(LTRIM(@ClassNo), ''),
            NULLIF(LTRIM(@Note), N''), @UserName, NULLIF(LTRIM(@Category), N''), ISNULL(@VatAmt, 0),
            CASE WHEN @Amount >= 20000 THEN 'P' ELSE 'A' END);
    SET @ExpenseId = SCOPE_IDENTITY();
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_ApproveExpense @ExpenseId INT, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @by NVARCHAR(100);
    SELECT @by = UpdatedBy FROM dbo.Ac_Expense WHERE ExpenseId = @ExpenseId AND IsActive = 1 AND Status = 'P';
    IF @by IS NULL THROW 50459, N'อนุมัติได้เฉพาะรายจ่ายที่ยังรออยู่', 1;
    IF NULLIF(LTRIM(@UserName), N'') IS NOT NULL AND LTRIM(@by) = LTRIM(@UserName)
        THROW 50491, N'อนุมัติรายจ่ายของตัวเองไม่ได้', 1;
    UPDATE dbo.Ac_Expense SET Status = 'A', UpdatedBy = @UserName, UpdatedAt = SYSDATETIME() WHERE ExpenseId = @ExpenseId;
END;
GO

/* อนุมัติตัดหนี้ : ผู้ขออนุมัติเองไม่ได้ (เส้นทาง API เปิดให้ผู้จัดการเท่านั้น) */
CREATE OR ALTER PROCEDURE dbo.sp_St_ApproveWriteOff
    @WriteOffId INT, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @by NVARCHAR(100);
    SELECT @by = RequestedBy FROM dbo.St_WriteOff WHERE WriteOffId = @WriteOffId AND Status = 'P';
    IF @by IS NULL THROW 50445, N'อนุมัติได้เฉพาะคำขอที่ยังรออยู่', 1;
    IF NULLIF(LTRIM(@UserName), N'') IS NOT NULL AND LTRIM(@by) = LTRIM(@UserName)
        THROW 50446, N'อนุมัติคำขอของตัวเองไม่ได้', 1;
    UPDATE dbo.St_WriteOff
    SET Status = 'A', ApprovedAt = SYSDATETIME(), ApprovedBy = @UserName
    WHERE WriteOffId = @WriteOffId AND Status = 'P';
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Cus_SetCreditLimit
    @CustomerNo VARCHAR(20), @CreditLimit DECIMAL(18,2) = NULL, @UserName NVARCHAR(100) = NULL, @AllowRaise BIT = 0
AS
BEGIN
    SET NOCOUNT ON;
    IF @CreditLimit IS NOT NULL AND @CreditLimit < 0 THROW 50410, N'วงเงินต้องไม่ติดลบ', 1;
    DECLARE @old DECIMAL(18,2);
    SELECT @old = CreditLimit FROM dbo.Cus_Party WHERE CustomerNo = @CustomerNo;
    IF @@ROWCOUNT = 0 THROW 50411, N'ไม่พบลูกค้า', 1;
    IF @CreditLimit IS NOT NULL AND (@old IS NULL OR @CreditLimit > @old) AND ISNULL(@AllowRaise, 0) = 0
        THROW 50412, N'การเพิ่มวงเงินต้องให้ผู้จัดการอนุมัติ', 1;
    UPDATE dbo.Cus_Party SET CreditLimit = @CreditLimit, UpdatedAt = SYSDATETIME() WHERE CustomerNo = @CustomerNo;
    IF OBJECT_ID('dbo.Cus_CreditHist') IS NOT NULL
        INSERT dbo.Cus_CreditHist (CustomerNo, OldLimit, NewLimit, UpdatedBy)
        VALUES (@CustomerNo, @old, @CreditLimit, @UserName);
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_SaveBudget
    @Year SMALLINT, @Month TINYINT, @Income DECIMAL(18,2), @Expense DECIMAL(18,2),
    @Note NVARCHAR(400) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF @Month IS NULL OR @Month < 1 OR @Month > 12 THROW 50460, N'เดือนไม่ถูกต้อง', 1;
    IF @Income IS NULL OR @Income < 0 OR @Expense IS NULL OR @Expense < 0 THROW 50461, N'งบต้องไม่ติดลบ', 1;
    DECLARE @Open DATE = DATEFROMPARTS(@Year, @Month, 1);
    EXEC dbo.sp_Ac_AssertOpen @Open;
    MERGE dbo.Ac_Budget AS t
    USING (SELECT @Year AS Y, @Month AS M) AS s ON t.BudgetYear = s.Y AND t.BudgetMonth = s.M
    WHEN MATCHED THEN UPDATE SET Income = @Income, ExpenseAmt = @Expense, Note = NULLIF(LTRIM(@Note), N''), UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHEN NOT MATCHED THEN INSERT (BudgetYear, BudgetMonth, Income, ExpenseAmt, Note, UpdatedBy)
        VALUES (@Year, @Month, @Income, @Expense, NULLIF(LTRIM(@Note), N''), @UserName);
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_SaveBudgetCat
    @Year SMALLINT, @Month TINYINT, @Category NVARCHAR(40), @Income DECIMAL(18,2), @Expense DECIMAL(18,2),
    @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF @Month IS NULL OR @Month < 1 OR @Month > 12 THROW 50460, N'เดือนไม่ถูกต้อง', 1;
    IF NULLIF(LTRIM(@Category), N'') IS NULL THROW 50462, N'กรุณาระบุหมวด', 1;
    IF @Income IS NULL OR @Income < 0 OR @Expense IS NULL OR @Expense < 0 THROW 50461, N'งบต้องไม่ติดลบ', 1;
    DECLARE @Open DATE = DATEFROMPARTS(@Year, @Month, 1);
    EXEC dbo.sp_Ac_AssertOpen @Open;
    MERGE dbo.Ac_BudgetCat AS t
    USING (SELECT @Year AS Y, @Month AS M, LTRIM(@Category) AS C) AS s
      ON t.BudgetYear = s.Y AND t.BudgetMonth = s.M AND t.Category = s.C
    WHEN MATCHED THEN UPDATE SET Income = @Income, ExpenseAmt = @Expense, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHEN NOT MATCHED THEN INSERT (BudgetYear, BudgetMonth, Category, Income, ExpenseAmt, UpdatedBy)
        VALUES (@Year, @Month, LTRIM(@Category), @Income, @Expense, @UserName);
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_VoidExpense @ExpenseId INT, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @D DATE;
    SELECT @D = ExpenseDate FROM dbo.Ac_Expense WHERE ExpenseId = @ExpenseId AND IsActive = 1;
    IF @D IS NULL THROW 50457, N'ไม่พบรายจ่ายที่ยกเลิกได้', 1;
    EXEC dbo.sp_Ac_AssertOpen @D;
    UPDATE dbo.Ac_Expense SET IsActive = 0, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME() WHERE ExpenseId = @ExpenseId;
END;
GO
