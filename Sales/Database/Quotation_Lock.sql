/* =====================================================================
   Quotation_Lock.sql  (ลำดับติดตั้ง 36)  ต้องมี 3 Quotation_Calibration, 13 SalesFlow_Rules, 31 Kpi_Rules
   กติกาแก้ไขใบเสนอราคาให้ยอดขายตรงกับบัญชี
   1) ล็อกการแก้หัวใบ / รายการ / ต้นทุน ตามสถานะ และใบจากโปรแกรมเดิม (sync ทับทุกคืน)
   2) ลำดับสถานะ : เดินหน้าได้ ย้อนหลังหรือเปิดใบที่ปิดแล้วต้องเป็นผู้จัดการและมีเหตุผล ออก Invoice แล้วเปลี่ยนไม่ได้
   3) บันทึกการติดตาม : แก้ / ยกเลิกได้ (เก็บค่าเดิมใน Qt_FollowUpLogHist) ห้ามในเดือนที่ปิด KPI แล้ว
   4) ไฟล์แนบ : เอาไฟล์ที่แนบผิดออกได้ (ย้ายแถวไป Qt_QuotationFileRemoved ไฟล์จริงยังอยู่)
   5) ถอนคำขออนุมัติ
   รันซ้ำได้ ไม่แก้ procedure เดิม (API เรียกตัวตรวจในไฟล์นี้ก่อนเรียก procedure เดิม)
   ===================================================================== */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

/* ---------------------------------------------------------------------
   1) ล็อกการแก้ไข
   ผล : NULL = แก้ได้  STATUS = สถานะปิดแล้ว  LEGACY = ใบจากโปรแกรมเดิม  REV = ส่งแล้ว ต้องออก Revision ก่อนแก้
   --------------------------------------------------------------------- */
CREATE OR ALTER FUNCTION dbo.fn_Qt_EditLock (@QNNo NVARCHAR(30))
RETURNS VARCHAR(10)
AS
BEGIN
    DECLARE @st VARCHAR(12), @by NVARCHAR(100), @rev INT;
    SELECT @st = QStatus, @by = CreatedBy, @rev = Revision FROM dbo.Qt_Quotation WHERE QNNo = @QNNo;
    IF @st IS NULL RETURN NULL;
    IF @st IN ('PARTIAL_PO', 'PO_RECEIVED', 'JOB_RECEIVED', 'INVOICED', 'LOST', 'CANCELLED') RETURN 'STATUS';
    IF @by = N'CalLAB' RETURN 'LEGACY';
    /* ส่งแล้ว : แก้ได้เมื่อออก Revision ใหม่ที่ยังไม่ได้ส่ง (นิยามเดียวกับ UnsentRev ของ GET /api/quotation/doc) */
    IF @st = 'WAIT_PO' AND NOT (ISNULL(@rev, 0) > 0 AND NOT EXISTS (
            SELECT 1 FROM dbo.Qt_StatusHist h WHERE h.QNNo = @QNNo
              AND (h.Note = N'ส่ง Revision ' + CONVERT(NVARCHAR(10), @rev) OR h.Note LIKE N'ส่ง Revision ' + CONVERT(NVARCHAR(10), @rev) + N' · %')))
        RETURN 'REV';
    RETURN NULL;
END;
GO

/* @Part : DOC = หัวใบและรายการ (หน้าใบ / ปุ่มบันทึกในรายการ)  COST = ต้นทุนอย่างเดียว  REVISION = ออก Revision / ต่ออายุ */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_AssertEdit @QNNo NVARCHAR(30), @Part VARCHAR(10) = 'DOC'
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @QNNo) THROW 50020, N'ไม่พบใบเสนอราคา', 1;
    DECLARE @lock VARCHAR(10) = dbo.fn_Qt_EditLock(@QNNo);
    IF @lock IS NULL RETURN;
    IF @lock = 'STATUS'
        THROW 50360, N'ใบนี้ได้ PO / รับเครื่อง / ออก Invoice / ไม่ได้งาน หรือยกเลิกแล้ว แก้หัวใบ ราคา และต้นทุนไม่ได้ ถ้าต้องเสนอราคาใหม่ให้คัดลอกเป็นใบใหม่', 1;
    IF @lock = 'LEGACY' AND @Part = 'COST' RETURN;
    IF @lock = 'LEGACY' AND @Part = 'REVISION'
        THROW 50361, N'ใบนี้มาจากโปรแกรมเดิม ออก Revision หรือต่ออายุที่โปรแกรมเดิม', 1;
    IF @lock = 'LEGACY'
        THROW 50361, N'ใบนี้มาจากโปรแกรมเดิม หัวใบและรายการถูกดึงจากโปรแกรมเดิมทุกคืน ให้แก้ที่โปรแกรมเดิม (แก้ต้นทุน สถานะ และการติดตามที่นี่ได้)', 1;
    IF @lock = 'REV' AND @Part IN ('COST', 'REVISION') RETURN;
    IF @lock = 'REV'
        THROW 50362, N'ใบนี้ส่งลูกค้าแล้ว ต้องออก Revision ก่อนแก้ (ฉบับเดิมเก็บไว้ในประวัติ)', 1;
END;
GO

/* บันทึกต้นทุนอย่างเดียว : ใบจากโปรแกรมเดิม (sync ไม่ทับต้นทุนที่มีแล้ว) และใบที่ส่งแล้วยังรอ PO  MERGE ชุดเดียวกับ sp_Qt_SaveDocument */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_SaveCost @QNNo NVARCHAR(30), @CostJson NVARCHAR(MAX), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF ISJSON(@CostJson) <> 1 THROW 50300, N'ข้อมูลต้นทุนไม่ถูกต้อง', 1;
    BEGIN TRAN;
    IF NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WITH (UPDLOCK, HOLDLOCK) WHERE QNNo = @QNNo) THROW 50020, N'ไม่พบใบเสนอราคา', 1;
    EXEC dbo.sp_Qt_AssertEdit @QNNo = @QNNo, @Part = 'COST';
        MERGE dbo.Qt_CostDetail AS t
        USING (SELECT * FROM OPENJSON(@CostJson) WITH (
                   OnSiteDate DATE, OnSiteArea NVARCHAR(255), EngCostPerDay DECIMAL(18,2), EngStaff INT, LeadCostPerDay DECIMAL(18,2), LeadStaff INT,
                   OilPerKm DECIMAL(18,2), Km INT, Transport NVARCHAR(255), TransCostPerTrip DECIMAL(18,2), Trips INT,
                   Hotel NVARCHAR(255), HotelCostPerNight DECIMAL(18,2), Rooms INT, ComPct DECIMAL(5,2), SubContract DECIMAL(18,2),
                   OthersCal DECIMAL(18,2), RemarkCal NVARCHAR(1000), ProdCost DECIMAL(18,2), ProdComPct DECIMAL(5,2),
                   ProdTaxVat DECIMAL(18,2), ProdOthers DECIMAL(18,2), RemarkProd NVARCHAR(1000))) AS s
        ON t.QNNo = @QNNo
        WHEN MATCHED THEN UPDATE SET
            OnSiteDate = s.OnSiteDate, OnSiteArea = s.OnSiteArea, EngCostPerDay = ISNULL(s.EngCostPerDay, 0), EngStaff = ISNULL(s.EngStaff, 0),
            LeadCostPerDay = ISNULL(s.LeadCostPerDay, 0), LeadStaff = ISNULL(s.LeadStaff, 0), OilPerKm = ISNULL(s.OilPerKm, 0), Km = ISNULL(s.Km, 0),
            Transport = s.Transport, TransCostPerTrip = ISNULL(s.TransCostPerTrip, 0), Trips = ISNULL(s.Trips, 0),
            Hotel = s.Hotel, HotelCostPerNight = ISNULL(s.HotelCostPerNight, 0), Rooms = ISNULL(s.Rooms, 0),
            ComPct = ISNULL(s.ComPct, 0), SubContract = ISNULL(s.SubContract, 0), OthersCal = ISNULL(s.OthersCal, 0), RemarkCal = s.RemarkCal,
            ProdCost = ISNULL(s.ProdCost, 0), ProdComPct = ISNULL(s.ProdComPct, 0), ProdTaxVat = ISNULL(s.ProdTaxVat, 0),
            ProdOthers = ISNULL(s.ProdOthers, 0), RemarkProd = s.RemarkProd
        WHEN NOT MATCHED THEN INSERT (QNNo, OnSiteDate, OnSiteArea, EngCostPerDay, EngStaff, LeadCostPerDay, LeadStaff, OilPerKm, Km,
                Transport, TransCostPerTrip, Trips, Hotel, HotelCostPerNight, Rooms, ComPct, SubContract, OthersCal, RemarkCal,
                ProdCost, ProdComPct, ProdTaxVat, ProdOthers, RemarkProd)
            VALUES (@QNNo, s.OnSiteDate, s.OnSiteArea, ISNULL(s.EngCostPerDay, 0), ISNULL(s.EngStaff, 0), ISNULL(s.LeadCostPerDay, 0), ISNULL(s.LeadStaff, 0),
                ISNULL(s.OilPerKm, 0), ISNULL(s.Km, 0), s.Transport, ISNULL(s.TransCostPerTrip, 0), ISNULL(s.Trips, 0), s.Hotel,
                ISNULL(s.HotelCostPerNight, 0), ISNULL(s.Rooms, 0), ISNULL(s.ComPct, 0), ISNULL(s.SubContract, 0), ISNULL(s.OthersCal, 0), s.RemarkCal,
                ISNULL(s.ProdCost, 0), ISNULL(s.ProdComPct, 0), ISNULL(s.ProdTaxVat, 0), ISNULL(s.ProdOthers, 0), s.RemarkProd);;
    INSERT dbo.Qt_StatusHist (QNNo, FromStatus, ToStatus, Note, ChangedBy)
    SELECT QNNo, QStatus, QStatus, N'แก้ต้นทุน', @UserName FROM dbo.Qt_Quotation WHERE QNNo = @QNNo;
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   2) ลำดับสถานะ
   ร่าง → รอ PO → ได้ PO บางส่วน → ได้ PO → รับเครื่อง → ออก Invoice  เดินหน้าได้
   ไม่ได้งาน / ยกเลิก : ได้ทุกขั้นก่อนออก Invoice
   ย้อนหลัง หรือเปิดใบที่ไม่ได้งาน / ยกเลิก : ผู้จัดการ + เหตุผล   กลับเป็นร่าง / แก้ใบที่ออก Invoice : ไม่ได้
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_AssertTransition
    @QNNo NVARCHAR(30), @NewStatus VARCHAR(12), @IsMgr BIT = 0, @Reason NVARCHAR(300) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @old VARCHAR(12) = (SELECT QStatus FROM dbo.Qt_Quotation WHERE QNNo = @QNNo);
    IF @old IS NULL THROW 50020, N'ไม่พบใบเสนอราคา', 1;
    IF @old = @NewStatus RETURN;
    IF @old = 'INVOICED' THROW 50363, N'ใบนี้ออก Invoice แล้ว เปลี่ยนสถานะไม่ได้', 1;
    IF @NewStatus = 'DRAFT' THROW 50364, N'ใบที่ส่งลูกค้าแล้วกลับเป็นร่างไม่ได้ ถ้าต้องแก้ให้ออก Revision', 1;
    DECLARE @o INT = CASE @old WHEN 'DRAFT' THEN 0 WHEN 'WAIT_PO' THEN 1 WHEN 'PARTIAL_PO' THEN 2 WHEN 'PO_RECEIVED' THEN 3 WHEN 'JOB_RECEIVED' THEN 4 ELSE NULL END,
            @n INT = CASE @NewStatus WHEN 'DRAFT' THEN 0 WHEN 'WAIT_PO' THEN 1 WHEN 'PARTIAL_PO' THEN 2 WHEN 'PO_RECEIVED' THEN 3 WHEN 'JOB_RECEIVED' THEN 4 ELSE NULL END;
    /* ปิดเป็นไม่ได้งาน / ยกเลิก จากใบที่ยังเปิดอยู่ */
    IF @o IS NOT NULL AND @NewStatus IN ('LOST', 'CANCELLED') RETURN;
    /* เดินหน้า */
    IF @o IS NOT NULL AND @n IS NOT NULL AND @n > @o RETURN;
    /* ที่เหลือ = ย้อนหลัง หรือเปิดใบที่ปิดแล้ว */
    IF ISNULL(@IsMgr, 0) = 0
        THROW 50365, N'ย้อนสถานะหรือเปิดใบที่ไม่ได้งาน / ยกเลิกแล้ว ต้องให้ผู้จัดการฝ่ายขาย / GM / MD เป็นผู้กด', 1;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL
        THROW 50366, N'ย้อนสถานะหรือเปิดใบใหม่ต้องระบุเหตุผล', 1;
END;
GO

/* ---------------------------------------------------------------------
   3) บันทึกการติดตาม : แก้ / ยกเลิก
   แถวที่ยกเลิกย้ายออกจาก Qt_FollowUpLog (ทุกรายงาน KPI และการแจ้งเตือนไม่ต้องกรองเพิ่ม) ค่าเดิมทุกครั้งเก็บใน Qt_FollowUpLogHist
   --------------------------------------------------------------------- */
IF OBJECT_ID('dbo.Qt_FollowUpLogHist') IS NULL
CREATE TABLE dbo.Qt_FollowUpLogHist (
    HistID     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Qt_FollowUpLogHist PRIMARY KEY,
    LogID      INT           NOT NULL,
    QNNo       NVARCHAR(30)  NOT NULL,
    Action     VARCHAR(4)    NOT NULL CONSTRAINT CK_Qt_FollowUpLogHist_Act CHECK (Action IN ('EDIT', 'VOID')),
    OldJson    NVARCHAR(MAX) NOT NULL,
    Reason     NVARCHAR(300) NULL,
    ChangedBy  NVARCHAR(100) NULL,
    ChangedAt  DATETIME2(0)  NOT NULL CONSTRAINT DF_Qt_FollowUpLogHist_At DEFAULT SYSDATETIME());
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Qt_FollowUpLogHist_QN' AND object_id = OBJECT_ID('dbo.Qt_FollowUpLogHist'))
    CREATE INDEX IX_Qt_FollowUpLogHist_QN ON dbo.Qt_FollowUpLogHist (QNNo, LogID);
GO

/* ใครแก้ได้ : ผู้บันทึก หรือผู้จัดการ  แถวจากโปรแกรมเดิม (CALLAB) ไม่ได้ เพราะ sync จะเพิ่มกลับ  เดือนที่ปิด KPI แล้วไม่ได้ */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_FollowUpGuard @LogID INT, @User NVARCHAR(100), @IsMgr BIT, @NewDate DATE = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @by NVARCHAR(100), @res VARCHAR(20), @d DATE;
    SELECT @by = CreatedBy, @res = ResultCode, @d = ContactDate FROM dbo.Qt_FollowUpLog WHERE LogID = @LogID;
    IF @d IS NULL THROW 50367, N'ไม่พบบันทึกการติดตาม (อาจถูกยกเลิกไปแล้ว)', 1;
    IF @res = 'CALLAB' THROW 50368, N'บันทึกนี้มาจากโปรแกรมเดิม แก้หรือยกเลิกที่โปรแกรมเดิม', 1;
    IF ISNULL(@IsMgr, 0) = 0 AND ISNULL(@by, N'') <> ISNULL(@User, N'')
        THROW 50369, N'แก้หรือยกเลิกได้เฉพาะบันทึกของตัวเอง', 1;
    IF EXISTS (SELECT 1 FROM dbo.Kpi_MonthGate g WHERE g.Status = 'C'
               AND ((g.KpiYear = YEAR(@d) AND g.KpiMonth = MONTH(@d))
                 OR (@NewDate IS NOT NULL AND g.KpiYear = YEAR(@NewDate) AND g.KpiMonth = MONTH(@NewDate))))
        THROW 50370, N'เดือนนี้ปิดผล KPI แล้ว แก้หรือยกเลิกบันทึกการติดตามไม่ได้ ต้องให้ผู้จัดการเปิดเดือนใหม่ก่อน', 1;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Qt_EditFollowUp
    @LogID INT, @ContactDate DATE, @Channel VARCHAR(10), @ResultCode VARCHAR(20), @ContactName NVARCHAR(150) = NULL,
    @Note NVARCHAR(500) = NULL, @NextFollowDate DATE = NULL, @User NVARCHAR(100) = NULL, @IsMgr BIT = 0, @Reason NVARCHAR(300) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @ContactDate IS NULL THROW 50371, N'กรุณาใส่วันที่ติดต่อ', 1;
    IF @ContactDate > CAST(GETDATE() AS DATE) THROW 50371, N'วันที่ติดต่อต้องไม่เป็นวันในอนาคต', 1;
    IF @NextFollowDate IS NOT NULL AND @NextFollowDate < @ContactDate THROW 50371, N'วันนัดติดตามต้องไม่ก่อนวันที่ติดต่อ', 1;
    IF @ResultCode = 'CALLAB' THROW 50368, N'ผลการติดตามไม่ถูกต้อง', 1;
    BEGIN TRAN;
    IF NOT EXISTS (SELECT 1 FROM dbo.Qt_FollowUpLog WITH (UPDLOCK, HOLDLOCK) WHERE LogID = @LogID) THROW 50367, N'ไม่พบบันทึกการติดตาม (อาจถูกยกเลิกไปแล้ว)', 1;
    EXEC dbo.sp_Qt_FollowUpGuard @LogID = @LogID, @User = @User, @IsMgr = @IsMgr, @NewDate = @ContactDate;
    INSERT dbo.Qt_FollowUpLogHist (LogID, QNNo, Action, OldJson, Reason, ChangedBy)
    SELECT LogID, QNNo, 'EDIT', (SELECT f2.* FROM dbo.Qt_FollowUpLog f2 WHERE f2.LogID = f.LogID FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
           NULLIF(LTRIM(RTRIM(@Reason)), N''), @User
    FROM dbo.Qt_FollowUpLog f WHERE LogID = @LogID;
    UPDATE dbo.Qt_FollowUpLog
    SET ContactDate = @ContactDate, Channel = @Channel, ResultCode = @ResultCode, ContactName = NULLIF(LTRIM(RTRIM(@ContactName)), N''),
        Note = @Note, NextFollowDate = @NextFollowDate
    WHERE LogID = @LogID;
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Qt_VoidFollowUp @LogID INT, @Reason NVARCHAR(300), @User NVARCHAR(100) = NULL, @IsMgr BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50372, N'ยกเลิกบันทึกการติดตามต้องระบุเหตุผล', 1;
    BEGIN TRAN;
    IF NOT EXISTS (SELECT 1 FROM dbo.Qt_FollowUpLog WITH (UPDLOCK, HOLDLOCK) WHERE LogID = @LogID) THROW 50367, N'ไม่พบบันทึกการติดตาม (อาจถูกยกเลิกไปแล้ว)', 1;
    EXEC dbo.sp_Qt_FollowUpGuard @LogID = @LogID, @User = @User, @IsMgr = @IsMgr;
    INSERT dbo.Qt_FollowUpLogHist (LogID, QNNo, Action, OldJson, Reason, ChangedBy)
    SELECT LogID, QNNo, 'VOID', (SELECT f2.* FROM dbo.Qt_FollowUpLog f2 WHERE f2.LogID = f.LogID FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
           LTRIM(RTRIM(@Reason)), @User
    FROM dbo.Qt_FollowUpLog f WHERE LogID = @LogID;
    DELETE dbo.Qt_FollowUpLog WHERE LogID = @LogID;
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   4) เอาไฟล์แนบที่แนบผิดออก : ผู้แนบหรือผู้จัดการ  ไฟล์ PO สุดท้ายของใบที่บันทึกได้รับ PO แล้วเอาออกไม่ได้
   ไฟล์จริงไม่ลบ (เก็บเป็นหลักฐาน) แถวย้ายไป Qt_QuotationFileRemoved
   --------------------------------------------------------------------- */
IF OBJECT_ID('dbo.Qt_QuotationFileRemoved') IS NULL
CREATE TABLE dbo.Qt_QuotationFileRemoved (
    FileID       INT           NOT NULL CONSTRAINT PK_Qt_QuotationFileRemoved PRIMARY KEY,
    QNNo         NVARCHAR(30)  NOT NULL,
    Kind         VARCHAR(4)    NOT NULL,
    FileName     NVARCHAR(200) NOT NULL,
    StoredPath   NVARCHAR(400) NOT NULL,
    ContentType  VARCHAR(50)   NOT NULL,
    SizeBytes    INT           NOT NULL,
    UploadedBy   NVARCHAR(100) NULL,
    UploadedAt   DATETIME2(0)  NOT NULL,
    RemovedBy    NVARCHAR(100) NULL,
    RemovedAt    DATETIME2(0)  NOT NULL CONSTRAINT DF_Qt_QuotationFileRemoved_At DEFAULT SYSDATETIME(),
    Reason       NVARCHAR(300) NOT NULL);
GO

CREATE OR ALTER PROCEDURE dbo.sp_Qt_RemoveFile @FileID INT, @Reason NVARCHAR(300), @User NVARCHAR(100) = NULL, @IsMgr BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50373, N'เอาไฟล์ออกต้องระบุเหตุผล', 1;
    BEGIN TRAN;
    DECLARE @qn NVARCHAR(30), @kind VARCHAR(4), @by NVARCHAR(100), @st VARCHAR(12);
    SELECT @qn = f.QNNo, @kind = f.Kind, @by = f.UploadedBy, @st = q.QStatus
    FROM dbo.Qt_QuotationFile f WITH (UPDLOCK, HOLDLOCK) LEFT JOIN dbo.Qt_Quotation q ON q.QNNo = f.QNNo
    WHERE f.FileID = @FileID;
    IF @qn IS NULL THROW 50374, N'ไม่พบไฟล์ (อาจถูกเอาออกไปแล้ว)', 1;
    IF ISNULL(@IsMgr, 0) = 0 AND ISNULL(@by, N'') <> ISNULL(@User, N'') THROW 50375, N'เอาออกได้เฉพาะไฟล์ที่ตัวเองแนบ', 1;
    IF @kind = 'PO' AND @st IN ('PARTIAL_PO', 'PO_RECEIVED', 'JOB_RECEIVED', 'INVOICED')
       AND NOT EXISTS (SELECT 1 FROM dbo.Qt_QuotationFile WHERE QNNo = @qn AND Kind = 'PO' AND FileID <> @FileID)
        THROW 50376, N'ใบนี้บันทึกได้รับ PO แล้ว ต้องมีไฟล์ PO อย่างน้อยหนึ่งไฟล์ แนบไฟล์ที่ถูกก่อนแล้วจึงเอาไฟล์นี้ออก', 1;
    INSERT dbo.Qt_QuotationFileRemoved (FileID, QNNo, Kind, FileName, StoredPath, ContentType, SizeBytes, UploadedBy, UploadedAt, RemovedBy, Reason)
    SELECT FileID, QNNo, Kind, FileName, StoredPath, ContentType, SizeBytes, UploadedBy, UploadedAt, @User, LTRIM(RTRIM(@Reason))
    FROM dbo.Qt_QuotationFile WHERE FileID = @FileID;
    DECLARE @name NVARCHAR(200) = (SELECT FileName FROM dbo.Qt_QuotationFile WHERE FileID = @FileID);
    DELETE dbo.Qt_QuotationFile WHERE FileID = @FileID;
    /* ชื่อไฟล์บนหัวใบ : ถ้าเป็นไฟล์ที่เอาออก ให้ชี้ไฟล์ล่าสุดที่เหลือ (ไม่มี = ว่าง) */
    DECLARE @last NVARCHAR(200) = (SELECT TOP (1) FileName FROM dbo.Qt_QuotationFile WHERE QNNo = @qn AND Kind = @kind ORDER BY FileID DESC);
    IF @kind = 'PO' UPDATE dbo.Qt_Quotation SET POFile = @last WHERE QNNo = @qn AND POFile = @name;
    ELSE UPDATE dbo.Qt_Quotation SET CustomerReqFile = @last WHERE QNNo = @qn AND CustomerReqFile = @name;
    COMMIT;
    SELECT QNNo = @qn, Kind = @kind;
END;
GO

/* ---------------------------------------------------------------------
   5) ถอนคำขออนุมัติที่ยังรออยู่ : ผู้ขอหรือผู้จัดการ
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_WithdrawQuoteApproval @QNNo NVARCHAR(30), @User NVARCHAR(100) = NULL, @IsMgr BIT = 0, @Reason NVARCHAR(300) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @id INT, @by NVARCHAR(100);
    SELECT TOP (1) @id = ApprovalId, @by = RequestedBy FROM dbo.Qt_QuoteApproval WITH (UPDLOCK, HOLDLOCK)
    WHERE QNNo = @QNNo AND Status = 'PENDING' ORDER BY ApprovalId DESC;
    IF @id IS NULL THROW 50377, N'ไม่มีคำขออนุมัติที่รออยู่', 1;
    IF ISNULL(@IsMgr, 0) = 0 AND ISNULL(@by, N'') <> ISNULL(@User, N'') THROW 50378, N'ถอนได้เฉพาะคำขอที่ตัวเองส่ง', 1;
    UPDATE dbo.Qt_QuoteApproval SET Status = 'CANCELLED', DecidedBy = @User, DecidedAt = SYSDATETIME() WHERE ApprovalId = @id;
    INSERT dbo.Qt_StatusHist (QNNo, FromStatus, ToStatus, Note, ChangedBy)
    SELECT QNNo, QStatus, QStatus, LEFT(N'ถอนคำขออนุมัติ' + ISNULL(N' : ' + NULLIF(LTRIM(RTRIM(@Reason)), N''), N''), 500), @User
    FROM dbo.Qt_Quotation WHERE QNNo = @QNNo;
    COMMIT;
    SELECT ApprovalId = @id;
END;
GO

/* ---------------------------------------------------------------------
   6) สถานะรายบรรทัด : กติกาเดียวกับหัวใบ
   บรรทัดที่ออก Invoice แล้วเปลี่ยนไม่ได้   ปิดเป็นไม่ได้งาน / ยกเลิก ได้   ย้อนหลังหรือเปิดบรรทัดที่ปิดแล้ว : ผู้จัดการ + เหตุผล
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_AssertLineTransition
    @QNNo NVARCHAR(30), @LineNums NVARCHAR(MAX), @NewStatus VARCHAR(10), @IsMgr BIT = 0, @Reason NVARCHAR(300) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @L TABLE (St VARCHAR(10), O INT);
    INSERT @L (St, O)
    SELECT i.LineStatus, CASE i.LineStatus WHEN 'SUBMIT' THEN 1 WHEN 'PO' THEN 2 WHEN 'JOB' THEN 3 WHEN 'INV' THEN 4
                                           WHEN 'LOST' THEN NULL WHEN 'CANCEL' THEN NULL ELSE 0 END
    FROM dbo.Qt_QuotationItem i
    WHERE i.QNNo = @QNNo AND i.LineNum IN (SELECT TRY_CONVERT(INT, value) FROM STRING_SPLIT(@LineNums, ','))
      AND ISNULL(i.LineStatus, '') <> @NewStatus;
    IF EXISTS (SELECT 1 FROM @L WHERE St = 'INV') THROW 50379, N'บรรทัดที่ออก Invoice แล้วเปลี่ยนสถานะไม่ได้', 1;
    IF @NewStatus IN ('LOST', 'CANCEL') AND NOT EXISTS (SELECT 1 FROM @L WHERE O IS NULL) RETURN;
    DECLARE @n INT = CASE @NewStatus WHEN 'SUBMIT' THEN 1 WHEN 'PO' THEN 2 WHEN 'JOB' THEN 3 WHEN 'INV' THEN 4 END;
    IF NOT EXISTS (SELECT 1 FROM @L WHERE O IS NULL OR O >= @n) RETURN;
    IF ISNULL(@IsMgr, 0) = 0
        THROW 50365, N'ย้อนสถานะหรือเปิดบรรทัดที่ไม่ได้งาน / ยกเลิกแล้ว ต้องให้ผู้จัดการฝ่ายขาย / GM / MD เป็นผู้กด', 1;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL
        THROW 50366, N'ย้อนสถานะหรือเปิดบรรทัดใหม่ต้องระบุเหตุผล', 1;
END;
GO
