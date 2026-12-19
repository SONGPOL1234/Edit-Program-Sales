/* =====================================================================
   50) ลูกค้าทำเองในพอร์ทัล : ตอบใบเสนอราคาซ่อม และสมัครอบรมรุ่นสาธารณะ
   - ใบซ่อมที่อยู่ขั้น "รอลูกค้าอนุมัติ" (QUOTE) : ลูกค้าอนุมัติ / ไม่อนุมัติราคา พร้อมหมายเหตุ
       อนุมัติ = บันทึก Qt_CustomerAccept เหมือนกดอนุมัติในหน้าใบเสนอราคา (ยังไม่เริ่มซ่อม : เจ้าหน้าที่บันทึก PO / รับงานก่อนตามเดิม)
       ไม่อนุมัติ = บันทึกเหตุผล เจ้าหน้าที่ปิดใบเป็นไม่ได้งาน แล้วส่งคืนเครื่อง
       ตอบได้ครั้งเดียวต่อใบ แจ้ง Sale ผู้ดูแล ผู้จัดการฝ่ายขาย และเจ้าหน้าที่ / ช่างทันที
   - รุ่นอบรมสาธารณะ (ClassType P) ที่เปิดรับและเริ่มตั้งแต่พรุ่งนี้ : ลูกค้าส่งรายชื่อ ≤ 10 คน
       ลงทะเบียนผ่าน sp_Tr_Register ที่มา WEB ผู้แนะนำ = Sale ผู้ดูแลลูกค้า ราคาตามรุ่น ตรวจที่นั่ง วงเงิน หนี้เกินกำหนดเหมือนเดิม
       แจ้งเจ้าหน้าที่อบรมและ Sale ผู้ดูแล
   ไม่แตะตารางโปรแกรมเดิม  ข้อผิดพลาด 52201-52215
   ===================================================================== */
IF OBJECT_ID('dbo.Cust_PortalRepairDecision') IS NULL
CREATE TABLE dbo.Cust_PortalRepairDecision (
    DecisionId  INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Cust_PortalRepairDecision PRIMARY KEY,
    QNNo        NVARCHAR(30)  NOT NULL CONSTRAINT UQ_Cust_PortalRepairDecision_QN UNIQUE,
    CustomerID  NVARCHAR(20)  NOT NULL,
    Decision    VARCHAR(8)    NOT NULL CONSTRAINT CK_Cust_PortalRepairDecision_D CHECK (Decision IN ('APPROVE', 'DECLINE')),
    ContactName NVARCHAR(100) NOT NULL,
    Note        NVARCHAR(500) NULL,
    QuoPrice    DECIMAL(18,2) NULL,                 -- ราคาที่ลูกค้าเห็นตอนตอบ
    LinkId      BIGINT        NULL,
    CreatedAt   DATETIME2(0)  NOT NULL CONSTRAINT DF_Cust_PortalRepairDecision_At DEFAULT SYSDATETIME()
);
GO

IF OBJECT_ID('dbo.Cust_PortalTrainReg') IS NULL
CREATE TABLE dbo.Cust_PortalTrainReg (
    RegId       INT           NOT NULL CONSTRAINT PK_Cust_PortalTrainReg PRIMARY KEY,   -- Tr_Registration.RegId
    CustomerID  NVARCHAR(20)  NOT NULL,
    ClassNo     VARCHAR(20)   NOT NULL,
    ContactName NVARCHAR(100) NOT NULL,
    Phone       NVARCHAR(50)  NULL,
    Email       NVARCHAR(150) NULL,
    Note        NVARCHAR(500) NULL,
    LinkId      BIGINT        NULL,
    CreatedAt   DATETIME2(0)  NOT NULL CONSTRAINT DF_Cust_PortalTrainReg_At DEFAULT SYSDATETIME()
);
GO

/* รุ่นสาธารณะที่ลูกค้าสมัครเองได้ : เปิดรับ เริ่มตั้งแต่พรุ่งนี้ ยังมีที่นั่ง */
CREATE OR ALTER VIEW dbo.v_Cust_PortalClass
AS
SELECT s.ClassNo, s.CourseCode, s.CourseName, s.StartDate, s.EndDate, s.Venue, s.Seats, s.Pax,
       SeatsLeft = s.Seats - s.Pax, c.Price, c.Days
FROM dbo.v_Tr_ClassSummary s
JOIN dbo.Tr_Class c ON c.ClassNo = s.ClassNo
WHERE s.Status = 'OPEN' AND s.ClassType = 'P' AND s.StartDate > CAST(GETDATE() AS DATE) AND s.Seats > s.Pax;
GO

/* แจ้ง Sale ผู้ดูแลลูกค้า + ผู้ใช้ในบทบาทที่ระบุ (คั่นด้วยช่องว่าง) ทันที  Source = PORTAL งานแจ้งเตือนรอบปกติไม่ลบ */
CREATE OR ALTER PROCEDURE dbo.sp_Cust_PortalNotify
    @CustomerID NVARCHAR(20), @Kind VARCHAR(20), @Title NVARCHAR(200), @Body NVARCHAR(500), @Href NVARCHAR(300), @DocRef NVARCHAR(80),
    @Roles NVARCHAR(200), @DueDate DATE = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @sale NVARCHAR(100) = (SELECT s.SaleName FROM dbo.Cus_Party p JOIN dbo.Kpi_SalesPerson s ON s.SaleID = p.SaleID WHERE p.CustomerNo = @CustomerID);
    INSERT dbo.Sys_Notify (LoginName, Kind, Title, Body, Href, DocRef, DueDate, Source)
    SELECT DISTINCT u.LoginName, @Kind, @Title, @Body, @Href, @DocRef, @DueDate, 'PORTAL'
    FROM dbo.Sys_User u
    WHERE u.IsActive = 1
      AND ((@sale IS NOT NULL AND REPLACE(REPLACE(LOWER(u.SaleName), N' ', N''), N'.', N'') = REPLACE(REPLACE(LOWER(@sale), N' ', N''), N'.', N''))
        OR EXISTS (SELECT 1 FROM dbo.Sys_UserRole r WHERE r.LoginName = u.LoginName AND r.IsActive = 1
                     AND r.RoleCode IN (SELECT value FROM STRING_SPLIT(@Roles, ' ') WHERE value <> '')));
END;
GO

/* ลูกค้าตอบราคาซ่อม */
CREATE OR ALTER PROCEDURE dbo.sp_Cust_PortalRepairDecide
    @QNNo NVARCHAR(30), @CustomerID NVARCHAR(20), @Decision VARCHAR(8), @ContactName NVARCHAR(100), @Note NVARCHAR(500) = NULL,
    @LinkId BIGINT = NULL, @Token CHAR(32) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @ContactName = NULLIF(LTRIM(RTRIM(@ContactName)), N''); SET @Note = NULLIF(LTRIM(RTRIM(@Note)), N'');
    IF @Decision NOT IN ('APPROVE', 'DECLINE') THROW 52201, N'เลือกอนุมัติหรือไม่อนุมัติ', 1;
    IF @ContactName IS NULL THROW 52202, N'กรอกชื่อผู้ตอบ', 1;
    IF @Decision = 'DECLINE' AND LEN(ISNULL(@Note, N'')) < 3 THROW 52203, N'บอกเหตุผลที่ไม่อนุมัติ', 1;
    BEGIN TRAN;
    DECLARE @cid NVARCHAR(20), @qs VARCHAR(12), @price DECIMAL(18,2), @stage VARCHAR(10), @cust NVARCHAR(200);
    SELECT @cid = q.CustomerID, @qs = q.QStatus, @price = q.QuoPrice, @cust = q.CustomerName
    FROM dbo.Qt_Quotation q WITH (UPDLOCK, HOLDLOCK) WHERE q.QNNo = @QNNo AND q.QuotationType = N'Repair';
    IF @cid IS NULL OR @cid <> @CustomerID THROW 52204, N'ไม่พบใบซ่อมของลูกค้านี้', 1;
    SELECT @stage = Stage FROM dbo.Qt_RepairStage WHERE QNNo = @QNNo;
    IF ISNULL(@stage, '') <> 'QUOTE' OR @qs IN ('LOST', 'CANCELLED') THROW 52205, N'ใบซ่อมนี้ไม่ได้รอลูกค้าอนุมัติราคา', 1;
    IF EXISTS (SELECT 1 FROM dbo.Cust_PortalRepairDecision WHERE QNNo = @QNNo) THROW 52206, N'ตอบใบนี้ไปแล้ว ติดต่อ Sale ถ้าต้องการเปลี่ยน', 1;
    INSERT dbo.Cust_PortalRepairDecision (QNNo, CustomerID, Decision, ContactName, Note, QuoPrice, LinkId)
    VALUES (@QNNo, @CustomerID, @Decision, @ContactName, @Note, @price, @LinkId);
    IF @Decision = 'APPROVE' AND NOT EXISTS (SELECT 1 FROM dbo.Qt_CustomerAccept WHERE QNNo = @QNNo)
        INSERT dbo.Qt_CustomerAccept (QNNo, Note, LinkId, Token)
        VALUES (@QNNo, LEFT(CONCAT(N'อนุมัติราคาซ่อม · ', @ContactName, CASE WHEN @Note IS NOT NULL THEN N' · ' + @Note END), 500), @LinkId, @Token);
    INSERT dbo.Qt_StatusHist (QNNo, FromStatus, ToStatus, Note, ChangedBy)
    VALUES (@QNNo, @qs, @qs, LEFT(CONCAT(CASE @Decision WHEN 'APPROVE' THEN N'ลูกค้าอนุมัติราคาซ่อมผ่าน Portal · ' ELSE N'ลูกค้าไม่อนุมัติราคาซ่อมผ่าน Portal · ' END,
                                         @ContactName, CASE WHEN @Note IS NOT NULL THEN N' · ' + @Note END), 500), N'PORTAL');
    DECLARE @title NVARCHAR(200) = CASE @Decision WHEN 'APPROVE' THEN N'ลูกค้าอนุมัติราคาซ่อม ' ELSE N'ลูกค้าไม่อนุมัติราคาซ่อม ' END + @QNNo;
    DECLARE @body NVARCHAR(500) = LEFT(CONCAT(ISNULL(@cust, @CustomerID), N' · ', FORMAT(ISNULL(@price, 0), 'N2'), N' บาท · ', @ContactName,
                                              CASE WHEN @Note IS NOT NULL THEN N' · ' + @Note END), 500);
    DECLARE @kind VARCHAR(20) = CASE @Decision WHEN 'APPROVE' THEN 'REPAIR_OK' ELSE 'REPAIR_NO' END;
    DECLARE @href NVARCHAR(300) = N'/repair/#req';
    EXEC dbo.sp_Cust_PortalNotify @CustomerID = @CustomerID, @Kind = @kind, @Title = @title, @Body = @body, @Href = @href, @DocRef = @QNNo,
         @Roles = N'SALES_MGR STAFF TECH';
    COMMIT;
END;
GO

/* ลูกค้าสมัครอบรมรุ่นสาธารณะ */
CREATE OR ALTER PROCEDURE dbo.sp_Cust_PortalTrainRegister
    @ClassNo VARCHAR(20), @CustomerID NVARCHAR(20), @Names NVARCHAR(MAX), @ContactName NVARCHAR(100), @Phone NVARCHAR(50) = NULL,
    @Email NVARCHAR(150) = NULL, @Note NVARCHAR(500) = NULL, @LinkId BIGINT = NULL, @RegId INT = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @ContactName = NULLIF(LTRIM(RTRIM(@ContactName)), N'');
    IF @ContactName IS NULL THROW 52210, N'กรอกชื่อผู้ติดต่อ', 1;
    IF NULLIF(LTRIM(@Phone), N'') IS NULL AND NULLIF(LTRIM(@Email), N'') IS NULL THROW 52211, N'กรอกโทรศัพท์หรืออีเมลอย่างน้อยหนึ่งช่อง', 1;
    IF ISJSON(@Names) <> 1 THROW 52212, N'รายชื่อผู้เข้าอบรมไม่ถูกต้อง', 1;
    DECLARE @n INT = (SELECT COUNT(*) FROM OPENJSON(@Names) WITH (name NVARCHAR(150)) j WHERE NULLIF(LTRIM(j.name), N'') IS NOT NULL);
    IF @n < 1 THROW 52212, N'กรอกชื่อผู้เข้าอบรมอย่างน้อย 1 คน', 1;
    IF @n > 10 THROW 52213, N'สมัครผ่านพอร์ทัลได้ครั้งละไม่เกิน 10 คน ติดต่อ Sale สำหรับกลุ่มใหญ่', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.v_Cust_PortalClass WHERE ClassNo = @ClassNo) THROW 52214, N'รุ่นนี้ไม่เปิดรับสมัครทางพอร์ทัลแล้ว (เต็ม เริ่มแล้ว หรือปิดรับ)', 1;
    IF EXISTS (SELECT 1 FROM dbo.Cust_PortalTrainReg p JOIN dbo.Tr_Registration g ON g.RegId = p.RegId
               WHERE p.CustomerID = @CustomerID AND p.ClassNo = @ClassNo AND p.CreatedAt > DATEADD(MINUTE, -2, SYSDATETIME()))
        THROW 52215, N'เพิ่งส่งใบสมัครรุ่นนี้ไป รอสักครู่แล้วตรวจในรายการก่อนส่งซ้ำ', 1;
    DECLARE @sale NVARCHAR(100) = (SELECT s.SaleName FROM dbo.Cus_Party p JOIN dbo.Kpi_SalesPerson s ON s.SaleID = p.SaleID AND s.IsActive = 1
                                   WHERE p.CustomerNo = @CustomerID);
    BEGIN TRAN;
    EXEC dbo.sp_Tr_Register @ClassNo = @ClassNo, @CustomerId = @CustomerID, @Names = @Names, @Source = 'WEB',
         @ReferSaleName = @sale, @Amount = NULL, @AllowOverbook = 0, @AllowOverdue = 0, @RegId = @RegId OUTPUT;
    INSERT dbo.Cust_PortalTrainReg (RegId, CustomerID, ClassNo, ContactName, Phone, Email, Note, LinkId)
    VALUES (@RegId, @CustomerID, @ClassNo, @ContactName, NULLIF(LTRIM(@Phone), N''), NULLIF(LTRIM(@Email), N''), NULLIF(LTRIM(@Note), N''), @LinkId);
    DECLARE @cust NVARCHAR(200) = (SELECT AccountName FROM dbo.Cus_Party WHERE CustomerNo = @CustomerID);
    DECLARE @course NVARCHAR(200), @start DATE;
    SELECT @course = CourseName, @start = StartDate FROM dbo.v_Cust_PortalClass WHERE ClassNo = @ClassNo;
    DECLARE @title NVARCHAR(200) = LEFT(N'ลูกค้าสมัครอบรมจากพอร์ทัล ' + @ClassNo, 200);
    DECLARE @body NVARCHAR(500) = LEFT(CONCAT(ISNULL(@cust, @CustomerID), N' · ', @n, N' คน · ', @course, N' · ', @ContactName, N' ', @Phone), 500);
    DECLARE @doc NVARCHAR(80) = CONVERT(NVARCHAR(12), @RegId);
    EXEC dbo.sp_Cust_PortalNotify @CustomerID = @CustomerID, @Kind = 'TRAIN_WEB', @Title = @title, @Body = @body, @Href = N'/training/#reg',
         @DocRef = @doc, @Roles = N'STAFF', @DueDate = @start;
    COMMIT;
END;
GO
