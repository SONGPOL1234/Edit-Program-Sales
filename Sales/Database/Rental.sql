/* =====================================================================
   49) เช่าเครื่องมือ (Rental)
   CalLAB มีแค่ใบเสนอราคา Rental Fee บรรทัดเดียว ("Instrument rental 1 month") ไม่มีทะเบียนเครื่องให้เช่า
   ไฟล์นี้เพิ่ม
     Rt_Unit          เครื่องให้เช่า : รหัส รุ่น S/N ค่าเช่า มัดจำ สถานะ วันครบสอบเทียบ
     Rt_Contract      สัญญาเช่า : ลูกค้า ใบเสนอราคา ช่วงเช่า มัดจำ ค่าปรับคืนช้าต่อวัน สถานะ
     Rt_ContractUnit  เครื่องในสัญญา : ออก / คืน สภาพ ค่าเสียหาย
     Rt_Hist          ประวัติทุกการเปลี่ยน
   สถานะสัญญา BOOKED (จอง) → OUT (ส่งเครื่องแล้ว) → RETURNED (คืนครบ)  หรือ CANCELLED (ยกเลิกได้เฉพาะตอนจอง)
   สถานะเครื่อง AVAILABLE · OUT · MAINT (ซ่อม / สอบเทียบ) · RETIRED (เลิกใช้)
   กติกา
     - เครื่องหนึ่งอยู่ได้ในสัญญาที่ยังไม่ปิดซึ่งช่วงเช่าทับกันไม่ได้
     - ใบรับรองของเครื่องต้องไม่หมดก่อนวันคืน (สอบเทียบก่อนให้เช่า)
     - คืนช้า : วันเกิน × ค่าปรับต่อวัน (ตั้งในสัญญา ค่าเริ่ม = ค่าเช่ารายวันของเครื่อง)
   ข้อผิดพลาด 52101-52130
   ===================================================================== */
IF OBJECT_ID('dbo.Rt_Unit') IS NULL
CREATE TABLE dbo.Rt_Unit (
    UnitId      INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Rt_Unit PRIMARY KEY,
    UnitCode    NVARCHAR(30)  NOT NULL CONSTRAINT UQ_Rt_Unit_Code UNIQUE,
    Description NVARCHAR(200) NOT NULL,
    Manufacturer NVARCHAR(100) NULL,
    Model       NVARCHAR(100) NULL,
    SerialNo    NVARCHAR(100) NULL,
    CalID       NVARCHAR(50)  NULL,              -- ถ้าเครื่องนี้สอบเทียบในแล็บเราเอง
    DayRate     DECIMAL(18,2) NOT NULL CONSTRAINT DF_Rt_Unit_Day DEFAULT 0,
    MonthRate   DECIMAL(18,2) NOT NULL CONSTRAINT DF_Rt_Unit_Month DEFAULT 0,
    Deposit     DECIMAL(18,2) NOT NULL CONSTRAINT DF_Rt_Unit_Dep DEFAULT 0,
    CalDue      DATE          NULL,              -- ใบรับรองหมดอายุ
    Status      VARCHAR(10)   NOT NULL CONSTRAINT DF_Rt_Unit_St DEFAULT 'AVAILABLE'
                CONSTRAINT CK_Rt_Unit_St CHECK (Status IN ('AVAILABLE', 'OUT', 'MAINT', 'RETIRED')),
    Note        NVARCHAR(500) NULL,
    UpdatedBy   NVARCHAR(100) NULL,
    UpdatedAt   DATETIME2(0)  NOT NULL CONSTRAINT DF_Rt_Unit_At DEFAULT SYSDATETIME(),
    CONSTRAINT CK_Rt_Unit_Rate CHECK (DayRate >= 0 AND MonthRate >= 0 AND Deposit >= 0)
);
GO
IF OBJECT_ID('dbo.Rt_Contract') IS NULL
CREATE TABLE dbo.Rt_Contract (
    ContractId  INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Rt_Contract PRIMARY KEY,
    ContractNo  NVARCHAR(20)  NOT NULL CONSTRAINT UQ_Rt_Contract_No UNIQUE,
    CustomerID  NVARCHAR(20)  NOT NULL,
    QNNo        NVARCHAR(30)  NULL,
    StartDate   DATE          NOT NULL,
    EndDate     DATE          NOT NULL,          -- วันกำหนดคืน
    Amount      DECIMAL(18,2) NOT NULL CONSTRAINT DF_Rt_Contract_Amt DEFAULT 0,   -- ค่าเช่าตามสัญญา
    Deposit     DECIMAL(18,2) NOT NULL CONSTRAINT DF_Rt_Contract_Dep DEFAULT 0,
    LateFeeDay  DECIMAL(18,2) NOT NULL CONSTRAINT DF_Rt_Contract_Late DEFAULT 0,  -- ค่าปรับคืนช้าต่อวัน (ทั้งสัญญา)
    ContactName NVARCHAR(100) NULL,
    Phone       NVARCHAR(50)  NULL,
    DeliverTo   NVARCHAR(300) NULL,
    Note        NVARCHAR(500) NULL,
    Status      VARCHAR(10)   NOT NULL CONSTRAINT DF_Rt_Contract_St DEFAULT 'BOOKED'
                CONSTRAINT CK_Rt_Contract_St CHECK (Status IN ('BOOKED', 'OUT', 'RETURNED', 'CANCELLED')),
    OutAt       DATETIME2(0)  NULL,
    ReturnedAt  DATETIME2(0)  NULL,
    LateDays    INT           NULL,              -- บันทึกตอนคืนครบ
    LateFee     DECIMAL(18,2) NULL,
    DamageFee   DECIMAL(18,2) NULL,
    InvoiceNo   NVARCHAR(30)  NULL,              -- ใบแจ้งหนี้ที่เรียกเก็บค่าปรับ / ค่าเสียหาย (ออกใน CalLAB)
    CancelReason NVARCHAR(300) NULL,
    CreatedBy   NVARCHAR(100) NULL,
    CreatedAt   DATETIME2(0)  NOT NULL CONSTRAINT DF_Rt_Contract_At DEFAULT SYSDATETIME(),
    UpdatedBy   NVARCHAR(100) NULL,
    UpdatedAt   DATETIME2(0)  NULL,
    CONSTRAINT CK_Rt_Contract_Dates CHECK (EndDate >= StartDate),
    CONSTRAINT CK_Rt_Contract_Cancel CHECK (Status <> 'CANCELLED' OR CancelReason IS NOT NULL)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Rt_Contract_Cust' AND object_id = OBJECT_ID('dbo.Rt_Contract'))
    CREATE INDEX IX_Rt_Contract_Cust ON dbo.Rt_Contract (CustomerID, Status);
GO
IF OBJECT_ID('dbo.Rt_ContractUnit') IS NULL
CREATE TABLE dbo.Rt_ContractUnit (
    ContractId  INT           NOT NULL CONSTRAINT FK_Rt_ContractUnit_C REFERENCES dbo.Rt_Contract (ContractId),
    UnitId      INT           NOT NULL CONSTRAINT FK_Rt_ContractUnit_U REFERENCES dbo.Rt_Unit (UnitId),
    ReturnedAt  DATETIME2(0)  NULL,
    Condition   VARCHAR(10)   NULL CONSTRAINT CK_Rt_ContractUnit_Cond CHECK (Condition IN ('OK', 'DAMAGED', 'LOST')),
    DamageNote  NVARCHAR(500) NULL,
    DamageFee   DECIMAL(18,2) NOT NULL CONSTRAINT DF_Rt_ContractUnit_Fee DEFAULT 0,
    CONSTRAINT PK_Rt_ContractUnit PRIMARY KEY (ContractId, UnitId)
);
GO
IF OBJECT_ID('dbo.Rt_Hist') IS NULL
CREATE TABLE dbo.Rt_Hist (
    HistId     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Rt_Hist PRIMARY KEY,
    ContractId INT           NULL,
    UnitId     INT           NULL,
    Action     VARCHAR(12)   NOT NULL,
    Detail     NVARCHAR(500) NULL,
    ChangedBy  NVARCHAR(100) NULL,
    At         DATETIME2(0)  NOT NULL CONSTRAINT DF_Rt_Hist_At DEFAULT SYSDATETIME()
);
GO

/* ---------------------------------------------------------------------
   วิว
   --------------------------------------------------------------------- */
CREATE OR ALTER VIEW dbo.v_Rt_Contract
AS
SELECT c.ContractId, c.ContractNo, c.CustomerID, CustomerName = p.AccountName, SaleName = s.SaleName,
       c.QNNo, c.StartDate, c.EndDate, c.Amount, c.Deposit, c.LateFeeDay, c.ContactName, c.Phone, c.DeliverTo, c.Note,
       c.Status, c.OutAt, c.ReturnedAt, c.InvoiceNo, c.CancelReason, c.CreatedBy, c.CreatedAt,
       Units = (SELECT COUNT(*) FROM dbo.Rt_ContractUnit x WHERE x.ContractId = c.ContractId),
       UnitsOut = (SELECT COUNT(*) FROM dbo.Rt_ContractUnit x WHERE x.ContractId = c.ContractId AND x.ReturnedAt IS NULL),
       UnitCodes = (SELECT STRING_AGG(CONVERT(NVARCHAR(MAX), u.UnitCode), N', ') WITHIN GROUP (ORDER BY u.UnitCode)
                    FROM dbo.Rt_ContractUnit x JOIN dbo.Rt_Unit u ON u.UnitId = x.UnitId WHERE x.ContractId = c.ContractId),
       /* คืนช้า : ยังไม่คืนนับถึงวันนี้ คืนแล้วใช้ค่าที่บันทึก */
       LateDays = CASE WHEN c.Status = 'RETURNED' THEN ISNULL(c.LateDays, 0)
                       WHEN c.Status = 'OUT' AND CAST(GETDATE() AS DATE) > c.EndDate THEN DATEDIFF(DAY, c.EndDate, CAST(GETDATE() AS DATE))
                       ELSE 0 END,
       LateFee = CASE WHEN c.Status = 'RETURNED' THEN ISNULL(c.LateFee, 0)
                      WHEN c.Status = 'OUT' AND CAST(GETDATE() AS DATE) > c.EndDate THEN DATEDIFF(DAY, c.EndDate, CAST(GETDATE() AS DATE)) * c.LateFeeDay
                      ELSE 0 END,
       DamageFee = ISNULL(c.DamageFee, 0),
       DaysToEnd = DATEDIFF(DAY, CAST(GETDATE() AS DATE), c.EndDate)
FROM dbo.Rt_Contract c
LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = c.CustomerID
LEFT JOIN dbo.Kpi_SalesPerson s ON s.SaleID = p.SaleID;
GO

CREATE OR ALTER VIEW dbo.v_Rt_Unit
AS
SELECT u.UnitId, u.UnitCode, u.Description, u.Manufacturer, u.Model, u.SerialNo, u.CalID,
       u.DayRate, u.MonthRate, u.Deposit, u.CalDue, u.Status, u.Note, u.UpdatedBy, u.UpdatedAt,
       CalDays = DATEDIFF(DAY, CAST(GETDATE() AS DATE), u.CalDue),
       /* สัญญาที่ถืออยู่ตอนนี้ และการจองถัดไป */
       CurContract = (SELECT TOP 1 c.ContractNo FROM dbo.Rt_ContractUnit x JOIN dbo.Rt_Contract c ON c.ContractId = x.ContractId
                      WHERE x.UnitId = u.UnitId AND c.Status = 'OUT' AND x.ReturnedAt IS NULL ORDER BY c.StartDate),
       CurCustomer = (SELECT TOP 1 c.CustomerID FROM dbo.Rt_ContractUnit x JOIN dbo.Rt_Contract c ON c.ContractId = x.ContractId
                      WHERE x.UnitId = u.UnitId AND c.Status = 'OUT' AND x.ReturnedAt IS NULL ORDER BY c.StartDate),
       CurEnd = (SELECT TOP 1 c.EndDate FROM dbo.Rt_ContractUnit x JOIN dbo.Rt_Contract c ON c.ContractId = x.ContractId
                 WHERE x.UnitId = u.UnitId AND c.Status = 'OUT' AND x.ReturnedAt IS NULL ORDER BY c.StartDate),
       NextBooking = (SELECT MIN(c.StartDate) FROM dbo.Rt_ContractUnit x JOIN dbo.Rt_Contract c ON c.ContractId = x.ContractId
                      WHERE x.UnitId = u.UnitId AND c.Status = 'BOOKED'),
       /* ใช้งาน 365 วัน : วันที่อยู่ในสัญญาที่ส่งออกจริง ÷ 365 */
       Util365 = CAST(100.0 * ISNULL((SELECT SUM(DATEDIFF(DAY,
                        CASE WHEN c.StartDate < DATEADD(DAY, -365, CAST(GETDATE() AS DATE)) THEN DATEADD(DAY, -365, CAST(GETDATE() AS DATE)) ELSE c.StartDate END,
                        CASE WHEN COALESCE(CAST(x.ReturnedAt AS DATE), CAST(GETDATE() AS DATE)) > CAST(GETDATE() AS DATE) THEN CAST(GETDATE() AS DATE)
                             ELSE COALESCE(CAST(x.ReturnedAt AS DATE), CAST(GETDATE() AS DATE)) END) + 1)
                     FROM dbo.Rt_ContractUnit x JOIN dbo.Rt_Contract c ON c.ContractId = x.ContractId
                     WHERE x.UnitId = u.UnitId AND c.Status IN ('OUT', 'RETURNED')
                       AND COALESCE(CAST(x.ReturnedAt AS DATE), CAST(GETDATE() AS DATE)) >= DATEADD(DAY, -365, CAST(GETDATE() AS DATE))), 0) / 365 AS DECIMAL(5,1))
FROM dbo.Rt_Unit u;
GO

/* ---------------------------------------------------------------------
   เครื่องให้เช่า
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Rt_SaveUnit
    @UnitId INT = NULL OUTPUT, @UnitCode NVARCHAR(30), @Description NVARCHAR(200), @Manufacturer NVARCHAR(100) = NULL,
    @Model NVARCHAR(100) = NULL, @SerialNo NVARCHAR(100) = NULL, @CalID NVARCHAR(50) = NULL,
    @DayRate DECIMAL(18,2) = 0, @MonthRate DECIMAL(18,2) = 0, @Deposit DECIMAL(18,2) = 0, @CalDue DATE = NULL,
    @Status VARCHAR(10) = NULL, @Note NVARCHAR(500) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @UnitCode = LTRIM(RTRIM(@UnitCode)); SET @Description = LTRIM(RTRIM(@Description));
    IF ISNULL(@UnitCode, N'') = N'' THROW 52101, N'กรอกรหัสเครื่อง', 1;
    IF ISNULL(@Description, N'') = N'' THROW 52102, N'กรอกชื่อเครื่อง', 1;
    IF @DayRate < 0 OR @MonthRate < 0 OR @Deposit < 0 THROW 52103, N'ค่าเช่าและมัดจำต้องไม่ติดลบ', 1;
    IF @Status IS NOT NULL AND @Status NOT IN ('AVAILABLE', 'MAINT', 'RETIRED') THROW 52104, N'สถานะเครื่องตั้งเองได้เฉพาะ ว่าง / ซ่อม-สอบเทียบ / เลิกใช้', 1;
    IF EXISTS (SELECT 1 FROM dbo.Rt_Unit WHERE UnitCode = @UnitCode AND UnitId <> ISNULL(@UnitId, 0)) THROW 52105, N'รหัสเครื่องซ้ำ', 1;
    BEGIN TRAN;
    IF @UnitId IS NULL
    BEGIN
        INSERT dbo.Rt_Unit (UnitCode, Description, Manufacturer, Model, SerialNo, CalID, DayRate, MonthRate, Deposit, CalDue, Status, Note, UpdatedBy)
        VALUES (@UnitCode, @Description, NULLIF(@Manufacturer, N''), NULLIF(@Model, N''), NULLIF(@SerialNo, N''), NULLIF(@CalID, N''),
                @DayRate, @MonthRate, @Deposit, @CalDue, ISNULL(@Status, 'AVAILABLE'), NULLIF(@Note, N''), @UserName);
        SET @UnitId = SCOPE_IDENTITY();
        INSERT dbo.Rt_Hist (UnitId, Action, Detail, ChangedBy) VALUES (@UnitId, 'UNIT_NEW', @UnitCode, @UserName);
    END
    ELSE
    BEGIN
        DECLARE @old VARCHAR(10) = (SELECT Status FROM dbo.Rt_Unit WITH (UPDLOCK) WHERE UnitId = @UnitId);
        IF @old IS NULL THROW 52106, N'ไม่พบเครื่อง', 1;
        IF @old = 'OUT' AND @Status IS NOT NULL AND @Status <> 'OUT' THROW 52107, N'เครื่องอยู่กับลูกค้า เปลี่ยนสถานะได้เมื่อคืนแล้ว', 1;
        IF @Status = 'RETIRED' AND EXISTS (SELECT 1 FROM dbo.Rt_ContractUnit x JOIN dbo.Rt_Contract c ON c.ContractId = x.ContractId
                                           WHERE x.UnitId = @UnitId AND c.Status = 'BOOKED')
            THROW 52108, N'เครื่องมีการจองค้างอยู่ ยกเลิกหรือเปลี่ยนเครื่องในสัญญาก่อน', 1;
        UPDATE dbo.Rt_Unit SET UnitCode = @UnitCode, Description = @Description, Manufacturer = NULLIF(@Manufacturer, N''), Model = NULLIF(@Model, N''),
               SerialNo = NULLIF(@SerialNo, N''), CalID = NULLIF(@CalID, N''), DayRate = @DayRate, MonthRate = @MonthRate, Deposit = @Deposit,
               CalDue = @CalDue, Status = CASE WHEN @old = 'OUT' THEN 'OUT' ELSE ISNULL(@Status, @old) END, Note = NULLIF(@Note, N''),
               UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
        WHERE UnitId = @UnitId;
        INSERT dbo.Rt_Hist (UnitId, Action, Detail, ChangedBy)
        VALUES (@UnitId, 'UNIT_EDIT', CONCAT(@UnitCode, N' ', @old, N'→', ISNULL(@Status, @old), N' cal ', CONVERT(CHAR(10), @CalDue, 23)), @UserName);
    END
    COMMIT;
END;
GO

/* เครื่องว่างตลอดช่วง : ไม่ใช่ RETIRED / MAINT (ยกเว้นตรวจตอนจองล่วงหน้า MAINT ก็ไม่ให้) ไม่ทับสัญญาอื่นที่ยังไม่ปิด และใบรับรองไม่หมดก่อนวันคืน */
CREATE OR ALTER PROCEDURE dbo.sp_Rt_CheckUnits
    @Units NVARCHAR(MAX), @StartDate DATE, @EndDate DATE, @SkipContract INT = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @ids TABLE (UnitId INT PRIMARY KEY);
    INSERT @ids SELECT DISTINCT TRY_CAST(value AS INT) FROM STRING_SPLIT(ISNULL(@Units, N''), ',') WHERE TRY_CAST(value AS INT) > 0;
    IF NOT EXISTS (SELECT 1 FROM @ids) THROW 52110, N'เลือกเครื่องอย่างน้อย 1 เครื่อง', 1;
    IF EXISTS (SELECT 1 FROM @ids i WHERE NOT EXISTS (SELECT 1 FROM dbo.Rt_Unit u WHERE u.UnitId = i.UnitId)) THROW 52111, N'ไม่พบเครื่องบางรายการ', 1;
    DECLARE @bad NVARCHAR(400);
    SELECT @bad = STRING_AGG(CONVERT(NVARCHAR(MAX), u.UnitCode), N', ') FROM @ids i JOIN dbo.Rt_Unit u ON u.UnitId = i.UnitId WHERE u.Status IN ('RETIRED', 'MAINT');
    IF @bad IS NOT NULL BEGIN SET @bad = N'เครื่องเลิกใช้หรืออยู่ระหว่างซ่อม / สอบเทียบ : ' + @bad; THROW 52112, @bad, 1; END
    SELECT @bad = STRING_AGG(CONVERT(NVARCHAR(MAX), u.UnitCode + N' (' + c.ContractNo + N')'), N', ')
    FROM @ids i JOIN dbo.Rt_Unit u ON u.UnitId = i.UnitId
    JOIN dbo.Rt_ContractUnit x ON x.UnitId = i.UnitId
    JOIN dbo.Rt_Contract c ON c.ContractId = x.ContractId
    WHERE c.ContractId <> ISNULL(@SkipContract, 0) AND x.ReturnedAt IS NULL AND c.Status IN ('BOOKED', 'OUT')
      AND c.StartDate <= @EndDate AND (c.EndDate >= @StartDate OR c.Status = 'OUT');
    IF @bad IS NOT NULL BEGIN SET @bad = N'เครื่องติดสัญญาอื่นในช่วงนี้ : ' + @bad; THROW 52113, @bad, 1; END
    SELECT @bad = STRING_AGG(CONVERT(NVARCHAR(MAX), u.UnitCode + N' (' + ISNULL(CONVERT(CHAR(10), u.CalDue, 23), N'ไม่มีวันครบ') + N')'), N', ')
    FROM @ids i JOIN dbo.Rt_Unit u ON u.UnitId = i.UnitId WHERE u.CalDue IS NULL OR u.CalDue < @EndDate;
    IF @bad IS NOT NULL BEGIN SET @bad = N'ใบรับรองหมดก่อนวันคืน สอบเทียบก่อนให้เช่า : ' + @bad; THROW 52114, @bad, 1; END
END;
GO

/* ---------------------------------------------------------------------
   สัญญาเช่า
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Rt_Book
    @CustomerID NVARCHAR(20), @QNNo NVARCHAR(30) = NULL, @StartDate DATE, @EndDate DATE, @Units NVARCHAR(MAX),
    @Amount DECIMAL(18,2) = NULL, @Deposit DECIMAL(18,2) = NULL, @LateFeeDay DECIMAL(18,2) = NULL,
    @ContactName NVARCHAR(100) = NULL, @Phone NVARCHAR(50) = NULL, @DeliverTo NVARCHAR(300) = NULL, @Note NVARCHAR(500) = NULL,
    @UserName NVARCHAR(100) = NULL, @ContractId INT OUTPUT, @ContractNo NVARCHAR(20) OUTPUT
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF NOT EXISTS (SELECT 1 FROM dbo.Cus_Party WHERE CustomerNo = @CustomerID) THROW 52115, N'ไม่พบลูกค้า', 1;
    IF @StartDate IS NULL OR @EndDate IS NULL OR @EndDate < @StartDate THROW 52116, N'วันคืนต้องไม่ก่อนวันเริ่ม', 1;
    IF @StartDate < DATEADD(DAY, -7, CAST(GETDATE() AS DATE)) THROW 52117, N'วันเริ่มย้อนหลังได้ไม่เกิน 7 วัน', 1;
    IF DATEDIFF(DAY, @StartDate, @EndDate) > 730 THROW 52118, N'สัญญาเช่ายาวได้ไม่เกิน 2 ปี', 1;
    IF ISNULL(@Amount, 0) < 0 OR ISNULL(@Deposit, 0) < 0 OR ISNULL(@LateFeeDay, 0) < 0 THROW 52103, N'ค่าเช่าและมัดจำต้องไม่ติดลบ', 1;
    IF @QNNo IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @QNNo AND CustomerID = @CustomerID)
        THROW 52119, N'ใบเสนอราคาไม่ใช่ของลูกค้านี้', 1;
    BEGIN TRAN;
    /* ล็อกเครื่องที่เลือกก่อนตรวจ กันสองคนจองเครื่องเดียวกันพร้อมกัน */
    DECLARE @lock INT = (SELECT COUNT(*) FROM dbo.Rt_Unit WITH (UPDLOCK, HOLDLOCK)
                         WHERE UnitId IN (SELECT TRY_CAST(value AS INT) FROM STRING_SPLIT(ISNULL(@Units, N''), ',')));
    EXEC dbo.sp_Rt_CheckUnits @Units = @Units, @StartDate = @StartDate, @EndDate = @EndDate;
    DECLARE @days INT = DATEDIFF(DAY, @StartDate, @EndDate) + 1;
    /* ค่าเริ่ม : ค่าเช่า = รายเดือนเมื่อครบเดือน ส่วนที่เหลือคิดรายวัน · มัดจำรวมของเครื่อง · ค่าปรับต่อวัน = ค่าเช่ารายวันรวม */
    SELECT @Amount = ISNULL(@Amount, SUM((@days / 30) * u.MonthRate + (@days % 30) * u.DayRate)),
           @Deposit = ISNULL(@Deposit, SUM(u.Deposit)),
           @LateFeeDay = ISNULL(@LateFeeDay, SUM(u.DayRate))
    FROM dbo.Rt_Unit u WHERE u.UnitId IN (SELECT TRY_CAST(value AS INT) FROM STRING_SPLIT(@Units, ','));
    DECLARE @pfx NVARCHAR(10) = N'RT' + FORMAT(GETDATE(), 'yyMM') + N'-';
    DECLARE @seq INT = ISNULL((SELECT MAX(TRY_CAST(SUBSTRING(ContractNo, LEN(@pfx) + 1, 10) AS INT)) FROM dbo.Rt_Contract WITH (UPDLOCK, HOLDLOCK)
                               WHERE ContractNo LIKE @pfx + N'%'), 0) + 1;
    SET @ContractNo = @pfx + RIGHT(N'000' + CONVERT(NVARCHAR(10), @seq), 3);
    INSERT dbo.Rt_Contract (ContractNo, CustomerID, QNNo, StartDate, EndDate, Amount, Deposit, LateFeeDay, ContactName, Phone, DeliverTo, Note, CreatedBy)
    VALUES (@ContractNo, @CustomerID, NULLIF(@QNNo, N''), @StartDate, @EndDate, @Amount, @Deposit, @LateFeeDay,
            NULLIF(LTRIM(@ContactName), N''), NULLIF(LTRIM(@Phone), N''), NULLIF(LTRIM(@DeliverTo), N''), NULLIF(LTRIM(@Note), N''), @UserName);
    SET @ContractId = SCOPE_IDENTITY();
    INSERT dbo.Rt_ContractUnit (ContractId, UnitId)
    SELECT DISTINCT @ContractId, TRY_CAST(value AS INT) FROM STRING_SPLIT(@Units, ',') WHERE TRY_CAST(value AS INT) > 0;
    INSERT dbo.Rt_Hist (ContractId, Action, Detail, ChangedBy)
    VALUES (@ContractId, 'BOOK', CONCAT(@ContractNo, N' ', CONVERT(CHAR(10), @StartDate, 23), N'→', CONVERT(CHAR(10), @EndDate, 23)), @UserName);
    COMMIT;
END;
GO

/* ส่งเครื่องให้ลูกค้า : BOOKED → OUT ตรวจเครื่องซ้ำอีกครั้ง (อาจถูกส่งซ่อมหลังจอง) */
CREATE OR ALTER PROCEDURE dbo.sp_Rt_CheckOut
    @ContractId INT, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    DECLARE @st VARCHAR(10), @s DATE, @e DATE, @units NVARCHAR(MAX);
    SELECT @st = Status, @s = StartDate, @e = EndDate FROM dbo.Rt_Contract WITH (UPDLOCK, HOLDLOCK) WHERE ContractId = @ContractId;
    IF @st IS NULL THROW 52120, N'ไม่พบสัญญาเช่า', 1;
    IF @st <> 'BOOKED' THROW 52121, N'ส่งเครื่องได้เฉพาะสัญญาที่จองอยู่', 1;
    IF @s > DATEADD(DAY, 3, CAST(GETDATE() AS DATE)) THROW 52122, N'ส่งเครื่องก่อนวันเริ่มได้ไม่เกิน 3 วัน', 1;
    SELECT @units = STRING_AGG(CONVERT(NVARCHAR(MAX), UnitId), ',') FROM dbo.Rt_ContractUnit WHERE ContractId = @ContractId;
    EXEC dbo.sp_Rt_CheckUnits @Units = @units, @StartDate = @s, @EndDate = @e, @SkipContract = @ContractId;
    UPDATE dbo.Rt_Contract SET Status = 'OUT', OutAt = SYSDATETIME(), UpdatedBy = @UserName, UpdatedAt = SYSDATETIME() WHERE ContractId = @ContractId;
    UPDATE u SET Status = 'OUT', UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    FROM dbo.Rt_Unit u JOIN dbo.Rt_ContractUnit x ON x.UnitId = u.UnitId WHERE x.ContractId = @ContractId;
    INSERT dbo.Rt_Hist (ContractId, Action, ChangedBy) VALUES (@ContractId, 'OUT', @UserName);
    COMMIT;
END;
GO

/* รับเครื่องคืนทีละเครื่อง : OK = กลับมาว่าง · DAMAGED = ไปซ่อม / สอบเทียบ (MAINT) · LOST = เลิกใช้
   คืนครบทุกเครื่อง → สัญญา RETURNED บันทึกวันเกิน ค่าปรับ ค่าเสียหายรวม */
CREATE OR ALTER PROCEDURE dbo.sp_Rt_Return
    @ContractId INT, @UnitId INT, @Condition VARCHAR(10) = 'OK', @DamageNote NVARCHAR(500) = NULL, @DamageFee DECIMAL(18,2) = 0,
    @ReturnDate DATE = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @ReturnDate = ISNULL(@ReturnDate, CAST(GETDATE() AS DATE));
    IF @Condition NOT IN ('OK', 'DAMAGED', 'LOST') THROW 52123, N'สภาพเครื่องไม่ถูกต้อง', 1;
    IF @Condition <> 'OK' AND LEN(LTRIM(ISNULL(@DamageNote, N''))) < 3 THROW 52124, N'บอกความเสียหาย', 1;
    IF ISNULL(@DamageFee, 0) < 0 THROW 52103, N'ค่าเสียหายต้องไม่ติดลบ', 1;
    IF @ReturnDate > CAST(GETDATE() AS DATE) THROW 52125, N'วันคืนต้องไม่เกินวันนี้', 1;
    BEGIN TRAN;
    DECLARE @st VARCHAR(10), @s DATE, @e DATE, @late DECIMAL(18,2), @out DATETIME2(0);
    SELECT @st = Status, @s = StartDate, @e = EndDate, @late = LateFeeDay, @out = OutAt FROM dbo.Rt_Contract WITH (UPDLOCK, HOLDLOCK) WHERE ContractId = @ContractId;
    IF @st IS NULL THROW 52120, N'ไม่พบสัญญาเช่า', 1;
    IF @st <> 'OUT' THROW 52126, N'รับคืนได้เฉพาะสัญญาที่ส่งเครื่องแล้ว', 1;
    IF @ReturnDate < CAST(@out AS DATE) THROW 52127, N'วันคืนต้องไม่ก่อนวันส่งเครื่อง', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Rt_ContractUnit WHERE ContractId = @ContractId AND UnitId = @UnitId AND ReturnedAt IS NULL)
        THROW 52128, N'เครื่องนี้ไม่อยู่ในสัญญา หรือคืนแล้ว', 1;
    UPDATE dbo.Rt_ContractUnit SET ReturnedAt = CASE WHEN @ReturnDate = CAST(GETDATE() AS DATE) THEN SYSDATETIME() ELSE CAST(@ReturnDate AS DATETIME2(0)) END,
           Condition = @Condition, DamageNote = NULLIF(LTRIM(@DamageNote), N''), DamageFee = ISNULL(@DamageFee, 0)
    WHERE ContractId = @ContractId AND UnitId = @UnitId;
    UPDATE dbo.Rt_Unit SET Status = CASE @Condition WHEN 'OK' THEN 'AVAILABLE' WHEN 'DAMAGED' THEN 'MAINT' ELSE 'RETIRED' END,
           Note = CASE WHEN @Condition = 'OK' THEN Note ELSE LEFT(CONCAT(N'คืนจาก ', (SELECT ContractNo FROM dbo.Rt_Contract WHERE ContractId = @ContractId), N' : ', @DamageNote), 500) END,
           UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE UnitId = @UnitId;
    INSERT dbo.Rt_Hist (ContractId, UnitId, Action, Detail, ChangedBy)
    VALUES (@ContractId, @UnitId, 'RETURN', CONCAT(@Condition, N' ', CONVERT(CHAR(10), @ReturnDate, 23), CASE WHEN @DamageFee > 0 THEN N' ค่าเสียหาย ' + FORMAT(@DamageFee, 'N2') END), @UserName);
    IF NOT EXISTS (SELECT 1 FROM dbo.Rt_ContractUnit WHERE ContractId = @ContractId AND ReturnedAt IS NULL)
    BEGIN
        DECLARE @last DATE = (SELECT MAX(CAST(ReturnedAt AS DATE)) FROM dbo.Rt_ContractUnit WHERE ContractId = @ContractId);
        DECLARE @days INT = CASE WHEN @last > @e THEN DATEDIFF(DAY, @e, @last) ELSE 0 END;
        UPDATE dbo.Rt_Contract SET Status = 'RETURNED', ReturnedAt = SYSDATETIME(), LateDays = @days, LateFee = @days * @late,
               DamageFee = (SELECT SUM(DamageFee) FROM dbo.Rt_ContractUnit WHERE ContractId = @ContractId),
               UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
        WHERE ContractId = @ContractId;
        INSERT dbo.Rt_Hist (ContractId, Action, Detail, ChangedBy) VALUES (@ContractId, 'CLOSED', CONCAT(N'เกิน ', @days, N' วัน'), @UserName);
    END
    COMMIT;
END;
GO

/* ต่อสัญญา / เลื่อนวันคืน : ตรวจเครื่องว่างในช่วงใหม่ (ไม่นับสัญญานี้) */
CREATE OR ALTER PROCEDURE dbo.sp_Rt_Extend
    @ContractId INT, @EndDate DATE, @AddAmount DECIMAL(18,2) = 0, @Reason NVARCHAR(300) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF LEN(LTRIM(ISNULL(@Reason, N''))) < 3 THROW 52129, N'บอกเหตุผลที่เปลี่ยนวันคืน', 1;
    BEGIN TRAN;
    DECLARE @st VARCHAR(10), @s DATE, @e DATE, @units NVARCHAR(MAX);
    SELECT @st = Status, @s = StartDate, @e = EndDate FROM dbo.Rt_Contract WITH (UPDLOCK, HOLDLOCK) WHERE ContractId = @ContractId;
    IF @st IS NULL THROW 52120, N'ไม่พบสัญญาเช่า', 1;
    IF @st NOT IN ('BOOKED', 'OUT') THROW 52130, N'สัญญาปิดแล้ว', 1;
    IF @EndDate IS NULL OR @EndDate < @s THROW 52116, N'วันคืนต้องไม่ก่อนวันเริ่ม', 1;
    SELECT @units = STRING_AGG(CONVERT(NVARCHAR(MAX), UnitId), ',') FROM dbo.Rt_ContractUnit WHERE ContractId = @ContractId AND ReturnedAt IS NULL;
    IF @units IS NOT NULL AND @EndDate > @e
    BEGIN
        /* ช่วงที่เพิ่มต้องว่าง : ตรวจเฉพาะส่วนที่ต่อ เครื่องที่ส่งซ่อมระหว่างเช่าไม่เกิดที่นี่เพราะสถานะ OUT */
        DECLARE @from DATE = DATEADD(DAY, 1, @e);
        DECLARE @bad NVARCHAR(400);
        SELECT @bad = STRING_AGG(CONVERT(NVARCHAR(MAX), u.UnitCode + N' (' + c.ContractNo + N')'), N', ')
        FROM STRING_SPLIT(@units, ',') i JOIN dbo.Rt_Unit u ON u.UnitId = TRY_CAST(i.value AS INT)
        JOIN dbo.Rt_ContractUnit x ON x.UnitId = u.UnitId JOIN dbo.Rt_Contract c ON c.ContractId = x.ContractId
        WHERE c.ContractId <> @ContractId AND c.Status = 'BOOKED' AND c.StartDate <= @EndDate AND c.EndDate >= @from;
        IF @bad IS NOT NULL BEGIN SET @bad = N'เครื่องมีการจองต่อในช่วงที่ขอต่อ : ' + @bad; THROW 52113, @bad, 1; END
        SELECT @bad = STRING_AGG(CONVERT(NVARCHAR(MAX), u.UnitCode), N', ')
        FROM STRING_SPLIT(@units, ',') i JOIN dbo.Rt_Unit u ON u.UnitId = TRY_CAST(i.value AS INT) WHERE u.CalDue IS NULL OR u.CalDue < @EndDate;
        IF @bad IS NOT NULL BEGIN SET @bad = N'ใบรับรองหมดก่อนวันคืนใหม่ : ' + @bad; THROW 52114, @bad, 1; END
    END
    UPDATE dbo.Rt_Contract SET EndDate = @EndDate, Amount = Amount + ISNULL(@AddAmount, 0), UpdatedBy = @UserName, UpdatedAt = SYSDATETIME() WHERE ContractId = @ContractId;
    INSERT dbo.Rt_Hist (ContractId, Action, Detail, ChangedBy)
    VALUES (@ContractId, 'EXTEND', CONCAT(CONVERT(CHAR(10), @e, 23), N'→', CONVERT(CHAR(10), @EndDate, 23), N' +', FORMAT(ISNULL(@AddAmount, 0), 'N2'), N' : ', @Reason), @UserName);
    COMMIT;
END;
GO

/* ยกเลิก : เฉพาะสัญญาที่ยังจองอยู่ ต้องมีเหตุผล */
CREATE OR ALTER PROCEDURE dbo.sp_Rt_Cancel
    @ContractId INT, @Reason NVARCHAR(300), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF LEN(LTRIM(ISNULL(@Reason, N''))) < 3 THROW 52129, N'บอกเหตุผลที่ยกเลิก', 1;
    BEGIN TRAN;
    DECLARE @st VARCHAR(10) = (SELECT Status FROM dbo.Rt_Contract WITH (UPDLOCK, HOLDLOCK) WHERE ContractId = @ContractId);
    IF @st IS NULL THROW 52120, N'ไม่พบสัญญาเช่า', 1;
    IF @st <> 'BOOKED' THROW 52121, N'ยกเลิกได้เฉพาะสัญญาที่ยังไม่ส่งเครื่อง', 1;
    UPDATE dbo.Rt_Contract SET Status = 'CANCELLED', CancelReason = LTRIM(@Reason), UpdatedBy = @UserName, UpdatedAt = SYSDATETIME() WHERE ContractId = @ContractId;
    INSERT dbo.Rt_Hist (ContractId, Action, Detail, ChangedBy) VALUES (@ContractId, 'CANCEL', @Reason, @UserName);
    COMMIT;
END;
GO

/* ใส่เลขใบแจ้งหนี้ที่เรียกเก็บค่าปรับ / ค่าเสียหาย (ออกใน CalLAB) */
CREATE OR ALTER PROCEDURE dbo.sp_Rt_SetInvoice
    @ContractId INT, @InvoiceNo NVARCHAR(30), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM dbo.Rt_Contract WHERE ContractId = @ContractId AND Status = 'RETURNED') THROW 52126, N'ใส่เลขใบแจ้งหนี้ได้เมื่อคืนเครื่องครบแล้ว', 1;
    UPDATE dbo.Rt_Contract SET InvoiceNo = NULLIF(LTRIM(RTRIM(@InvoiceNo)), N''), UpdatedBy = @UserName, UpdatedAt = SYSDATETIME() WHERE ContractId = @ContractId;
    INSERT dbo.Rt_Hist (ContractId, Action, Detail, ChangedBy) VALUES (@ContractId, 'INVOICE', @InvoiceNo, @UserName);
END;
GO
