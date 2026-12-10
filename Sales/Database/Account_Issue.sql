/* =====================================================================
   Account_Issue.sql : ขั้น D ออกเอกสารบัญชีจากระบบนี้ ทีละชนิด
   ลำดับติดตั้ง 34 (ต้องมี Finance_Books.sql 27, Account_SalesDocs.sql 32 และ Account_Bridge.sql 33 ก่อน)  รันซ้ำได้
   รันด้วย sqlcmd ต้องใส่ -I -f 65001
   ---------------------------------------------------------------------
   หลัก : ทุกชนิดเริ่มที่ "โปรแกรมเดิมออก" (CALLAB) ระบบนี้อ่านอย่างเดียวเหมือนขั้น A–C
          EI / EE (ค่าใช้จ่าย) และ WH (50 ทวิ) : ย้ายมาออกที่ระบบนี้ แทนโปรแกรมเดิม ใช้เลขชุดเดิมต่อกัน (ขั้นตอนด้านล่าง)
          IV / BL / RV / CT / AP / PM : เปิดให้ระบบนี้ออกคู่กับโปรแกรมเดิมได้ ใช้เลขชุดใหม่ IVN BLN RVN CTN APN PMN (Account_SalesDocs.sql)
            เลขไม่ชน แต่ต้องระวังบันทึกงานเดียวกันสองที่ : งานสอบเทียบที่ผูกเครื่องมือและใบรับยังออกในโปรแกรมเดิม
            ตอนเปิดไม่ตรวจเอกสารของโปรแกรมเดิมหลังวันเริ่ม (LegacyAfter = 0) เพราะออกคู่กันได้
   ลำดับการย้าย 1 ชนิด
     1) เลิกใช้หน้าจอนั้นในโปรแกรมเดิม (ปิดสิทธิ์หรือแจ้งผู้ใช้)
     2) ผู้จัดการตั้ง "ระบบนี้ออก" พร้อมวันเริ่ม (sp_Ac_SetDocIssuer) : ห้ามถ้าโปรแกรมเดิมยังมีเอกสารชนิดนั้นตั้งแต่วันเริ่ม
     3) เลขเอกสารต่อจากเลขสูงสุดของปีนั้น (รวมเลขของโปรแกรมเดิม) รูปแบบเดิม EI0001/26 จึงไม่ชนและเลขไม่กระโดด
   ย้ายกลับได้เมื่อเอกสารที่ระบบนี้ออกถูกยกเลิกหมดแล้ว
   ไม่เขียนตารางเดิมของ CalLAB
     EI / EE : เลขเอกสารบนสมุดรายจ่าย Ac_Expense (มีภาษีซื้อ = EI ไม่มี = EE)  เงินออกและภาษีซื้อนับจาก Ac_Expense อยู่แล้ว
     WH      : Ac_WHCert  รวมกับของเดิมที่ v_Ac_WHTaxAll และทับ v_Ac_WhtMonth (ของ Account_Bridge.sql) ให้นับทั้งสองแหล่ง
   ===================================================================== */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

/* ---------------------------------------------------------------------
   1) ผู้ออกเอกสารแต่ละชนิด
   --------------------------------------------------------------------- */
IF OBJECT_ID('dbo.Ac_DocSeries') IS NULL
CREATE TABLE dbo.Ac_DocSeries (
    Kind      VARCHAR(4)    NOT NULL CONSTRAINT PK_Ac_DocSeries PRIMARY KEY,
    NameTh    NVARCHAR(60)  NOT NULL,
    Issuer    VARCHAR(6)    NOT NULL CONSTRAINT DF_Ac_DocSeries_Issuer DEFAULT 'CALLAB',
    CanMove   BIT           NOT NULL CONSTRAINT DF_Ac_DocSeries_Move DEFAULT 0,
    OnFrom    DATE          NULL,
    Note      NVARCHAR(300) NULL,
    UpdatedBy NVARCHAR(100) NULL,
    UpdatedAt DATETIME2(0)  NOT NULL CONSTRAINT DF_Ac_DocSeries_At DEFAULT SYSDATETIME(),
    CONSTRAINT CK_Ac_DocSeries_Issuer CHECK (Issuer IN ('CALLAB', 'SALES')),
    CONSTRAINT CK_Ac_DocSeries_Move CHECK (Issuer = 'CALLAB' OR (CanMove = 1 AND OnFrom IS NOT NULL))
);
GO
IF OBJECT_ID('dbo.Ac_DocSeriesHist') IS NULL
CREATE TABLE dbo.Ac_DocSeriesHist (
    HistId    INT IDENTITY CONSTRAINT PK_Ac_DocSeriesHist PRIMARY KEY,
    Kind      VARCHAR(4)    NOT NULL,
    OldIssuer VARCHAR(6)    NULL,
    NewIssuer VARCHAR(6)    NOT NULL,
    OnFrom    DATE          NULL,
    Note      NVARCHAR(300) NULL,
    UpdatedBy NVARCHAR(100) NULL,
    UpdatedAt DATETIME2(0)  NOT NULL CONSTRAINT DF_Ac_DocSeriesHist_At DEFAULT SYSDATETIME()
);
GO
MERGE dbo.Ac_DocSeries AS t
USING (VALUES ('IV', N'ใบแจ้งหนี้', 1), ('BL', N'ใบวางบิล', 1), ('RV', N'ใบกำกับภาษี/ใบเสร็จ', 1), ('CT', N'ใบลดหนี้', 1),
              ('AP', N'ตั้งเจ้าหนี้', 1), ('PM', N'ใบสำคัญจ่าย', 1),
              ('EI', N'ค่าใช้จ่ายมี VAT', 1), ('EE', N'ค่าใช้จ่ายไม่มี VAT', 1), ('WH', N'หนังสือรับรองหัก ณ ที่จ่าย', 1)) s (Kind, NameTh, CanMove)
ON t.Kind = s.Kind
WHEN MATCHED THEN UPDATE SET NameTh = s.NameTh, CanMove = s.CanMove
WHEN NOT MATCHED THEN INSERT (Kind, NameTh, CanMove) VALUES (s.Kind, s.NameTh, s.CanMove);
GO

/* ---------------------------------------------------------------------
   2) เอกสารที่ระบบนี้ออก
   --------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Ac_Expense', 'DocNo') IS NULL ALTER TABLE dbo.Ac_Expense ADD DocNo NVARCHAR(12) NULL;
IF COL_LENGTH('dbo.Ac_Expense', 'ExpCode') IS NULL ALTER TABLE dbo.Ac_Expense ADD ExpCode NVARCHAR(15) NULL;
IF COL_LENGTH('dbo.Ac_Expense', 'SupInvoiceNo') IS NULL ALTER TABLE dbo.Ac_Expense ADD SupInvoiceNo NVARCHAR(30) NULL;
IF COL_LENGTH('dbo.Ac_Expense', 'DocBy') IS NULL ALTER TABLE dbo.Ac_Expense ADD DocBy NVARCHAR(100) NULL;
IF COL_LENGTH('dbo.Ac_Expense', 'DocAt') IS NULL ALTER TABLE dbo.Ac_Expense ADD DocAt DATETIME2(0) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Ac_Expense_DocNo' AND object_id = OBJECT_ID('dbo.Ac_Expense'))
    CREATE UNIQUE INDEX UX_Ac_Expense_DocNo ON dbo.Ac_Expense (DocNo) WHERE DocNo IS NOT NULL;
GO

/* 50 ทวิ ที่บริษัทหักผู้รับเงิน  FormNo / PayMode ใช้เลขข้อตามแบบเหมือนของเดิม : (4) ภ.ง.ด.3 (7) ภ.ง.ด.53
   PayMode (1) หัก ณ ที่จ่าย (2) ออกให้ตลอดไป (3) ออกให้ครั้งเดียว (4) อื่น ๆ   ยกเลิกแล้วเลขไม่นำกลับมาใช้ */
IF OBJECT_ID('dbo.Ac_WHCert') IS NULL
CREATE TABLE dbo.Ac_WHCert (
    WHCertId   INT IDENTITY CONSTRAINT PK_Ac_WHCert PRIMARY KEY,
    WHNo       NVARCHAR(12)  NOT NULL CONSTRAINT UX_Ac_WHCert_No UNIQUE,
    WHDate     DATE          NOT NULL,
    PayeeName  NVARCHAR(250) NOT NULL,
    TaxNo      VARCHAR(13)   NOT NULL,
    PayeeAddr  NVARCHAR(400) NULL,
    FormNo     TINYINT       NOT NULL CONSTRAINT CK_Ac_WHCert_Form CHECK (FormNo IN (4, 7)),
    IncomeType NVARCHAR(100) NOT NULL,
    PayMode    TINYINT       NOT NULL CONSTRAINT DF_Ac_WHCert_Mode DEFAULT 1 CONSTRAINT CK_Ac_WHCert_Mode CHECK (PayMode BETWEEN 1 AND 4),
    Base       DECIMAL(18,2) NOT NULL CONSTRAINT CK_Ac_WHCert_Base CHECK (Base > 0),
    Pct        DECIMAL(5,2)  NOT NULL CONSTRAINT CK_Ac_WHCert_Pct CHECK (Pct > 0 AND Pct <= 15),
    Tax        DECIMAL(18,2) NOT NULL,
    SrcKind    VARCHAR(6)    NULL CONSTRAINT CK_Ac_WHCert_Src CHECK (SrcKind IN ('EXP', 'PO')),
    SrcRef     NVARCHAR(30)  NULL,
    Note       NVARCHAR(400) NULL,
    IsVoid     BIT           NOT NULL CONSTRAINT DF_Ac_WHCert_Void DEFAULT 0,
    VoidReason NVARCHAR(300) NULL,
    VoidBy     NVARCHAR(100) NULL,
    VoidAt     DATETIME2(0)  NULL,
    CreatedBy  NVARCHAR(100) NULL,
    CreatedAt  DATETIME2(0)  NOT NULL CONSTRAINT DF_Ac_WHCert_At DEFAULT SYSDATETIME()
);
GO

/* ---------------------------------------------------------------------
   3) เลขเอกสาร : คำนำหน้า + เลขวิ่ง 4 หลัก + "/" + ปี ค.ศ. 2 หลัก (EI0001/26)
      เลขวิ่งต่อจากเลขสูงสุดของปีเดียวกันทั้งในโปรแกรมเดิมและระบบนี้  ต้องเรียกใน transaction ของผู้เรียก (ล็อกแถวชนิดเอกสาร)
   --------------------------------------------------------------------- */
CREATE OR ALTER FUNCTION dbo.fn_Ac_DocRun (@No NVARCHAR(30), @Prefix VARCHAR(4), @YY CHAR(2))
RETURNS INT
AS
BEGIN
    DECLARE @s NVARCHAR(30) = LTRIM(RTRIM(@No)), @run NVARCHAR(30);
    IF @s NOT LIKE @Prefix + N'%/' + @YY RETURN NULL;
    SET @run = SUBSTRING(@s, LEN(@Prefix) + 1, LEN(@s) - LEN(@Prefix) - 3);
    IF @run = N'' OR @run LIKE N'%[^0-9]%' OR LEN(@run) > 9 RETURN NULL;
    RETURN CAST(@run AS INT);
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_NextDocNo @Kind VARCHAR(4), @D DATE, @No NVARCHAR(12) OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    IF @@TRANCOUNT = 0 THROW 50930, N'ออกเลขเอกสารต้องอยู่ใน transaction', 1;
    DECLARE @issuer VARCHAR(6), @from DATE, @yy CHAR(2) = RIGHT(CONVERT(CHAR(4), YEAR(@D)), 2), @max INT = 0;
    SELECT @issuer = Issuer, @from = OnFrom FROM dbo.Ac_DocSeries WITH (UPDLOCK, HOLDLOCK) WHERE Kind = @Kind;
    IF ISNULL(@issuer, 'CALLAB') <> 'SALES'
        THROW 50931, N'เอกสารชนิดนี้ยังออกในโปรแกรมเดิม : ผู้จัดการต้องตั้งให้ระบบนี้ออกก่อน (หน้า ผู้ออกเอกสาร)', 1;
    IF @D < @from THROW 50932, N'วันที่เอกสารอยู่ก่อนวันเริ่มออกจากระบบนี้ : เอกสารช่วงนั้นออกในโปรแกรมเดิม', 1;

    IF @Kind = 'EI'
        SELECT @max = ISNULL(MAX(dbo.fn_Ac_DocRun(IExpID, 'EI', @yy)), 0) FROM dbo.tblIExpenses WHERE IExpID LIKE N'EI%/' + @yy;
    ELSE IF @Kind = 'EE'
        SELECT @max = ISNULL(MAX(dbo.fn_Ac_DocRun(EExpID, 'EE', @yy)), 0) FROM dbo.tblEExpenses WHERE EExpID LIKE N'EE%/' + @yy;
    ELSE IF @Kind = 'WH'
        SELECT @max = ISNULL(MAX(dbo.fn_Ac_DocRun(WHID, 'WH', @yy)), 0) FROM dbo.tblWHTax WHERE WHID LIKE N'WH%/' + @yy;
    ELSE THROW 50933, N'ระบบนี้ออกเอกสารชนิดนี้ไม่ได้', 1;

    IF @Kind IN ('EI', 'EE')
        SELECT @max = CASE WHEN m > @max THEN m ELSE @max END
        FROM (SELECT m = ISNULL(MAX(dbo.fn_Ac_DocRun(DocNo, @Kind, @yy)), 0) FROM dbo.Ac_Expense
              WHERE DocNo LIKE @Kind + N'%/' + @yy) x;
    ELSE
        SELECT @max = CASE WHEN m > @max THEN m ELSE @max END
        FROM (SELECT m = ISNULL(MAX(dbo.fn_Ac_DocRun(WHNo, 'WH', @yy)), 0) FROM dbo.Ac_WHCert
              WHERE WHNo LIKE N'WH%/' + @yy) x;

    SET @No = @Kind + RIGHT(N'000' + CONVERT(NVARCHAR(9), @max + 1), CASE WHEN @max + 1 > 9999 THEN LEN(CONVERT(VARCHAR(9), @max + 1)) ELSE 4 END) + N'/' + @yy;
END;
GO

/* จำนวนเอกสารที่ระบบนี้ออกและยังใช้งาน (ร่างนับด้วย : ร่างมีเลขแล้ว)  EI / EE / WH ใช้เลขชุดเดิมต่อจากโปรแกรมเดิม
   IV BL RV CT AP PM ใช้เลขชุดใหม่ IVN BLN RVN CTN APN PMN (Account_SalesDocs.sql) จึงออกคู่กับโปรแกรมเดิมได้โดยเลขไม่ชน */
CREATE OR ALTER FUNCTION dbo.fn_Ac_DocNewCount (@Kind VARCHAR(4))
RETURNS INT
AS
BEGIN
    RETURN CASE @Kind
        WHEN 'EI' THEN (SELECT COUNT(*) FROM dbo.Ac_Expense WHERE IsActive = 1 AND DocNo LIKE N'EI%')
        WHEN 'EE' THEN (SELECT COUNT(*) FROM dbo.Ac_Expense WHERE IsActive = 1 AND DocNo LIKE N'EE%')
        WHEN 'WH' THEN (SELECT COUNT(*) FROM dbo.Ac_WHCert WHERE IsVoid = 0)
        WHEN 'IV' THEN (SELECT COUNT(*) FROM dbo.Ac_Inv WHERE Status <> 'V')
        WHEN 'BL' THEN (SELECT COUNT(*) FROM dbo.Ac_Bill WHERE Status <> 'V')
        WHEN 'RV' THEN (SELECT COUNT(*) FROM dbo.Ac_Rv WHERE Status <> 'V')
        WHEN 'CT' THEN (SELECT COUNT(*) FROM dbo.Ac_Ct WHERE Status <> 'V')
        WHEN 'AP' THEN (SELECT COUNT(*) FROM dbo.Ac_Ap WHERE Status <> 'V')
        WHEN 'PM' THEN (SELECT COUNT(*) FROM dbo.Ac_Pm WHERE Status <> 'V')
        ELSE 0 END;
END;
GO

/* ตั้งผู้ออกเอกสาร : ผู้จัดการเท่านั้น (เส้นทาง API)
   ไปที่ SALES : ชนิดต้องย้ายได้ ต้องมีวันเริ่ม และโปรแกรมเดิมต้องไม่มีเอกสารชนิดนั้นตั้งแต่วันเริ่ม
   กลับ CALLAB : เอกสารที่ระบบนี้ออกต้องถูกยกเลิกหมดแล้ว */
CREATE OR ALTER PROCEDURE dbo.sp_Ac_SetDocIssuer
    @Kind VARCHAR(4), @Issuer VARCHAR(6), @OnFrom DATE = NULL, @Note NVARCHAR(300) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @old VARCHAR(6), @move BIT, @n INT;
    BEGIN TRAN;
    SELECT @old = Issuer, @move = CanMove FROM dbo.Ac_DocSeries WITH (UPDLOCK, HOLDLOCK) WHERE Kind = @Kind;
    IF @old IS NULL THROW 50934, N'ไม่พบชนิดเอกสาร', 1;
    IF @Issuer NOT IN ('CALLAB', 'SALES') THROW 50935, N'ผู้ออกเอกสารต้องเป็น CALLAB หรือ SALES', 1;
    IF @Issuer = @old THROW 50936, N'ชนิดนี้ตั้งไว้แบบนี้อยู่แล้ว', 1;
    IF NULLIF(LTRIM(@Note), N'') IS NULL THROW 50937, N'กรุณาใส่เหตุผล / เลขที่บันทึกอนุมัติ', 1;
    IF @Issuer = 'SALES'
    BEGIN
        IF @move = 0 THROW 50938, N'เอกสารชนิดนี้ผูกกับงานอื่นในโปรแกรมเดิม ยังย้ายมาออกที่ระบบนี้ไม่ได้', 1;
        IF @OnFrom IS NULL THROW 50939, N'กรุณาระบุวันเริ่มออกจากระบบนี้', 1;
        SELECT @n = CASE @Kind
            WHEN 'EI' THEN (SELECT COUNT(*) FROM dbo.tblIExpenses WHERE Date_exp >= @OnFrom)
            WHEN 'EE' THEN (SELECT COUNT(*) FROM dbo.tblEExpenses WHERE Date_exp >= @OnFrom)
            WHEN 'WH' THEN (SELECT COUNT(*) FROM dbo.tblWHTax WHERE Date_wh >= @OnFrom) END;
        IF @n > 0 THROW 50940, N'โปรแกรมเดิมยังมีเอกสารชนิดนี้ตั้งแต่วันเริ่ม : เลิกใช้หน้าจอนั้นในโปรแกรมเดิม แล้วเลือกวันเริ่มหลังใบสุดท้าย', 1;
    END
    ELSE
    BEGIN
        SET @n = dbo.fn_Ac_DocNewCount(@Kind);
        IF @n > 0 THROW 50941, N'ยังมีเอกสารที่ระบบนี้ออกและใช้งานอยู่ : ยกเลิกก่อนจึงย้ายกลับโปรแกรมเดิมได้', 1;
    END;
    UPDATE dbo.Ac_DocSeries
    SET Issuer = @Issuer, OnFrom = CASE WHEN @Issuer = 'SALES' THEN @OnFrom END, Note = LTRIM(@Note),
        UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE Kind = @Kind;
    INSERT dbo.Ac_DocSeriesHist (Kind, OldIssuer, NewIssuer, OnFrom, Note, UpdatedBy)
    VALUES (@Kind, @old, @Issuer, CASE WHEN @Issuer = 'SALES' THEN @OnFrom END, LTRIM(@Note), @UserName);
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   4) EI / EE : ออกเลขให้รายจ่ายในสมุดที่อนุมัติแล้ว  มีภาษีซื้อ = EI (ต้องมีเลขใบกำกับผู้ขาย) ไม่มี = EE
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Ac_IssueExpenseDoc
    @ExpenseId INT, @ExpCode NVARCHAR(15), @SupInvoiceNo NVARCHAR(30) = NULL, @UserName NVARCHAR(100) = NULL,
    @DocNo NVARCHAR(12) = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @D DATE, @vat DECIMAL(18,2), @st CHAR(1), @old NVARCHAR(12), @kind VARCHAR(4);
    BEGIN TRAN;
    SELECT @D = ExpenseDate, @vat = VatAmt, @st = Status, @old = DocNo
    FROM dbo.Ac_Expense WITH (UPDLOCK, HOLDLOCK) WHERE ExpenseId = @ExpenseId AND IsActive = 1;
    IF @D IS NULL THROW 50942, N'ไม่พบรายจ่าย', 1;
    IF @old IS NOT NULL THROW 50943, N'รายจ่ายนี้ออกเลขเอกสารแล้ว', 1;
    IF @st <> 'A' THROW 50944, N'ออกเลขได้เมื่อรายจ่ายอนุมัติแล้ว', 1;
    EXEC dbo.sp_Ac_AssertOpen @D;
    SET @ExpCode = NULLIF(LTRIM(RTRIM(@ExpCode)), N'');
    IF @ExpCode IS NULL OR NOT EXISTS (SELECT 1 FROM dbo.tblExpData WHERE LTRIM(RTRIM(ExpCode)) = @ExpCode)
        THROW 50945, N'กรุณาเลือกรหัสค่าใช้จ่ายที่มีในผังรหัส', 1;
    SET @kind = CASE WHEN ISNULL(@vat, 0) > 0 THEN 'EI' ELSE 'EE' END;
    SET @SupInvoiceNo = NULLIF(LTRIM(RTRIM(@SupInvoiceNo)), N'');
    IF @kind = 'EI' AND @SupInvoiceNo IS NULL THROW 50946, N'รายจ่ายที่มีภาษีซื้อต้องมีเลขใบกำกับภาษีของผู้ขาย', 1;
    EXEC dbo.sp_Ac_NextDocNo @kind, @D, @DocNo OUTPUT;
    UPDATE dbo.Ac_Expense
    SET DocNo = @DocNo, ExpCode = @ExpCode, SupInvoiceNo = @SupInvoiceNo, DocBy = @UserName, DocAt = SYSDATETIME()
    WHERE ExpenseId = @ExpenseId;
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   5) WH : ออกหนังสือรับรองหัก ณ ที่จ่าย / ยกเลิก
      เลขผู้เสียภาษี 13 หลัก : ขึ้นต้น 0 = นิติบุคคล ยื่น ภ.ง.ด.53 (7)  อื่น = บุคคลธรรมดา ยื่น ภ.ง.ด.3 (4)
      ภาษี = ฐาน x อัตรา ปัดสองตำแหน่ง  ผูกรายจ่าย (EXP) หรือใบสั่งซื้อ (PO) ได้ 1 ฉบับที่ใช้งานต่อรายการ
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Ac_SaveWHCert
    @WHDate DATE, @PayeeName NVARCHAR(250), @TaxNo VARCHAR(20), @PayeeAddr NVARCHAR(400) = NULL,
    @IncomeType NVARCHAR(100), @PayMode TINYINT = 1, @Base DECIMAL(18,2), @Pct DECIMAL(5,2),
    @SrcKind VARCHAR(6) = NULL, @SrcRef NVARCHAR(30) = NULL, @Note NVARCHAR(400) = NULL, @UserName NVARCHAR(100) = NULL,
    @WHCertId INT = NULL OUTPUT, @WHNo NVARCHAR(12) = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @tax VARCHAR(20) = REPLACE(REPLACE(LTRIM(RTRIM(@TaxNo)), '-', ''), ' ', ''), @form TINYINT;
    IF @WHDate IS NULL THROW 50947, N'กรุณาระบุวันที่จ่าย', 1;
    EXEC dbo.sp_Ac_AssertOpen @WHDate;
    IF NULLIF(LTRIM(@PayeeName), N'') IS NULL THROW 50948, N'กรุณาระบุผู้ถูกหักภาษี', 1;
    IF LEN(@tax) <> 13 OR @tax LIKE '%[^0-9]%' THROW 50949, N'เลขผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก', 1;
    IF NULLIF(LTRIM(@IncomeType), N'') IS NULL THROW 50950, N'กรุณาระบุประเภทเงินได้ (เช่น ค่าบริการ ค่าเช่า)', 1;
    IF ISNULL(@PayMode, 0) NOT BETWEEN 1 AND 4 THROW 50951, N'ผู้จ่ายเงินต้องเป็นข้อ 1–4 ตามแบบ', 1;
    IF @Base IS NULL OR @Base <= 0 THROW 50952, N'จำนวนเงินที่จ่ายต้องมากกว่า 0', 1;
    IF @Pct IS NULL OR @Pct <= 0 OR @Pct > 15 THROW 50953, N'อัตราภาษีต้องมากกว่า 0 และไม่เกิน 15%', 1;
    SET @SrcKind = NULLIF(LTRIM(RTRIM(@SrcKind)), '');
    SET @SrcRef = NULLIF(LTRIM(RTRIM(@SrcRef)), N'');
    IF (@SrcKind IS NULL AND @SrcRef IS NOT NULL) OR (@SrcKind IS NOT NULL AND @SrcRef IS NULL) OR ISNULL(@SrcKind, 'EXP') NOT IN ('EXP', 'PO')
        THROW 50954, N'อ้างอิงต้องเป็นรายจ่าย (EXP) หรือใบสั่งซื้อ (PO) พร้อมเลขที่', 1;
    IF @SrcKind = 'EXP' AND NOT EXISTS (SELECT 1 FROM dbo.Ac_Expense WHERE IsActive = 1 AND CONVERT(NVARCHAR(30), ExpenseId) = @SrcRef)
        THROW 50955, N'ไม่พบรายจ่ายที่อ้าง', 1;
    IF @SrcKind = 'PO' AND NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrder WHERE VendorPONo = @SrcRef)
        THROW 50955, N'ไม่พบใบสั่งซื้อที่อ้าง', 1;
    SET @form = CASE WHEN LEFT(@tax, 1) = '0' THEN 7 ELSE 4 END;

    BEGIN TRAN;
    IF @SrcKind IS NOT NULL AND EXISTS (SELECT 1 FROM dbo.Ac_WHCert
                                        WHERE SrcKind = @SrcKind AND SrcRef = @SrcRef AND IsVoid = 0)
        THROW 50956, N'รายการนี้ออกหนังสือรับรองแล้ว : ยกเลิกฉบับเดิมก่อน', 1;
    EXEC dbo.sp_Ac_NextDocNo 'WH', @WHDate, @WHNo OUTPUT;
    INSERT dbo.Ac_WHCert (WHNo, WHDate, PayeeName, TaxNo, PayeeAddr, FormNo, IncomeType, PayMode, Base, Pct, Tax,
                          SrcKind, SrcRef, Note, CreatedBy)
    VALUES (@WHNo, @WHDate, LTRIM(RTRIM(@PayeeName)), @tax, NULLIF(LTRIM(RTRIM(@PayeeAddr)), N''), @form, LTRIM(RTRIM(@IncomeType)),
            @PayMode, @Base, @Pct, ROUND(@Base * @Pct / 100, 2), @SrcKind, @SrcRef, NULLIF(LTRIM(RTRIM(@Note)), N''), @UserName);
    SET @WHCertId = SCOPE_IDENTITY();
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Ac_VoidWHCert @WHCertId INT, @Reason NVARCHAR(300), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @D DATE;
    SELECT @D = WHDate FROM dbo.Ac_WHCert WHERE WHCertId = @WHCertId AND IsVoid = 0;
    IF @D IS NULL THROW 50957, N'ไม่พบหนังสือรับรองที่ยกเลิกได้', 1;
    IF NULLIF(LTRIM(@Reason), N'') IS NULL THROW 50958, N'กรุณาใส่เหตุผลที่ยกเลิก', 1;
    EXEC dbo.sp_Ac_AssertOpen @D;
    UPDATE dbo.Ac_WHCert SET IsVoid = 1, VoidReason = LTRIM(@Reason), VoidBy = @UserName, VoidAt = SYSDATETIME()
    WHERE WHCertId = @WHCertId AND IsVoid = 0;
END;
GO

/* ---------------------------------------------------------------------
   6) วิวรวมของเดิม + ของระบบนี้
   --------------------------------------------------------------------- */
CREATE OR ALTER VIEW dbo.v_Ac_WHTaxAll
AS
SELECT Src = CAST('CALLAB' AS VARCHAR(6)), Id = CAST(NULL AS INT), WHNo, WHDate, BookNo, DocNo, PayeeName = CONVERT(NVARCHAR(250), PayeeName),
       TaxNo = CONVERT(NVARCHAR(25), TaxNo), PayeeAddr = CAST(NULL AS NVARCHAR(400)), IncomeType = CONVERT(NVARCHAR(100), IncomeType),
       FormNo, FormName, PayMode, Base, Pct, Tax, IsVoid = CAST(0 AS BIT), VoidReason = CAST(NULL AS NVARCHAR(300)), CreatedBy = CAST(NULL AS NVARCHAR(100))
FROM dbo.v_CL_WHTax
UNION ALL
SELECT 'SALES', w.WHCertId, w.WHNo, w.WHDate, NULL, CONVERT(NVARCHAR(50), w.SrcRef), w.PayeeName,
       CONVERT(NVARCHAR(25), w.TaxNo), w.PayeeAddr, w.IncomeType,
       CAST(w.FormNo AS INT), CASE w.FormNo WHEN 4 THEN N'ภ.ง.ด.3' WHEN 7 THEN N'ภ.ง.ด.53' END, CAST(w.PayMode AS INT),
       w.Base, CAST(w.Pct AS DECIMAL(9,2)), w.Tax, w.IsVoid, w.VoidReason, w.CreatedBy
FROM dbo.Ac_WHCert w;
GO

/* ทับ v_Ac_WhtMonth ของ Account_Bridge.sql : นับ 50 ทวิ ทั้งของเดิมและที่ระบบนี้ออก (ไม่นับที่ยกเลิก) */
CREATE OR ALTER VIEW dbo.v_Ac_WhtMonth
AS
SELECT Month = CONVERT(CHAR(7), WHDate, 23), FormNo, FormName, n = COUNT(*),
       Base = CAST(SUM(Base) AS DECIMAL(18,2)), Tax = CAST(SUM(Tax) AS DECIMAL(18,2))
FROM dbo.v_Ac_WHTaxAll
WHERE WHDate IS NOT NULL AND IsVoid = 0
GROUP BY CONVERT(CHAR(7), WHDate, 23), FormNo, FormName;
GO

/* สถานะผู้ออกเอกสาร : จำนวนที่ระบบนี้ออก และใบของโปรแกรมเดิมที่ยังเกิดหลังวันเริ่ม (ควรเป็น 0 ถ้าเกิน = ยังมีคนออกในโปรแกรมเดิม เลขจะชน) */
CREATE OR ALTER VIEW dbo.v_Ac_DocSeries
AS
SELECT s.Kind, s.NameTh, s.Issuer, s.CanMove, s.OnFrom, s.Note, s.UpdatedBy, s.UpdatedAt,
       NewN = dbo.fn_Ac_DocNewCount(s.Kind),
       LegacyAfter = CASE WHEN s.Issuer <> 'SALES' THEN 0
                          WHEN s.Kind = 'EI' THEN (SELECT COUNT(*) FROM dbo.tblIExpenses WHERE Date_exp >= s.OnFrom)
                          WHEN s.Kind = 'EE' THEN (SELECT COUNT(*) FROM dbo.tblEExpenses WHERE Date_exp >= s.OnFrom)
                          WHEN s.Kind = 'WH' THEN (SELECT COUNT(*) FROM dbo.tblWHTax WHERE Date_wh >= s.OnFrom) ELSE 0 END
FROM dbo.Ac_DocSeries s;
GO
