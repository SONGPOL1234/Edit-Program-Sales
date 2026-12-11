/* =====================================================================
   Repair_Workflow.sql : ขั้นตอนงานซ่อม เวลาค้างในแต่ละขั้น ต้นทุนจริง ประวัติเครื่อง
   ลำดับติดตั้ง 16 (ต้องมี 1–15 ก่อน โดยเฉพาะ Quotation_Calibration.sql ที่สร้าง Qt_RepairStage / Qt_RepairSend)  รันซ้ำได้
   รันด้วย sqlcmd ต้องใส่ -I -f 65001

   ขั้นงานซ่อม (Qt_RepairStage.Stage)
     RECV รับเครื่อง · CHECK ตรวจเช็ค · QUOTE รอลูกค้าอนุมัติราคา · FIX กำลังซ่อม · PART รออะไหล่ / อยู่ที่ผู้รับเหมา
     DONE ซ่อมเสร็จ · BACK ส่งคืนลูกค้า · BILL วางบิล
   กติกา (sp_Qt_SetRepairStage)
     - ใบที่แพ้งาน / ยกเลิก บันทึกได้เฉพาะ "ส่งคืน" (คืนเครื่องที่ไม่ได้ซ่อม)
     - กำลังซ่อม รออะไหล่ ซ่อมเสร็จ วางบิล ต้องได้ PO / รับงานแล้ว (ลูกค้าอนุมัติราคา)
     - ถอยขั้น (เช่น ส่งคืน กลับไป กำลังซ่อม) ต้องใส่เหตุผล
     - ตั้งแต่รับเครื่องจนซ่อมเสร็จ ต้องมีชื่อช่าง
   A. คอลัมน์ใหม่ใน Qt_RepairStage (เครื่อง วันนัดส่งคืน วันเข้าขั้น วันรับ / ส่งคืน) ค่าซ่อมใน Qt_RepairSend ตาราง Qt_RepairPart Qt_RepairSetting
   B. v_Qt_RepairJob   ใบซ่อม 1 แถว : ขั้นจริง ค้างกี่วัน เกินเกณฑ์ไหม เวลาซ่อมรวม ต้นทุนจริง ซ่อมซ้ำในประกัน
   C. procedure บันทึกขั้น ส่ง / รับคืนผู้รับเหมา อะไหล่  (THROW 50420–50440)
   หมายเหตุ : รัน Quotation_Calibration.sql ซ้ำภายหลัง จะทับ procedure งานซ่อมกลับเป็นแบบเดิม ให้รันไฟล์นี้ตามอีกครั้ง
   ===================================================================== */
SET NOCOUNT ON;
GO

/* ---------- A. ตารางและคอลัมน์ ---------- */
IF COL_LENGTH('dbo.Qt_RepairStage', 'Tech') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD Tech NVARCHAR(100) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'StageSince') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD StageSince DATETIME2(0) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'ReceivedDate') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD ReceivedDate DATE NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'BackDate') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD BackDate DATE NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'SerialNo') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD SerialNo NVARCHAR(60) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'CalID') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD CalID NVARCHAR(30) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'Model') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD Model NVARCHAR(120) NULL;
IF COL_LENGTH('dbo.Qt_RepairStage', 'ReturnDue') IS NULL ALTER TABLE dbo.Qt_RepairStage ADD ReturnDue DATE NULL;
IF COL_LENGTH('dbo.Qt_RepairSend', 'Cost') IS NULL ALTER TABLE dbo.Qt_RepairSend ADD Cost DECIMAL(18,2) NULL;
GO
/* ข้อมูลเดิม : วันเข้าขั้น = วันที่บันทึกล่าสุด  วันรับ / ส่งคืน จากสถานะปัจจุบัน */
UPDATE dbo.Qt_RepairStage SET StageSince = UpdatedAt WHERE StageSince IS NULL;
UPDATE dbo.Qt_RepairStage SET ReceivedDate = CAST(UpdatedAt AS DATE) WHERE ReceivedDate IS NULL AND Stage IN ('RECV','PART','DONE','BACK','BILL');
UPDATE dbo.Qt_RepairStage SET BackDate = CAST(UpdatedAt AS DATE) WHERE BackDate IS NULL AND Stage IN ('BACK','BILL');
GO
/* ขั้นใหม่ : เปลี่ยน CHECK constraint ชื่อสุ่มของเดิมเป็นชื่อคงที่ */
DECLARE @ck SYSNAME, @sql NVARCHAR(400);
DECLARE c CURSOR LOCAL FAST_FORWARD FOR
  SELECT k.name FROM sys.check_constraints k
  JOIN sys.columns col ON col.object_id = k.parent_object_id AND col.column_id = k.parent_column_id
  WHERE k.parent_object_id = OBJECT_ID('dbo.Qt_RepairStage') AND col.name = 'Stage';
OPEN c; FETCH c INTO @ck;
WHILE @@FETCH_STATUS = 0
BEGIN
  SET @sql = N'ALTER TABLE dbo.Qt_RepairStage DROP CONSTRAINT ' + QUOTENAME(@ck);
  EXEC sys.sp_executesql @sql;
  FETCH c INTO @ck;
END
CLOSE c; DEALLOCATE c;
ALTER TABLE dbo.Qt_RepairStage ADD CONSTRAINT CK_Qt_RepairStage_Stage
  CHECK (Stage IN ('RECV','CHECK','QUOTE','FIX','PART','DONE','BACK','BILL'));
GO

IF OBJECT_ID('dbo.Qt_RepairPart') IS NULL
CREATE TABLE dbo.Qt_RepairPart (
    PartId      INT IDENTITY(1,1) PRIMARY KEY,
    QNNo        NVARCHAR(30)  NOT NULL REFERENCES dbo.Qt_Quotation(QNNo) ON DELETE CASCADE,
    Description NVARCHAR(200) NOT NULL,
    Qty         DECIMAL(12,2) NOT NULL CHECK (Qty > 0),
    UnitCost    DECIMAL(18,2) NOT NULL CHECK (UnitCost >= 0),
    CreatedBy   NVARCHAR(100) NULL,
    CreatedAt   DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Qt_RepairPart_QN')
  CREATE INDEX IX_Qt_RepairPart_QN ON dbo.Qt_RepairPart (QNNo);
GO

/* เกณฑ์วัน : ค้างในขั้นเกินกี่วันถึงเตือน และระยะรับประกันงานซ่อม (แถวเดียว แก้ตัวเลขได้ตรงนี้) */
IF OBJECT_ID('dbo.Qt_RepairSetting') IS NULL
CREATE TABLE dbo.Qt_RepairSetting (
    Id           TINYINT NOT NULL PRIMARY KEY CHECK (Id = 1),
    RecvDays     INT NOT NULL DEFAULT 2,     -- รับเครื่องแล้วยังไม่เริ่มตรวจ
    CheckDays    INT NOT NULL DEFAULT 3,     -- ตรวจเช็คนานเกิน
    QuoteDays    INT NOT NULL DEFAULT 7,     -- ลูกค้ายังไม่อนุมัติราคา
    FixDays      INT NOT NULL DEFAULT 14,    -- กำลังซ่อม
    PartDays     INT NOT NULL DEFAULT 14,    -- รออะไหล่ / อยู่ที่ผู้รับเหมา
    DoneDays     INT NOT NULL DEFAULT 7,     -- ซ่อมเสร็จแล้วยังไม่ส่งคืน
    BillDays     INT NOT NULL DEFAULT 7,     -- ส่งคืนแล้วยังไม่วางบิล
    WarrantyDays INT NOT NULL DEFAULT 90     -- เครื่องเดิมกลับมาซ่อมภายในกี่วันนับเป็นซ่อมซ้ำในประกัน
);
IF NOT EXISTS (SELECT 1 FROM dbo.Qt_RepairSetting) INSERT dbo.Qt_RepairSetting (Id) VALUES (1);
GO

/* ---------- B. ลำดับขั้นและวิว ---------- */
/* ลำดับขั้น : FIX กับ PART ระดับเดียวกัน (สลับไปมาได้โดยไม่ถือว่าถอย) */
CREATE OR ALTER FUNCTION dbo.fn_Qt_RepairOrd (@Stage VARCHAR(10))
RETURNS INT WITH SCHEMABINDING
AS
BEGIN
  RETURN CASE @Stage WHEN 'RECV' THEN 1 WHEN 'CHECK' THEN 2 WHEN 'QUOTE' THEN 3 WHEN 'FIX' THEN 4 WHEN 'PART' THEN 4
                     WHEN 'DONE' THEN 5 WHEN 'BACK' THEN 6 WHEN 'BILL' THEN 7 ELSE 0 END;
END;
GO

/* ใบซ่อม 1 แถว
   Stage : ขั้นที่บันทึก  ไม่มีการบันทึก = NONE  ยกเว้นใบที่ออก Invoice ครบแล้ว = BILL และใบที่แพ้งาน / ยกเลิก = CANCEL
   IsOpen : ยังไม่ส่งคืน ยังไม่วางบิล ไม่ยกเลิก
   StageDays / StageLimit / IsLate : ค้างในขั้นปัจจุบันกี่วัน เทียบเกณฑ์ใน Qt_RepairSetting
   TatDays : วันรับเครื่องถึงวันส่งคืน (ยังไม่คืน = ถึงวันนี้)
   ActualCost : ค่าผู้รับเหมา + อะไหล่ที่บันทึกจริง  ActualGP = ราคาเสนอ − ต้นทุนจริง
   RepeatOf : ใบก่อนหน้าของเครื่องเดียวกัน (Serial หรือ Cal. ID ลูกค้าเดียวกัน) ที่ส่งคืนภายในระยะรับประกันก่อนวันรับเครื่องครั้งนี้ */
CREATE OR ALTER VIEW dbo.v_Qt_RepairJob
AS
SELECT q.QNNo, q.CustomerID, q.CustomerName, q.QStatus, q.Subject, q.QuoPrice, q.ControlBy, q.ReferSaleName,
       q.DueDate, q.PONo, q.InquiryDate,
       RecStage = g.Stage,
       Stage = s.Stage,
       IsOpen = CASE WHEN s.Stage IN ('BACK','BILL','CANCEL') THEN 0 ELSE 1 END,
       Approved = CASE WHEN q.QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN 1 ELSE 0 END,
       g.Note, g.Tech, g.UpdatedBy, g.UpdatedAt, g.StageSince, g.ReceivedDate, g.BackDate,
       g.SerialNo, g.CalID, g.Model, g.ReturnDue,
       StageDays = CASE WHEN g.StageSince IS NULL OR s.Stage IN ('BILL','CANCEL') THEN NULL
                        ELSE DATEDIFF(DAY, CAST(g.StageSince AS DATE), CAST(GETDATE() AS DATE)) END,
       StageLimit = lim.Days,
       IsLate = CASE WHEN g.StageSince IS NOT NULL AND lim.Days IS NOT NULL
                      AND DATEDIFF(DAY, CAST(g.StageSince AS DATE), CAST(GETDATE() AS DATE)) > lim.Days THEN 1 ELSE 0 END,
       ReturnLate = CASE WHEN g.ReturnDue < CAST(GETDATE() AS DATE) AND s.Stage NOT IN ('BACK','BILL','CANCEL') THEN 1 ELSE 0 END,
       TatDays = CASE WHEN g.ReceivedDate IS NULL THEN NULL ELSE DATEDIFF(DAY, g.ReceivedDate, ISNULL(g.BackDate, CAST(GETDATE() AS DATE))) END,
       SendCost = ISNULL(sc.Cost, 0), PartCost = ISNULL(pc.Cost, 0),
       ActualCost = ISNULL(sc.Cost, 0) + ISNULL(pc.Cost, 0),
       HasActual = CASE WHEN sc.N > 0 OR pc.N > 0 THEN 1 ELSE 0 END,
       ActualGP = ISNULL(q.QuoPrice, 0) - ISNULL(sc.Cost, 0) - ISNULL(pc.Cost, 0),
       OnSiteDate = c.OnSiteDate, OnSiteArea = c.OnSiteArea,
       RepeatOf = rp.QNNo, RepeatBack = rp.BackDate
FROM dbo.Qt_Quotation q
LEFT JOIN dbo.Qt_RepairStage g ON g.QNNo = q.QNNo
LEFT JOIN dbo.Qt_CostDetail c ON c.QNNo = q.QNNo
CROSS JOIN dbo.Qt_RepairSetting st
CROSS APPLY (SELECT Stage = CASE
    WHEN g.Stage IS NOT NULL THEN g.Stage
    WHEN q.QStatus IN ('LOST','CANCELLED') THEN 'CANCEL'
    WHEN q.QStatus = 'INVOICED' THEN 'BILL'
    ELSE 'NONE' END) s
OUTER APPLY (SELECT Days = CASE s.Stage WHEN 'RECV' THEN st.RecvDays WHEN 'CHECK' THEN st.CheckDays WHEN 'QUOTE' THEN st.QuoteDays
    WHEN 'FIX' THEN st.FixDays WHEN 'PART' THEN st.PartDays WHEN 'DONE' THEN st.DoneDays
    WHEN 'BACK' THEN CASE WHEN q.QStatus = 'INVOICED' THEN NULL ELSE st.BillDays END END) lim
OUTER APPLY (SELECT Cost = SUM(ISNULL(x.Cost, 0)), N = COUNT(x.Cost) FROM dbo.Qt_RepairSend x WHERE x.QNNo = q.QNNo) sc
OUTER APPLY (SELECT Cost = SUM(x.Qty * x.UnitCost), N = COUNT(*) FROM dbo.Qt_RepairPart x WHERE x.QNNo = q.QNNo) pc
OUTER APPLY (
    SELECT TOP (1) p.QNNo, p2.BackDate
    FROM dbo.Qt_RepairStage p2
    JOIN dbo.Qt_Quotation p ON p.QNNo = p2.QNNo
    WHERE p2.QNNo <> q.QNNo AND p.CustomerID = q.CustomerID AND p2.BackDate IS NOT NULL
      AND ((NULLIF(g.SerialNo, N'') IS NOT NULL AND p2.SerialNo = g.SerialNo) OR (NULLIF(g.CalID, N'') IS NOT NULL AND p2.CalID = g.CalID))
      AND p2.BackDate <= ISNULL(g.ReceivedDate, CAST(GETDATE() AS DATE))
      AND p2.BackDate >= DATEADD(DAY, -st.WarrantyDays, ISNULL(g.ReceivedDate, CAST(GETDATE() AS DATE)))
    ORDER BY p2.BackDate DESC) rp
WHERE q.QuotationType = N'Repair';
GO

/* ---------- C. บันทึก ---------- */
/* บันทึกขั้นงานซ่อม  @SetTech = 1 เปลี่ยนช่าง  @SetDevice = 1 เปลี่ยนข้อมูลเครื่องและวันนัดส่งคืน */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_SetRepairStage
    @QNNo NVARCHAR(30), @Stage VARCHAR(10), @Note NVARCHAR(400) = NULL, @UserName NVARCHAR(100) = NULL,
    @Tech NVARCHAR(100) = NULL, @SetTech BIT = 0,
    @SerialNo NVARCHAR(60) = NULL, @CalID NVARCHAR(30) = NULL, @Model NVARCHAR(120) = NULL, @ReturnDue DATE = NULL, @SetDevice BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Stage NOT IN ('RECV','CHECK','QUOTE','FIX','PART','DONE','BACK','BILL') THROW 50420, N'สถานะงานซ่อมไม่ถูกต้อง', 1;
    DECLARE @qs VARCHAR(12), @inq DATE;
    SELECT @qs = QStatus, @inq = InquiryDate FROM dbo.Qt_Quotation WHERE QNNo = @QNNo AND QuotationType = N'Repair';
    IF @qs IS NULL THROW 50421, N'ตั้งสถานะซ่อมได้เฉพาะใบเสนอราคาชนิด Repair', 1;
    SET @Note = NULLIF(LTRIM(RTRIM(@Note)), N'');

    BEGIN TRAN;
    DECLARE @cur VARCHAR(10), @curTech NVARCHAR(100);
    SELECT @cur = Stage, @curTech = Tech FROM dbo.Qt_RepairStage WITH (UPDLOCK, HOLDLOCK) WHERE QNNo = @QNNo;
    DECLARE @useTech NVARCHAR(100) = CASE WHEN @SetTech = 1 THEN NULLIF(LTRIM(RTRIM(@Tech)), N'') ELSE @curTech END;

    IF @qs IN ('LOST','CANCELLED') AND @Stage <> 'BACK'
        THROW 50428, N'ใบนี้แพ้งานหรือยกเลิกแล้ว บันทึกได้เฉพาะ "ส่งคืน" (คืนเครื่องให้ลูกค้า)', 1;
    IF @Stage IN ('FIX','PART','DONE','BILL') AND @qs NOT IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED')
        THROW 50429, N'ลูกค้ายังไม่อนุมัติราคา (ยังไม่ได้ PO / รับงาน) เริ่มซ่อมไม่ได้ ใช้ขั้น "รอลูกค้าอนุมัติ" ก่อน', 1;
    IF dbo.fn_Qt_RepairOrd(@Stage) < dbo.fn_Qt_RepairOrd(@cur) AND @Note IS NULL
        THROW 50430, N'ถอยสถานะงานต้องใส่เหตุผลในหมายเหตุ', 1;
    IF @Stage IN ('RECV','CHECK','QUOTE','FIX','PART','DONE') AND @useTech IS NULL
        THROW 50431, N'กรุณาใส่ชื่อช่างที่รับผิดชอบ', 1;
    IF @SetDevice = 1 AND @ReturnDue IS NOT NULL AND @ReturnDue < @inq
        THROW 50432, N'วันนัดส่งคืนต้องไม่ก่อนวันรับเรื่อง', 1;

    DECLARE @today DATE = CAST(GETDATE() AS DATE), @ord INT = dbo.fn_Qt_RepairOrd(@Stage);
    MERGE dbo.Qt_RepairStage AS t
    USING (SELECT QNNo = @QNNo) AS s ON t.QNNo = s.QNNo
    WHEN MATCHED THEN UPDATE SET
        Stage = @Stage, Note = @Note, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME(), Tech = @useTech,
        StageSince = CASE WHEN t.Stage = @Stage AND t.StageSince IS NOT NULL THEN t.StageSince ELSE SYSDATETIME() END,
        ReceivedDate = CASE WHEN @ord BETWEEN 1 AND 5 THEN ISNULL(t.ReceivedDate, @today) ELSE t.ReceivedDate END,
        BackDate = CASE WHEN @ord >= 6 THEN ISNULL(t.BackDate, @today) ELSE NULL END,
        SerialNo = CASE WHEN @SetDevice = 1 THEN NULLIF(LTRIM(RTRIM(@SerialNo)), N'') ELSE t.SerialNo END,
        CalID = CASE WHEN @SetDevice = 1 THEN NULLIF(LTRIM(RTRIM(@CalID)), N'') ELSE t.CalID END,
        Model = CASE WHEN @SetDevice = 1 THEN NULLIF(LTRIM(RTRIM(@Model)), N'') ELSE t.Model END,
        ReturnDue = CASE WHEN @SetDevice = 1 THEN @ReturnDue ELSE t.ReturnDue END
    WHEN NOT MATCHED THEN INSERT (QNNo, Stage, Note, Tech, UpdatedBy, StageSince, ReceivedDate, BackDate, SerialNo, CalID, Model, ReturnDue)
        VALUES (@QNNo, @Stage, @Note, @useTech, @UserName, SYSDATETIME(),
                CASE WHEN @ord BETWEEN 1 AND 5 THEN @today END, CASE WHEN @ord >= 6 THEN @today END,
                CASE WHEN @SetDevice = 1 THEN NULLIF(LTRIM(RTRIM(@SerialNo)), N'') END,
                CASE WHEN @SetDevice = 1 THEN NULLIF(LTRIM(RTRIM(@CalID)), N'') END,
                CASE WHEN @SetDevice = 1 THEN NULLIF(LTRIM(RTRIM(@Model)), N'') END,
                CASE WHEN @SetDevice = 1 THEN @ReturnDue END);
    INSERT dbo.Qt_RepairStageLog (QNNo, Stage, Note, Tech, UpdatedBy) VALUES (@QNNo, @Stage, @Note, @useTech, @UserName);
    COMMIT;
END;
GO

/* ส่งเครื่องให้ผู้รับเหมา : ลูกค้าต้องอนุมัติแล้วและอยู่ระหว่างซ่อม  ส่งแล้วขั้นงานเป็น "รออะไหล่ / อยู่ที่ผู้รับเหมา" */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_SaveRepairSend
    @QNNo NVARCHAR(30), @SupplierCode VARCHAR(10), @SentDate DATE = NULL, @Note NVARCHAR(400) = NULL,
    @UserName NVARCHAR(100) = NULL, @SendId INT = NULL OUTPUT, @Cost DECIMAL(18,2) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @QNNo AND QuotationType = N'Repair')
        THROW 50422, N'ส่งผู้รับเหมาได้เฉพาะใบซ่อม', 1;
    DECLARE @sup NVARCHAR(200) = (SELECT SupplierName FROM dbo.Pd_Supplier WHERE SupplierCode = @SupplierCode AND Active = 1);
    IF @sup IS NULL THROW 50423, N'ไม่พบผู้ขาย', 1;
    IF @Cost < 0 THROW 50434, N'ค่าซ่อมติดลบไม่ได้', 1;
    IF @SentDate > CAST(GETDATE() AS DATE) THROW 50435, N'วันที่ส่งเป็นวันในอนาคตไม่ได้', 1;
    BEGIN TRAN;
    IF EXISTS (SELECT 1 FROM dbo.Qt_RepairSend WITH (UPDLOCK, HOLDLOCK) WHERE QNNo = @QNNo AND Status <> 'BACK')
        THROW 50424, N'ใบนี้มีงานที่ยังไม่รับคืนจากผู้รับเหมา', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.v_Qt_RepairJob WHERE QNNo = @QNNo AND Approved = 1 AND Stage IN ('FIX','PART'))
        THROW 50433, N'ส่งผู้รับเหมาได้เมื่อลูกค้าอนุมัติแล้วและงานอยู่ขั้น "กำลังซ่อม" หรือ "รออะไหล่"', 1;
    INSERT dbo.Qt_RepairSend (QNNo, SupplierCode, SentDate, Status, Note, UpdatedBy, Cost)
    VALUES (@QNNo, @SupplierCode, ISNULL(@SentDate, CAST(GETDATE() AS DATE)), 'SENT', NULLIF(LTRIM(@Note), N''), @UserName, @Cost);
    SET @SendId = SCOPE_IDENTITY();
    DECLARE @msg NVARCHAR(400) = LEFT(N'ส่งผู้รับเหมา ' + @sup + ISNULL(N' · ' + NULLIF(LTRIM(@Note), N''), N''), 400);
    UPDATE dbo.Qt_RepairStage
    SET Stage = 'PART', Note = @msg, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME(),
        StageSince = CASE WHEN Stage = 'PART' THEN StageSince ELSE SYSDATETIME() END
    WHERE QNNo = @QNNo;
    INSERT dbo.Qt_RepairStageLog (QNNo, Stage, Note, Tech, UpdatedBy)
    SELECT QNNo, 'PART', @msg, Tech, @UserName FROM dbo.Qt_RepairStage WHERE QNNo = @QNNo;
    COMMIT;
END;
GO

/* เปลี่ยนสถานะงานผู้รับเหมา  @SetCost = 1 บันทึกค่าซ่อม (แก้ได้แม้รับคืนแล้ว)
   รับคืน (BACK) แล้ว ถ้าขั้นงานยังเป็น "รออะไหล่" เปลี่ยนเป็น "กำลังซ่อม" เพื่อให้ช่างตรวจต่อ */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_SetRepairSend
    @SendId INT, @Status VARCHAR(10), @Note NVARCHAR(400) = NULL, @UserName NVARCHAR(100) = NULL,
    @Cost DECIMAL(18,2) = NULL, @SetCost BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Status NOT IN ('WAIT','SENT','REPAIR','READY','BACK') THROW 50425, N'สถานะงานผู้รับเหมาไม่ถูกต้อง', 1;
    IF @SetCost = 1 AND @Cost < 0 THROW 50434, N'ค่าซ่อมติดลบไม่ได้', 1;
    BEGIN TRAN;
    DECLARE @old VARCHAR(10), @qn NVARCHAR(30), @sup NVARCHAR(200);
    SELECT @old = s.Status, @qn = s.QNNo, @sup = p.SupplierName
    FROM dbo.Qt_RepairSend s WITH (UPDLOCK, HOLDLOCK) JOIN dbo.Pd_Supplier p ON p.SupplierCode = s.SupplierCode
    WHERE s.SendId = @SendId;
    IF @old IS NULL THROW 50426, N'ไม่พบงานที่ส่งผู้รับเหมา', 1;
    IF @old = 'BACK' AND NOT (@Status = 'BACK' AND @SetCost = 1)
        THROW 50427, N'รับคืนแล้ว แก้สถานะไม่ได้ (แก้ได้เฉพาะค่าซ่อม)', 1;
    UPDATE dbo.Qt_RepairSend
    SET Status = @Status,
        Note = COALESCE(NULLIF(LTRIM(@Note), N''), Note),
        Cost = CASE WHEN @SetCost = 1 THEN @Cost ELSE Cost END,
        ReceivedDate = CASE WHEN @Status = 'BACK' THEN ISNULL(ReceivedDate, CAST(GETDATE() AS DATE)) ELSE ReceivedDate END,
        UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE SendId = @SendId;
    IF @Status = 'BACK' AND @old <> 'BACK' AND EXISTS (SELECT 1 FROM dbo.Qt_RepairStage WHERE QNNo = @qn AND Stage = 'PART')
    BEGIN
        DECLARE @msg NVARCHAR(400) = LEFT(N'รับคืนจากผู้รับเหมา ' + @sup, 400);
        UPDATE dbo.Qt_RepairStage SET Stage = 'FIX', Note = @msg, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME(), StageSince = SYSDATETIME()
        WHERE QNNo = @qn;
        INSERT dbo.Qt_RepairStageLog (QNNo, Stage, Note, Tech, UpdatedBy)
        SELECT QNNo, 'FIX', @msg, Tech, @UserName FROM dbo.Qt_RepairStage WHERE QNNo = @qn;
    END
    COMMIT;
END;
GO

/* อะไหล่ / ค่าใช้จ่ายจริงของใบซ่อม */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_SaveRepairPart
    @QNNo NVARCHAR(30), @Description NVARCHAR(200), @Qty DECIMAL(12,2), @UnitCost DECIMAL(18,2),
    @UserName NVARCHAR(100) = NULL, @PartId INT = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @QNNo AND QuotationType = N'Repair')
        THROW 50436, N'บันทึกอะไหล่ได้เฉพาะใบซ่อม', 1;
    IF NULLIF(LTRIM(RTRIM(@Description)), N'') IS NULL THROW 50437, N'กรุณาใส่รายการอะไหล่', 1;
    IF ISNULL(@Qty, 0) <= 0 THROW 50438, N'จำนวนต้องมากกว่า 0', 1;
    IF @UnitCost IS NULL OR @UnitCost < 0 THROW 50439, N'ราคาต่อหน่วยติดลบไม่ได้', 1;
    INSERT dbo.Qt_RepairPart (QNNo, Description, Qty, UnitCost, CreatedBy)
    VALUES (@QNNo, LTRIM(RTRIM(@Description)), @Qty, @UnitCost, @UserName);
    SET @PartId = SCOPE_IDENTITY();
END;
GO
CREATE OR ALTER PROCEDURE dbo.sp_Qt_DeleteRepairPart @PartId INT
AS
BEGIN
    SET NOCOUNT ON;
    DELETE dbo.Qt_RepairPart WHERE PartId = @PartId;
    IF @@ROWCOUNT = 0 THROW 50440, N'ไม่พบรายการอะไหล่', 1;
END;
GO
