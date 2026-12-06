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

/* ---------- B. ใบแจ้งหนี้ค้างชำระ ----------
   สอบเทียบ : St_ItemTrack รายการที่มีเลข IV แต่ยังไม่มีเลข RV (TaxInvoiceNo) ยอด = รายการที่ยังไม่รับชำระ
   สินค้า : Pd_SaleLine (ยังไม่มีการรับชำระในระบบ นับค้างทั้งใบ เหมือนหน้าลูกหนี้เดิม) */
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
    GROUP BY t.InvoiceNo
    UNION ALL
    SELECT CONVERT(NVARCHAR(30), s.InvoiceNo), 'PRD', MIN(s.InvoiceDate),
           CONVERT(NVARCHAR(20), MIN(s.CustomerId)), MIN(COALESCE(p.AccountName, s.CustomerId)), MIN(s.SaleName),
           COUNT(*), SUM(s.Qty * s.UnitPrice)
    FROM dbo.Pd_SaleLine s
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = s.CustomerId
    GROUP BY s.InvoiceNo
)
SELECT iv.InvoiceNo, iv.Biz, iv.InvoiceDate, iv.CustomerID, iv.CustomerName,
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
LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = iv.CustomerID
LEFT JOIN dbo.Kpi_SalesPerson sp ON sp.SaleID = p.SaleID
CROSS APPLY (SELECT Due = DATEADD(DAY, ISNULL(p.CreditDays, cfg.PayDays), iv.InvoiceDate)) d
OUTER APPLY (SELECT TOP (1) l.ContactDate, l.Channel, l.Result, l.Note, l.CreatedBy, l.PromiseDate, l.PromiseAmt
             FROM dbo.Ac_CollectLog l WHERE l.InvoiceNo = iv.InvoiceNo
             ORDER BY l.ContactDate DESC, l.LogID DESC) c
OUTER APPLY (SELECT Contacts = COUNT(*) FROM dbo.Ac_CollectLog l WHERE l.InvoiceNo = iv.InvoiceNo) n;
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
