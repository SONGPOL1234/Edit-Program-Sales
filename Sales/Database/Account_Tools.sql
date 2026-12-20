/* =====================================================================
   63) เครื่องมือแผนกบัญชี  (รันซ้ำได้)  ต้องลงหลังขั้น 27 33 34 51 52 55 62
   1. Ac_Setting          ค่าตั้งของแผนกบัญชีแถวเดียว : PromptPay บนใบแจ้งหนี้ e-Tax ทางอีเมล ส่ง statement อัตโนมัติ วงเงินเงินสดย่อย
   2. fn_Ac_TaxIdOk       ตรวจเลขประจำตัวผู้เสียภาษี 13 หลักด้วยหลักตรวจสอบ
      Ac_PartyInfo        ทะเบียนเลขผู้เสียภาษี สาขา และบัญชีธนาคารของผู้ขาย / ผู้รับเงิน (ใช้เมื่อเอกสารไม่มีเลขในตัว)
      Ac_Ap / Ac_Expense  .SupInvoiceDate วันที่ในใบกำกับของผู้ขาย (ใช้ตรวจภาษีซื้อเกิน 6 เดือน)
      v_Ac_VatLine        ภาษีขาย / ภาษีซื้อรายเอกสาร (ยอดรวมตรงกับ v_Ac_VatMonth) พร้อมเลขผู้เสียภาษีของคู่ค้า
      v_Ac_VatIssue       ภาษีซื้อที่ควรตรวจก่อนยื่น : ไม่มีเลข / เลขผิด / ไม่มีเลขใบกำกับ / ซ้ำ / เกิน 6 เดือน / อัตราไม่ตรง
   3. Ac_PayRun           รอบจ่ายเจ้าหนี้ : ร่าง → ผู้จัดการอนุมัติ → บันทึกจ่าย (ใบรับของจัดซื้อ และตั้งหนี้ APN ของระบบนี้)
   4. Ac_StatementMail    ลูกค้าที่ขอรับ statement ทางอีเมลรายเดือน + บันทึกการส่ง
      Ac_EtaxMail         บันทึกการส่งใบกำกับ / ใบเสร็จแบบ e-Tax Invoice by Email
   5. Ac_GLAccount / Ac_GLMap / Ac_GLExpMap  ผังบัญชีและการจับคู่  v_Ac_Journal สมุดรายวันร่างจากเอกสาร (เดบิต = เครดิตทุกเอกสาร)
   6. Ac_Asset            ทะเบียนสินทรัพย์ + v_Ac_AssetDep ค่าเสื่อมราคาเส้นตรงรายเดือน
      Ac_PettyVoucher / Ac_PettyReplenish  เงินสดย่อย (ใบสำคัญจ่าย และเบิกชดเชย)
   ปิดงวด : ใช้ Ac_KpiClose / sp_Ac_AssertOpen ตัวเดิม (หน้า บัญชี > ปิดงวด ตรวจรายการก่อนปิด)
   ===================================================================== */
SET NOCOUNT ON;
GO

/* ---------- 1) ค่าตั้งของแผนกบัญชี ---------- */
IF OBJECT_ID('dbo.Ac_Setting') IS NULL
CREATE TABLE dbo.Ac_Setting (
    SettingId        TINYINT        NOT NULL CONSTRAINT PK_Ac_Setting PRIMARY KEY CONSTRAINT CK_Ac_Setting_One CHECK (SettingId = 1),
    PromptPayId      VARCHAR(15)    NULL,     /* เลขผู้เสียภาษี 13 หลัก / เบอร์มือถือ 10 หลัก / e-Wallet 15 หลัก */
    PromptPayOn      BIT            NOT NULL CONSTRAINT DF_Ac_Setting_PP DEFAULT (0),
    EtaxMailOn       BIT            NOT NULL CONSTRAINT DF_Ac_Setting_Etax DEFAULT (0),
    EtaxMailCc       NVARCHAR(200)  NOT NULL CONSTRAINT DF_Ac_Setting_EtaxCc DEFAULT (N'csemail@etax.teda.th'),
    StatementMailOn  BIT            NOT NULL CONSTRAINT DF_Ac_Setting_Stm DEFAULT (0),
    StatementDay     TINYINT        NOT NULL CONSTRAINT DF_Ac_Setting_StmDay DEFAULT (5) CONSTRAINT CK_Ac_Setting_StmDay CHECK (StatementDay BETWEEN 1 AND 28),
    PettyFloat       DECIMAL(18,2)  NOT NULL CONSTRAINT DF_Ac_Setting_Petty DEFAULT (0) CONSTRAINT CK_Ac_Setting_Petty CHECK (PettyFloat >= 0),
    UpdatedBy        NVARCHAR(100)  NULL,
    UpdatedAt        DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_Setting_At DEFAULT (SYSDATETIME())
);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Ac_Setting) INSERT dbo.Ac_Setting (SettingId) VALUES (1);
GO

/* เลขเอกสารของเครื่องมือนี้ (PRN รอบจ่าย, PCV เงินสดย่อย) แยกจาก Ac_SalesNo ที่จำกัดชนิดไว้ */
IF OBJECT_ID('dbo.Ac_ToolNo') IS NULL
CREATE TABLE dbo.Ac_ToolNo (
    Kind    VARCHAR(3) NOT NULL CONSTRAINT CK_Ac_ToolNo_Kind CHECK (Kind IN ('PRN', 'PCV')),
    Yr      CHAR(2)    NOT NULL,
    NextNo  INT        NOT NULL,
    CONSTRAINT PK_Ac_ToolNo PRIMARY KEY (Kind, Yr)
);
GO
CREATE OR ALTER PROCEDURE dbo.sp_Ac_ToolNo
    @Kind VARCHAR(3), @D DATE, @No NVARCHAR(16) OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @y CHAR(2) = RIGHT(CONVERT(CHAR(4), YEAR(@D)), 2), @n INT;
    UPDATE dbo.Ac_ToolNo WITH (UPDLOCK, HOLDLOCK) SET @n = NextNo, NextNo = NextNo + 1 WHERE Kind = @Kind AND Yr = @y;
    IF @n IS NULL
    BEGIN
        INSERT dbo.Ac_ToolNo (Kind, Yr, NextNo) VALUES (@Kind, @y, 2);
        SET @n = 1;
    END;
    SET @No = @Kind + RIGHT('0000' + CONVERT(VARCHAR(10), @n), CASE WHEN @n > 9999 THEN LEN(@n) ELSE 4 END) + '/' + @y;
END;
GO

/* ---------- 2) ภาษี ---------- */
CREATE OR ALTER FUNCTION dbo.fn_Ac_TaxIdOk (@T VARCHAR(30))
RETURNS BIT
AS
BEGIN
    /* 13 หลัก : หลักสุดท้าย = (11 - (ผลรวม หลักที่ i × (14 - i), i = 1..12) mod 11) mod 10 */
    DECLARE @s VARCHAR(30) = REPLACE(REPLACE(LTRIM(RTRIM(ISNULL(@T, ''))), '-', ''), ' ', '');
    IF LEN(@s) <> 13 OR @s LIKE '%[^0-9]%' RETURN 0;
    DECLARE @i INT = 1, @sum INT = 0;
    WHILE @i <= 12
    BEGIN
        SET @sum += CAST(SUBSTRING(@s, @i, 1) AS INT) * (14 - @i);
        SET @i += 1;
    END;
    RETURN CASE WHEN (11 - @sum % 11) % 10 = CAST(RIGHT(@s, 1) AS INT) THEN 1 ELSE 0 END;
END;
GO

IF OBJECT_ID('dbo.Ac_PartyInfo') IS NULL
CREATE TABLE dbo.Ac_PartyInfo (
    PartyName  NVARCHAR(200)  NOT NULL CONSTRAINT PK_Ac_PartyInfo PRIMARY KEY,   /* ชื่อตามที่ใช้ในเอกสาร (ตัดช่องว่างหัวท้าย) */
    TaxId      VARCHAR(13)    NULL,
    Branch     VARCHAR(5)     NULL,      /* 00000 = สำนักงานใหญ่ */
    BankName   NVARCHAR(100)  NULL,
    BankAcct   VARCHAR(20)    NULL,
    AcctName   NVARCHAR(200)  NULL,
    Email      NVARCHAR(200)  NULL,
    UpdatedBy  NVARCHAR(100)  NULL,
    UpdatedAt  DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_PartyInfo_At DEFAULT (SYSDATETIME()),
    CONSTRAINT CK_Ac_PartyInfo_Tax CHECK (TaxId IS NULL OR (LEN(TaxId) = 13 AND TaxId NOT LIKE '%[^0-9]%')),
    CONSTRAINT CK_Ac_PartyInfo_Branch CHECK (Branch IS NULL OR (LEN(Branch) = 5 AND Branch NOT LIKE '%[^0-9]%')),
    CONSTRAINT CK_Ac_PartyInfo_Acct CHECK (BankAcct IS NULL OR BankAcct NOT LIKE '%[^0-9]%')
);
GO
IF COL_LENGTH('dbo.Ac_Ap', 'SupInvoiceDate') IS NULL ALTER TABLE dbo.Ac_Ap ADD SupInvoiceDate DATE NULL;
IF COL_LENGTH('dbo.Ac_Expense', 'SupInvoiceDate') IS NULL ALTER TABLE dbo.Ac_Expense ADD SupInvoiceDate DATE NULL;
GO

/* ผู้ขายจากชื่อ : ทะเบียนที่บัญชีกรอกเอง → ผู้ขายของจัดซื้อ → ผู้ขายในโปรแกรมเดิม */
CREATE OR ALTER FUNCTION dbo.fn_Ac_PartyTax (@Name NVARCHAR(250))
RETURNS TABLE
AS
RETURN
SELECT TOP (1) TaxId, Branch FROM (
    SELECT TaxId = CONVERT(VARCHAR(20), i.TaxId), Branch = CONVERT(VARCHAR(10), i.Branch), o = 1
    FROM dbo.Ac_PartyInfo i WHERE i.PartyName = LTRIM(RTRIM(@Name)) AND i.TaxId IS NOT NULL
    UNION ALL
    SELECT CONVERT(VARCHAR(20), s.TaxId), NULL, 2 FROM dbo.Pd_Supplier s
    WHERE LTRIM(RTRIM(s.SupplierName)) = LTRIM(RTRIM(@Name)) AND NULLIF(LTRIM(s.TaxId), '') IS NOT NULL
    UNION ALL
    SELECT CONVERT(VARCHAR(20), t.TaxNo), CONVERT(VARCHAR(10), t.SuppBranch), 3 FROM dbo.tblSupplier t
    WHERE LTRIM(RTRIM(t.SuppName)) = LTRIM(RTRIM(@Name)) AND NULLIF(LTRIM(t.TaxNo), '') IS NOT NULL
) x ORDER BY o;
GO

/* ภาษีรายเอกสาร : แหล่งและเงื่อนไขเดียวกับ v_Ac_VatMonth (Procurement_Edit.sql) ยอดรวมรายเดือนจึงตรงกัน
   DocDate = วันที่ใช้ยื่น (วันที่เอกสารในระบบ)  RefNo / RefDate = เลขและวันที่ในใบกำกับของผู้ขาย (ภาษีซื้อ) */
CREATE OR ALTER VIEW dbo.v_Ac_VatLine
AS
WITH x AS (
    SELECT Side = 'OUT', Src = 'RV', DocNo = CONVERT(NVARCHAR(30), t.ReceiptNo), DocDate = t.ReceiptDate,
           Party = CONVERT(NVARCHAR(250), t.CustomerName), PartyId = CONVERT(NVARCHAR(30), t.CustomerID),
           TaxId = CONVERT(VARCHAR(20), p.TaxID), Branch = CONVERT(VARCHAR(10), p.BranchNo),
           RefNo = CONVERT(NVARCHAR(30), NULL), RefDate = CAST(NULL AS DATE), Base = t.Net, Vat = t.Vat
    FROM dbo.v_CL_TaxInvoice t LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = t.CustomerID
    WHERE t.IsCancelled = 0
    UNION ALL
    SELECT 'OUT', 'CN', c.CreditNo, c.CreditDate, c.CustomerName, c.CustomerID, p.TaxID, p.BranchNo, c.RefNo, c.RefDate, -c.Diff, -c.Vat
    FROM dbo.v_CL_CreditNote c LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = c.CustomerID
    WHERE c.RefKind = 'RV'
    UNION ALL
    SELECT 'OUT', 'RVN', r.RvNo, r.RvDate, i.CustomerName, i.CustomerNo, p.TaxID, p.BranchNo, i.InvNo, i.InvDate, r.Net, r.Vat
    FROM dbo.Ac_Rv r JOIN dbo.Ac_Inv i ON i.InvId = r.InvId LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = i.CustomerNo
    WHERE r.Status = 'O'
    UNION ALL
    SELECT 'OUT', 'CTN', c.CtNo, c.CtDate, c.CustomerName, c.CustomerNo, p.TaxID, p.BranchNo, c.RefNo, NULL, -c.Diff, -c.Vat
    FROM dbo.Ac_Ct c LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = c.CustomerNo
    WHERE c.Status = 'O' AND c.RefKind = 'RV'
    UNION ALL
    SELECT 'IN', 'APN', a.ApNo, a.ApDate, a.SupplierName, NULL, ft.TaxId, ft.Branch, a.SupInvoiceNo, a.SupInvoiceDate, a.Net, a.Vat
    FROM dbo.Ac_Ap a OUTER APPLY dbo.fn_Ac_PartyTax(a.SupplierName) ft
    WHERE a.Status = 'O' AND a.Vat <> 0
    UNION ALL
    SELECT 'IN', 'AP', l.APNo, l.APDate, l.SuppName, l.SuppID, COALESCE(pi.TaxId, s.TaxNo), COALESCE(pi.Branch, s.SuppBranch), l.SupInvoiceNo, NULL,
           l.Total - l.Discount, l.Vat
    FROM dbo.v_CL_Payable l
    LEFT JOIN dbo.tblSupplier s ON s.SuppID = l.SuppID
    LEFT JOIN dbo.Ac_PartyInfo pi ON pi.PartyName = LTRIM(RTRIM(l.SuppName)) AND pi.TaxId IS NOT NULL
    WHERE l.Vat <> 0
    UNION ALL
    SELECT 'IN', 'EI', e.ExpNo, e.ExpDate, e.Payee, e.SuppID, COALESCE(pi.TaxId, s.TaxNo), COALESCE(pi.Branch, s.SuppBranch), e.DocNo, NULL, e.Net, e.Vat
    FROM dbo.v_CL_Expense e
    LEFT JOIN dbo.tblSupplier s ON s.SuppID = e.SuppID
    LEFT JOIN dbo.Ac_PartyInfo pi ON pi.PartyName = LTRIM(RTRIM(e.Payee)) AND pi.TaxId IS NOT NULL
    WHERE e.Src = 'EI' AND e.Vat <> 0
    UNION ALL
    SELECT 'IN', 'EXP', ISNULL(e.DocNo, N'EXP-' + CONVERT(NVARCHAR(10), e.ExpenseId)), e.ExpenseDate, e.Payee, NULL, ft.TaxId, ft.Branch,
           e.SupInvoiceNo, e.SupInvoiceDate, e.Amount - e.VatAmt, e.VatAmt
    FROM dbo.Ac_Expense e OUTER APPLY dbo.fn_Ac_PartyTax(e.Payee) ft
    WHERE e.IsActive = 1 AND e.Status = 'A' AND e.VatAmt <> 0
    UNION ALL
    SELECT 'IN', 'PO', ISNULL(r.DocNo, CONVERT(NVARCHAR(30), r.VendorPONo)), r.ReceiptDate, s.SupplierName, h.SupplierCode,
           COALESCE(pi.TaxId, s.TaxId), pi.Branch, r.SupInvoiceNo, NULL, r.GoodsThb, r.VatAmt
    FROM dbo.Pd_PoReceipt r
    JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
    LEFT JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode
    LEFT JOIN dbo.Ac_PartyInfo pi ON pi.PartyName = LTRIM(RTRIM(s.SupplierName)) AND pi.TaxId IS NOT NULL
    WHERE r.Status = 'OK' AND r.VatAmt <> 0
      AND NOT EXISTS (SELECT 1 FROM dbo.tblPayable a WHERE LTRIM(RTRIM(a.PoNo)) = r.VendorPONo)
    UNION ALL
    SELECT 'IN', 'POCN', ISNULL(r.DocNo, CONVERT(NVARCHAR(30), r.VendorPONo)), CAST(c.At AS DATE), s.SupplierName, h.SupplierCode,
           COALESCE(pi.TaxId, s.TaxId), pi.Branch, r.SupInvoiceNo, NULL,
           -c.Amount, -CAST(c.Amount * r.VatAmt / r.GoodsThb AS DECIMAL(14,2))
    FROM dbo.Pd_PoCredit c
    JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = c.ReceiptId
    JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
    LEFT JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode
    LEFT JOIN dbo.Ac_PartyInfo pi ON pi.PartyName = LTRIM(RTRIM(s.SupplierName)) AND pi.TaxId IS NOT NULL
    WHERE r.Status = 'OK' AND r.VatAmt <> 0 AND r.GoodsThb > 0
      AND NOT EXISTS (SELECT 1 FROM dbo.tblPayable a WHERE LTRIM(RTRIM(a.PoNo)) = r.VendorPONo)
)
SELECT Month = CONVERT(CHAR(7), x.DocDate, 23), x.Side, x.Src, x.DocNo, x.DocDate, Party = LTRIM(RTRIM(x.Party)), PartyId = LTRIM(RTRIM(x.PartyId)),
       TaxId = NULLIF(REPLACE(REPLACE(LTRIM(RTRIM(x.TaxId)), '-', ''), ' ', ''), ''),
       Branch = NULLIF(LTRIM(RTRIM(x.Branch)), ''), RefNo = NULLIF(LTRIM(RTRIM(x.RefNo)), ''), x.RefDate,
       Base = CAST(x.Base AS DECIMAL(18,2)), Vat = CAST(x.Vat AS DECIMAL(18,2))
FROM x
WHERE x.DocDate IS NOT NULL;
GO

/* ภาษีซื้อที่ควรตรวจก่อนยื่น ภ.พ.30 (แถวละปัญหา : เอกสารเดียวอาจมีหลายแถว)
   NO_TAXID ไม่มีเลขผู้เสียภาษีของผู้ขาย · BAD_TAXID เลขไม่ผ่านหลักตรวจสอบ · NO_INVNO ไม่มีเลขใบกำกับของผู้ขาย
   DUP เลขใบกำกับเดียวกันของผู้ขายเดียวกันมากกว่าหนึ่งเอกสาร · OLD ใบกำกับเกิน 6 เดือนก่อนเดือนที่ใช้สิทธิ์ (ใช้ไม่ได้)
   RATE ภาษีต่างจากอัตรามาตรฐานของฐานเกิน 1 บาท */
CREATE OR ALTER VIEW dbo.v_Ac_VatIssue
AS
WITH v AS (
    SELECT l.*, PartyKey = COALESCE(l.TaxId, l.Party),
           Rate = ISNULL((SELECT TOP (1) VatRate FROM dbo.Qt_FormSetting), 7)
    FROM dbo.v_Ac_VatLine l WHERE l.Side = 'IN' AND l.Src NOT IN ('POCN')
), d AS (
    SELECT PartyKey, RefNo, n = COUNT(*) FROM v WHERE RefNo IS NOT NULL GROUP BY PartyKey, RefNo HAVING COUNT(*) > 1
)
SELECT v.Month, v.Src, v.DocNo, v.DocDate, v.Party, v.TaxId, v.RefNo, v.RefDate, v.Base, v.Vat, i.Issue, i.Blocking
FROM v
CROSS APPLY (VALUES
    (CASE WHEN v.TaxId IS NULL THEN 'NO_TAXID' END, 0),
    (CASE WHEN v.TaxId IS NOT NULL AND dbo.fn_Ac_TaxIdOk(v.TaxId) = 0 THEN 'BAD_TAXID' END, 0),
    (CASE WHEN v.RefNo IS NULL THEN 'NO_INVNO' END, 0),
    (CASE WHEN EXISTS (SELECT 1 FROM d WHERE d.PartyKey = v.PartyKey AND d.RefNo = v.RefNo) THEN 'DUP' END, 1),
    (CASE WHEN v.RefDate IS NOT NULL AND v.RefDate < DATEADD(MONTH, -6, DATEFROMPARTS(YEAR(v.DocDate), MONTH(v.DocDate), 1)) THEN 'OLD' END, 1),
    (CASE WHEN v.Base > 0 AND ABS(v.Vat - ROUND(v.Base * v.Rate / 100, 2)) > 1 THEN 'RATE' END, 0)
) i (Issue, Blocking)
WHERE i.Issue IS NOT NULL;
GO

/* ---------- 3) รอบจ่ายเจ้าหนี้ ---------- */
IF OBJECT_ID('dbo.Ac_PayRun') IS NULL
CREATE TABLE dbo.Ac_PayRun (
    RunId       INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Ac_PayRun PRIMARY KEY,
    RunNo       NVARCHAR(16)   NOT NULL CONSTRAINT UQ_Ac_PayRun_No UNIQUE,
    PayDate     DATE           NOT NULL,
    Status      CHAR(1)        NOT NULL CONSTRAINT DF_Ac_PayRun_St DEFAULT ('D')
                CONSTRAINT CK_Ac_PayRun_St CHECK (Status IN ('D', 'A', 'P', 'V')),   /* ร่าง อนุมัติ จ่ายแล้ว ยกเลิก */
    Note        NVARCHAR(400)  NULL,
    CreatedBy   NVARCHAR(100)  NULL,
    CreatedAt   DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_PayRun_At DEFAULT (SYSDATETIME()),
    ApprovedBy  NVARCHAR(100)  NULL,
    ApprovedAt  DATETIME2(0)   NULL,
    PaidBy      NVARCHAR(100)  NULL,
    PaidAt      DATETIME2(0)   NULL,
    VoidReason  NVARCHAR(300)  NULL
);
GO
IF OBJECT_ID('dbo.Ac_PayRunLine') IS NULL
CREATE TABLE dbo.Ac_PayRunLine (
    RunId     INT            NOT NULL CONSTRAINT FK_Ac_PayRunLine_Run REFERENCES dbo.Ac_PayRun (RunId),
    Ln        INT            NOT NULL,
    Src       VARCHAR(4)     NOT NULL CONSTRAINT CK_Ac_PayRunLine_Src CHECK (Src IN ('PO', 'BOOK')),
    RefId     INT            NULL,       /* PO : ReceiptId (ติดลบ = ค่าขนส่ง / อากร) */
    RefNo     NVARCHAR(30)   NOT NULL,   /* PO : เลขใบรับ · BOOK : เลข APN */
    Supplier  NVARCHAR(200)  NOT NULL,
    SupInvoiceNo NVARCHAR(30) NULL,
    DueDate   DATE           NULL,
    Amount    DECIMAL(18,2)  NOT NULL CONSTRAINT CK_Ac_PayRunLine_Amt CHECK (Amount > 0),
    Result    NVARCHAR(200)  NULL,       /* เลข PMN / ผลการจ่าย / เหตุที่จ่ายไม่ได้ */
    PaidOk    BIT            NOT NULL CONSTRAINT DF_Ac_PayRunLine_Ok DEFAULT (0),
    CONSTRAINT PK_Ac_PayRunLine PRIMARY KEY (RunId, Ln)
);
GO

/* ---------- 4) statement ทางอีเมล และ e-Tax by Email ---------- */
IF OBJECT_ID('dbo.Ac_StatementMail') IS NULL
CREATE TABLE dbo.Ac_StatementMail (
    CustomerNo  NVARCHAR(20)   NOT NULL CONSTRAINT PK_Ac_StatementMail PRIMARY KEY,
    Email       NVARCHAR(200)  NOT NULL,
    IsOn        BIT            NOT NULL CONSTRAINT DF_Ac_StatementMail_On DEFAULT (1),
    UpdatedBy   NVARCHAR(100)  NULL,
    UpdatedAt   DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_StatementMail_At DEFAULT (SYSDATETIME())
);
GO
IF OBJECT_ID('dbo.Ac_StatementLog') IS NULL
CREATE TABLE dbo.Ac_StatementLog (
    LogId       INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Ac_StatementLog PRIMARY KEY,
    CustomerNo  NVARCHAR(20)   NOT NULL,
    AsOf        DATE           NOT NULL,
    SentTo      NVARCHAR(200)  NOT NULL,
    Balance     DECIMAL(18,2)  NOT NULL,
    Auto        BIT            NOT NULL CONSTRAINT DF_Ac_StatementLog_Auto DEFAULT (0),
    SentBy      NVARCHAR(100)  NULL,
    SentAt      DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_StatementLog_At DEFAULT (SYSDATETIME())
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Ac_StatementLog_Cust' AND object_id = OBJECT_ID('dbo.Ac_StatementLog'))
    CREATE INDEX IX_Ac_StatementLog_Cust ON dbo.Ac_StatementLog (CustomerNo, SentAt);
GO
IF OBJECT_ID('dbo.Ac_EtaxMail') IS NULL
CREATE TABLE dbo.Ac_EtaxMail (
    MailId   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Ac_EtaxMail PRIMARY KEY,
    Kind     VARCHAR(2)     NOT NULL CONSTRAINT CK_Ac_EtaxMail_Kind CHECK (Kind IN ('iv', 'rv')),
    DocNo    NVARCHAR(30)   NOT NULL,
    SentTo   NVARCHAR(200)  NOT NULL,
    Cc       NVARCHAR(200)  NULL,
    SentBy   NVARCHAR(100)  NULL,
    SentAt   DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_EtaxMail_At DEFAULT (SYSDATETIME())
);
GO

/* ---------- 6) สินทรัพย์ และเงินสดย่อย (สร้างก่อนสมุดรายวันที่อ้างถึง) ---------- */
IF OBJECT_ID('dbo.Ac_Asset') IS NULL
CREATE TABLE dbo.Ac_Asset (
    AssetId      INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Ac_Asset PRIMARY KEY,
    AssetCode    NVARCHAR(30)   NOT NULL CONSTRAINT UQ_Ac_Asset_Code UNIQUE,
    AssetName    NVARCHAR(200)  NOT NULL,
    Category     NVARCHAR(60)   NULL,
    Location     NVARCHAR(100)  NULL,
    AcquireDate  DATE           NOT NULL,
    Cost         DECIMAL(18,2)  NOT NULL CONSTRAINT CK_Ac_Asset_Cost CHECK (Cost > 0),
    Salvage      DECIMAL(18,2)  NOT NULL CONSTRAINT DF_Ac_Asset_Salvage DEFAULT (1),
    LifeMonths   INT            NOT NULL CONSTRAINT CK_Ac_Asset_Life CHECK (LifeMonths BETWEEN 1 AND 600),
    DocRef       NVARCHAR(40)   NULL,       /* เลขเอกสารซื้อ (APN / ใบรับของ / EI) */
    DisposeDate  DATE           NULL,
    DisposeAmt   DECIMAL(18,2)  NULL,
    DisposeNote  NVARCHAR(300)  NULL,
    Note         NVARCHAR(400)  NULL,
    IsActive     BIT            NOT NULL CONSTRAINT DF_Ac_Asset_Active DEFAULT (1),
    CreatedBy    NVARCHAR(100)  NULL,
    CreatedAt    DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_Asset_At DEFAULT (SYSDATETIME()),
    UpdatedBy    NVARCHAR(100)  NULL,
    UpdatedAt    DATETIME2(0)   NULL,
    CONSTRAINT CK_Ac_Asset_Salvage CHECK (Salvage >= 0 AND Salvage < Cost),
    CONSTRAINT CK_Ac_Asset_Dispose CHECK (DisposeDate IS NULL OR DisposeDate >= AcquireDate)
);
GO
/* ค่าเสื่อมเส้นตรงรายเดือน : เริ่มเดือนที่ได้มา ครบอายุหรือเดือนที่จำหน่าย (ไม่คิดเดือนที่จำหน่าย)
   เดือนสุดท้ายรับเศษให้ค่าเสื่อมสะสม = ราคาทุน - ราคาซาก พอดี */
CREATE OR ALTER VIEW dbo.v_Ac_AssetDep
AS
WITH n AS (
    SELECT TOP (600) i = ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) - 1 FROM sys.all_objects a CROSS JOIN sys.all_objects b
)
SELECT a.AssetId, a.AssetCode, a.AssetName, a.Category,
       Month = CONVERT(CHAR(7), DATEADD(MONTH, n.i, DATEFROMPARTS(YEAR(a.AcquireDate), MONTH(a.AcquireDate), 1)), 23),
       MonthEnd = EOMONTH(DATEADD(MONTH, n.i, a.AcquireDate)), Seq = n.i + 1,
       Dep = CASE WHEN n.i = a.LifeMonths - 1
                  THEN (a.Cost - a.Salvage) - ROUND((a.Cost - a.Salvage) / a.LifeMonths, 2) * (a.LifeMonths - 1)
                  ELSE ROUND((a.Cost - a.Salvage) / a.LifeMonths, 2) END
FROM dbo.Ac_Asset a
JOIN n ON n.i < a.LifeMonths
WHERE a.IsActive = 1
  AND (a.DisposeDate IS NULL OR DATEADD(MONTH, n.i, DATEFROMPARTS(YEAR(a.AcquireDate), MONTH(a.AcquireDate), 1))
                                < DATEFROMPARTS(YEAR(a.DisposeDate), MONTH(a.DisposeDate), 1));
GO

IF OBJECT_ID('dbo.Ac_PettyReplenish') IS NULL
CREATE TABLE dbo.Ac_PettyReplenish (
    ReplenishId  INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Ac_PettyReplenish PRIMARY KEY,
    ReplDate     DATE           NOT NULL,
    Amount       DECIMAL(18,2)  NOT NULL CONSTRAINT CK_Ac_PettyReplenish_Amt CHECK (Amount > 0),
    BankRef      NVARCHAR(60)   NULL,
    IsVoid       BIT            NOT NULL CONSTRAINT DF_Ac_PettyReplenish_Void DEFAULT (0),
    VoidReason   NVARCHAR(300)  NULL,
    CreatedBy    NVARCHAR(100)  NULL,
    CreatedAt    DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_PettyReplenish_At DEFAULT (SYSDATETIME())
);
GO
IF OBJECT_ID('dbo.Ac_PettyVoucher') IS NULL
CREATE TABLE dbo.Ac_PettyVoucher (
    VoucherId    INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Ac_PettyVoucher PRIMARY KEY,
    VoucherNo    NVARCHAR(16)   NOT NULL CONSTRAINT UQ_Ac_PettyVoucher_No UNIQUE,
    VDate        DATE           NOT NULL,
    Payee        NVARCHAR(200)  NOT NULL,
    Title        NVARCHAR(200)  NOT NULL,
    ExpCode      NVARCHAR(15)   NULL,
    Amount       DECIMAL(18,2)  NOT NULL CONSTRAINT CK_Ac_PettyVoucher_Amt CHECK (Amount > 0),
    VatAmt       DECIMAL(18,2)  NOT NULL CONSTRAINT DF_Ac_PettyVoucher_Vat DEFAULT (0),
    ReceiptNo    NVARCHAR(40)   NULL,
    ReplenishId  INT            NULL CONSTRAINT FK_Ac_PettyVoucher_Repl REFERENCES dbo.Ac_PettyReplenish (ReplenishId),
    IsVoid       BIT            NOT NULL CONSTRAINT DF_Ac_PettyVoucher_Void DEFAULT (0),
    VoidReason   NVARCHAR(300)  NULL,
    CreatedBy    NVARCHAR(100)  NULL,
    CreatedAt    DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_PettyVoucher_At DEFAULT (SYSDATETIME()),
    CONSTRAINT CK_Ac_PettyVoucher_Vat CHECK (VatAmt >= 0 AND VatAmt < Amount)
);
GO

/* ---------- 5) ผังบัญชีและสมุดรายวันร่าง ---------- */
IF OBJECT_ID('dbo.Ac_GLAccount') IS NULL
CREATE TABLE dbo.Ac_GLAccount (
    AccountCode  VARCHAR(10)    NOT NULL CONSTRAINT PK_Ac_GLAccount PRIMARY KEY,
    AccountName  NVARCHAR(120)  NOT NULL,
    AccountType  CHAR(1)        NOT NULL CONSTRAINT CK_Ac_GLAccount_Type CHECK (AccountType IN ('A', 'L', 'Q', 'R', 'E')),   /* สินทรัพย์ หนี้สิน ทุน รายได้ ค่าใช้จ่าย */
    IsActive     BIT            NOT NULL CONSTRAINT DF_Ac_GLAccount_Active DEFAULT (1)
);
GO
IF OBJECT_ID('dbo.Ac_GLMap') IS NULL
CREATE TABLE dbo.Ac_GLMap (
    MapKey       VARCHAR(12)    NOT NULL CONSTRAINT PK_Ac_GLMap PRIMARY KEY,
    MapName      NVARCHAR(120)  NOT NULL,
    AccountCode  VARCHAR(10)    NOT NULL CONSTRAINT FK_Ac_GLMap_Acc REFERENCES dbo.Ac_GLAccount (AccountCode),
    UpdatedBy    NVARCHAR(100)  NULL,
    UpdatedAt    DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_GLMap_At DEFAULT (SYSDATETIME())
);
GO
IF OBJECT_ID('dbo.Ac_GLExpMap') IS NULL
CREATE TABLE dbo.Ac_GLExpMap (
    ExpCode      NVARCHAR(15)   NOT NULL CONSTRAINT PK_Ac_GLExpMap PRIMARY KEY,
    AccountCode  VARCHAR(10)    NOT NULL CONSTRAINT FK_Ac_GLExpMap_Acc REFERENCES dbo.Ac_GLAccount (AccountCode),
    UpdatedBy    NVARCHAR(100)  NULL,
    UpdatedAt    DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_GLExpMap_At DEFAULT (SYSDATETIME())
);
GO
/* ผังเริ่มต้นแบบกิจการบริการขนาดเล็ก : แก้ชื่อ / เพิ่มบัญชี และเปลี่ยนการจับคู่ได้ที่หน้า บัญชี > สมุดรายวัน */
MERGE dbo.Ac_GLAccount AS t
USING (VALUES
    ('1111', N'เงินสด', 'A'), ('1112', N'เงินฝากธนาคาร', 'A'), ('1113', N'เงินสดย่อย', 'A'),
    ('1130', N'ลูกหนี้การค้า', 'A'), ('1140', N'สินค้าคงเหลือ', 'A'),
    ('1154', N'ภาษีเงินได้ถูกหัก ณ ที่จ่าย', 'A'), ('1155', N'ภาษีซื้อ', 'A'),
    ('1510', N'เครื่องมือและอุปกรณ์', 'A'), ('1519', N'ค่าเสื่อมราคาสะสม', 'A'),
    ('2111', N'เจ้าหนี้การค้า', 'L'), ('2131', N'ภาษีขาย', 'L'), ('2132', N'ภาษีหัก ณ ที่จ่ายค้างจ่าย', 'L'),
    ('4110', N'รายได้ค่าบริการสอบเทียบ', 'R'), ('4120', N'รายได้จากการขายสินค้า', 'R'), ('4130', N'รายได้ค่าอบรม', 'R'),
    ('5100', N'ซื้อสินค้า', 'E'), ('5300', N'ค่าใช้จ่ายในการดำเนินงาน', 'E'), ('5310', N'ค่าเสื่อมราคา', 'E')
) s (AccountCode, AccountName, AccountType)
ON t.AccountCode = s.AccountCode
WHEN NOT MATCHED THEN INSERT (AccountCode, AccountName, AccountType) VALUES (s.AccountCode, s.AccountName, s.AccountType);
GO
MERGE dbo.Ac_GLMap AS t
USING (VALUES
    ('BANK', N'เงินฝากธนาคาร (รับ / จ่าย)', '1112'), ('PETTY', N'เงินสดย่อย', '1113'), ('AR', N'ลูกหนี้การค้า / คืนเงินลูกค้า', '1130'),
    ('INV', N'ซื้อสินค้าจากใบรับของ', '1140'), ('WHT_REC', N'ภาษีที่ลูกค้าหัก ณ ที่จ่าย', '1154'), ('VAT_IN', N'ภาษีซื้อ', '1155'),
    ('AP', N'เจ้าหนี้การค้า', '2111'), ('VAT_OUT', N'ภาษีขาย', '2131'), ('WHT_PAY', N'ภาษีหัก ณ ที่จ่ายค้างจ่าย', '2132'),
    ('REV_CAL', N'รายได้สอบเทียบ', '4110'), ('REV_PRD', N'รายได้ขายสินค้า', '4120'), ('REV_TRN', N'รายได้อบรม', '4130'),
    ('EXP', N'ค่าใช้จ่าย (เมื่อไม่ได้จับคู่รหัสค่าใช้จ่าย)', '5300'),
    ('DEP_EXP', N'ค่าเสื่อมราคา', '5310'), ('DEP_ACC', N'ค่าเสื่อมราคาสะสม', '1519')
) s (MapKey, MapName, AccountCode)
ON t.MapKey = s.MapKey
WHEN NOT MATCHED THEN INSERT (MapKey, MapName, AccountCode) VALUES (s.MapKey, s.MapName, s.AccountCode);
GO

/* บรรทัดบัญชีจากเอกสาร : แต่ละเอกสารเดบิต = เครดิต (บันทึกรายได้ตอนออกใบกำกับ / ใบเสร็จ ซึ่งเป็นจุดเกิดภาษีของงานบริการ)
   MapKey ชี้ Ac_GLMap  ค่าใช้จ่ายที่มีรหัส (ExpCode) ใช้ Ac_GLExpMap ก่อน  ไม่รวมการซื้อสินทรัพย์ (บันทึกผ่านเอกสารซื้ออยู่แล้ว) */
CREATE OR ALTER VIEW dbo.v_Ac_JournalSrc
AS
/* ใบกำกับภาษี / ใบเสร็จ (โปรแกรมเดิม) */
SELECT Src = CAST('RV' AS VARCHAR(6)), DocNo = CONVERT(NVARCHAR(40), t.ReceiptNo), D = t.ReceiptDate, Party = CONVERT(NVARCHAR(250), t.CustomerName),
       l.MapKey, ExpCode = CONVERT(NVARCHAR(15), NULL), l.Dr, l.Cr
FROM dbo.v_CL_TaxInvoice t
CROSS APPLY (SELECT Biz = CASE WHEN t.Subject LIKE N'%Product%' THEN 'REV_PRD' WHEN t.Subject LIKE N'%Train%' THEN 'REV_TRN' ELSE 'REV_CAL' END,
                    Net = ISNULL(t.Net, 0), Vat = ISNULL(t.Vat, 0), Wht = ISNULL(t.Wht, 0)) m
CROSS APPLY (VALUES ('BANK', m.Net + m.Vat - m.Wht, 0), ('WHT_REC', m.Wht, 0), (m.Biz, 0, m.Net), ('VAT_OUT', 0, m.Vat)) l (MapKey, Dr, Cr)
WHERE t.IsCancelled = 0
UNION ALL
SELECT 'RVN', r.RvNo, r.RvDate, i.CustomerName, l.MapKey, NULL, l.Dr, l.Cr
FROM dbo.Ac_Rv r JOIN dbo.Ac_Inv i ON i.InvId = r.InvId
CROSS APPLY (SELECT Biz = CASE WHEN i.Subject LIKE N'%Product%' THEN 'REV_PRD' WHEN i.Subject LIKE N'%Train%' THEN 'REV_TRN' ELSE 'REV_CAL' END) m
CROSS APPLY (VALUES ('BANK', r.Net + r.Vat - r.Wht, 0), ('WHT_REC', r.Wht, 0), (m.Biz, 0, r.Net), ('VAT_OUT', 0, r.Vat)) l (MapKey, Dr, Cr)
WHERE r.Status = 'O'
UNION ALL
/* ใบลดหนี้ที่อ้างใบกำกับ : ลดรายได้และภาษีขาย ตั้งเป็นยอดคืน / หักลูกหนี้ */
SELECT 'CN', c.CreditNo, c.CreditDate, c.CustomerName, l.MapKey, NULL, l.Dr, l.Cr
FROM dbo.v_CL_CreditNote c
CROSS APPLY (SELECT Biz = CASE WHEN c.Subject LIKE N'%Product%' THEN 'REV_PRD' WHEN c.Subject LIKE N'%Train%' THEN 'REV_TRN' ELSE 'REV_CAL' END,
                    Diff = ISNULL(c.Diff, 0), Vat = ISNULL(c.Vat, 0)) m
CROSS APPLY (VALUES (m.Biz, m.Diff, 0), ('VAT_OUT', m.Vat, 0), ('AR', 0, m.Diff + m.Vat)) l (MapKey, Dr, Cr)
WHERE c.RefKind = 'RV'
UNION ALL
SELECT 'CTN', c.CtNo, c.CtDate, c.CustomerName, l.MapKey, NULL, l.Dr, l.Cr
FROM dbo.Ac_Ct c
CROSS APPLY (SELECT Biz = CASE WHEN c.Subject LIKE N'%Product%' THEN 'REV_PRD' WHEN c.Subject LIKE N'%Train%' THEN 'REV_TRN' ELSE 'REV_CAL' END) m
CROSS APPLY (VALUES (m.Biz, c.Diff, 0), ('VAT_OUT', c.Vat, 0), ('AR', 0, c.Diff + c.Vat)) l (MapKey, Dr, Cr)
WHERE c.Status = 'O' AND c.RefKind = 'RV'
UNION ALL
/* ตั้งเจ้าหนี้ (โปรแกรมเดิม ไม่รวมใบที่มาจากใบสั่งซื้อของจัดซื้อ) และการจ่าย */
SELECT 'AP', a.APNo, a.APDate, a.SuppName, l.MapKey, l.ExpCode, l.Dr, l.Cr
FROM dbo.v_CL_Payable a
CROSS APPLY (SELECT Net = ISNULL(a.Total, 0) - ISNULL(a.Discount, 0), Vat = ISNULL(a.Vat, 0)) m
CROSS APPLY (VALUES ('EXP', CONVERT(NVARCHAR(15), LTRIM(RTRIM(a.ExpCode))), m.Net, 0), ('VAT_IN', NULL, m.Vat, 0), ('AP', NULL, 0, m.Net + m.Vat)) l (MapKey, ExpCode, Dr, Cr)
WHERE NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrder h WHERE a.PONo IS NOT NULL AND h.VendorPONo = a.PONo)
UNION ALL
SELECT 'APPAY', ISNULL(a.PaymentNo, a.APNo), a.PaidDate, a.SuppName, l.MapKey, NULL, l.Dr, l.Cr
FROM dbo.v_CL_Payable a
CROSS APPLY (SELECT Due = ISNULL(a.Total, 0) - ISNULL(a.Discount, 0) + ISNULL(a.Vat, 0), Wht = ISNULL(a.Wht, 0)) m
CROSS APPLY (VALUES ('AP', m.Due, 0), ('BANK', 0, m.Due - m.Wht), ('WHT_PAY', 0, m.Wht)) l (MapKey, Dr, Cr)
WHERE a.IsPaid = 1 AND a.PaidDate IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrder h WHERE a.PONo IS NOT NULL AND h.VendorPONo = a.PONo)
UNION ALL
SELECT 'APN', a.ApNo, a.ApDate, a.SupplierName, l.MapKey, l.ExpCode, l.Dr, l.Cr
FROM dbo.Ac_Ap a
CROSS APPLY (VALUES ('EXP', CONVERT(NVARCHAR(15), a.ExpCode), a.Net, 0), ('VAT_IN', NULL, a.Vat, 0), ('AP', NULL, 0, a.Net + a.Vat)) l (MapKey, ExpCode, Dr, Cr)
WHERE a.Status = 'O'
UNION ALL
SELECT 'PMN', p.PmNo, p.PayDate, p.SupplierName, l.MapKey, NULL, l.Dr, l.Cr
FROM dbo.Ac_Pm p
CROSS APPLY (SELECT Due = SUM(a.Net + a.Vat), Wht = SUM(a.Wht) FROM dbo.Ac_PmLine pl JOIN dbo.Ac_Ap a ON a.ApId = pl.ApId WHERE pl.PmId = p.PmId) m
CROSS APPLY (VALUES ('AP', m.Due, 0), ('BANK', 0, m.Due - m.Wht), ('WHT_PAY', 0, m.Wht)) l (MapKey, Dr, Cr)
WHERE p.Status = 'O' AND m.Due IS NOT NULL
UNION ALL
/* ค่าใช้จ่ายจ่ายทันที : EI / EE เดิม และสมุดรายจ่ายที่อนุมัติแล้ว */
SELECT 'EXPCL', e.ExpNo, e.ExpDate, e.Payee, l.MapKey, l.ExpCode, l.Dr, l.Cr
FROM dbo.v_CL_Expense e
CROSS APPLY (SELECT Net = ISNULL(e.Net, 0), Vat = ISNULL(e.Vat, 0)) m
CROSS APPLY (VALUES ('EXP', CONVERT(NVARCHAR(15), LTRIM(RTRIM(e.ExpCode))), m.Net, 0), ('VAT_IN', NULL, m.Vat, 0), ('BANK', NULL, 0, m.Net + m.Vat)) l (MapKey, ExpCode, Dr, Cr)
UNION ALL
SELECT 'EXP', ISNULL(e.DocNo, N'EXP-' + CONVERT(NVARCHAR(10), e.ExpenseId)), e.ExpenseDate, e.Payee, l.MapKey, l.ExpCode, l.Dr, l.Cr
FROM dbo.Ac_Expense e
CROSS APPLY (VALUES ('EXP', CONVERT(NVARCHAR(15), e.ExpCode), e.Amount - e.VatAmt, 0), ('VAT_IN', NULL, e.VatAmt, 0), ('BANK', NULL, 0, e.Amount)) l (MapKey, ExpCode, Dr, Cr)
WHERE e.IsActive = 1 AND e.Status = 'A'
UNION ALL
/* ใบรับของจากใบสั่งซื้อ (ไม่มีใน tblPayable) และการจ่าย */
SELECT 'PO', ISNULL(r.DocNo, CONVERT(NVARCHAR(40), r.VendorPONo)), r.ReceiptDate, s.SupplierName, l.MapKey, NULL, l.Dr, l.Cr
FROM dbo.Pd_PoReceipt r
JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
LEFT JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode
CROSS APPLY (SELECT Goods = ISNULL(r.GoodsThb, 0), Vat = ISNULL(r.VatAmt, 0)) m
CROSS APPLY (VALUES ('INV', m.Goods, 0), ('VAT_IN', m.Vat, 0), ('AP', 0, m.Goods + m.Vat)) l (MapKey, Dr, Cr)
WHERE r.Status = 'OK' AND NOT EXISTS (SELECT 1 FROM dbo.tblPayable a WHERE LTRIM(RTRIM(a.PoNo)) = r.VendorPONo)
UNION ALL
SELECT 'POPAY', ISNULL(r.DocNo, CONVERT(NVARCHAR(40), r.VendorPONo)) + N' จ่าย', r.PaidDate, s.SupplierName, l.MapKey, NULL, l.Dr, l.Cr
FROM dbo.Pd_PoReceipt r
JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
LEFT JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode
CROSS APPLY (VALUES ('AP', r.PaidAmt, 0), ('BANK', 0, r.PaidAmt)) l (MapKey, Dr, Cr)
WHERE r.Status = 'OK' AND r.PaidDate IS NOT NULL AND r.PaidAmt > 0
  AND NOT EXISTS (SELECT 1 FROM dbo.tblPayable a WHERE LTRIM(RTRIM(a.PoNo)) = r.VendorPONo)
UNION ALL
/* เงินสดย่อย */
SELECT 'PCV', v.VoucherNo, v.VDate, v.Payee, l.MapKey, l.ExpCode, l.Dr, l.Cr
FROM dbo.Ac_PettyVoucher v
CROSS APPLY (VALUES ('EXP', v.ExpCode, v.Amount - v.VatAmt, 0), ('VAT_IN', NULL, v.VatAmt, 0), ('PETTY', NULL, 0, v.Amount)) l (MapKey, ExpCode, Dr, Cr)
WHERE v.IsVoid = 0
UNION ALL
SELECT 'PCR', N'เบิกชดเชย ' + CONVERT(NVARCHAR(10), p.ReplenishId), p.ReplDate, N'เงินสดย่อย', l.MapKey, NULL, l.Dr, l.Cr
FROM dbo.Ac_PettyReplenish p
CROSS APPLY (VALUES ('PETTY', p.Amount, 0), ('BANK', 0, p.Amount)) l (MapKey, Dr, Cr)
WHERE p.IsVoid = 0
UNION ALL
/* ค่าเสื่อมราคารายเดือน (ลงวันสิ้นเดือน) */
SELECT 'DEP', N'DEP-' + d.AssetCode + N'-' + d.Month, d.MonthEnd, d.AssetName, l.MapKey, NULL, l.Dr, l.Cr
FROM dbo.v_Ac_AssetDep d
CROSS APPLY (VALUES ('DEP_EXP', d.Dep, 0), ('DEP_ACC', 0, d.Dep)) l (MapKey, Dr, Cr);
GO

CREATE OR ALTER VIEW dbo.v_Ac_Journal
AS
SELECT Month = CONVERT(CHAR(7), s.D, 23), s.Src, s.DocNo, s.D, Party = LTRIM(RTRIM(s.Party)), s.MapKey, s.ExpCode,
       AccountCode = COALESCE(em.AccountCode, m.AccountCode), AccountName = a.AccountName, a.AccountType,
       Dr = CAST(s.Dr AS DECIMAL(18,2)), Cr = CAST(s.Cr AS DECIMAL(18,2))
FROM dbo.v_Ac_JournalSrc s
LEFT JOIN dbo.Ac_GLMap m ON m.MapKey = s.MapKey
LEFT JOIN dbo.Ac_GLExpMap em ON s.MapKey = 'EXP' AND em.ExpCode = s.ExpCode
LEFT JOIN dbo.Ac_GLAccount a ON a.AccountCode = COALESCE(em.AccountCode, m.AccountCode)
WHERE s.D IS NOT NULL AND (s.Dr <> 0 OR s.Cr <> 0);
GO
