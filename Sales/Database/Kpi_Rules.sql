/* กฎ KPI ที่ใช้จริง : เดือนที่ปิดแล้วไม่ถูกเขียนทับ, เปิดใหม่ต้องมีเหตุผลและเก็บผลเดิม,
   นับกิจกรรมที่ผูกคนหรือใบเสนอราคา, ผู้แนะนำต้องเป็นเซลล์ในทะเบียน, น้ำหนักรวม 100
   รันหลัง Sales KPI\Sales_KPI.sql (ลำดับ 10) ถ้ามีคนรัน Sales_KPI.sql ซ้ำ ต้องรันไฟล์นี้อีกครั้ง
   THROW 50620–50639 */
SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

IF OBJECT_ID('dbo.Kpi_MonthGate') IS NULL
CREATE TABLE dbo.Kpi_MonthGate (
    KpiYear      SMALLINT      NOT NULL,
    KpiMonth     TINYINT       NOT NULL,
    Status       CHAR(1)       NOT NULL,          -- C ปิด  O เปิดใหม่
    ClosedBy     NVARCHAR(100) NULL,
    ClosedAt     DATETIME2(0)  NULL,
    ReopenBy     NVARCHAR(100) NULL,
    ReopenAt     DATETIME2(0)  NULL,
    ReopenReason NVARCHAR(300) NULL,
    CONSTRAINT PK_Kpi_MonthGate PRIMARY KEY (KpiYear, KpiMonth),
    CONSTRAINT CK_Kpi_MonthGate_Status CHECK (Status IN ('C', 'O')),
    CONSTRAINT CK_Kpi_MonthGate_Month CHECK (KpiMonth BETWEEN 1 AND 12)
);
GO

IF OBJECT_ID('dbo.Kpi_SnapshotHist') IS NULL
CREATE TABLE dbo.Kpi_SnapshotHist (
    HistId       INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Kpi_SnapshotHist PRIMARY KEY,
    KpiYear      SMALLINT      NOT NULL,
    KpiMonth     TINYINT       NOT NULL,
    SaleName     NVARCHAR(100) NOT NULL,
    GroupCode    CHAR(2)       NULL,
    KpiCode      VARCHAR(20)   NOT NULL,
    TargetValue  DECIMAL(18,2) NULL,
    ActualValue  DECIMAL(18,2) NULL,
    Numerator    DECIMAL(18,2) NULL,
    Denominator  DECIMAL(18,2) NULL,
    Weight       DECIMAL(5,2)  NULL,
    Score        DECIMAL(9,2)  NULL,
    ClosedBy     NVARCHAR(100) NULL,
    ClosedAt     DATETIME2(0)  NULL,
    ReopenBy     NVARCHAR(100) NOT NULL,
    ReopenAt     DATETIME2(0)  NOT NULL CONSTRAINT DF_Kpi_SnapshotHist_At DEFAULT SYSDATETIME(),
    ReopenReason NVARCHAR(300) NOT NULL
);
GO

IF OBJECT_ID('dbo.Kpi_TargetHist') IS NULL
CREATE TABLE dbo.Kpi_TargetHist (
    HistId    INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Kpi_TargetHist PRIMARY KEY,
    KpiYear   SMALLINT      NOT NULL,
    SaleName  NVARCHAR(100) NOT NULL,
    KpiCode   VARCHAR(20)   NOT NULL,
    OldTarget DECIMAL(18,2) NULL,
    NewTarget DECIMAL(18,2) NULL,
    OldWeight DECIMAL(5,2)  NULL,
    NewWeight DECIMAL(5,2)  NULL,
    ChangedBy NVARCHAR(100) NOT NULL,
    ChangedAt DATETIME2(0)  NOT NULL CONSTRAINT DF_Kpi_TargetHist_At DEFAULT SYSDATETIME(),
    Reason    NVARCHAR(300) NULL
);
GO

IF OBJECT_ID('dbo.Kpi_WeightHist') IS NULL
CREATE TABLE dbo.Kpi_WeightHist (
    HistId    INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Kpi_WeightHist PRIMARY KEY,
    GroupCode CHAR(2)       NOT NULL,
    KpiCode   VARCHAR(20)   NOT NULL,
    OldWeight DECIMAL(5,2)  NULL,
    NewWeight DECIMAL(5,2)  NULL,
    OldTarget DECIMAL(18,2) NULL,
    NewTarget DECIMAL(18,2) NULL,
    ChangedBy NVARCHAR(100) NOT NULL,
    ChangedAt DATETIME2(0)  NOT NULL CONSTRAINT DF_Kpi_WeightHist_At DEFAULT SYSDATETIME()
);
GO

IF OBJECT_ID('dbo.Kpi_SetupLog') IS NULL
CREATE TABLE dbo.Kpi_SetupLog (
    LogId  INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Kpi_SetupLog PRIMARY KEY,
    Action VARCHAR(30)    NOT NULL,
    Detail NVARCHAR(300)  NULL,
    ByName NVARCHAR(100)  NOT NULL,
    At     DATETIME2(0)   NOT NULL CONSTRAINT DF_Kpi_SetupLog_At DEFAULT SYSDATETIME()
);
GO

IF OBJECT_ID('dbo.Kpi_GroupMoveLog') IS NULL
CREATE TABLE dbo.Kpi_GroupMoveLog (
    MoveId    INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Kpi_GroupMoveLog PRIMARY KEY,
    SaleName  NVARCHAR(100) NOT NULL,
    FromGroup CHAR(2)       NULL,
    ToGroup   CHAR(2)       NOT NULL,
    ValidFrom DATE          NOT NULL,
    Reason    NVARCHAR(300) NOT NULL,
    ByName    NVARCHAR(100) NOT NULL,
    At        DATETIME2(0)  NOT NULL CONSTRAINT DF_Kpi_GroupMoveLog_At DEFAULT SYSDATETIME()
);
GO

IF OBJECT_ID('dbo.Ac_KpiCloseHist') IS NULL
CREATE TABLE dbo.Ac_KpiCloseHist (
    HistId   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Ac_KpiCloseHist PRIMARY KEY,
    KpiYear  INT           NOT NULL,
    KpiMonth INT           NOT NULL,
    Action   VARCHAR(10)   NOT NULL,
    ByName   NVARCHAR(100) NOT NULL,
    Reason   NVARCHAR(300) NULL,
    At       DATETIME2(0)  NOT NULL CONSTRAINT DF_Ac_KpiCloseHist_At DEFAULT SYSDATETIME(),
    CONSTRAINT CK_Ac_KpiCloseHist_Action CHECK (Action IN ('CLOSE', 'REOPEN'))
);
GO

IF OBJECT_ID('dbo.Kpi_DeptRule') IS NULL
CREATE TABLE dbo.Kpi_DeptRule (
    RuleId  INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Kpi_DeptRule PRIMARY KEY,
    Pattern NVARCHAR(80) NOT NULL,
    DeptNo  TINYINT      NOT NULL,
    SortNo  INT          NOT NULL,
    CONSTRAINT UQ_Kpi_DeptRule_Pattern UNIQUE (Pattern),
    CONSTRAINT CK_Kpi_DeptRule_Dept CHECK (DeptNo BETWEEN 0 AND 9)
);
GO

/* คำที่ตรงกับเดาแผนกเดิม กฎที่ SortNo น้อยกว่าได้ก่อน คำที่ยังไม่ใส่ใช้เดาเดิมเป็นทางสำรอง */
IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_DeptRule)
INSERT dbo.Kpi_DeptRule (Pattern, DeptNo, SortNo) VALUES
 (N'torque', 5, 10), (N'force', 5, 20),
 (N'balance', 4, 30), (N'weight', 4, 40), (N'scale', 4, 50),
 (N'thermo', 3, 60), (N'temperature', 3, 70), (N'thermocouple', 3, 80), (N'rtd', 3, 90),
 (N'pressure', 2, 100), (N'manometer', 2, 110),
 (N'caliper', 1, 120), (N'ruler', 1, 130), (N'micrometer', 1, 140), (N'gauge block', 1, 150),
 (N'pyranometer', 7, 160), (N'lux', 7, 170), (N'photometer', 7, 180), (N'optical', 7, 190),
 (N'conductivity', 6, 200), (N'chemical', 6, 210),
 (N'stopwatch', 8, 220), (N'frequency', 8, 230), (N'timer', 8, 240),
 (N'meter', 0, 250), (N'clamp', 0, 260), (N'insulation', 0, 270), (N'battery', 0, 280),
 (N'voltage', 0, 290), (N'current', 0, 300), (N'electrical', 0, 310), (N'acquisition', 0, 320);
GO

IF COL_LENGTH('dbo.Kpi_ProcessLog', 'VoidAt') IS NULL
    ALTER TABLE dbo.Kpi_ProcessLog ADD
        VoidAt     DATETIME2(0)  NULL,
        VoidBy     NVARCHAR(100) NULL,
        VoidReason NVARCHAR(300) NULL;
GO

IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Kpi_ProcessLog_Walk' AND object_id = OBJECT_ID('dbo.Kpi_ProcessLog'))
    DROP INDEX UX_Kpi_ProcessLog_Walk ON dbo.Kpi_ProcessLog;
GO
CREATE UNIQUE INDEX UX_Kpi_ProcessLog_Walk ON dbo.Kpi_ProcessLog (SaleName, EventDate)
    WHERE KpiCode = 'AD_WALK' AND VoidAt IS NULL;
GO

/* ปิดเดือน : ปิดซ้ำไม่ได้ จนกว่าจะเปิดใหม่ งานกลางคืนเจอเดือนที่ปิดแล้วให้ข้าม ไม่เขียนทับ */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_CloseMonth
    @Year SMALLINT, @Month TINYINT, @Login NVARCHAR(128) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Month NOT BETWEEN 1 AND 12 THROW 50622, N'เดือนไม่ถูกต้อง', 1;
    IF EXISTS (SELECT 1 FROM dbo.Kpi_MonthGate WHERE KpiYear = @Year AND KpiMonth = @Month AND Status = 'C')
        THROW 50620, N'เดือนนี้ปิดผลแล้ว ถ้าจะเปิดใหม่ต้องใส่เหตุผล', 1;

    DECLARE @From DATE = DATEFROMPARTS(@Year, @Month, 1);
    DECLARE @To   DATE = EOMONTH(@From);
    DECLARE @Who NVARCHAR(100) = COALESCE(NULLIF(LTRIM(RTRIM(@UserName)), N''), SUSER_SNAME());
    CREATE TABLE #KpiScore (
        SaleName NVARCHAR(100), GroupCode CHAR(2), KpiCode VARCHAR(20),
        TargetValue DECIMAL(18,2), Weight DECIMAL(5,2), ActualValue DECIMAL(18,2),
        Numerator DECIMAL(18,2), Denominator DECIMAL(18,2), Score DECIMAL(9,2));
    EXEC dbo.sp_Kpi_Scorecard @From = @From, @To = @To, @Login = @Login;
    BEGIN TRAN;
    DELETE dbo.Kpi_Snapshot WHERE KpiYear = @Year AND KpiMonth = @Month;
    INSERT dbo.Kpi_Snapshot (KpiYear, KpiMonth, SaleName, GroupCode, KpiCode, TargetValue, ActualValue, Numerator, Denominator, Weight, Score, ClosedBy)
    SELECT @Year, @Month, SaleName, GroupCode, KpiCode, TargetValue, ActualValue, Numerator, Denominator, Weight, Score, @Who FROM #KpiScore;
    IF EXISTS (SELECT 1 FROM dbo.Kpi_MonthGate WHERE KpiYear = @Year AND KpiMonth = @Month)
        UPDATE dbo.Kpi_MonthGate SET Status = 'C', ClosedBy = @Who, ClosedAt = SYSDATETIME()
        WHERE KpiYear = @Year AND KpiMonth = @Month;
    ELSE
        INSERT dbo.Kpi_MonthGate (KpiYear, KpiMonth, Status, ClosedBy, ClosedAt)
        VALUES (@Year, @Month, 'C', @Who, SYSDATETIME());
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Kpi_ReopenMonth
    @Year SMALLINT, @Month TINYINT, @Reason NVARCHAR(300), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @Month NOT BETWEEN 1 AND 12 THROW 50622, N'เดือนไม่ถูกต้อง', 1;
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50623, N'เปิดเดือนต้องใส่เหตุผล', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_MonthGate WHERE KpiYear = @Year AND KpiMonth = @Month AND Status = 'C')
        THROW 50624, N'เดือนนี้ยังไม่ได้ปิด', 1;
    DECLARE @Who NVARCHAR(100) = COALESCE(NULLIF(LTRIM(RTRIM(@UserName)), N''), SUSER_SNAME());
    BEGIN TRAN;
    INSERT dbo.Kpi_SnapshotHist (KpiYear, KpiMonth, SaleName, GroupCode, KpiCode, TargetValue, ActualValue, Numerator, Denominator, Weight, Score, ClosedBy, ClosedAt, ReopenBy, ReopenReason)
    SELECT KpiYear, KpiMonth, SaleName, GroupCode, KpiCode, TargetValue, ActualValue, Numerator, Denominator, Weight, Score, ClosedBy, ClosedAt, @Who, @Reason
    FROM dbo.Kpi_Snapshot WHERE KpiYear = @Year AND KpiMonth = @Month;
    UPDATE dbo.Kpi_MonthGate
       SET Status = 'O', ReopenBy = @Who, ReopenAt = SYSDATETIME(), ReopenReason = @Reason
     WHERE KpiYear = @Year AND KpiMonth = @Month;
    COMMIT;
END;
GO

/* งานปิดเดือนอัตโนมัติ : เดือนที่ปิดแล้วไม่นับเป็นความล้มเหลว และไม่เขียนทับผลเดิม */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_CloseLastMonth @AsOf DATE = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @d DATE = DATEADD(MONTH, -1, ISNULL(@AsOf, CAST(GETDATE() AS DATE))), @id INT;
    DECLARE @y SMALLINT = YEAR(@d), @m TINYINT = MONTH(@d);
    INSERT dbo.Kpi_JobLog (JobName, Message) VALUES ('CLOSE_MONTH', CONCAT(@y, '-', @m)); SET @id = SCOPE_IDENTITY();
    BEGIN TRY
        EXEC dbo.sp_Kpi_CloseMonth @Year = @y, @Month = @m, @UserName = N'sp_Kpi_CloseLastMonth';
        UPDATE dbo.Kpi_JobLog SET EndedAt = SYSDATETIME(), Result = 'OK' WHERE LogID = @id;
    END TRY
    BEGIN CATCH
        IF ERROR_NUMBER() = 50620
            UPDATE dbo.Kpi_JobLog SET EndedAt = SYSDATETIME(), Result = 'OK' WHERE LogID = @id;
        ELSE
        BEGIN
            UPDATE dbo.Kpi_JobLog SET EndedAt = SYSDATETIME(), Result = 'ERROR', Message = CONCAT(@y, '-', @m, ' : ', ERROR_MESSAGE()) WHERE LogID = @id;
            THROW;
        END
    END CATCH;
END;
GO

/* น้ำหนักของกลุ่มต้องรวมได้ 100 จึงบันทึก และเก็บค่าเดิมทุกแถวที่เปลี่ยน */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_SaveGroupWeights
    @GroupCode CHAR(2), @Json NVARCHAR(MAX), @UserName NVARCHAR(100)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @GroupCode NOT IN ('G1', 'G2', 'AD', 'A2') THROW 50625, N'กลุ่มไม่ถูกต้อง', 1;
    DECLARE @Who NVARCHAR(100) = COALESCE(NULLIF(LTRIM(RTRIM(@UserName)), N''), SUSER_SNAME());
    DECLARE @t TABLE (KpiCode VARCHAR(20) NOT NULL PRIMARY KEY, Weight DECIMAL(5,2) NOT NULL, TargetValue DECIMAL(18,2) NULL);
    INSERT @t (KpiCode, Weight, TargetValue)
    SELECT code, weight, target
    FROM OPENJSON(@Json) WITH (code VARCHAR(20) '$.code', weight DECIMAL(5,2) '$.weight', target DECIMAL(18,2) '$.target');
    IF NOT EXISTS (SELECT 1 FROM @t) THROW 50626, N'ไม่มีหัวข้อที่จะบันทึก', 1;
    IF EXISTS (SELECT 1 FROM @t WHERE Weight < 0) THROW 50627, N'น้ำหนักติดลบไม่ได้', 1;
    IF ABS((SELECT SUM(Weight) FROM @t) - 100) > 0.01 THROW 50621, N'น้ำหนักของกลุ่มต้องรวมกันได้ 100', 1;
    IF EXISTS (SELECT 1 FROM @t t WHERE NOT EXISTS (SELECT 1 FROM dbo.Kpi_Definition d WHERE d.KpiCode = t.KpiCode))
        THROW 50628, N'มีรหัส KPI ที่ไม่มีในนิยาม', 1;
    BEGIN TRAN;
    INSERT dbo.Kpi_WeightHist (GroupCode, KpiCode, OldWeight, NewWeight, OldTarget, NewTarget, ChangedBy)
    SELECT @GroupCode, t.KpiCode, g.Weight, t.Weight, g.TargetValue, t.TargetValue, @Who
    FROM @t t
    LEFT JOIN dbo.Kpi_GroupKpi g ON g.GroupCode = @GroupCode AND g.KpiCode = t.KpiCode
    WHERE ISNULL(g.Weight, -1) <> t.Weight OR ISNULL(g.TargetValue, -1) <> ISNULL(t.TargetValue, -1) OR g.KpiCode IS NULL;
    DELETE dbo.Kpi_GroupKpi WHERE GroupCode = @GroupCode AND KpiCode NOT IN (SELECT KpiCode FROM @t);
    MERGE dbo.Kpi_GroupKpi AS g
    USING @t AS t ON g.GroupCode = @GroupCode AND g.KpiCode = t.KpiCode
    WHEN MATCHED THEN UPDATE SET Weight = t.Weight, TargetValue = t.TargetValue
    WHEN NOT MATCHED THEN INSERT (GroupCode, KpiCode, Weight, TargetValue) VALUES (@GroupCode, t.KpiCode, t.Weight, t.TargetValue);
    COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Kpi_SaveSaleTarget
    @Year SMALLINT, @SaleName NVARCHAR(100), @KpiCode VARCHAR(20),
    @Target DECIMAL(18,2), @Weight DECIMAL(5,2), @UserName NVARCHAR(100), @Reason NVARCHAR(300) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_Definition WHERE KpiCode = @KpiCode) THROW 50628, N'มีรหัส KPI ที่ไม่มีในนิยาม', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson WHERE SaleName = @SaleName) THROW 50629, N'ไม่พบชื่อนี้ในทะเบียนเซลล์', 1;
    DECLARE @Who NVARCHAR(100) = COALESCE(NULLIF(LTRIM(RTRIM(@UserName)), N''), SUSER_SNAME());
    DECLARE @OldT DECIMAL(18,2), @OldW DECIMAL(5,2);
    SELECT @OldT = TargetValue, @OldW = Weight FROM dbo.Kpi_Target WHERE KpiYear = @Year AND SaleName = @SaleName AND KpiCode = @KpiCode;
    BEGIN TRAN;
    IF EXISTS (SELECT 1 FROM dbo.Kpi_Target WHERE KpiYear = @Year AND SaleName = @SaleName AND KpiCode = @KpiCode)
        UPDATE dbo.Kpi_Target SET TargetValue = @Target, Weight = @Weight, UpdatedBy = @Who, UpdatedAt = SYSDATETIME()
        WHERE KpiYear = @Year AND SaleName = @SaleName AND KpiCode = @KpiCode;
    ELSE
        INSERT dbo.Kpi_Target (KpiYear, SaleName, KpiCode, TargetValue, Weight, UpdatedBy)
        VALUES (@Year, @SaleName, @KpiCode, @Target, @Weight, @Who);
    INSERT dbo.Kpi_TargetHist (KpiYear, SaleName, KpiCode, OldTarget, NewTarget, OldWeight, NewWeight, ChangedBy, Reason)
    VALUES (@Year, @SaleName, @KpiCode, @OldT, @Target, @OldW, @Weight, @Who, @Reason);
    COMMIT;
END;
GO

/* ปรับ sp_Kpi_Actual ที่ติดตั้งแล้ว : นับ Crm_Activity เฉพาะแถวที่มีผู้ติดต่อหรือใบเสนอราคา
   ไม่เกิน 3 รายการต่อลูกค้าต่อวัน และผู้แนะนำต้องเป็นเซลล์ที่ยังใช้งาน
   ถ้ารันไฟล์นี้ซ้ำและแก้ไปแล้ว จะไม่ทับซ้ำ */
DECLARE @def NVARCHAR(MAX) = OBJECT_DEFINITION(OBJECT_ID('dbo.sp_Kpi_Actual'));
DECLARE @act NVARCHAR(400) = N'WHERE a.VoidAt IS NULL AND a.SaleName IS NOT NULL AND a.ActDate BETWEEN @From AND @To';
DECLARE @xr NVARCHAR(400) = N'WHERE BizGroup = ''G2'' AND ReferSale IS NOT NULL AND WonDate BETWEEN @From AND @To';
DECLARE @reg NVARCHAR(200) = N'AND r.RegDate BETWEEN @From AND @To';
DECLARE @pass NVARCHAR(400) = N'AND l.KpiCode IN (''AD_WALK'',''AD_MEET'',''AD_INFO'',''AD_GEAR'',''AD_OSR'',''AD_TRAIN'')';
DECLARE @rtn NVARCHAR(200) = N'WHERE KpiCode = ''RTN_RATE'' AND EventDate';
IF @def IS NULL THROW 50630, N'ไม่พบ sp_Kpi_Actual', 1;
IF CHARINDEX(@act, @def) > 0 AND CHARINDEX(N'DATALENGTH(a.ContactName)', @def) = 0
BEGIN
    IF CHARINDEX(@xr, @def) = 0 THROW 50631, N'ไม่พบจุดนับ XREFER', 1;
    IF CHARINDEX(@reg, @def) = 0 THROW 50631, N'ไม่พบจุดนับผู้แนะนำอบรม', 1;
    IF CHARINDEX(@pass, @def) = 0 THROW 50631, N'ไม่พบจุดนับเหตุการณ์ KPI', 1;
    SET @def = REPLACE(@def, @act,
        N'WHERE a.VoidAt IS NULL AND a.SaleName IS NOT NULL AND a.ActDate BETWEEN @From AND @To'
        + N' AND (a.ContactID IS NOT NULL OR a.QNNo IS NOT NULL OR DATALENGTH(a.ContactName) > 0)'
        + N' AND (SELECT COUNT(*) FROM dbo.Crm_Activity b WHERE b.VoidAt IS NULL AND b.SaleName = a.SaleName'
        + N' AND b.CustomerNo = a.CustomerNo AND b.ActDate = a.ActDate AND b.ActivityID <= a.ActivityID) <= 3');
    SET @def = REPLACE(@def, @xr, @xr + N' AND EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson p WHERE p.IsActive = 1 AND p.SaleName = ReferSale)');
    SET @def = REPLACE(@def, @reg,
        N'AND EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson p WHERE p.IsActive = 1 AND p.SaleName = cs.SaleName) ' + @reg);
    SET @def = REPLACE(@def, @pass, N'AND l.VoidAt IS NULL ' + @pass);
    SET @def = REPLACE(@def, @rtn, N'WHERE KpiCode = ''RTN_RATE'' AND VoidAt IS NULL AND EventDate');
    DECLARE @at INT = CHARINDEX(N'PROCEDURE dbo.sp_Kpi_Actual', @def);
    IF @at = 0 THROW 50632, N'ไม่พบหัวโพรซีเจอร์', 1;
    SET @def = STUFF(@def, 1, @at - 1, N'CREATE OR ALTER ');
    EXEC sp_executesql @def;
END
GO

/* หัวข้อที่วัดจากงานจริงได้แล้ว ไม่ใช้การกดผ่านเอง
   AD_OSR = งานออกหน้างานที่ถูกติดตามภายใน 14 วัน
   AD_TRAIN = คนในทะเบียนที่ลงอบรมและมาเรียน ในรุ่นที่จบในช่วง */
UPDATE dbo.Kpi_Definition SET Formula = N'งานออกหน้างานในช่วงที่มีบันทึกติดตามภายใน 14 วันหลังวันออกงาน ÷ งานออกหน้างานทั้งหมด ให้ทุกคนในกลุ่ม Admin ค่าเดียวกัน คิดจากระบบ'
WHERE KpiCode = 'AD_OSR';
UPDATE dbo.Kpi_Definition SET Formula = N'รุ่นที่จบในช่วงและคนนี้มาเรียน ÷ รุ่นที่จบในช่วงที่คนนี้ลงชื่อไว้ เทียบชื่อกับทะเบียนเซลล์ คิดจากระบบ'
WHERE KpiCode = 'AD_TRAIN';
GO

DECLARE @def NVARCHAR(MAX) = OBJECT_DEFINITION(OBJECT_ID('dbo.sp_Kpi_Actual'));
DECLARE @manual NVARCHAR(400) = N'AND l.VoidAt IS NULL AND l.KpiCode IN (''AD_WALK'',''AD_MEET'',''AD_INFO'',''AD_GEAR'',''AD_OSR'',''AD_TRAIN'')';
DECLARE @anchor NVARCHAR(80) = N'/* เหตุการณ์ที่บันทึกเอง';
IF @def IS NOT NULL AND CHARINDEX(N'AD_OSR_AUTO', @def) = 0 AND CHARINDEX(@manual, @def) > 0 AND CHARINDEX(@anchor, @def) > 0
BEGIN
    DECLARE @auto NVARCHAR(MAX) = N'
    /* AD_OSR_AUTO : งานออกหน้างานที่มีบันทึกติดตามภายใน 14 วัน ให้ทุกคนในกลุ่ม Admin */
    IF OBJECT_ID(''dbo.Qt_CostDetail'') IS NOT NULL AND OBJECT_ID(''dbo.Qt_FollowUpLog'') IS NOT NULL
    BEGIN
        ;WITH site AS (
            SELECT QNNo, OnSiteDate = MIN(OnSiteDate)
            FROM dbo.Qt_CostDetail
            WHERE OnSiteDate BETWEEN @From AND @To
            GROUP BY QNNo),
        hit AS (
            SELECT s.QNNo, Ok = CASE WHEN EXISTS (
                SELECT 1 FROM dbo.Qt_FollowUpLog f
                WHERE f.QNNo = s.QNNo AND f.ContactDate >= s.OnSiteDate AND f.ContactDate <= DATEADD(DAY, 14, s.OnSiteDate)
            ) THEN 1 ELSE 0 END
            FROM site s)
        INSERT #a
        SELECT p.SaleName, ''AD_OSR'', 100.0 * SUM(h.Ok) / COUNT(*), SUM(h.Ok), COUNT(*)
        FROM dbo.Kpi_SalesPerson p
        CROSS APPLY dbo.fn_Kpi_SaleGroupAt(p.SaleName, @To) g
        CROSS JOIN hit h
        WHERE p.IsActive = 1 AND g.GroupCode IN (''AD'', ''A2'')
        GROUP BY p.SaleName
        HAVING COUNT(*) > 0;
    END

    /* AD_TRAIN_AUTO : คนในทะเบียนที่ลงชื่อและมาเรียน ในรุ่นที่จบในช่วง */
    IF OBJECT_ID(''dbo.Tr_Attendee'') IS NOT NULL AND OBJECT_ID(''dbo.Tr_Class'') IS NOT NULL AND OBJECT_ID(''dbo.Tr_AttendDay'') IS NOT NULL
    BEGIN
        INSERT #a
        SELECT p.SaleName, ''AD_TRAIN'',
               100.0 * COUNT(DISTINCT CASE WHEN d.AttendeeId IS NOT NULL THEN c.ClassNo END) / NULLIF(COUNT(DISTINCT c.ClassNo), 0),
               COUNT(DISTINCT CASE WHEN d.AttendeeId IS NOT NULL THEN c.ClassNo END),
               COUNT(DISTINCT c.ClassNo)
        FROM dbo.Kpi_SalesPerson p
        JOIN dbo.Tr_Attendee x ON REPLACE(REPLACE(LOWER(x.FullName), N'' '', N''''), N''.'', N'''') = REPLACE(REPLACE(LOWER(p.SaleName), N'' '', N''''), N''.'', N'''')
        JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
        JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
        LEFT JOIN dbo.Tr_AttendDay d ON d.AttendeeId = x.AttendeeId AND d.Present = 1
        WHERE p.IsActive = 1 AND ISNULL(x.Status, ''A'') = ''A'' AND c.Status = ''DONE'' AND c.EndDate BETWEEN @From AND @To
        GROUP BY p.SaleName
        HAVING COUNT(DISTINCT c.ClassNo) > 0;
    END

    ';
    SET @def = REPLACE(@def, @manual, N'AND l.VoidAt IS NULL AND l.KpiCode IN (''AD_WALK'',''AD_MEET'',''AD_INFO'',''AD_GEAR'')');
    SET @def = REPLACE(@def, @anchor, @auto + @anchor);
    DECLARE @at2 INT = CHARINDEX(N'PROCEDURE dbo.sp_Kpi_Actual', @def);
    IF @at2 = 0 THROW 50633, N'ไม่พบหัวโพรซีเจอร์', 1;
    SET @def = STUFF(@def, 1, @at2 - 1, N'CREATE OR ALTER ');
    EXEC sp_executesql @def;
END
GO

/* Balanced Scorecard : สี่มุม การเงิน 40 · ลูกค้า 25 · กระบวนการ 20 · เรียนรู้ 15 */
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Kpi_Definition_Cat' AND parent_object_id = OBJECT_ID('dbo.Kpi_Definition'))
    ALTER TABLE dbo.Kpi_Definition DROP CONSTRAINT CK_Kpi_Definition_Cat;
GO
UPDATE d SET Category = v.Cat, SortNo = v.SortNo
FROM dbo.Kpi_Definition d
JOIN (VALUES
    ('RV_ACH',     'FINANCE',  10),
    ('GP_PCT',     'FINANCE',  11),
    ('COLLECT',    'FINANCE',  12),
    ('RV_PROD',    'FINANCE',  13),
    ('RV_REP',     'FINANCE',  14),
    ('RV_TRN',     'FINANCE',  15),
    ('AD_ORDER',   'FINANCE',  16),
    ('RECALL',     'CUSTOMER', 20),
    ('RETAIN',     'CUSTOMER', 21),
    ('NEW_CUST',   'CUSTOMER', 22),
    ('CSAT',       'CUSTOMER', 23),
    ('NPS',        'CUSTOMER', 24),
    ('XSELL',      'CUSTOMER', 25),
    ('REORDER',    'CUSTOMER', 26),
    ('SEAT_FILL',  'CUSTOMER', 27),
    ('XREFER',     'CUSTOMER', 28),
    ('AD_CERT',    'CUSTOMER', 29),
    ('AD_INFO',    'CUSTOMER', 30),
    ('WIN_RATE',   'PROCESS',  40),
    ('REPAIR_WIN', 'PROCESS',  41),
    ('DAYS_PO',    'PROCESS',  42),
    ('PIPE_COVER', 'PROCESS',  43),
    ('AGING30',    'PROCESS',  44),
    ('RESP_DAY',   'PROCESS',  45),
    ('FOLLOWUP',   'PROCESS',  46),
    ('REVIEW_OK',  'PROCESS',  47),
    ('COMPLAINT',  'PROCESS',  48),
    ('AD_OSR',     'PROCESS',  49),
    ('AD_WALK',    'PROCESS',  51),
    ('AD_GEAR',    'PROCESS',  53),
    ('ACTIVITY',   'PROCESS',  54),
    ('RTN_RATE',   'PROCESS',  55),
    ('AD_MEET',    'LEARN',    70),
    ('DATA_OK',    'LEARN',    71),
    ('AD_TRAIN',   'LEARN',    72)
) v(Code, Cat, SortNo) ON v.Code = d.KpiCode;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Kpi_Definition_Cat' AND parent_object_id = OBJECT_ID('dbo.Kpi_Definition'))
    ALTER TABLE dbo.Kpi_Definition ADD CONSTRAINT CK_Kpi_Definition_Cat
        CHECK (Category IN ('FINANCE', 'CUSTOMER', 'PROCESS', 'LEARN'));
GO
UPDATE d SET DefaultWeight = v.W
FROM dbo.Kpi_Definition d
JOIN (VALUES
    ('RV_ACH', 25), ('GP_PCT', 15),
    ('RECALL', 10), ('RETAIN', 8), ('NEW_CUST', 4), ('CSAT', 3),
    ('WIN_RATE', 5), ('DAYS_PO', 5), ('REVIEW_OK', 4), ('FOLLOWUP', 3), ('COMPLAINT', 3),
    ('DATA_OK', 8), ('AD_TRAIN', 7)
) v(Code, W) ON v.Code = d.KpiCode
WHERE d.DefaultWeight <> v.W;
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_GroupKpi WHERE GroupCode = 'G1' AND KpiCode = 'AD_TRAIN')
    INSERT dbo.Kpi_GroupKpi (GroupCode, KpiCode, Weight, TargetValue) VALUES ('G1', 'AD_TRAIN', 0, 100);
GO
DECLARE @b TABLE (GroupCode CHAR(2) NOT NULL, KpiCode VARCHAR(20) NOT NULL, Weight DECIMAL(5,2) NOT NULL, PRIMARY KEY (GroupCode, KpiCode));
INSERT @b (GroupCode, KpiCode, Weight) VALUES
    ('G1', 'RV_ACH', 25), ('G1', 'GP_PCT', 15),
    ('G1', 'RECALL', 10), ('G1', 'RETAIN', 8), ('G1', 'NEW_CUST', 4), ('G1', 'CSAT', 3),
    ('G1', 'WIN_RATE', 5), ('G1', 'DAYS_PO', 5), ('G1', 'REVIEW_OK', 4), ('G1', 'FOLLOWUP', 3), ('G1', 'COMPLAINT', 3),
    ('G1', 'DATA_OK', 8), ('G1', 'AD_TRAIN', 7),
    ('G2', 'RV_PROD', 20), ('G2', 'RV_REP', 10), ('G2', 'RV_TRN', 10),
    ('G2', 'CSAT', 8), ('G2', 'SEAT_FILL', 7), ('G2', 'REORDER', 5), ('G2', 'XSELL', 5),
    ('G2', 'REVIEW_OK', 8), ('G2', 'COMPLAINT', 6), ('G2', 'RTN_RATE', 3), ('G2', 'REPAIR_WIN', 3),
    ('G2', 'AD_TRAIN', 10), ('G2', 'DATA_OK', 5),
    ('AD', 'AD_ORDER', 40),
    ('AD', 'AD_CERT', 13), ('AD', 'AD_INFO', 12),
    ('AD', 'REVIEW_OK', 6), ('AD', 'AD_OSR', 5), ('AD', 'AD_WALK', 5), ('AD', 'AD_GEAR', 4),
    ('AD', 'AD_TRAIN', 8), ('AD', 'AD_MEET', 7),
    ('A2', 'AD_ORDER', 40),
    ('A2', 'AD_CERT', 13), ('A2', 'AD_INFO', 12),
    ('A2', 'REVIEW_OK', 6), ('A2', 'AD_OSR', 5), ('A2', 'AD_WALK', 5), ('A2', 'AD_GEAR', 4),
    ('A2', 'AD_TRAIN', 8), ('A2', 'AD_MEET', 7);
INSERT dbo.Kpi_WeightHist (GroupCode, KpiCode, OldWeight, NewWeight, OldTarget, NewTarget, ChangedBy)
SELECT g.GroupCode, g.KpiCode, g.Weight, b.Weight, g.TargetValue, g.TargetValue, N'Balanced Scorecard'
FROM dbo.Kpi_GroupKpi g
JOIN @b b ON b.GroupCode = g.GroupCode AND b.KpiCode = g.KpiCode
WHERE g.Weight <> b.Weight;
UPDATE g SET Weight = b.Weight
FROM dbo.Kpi_GroupKpi g
JOIN @b b ON b.GroupCode = g.GroupCode AND b.KpiCode = g.KpiCode
WHERE g.Weight <> b.Weight;
INSERT dbo.Kpi_WeightHist (GroupCode, KpiCode, OldWeight, NewWeight, OldTarget, NewTarget, ChangedBy)
SELECT g.GroupCode, g.KpiCode, g.Weight, 0, g.TargetValue, g.TargetValue, N'Balanced Scorecard'
FROM dbo.Kpi_GroupKpi g
WHERE g.Weight <> 0 AND g.GroupCode IN ('G1', 'G2', 'AD', 'A2')
  AND NOT EXISTS (SELECT 1 FROM @b b WHERE b.GroupCode = g.GroupCode AND b.KpiCode = g.KpiCode);
UPDATE g SET Weight = 0
FROM dbo.Kpi_GroupKpi g
WHERE g.Weight <> 0 AND g.GroupCode IN ('G1', 'G2', 'AD', 'A2')
  AND NOT EXISTS (SELECT 1 FROM @b b WHERE b.GroupCode = g.GroupCode AND b.KpiCode = g.KpiCode);
IF EXISTS (
    SELECT 1 FROM dbo.Kpi_GroupKpi
    WHERE GroupCode IN ('G1', 'G2', 'AD', 'A2')
    GROUP BY GroupCode
    HAVING SUM(Weight) <> 100
) THROW 50621, N'น้ำหนัก Balanced Scorecard ไม่ครบ 100', 1;
GO
