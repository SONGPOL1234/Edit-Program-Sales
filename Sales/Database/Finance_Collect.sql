/* =====================================================================
   Finance_Collect.sql : ใบแจ้งหนี้ค้างชำระแหล่งเดียว และบันทึกการทวงหนี้
   ลำดับติดตั้ง 15 (ต้องมี 1–14 ก่อน)  รันซ้ำได้
   รันด้วย sqlcmd ต้องใส่ -I -f 65001

   A. Ac_CollectLog            บันทึกการติดตามหนี้รายใบ (ช่องทาง ผล วันนัดจ่าย)
   B. v_Ac_OpenInvoice         ใบแจ้งหนี้ที่ยังไม่ได้รับชำระ 1 แถวต่อใบ
                               วันครบกำหนด = วันที่ใบ + เครดิตเทอมของลูกค้า (Cus_Party.CreditDays)
                               ไม่มีเครดิตเทอม ใช้ St_Setting.PayFollowDays (ค่าเริ่มต้น 30 วัน)
                               "เกินกำหนด" = วันครบกำหนดผ่านไปแล้ว  ทุกหน้าจอใช้นิยามนี้ (crm, finance, งานของฉัน)
                               พร้อมการติดต่อล่าสุดและวันนัดจ่ายจาก Ac_CollectLog
   C. sp_Ac_SaveCollectLog     บันทึกการทวง 1 ครั้ง (THROW 50601–50606)
   E. Cus_Succession           ลูกค้าเปลี่ยนนิติบุคคล (บันทึกโดย sp_Cus_Succeed ใน Customer_Change.sql)
                               หนี้ "โอน" (DebtMode = TRANSFER) : v_Ac_OpenInvoice แสดงใบของรหัสเดิมเป็นหนี้ของรหัสใหม่ (DebtorNo)
                               OrigCustomerID = รหัสบนใบจริง  หนี้ "คงไว้" (KEEP) อยู่ที่รหัสเดิม
   D. ค่าอบรมเป็นลูกหนี้       Tr_Registration เพิ่มวันที่ใบแจ้งหนี้ วันรับเงิน เลขใบเสร็จ
                               sp_Tr_SetBilling วางบิล / รับเงิน / ล้าง (THROW 50611–50617)
                               การลงทะเบียนที่วางบิลแล้วยังไม่รับเงิน อยู่ใน v_Ac_OpenInvoice เป็นธุรกิจ TRN
                               ใบเก่าที่ไม่มีเลขใบแจ้งหนี้ ใช้เลข TRN-<RegId> และวันจบรุ่นเป็นวันที่ใบ
   ===================================================================== */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

/* ---------- A. บันทึกการทวงหนี้ ---------- */
IF OBJECT_ID('dbo.Ac_CollectLog') IS NULL
CREATE TABLE dbo.Ac_CollectLog (
    LogID        INT IDENTITY PRIMARY KEY,
    InvoiceNo    NVARCHAR(30)  NOT NULL,
    CustomerID   NVARCHAR(20)  NULL,
    ContactDate  DATE          NOT NULL,
    Channel      VARCHAR(10)   NOT NULL CHECK (Channel IN ('PHONE','EMAIL','LINE','VISIT','LETTER')),
    Result       VARCHAR(10)   NOT NULL CHECK (Result IN ('PROMISE','NOANSWER','DISPUTE','PAIDCLAIM','OTHER')),
    PromiseDate  DATE          NULL,
    PromiseAmt   DECIMAL(18,2) NULL,
    Note         NVARCHAR(500) NULL,
    CreatedBy    NVARCHAR(100) NULL,
    CreatedAt    DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT CK_Ac_CollectLog_Promise CHECK (Result <> 'PROMISE' OR PromiseDate IS NOT NULL)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Ac_CollectLog_Invoice' AND object_id = OBJECT_ID('dbo.Ac_CollectLog'))
    CREATE INDEX IX_Ac_CollectLog_Invoice ON dbo.Ac_CollectLog (InvoiceNo, ContactDate DESC, LogID DESC);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Ac_CollectLog_Customer' AND object_id = OBJECT_ID('dbo.Ac_CollectLog'))
    CREATE INDEX IX_Ac_CollectLog_Customer ON dbo.Ac_CollectLog (CustomerID, ContactDate DESC);
GO

/* ---------- D1. ช่องวางบิล / รับเงินของค่าอบรม (ต้องมีก่อนวิว) ---------- */
IF COL_LENGTH('dbo.Tr_Registration', 'InvoiceDate') IS NULL ALTER TABLE dbo.Tr_Registration ADD InvoiceDate DATE NULL;
IF COL_LENGTH('dbo.Tr_Registration', 'PaidDate') IS NULL ALTER TABLE dbo.Tr_Registration ADD PaidDate DATE NULL;
IF COL_LENGTH('dbo.Tr_Registration', 'ReceiptNo') IS NULL ALTER TABLE dbo.Tr_Registration ADD ReceiptNo NVARCHAR(30) NULL;
IF COL_LENGTH('dbo.Tr_Registration', 'BilledBy') IS NULL ALTER TABLE dbo.Tr_Registration ADD BilledBy NVARCHAR(100) NULL;
GO

/* ---------- E. ลูกค้าเปลี่ยนนิติบุคคล (ใช้ใน v_Ac_OpenInvoice จึงสร้างที่นี่) ---------- */
IF OBJECT_ID('dbo.Cus_Succession') IS NULL
CREATE TABLE dbo.Cus_Succession (
    SuccID        INT IDENTITY PRIMARY KEY,
    FromNo        VARCHAR(20)   NOT NULL CONSTRAINT UQ_Cus_Succession_From UNIQUE,
    IntoNo        VARCHAR(20)   NOT NULL,
    EffectiveDate DATE          NOT NULL,
    Reason        NVARCHAR(300) NOT NULL,
    DebtMode      VARCHAR(10)   NOT NULL CHECK (DebtMode IN ('KEEP','TRANSFER')),
    DebtorNo      VARCHAR(20)   NULL,          /* TRANSFER : รหัสที่รับหนี้ (ต่อทอดได้ A → B → C) */
    Moved         NVARCHAR(MAX) NULL,
    CreatedBy     NVARCHAR(100) NOT NULL,
    CreatedAt     DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME()
);
GO

/* ---------- B. ใบแจ้งหนี้ค้างชำระ ----------
   สอบเทียบ : St_ItemTrack รายการที่มีเลข IV แต่ยังไม่มีเลข RV (TaxInvoiceNo) ยอด = รายการที่ยังไม่รับชำระ
   สินค้า : Pd_SaleLine (ยังไม่มีการรับชำระในระบบ นับค้างทั้งใบ เหมือนหน้าลูกหนี้เดิม)
   อบรม : Tr_Registration ที่วางบิลแล้ว (PayStatus = INV) ของรุ่นที่ไม่ยกเลิก หลายการลงทะเบียนใช้เลขใบเดียวกันได้ */
CREATE OR ALTER VIEW dbo.v_Ac_OpenInvoice
AS
WITH cfg AS (
    SELECT PayDays = ISNULL((SELECT TOP (1) PayFollowDays FROM dbo.St_Setting), 30),
           Today = CAST(GETDATE() AS DATE)
), iv AS (
    SELECT InvoiceNo = t.InvoiceNo, Biz = 'CAL', InvoiceDate = MIN(t.InvoiceDate),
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
    /* สินค้าที่ขายผ่านการรับเข้า CalLAB (Cal. ID SALE / SEAL) มีใบเดียวกันใน St_ItemTrack แล้ว (ติดตาม RV ที่นั่น) ไม่นับซ้ำ */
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
       /* หนี้ที่โอนให้รหัสใหม่ตามการเปลี่ยนนิติบุคคล : ลูกหนี้ = รหัสใหม่  OrigCustomerID = รหัสบนใบ */
       CustomerID = CONVERT(NVARCHAR(20), COALESCE(sc.DebtorNo, iv.CustomerID)), iv.CustomerName, OrigCustomerID = iv.CustomerID,
       SaleName = COALESCE(NULLIF(LTRIM(RTRIM(iv.SaleName)), N''), sp.SaleName), OwnerSale = sp.SaleName,
       iv.Items, Amount = CAST(iv.Amount AS DECIMAL(18,2)),
       CreditDays = p.CreditDays, CreditLimit = p.CreditLimit,
       Due = d.Due,
       DaysOver = DATEDIFF(DAY, d.Due, cfg.Today),
       IsOver = CASE WHEN d.Due < cfg.Today THEN 1 ELSE 0 END,
       Contacts = ISNULL(n.Contacts, 0),
       LastContact = c.ContactDate, LastChannel = c.Channel, LastResult = c.Result, LastNote = c.Note, LastBy = c.CreatedBy,
       PromiseDate = c.PromiseDate, PromiseAmt = c.PromiseAmt,
       /* วันที่คาดว่าจะได้เงิน : วันนัดจ่ายล่าสุด ถ้าไม่มีใช้วันครบกำหนด */
       ExpectDate = COALESCE(c.PromiseDate, d.Due)
FROM iv
CROSS JOIN cfg
LEFT JOIN dbo.Cus_Succession sc ON sc.FromNo = iv.CustomerID AND sc.DebtMode = 'TRANSFER'
LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = COALESCE(sc.DebtorNo, iv.CustomerID)
LEFT JOIN dbo.Kpi_SalesPerson sp ON sp.SaleID = p.SaleID
CROSS APPLY (SELECT Due = DATEADD(DAY, ISNULL(p.CreditDays, cfg.PayDays), iv.InvoiceDate)) d
OUTER APPLY (SELECT TOP (1) l.ContactDate, l.Channel, l.Result, l.Note, l.CreatedBy, l.PromiseDate, l.PromiseAmt
             FROM dbo.Ac_CollectLog l WHERE l.InvoiceNo = iv.InvoiceNo
             ORDER BY l.ContactDate DESC, l.LogID DESC) c
OUTER APPLY (SELECT Contacts = COUNT(*) FROM dbo.Ac_CollectLog l WHERE l.InvoiceNo = iv.InvoiceNo) n;
GO
/* ยอดค้าง ณ วันที่ : วันนี้ใช้เงื่อนไขเดียวกับวิว วันก่อนหน้านับใบที่ตอนนั้นยังไม่มีเลข RV หรือยังไม่รับเงิน */
IF OBJECT_ID('dbo.Ac_ArDay') IS NULL
CREATE TABLE dbo.Ac_ArDay (
    AsOf    DATE           NOT NULL PRIMARY KEY,
    OpenN   INT            NOT NULL,
    OpenAmt DECIMAL(18, 2) NOT NULL,
    OverN   INT            NOT NULL,
    OverAmt DECIMAL(18, 2) NOT NULL,
    SavedAt DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_ArDay_Saved DEFAULT SYSDATETIME()
);
GO
CREATE OR ALTER PROCEDURE dbo.sp_Ac_ArAsOf
    @At DATE
AS
BEGIN
    SET NOCOUNT ON;
    IF @At IS NULL THROW 50620, N'ระบุวันที่', 1;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    DECLARE @PayDays INT = ISNULL((SELECT TOP (1) PayFollowDays FROM dbo.St_Setting), 30);
    ;WITH cal AS (
        SELECT InvoiceNo = t.InvoiceNo, InvoiceDate = MIN(t.InvoiceDate), CustomerID = MIN(t.CustomerID),
               Amount = SUM(ISNULL(t.UnitPrice, 0))
        FROM dbo.St_ItemTrack t
        WHERE NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL
          AND (
            (@At >= @Today AND NULLIF(LTRIM(RTRIM(t.TaxInvoiceNo)), N'') IS NULL)
            OR (@At < @Today AND (t.InvoiceDate IS NULL OR t.InvoiceDate <= @At)
                AND (NULLIF(LTRIM(RTRIM(t.TaxInvoiceNo)), N'') IS NULL OR t.TaxInvoiceDate > @At))
          )
          AND NOT EXISTS (SELECT 1 FROM dbo.St_WriteOff w WHERE w.InvoiceNo = t.InvoiceNo AND w.Status = 'A'
                          AND (@At >= @Today OR CAST(w.ApprovedAt AS DATE) <= @At))
        GROUP BY t.InvoiceNo
    ), prd AS (
        SELECT InvoiceNo = CONVERT(NVARCHAR(30), s.InvoiceNo), InvoiceDate = MIN(s.InvoiceDate),
               CustomerID = CONVERT(NVARCHAR(20), MIN(s.CustomerId)), Amount = SUM(s.Qty * s.UnitPrice)
        FROM dbo.Pd_SaleLine s
        WHERE NOT EXISTS (SELECT 1 FROM dbo.St_ItemTrack t WHERE t.InvoiceNo = s.InvoiceNo)
          AND (@At >= @Today OR s.InvoiceDate IS NULL OR s.InvoiceDate <= @At)
          AND NOT EXISTS (SELECT 1 FROM dbo.St_WriteOff w WHERE w.InvoiceNo = s.InvoiceNo AND w.Status = 'A'
                          AND (@At >= @Today OR CAST(w.ApprovedAt AS DATE) <= @At))
        GROUP BY s.InvoiceNo
    ), trn AS (
        SELECT k.InvoiceNo, InvoiceDate = MIN(COALESCE(g.InvoiceDate, c.EndDate, c.StartDate)),
               CustomerID = CONVERT(NVARCHAR(20), MIN(g.CustomerId)), Amount = SUM(ISNULL(g.Amount, 0))
        FROM dbo.Tr_Registration g
        JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
        CROSS APPLY (SELECT InvoiceNo = CONVERT(NVARCHAR(30), COALESCE(NULLIF(LTRIM(RTRIM(g.InvoiceNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), g.RegId)))) k
        WHERE c.Status <> 'CANCEL'
          AND (
            (@At >= @Today AND g.PayStatus = 'INV')
            OR (@At < @Today AND COALESCE(g.InvoiceDate, c.EndDate, c.StartDate) <= @At
                AND (g.PayStatus = 'INV' OR (g.PayStatus = 'PAID' AND g.PaidDate > @At)))
          )
          AND NOT EXISTS (SELECT 1 FROM dbo.St_WriteOff w WHERE w.InvoiceNo = k.InvoiceNo AND w.Status = 'A'
                          AND (@At >= @Today OR CAST(w.ApprovedAt AS DATE) <= @At))
        GROUP BY k.InvoiceNo
    ), iv AS (
        SELECT InvoiceNo, InvoiceDate, CustomerID, Amount FROM cal
        UNION ALL SELECT InvoiceNo, InvoiceDate, CustomerID, Amount FROM prd
        UNION ALL SELECT InvoiceNo, InvoiceDate, CustomerID, Amount FROM trn
    )
    SELECT OpenN = COUNT(*),
           OpenAmt = CAST(ISNULL(SUM(iv.Amount), 0) AS DECIMAL(18, 2)),
           OverN = ISNULL(SUM(CASE WHEN DATEADD(DAY, ISNULL(p.CreditDays, @PayDays), iv.InvoiceDate) < @At THEN 1 ELSE 0 END), 0),
           OverAmt = CAST(ISNULL(SUM(CASE WHEN DATEADD(DAY, ISNULL(p.CreditDays, @PayDays), iv.InvoiceDate) < @At THEN iv.Amount ELSE 0 END), 0) AS DECIMAL(18, 2))
    FROM iv
    LEFT JOIN dbo.Cus_Succession sc ON sc.FromNo = iv.CustomerID AND sc.DebtMode = 'TRANSFER'
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = COALESCE(sc.DebtorNo, iv.CustomerID);
END;
GO

/* ---------- C. บันทึกการทวง ---------- */
CREATE OR ALTER PROCEDURE dbo.sp_Ac_SaveCollectLog
    @InvoiceNo   NVARCHAR(30),
    @ContactDate DATE,
    @Channel     VARCHAR(10),
    @Result      VARCHAR(10),
    @PromiseDate DATE = NULL,
    @PromiseAmt  DECIMAL(18,2) = NULL,
    @Note        NVARCHAR(500) = NULL,
    @UserName    NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @cid NVARCHAR(20), @amt DECIMAL(18,2);
    SELECT @cid = CustomerID, @amt = Amount FROM dbo.v_Ac_OpenInvoice WHERE InvoiceNo = @InvoiceNo;
    IF @amt IS NULL
        THROW 50601, N'ไม่พบใบแจ้งหนี้ที่ยังค้างชำระ', 1;
    IF @ContactDate IS NULL OR @ContactDate > CAST(GETDATE() AS DATE)
        THROW 50602, N'วันที่ติดต่อต้องไม่เกินวันนี้', 1;
    IF @Result = 'PROMISE' AND (@PromiseDate IS NULL OR @PromiseDate < @ContactDate)
        THROW 50603, N'ลูกค้านัดจ่ายต้องใส่วันนัดจ่าย ตั้งแต่วันที่ติดต่อเป็นต้นไป', 1;
    IF @Result <> 'PROMISE' AND (@PromiseDate IS NOT NULL OR @PromiseAmt IS NOT NULL)
        THROW 50604, N'ใส่วันนัดจ่ายได้เฉพาะผล "ลูกค้านัดจ่าย"', 1;
    IF @PromiseAmt IS NOT NULL AND (@PromiseAmt <= 0 OR @PromiseAmt > @amt)
        THROW 50605, N'ยอดนัดจ่ายต้องมากกว่า 0 และไม่เกินยอดค้างของใบ', 1;
    IF @Result IN ('DISPUTE','OTHER') AND NULLIF(LTRIM(RTRIM(@Note)), N'') IS NULL
        THROW 50606, N'ลูกค้าโต้แย้ง / อื่น ๆ ต้องระบุรายละเอียด', 1;

    INSERT dbo.Ac_CollectLog (InvoiceNo, CustomerID, ContactDate, Channel, Result, PromiseDate, PromiseAmt, Note, CreatedBy)
    VALUES (@InvoiceNo, @cid, @ContactDate, @Channel, @Result, @PromiseDate, @PromiseAmt, NULLIF(LTRIM(RTRIM(@Note)), N''), @UserName);
    SELECT LogID = CAST(SCOPE_IDENTITY() AS INT);
END
GO

/* ---------- D2. วางบิล / รับเงินค่าอบรม ----------
   @PayStatus : '' ล้าง (ยังไม่วางบิล) · INV วางบิล ต้องมีเลขและวันที่ใบแจ้งหนี้ · PAID รับเงิน ต้องมีวันรับเงิน (เลขใบแจ้งหนี้ไม่บังคับ เช่นจ่ายสดหน้างาน)
   เลขใบแจ้งหนี้ห้ามซ้ำกับใบสอบเทียบ / สินค้า และใช้ร่วมกันได้เฉพาะการลงทะเบียนของลูกค้ารายเดียวกัน */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_SetBilling
    @RegId       INT,
    @PayStatus   VARCHAR(5),
    @InvoiceNo   VARCHAR(30) = NULL,
    @InvoiceDate DATE = NULL,
    @PaidDate    DATE = NULL,
    @ReceiptNo   NVARCHAR(30) = NULL,
    @UserName    NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @today DATE = CAST(GETDATE() AS DATE), @cid VARCHAR(20), @cls VARCHAR(10), @oldNo VARCHAR(30), @oldDate DATE;
    SET @PayStatus = ISNULL(@PayStatus, '');
    SET @InvoiceNo = NULLIF(LTRIM(RTRIM(@InvoiceNo)), '');
    SET @ReceiptNo = NULLIF(LTRIM(RTRIM(@ReceiptNo)), N'');
    SELECT @cid = g.CustomerId, @cls = c.Status, @oldNo = g.InvoiceNo, @oldDate = g.InvoiceDate
    FROM dbo.Tr_Registration g JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo WHERE g.RegId = @RegId;
    IF @cls IS NULL THROW 50611, N'ไม่พบการลงทะเบียน', 1;
    IF @PayStatus NOT IN ('', 'INV', 'PAID') THROW 50612, N'สถานะการชำระไม่ถูกต้อง', 1;
    IF @cls = 'CANCEL' AND @PayStatus <> '' THROW 50613, N'รุ่นนี้ยกเลิกแล้ว วางบิลหรือรับเงินไม่ได้', 1;
    IF @PayStatus = '' BEGIN
        UPDATE dbo.Tr_Registration SET PayStatus = '', InvoiceNo = NULL, InvoiceDate = NULL, PaidDate = NULL, ReceiptNo = NULL, BilledBy = @UserName
        WHERE RegId = @RegId;
        RETURN;
    END
    /* รับเงินโดยไม่ส่งเลขใบ : ใช้ของเดิม */
    IF @PayStatus = 'PAID' AND @InvoiceNo IS NULL SELECT @InvoiceNo = @oldNo, @InvoiceDate = ISNULL(@InvoiceDate, @oldDate);
    IF @PayStatus = 'INV' AND (@InvoiceNo IS NULL OR @InvoiceDate IS NULL)
        THROW 50614, N'วางบิลต้องใส่เลขและวันที่ใบแจ้งหนี้', 1;
    IF @PayStatus = 'PAID' AND @PaidDate IS NULL
        THROW 50615, N'รับเงินต้องใส่วันที่รับเงิน', 1;
    IF @InvoiceDate > @today OR @PaidDate > @today
        THROW 50616, N'วันที่ใบแจ้งหนี้ / วันรับเงินต้องไม่เกินวันนี้', 1;
    IF @PaidDate < @InvoiceDate
        THROW 50616, N'วันรับเงินต้องไม่ก่อนวันที่ใบแจ้งหนี้', 1;
    IF @InvoiceNo IS NOT NULL AND (
         EXISTS (SELECT 1 FROM dbo.St_ItemTrack WHERE InvoiceNo = @InvoiceNo)
      OR EXISTS (SELECT 1 FROM dbo.Pd_SaleLine WHERE InvoiceNo = @InvoiceNo)
      OR EXISTS (SELECT 1 FROM dbo.Tr_Registration WHERE InvoiceNo = @InvoiceNo AND RegId <> @RegId AND CustomerId <> @cid))
        THROW 50617, N'เลขใบแจ้งหนี้นี้ใช้กับงานอื่นหรือลูกค้ารายอื่นแล้ว', 1;
    UPDATE dbo.Tr_Registration
    SET PayStatus = @PayStatus, InvoiceNo = @InvoiceNo, InvoiceDate = @InvoiceDate,
        PaidDate = CASE WHEN @PayStatus = 'PAID' THEN @PaidDate END,
        ReceiptNo = CASE WHEN @PayStatus = 'PAID' THEN @ReceiptNo END,
        BilledBy = @UserName
    WHERE RegId = @RegId;
END
GO
