/* =====================================================================
   47) ลูกค้าขอนัดรอบสอบเทียบจากพอร์ทัล (เครื่องที่ใกล้ / เลยกำหนด Recall)
   - ลูกค้าเลือกเครื่อง วันที่สะดวก วิธีส่ง (รับถึงที่ / ลูกค้านำมาส่ง / สอบเทียบนอกสถานที่)
   - แจ้งทันทีถึง Sale ผู้ดูแลลูกค้า และผู้จัดการฝ่ายขาย (Sys_Notify Source = 'PORTAL')
   - เจ้าหน้าที่ยืนยันวันนัด / ปิด / ยกเลิก ที่หน้า Recall > ลูกค้าขอนัด
   ไม่แตะตารางโปรแกรมเดิม  ข้อผิดพลาด 51901-51915
   ===================================================================== */
IF OBJECT_ID('dbo.Cust_PortalBooking') IS NULL
CREATE TABLE dbo.Cust_PortalBooking (
    BookingId   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Cust_PortalBooking PRIMARY KEY,
    CustomerID  NVARCHAR(20)  NOT NULL,
    LinkId      BIGINT        NULL,
    PreferDate  DATE          NOT NULL,
    Mode        VARCHAR(10)   NOT NULL CONSTRAINT CK_Cust_PortalBooking_Mode CHECK (Mode IN ('PICKUP', 'DROPOFF', 'ONSITE')),
    ContactName NVARCHAR(100) NOT NULL,
    Phone       NVARCHAR(50)  NULL,
    Note        NVARCHAR(500) NULL,
    Status      VARCHAR(10)   NOT NULL CONSTRAINT DF_Cust_PortalBooking_St DEFAULT 'NEW'
                CONSTRAINT CK_Cust_PortalBooking_St CHECK (Status IN ('NEW', 'CONFIRMED', 'DONE', 'CANCELLED')),
    ConfirmDate DATE          NULL,
    StaffNote   NVARCHAR(500) NULL,
    HandledBy   NVARCHAR(100) NULL,
    HandledAt   DATETIME2(0)  NULL,
    CreatedAt   DATETIME2(0)  NOT NULL CONSTRAINT DF_Cust_PortalBooking_At DEFAULT SYSDATETIME(),
    CONSTRAINT CK_Cust_PortalBooking_Confirm CHECK (Status NOT IN ('CONFIRMED', 'DONE') OR ConfirmDate IS NOT NULL)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Cust_PortalBooking_Cust' AND object_id = OBJECT_ID('dbo.Cust_PortalBooking'))
    CREATE INDEX IX_Cust_PortalBooking_Cust ON dbo.Cust_PortalBooking (CustomerID, Status);
GO
IF OBJECT_ID('dbo.Cust_PortalBookingItem') IS NULL
CREATE TABLE dbo.Cust_PortalBookingItem (
    BookingId INT          NOT NULL CONSTRAINT FK_Cust_PortalBookingItem_B REFERENCES dbo.Cust_PortalBooking (BookingId),
    RecallID  INT          NOT NULL,
    CalID     NVARCHAR(50) NULL,
    CONSTRAINT PK_Cust_PortalBookingItem PRIMARY KEY (BookingId, RecallID)
);
GO

CREATE OR ALTER VIEW dbo.v_Cust_PortalBooking
AS
SELECT b.BookingId, b.CustomerID, CustomerName = p.AccountName, s.SaleName,
       b.PreferDate, b.Mode, b.ContactName, b.Phone, b.Note, b.Status, b.ConfirmDate, b.StaffNote,
       b.HandledBy, b.HandledAt, b.CreatedAt,
       Items = (SELECT COUNT(*) FROM dbo.Cust_PortalBookingItem i WHERE i.BookingId = b.BookingId),
       CalIDs = (SELECT STRING_AGG(CONVERT(NVARCHAR(MAX), i.CalID), N', ') WITHIN GROUP (ORDER BY i.CalID)
                 FROM dbo.Cust_PortalBookingItem i WHERE i.BookingId = b.BookingId)
FROM dbo.Cust_PortalBooking b
LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = b.CustomerID
LEFT JOIN dbo.Kpi_SalesPerson s ON s.SaleID = p.SaleID;
GO

/* ลูกค้าขอนัด : เครื่องต้องเป็นของลูกค้าในลิงก์ ไม่ซ้ำกับคำขอที่ยังเปิด วันที่ 1-180 วันข้างหน้า คำขอเปิดไม่เกิน 5 */
CREATE OR ALTER PROCEDURE dbo.sp_Cust_PortalBook
    @CustomerID NVARCHAR(20), @LinkId BIGINT = NULL, @RecallIds NVARCHAR(MAX),
    @PreferDate DATE, @Mode VARCHAR(10), @ContactName NVARCHAR(100), @Phone NVARCHAR(50) = NULL, @Note NVARCHAR(500) = NULL,
    @BookingId INT OUTPUT
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    DECLARE @ids TABLE (RecallID INT PRIMARY KEY);
    INSERT @ids SELECT DISTINCT TRY_CAST(value AS INT) FROM STRING_SPLIT(ISNULL(@RecallIds, N''), ',') WHERE TRY_CAST(value AS INT) > 0;
    IF NOT EXISTS (SELECT 1 FROM @ids) THROW 51901, N'เลือกเครื่องที่ต้องการนัดอย่างน้อย 1 เครื่อง', 1;
    IF (SELECT COUNT(*) FROM @ids) > 200 THROW 51902, N'นัดได้ครั้งละไม่เกิน 200 เครื่อง', 1;
    IF @PreferDate IS NULL OR @PreferDate <= @today OR @PreferDate > DATEADD(DAY, 180, @today)
        THROW 51903, N'วันที่สะดวกต้องอยู่ระหว่างพรุ่งนี้ถึง 180 วันข้างหน้า', 1;
    IF @Mode NOT IN ('PICKUP', 'DROPOFF', 'ONSITE') THROW 51904, N'เลือกวิธีส่งเครื่อง', 1;
    IF LEN(LTRIM(ISNULL(@ContactName, N''))) < 2 THROW 51905, N'กรอกชื่อผู้ติดต่อ', 1;
    IF EXISTS (SELECT 1 FROM @ids i WHERE NOT EXISTS (
            SELECT 1 FROM dbo.v_Rc_RecallList l WHERE l.RecallID = i.RecallID AND l.CustomerID = @CustomerID))
        THROW 51906, N'มีเครื่องที่ไม่ใช่ของลูกค้านี้', 1;

    BEGIN TRAN;
    IF (SELECT COUNT(*) FROM dbo.Cust_PortalBooking WITH (UPDLOCK, HOLDLOCK) WHERE CustomerID = @CustomerID AND Status = 'NEW') >= 5
        THROW 51907, N'มีคำขอนัดที่รอเจ้าหน้าที่ตอบ 5 รายการแล้ว กรุณารอการติดต่อกลับ', 1;
    IF EXISTS (SELECT 1 FROM @ids i JOIN dbo.Cust_PortalBookingItem x ON x.RecallID = i.RecallID
               JOIN dbo.Cust_PortalBooking b ON b.BookingId = x.BookingId AND b.Status IN ('NEW', 'CONFIRMED'))
        THROW 51908, N'มีเครื่องที่ขอนัดไว้แล้วและยังไม่ปิด', 1;
    INSERT dbo.Cust_PortalBooking (CustomerID, LinkId, PreferDate, Mode, ContactName, Phone, Note)
    VALUES (@CustomerID, @LinkId, @PreferDate, @Mode, LTRIM(RTRIM(@ContactName)), NULLIF(LTRIM(RTRIM(@Phone)), N''), NULLIF(LTRIM(RTRIM(@Note)), N''));
    SET @BookingId = SCOPE_IDENTITY();
    INSERT dbo.Cust_PortalBookingItem (BookingId, RecallID, CalID)
    SELECT @BookingId, i.RecallID, l.CalID FROM @ids i JOIN dbo.v_Rc_RecallList l ON l.RecallID = i.RecallID;

    /* แจ้ง Sale ผู้ดูแลลูกค้า + ผู้จัดการฝ่ายขาย ทันที (งานแจ้งเตือนรอบปกติไม่ลบแถว Source = PORTAL) */
    DECLARE @cust NVARCHAR(200), @sale NVARCHAR(100), @n INT = (SELECT COUNT(*) FROM @ids);
    SELECT @cust = p.AccountName, @sale = s.SaleName FROM dbo.Cus_Party p LEFT JOIN dbo.Kpi_SalesPerson s ON s.SaleID = p.SaleID WHERE p.CustomerNo = @CustomerID;
    INSERT dbo.Sys_Notify (LoginName, Kind, Title, Body, Href, DocRef, DueDate, Source)
    SELECT DISTINCT u.LoginName, 'BOOKING',
           N'ลูกค้าขอนัดสอบเทียบ ' + @CustomerID,
           ISNULL(@cust, N'') + N' · ' + CONVERT(NVARCHAR(10), @n) + N' เครื่อง · สะดวก ' + CONVERT(CHAR(10), @PreferDate, 23),
           N'/recall/bookings.html#id=' + CONVERT(NVARCHAR(12), @BookingId),
           CONVERT(NVARCHAR(12), @BookingId), @PreferDate, 'PORTAL'
    FROM dbo.Sys_User u
    WHERE u.IsActive = 1
      AND ((@sale IS NOT NULL AND REPLACE(REPLACE(LOWER(u.SaleName), N' ', N''), N'.', N'') = REPLACE(REPLACE(LOWER(@sale), N' ', N''), N'.', N''))
        OR EXISTS (SELECT 1 FROM dbo.Sys_UserRole r WHERE r.LoginName = u.LoginName AND r.IsActive = 1 AND r.RoleCode = 'SALES_MGR'));
    COMMIT;
END;
GO

/* เจ้าหน้าที่ตอบคำขอ : NEW → CONFIRMED (ต้องมีวันนัด) / CANCELLED (ต้องมีเหตุผล)  CONFIRMED → DONE / CANCELLED / เลื่อนวัน */
CREATE OR ALTER PROCEDURE dbo.sp_Cust_PortalBookingSet
    @BookingId INT, @Status VARCHAR(10), @ConfirmDate DATE = NULL, @StaffNote NVARCHAR(500) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @old VARCHAR(10);
    BEGIN TRAN;
    SELECT @old = Status FROM dbo.Cust_PortalBooking WITH (UPDLOCK, HOLDLOCK) WHERE BookingId = @BookingId;
    IF @old IS NULL THROW 51910, N'ไม่พบคำขอนัด', 1;
    IF @old IN ('DONE', 'CANCELLED') THROW 51911, N'คำขอนี้ปิดแล้ว', 1;
    IF @Status NOT IN ('CONFIRMED', 'DONE', 'CANCELLED') OR (@old = 'NEW' AND @Status = 'DONE')
        THROW 51912, N'เปลี่ยนสถานะนี้ไม่ได้ (ต้องยืนยันวันนัดก่อนปิดงาน)', 1;
    IF @Status = 'CONFIRMED' AND @ConfirmDate IS NULL THROW 51913, N'กรอกวันนัด', 1;
    IF @Status = 'CANCELLED' AND LEN(LTRIM(ISNULL(@StaffNote, N''))) < 3 THROW 51914, N'กรอกเหตุผลที่ยกเลิก (ลูกค้าจะเห็น)', 1;
    UPDATE dbo.Cust_PortalBooking
    SET Status = @Status, ConfirmDate = COALESCE(@ConfirmDate, ConfirmDate), StaffNote = COALESCE(NULLIF(LTRIM(@StaffNote), N''), StaffNote),
        HandledBy = @UserName, HandledAt = SYSDATETIME()
    WHERE BookingId = @BookingId;
    UPDATE dbo.Sys_Notify SET ReadAt = SYSDATETIME()
    WHERE Kind = 'BOOKING' AND DocRef = CONVERT(NVARCHAR(12), @BookingId) AND ReadAt IS NULL;
    COMMIT;
END;
GO
