/* =====================================================================
   Crm_Edit.sql  (ขั้น 37)  แก้ / ยกเลิกข้อมูล CRM ที่ลงผิด
   1) บันทึกการติดต่อลูกค้า (Crm_Activity) : แก้ได้ เก็บค่าเดิมใน Crm_ActivityHist  ยกเลิกเดิมใช้ VoidAt
   2) ความพึงพอใจ (Kpi_CsatSurvey) : แก้ / ยกเลิก ค่าเดิมเก็บใน Kpi_CsatSurveyHist  แถวที่ยกเลิกย้ายออก (ไม่นับ KPI)
   3) สัญญาบริการ : แก้สัญญาที่ยังใช้งาน
   4) ไปป์ไลน์ : ผู้จัดการเปิดดีลที่ปิดแล้ว  ยกเลิกดีลที่สร้างผิด (ย้ายไป Crm_OppVoid ไม่นับในอัตราปิดงาน)
   5) ค่าคอมนายหน้าที่ยังรออนุมัติ : แก้ได้   ความสัมพันธ์นายหน้า : แก้ช่องทางแจ้ง / หมายเหตุ
   6) บันทึกติดต่อ Recall : แก้ผู้ติดต่อ / ช่องทาง / นัดถัดไป / บันทึก  ยกเลิกได้ถ้าไม่ใช่ผล "ยกเลิก" (ซึ่งเปลี่ยนสถานะงานไปแล้ว)
   ทุกข้อ : ผู้บันทึกเองหรือผู้จัดการ (@IsMgr)  เดือนที่ปิด KPI แล้ว (Kpi_MonthGate.Status = 'C') แก้ไม่ได้
   ไม่แตะตารางของ CalLAB  รหัสข้อผิดพลาด 50380 - 50409
   ต้องติดตั้งหลัง : Sales_KPI.sql, Crm_Activity.sql, Customer_Design.sql, SalesFlow_Rules.sql, CrmAccount_Rules.sql, Recall_System.sql
   ===================================================================== */
SET NOCOUNT ON;
GO

/* เดือนของวันที่นี้ปิดผล KPI แล้วหรือยัง */
CREATE OR ALTER FUNCTION dbo.fn_Kpi_MonthClosed (@D DATE)
RETURNS BIT
AS
BEGIN
    IF @D IS NULL RETURN 0;
    RETURN CASE WHEN EXISTS (SELECT 1 FROM dbo.Kpi_MonthGate WHERE Status = 'C' AND KpiYear = YEAR(@D) AND KpiMonth = MONTH(@D)) THEN 1 ELSE 0 END;
END;
GO

/* ---------------------------------------------------------------------
   1) บันทึกการติดต่อลูกค้า
   --------------------------------------------------------------------- */
IF OBJECT_ID('dbo.Crm_ActivityHist') IS NULL
CREATE TABLE dbo.Crm_ActivityHist (
    HistID     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Crm_ActivityHist PRIMARY KEY,
    ActivityID INT           NOT NULL,
    Action     VARCHAR(4)    NOT NULL CONSTRAINT CK_Crm_ActivityHist_Act CHECK (Action IN ('EDIT', 'VOID')),
    OldJson    NVARCHAR(MAX) NOT NULL,
    Reason     NVARCHAR(300) NULL,
    ChangedBy  NVARCHAR(100) NULL,
    ChangedAt  DATETIME2(0)  NOT NULL CONSTRAINT DF_Crm_ActivityHist_At DEFAULT SYSDATETIME());
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Crm_ActivityHist_Act' AND object_id = OBJECT_ID('dbo.Crm_ActivityHist'))
    CREATE INDEX IX_Crm_ActivityHist_Act ON dbo.Crm_ActivityHist (ActivityID);
GO

/* ใครแก้ / ยกเลิกได้ : ผู้บันทึก (login หรือชื่อ) หรือผู้ที่เห็นทั้งหมด (@CanAll)  เดือนที่ปิด KPI แล้วไม่ได้ */
CREATE OR ALTER PROCEDURE dbo.sp_Crm_ActivityGuard
    @Id INT, @User NVARCHAR(100), @Login NVARCHAR(100) = NULL, @CanAll BIT = 0, @NewDate DATE = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @by NVARCHAR(100), @lg NVARCHAR(100), @d DATE, @void DATETIME2(0);
    SELECT @by = CreatedBy, @lg = CreatedLogin, @d = ActDate, @void = VoidAt FROM dbo.Crm_Activity WHERE ActivityID = @Id;
    IF @d IS NULL THROW 50380, N'ไม่พบบันทึกการติดต่อ', 1;
    IF @void IS NOT NULL THROW 50381, N'บันทึกนี้ถูกยกเลิกแล้ว', 1;
    IF ISNULL(@CanAll, 0) = 0 AND NOT ((@Login IS NOT NULL AND @lg = @Login) OR ISNULL(@by, N'') = ISNULL(@User, N''))
        THROW 50382, N'แก้หรือยกเลิกได้เฉพาะบันทึกของตัวเอง', 1;
    IF dbo.fn_Kpi_MonthClosed(@d) = 1 OR dbo.fn_Kpi_MonthClosed(@NewDate) = 1
        THROW 50383, N'เดือนนี้ปิดผล KPI แล้ว แก้หรือยกเลิกบันทึกไม่ได้ ต้องให้ผู้จัดการเปิดเดือนใหม่ก่อน', 1;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Crm_EditActivity
    @Id INT, @Kind VARCHAR(10), @ActDate DATE, @ContactID INT = NULL, @ContactName NVARCHAR(150) = NULL,
    @Subject NVARCHAR(200), @Detail NVARCHAR(2000) = NULL, @QNNo NVARCHAR(30) = NULL,
    @NextDate DATE = NULL, @NextAction NVARCHAR(200) = NULL,
    @User NVARCHAR(100), @Login NVARCHAR(100) = NULL, @CanAll BIT = 0, @Reason NVARCHAR(300) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    IF NOT EXISTS (SELECT 1 FROM dbo.Crm_Activity WITH (UPDLOCK, HOLDLOCK) WHERE ActivityID = @Id) THROW 50380, N'ไม่พบบันทึกการติดต่อ', 1;
    EXEC dbo.sp_Crm_ActivityGuard @Id = @Id, @User = @User, @Login = @Login, @CanAll = @CanAll, @NewDate = @ActDate;
    INSERT dbo.Crm_ActivityHist (ActivityID, Action, OldJson, Reason, ChangedBy)
    SELECT ActivityID, 'EDIT', (SELECT a.* FROM dbo.Crm_Activity a WHERE a.ActivityID = @Id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
           NULLIF(LTRIM(RTRIM(@Reason)), N''), @User
    FROM dbo.Crm_Activity WHERE ActivityID = @Id;
    UPDATE dbo.Crm_Activity SET Kind = @Kind, ActDate = @ActDate, ContactID = @ContactID, ContactName = @ContactName,
           Subject = @Subject, Detail = @Detail, QNNo = @QNNo, NextDate = @NextDate, NextAction = @NextAction,
           /* นัดใหม่ = เปิดนัดอีกครั้ง */
           DoneAt = CASE WHEN @NextDate IS NULL OR @NextDate = NextDate THEN DoneAt END,
           DoneBy = CASE WHEN @NextDate IS NULL OR @NextDate = NextDate THEN DoneBy END
    WHERE ActivityID = @Id;
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Crm_VoidActivity
    @Id INT, @Reason NVARCHAR(200), @User NVARCHAR(100), @Login NVARCHAR(100) = NULL, @CanAll BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50384, N'กรุณาใส่เหตุผลที่ยกเลิก', 1;
    BEGIN TRAN;
    IF EXISTS (SELECT 1 FROM dbo.Crm_Activity WITH (UPDLOCK, HOLDLOCK) WHERE ActivityID = @Id AND VoidAt IS NOT NULL) BEGIN COMMIT; RETURN; END;
    EXEC dbo.sp_Crm_ActivityGuard @Id = @Id, @User = @User, @Login = @Login, @CanAll = @CanAll;
    UPDATE dbo.Crm_Activity SET VoidAt = SYSDATETIME(), VoidBy = @User, VoidReason = LTRIM(RTRIM(@Reason)) WHERE ActivityID = @Id AND VoidAt IS NULL;
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   2) ความพึงพอใจลูกค้า
   --------------------------------------------------------------------- */
IF OBJECT_ID('dbo.Kpi_CsatSurveyHist') IS NULL
CREATE TABLE dbo.Kpi_CsatSurveyHist (
    HistID     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Kpi_CsatSurveyHist PRIMARY KEY,
    SurveyID   INT           NOT NULL,
    CustomerID NVARCHAR(20)  NULL,
    Action     VARCHAR(4)    NOT NULL CONSTRAINT CK_Kpi_CsatSurveyHist_Act CHECK (Action IN ('EDIT', 'VOID')),
    OldJson    NVARCHAR(MAX) NOT NULL,
    Reason     NVARCHAR(300) NULL,
    ChangedBy  NVARCHAR(100) NULL,
    ChangedAt  DATETIME2(0)  NOT NULL CONSTRAINT DF_Kpi_CsatSurveyHist_At DEFAULT SYSDATETIME());
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Kpi_CsatSurveyHist_S' AND object_id = OBJECT_ID('dbo.Kpi_CsatSurveyHist'))
    CREATE INDEX IX_Kpi_CsatSurveyHist_S ON dbo.Kpi_CsatSurveyHist (SurveyID);
GO

CREATE OR ALTER PROCEDURE dbo.sp_Kpi_CsatGuard @Id INT, @User NVARCHAR(100), @IsMgr BIT = 0, @NewDate DATE = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @by NVARCHAR(100), @d DATE;
    SELECT @by = CreatedBy, @d = SurveyDate FROM dbo.Kpi_CsatSurvey WHERE SurveyID = @Id;
    IF @d IS NULL THROW 50385, N'ไม่พบผลสำรวจ (อาจถูกยกเลิกไปแล้ว)', 1;
    IF ISNULL(@IsMgr, 0) = 0 AND ISNULL(@by, N'') <> ISNULL(@User, N'') THROW 50386, N'แก้หรือยกเลิกได้เฉพาะผลสำรวจที่ตัวเองบันทึก', 1;
    IF dbo.fn_Kpi_MonthClosed(@d) = 1 OR dbo.fn_Kpi_MonthClosed(@NewDate) = 1
        THROW 50383, N'เดือนนี้ปิดผล KPI แล้ว แก้หรือยกเลิกบันทึกไม่ได้ ต้องให้ผู้จัดการเปิดเดือนใหม่ก่อน', 1;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Kpi_EditCsat
    @Id INT, @SurveyDate DATE, @CustomerID NVARCHAR(20), @ScoreOverall TINYINT, @ScoreSales TINYINT = NULL, @ScoreNPS TINYINT = NULL,
    @QNNo NVARCHAR(30) = NULL, @Channel VARCHAR(10) = 'EMAIL', @Comment NVARCHAR(1000) = NULL,
    @User NVARCHAR(100), @IsMgr BIT = 0, @Reason NVARCHAR(300) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_CsatSurvey WITH (UPDLOCK, HOLDLOCK) WHERE SurveyID = @Id) THROW 50385, N'ไม่พบผลสำรวจ (อาจถูกยกเลิกไปแล้ว)', 1;
    EXEC dbo.sp_Kpi_CsatGuard @Id = @Id, @User = @User, @IsMgr = @IsMgr, @NewDate = @SurveyDate;
    INSERT dbo.Kpi_CsatSurveyHist (SurveyID, CustomerID, Action, OldJson, Reason, ChangedBy)
    SELECT SurveyID, CustomerID, 'EDIT', (SELECT s.* FROM dbo.Kpi_CsatSurvey s WHERE s.SurveyID = @Id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
           NULLIF(LTRIM(RTRIM(@Reason)), N''), @User
    FROM dbo.Kpi_CsatSurvey WHERE SurveyID = @Id;
    UPDATE dbo.Kpi_CsatSurvey SET SurveyDate = @SurveyDate, CustomerID = @CustomerID, ScoreOverall = @ScoreOverall, ScoreSales = @ScoreSales,
           ScoreNPS = @ScoreNPS, QNNo = NULLIF(@QNNo, N''), Channel = @Channel, Comment = @Comment
    WHERE SurveyID = @Id;
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Kpi_VoidCsat @Id INT, @Reason NVARCHAR(300), @User NVARCHAR(100), @IsMgr BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50384, N'กรุณาใส่เหตุผลที่ยกเลิก', 1;
    BEGIN TRAN;
    IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_CsatSurvey WITH (UPDLOCK, HOLDLOCK) WHERE SurveyID = @Id) THROW 50385, N'ไม่พบผลสำรวจ (อาจถูกยกเลิกไปแล้ว)', 1;
    EXEC dbo.sp_Kpi_CsatGuard @Id = @Id, @User = @User, @IsMgr = @IsMgr;
    INSERT dbo.Kpi_CsatSurveyHist (SurveyID, CustomerID, Action, OldJson, Reason, ChangedBy)
    SELECT SurveyID, CustomerID, 'VOID', (SELECT s.* FROM dbo.Kpi_CsatSurvey s WHERE s.SurveyID = @Id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
           LTRIM(RTRIM(@Reason)), @User
    FROM dbo.Kpi_CsatSurvey WHERE SurveyID = @Id;
    DELETE dbo.Kpi_CsatSurvey WHERE SurveyID = @Id;
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   3) สัญญาบริการ : แก้สัญญาที่ยังใช้งาน (ค่าเดิมเก็บใน Cus_ServiceContractHist)
   --------------------------------------------------------------------- */
IF OBJECT_ID('dbo.Cus_ServiceContractHist') IS NULL
CREATE TABLE dbo.Cus_ServiceContractHist (
    HistID     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Cus_ServiceContractHist PRIMARY KEY,
    ContractId INT           NOT NULL,
    OldJson    NVARCHAR(MAX) NOT NULL,
    ChangedBy  NVARCHAR(100) NULL,
    ChangedAt  DATETIME2(0)  NOT NULL CONSTRAINT DF_Cus_ServiceContractHist_At DEFAULT SYSDATETIME());
GO

CREATE OR ALTER PROCEDURE dbo.sp_Cus_UpdateContract
    @ContractId INT, @Title NVARCHAR(200), @StartDate DATE, @EndDate DATE, @Amount DECIMAL(18,2),
    @NextQuote DATE = NULL, @Note NVARCHAR(400) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(@Title), N'') IS NULL THROW 50431, N'กรุณาใส่ชื่อสัญญา', 1;
    IF @StartDate IS NULL OR @EndDate IS NULL OR @EndDate < @StartDate THROW 50432, N'วันสิ้นสุดต้องไม่ก่อนวันเริ่ม', 1;
    IF @Amount IS NULL OR @Amount < 0 THROW 50433, N'มูลค่าสัญญาต้องไม่ติดลบ', 1;
    BEGIN TRAN;
    IF NOT EXISTS (SELECT 1 FROM dbo.Cus_ServiceContract WITH (UPDLOCK, HOLDLOCK) WHERE ContractId = @ContractId AND IsActive = 1)
        THROW 50434, N'ไม่พบสัญญาที่ยังใช้งาน', 1;
    INSERT dbo.Cus_ServiceContractHist (ContractId, OldJson, ChangedBy)
    SELECT @ContractId, (SELECT c.* FROM dbo.Cus_ServiceContract c WHERE c.ContractId = @ContractId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), @UserName;
    UPDATE dbo.Cus_ServiceContract SET Title = LTRIM(RTRIM(@Title)), StartDate = @StartDate, EndDate = @EndDate, Amount = @Amount,
           NextQuote = @NextQuote, Note = @Note, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE ContractId = @ContractId;
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   4) ไปป์ไลน์
   --------------------------------------------------------------------- */
IF OBJECT_ID('dbo.Crm_OppVoid') IS NULL
CREATE TABLE dbo.Crm_OppVoid (
    OppID     INT           NOT NULL CONSTRAINT PK_Crm_OppVoid PRIMARY KEY,
    Title     NVARCHAR(200) NULL,
    Owner     NVARCHAR(100) NULL,
    OppJson   NVARCHAR(MAX) NOT NULL,
    HistJson  NVARCHAR(MAX) NULL,
    Reason    NVARCHAR(300) NOT NULL,
    VoidBy    NVARCHAR(100) NULL,
    VoidAt    DATETIME2(0)  NOT NULL CONSTRAINT DF_Crm_OppVoid_At DEFAULT SYSDATETIME());
GO

/* เปิดดีลที่ปิดแล้ว (ได้งาน / ไม่ได้งาน) : ผู้จัดการ + เหตุผล  กลับไปขั้นก่อนปิด */
CREATE OR ALTER PROCEDURE dbo.sp_Crm_ReopenOpp @OppID INT, @Reason NVARCHAR(300), @UserName NVARCHAR(100) = NULL, @IsMgr BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF ISNULL(@IsMgr, 0) = 0 THROW 50387, N'เปิดดีลที่ปิดแล้วต้องให้ผู้จัดการฝ่ายขาย / GM / MD เป็นผู้กด', 1;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50388, N'เปิดดีลใหม่ต้องระบุเหตุผล', 1;
    BEGIN TRAN;
    DECLARE @st VARCHAR(10), @qn NVARCHAR(30);
    SELECT @st = Stage, @qn = QNNo FROM dbo.Crm_Opportunity WITH (UPDLOCK, HOLDLOCK) WHERE OppID = @OppID;
    IF @st IS NULL THROW 50487, N'ไม่พบโอกาสขาย', 1;
    IF @st NOT IN ('WON', 'LOST') THROW 50389, N'ดีลนี้ยังไม่ปิด', 1;
    DECLARE @to VARCHAR(10) = (SELECT TOP (1) h.FromStage FROM dbo.Crm_OppHist h JOIN dbo.Crm_OppStage s ON s.Stage = h.FromStage AND s.IsClosed = 0
                               WHERE h.OppID = @OppID AND h.ToStage = @st ORDER BY h.HistID DESC);
    IF @to IS NULL SET @to = CASE WHEN @qn IS NOT NULL THEN 'QUOTED' ELSE 'QUALIFIED' END;
    IF @to IN ('QUOTED', 'NEGOTIATE') AND @qn IS NULL SET @to = 'QUALIFIED';
    UPDATE dbo.Crm_Opportunity SET Stage = @to, LostReasonCode = NULL, ClosedAt = NULL,
           Probability = (SELECT DefaultProb FROM dbo.Crm_OppStage WHERE Stage = @to), UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE OppID = @OppID;
    INSERT dbo.Crm_OppHist (OppID, FromStage, ToStage, Note, ChangedBy)
    VALUES (@OppID, @st, @to, LEFT(N'เปิดดีลใหม่ : ' + LTRIM(RTRIM(@Reason)), 500), @UserName);
    COMMIT;
    SELECT Stage = @to;
END;
GO

/* ยกเลิกดีลที่สร้างผิด : ดีลที่ยังเปิด = เจ้าของ (ตรวจที่ API) หรือผู้จัดการ  ดีลที่ไม่ได้งาน = ผู้จัดการ  ดีลที่ได้งานแล้วยกเลิกไม่ได้ */
CREATE OR ALTER PROCEDURE dbo.sp_Crm_VoidOpp @OppID INT, @Reason NVARCHAR(300), @UserName NVARCHAR(100) = NULL, @IsMgr BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50384, N'กรุณาใส่เหตุผลที่ยกเลิก', 1;
    BEGIN TRAN;
    DECLARE @st VARCHAR(10) = (SELECT Stage FROM dbo.Crm_Opportunity WITH (UPDLOCK, HOLDLOCK) WHERE OppID = @OppID);
    IF @st IS NULL THROW 50487, N'ไม่พบโอกาสขาย', 1;
    IF @st = 'WON' THROW 50390, N'ดีลที่ได้งานแล้วยกเลิกไม่ได้', 1;
    IF @st = 'LOST' AND ISNULL(@IsMgr, 0) = 0 THROW 50391, N'ดีลที่ปิดแล้วยกเลิกได้เฉพาะผู้จัดการ', 1;
    INSERT dbo.Crm_OppVoid (OppID, Title, Owner, OppJson, HistJson, Reason, VoidBy)
    SELECT o.OppID, o.Title, o.Owner,
           (SELECT x.* FROM dbo.Crm_Opportunity x WHERE x.OppID = @OppID FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
           (SELECT h.* FROM dbo.Crm_OppHist h WHERE h.OppID = @OppID ORDER BY h.HistID FOR JSON PATH),
           LTRIM(RTRIM(@Reason)), @UserName
    FROM dbo.Crm_Opportunity o WHERE o.OppID = @OppID;
    DELETE dbo.Crm_OppHist WHERE OppID = @OppID;
    DELETE dbo.Crm_Opportunity WHERE OppID = @OppID;
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   5) ค่าคอมนายหน้า / ความสัมพันธ์นายหน้า
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_UpdateCommission
    @CommID INT, @DocNo NVARCHAR(30), @DocDate DATE, @BaseAmount DECIMAL(14,2), @CommPct DECIMAL(5,2),
    @WHTAmount DECIMAL(14,2) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @BaseAmount IS NULL OR @BaseAmount < 0 THROW 50440, N'ฐานคำนวณต้องไม่ติดลบ', 1;
    IF @CommPct IS NULL OR @CommPct < 0 OR @CommPct > 100 THROW 50441, N'เปอร์เซ็นต์ค่าคอมต้องอยู่ระหว่าง 0 ถึง 100', 1;
    IF NULLIF(@DocNo, N'') IS NULL OR @DocDate IS NULL THROW 50445, N'ต้องมีเลขที่เอกสารและวันที่', 1;
    BEGIN TRAN;
    DECLARE @st VARCHAR(10) = (SELECT Status FROM dbo.Cus_Commission WITH (UPDLOCK, HOLDLOCK) WHERE CommID = @CommID);
    IF @st IS NULL THROW 50392, N'ไม่พบรายการค่าคอม', 1;
    IF @st <> 'PENDING' THROW 50393, N'แก้ได้เฉพาะรายการที่ยังรออนุมัติ', 1;
    UPDATE dbo.Cus_Commission SET DocNo = @DocNo, DocDate = @DocDate, BaseAmount = @BaseAmount, CommPct = @CommPct, WHTAmount = @WHTAmount
    WHERE CommID = @CommID;
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Cus_UpdateAgentLink @LinkID INT, @NotifyVia VARCHAR(10), @Remark NVARCHAR(300) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF @NotifyVia NOT IN ('AGENT','ENDUSER','BOTH') THROW 50450, N'ช่องทางแจ้งต้องเป็นนายหน้า ผู้ใช้ หรือทั้งคู่', 1;
    UPDATE dbo.Cus_AgentLink SET NotifyVia = @NotifyVia, Remark = NULLIF(LTRIM(RTRIM(@Remark)), N'') WHERE LinkID = @LinkID AND EndDate IS NULL;
    IF @@ROWCOUNT = 0 THROW 50453, N'ไม่พบความสัมพันธ์ที่ยังใช้งาน', 1;
END;
GO

/* ---------------------------------------------------------------------
   6) บันทึกติดต่อ Recall
   ผลการคุยไม่ให้แก้ (เปลี่ยนสถานะงานไปแล้ว) ถ้าผลผิดให้บันทึกครั้งใหม่  ยกเลิกได้เฉพาะผลที่ไม่ใช่ "ยกเลิกงาน"
   --------------------------------------------------------------------- */
IF OBJECT_ID('dbo.Rc_ContactLogHist') IS NULL
CREATE TABLE dbo.Rc_ContactLogHist (
    HistID     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Rc_ContactLogHist PRIMARY KEY,
    LogID      INT           NOT NULL,
    RecallID   INT           NOT NULL,
    Action     VARCHAR(4)    NOT NULL CONSTRAINT CK_Rc_ContactLogHist_Act CHECK (Action IN ('EDIT', 'VOID')),
    OldJson    NVARCHAR(MAX) NOT NULL,
    Reason     NVARCHAR(300) NULL,
    ChangedBy  NVARCHAR(100) NULL,
    ChangedAt  DATETIME2(0)  NOT NULL CONSTRAINT DF_Rc_ContactLogHist_At DEFAULT SYSDATETIME());
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Rc_ContactLogHist_R' AND object_id = OBJECT_ID('dbo.Rc_ContactLogHist'))
    CREATE INDEX IX_Rc_ContactLogHist_R ON dbo.Rc_ContactLogHist (RecallID, LogID);
GO

/* ผู้บันทึก = ContactBy (ชื่อ Sale หรือชื่อผู้ใช้ตอนบันทึก) */
CREATE OR ALTER PROCEDURE dbo.sp_Rc_ContactLogGuard @LogID INT, @User NVARCHAR(100), @Sale NVARCHAR(100) = NULL, @IsMgr BIT = 0
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @by NVARCHAR(100), @d DATE;
    SELECT @by = ContactBy, @d = ContactDate FROM dbo.Rc_ContactLog WHERE LogID = @LogID;
    IF @d IS NULL THROW 50394, N'ไม่พบบันทึกติดต่อ (อาจถูกยกเลิกไปแล้ว)', 1;
    IF ISNULL(@IsMgr, 0) = 0 AND ISNULL(@by, N'') NOT IN (ISNULL(@User, N'-'), ISNULL(@Sale, N'-'))
        THROW 50395, N'แก้หรือยกเลิกได้เฉพาะบันทึกของตัวเอง', 1;
    IF dbo.fn_Kpi_MonthClosed(@d) = 1
        THROW 50383, N'เดือนนี้ปิดผล KPI แล้ว แก้หรือยกเลิกบันทึกไม่ได้ ต้องให้ผู้จัดการเปิดเดือนใหม่ก่อน', 1;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Rc_EditContactLog
    @LogID INT, @ContactPerson NVARCHAR(150) = NULL, @Channel VARCHAR(10), @NextFollowUp DATE = NULL, @Note NVARCHAR(1000) = NULL,
    @User NVARCHAR(100), @Sale NVARCHAR(100) = NULL, @IsMgr BIT = 0, @Reason NVARCHAR(300) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    IF NOT EXISTS (SELECT 1 FROM dbo.Rc_ContactLog WITH (UPDLOCK, HOLDLOCK) WHERE LogID = @LogID) THROW 50394, N'ไม่พบบันทึกติดต่อ (อาจถูกยกเลิกไปแล้ว)', 1;
    EXEC dbo.sp_Rc_ContactLogGuard @LogID = @LogID, @User = @User, @Sale = @Sale, @IsMgr = @IsMgr;
    IF @NextFollowUp IS NOT NULL AND @NextFollowUp < (SELECT ContactDate FROM dbo.Rc_ContactLog WHERE LogID = @LogID)
        THROW 50396, N'วันนัดครั้งถัดไปต้องไม่ก่อนวันที่ติดต่อ', 1;
    INSERT dbo.Rc_ContactLogHist (LogID, RecallID, Action, OldJson, Reason, ChangedBy)
    SELECT LogID, RecallID, 'EDIT', (SELECT l.* FROM dbo.Rc_ContactLog l WHERE l.LogID = @LogID FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
           NULLIF(LTRIM(RTRIM(@Reason)), N''), @User
    FROM dbo.Rc_ContactLog WHERE LogID = @LogID;
    UPDATE dbo.Rc_ContactLog SET ContactPerson = NULLIF(LTRIM(RTRIM(@ContactPerson)), N''), Channel = @Channel,
           NextFollowUp = @NextFollowUp, Note = NULLIF(LTRIM(RTRIM(@Note)), N'')
    WHERE LogID = @LogID;
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Rc_VoidContactLog @LogID INT, @Reason NVARCHAR(300), @User NVARCHAR(100), @Sale NVARCHAR(100) = NULL, @IsMgr BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50384, N'กรุณาใส่เหตุผลที่ยกเลิก', 1;
    BEGIN TRAN;
    DECLARE @res VARCHAR(15) = (SELECT Result FROM dbo.Rc_ContactLog WITH (UPDLOCK, HOLDLOCK) WHERE LogID = @LogID);
    IF @res IS NULL THROW 50394, N'ไม่พบบันทึกติดต่อ (อาจถูกยกเลิกไปแล้ว)', 1;
    IF @res = 'CANCEL' THROW 50397, N'บันทึกที่ยกเลิกงาน Recall ไปแล้วยกเลิกไม่ได้ ให้เปิดงานใหม่ที่หน้า Recall', 1;
    EXEC dbo.sp_Rc_ContactLogGuard @LogID = @LogID, @User = @User, @Sale = @Sale, @IsMgr = @IsMgr;
    INSERT dbo.Rc_ContactLogHist (LogID, RecallID, Action, OldJson, Reason, ChangedBy)
    SELECT LogID, RecallID, 'VOID', (SELECT l.* FROM dbo.Rc_ContactLog l WHERE l.LogID = @LogID FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
           LTRIM(RTRIM(@Reason)), @User
    FROM dbo.Rc_ContactLog WHERE LogID = @LogID;
    DELETE dbo.Rc_ContactLog WHERE LogID = @LogID;
    COMMIT;
END;
GO
