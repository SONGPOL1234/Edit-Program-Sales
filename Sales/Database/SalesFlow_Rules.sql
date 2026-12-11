/* กฎขั้นที่ 2 ที่นำมาจาก E-R-P Master (sales-quotation, crm) ใช้กับตารางระบบขายที่มีอยู่
     1) อนุมัติหลายระดับตามยอดใบ  คนเดียวอนุมัติได้ระดับเดียว  ยอดหรือกำไรเปลี่ยนหลังอนุมัติต้องขอใหม่
     2) ไฟล์แนบของใบเสนอราคา (PO / ใบขอของลูกค้า) เก็บประวัติผู้อัปโหลด
     4) ทะเบียนความไม่ตรงกันระหว่างใบเสนอราคากับสัญญา (ISO/IEC 17025 ข้อ 7.1) ต้องแก้ก่อนรับงาน
     6) บันทึกการส่งใบรับรองให้ลูกค้า
     7) ไปป์ไลน์ก่อนออกใบเสนอราคา (Lead / Opportunity) และยอดคาดการณ์
   (ข้อ 3 Job Card และข้อ 5 ไทม์ไลน์ลูกค้า อ่านจากตารางเดิม ไม่ต้องมีตารางใหม่)
   ต้องรันหลัง CrmAccount_Rules.sql  รันซ้ำได้
   sqlcmd -S .\SQLEXPRESS -d CalLAB_Test -E -C -I -f 65001 -i SalesFlow_Rules.sql */
SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

/* =====================================================================
   1) อนุมัติหลายระดับ
   ===================================================================== */
IF OBJECT_ID('dbo.Qt_ApprovalLevel') IS NULL
CREATE TABLE dbo.Qt_ApprovalLevel (
    LevelNo    TINYINT       NOT NULL PRIMARY KEY CHECK (LevelNo BETWEEN 1 AND 9),
    MinAmount  DECIMAL(18,2) NOT NULL,          -- ยอดใบตั้งแต่เท่านี้ต้องอนุมัติถึงระดับนี้
    RoleName   NVARCHAR(100) NOT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Qt_ApprovalLevel)
    INSERT dbo.Qt_ApprovalLevel (LevelNo, MinAmount, RoleName) VALUES
        (1, 0,       N'ผู้จัดการฝ่ายขาย'),
        (2, 500000,  N'ผู้อำนวยการ'),
        (3, 1000000, N'กรรมการผู้จัดการ');
GO

IF COL_LENGTH('dbo.Qt_QuoteApproval', 'RequiredLevel') IS NULL
    ALTER TABLE dbo.Qt_QuoteApproval ADD
        RequiredLevel TINYINT       NOT NULL CONSTRAINT DF_Qt_QuoteApproval_Req DEFAULT 1,
        CurrentLevel  TINYINT       NOT NULL CONSTRAINT DF_Qt_QuoteApproval_Cur DEFAULT 1,
        QuoPrice      DECIMAL(18,2) NULL;      -- ยอดใบตอนขออนุมัติ  NULL = คำขอก่อนมีกฎนี้
GO

/* สถานะเพิ่ม CANCELLED : คำขอที่ยอดเปลี่ยนระหว่างรออนุมัติ */
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Qt_QuoteApproval_Status')
BEGIN
    DECLARE @ck SYSNAME, @s NVARCHAR(400);
    SELECT @ck = cc.name FROM sys.check_constraints cc
    JOIN sys.columns c ON c.object_id = cc.parent_object_id AND c.column_id = cc.parent_column_id
    WHERE cc.parent_object_id = OBJECT_ID('dbo.Qt_QuoteApproval') AND c.name = 'Status';
    IF @ck IS NOT NULL
    BEGIN
        SET @s = N'ALTER TABLE dbo.Qt_QuoteApproval DROP CONSTRAINT ' + QUOTENAME(@ck);
        EXEC (@s);
    END;
    ALTER TABLE dbo.Qt_QuoteApproval ADD CONSTRAINT CK_Qt_QuoteApproval_Status
        CHECK (Status IN ('PENDING','APPROVED','REJECTED','CANCELLED'));
END;
GO

IF OBJECT_ID('dbo.Qt_QuoteApprovalStep') IS NULL
CREATE TABLE dbo.Qt_QuoteApprovalStep (
    StepId     INT IDENTITY(1,1) PRIMARY KEY,
    ApprovalId INT           NOT NULL REFERENCES dbo.Qt_QuoteApproval(ApprovalId),
    LevelNo    TINYINT       NOT NULL,
    Decision   VARCHAR(10)   NOT NULL CHECK (Decision IN ('APPROVED','REJECTED')),
    DecidedBy  NVARCHAR(100) NOT NULL,
    Note       NVARCHAR(500) NULL,
    DecidedAt  DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT UQ_Qt_QuoteApprovalStep UNIQUE (ApprovalId, LevelNo),
    CONSTRAINT UQ_Qt_QuoteApprovalStep_By UNIQUE (ApprovalId, DecidedBy)    -- คนเดียวอนุมัติได้ระดับเดียว
);
GO

CREATE OR ALTER FUNCTION dbo.fn_Qt_RequiredLevel (@Amount DECIMAL(18,2))
RETURNS TINYINT
AS
BEGIN
    RETURN ISNULL((SELECT MAX(LevelNo) FROM dbo.Qt_ApprovalLevel WHERE MinAmount <= ISNULL(@Amount, 0)), 1);
END;
GO

/* สถานะอนุมัติที่ใช้ได้จริงของแต่ละใบ (คำขอล่าสุด)
   STALE = เคยอนุมัติ แต่ยอดใบเปลี่ยน ยอดต้องใช้ระดับสูงขึ้น หรือกำไรลดลงหลังอนุมัติ */
CREATE OR ALTER VIEW dbo.v_Qt_ApprovalState
AS
SELECT q.QNNo, a.ApprovalId, a.Status, a.RequiredLevel, a.CurrentLevel,
       ApprovedPrice = a.QuoPrice, ApprovedGP = a.GPPct, CurrentPrice = q.QuoPrice, CurrentGP = m.GPPct,
       State = CAST(CASE
           WHEN a.Status IN ('APPROVED','PENDING') AND a.QuoPrice IS NOT NULL AND (
                    a.QuoPrice <> q.QuoPrice
                 OR dbo.fn_Qt_RequiredLevel(q.QuoPrice) > a.RequiredLevel
                 OR (a.GPPct IS NOT NULL AND m.GPPct IS NOT NULL AND m.GPPct < a.GPPct))
           THEN 'STALE' ELSE a.Status END AS VARCHAR(10))
FROM dbo.Qt_Quotation q
CROSS APPLY (SELECT TOP (1) x.* FROM dbo.Qt_QuoteApproval x WHERE x.QNNo = q.QNNo ORDER BY x.ApprovalId DESC) a
LEFT JOIN dbo.v_Qt_MarginPct m ON m.QNNo = q.QNNo;
GO

/* ขออนุมัติ : ระดับที่ต้องใช้ตามยอดใบ  คำขอเดิมที่ยอดไม่ตรงแล้วถูกยกเลิกให้อัตโนมัติ */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_RequestQuoteApproval
    @QNNo NVARCHAR(30), @Reason NVARCHAR(500) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @price DECIMAL(18,2);
    SELECT @price = QuoPrice FROM dbo.Qt_Quotation WITH (UPDLOCK) WHERE QNNo = @QNNo;
    IF @@ROWCOUNT = 0 THROW 50420, N'ไม่พบใบเสนอราคา', 1;
    DECLARE @state VARCHAR(10) = (SELECT State FROM dbo.v_Qt_ApprovalState WHERE QNNo = @QNNo);
    IF @state = 'PENDING' THROW 50421, N'ใบนี้มีคำขออนุมัติที่ยังไม่ตัดสิน', 1;
    IF @state = 'APPROVED' THROW 50424, N'ใบนี้อนุมัติแล้ว และยอดยังไม่เปลี่ยน', 1;
    UPDATE dbo.Qt_QuoteApproval
       SET Status = 'CANCELLED', DecidedBy = NULLIF(@UserName, N''), DecidedAt = SYSDATETIME(),
           Reason = LEFT(ISNULL(Reason + N' · ', N'') + N'ยกเลิกเพราะยอดใบเปลี่ยน', 500)
     WHERE QNNo = @QNNo AND Status = 'PENDING';
    DECLARE @gp DECIMAL(6,1) = (SELECT GPPct FROM dbo.v_Qt_MarginPct WHERE QNNo = @QNNo);
    INSERT dbo.Qt_QuoteApproval (QNNo, GPPct, MinGPPct, Reason, RequestedBy, RequiredLevel, CurrentLevel, QuoPrice)
    VALUES (@QNNo, @gp, 30, NULLIF(@Reason, N''), NULLIF(@UserName, N''), dbo.fn_Qt_RequiredLevel(@price), 1, ISNULL(@price, 0));
    COMMIT;
    SELECT ApprovalId, RequiredLevel FROM dbo.Qt_QuoteApproval WHERE ApprovalId = SCOPE_IDENTITY();
END;
GO

/* ตัดสินทีละระดับ  ปฏิเสธระดับใดก็จบคำขอ  ครบทุกระดับจึงอนุมัติ */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_DecideQuoteApproval
    @QNNo NVARCHAR(30), @Decision VARCHAR(10), @UserName NVARCHAR(100) = NULL, @Note NVARCHAR(500) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Decision NOT IN ('APPROVED','REJECTED') THROW 50422, N'ผลการอนุมัติต้องเป็นอนุมัติหรือปฏิเสธ', 1;
    SET @UserName = NULLIF(LTRIM(RTRIM(@UserName)), N'');
    IF @UserName IS NULL THROW 50427, N'กรุณาใส่ชื่อผู้อนุมัติ', 1;
    BEGIN TRAN;
    DECLARE @id INT, @req TINYINT, @cur TINYINT, @price DECIMAL(18,2), @gp DECIMAL(6,1);
    SELECT @id = ApprovalId, @req = RequiredLevel, @cur = CurrentLevel, @price = QuoPrice, @gp = GPPct
    FROM dbo.Qt_QuoteApproval WITH (UPDLOCK, HOLDLOCK) WHERE QNNo = @QNNo AND Status = 'PENDING';
    IF @id IS NULL THROW 50423, N'ไม่มีคำขอที่รออนุมัติ', 1;
    IF (SELECT State FROM dbo.v_Qt_ApprovalState WHERE QNNo = @QNNo) = 'STALE'
        THROW 50426, N'ยอดหรือกำไรของใบเปลี่ยนหลังขออนุมัติ กดขออนุมัติใหม่', 1;
    IF EXISTS (SELECT 1 FROM dbo.Qt_QuoteApprovalStep WHERE ApprovalId = @id AND DecidedBy = @UserName)
        THROW 50425, N'คนเดียวอนุมัติได้ระดับเดียว ระดับถัดไปต้องเป็นผู้อนุมัติคนอื่น', 1;
    INSERT dbo.Qt_QuoteApprovalStep (ApprovalId, LevelNo, Decision, DecidedBy, Note)
    VALUES (@id, @cur, @Decision, @UserName, NULLIF(@Note, N''));
    IF @Decision = 'REJECTED' OR @cur >= @req
        UPDATE dbo.Qt_QuoteApproval SET Status = @Decision, DecidedBy = @UserName, DecidedAt = SYSDATETIME() WHERE ApprovalId = @id;
    ELSE
        UPDATE dbo.Qt_QuoteApproval SET CurrentLevel = @cur + 1 WHERE ApprovalId = @id;
    COMMIT;
    SELECT Status, CurrentLevel, RequiredLevel FROM dbo.Qt_QuoteApproval WHERE ApprovalId = @id;
END;
GO

/* =====================================================================
   2) ไฟล์แนบของใบเสนอราคา : ไฟล์อยู่ในโฟลเดอร์ของ API  ตารางนี้เก็บว่าไฟล์ไหนของใบใคร ใครอัปโหลด
   ===================================================================== */
IF OBJECT_ID('dbo.Qt_QuotationFile') IS NULL
CREATE TABLE dbo.Qt_QuotationFile (
    FileID      INT IDENTITY(1,1) PRIMARY KEY,
    QNNo        NVARCHAR(30)  NOT NULL REFERENCES dbo.Qt_Quotation(QNNo),
    Kind        VARCHAR(4)    NOT NULL CHECK (Kind IN ('PO','CN')),       -- PO = ใบสั่งซื้อ  CN = ใบขอของลูกค้า
    FileName    NVARCHAR(200) NOT NULL,                                  -- ชื่อเดิมที่ผู้ใช้เลือก
    StoredPath  NVARCHAR(400) NOT NULL,                                  -- ที่เก็บ (สัมพัทธ์กับโฟลเดอร์ไฟล์ของ API)
    ContentType VARCHAR(50)   NOT NULL,
    SizeBytes   INT           NOT NULL,
    UploadedBy  NVARCHAR(100) NULL,
    UploadedAt  DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Qt_QuotationFile_QN' AND object_id = OBJECT_ID('dbo.Qt_QuotationFile'))
    CREATE INDEX IX_Qt_QuotationFile_QN ON dbo.Qt_QuotationFile (QNNo, Kind, FileID DESC);
GO

/* บันทึกไฟล์และชื่อไฟล์ล่าสุดลงหัวใบ (POFile / CustomerReqFile) ในคราวเดียว */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_AddFile
    @QNNo NVARCHAR(30), @Kind VARCHAR(4), @FileName NVARCHAR(200), @StoredPath NVARCHAR(400),
    @ContentType VARCHAR(50), @SizeBytes INT, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Kind NOT IN ('PO','CN') THROW 50450, N'ชนิดไฟล์ไม่ถูกต้อง', 1;
    BEGIN TRAN;
    IF NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WITH (UPDLOCK) WHERE QNNo = @QNNo) THROW 50451, N'ไม่พบใบเสนอราคา', 1;
    INSERT dbo.Qt_QuotationFile (QNNo, Kind, FileName, StoredPath, ContentType, SizeBytes, UploadedBy)
    VALUES (@QNNo, @Kind, @FileName, @StoredPath, @ContentType, @SizeBytes, NULLIF(@UserName, N''));
    DECLARE @id INT = SCOPE_IDENTITY();
    IF @Kind = 'PO' UPDATE dbo.Qt_Quotation SET POFile = @FileName WHERE QNNo = @QNNo;
    ELSE UPDATE dbo.Qt_Quotation SET CustomerReqFile = @FileName WHERE QNNo = @QNNo;
    COMMIT;
    SELECT FileID = @id;
END;
GO

/* =====================================================================
   4) ความไม่ตรงกันระหว่างใบเสนอราคากับสัญญา / PO
   ===================================================================== */
IF OBJECT_ID('dbo.Qt_Discrepancy') IS NULL
CREATE TABLE dbo.Qt_Discrepancy (
    DiscrepancyID  INT IDENTITY(1,1) PRIMARY KEY,
    QNNo           NVARCHAR(30)  NOT NULL REFERENCES dbo.Qt_Quotation(QNNo),
    FoundDate      DATE          NOT NULL,
    Details        NVARCHAR(1000) NOT NULL,         -- ต่างกันอย่างไร (จุดสอบ ราคา ระยะเวลา ขอบข่าย ...)
    ContractRef    NVARCHAR(50)  NULL,              -- เลข PO / สัญญา ที่ไม่ตรง
    ContactChannel VARCHAR(10)   NULL CHECK (ContactChannel IN ('PHONE','EMAIL','LINE','VISIT','OTHER')),
    ContactDate    DATE          NULL,
    ContactSummary NVARCHAR(1000) NULL,             -- คุยกับลูกค้าว่าอะไร
    Resolution     NVARCHAR(1000) NULL,             -- ตกลงกันอย่างไร
    Status         VARCHAR(10)   NOT NULL DEFAULT 'OPEN' CHECK (Status IN ('OPEN','RESOLVED','CANCELLED')),
    CreatedBy      NVARCHAR(100) NULL,
    CreatedAt      DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME(),
    ClosedBy       NVARCHAR(100) NULL,
    ClosedAt       DATETIME2(0)  NULL,
    CONSTRAINT CK_Qt_Discrepancy_Close CHECK (Status = 'OPEN' OR (Resolution IS NOT NULL AND ClosedAt IS NOT NULL)),
    CONSTRAINT CK_Qt_Discrepancy_Resolved CHECK (Status <> 'RESOLVED' OR (ContactChannel IS NOT NULL AND ContactDate IS NOT NULL))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Qt_Discrepancy_QN' AND object_id = OBJECT_ID('dbo.Qt_Discrepancy'))
    CREATE INDEX IX_Qt_Discrepancy_QN ON dbo.Qt_Discrepancy (QNNo, Status);
GO

/* เพิ่มหรือแก้ (แก้ได้เฉพาะเรื่องที่ยังเปิด) */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_SaveDiscrepancy
    @DiscrepancyID INT = NULL, @QNNo NVARCHAR(30), @FoundDate DATE, @Details NVARCHAR(1000),
    @ContractRef NVARCHAR(50) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @QNNo) THROW 50460, N'ไม่พบใบเสนอราคา', 1;
    IF NULLIF(LTRIM(RTRIM(@Details)), N'') IS NULL THROW 50461, N'กรุณาระบุว่าไม่ตรงกันอย่างไร', 1;
    IF @FoundDate IS NULL THROW 50462, N'กรุณาใส่วันที่พบ', 1;
    IF @DiscrepancyID IS NULL
    BEGIN
        INSERT dbo.Qt_Discrepancy (QNNo, FoundDate, Details, ContractRef, CreatedBy)
        VALUES (@QNNo, @FoundDate, @Details, NULLIF(@ContractRef, N''), NULLIF(@UserName, N''));
        SELECT DiscrepancyID = SCOPE_IDENTITY();
        RETURN;
    END;
    UPDATE dbo.Qt_Discrepancy SET FoundDate = @FoundDate, Details = @Details, ContractRef = NULLIF(@ContractRef, N'')
    WHERE DiscrepancyID = @DiscrepancyID AND QNNo = @QNNo AND Status = 'OPEN';
    IF @@ROWCOUNT = 0 THROW 50463, N'แก้ได้เฉพาะเรื่องที่ยังเปิดของใบนี้', 1;
    SELECT DiscrepancyID = @DiscrepancyID;
END;
GO

/* ปิดเรื่อง : RESOLVED ต้องมีการติดต่อลูกค้าและข้อตกลง  CANCELLED ต้องมีเหตุผล (เก็บใน Resolution) */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_CloseDiscrepancy
    @DiscrepancyID INT, @Status VARCHAR(10), @Resolution NVARCHAR(1000),
    @ContactChannel VARCHAR(10) = NULL, @ContactDate DATE = NULL, @ContactSummary NVARCHAR(1000) = NULL,
    @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF @Status NOT IN ('RESOLVED','CANCELLED') THROW 50464, N'ปิดเรื่องได้เป็นแก้แล้วหรือยกเลิก', 1;
    IF NULLIF(LTRIM(RTRIM(@Resolution)), N'') IS NULL
        THROW 50465, N'กรุณาระบุข้อตกลงกับลูกค้า หรือเหตุผลที่ยกเลิก', 1;
    IF @Status = 'RESOLVED' AND (@ContactChannel IS NULL OR @ContactDate IS NULL)
        THROW 50466, N'แก้แล้วต้องระบุช่องทางและวันที่ที่ตกลงกับลูกค้า', 1;
    UPDATE dbo.Qt_Discrepancy
       SET Status = @Status, Resolution = @Resolution, ContactChannel = @ContactChannel, ContactDate = @ContactDate,
           ContactSummary = NULLIF(@ContactSummary, N''), ClosedBy = NULLIF(@UserName, N''), ClosedAt = SYSDATETIME()
     WHERE DiscrepancyID = @DiscrepancyID AND Status = 'OPEN';
    IF @@ROWCOUNT = 0 THROW 50467, N'ไม่พบเรื่องที่ยังเปิด', 1;
END;
GO

/* =====================================================================
   6) การส่งใบรับรองให้ลูกค้า
   ===================================================================== */
IF OBJECT_ID('dbo.St_CertDelivery') IS NULL
CREATE TABLE dbo.St_CertDelivery (
    DeliveryID  INT IDENTITY(1,1) PRIMARY KEY,
    CalID       NVARCHAR(50)  NOT NULL,
    ReceiveNo   NVARCHAR(30)  NOT NULL,
    CertNo      NVARCHAR(30)  NOT NULL,          -- เลขใบรับรอง ณ วันที่ส่ง
    CustomerID  NVARCHAR(20)  NULL,
    SentDate    DATE          NOT NULL,
    Channel     VARCHAR(10)   NOT NULL CHECK (Channel IN ('EMAIL','POST','HAND','MESSENGER','PORTAL','OTHER')),
    Recipient   NVARCHAR(150) NULL,              -- ผู้รับ / อีเมลที่ส่ง
    TrackingNo  NVARCHAR(50)  NULL,              -- เลขพัสดุ
    Note        NVARCHAR(500) NULL,
    IsVoid      BIT           NOT NULL DEFAULT 0,
    VoidReason  NVARCHAR(300) NULL,
    CreatedBy   NVARCHAR(100) NULL,
    CreatedAt   DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT CK_St_CertDelivery_Void CHECK (IsVoid = 0 OR VoidReason IS NOT NULL)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_St_CertDelivery_Item' AND object_id = OBJECT_ID('dbo.St_CertDelivery'))
    CREATE INDEX IX_St_CertDelivery_Item ON dbo.St_CertDelivery (CalID, ReceiveNo) INCLUDE (SentDate, IsVoid);
GO

/* @Items = [{"calid":"..","rn":".."}]  ส่งได้เฉพาะเครื่องที่ออกใบรับรองแล้ว  ส่งซ้ำได้ (เช่น ลูกค้าขอสำเนา) */
CREATE OR ALTER PROCEDURE dbo.sp_St_AddCertDelivery
    @Items NVARCHAR(MAX), @SentDate DATE, @Channel VARCHAR(10), @Recipient NVARCHAR(150) = NULL,
    @TrackingNo NVARCHAR(50) = NULL, @Note NVARCHAR(500) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF ISJSON(@Items) <> 1 THROW 50470, N'รายการเครื่องไม่ถูกต้อง', 1;
    IF @SentDate IS NULL THROW 50471, N'กรุณาใส่วันที่ส่ง', 1;
    IF @SentDate > CAST(GETDATE() AS DATE) THROW 50472, N'วันที่ส่งต้องไม่เกินวันนี้', 1;
    DECLARE @it TABLE (CalID NVARCHAR(50), ReceiveNo NVARCHAR(30), PRIMARY KEY (CalID, ReceiveNo));
    INSERT @it SELECT DISTINCT j.calid, j.rn FROM OPENJSON(@Items) WITH (calid NVARCHAR(50) '$.calid', rn NVARCHAR(30) '$.rn') j
    WHERE NULLIF(j.calid, N'') IS NOT NULL AND NULLIF(j.rn, N'') IS NOT NULL;
    IF NOT EXISTS (SELECT 1 FROM @it) THROW 50470, N'ไม่ได้เลือกเครื่อง', 1;
    IF EXISTS (SELECT 1 FROM @it i WHERE NOT EXISTS (SELECT 1 FROM dbo.St_ItemTrack t WHERE t.CalID = i.CalID AND t.ReceiveNo = i.ReceiveNo))
        THROW 50473, N'ไม่พบเครื่องบางรายการ', 1;
    IF EXISTS (SELECT 1 FROM @it i JOIN dbo.St_ItemTrack t ON t.CalID = i.CalID AND t.ReceiveNo = i.ReceiveNo WHERE NULLIF(t.CertNo, N'') IS NULL)
        THROW 50474, N'มีเครื่องที่ยังไม่ออกใบรับรอง ส่งไม่ได้', 1;
    IF EXISTS (SELECT 1 FROM @it i JOIN dbo.St_ItemTrack t ON t.CalID = i.CalID AND t.ReceiveNo = i.ReceiveNo WHERE t.CertDate > @SentDate)
        THROW 50475, N'วันที่ส่งต้องไม่ก่อนวันที่ออกใบรับรอง', 1;
    INSERT dbo.St_CertDelivery (CalID, ReceiveNo, CertNo, CustomerID, SentDate, Channel, Recipient, TrackingNo, Note, CreatedBy)
    SELECT t.CalID, t.ReceiveNo, t.CertNo, t.CustomerID, @SentDate, @Channel, NULLIF(@Recipient, N''), NULLIF(@TrackingNo, N''),
           NULLIF(@Note, N''), NULLIF(@UserName, N'')
    FROM @it i JOIN dbo.St_ItemTrack t ON t.CalID = i.CalID AND t.ReceiveNo = i.ReceiveNo;
    SELECT Added = @@ROWCOUNT;
END;
GO

/* =====================================================================
   7) ไปป์ไลน์ : โอกาสขายก่อนมีใบเสนอราคา
   ===================================================================== */
IF OBJECT_ID('dbo.Crm_OppStage') IS NULL
CREATE TABLE dbo.Crm_OppStage (
    Stage       VARCHAR(10)  NOT NULL PRIMARY KEY,
    StageText   NVARCHAR(50) NOT NULL,
    SortNo      TINYINT      NOT NULL,
    DefaultProb TINYINT      NOT NULL CHECK (DefaultProb BETWEEN 0 AND 100),
    IsClosed    BIT          NOT NULL DEFAULT 0
);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Crm_OppStage)
    INSERT dbo.Crm_OppStage (Stage, StageText, SortNo, DefaultProb, IsClosed) VALUES
        ('LEAD',      N'ผู้สนใจ',         1, 10,  0),
        ('QUALIFIED', N'คัดกรองแล้ว',     2, 25,  0),
        ('QUOTED',    N'ออกใบเสนอราคาแล้ว', 3, 50,  0),
        ('NEGOTIATE', N'ต่อรอง',          4, 75,  0),
        ('WON',       N'ได้งาน',          5, 100, 1),
        ('LOST',      N'ไม่ได้งาน',        6, 0,   1);
GO

IF OBJECT_ID('dbo.Crm_Opportunity') IS NULL
CREATE TABLE dbo.Crm_Opportunity (
    OppID          INT IDENTITY(1,1) PRIMARY KEY,
    Title          NVARCHAR(200) NOT NULL,
    CustomerID     NVARCHAR(20)  NULL,                -- ลูกค้าในทะเบียน
    ProspectName   NVARCHAR(255) NULL,                -- ยังไม่เป็นลูกค้า
    ContactName    NVARCHAR(150) NULL,
    ContactTel     NVARCHAR(50)  NULL,
    Source         VARCHAR(12)   NOT NULL DEFAULT 'OTHER'
                   CHECK (Source IN ('REFERRAL','WEB','PHONE','EMAIL','EXHIBITION','RECALL','EXISTING','AGENT','OTHER')),
    ServiceType    NVARCHAR(30)  NOT NULL DEFAULT N'Calibration',
    Stage          VARCHAR(10)   NOT NULL DEFAULT 'LEAD' REFERENCES dbo.Crm_OppStage(Stage),
    ExpectedValue  DECIMAL(18,2) NOT NULL DEFAULT 0 CHECK (ExpectedValue >= 0),
    Probability    TINYINT       NOT NULL DEFAULT 10 CHECK (Probability BETWEEN 0 AND 100),
    ExpectedClose  DATE          NULL,
    Owner          NVARCHAR(100) NULL,                -- Sale ผู้ดูแล
    QNNo           NVARCHAR(30)  NULL REFERENCES dbo.Qt_Quotation(QNNo),
    LostReasonCode VARCHAR(20)   NULL REFERENCES dbo.Rc_CancelReason(ReasonCode),
    Note           NVARCHAR(1000) NULL,
    CreatedBy      NVARCHAR(100) NULL,
    CreatedAt      DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME(),
    UpdatedBy      NVARCHAR(100) NULL,
    UpdatedAt      DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME(),
    ClosedAt       DATETIME2(0)  NULL,
    CONSTRAINT CK_Crm_Opp_Party CHECK (CustomerID IS NOT NULL OR ProspectName IS NOT NULL),
    CONSTRAINT CK_Crm_Opp_Lost CHECK (Stage <> 'LOST' OR LostReasonCode IS NOT NULL),
    CONSTRAINT CK_Crm_Opp_Quoted CHECK (Stage IN ('LEAD','QUALIFIED','LOST') OR QNNo IS NOT NULL)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Crm_Opportunity_Stage' AND object_id = OBJECT_ID('dbo.Crm_Opportunity'))
    CREATE INDEX IX_Crm_Opportunity_Stage ON dbo.Crm_Opportunity (Stage, ExpectedClose);
GO

IF OBJECT_ID('dbo.Crm_OppHist') IS NULL
CREATE TABLE dbo.Crm_OppHist (
    HistID    INT IDENTITY(1,1) PRIMARY KEY,
    OppID     INT           NOT NULL REFERENCES dbo.Crm_Opportunity(OppID),
    FromStage VARCHAR(10)   NULL,
    ToStage   VARCHAR(10)   NOT NULL,
    Note      NVARCHAR(500) NULL,
    ChangedBy NVARCHAR(100) NULL,
    ChangedAt DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME()
);
GO

/* สถานะของใบที่ผูก : ระบบไม่ย้ายขั้นเอง แต่บอกว่าใบได้งานหรือไม่ได้งานแล้ว */
CREATE OR ALTER VIEW dbo.v_Crm_Pipeline
AS
SELECT o.*, s.StageText, s.SortNo, s.IsClosed,
       Party = COALESCE(p.AccountName, o.ProspectName, o.CustomerID),
       Weighted = CAST(o.ExpectedValue * o.Probability / 100.0 AS DECIMAL(18,2)),
       q.QStatus, QuoPrice = q.QuoPrice,
       Hint = CAST(CASE
           WHEN s.IsClosed = 1 THEN NULL
           WHEN q.QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN 'WON'
           WHEN q.QStatus IN ('LOST','CANCELLED') THEN 'LOST'
           WHEN o.ExpectedClose < CAST(GETDATE() AS DATE) THEN 'OVERDUE' END AS VARCHAR(10))
FROM dbo.Crm_Opportunity o
JOIN dbo.Crm_OppStage s ON s.Stage = o.Stage
LEFT JOIN dbo.Qt_Quotation q ON q.QNNo = o.QNNo
LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = o.CustomerID;
GO

/* @Json : title, cid, prospect, contact, tel, source, service, value, prob, close, owner, qn, note
   เพิ่ม (@OppID ว่าง) หรือแก้ข้อมูล  ไม่เปลี่ยนขั้น (ใช้ sp_Crm_SetOppStage)  ดีลที่ปิดแล้วแก้ไม่ได้ */
CREATE OR ALTER PROCEDURE dbo.sp_Crm_SaveOpportunity
    @OppID INT = NULL, @Json NVARCHAR(MAX), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF ISJSON(@Json) <> 1 THROW 50480, N'ข้อมูลไม่ถูกต้อง', 1;
    DECLARE @title NVARCHAR(200), @cid NVARCHAR(20), @prospect NVARCHAR(255), @contact NVARCHAR(150), @tel NVARCHAR(50),
            @source VARCHAR(12), @service NVARCHAR(30), @value DECIMAL(18,2), @prob INT, @close DATE, @owner NVARCHAR(100),
            @qn NVARCHAR(30), @note NVARCHAR(1000);
    SELECT @title = NULLIF(LTRIM(RTRIM(title)), N''), @cid = NULLIF(cid, N''), @prospect = NULLIF(LTRIM(RTRIM(prospect)), N''),
           @contact = NULLIF(contact, N''), @tel = NULLIF(tel, N''), @source = ISNULL(NULLIF(source, ''), 'OTHER'),
           @service = ISNULL(NULLIF(service, N''), N'Calibration'), @value = ISNULL(value, 0), @prob = prob,
           @close = [close], @owner = NULLIF(owner, N''), @qn = NULLIF(qn, N''), @note = NULLIF(note, N'')
    FROM OPENJSON(@Json) WITH (title NVARCHAR(200), cid NVARCHAR(20), prospect NVARCHAR(255), contact NVARCHAR(150), tel NVARCHAR(50),
         source VARCHAR(12), service NVARCHAR(30), value DECIMAL(18,2), prob INT, [close] DATE, owner NVARCHAR(100),
         qn NVARCHAR(30), note NVARCHAR(1000));
    IF @title IS NULL THROW 50481, N'กรุณาใส่ชื่อโอกาสขาย', 1;
    IF @cid IS NULL AND @prospect IS NULL THROW 50482, N'กรุณาเลือกลูกค้า หรือใส่ชื่อผู้สนใจ', 1;
    IF @cid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Cus_Party WHERE CustomerNo = @cid)
        AND NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE CustomerID = @cid)
        THROW 50483, N'ไม่พบรหัสลูกค้า', 1;
    IF @qn IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @qn) THROW 50484, N'ไม่พบใบเสนอราคาที่ผูก', 1;
    IF @prob IS NOT NULL AND (@prob < 0 OR @prob > 100) THROW 50485, N'โอกาสได้งานต้องอยู่ระหว่าง 0 ถึง 100', 1;
    IF @value < 0 THROW 50486, N'มูลค่าต้องไม่ติดลบ', 1;
    BEGIN TRAN;
    IF @OppID IS NULL
    BEGIN
        INSERT dbo.Crm_Opportunity (Title, CustomerID, ProspectName, ContactName, ContactTel, Source, ServiceType, Stage,
               ExpectedValue, Probability, ExpectedClose, Owner, QNNo, Note, CreatedBy, UpdatedBy)
        VALUES (@title, @cid, @prospect, @contact, @tel, @source, @service, 'LEAD', @value,
                ISNULL(@prob, (SELECT DefaultProb FROM dbo.Crm_OppStage WHERE Stage = 'LEAD')), @close, @owner, @qn, @note,
                NULLIF(@UserName, N''), NULLIF(@UserName, N''));
        SET @OppID = SCOPE_IDENTITY();
        INSERT dbo.Crm_OppHist (OppID, FromStage, ToStage, Note, ChangedBy) VALUES (@OppID, NULL, 'LEAD', N'สร้าง', NULLIF(@UserName, N''));
    END
    ELSE
    BEGIN
        DECLARE @stage VARCHAR(10);
        SELECT @stage = Stage FROM dbo.Crm_Opportunity WITH (UPDLOCK) WHERE OppID = @OppID;
        IF @stage IS NULL THROW 50487, N'ไม่พบโอกาสขาย', 1;
        IF @stage IN ('WON','LOST') THROW 50488, N'ดีลที่ปิดแล้วแก้ไม่ได้', 1;
        IF @qn IS NULL AND @stage IN ('QUOTED','NEGOTIATE') THROW 50489, N'ขั้นนี้ต้องผูกใบเสนอราคา', 1;
        UPDATE dbo.Crm_Opportunity
           SET Title = @title, CustomerID = @cid, ProspectName = @prospect, ContactName = @contact, ContactTel = @tel,
               Source = @source, ServiceType = @service, ExpectedValue = @value, Probability = ISNULL(@prob, Probability),
               ExpectedClose = @close, Owner = @owner, QNNo = @qn, Note = @note,
               UpdatedBy = NULLIF(@UserName, N''), UpdatedAt = SYSDATETIME()
         WHERE OppID = @OppID;
    END;
    COMMIT;
    SELECT OppID = @OppID;
END;
GO

/* ย้ายขั้น : QUOTED/NEGOTIATE ต้องมีใบ  WON ต้องเป็นใบที่ได้ PO แล้ว  LOST ต้องมีเหตุผล  ปิดแล้วย้ายไม่ได้ */
CREATE OR ALTER PROCEDURE dbo.sp_Crm_SetOppStage
    @OppID INT, @Stage VARCHAR(10), @QNNo NVARCHAR(30) = NULL, @LostReasonCode VARCHAR(20) = NULL,
    @Note NVARCHAR(500) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NOT EXISTS (SELECT 1 FROM dbo.Crm_OppStage WHERE Stage = @Stage) THROW 50490, N'ขั้นไม่ถูกต้อง', 1;
    BEGIN TRAN;
    DECLARE @from VARCHAR(10), @qn NVARCHAR(30);
    SELECT @from = Stage, @qn = COALESCE(NULLIF(@QNNo, N''), QNNo) FROM dbo.Crm_Opportunity WITH (UPDLOCK) WHERE OppID = @OppID;
    IF @from IS NULL THROW 50487, N'ไม่พบโอกาสขาย', 1;
    IF @from IN ('WON','LOST') THROW 50488, N'ดีลที่ปิดแล้วแก้ไม่ได้', 1;
    IF @from = @Stage THROW 50491, N'อยู่ขั้นนี้แล้ว', 1;
    IF @qn IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @qn) THROW 50484, N'ไม่พบใบเสนอราคาที่ผูก', 1;
    IF @Stage IN ('QUOTED','NEGOTIATE','WON') AND @qn IS NULL THROW 50489, N'ขั้นนี้ต้องผูกใบเสนอราคา', 1;
    IF @Stage = 'WON' AND NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @qn
                                      AND QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED'))
        THROW 50492, N'ได้งานเมื่อใบเสนอราคาได้ PO แล้ว', 1;
    IF @Stage = 'LOST' AND NOT EXISTS (SELECT 1 FROM dbo.Rc_CancelReason WHERE ReasonCode = @LostReasonCode)
        THROW 50493, N'กรุณาเลือกเหตุผลที่ไม่ได้งาน', 1;
    UPDATE dbo.Crm_Opportunity
       SET Stage = @Stage, QNNo = @qn,
           LostReasonCode = CASE WHEN @Stage = 'LOST' THEN @LostReasonCode END,
           Probability = (SELECT CASE WHEN IsClosed = 1 OR DefaultProb > o.Probability THEN DefaultProb ELSE o.Probability END
                          FROM dbo.Crm_OppStage WHERE Stage = @Stage),
           ClosedAt = CASE WHEN @Stage IN ('WON','LOST') THEN SYSDATETIME() END,
           UpdatedBy = NULLIF(@UserName, N''), UpdatedAt = SYSDATETIME()
      FROM dbo.Crm_Opportunity o
     WHERE o.OppID = @OppID;
    INSERT dbo.Crm_OppHist (OppID, FromStage, ToStage, Note, ChangedBy) VALUES (@OppID, @from, @Stage, NULLIF(@Note, N''), NULLIF(@UserName, N''));
    COMMIT;
END;
GO
