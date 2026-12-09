/* งานอบรมที่ทำจากหน้าจอได้ : แก้ / เลื่อน / ยกเลิกรุ่น, เปลี่ยนตัวผู้เรียน, ย้ายรุ่น, ถอนตัว
   ล็อกราคาตามรุ่น, ส่วนลดต้องอนุมัติ, ตรวจวงเงินและหนี้เกินกำหนด
   ออกใบประกาศได้เมื่ออบรมจบและเช็คชื่อครบ, แก้คะแนนหลังปิดรุ่นต้องยกเลิกใบประกาศก่อน
   เข้าเรียนรายวัน, ลิงก์แบบประเมิน, ตรวจเลขใบประกาศ
   รันซ้ำได้  ต้องมี Training_Management.sql, Finance_Collect.sql, Crm_Activity.sql */
SET NOCOUNT ON;
GO

IF NOT EXISTS (SELECT 1 FROM dbo.Tr_Setting WHERE SettingKey = 'CancelFreeDays')
    INSERT dbo.Tr_Setting (SettingKey, SettingValue) VALUES ('CancelFreeDays', '7');
IF NOT EXISTS (SELECT 1 FROM dbo.Tr_Setting WHERE SettingKey = 'AttendPct')
    INSERT dbo.Tr_Setting (SettingKey, SettingValue) VALUES ('AttendPct', '80');
GO

IF COL_LENGTH('dbo.Tr_Attendee', 'Status') IS NULL
    ALTER TABLE dbo.Tr_Attendee ADD Status CHAR(1) NOT NULL CONSTRAINT DF_Tr_Attendee_Status DEFAULT 'A';
GO
IF COL_LENGTH('dbo.Tr_Attendee', 'ChangeNote') IS NULL
    ALTER TABLE dbo.Tr_Attendee ADD ChangeNote NVARCHAR(200) NULL;
GO
IF COL_LENGTH('dbo.Tr_Registration', 'ListAmount') IS NULL
    ALTER TABLE dbo.Tr_Registration ADD ListAmount DECIMAL(12,2) NULL;
GO
IF COL_LENGTH('dbo.Tr_Registration', 'AskAmount') IS NULL
    ALTER TABLE dbo.Tr_Registration ADD AskAmount DECIMAL(12,2) NULL;
GO
IF COL_LENGTH('dbo.Tr_Registration', 'DiscountStatus') IS NULL
    ALTER TABLE dbo.Tr_Registration ADD DiscountStatus CHAR(1) NULL;
GO
IF COL_LENGTH('dbo.Tr_Registration', 'DiscountReason') IS NULL
    ALTER TABLE dbo.Tr_Registration ADD DiscountReason NVARCHAR(200) NULL;
GO
IF COL_LENGTH('dbo.Tr_Registration', 'DiscountBy') IS NULL
    ALTER TABLE dbo.Tr_Registration ADD DiscountBy NVARCHAR(100) NULL;
GO
IF COL_LENGTH('dbo.Tr_Registration', 'VatAmt') IS NULL
    ALTER TABLE dbo.Tr_Registration ADD VatAmt DECIMAL(12,2) NOT NULL CONSTRAINT DF_Tr_Reg_Vat DEFAULT 0;
GO
IF COL_LENGTH('dbo.Tr_Registration', 'WhtAmt') IS NULL
    ALTER TABLE dbo.Tr_Registration ADD WhtAmt DECIMAL(12,2) NOT NULL CONSTRAINT DF_Tr_Reg_Wht DEFAULT 0;
GO

IF OBJECT_ID('dbo.Tr_AttendDay') IS NULL
CREATE TABLE dbo.Tr_AttendDay (
    AttendeeId INT NOT NULL REFERENCES dbo.Tr_Attendee(AttendeeId) ON DELETE CASCADE,
    DayNo      TINYINT NOT NULL,
    Present    BIT NOT NULL,
    PRIMARY KEY (AttendeeId, DayNo)
);
GO

IF OBJECT_ID('dbo.Tr_CertVoid') IS NULL
CREATE TABLE dbo.Tr_CertVoid (
    VoidId     INT IDENTITY PRIMARY KEY,
    AttendeeId INT NOT NULL,
    CertNo     VARCHAR(20) NOT NULL,
    Reason     NVARCHAR(200) NOT NULL,
    VoidBy     NVARCHAR(100) NULL,
    VoidAt     DATETIME2(0) NOT NULL DEFAULT SYSDATETIME()
);
GO

IF OBJECT_ID('dbo.Tr_EvalLink') IS NULL
CREATE TABLE dbo.Tr_EvalLink (
    Token   CHAR(32) NOT NULL PRIMARY KEY,
    ClassNo VARCHAR(20) NOT NULL,
    Expires DATE NOT NULL
);
GO

/* นับเฉพาะผู้เรียนที่ยังไม่ถอนตัว */
CREATE OR ALTER VIEW dbo.v_Tr_ClassSummary AS
SELECT c.ClassNo, c.StartDate, c.EndDate, c.ClassType, c.Status, co.CourseCode, co.CourseName, c.Venue, t.TrainerName, c.Seats, c.CustomerId,
       ISNULL(r.Pax, 0) Pax,
       CAST(CASE WHEN c.Seats > 0 THEN ISNULL(r.Pax, 0) * 100.0 / c.Seats END AS DECIMAL(5,1)) FillPct,
       CASE WHEN c.Status = 'CANCEL' THEN 0 ELSE ISNULL(r.Amt, 0) END Revenue,
       ISNULL(a.Attended, 0) Attended, ISNULL(a.Passed, 0) Passed, a.AvgScore,
       CASE WHEN c.Status = 'OPEN' AND c.ClassType = 'P' AND ISNULL(r.Pax, 0) < c.Seats * 0.5
                 AND DATEDIFF(DAY, CAST(GETDATE() AS DATE), c.StartDate) BETWEEN 0 AND 21 THEN 1 ELSE 0 END LowFillWarning
FROM dbo.Tr_Class c
JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
LEFT JOIN dbo.Tr_Trainer t ON t.TrainerId = c.TrainerId
OUTER APPLY (
    SELECT Pax = (SELECT COUNT(*) FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
                  WHERE g.ClassNo = c.ClassNo AND x.Status = 'A'),
           Amt = (SELECT SUM(Amount) FROM dbo.Tr_Registration WHERE ClassNo = c.ClassNo)
) r
OUTER APPLY (
    SELECT SUM(CASE WHEN x.Attended = 1 THEN 1 ELSE 0 END) Attended,
           SUM(CASE WHEN x.CertNo IS NOT NULL THEN 1 ELSE 0 END) Passed,
           CAST(AVG(x.Score) AS DECIMAL(5,1)) AvgScore
    FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
    WHERE g.ClassNo = c.ClassNo AND x.Status = 'A'
) a;
GO

/* แก้กำหนดการของรุ่นที่ยังเปิดอยู่ ไม่เปลี่ยนยอดที่ลงทะเบียนไปแล้ว */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_SaveClass
    @ClassNo VARCHAR(20), @StartDate DATE, @Days TINYINT, @Venue NVARCHAR(200) = NULL,
    @TrainerId INT = NULL, @Seats SMALLINT = NULL, @Price DECIMAL(12,2) = NULL, @User NVARCHAR(50) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @st VARCHAR(10), @pax INT;
    SELECT @st = Status FROM dbo.Tr_Class WHERE ClassNo = @ClassNo;
    IF @st IS NULL THROW 50124, N'ไม่พบรุ่นอบรม', 1;
    IF @st <> 'OPEN' THROW 50150, N'แก้ได้เฉพาะรุ่นที่ยังเปิดรับ', 1;
    IF @StartDate IS NULL OR @Days IS NULL OR @Days < 1 OR @Days > 30 THROW 50151, N'วันเริ่มหรือจำนวนวันไม่ถูกต้อง', 1;
    SELECT @pax = COUNT(*) FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
    WHERE g.ClassNo = @ClassNo AND x.Status = 'A';
    IF @Seats IS NOT NULL AND @Seats < @pax THROW 50152, N'ที่นั่งน้อยกว่าผู้เรียนที่ลงไว้แล้ว', 1;
    IF @Price IS NOT NULL AND @Price < 0 THROW 50153, N'ราคาติดลบไม่ได้', 1;
    IF @TrainerId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Tr_Trainer WHERE TrainerId = @TrainerId)
        THROW 50117, N'ไม่พบวิทยากร', 1;
    UPDATE dbo.Tr_Class
       SET StartDate = @StartDate, Days = @Days, Venue = NULLIF(LTRIM(@Venue), N''),
           TrainerId = @TrainerId, Seats = ISNULL(@Seats, Seats), Price = ISNULL(@Price, Price)
     WHERE ClassNo = @ClassNo;
END
GO

/* ยกเลิกรุ่น แจ้ง Sale เจ้าของลูกค้า และย้ายผู้เรียนรุ่น Public ไปรุ่นถัดไปที่ที่นั่งพอ */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_CancelClass
    @ClassNo VARCHAR(20), @Reason NVARCHAR(200), @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    IF NULLIF(LTRIM(@Reason), N'') IS NULL THROW 50154, N'กรุณาระบุเหตุผลที่ยกเลิก', 1;
    DECLARE @st VARCHAR(10), @course INT, @type CHAR(1), @next VARCHAR(20), @moved INT = 0, @left INT = 0;
    SELECT @st = Status, @course = CourseId, @type = ClassType FROM dbo.Tr_Class WHERE ClassNo = @ClassNo;
    IF @st IS NULL THROW 50124, N'ไม่พบรุ่นอบรม', 1;
    IF @st <> 'OPEN' THROW 50155, N'ยกเลิกได้เฉพาะรุ่นที่ยังเปิดรับ', 1;
    IF EXISTS (SELECT 1 FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
               WHERE g.ClassNo = @ClassNo AND x.CertNo IS NOT NULL)
        THROW 50156, N'มีใบประกาศแล้ว ยกเลิกรุ่นไม่ได้', 1;

    SELECT TOP (1) @next = n.ClassNo
    FROM dbo.Tr_Class n
    WHERE n.CourseId = @course AND n.Status = 'OPEN' AND n.ClassType = 'P' AND n.ClassNo <> @ClassNo
      AND n.StartDate >= CAST(GETDATE() AS DATE)
    ORDER BY n.StartDate;

    BEGIN TRAN;
        DECLARE @reg INT, @pax INT, @used INT, @seats SMALLINT;
        DECLARE cur CURSOR LOCAL FAST_FORWARD FOR
            SELECT g.RegId, COUNT(*) FROM dbo.Tr_Registration g
            JOIN dbo.Tr_Attendee x ON x.RegId = g.RegId AND x.Status = 'A'
            WHERE g.ClassNo = @ClassNo GROUP BY g.RegId;
        OPEN cur;
        FETCH NEXT FROM cur INTO @reg, @pax;
        WHILE @@FETCH_STATUS = 0
        BEGIN
            SET @used = 0; SET @seats = NULL;
            IF @type = 'P' AND @next IS NOT NULL
                SELECT @seats = Seats,
                       @used = (SELECT COUNT(*) FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
                                WHERE g.ClassNo = @next AND x.Status = 'A')
                FROM dbo.Tr_Class WHERE ClassNo = @next;
            IF @type = 'P' AND @next IS NOT NULL AND @used + @pax <= @seats
            BEGIN
                UPDATE dbo.Tr_Registration SET ClassNo = @next WHERE RegId = @reg;
                SET @moved += @pax;
            END
            ELSE SET @left += @pax;
            FETCH NEXT FROM cur INTO @reg, @pax;
        END
        CLOSE cur; DEALLOCATE cur;

        UPDATE dbo.Tr_Class SET Status = 'CANCEL', CancelReason = LEFT(LTRIM(@Reason), 200) WHERE ClassNo = @ClassNo;

        IF OBJECT_ID('dbo.Crm_Activity') IS NOT NULL
            INSERT dbo.Crm_Activity (CustomerNo, Kind, ActDate, Subject, Detail, NextDate, NextAction, SaleName, CreatedBy)
            SELECT DISTINCT g.CustomerId, 'NOTE', CAST(GETDATE() AS DATE),
                   N'รุ่นอบรม ' + @ClassNo + N' ยกเลิก',
                   LEFT(LTRIM(@Reason) + CASE WHEN @next IS NULL THEN N' ยังไม่มีรุ่นถัดไป'
                        WHEN g.ClassNo = @next THEN N' ย้ายไปรุ่น ' + @next ELSE N' ที่นั่งรุ่นถัดไปไม่พอ' END, 2000),
                   CAST(GETDATE() AS DATE), N'แจ้งลูกค้าเรื่องการยกเลิกหรือเลื่อนรุ่น',
                   sp.SaleName, ISNULL(@User, N'ระบบ')
            FROM dbo.Tr_Registration g
            LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = g.CustomerId
            LEFT JOIN dbo.Kpi_SalesPerson sp ON sp.SaleID = p.SaleID
            WHERE g.ClassNo IN (@ClassNo, @next) AND (g.ClassNo = @ClassNo OR @moved > 0);

        IF OBJECT_ID('dbo.Sys_Notify') IS NOT NULL
            INSERT dbo.Sys_Notify (LoginName, Kind, Title, Body, Href, DocRef, Source)
            SELECT DISTINCT u.LoginName, 'TRAIN_CANCEL',
                   N'รุ่นอบรมยกเลิก ' + @ClassNo,
                   LEFT(LTRIM(@Reason), 500),
                   N'/training/today.html',
                   @ClassNo + N':' + g.CustomerId,
                   'SYS'
            FROM dbo.Tr_Registration g
            JOIN dbo.Cus_Party p ON p.CustomerNo = g.CustomerId
            JOIN dbo.Kpi_SalesPerson s ON s.SaleID = p.SaleID
            JOIN dbo.Sys_User u ON u.IsActive = 1
             AND REPLACE(REPLACE(LOWER(u.SaleName), N' ', N''), N'.', N'') = REPLACE(REPLACE(LOWER(s.SaleName), N' ', N''), N'.', N'')
            WHERE g.ClassNo IN (@ClassNo, @next);
    COMMIT;
    SELECT Moved = @moved, LeftBehind = @left, NextClass = @next;
END
GO

/* ลงทะเบียน : ราคาตามรุ่นเท่านั้น ผู้แนะนำต้องเป็น Sale ในระบบ ตรวจวงเงินและหนี้เกินกำหนด */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_Register
    @ClassNo VARCHAR(20), @CustomerId VARCHAR(20), @Names NVARCHAR(MAX), @Source VARCHAR(5) = 'TEAM',
    @ReferSaleName NVARCHAR(100) = NULL, @Amount DECIMAL(12,2) = NULL, @AllowOverbook BIT = 0,
    @AllowOverdue BIT = 0, @RegId INT = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @n INT = (SELECT COUNT(*) FROM OPENJSON(@Names)), @seats SMALLINT, @type CHAR(1), @price DECIMAL(12,2), @pax INT, @list DECIMAL(12,2);
    IF @n IS NULL OR @n < 1 THROW 50157, N'ต้องมีชื่อผู้เข้าอบรม', 1;
    SELECT @seats = Seats, @type = ClassType, @price = Price FROM dbo.Tr_Class WHERE ClassNo = @ClassNo AND Status = 'OPEN';
    IF @seats IS NULL THROW 50101, N'รอบอบรมไม่เปิดรับ', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Cus_Party WHERE CustomerNo = @CustomerId AND IsActive = 1)
        THROW 50158, N'ไม่พบลูกค้า หรือรหัสนี้ปิดไปแล้ว', 1;
    SELECT @pax = COUNT(*) FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
    WHERE g.ClassNo = @ClassNo AND x.Status = 'A';
    IF @type = 'P' AND @pax + @n > @seats AND ISNULL(@AllowOverbook, 0) = 0 THROW 50102, N'ที่นั่งไม่พอ', 1;
    SET @list = CASE WHEN @type = 'P' THEN @price * @n ELSE @price END;
    IF @ReferSaleName IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM dbo.Kpi_SalesPerson s WHERE s.IsActive = 1
          AND REPLACE(REPLACE(LOWER(s.SaleName), N' ', N''), N'.', N'') = REPLACE(REPLACE(LOWER(@ReferSaleName), N' ', N''), N'.', N''))
        THROW 50159, N'ผู้แนะนำต้องเป็นชื่อ Sale ในระบบ', 1;
    EXEC dbo.sp_Cus_AssertCredit @CustomerId, @list, NULL;
    IF ISNULL(@AllowOverdue, 0) = 0 AND EXISTS (
        SELECT 1 FROM dbo.v_Ac_OpenInvoice o WHERE o.CustomerID = @CustomerId AND o.IsOver = 1)
        THROW 50160, N'ลูกค้ามีหนี้เกินกำหนด ลงทะเบียนไม่ได้', 1;
    /* ยอดจากหน้าจอใช้ไม่ได้ ต้องเป็นราคาตามรุ่น */
    BEGIN TRAN;
        INSERT dbo.Tr_Registration (ClassNo, CustomerId, Source, ReferSaleName, Amount, ListAmount)
        VALUES (@ClassNo, @CustomerId, @Source, @ReferSaleName, @list, @list);
        SET @RegId = SCOPE_IDENTITY();
        INSERT dbo.Tr_Attendee (RegId, FullName, Position, Email)
        SELECT @RegId, j.name, j.position, j.email
        FROM OPENJSON(@Names) WITH (name NVARCHAR(150), position NVARCHAR(100), email VARCHAR(150)) j
        WHERE NULLIF(LTRIM(j.name), N'') IS NOT NULL;
        UPDATE f SET FollowStatus = 'W', UpdatedAt = SYSDATETIME()
          FROM dbo.Tr_LeadFollow f JOIN dbo.Tr_Class c ON c.ClassNo = @ClassNo
         WHERE f.CustomerId = @CustomerId AND f.CourseId = c.CourseId;
    COMMIT;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Tr_AskDiscount
    @RegId INT, @Amount DECIMAL(12,2), @Reason NVARCHAR(200), @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @now DECIMAL(12,2), @pay VARCHAR(5);
    IF NULLIF(LTRIM(@Reason), N'') IS NULL THROW 50161, N'กรุณาระบุเหตุผลส่วนลด', 1;
    SELECT @now = Amount, @pay = PayStatus FROM dbo.Tr_Registration WHERE RegId = @RegId;
    IF @now IS NULL THROW 50611, N'ไม่พบการลงทะเบียน', 1;
    IF @pay = 'PAID' THROW 50162, N'รับเงินแล้ว ลดราคาไม่ได้', 1;
    IF @Amount IS NULL OR @Amount < 0 OR @Amount >= @now THROW 50163, N'ยอดส่วนลดต้องน้อยกว่าราคาตามรุ่น', 1;
    UPDATE dbo.Tr_Registration
       SET AskAmount = @Amount, DiscountStatus = 'P', DiscountReason = LEFT(LTRIM(@Reason), 200), DiscountBy = @User
     WHERE RegId = @RegId;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Tr_ApproveDiscount
    @RegId INT, @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @ask DECIMAL(12,2), @by NVARCHAR(100), @st CHAR(1);
    SELECT @ask = AskAmount, @by = DiscountBy, @st = DiscountStatus FROM dbo.Tr_Registration WHERE RegId = @RegId;
    IF @st <> 'P' OR @ask IS NULL THROW 50164, N'ไม่มีคำขอลดราคาที่รออนุมัติ', 1;
    IF @by IS NOT NULL AND @User IS NOT NULL
       AND REPLACE(REPLACE(LOWER(@by), N' ', N''), N'.', N'') = REPLACE(REPLACE(LOWER(@User), N' ', N''), N'.', N'')
        THROW 50165, N'อนุมัติส่วนลดของตัวเองไม่ได้', 1;
    UPDATE dbo.Tr_Registration SET Amount = @ask, DiscountStatus = 'A' WHERE RegId = @RegId AND DiscountStatus = 'P';
END
GO

/* เปลี่ยนชื่อ ส่งคนแทน ย้ายรุ่น หรือถอนตัว  ถอนก่อนกี่วันได้คืนเต็ม ตั้งที่ CancelFreeDays */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_ChangeAttendee
    @AttendeeId INT, @Action VARCHAR(10), @FullName NVARCHAR(150) = NULL, @Position NVARCHAR(100) = NULL,
    @Email VARCHAR(150) = NULL, @ToClass VARCHAR(20) = NULL, @Reason NVARCHAR(200) = NULL, @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @reg INT, @class VARCHAR(20), @course INT, @start DATE, @st CHAR(1), @cert VARCHAR(20), @clsSt VARCHAR(10);
    SELECT @reg = x.RegId, @class = g.ClassNo, @course = c.CourseId, @start = c.StartDate, @st = x.Status,
           @cert = x.CertNo, @clsSt = c.Status
    FROM dbo.Tr_Attendee x
    JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
    JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    WHERE x.AttendeeId = @AttendeeId;
    IF @reg IS NULL THROW 50113, N'ไม่พบผู้เข้าอบรม', 1;
    IF @st <> 'A' THROW 50166, N'ผู้เรียนคนนี้ถอนตัวไปแล้ว', 1;
    IF @cert IS NOT NULL THROW 50167, N'ออกใบประกาศแล้ว ต้องยกเลิกใบประกาศก่อน', 1;
    IF @clsSt = 'DONE' THROW 50142, N'ปิดรุ่นแล้ว ต้องยกเลิกใบประกาศก่อนแก้ผล', 1;
    IF NULLIF(LTRIM(@Reason), N'') IS NULL THROW 50168, N'กรุณาระบุเหตุผล', 1;
    SET @Action = UPPER(@Action);

    IF @Action = 'NAME'
    BEGIN
        IF NULLIF(LTRIM(@FullName), N'') IS NULL THROW 50169, N'กรุณาระบุชื่อ', 1;
        UPDATE dbo.Tr_Attendee
           SET FullName = LEFT(LTRIM(@FullName), 150),
               Position = COALESCE(LEFT(NULLIF(LTRIM(@Position), N''), 100), Position),
               Email = COALESCE(NULLIF(LTRIM(@Email), ''), Email),
               ChangeNote = LEFT(LTRIM(@Reason), 200)
         WHERE AttendeeId = @AttendeeId;
        RETURN;
    END

    IF @Action = 'MOVE'
    BEGIN
        DECLARE @toCourse INT, @toSt VARCHAR(10), @toType CHAR(1), @seats SMALLINT, @used INT, @share DECIMAL(12,2), @alive INT, @price DECIMAL(12,2);
        SELECT @toCourse = CourseId, @toSt = Status, @toType = ClassType, @seats = Seats, @price = Price
        FROM dbo.Tr_Class WHERE ClassNo = @ToClass;
        IF @toSt IS NULL OR @toSt <> 'OPEN' THROW 50170, N'รุ่นปลายทางไม่เปิดรับ', 1;
        IF @toCourse <> @course THROW 50171, N'ย้ายได้เฉพาะรุ่นหลักสูตรเดียวกัน', 1;
        IF @ToClass = @class THROW 50172, N'เป็นรุ่นเดิม', 1;
        SELECT @used = COUNT(*) FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
        WHERE g.ClassNo = @ToClass AND x.Status = 'A';
        IF @toType = 'P' AND @used + 1 > @seats THROW 50102, N'ที่นั่งไม่พอ', 1;
        SELECT @alive = COUNT(*) FROM dbo.Tr_Attendee WHERE RegId = @reg AND Status = 'A';
        SELECT @share = CASE WHEN @alive > 0 THEN Amount / @alive ELSE 0 END FROM dbo.Tr_Registration WHERE RegId = @reg;
        BEGIN TRAN;
            IF @alive = 1
                UPDATE dbo.Tr_Registration SET ClassNo = @ToClass WHERE RegId = @reg;
            ELSE
            BEGIN
                DECLARE @cid VARCHAR(20), @src VARCHAR(5), @ref NVARCHAR(100), @new INT;
                SELECT @cid = CustomerId, @src = Source, @ref = ReferSaleName FROM dbo.Tr_Registration WHERE RegId = @reg;
                INSERT dbo.Tr_Registration (ClassNo, CustomerId, Source, ReferSaleName, Amount, ListAmount)
                VALUES (@ToClass, @cid, @src, @ref, CASE WHEN @toType = 'P' THEN @price ELSE @share END, CASE WHEN @toType = 'P' THEN @price ELSE @share END);
                SET @new = SCOPE_IDENTITY();
                UPDATE dbo.Tr_Attendee SET RegId = @new, ChangeNote = LEFT(LTRIM(@Reason), 200) WHERE AttendeeId = @AttendeeId;
                UPDATE dbo.Tr_Registration SET Amount = Amount - @share, ListAmount = ISNULL(ListAmount, Amount) - @share WHERE RegId = @reg;
            END
            UPDATE dbo.Tr_Attendee SET ChangeNote = LEFT(N'ย้ายรุ่น: ' + LTRIM(@Reason), 200) WHERE AttendeeId = @AttendeeId;
        COMMIT;
        RETURN;
    END

    IF @Action = 'CANCEL'
    BEGIN
        DECLARE @free INT = ISNULL((SELECT TRY_CAST(SettingValue AS INT) FROM dbo.Tr_Setting WHERE SettingKey = 'CancelFreeDays'), 7);
        DECLARE @days INT = DATEDIFF(DAY, CAST(GETDATE() AS DATE), @start);
        DECLARE @head DECIMAL(12,2), @n INT, @refund DECIMAL(12,2);
        SELECT @n = COUNT(*) FROM dbo.Tr_Attendee WHERE RegId = @reg AND Status = 'A';
        SELECT @head = CASE WHEN @n > 0 THEN Amount / @n ELSE 0 END FROM dbo.Tr_Registration WHERE RegId = @reg;
        SET @refund = CASE WHEN @days >= @free THEN @head ELSE 0 END;
        UPDATE dbo.Tr_Attendee SET Status = 'W', ChangeNote = LEFT(LTRIM(@Reason), 200) WHERE AttendeeId = @AttendeeId;
        UPDATE dbo.Tr_Registration SET Amount = CASE WHEN Amount - @refund < 0 THEN 0 ELSE Amount - @refund END WHERE RegId = @reg;
        RETURN;
    END
    ;THROW 50173, N'ไม่รู้จักรายการที่ขอแก้', 1;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Tr_SaveAttendance
    @ClassNo VARCHAR(20), @DayNo TINYINT, @Rows NVARCHAR(MAX)
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @days TINYINT, @st VARCHAR(10), @pct INT;
    SELECT @days = Days, @st = Status FROM dbo.Tr_Class WHERE ClassNo = @ClassNo;
    IF @st IS NULL THROW 50124, N'ไม่พบรุ่นอบรม', 1;
    IF @st = 'DONE' THROW 50142, N'ปิดรุ่นแล้ว ต้องยกเลิกใบประกาศก่อนแก้ผล', 1;
    IF @st = 'CANCEL' THROW 50174, N'รุ่นนี้ยกเลิกแล้ว', 1;
    IF @DayNo IS NULL OR @DayNo < 1 OR @DayNo > @days THROW 50175, N'วันที่เข้าเรียนไม่อยู่ในช่วงของรุ่น', 1;
    IF ISJSON(@Rows) <> 1 THROW 50125, N'ผลอบรมไม่ถูกต้อง', 1;
    SET @pct = ISNULL((SELECT TRY_CAST(SettingValue AS INT) FROM dbo.Tr_Setting WHERE SettingKey = 'AttendPct'), 80);
    MERGE dbo.Tr_AttendDay AS t
    USING (
        SELECT j.id AttendeeId, CASE WHEN j.present IN ('1', 'true') THEN 1 ELSE 0 END Present
        FROM OPENJSON(@Rows) WITH (id INT '$.id', present NVARCHAR(5) '$.present') j
        JOIN dbo.Tr_Attendee x ON x.AttendeeId = j.id
        JOIN dbo.Tr_Registration g ON g.RegId = x.RegId AND g.ClassNo = @ClassNo
        WHERE x.Status = 'A' AND x.CertNo IS NULL
    ) s ON t.AttendeeId = s.AttendeeId AND t.DayNo = @DayNo
    WHEN MATCHED THEN UPDATE SET Present = s.Present
    WHEN NOT MATCHED THEN INSERT (AttendeeId, DayNo, Present) VALUES (s.AttendeeId, @DayNo, s.Present);

    UPDATE x
       SET Attended = CASE WHEN d.N * 100 >= @days * @pct THEN 1 ELSE 0 END
    FROM dbo.Tr_Attendee x
    JOIN dbo.Tr_Registration g ON g.RegId = x.RegId AND g.ClassNo = @ClassNo
    JOIN (SELECT AttendeeId, N = SUM(CASE WHEN Present = 1 THEN 1 ELSE 0 END) FROM dbo.Tr_AttendDay GROUP BY AttendeeId) d
      ON d.AttendeeId = x.AttendeeId
    WHERE x.Status = 'A' AND x.CertNo IS NULL;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Tr_SetResult
    @AttendeeId INT, @Attended BIT, @Score DECIMAL(5,1) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (
        SELECT 1 FROM dbo.Tr_Attendee x
        JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
        JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
        WHERE x.AttendeeId = @AttendeeId AND (c.Status = 'DONE' OR x.CertNo IS NOT NULL))
        THROW 50142, N'ปิดรุ่นแล้ว ต้องยกเลิกใบประกาศก่อนแก้ผล', 1;
    UPDATE dbo.Tr_Attendee SET Attended = @Attended, Score = @Score WHERE AttendeeId = @AttendeeId AND Status = 'A';
    IF @@ROWCOUNT = 0 THROW 50113, N'ไม่พบผู้เข้าอบรม', 1;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Tr_SaveResults
    @ClassNo VARCHAR(20), @Rows NVARCHAR(MAX)
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM dbo.Tr_Class WHERE ClassNo = @ClassNo) THROW 50124, N'ไม่พบรุ่นอบรม', 1;
    IF EXISTS (SELECT 1 FROM dbo.Tr_Class WHERE ClassNo = @ClassNo AND Status = 'DONE')
        THROW 50142, N'ปิดรุ่นแล้ว ต้องยกเลิกใบประกาศก่อนแก้ผล', 1;
    IF ISJSON(@Rows) <> 1 THROW 50125, N'ผลอบรมไม่ถูกต้อง', 1;
    IF EXISTS (
        SELECT 1 FROM dbo.Tr_Attendee x
        JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
        JOIN OPENJSON(@Rows) WITH (id INT '$.id') j ON j.id = x.AttendeeId
        WHERE g.ClassNo = @ClassNo AND x.CertNo IS NOT NULL)
        THROW 50143, N'ผู้เรียนคนนี้มีใบประกาศแล้ว ต้องยกเลิกใบประกาศก่อนแก้คะแนน', 1;
    UPDATE x
       SET Attended = CASE WHEN EXISTS (SELECT 1 FROM dbo.Tr_AttendDay d WHERE d.AttendeeId = x.AttendeeId) THEN x.Attended
                           ELSE CASE j.attended WHEN '' THEN NULL WHEN '1' THEN 1 WHEN '0' THEN 0 ELSE x.Attended END END,
           Score = TRY_CONVERT(DECIMAL(5, 1), NULLIF(j.score, '')),
           Position = LEFT(NULLIF(LTRIM(RTRIM(j.position)), ''), 100)
    FROM dbo.Tr_Attendee x
    JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
    JOIN OPENJSON(@Rows) WITH (id INT '$.id', attended NVARCHAR(5) '$.attended', score NVARCHAR(20) '$.score', position NVARCHAR(100) '$.position') j
      ON j.id = x.AttendeeId
    WHERE g.ClassNo = @ClassNo AND x.Status = 'A';
END
GO

/* ออกใบประกาศเมื่อวันจบผ่านแล้ว และเช็คชื่อครบทุกคนที่ยังไม่ถอนตัว */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_IssueCertificates
    @ClassNo VARCHAR(20)
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @pass DECIMAL(5,1) = (SELECT CAST(SettingValue AS DECIMAL(5,1)) FROM dbo.Tr_Setting WHERE SettingKey = 'PassScore');
    DECLARE @end DATE, @valid TINYINT, @yy CHAR(2), @last INT, @st VARCHAR(10);
    SELECT @end = c.EndDate, @valid = co.CertValidYears, @yy = RIGHT(CAST(YEAR(c.StartDate) AS VARCHAR), 2), @st = c.Status
    FROM dbo.Tr_Class c JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId WHERE c.ClassNo = @ClassNo;
    IF @end IS NULL THROW 50124, N'ไม่พบรุ่นอบรม', 1;
    IF @st = 'CANCEL' THROW 50174, N'รุ่นนี้ยกเลิกแล้ว', 1;
    IF @end > CAST(GETDATE() AS DATE) THROW 50140, N'อบรมยังไม่จบ ออกใบประกาศไม่ได้', 1;
    IF NOT EXISTS (
        SELECT 1 FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
        WHERE g.ClassNo = @ClassNo AND x.Status = 'A')
        THROW 50180, N'ยังไม่มีผู้เรียน ออกใบประกาศไม่ได้', 1;
    IF EXISTS (
        SELECT 1 FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
        WHERE g.ClassNo = @ClassNo AND x.Status = 'A' AND x.Attended IS NULL)
        THROW 50141, N'ยังมีผู้เรียนที่ไม่ได้บันทึกว่ามาหรือขาด', 1;
    BEGIN TRAN;
        SELECT @last = ISNULL(MAX(CAST(RIGHT(CertNo, 5) AS INT)), 0) FROM dbo.Tr_Attendee WITH (TABLOCKX) WHERE CertNo LIKE 'PCT' + @yy + '-%';
        WITH t AS (
            SELECT x.*, ROW_NUMBER() OVER (ORDER BY x.AttendeeId) rn
            FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
            WHERE g.ClassNo = @ClassNo AND x.CertNo IS NULL AND x.Status = 'A' AND x.Attended = 1 AND x.Score >= @pass)
        UPDATE t SET CertNo = 'PCT' + @yy + '-' + RIGHT('00000' + CAST(@last + rn AS VARCHAR), 5),
                     CertIssueDate = @end, CertExpireDate = DATEADD(YEAR, @valid, @end);
        UPDATE dbo.Tr_Class SET Status = 'DONE' WHERE ClassNo = @ClassNo AND Status = 'OPEN';
    COMMIT;
    SELECT x.FullName, x.CertNo, x.CertExpireDate FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
    WHERE g.ClassNo = @ClassNo AND x.CertNo IS NOT NULL ORDER BY x.CertNo;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Tr_VoidCertificate
    @AttendeeId INT, @Reason NVARCHAR(200), @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF NULLIF(LTRIM(@Reason), N'') IS NULL THROW 50176, N'กรุณาระบุเหตุผลที่ยกเลิกใบประกาศ', 1;
    DECLARE @no VARCHAR(20), @class VARCHAR(20);
    SELECT @no = x.CertNo, @class = g.ClassNo
    FROM dbo.Tr_Attendee x JOIN dbo.Tr_Registration g ON g.RegId = x.RegId
    WHERE x.AttendeeId = @AttendeeId;
    IF @no IS NULL THROW 50177, N'ผู้เรียนคนนี้ยังไม่มีใบประกาศ', 1;
    INSERT dbo.Tr_CertVoid (AttendeeId, CertNo, Reason, VoidBy) VALUES (@AttendeeId, @no, LEFT(LTRIM(@Reason), 200), @User);
    UPDATE dbo.Tr_Attendee SET CertNo = NULL, CertIssueDate = NULL, CertExpireDate = NULL WHERE AttendeeId = @AttendeeId;
    UPDATE dbo.Tr_Class SET Status = 'OPEN' WHERE ClassNo = @class AND Status = 'DONE';
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Tr_EvalLink
    @ClassNo VARCHAR(20), @Token CHAR(32) = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM dbo.Tr_Class WHERE ClassNo = @ClassNo AND Status <> 'CANCEL')
        THROW 50124, N'ไม่พบรุ่นอบรม', 1;
    SET @Token = LOWER(REPLACE(CONVERT(VARCHAR(36), NEWID()), '-', ''));
    INSERT dbo.Tr_EvalLink (Token, ClassNo, Expires)
    SELECT @Token, @ClassNo, DATEADD(DAY, 14, EndDate) FROM dbo.Tr_Class WHERE ClassNo = @ClassNo;
END
GO

/* วางบิล / รับเงิน พร้อมภาษีขายและหัก ณ ที่จ่ายที่บันทึกไว้กับใบ (ไม่ทับของเดิมถ้าไม่ส่งมา) */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_SetBilling
    @RegId INT, @PayStatus VARCHAR(5), @InvoiceNo VARCHAR(30) = NULL, @InvoiceDate DATE = NULL,
    @PaidDate DATE = NULL, @ReceiptNo NVARCHAR(30) = NULL, @UserName NVARCHAR(100) = NULL,
    @VatAmt DECIMAL(12,2) = NULL, @WhtAmt DECIMAL(12,2) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @today DATE = CAST(GETDATE() AS DATE), @cid VARCHAR(20), @cls VARCHAR(10), @oldNo VARCHAR(30), @oldDate DATE, @amt DECIMAL(12,2);
    SET @PayStatus = ISNULL(@PayStatus, '');
    SET @InvoiceNo = NULLIF(LTRIM(RTRIM(@InvoiceNo)), '');
    SET @ReceiptNo = NULLIF(LTRIM(RTRIM(@ReceiptNo)), N'');
    SELECT @cid = g.CustomerId, @cls = c.Status, @oldNo = g.InvoiceNo, @oldDate = g.InvoiceDate, @amt = g.Amount
    FROM dbo.Tr_Registration g JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo WHERE g.RegId = @RegId;
    IF @cls IS NULL THROW 50611, N'ไม่พบการลงทะเบียน', 1;
    IF @PayStatus NOT IN ('', 'INV', 'PAID') THROW 50612, N'สถานะการชำระไม่ถูกต้อง', 1;
    IF @VatAmt < 0 OR @WhtAmt < 0 THROW 50178, N'ภาษีติดลบไม่ได้', 1;
    IF @WhtAmt IS NOT NULL AND @WhtAmt > @amt THROW 50179, N'หัก ณ ที่จ่ายมากกว่ายอดใบ', 1;
    IF @cls = 'CANCEL' AND @PayStatus <> '' THROW 50613, N'รุ่นนี้ยกเลิกแล้ว วางบิลหรือรับเงินไม่ได้', 1;
    IF @PayStatus = ''
    BEGIN
        UPDATE dbo.Tr_Registration
           SET PayStatus = '', InvoiceNo = NULL, InvoiceDate = NULL, PaidDate = NULL, ReceiptNo = NULL, BilledBy = @UserName,
               VatAmt = 0, WhtAmt = 0
         WHERE RegId = @RegId;
        RETURN;
    END
    IF @PayStatus = 'PAID' AND @InvoiceNo IS NULL SELECT @InvoiceNo = @oldNo, @InvoiceDate = ISNULL(@InvoiceDate, @oldDate);
    IF @PayStatus = 'INV' AND (@InvoiceNo IS NULL OR @InvoiceDate IS NULL)
        THROW 50614, N'วางบิลต้องใส่เลขและวันที่ใบแจ้งหนี้', 1;
    IF @PayStatus = 'PAID' AND @PaidDate IS NULL THROW 50615, N'รับเงินต้องใส่วันที่รับเงิน', 1;
    IF @InvoiceDate > @today OR @PaidDate > @today THROW 50616, N'วันที่ใบแจ้งหนี้ / วันรับเงินต้องไม่เกินวันนี้', 1;
    IF @PaidDate < @InvoiceDate THROW 50616, N'วันรับเงินต้องไม่ก่อนวันที่ใบแจ้งหนี้', 1;
    IF @InvoiceNo IS NOT NULL AND (
         EXISTS (SELECT 1 FROM dbo.St_ItemTrack WHERE InvoiceNo = @InvoiceNo)
      OR EXISTS (SELECT 1 FROM dbo.Pd_SaleLine WHERE InvoiceNo = @InvoiceNo)
      OR EXISTS (SELECT 1 FROM dbo.Tr_Registration WHERE InvoiceNo = @InvoiceNo AND RegId <> @RegId AND CustomerId <> @cid))
        THROW 50617, N'เลขใบแจ้งหนี้นี้ใช้กับงานอื่นหรือลูกค้ารายอื่นแล้ว', 1;
    UPDATE dbo.Tr_Registration
       SET PayStatus = @PayStatus, InvoiceNo = @InvoiceNo, InvoiceDate = @InvoiceDate,
           PaidDate = CASE WHEN @PayStatus = 'PAID' THEN @PaidDate END,
           ReceiptNo = CASE WHEN @PayStatus = 'PAID' THEN @ReceiptNo END,
           BilledBy = @UserName,
           VatAmt = COALESCE(@VatAmt, VatAmt), WhtAmt = COALESCE(@WhtAmt, WhtAmt)
     WHERE RegId = @RegId;
END
GO

/* ติดตามลูกค้าเป้าหมาย แล้วเปิดนัดในบันทึกการติดต่อกลางให้ขึ้น "วันนี้ต้องทำ" */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_SetLeadFollow
    @LeadType CHAR(1), @CustomerId VARCHAR(20), @CourseId INT, @Status CHAR(1),
    @Note NVARCHAR(300) = NULL, @User NVARCHAR(50) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF @LeadType NOT IN ('A', 'B', 'C', 'D') THROW 50129, N'ประเภทโอกาสไม่ถูกต้อง', 1;
    IF @Status NOT IN ('C', 'Q', 'W', 'X') THROW 50130, N'สถานะติดตามไม่ถูกต้อง', 1;
    IF @LeadType <> 'D' AND NOT EXISTS (SELECT 1 FROM dbo.Tr_Course WHERE CourseId = @CourseId)
        THROW 50134, N'มีหลักสูตรที่ไม่มีในระบบ', 1;
    MERGE dbo.Tr_LeadFollow AS t
    USING (SELECT @LeadType AS LeadType, @CustomerId AS CustomerId, @CourseId AS CourseId) s
      ON t.LeadType = s.LeadType AND t.CustomerId = s.CustomerId AND t.CourseId = s.CourseId
    WHEN MATCHED THEN UPDATE SET FollowStatus = @Status, Note = @Note, UpdatedBy = @User, UpdatedAt = SYSDATETIME()
    WHEN NOT MATCHED THEN INSERT (LeadType, CustomerId, CourseId, FollowStatus, Note, UpdatedBy)
        VALUES (@LeadType, @CustomerId, @CourseId, @Status, @Note, @User);

    IF OBJECT_ID('dbo.Crm_Activity') IS NOT NULL AND @Status IN ('C', 'Q')
       AND NOT EXISTS (
            SELECT 1 FROM dbo.Crm_Activity a
            WHERE a.CustomerNo = @CustomerId AND a.VoidAt IS NULL AND a.DoneAt IS NULL
              AND a.Subject = N'ติดตามอบรม ' + @LeadType + N' ' + CONVERT(NVARCHAR(12), @CourseId))
        INSERT dbo.Crm_Activity (CustomerNo, Kind, ActDate, Subject, Detail, NextDate, NextAction, SaleName, CreatedBy)
        SELECT @CustomerId, 'CALL', CAST(GETDATE() AS DATE),
               N'ติดตามอบรม ' + @LeadType + N' ' + CONVERT(NVARCHAR(12), @CourseId),
               @Note, DATEADD(DAY, 7, CAST(GETDATE() AS DATE)), N'โทรติดตามเรื่องอบรม',
               sp.SaleName, ISNULL(@User, N'ระบบ')
        FROM dbo.Cus_Party p
        LEFT JOIN dbo.Kpi_SalesPerson sp ON sp.SaleID = p.SaleID
        WHERE p.CustomerNo = @CustomerId;
END
GO
