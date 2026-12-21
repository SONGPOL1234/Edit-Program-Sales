/* =====================================================================
   68) ใช้งานง่ายขึ้นทุกโมดูล  (รันซ้ำได้)  ต้องลงหลังขั้น 23 (Notify.sql) 61 (Sales_Growth.sql) และหลักสูตรอบรม
   1. Sys_SavedView     ตัวกรองที่ผู้ใช้บันทึกไว้ต่อหน้า / ต่อรายการ (ปุ่ม ☆ ในกล่องตัวกรองของทุกหน้ารายการ)
   2. Sys_UserPref      ค่าที่ผู้ใช้ตั้งเอง เช่น brief.mail = รับสรุปเช้าทางอีเมล (ค่าเริ่มต้นไม่รับ)
   3. Tr_SelfCheckIn    บันทึกผู้เรียนเช็กชื่อเองจาก QR (เวลา ที่อยู่เครื่อง) ผลจริงอยู่ใน Tr_AttendDay เหมือนเช็กโดยเจ้าหน้าที่
   4. sp_Qt_NotifyAdd   แจ้งเตือนเซลล์ เติมเข้า #n ของ sp_Sys_RefreshNotify (Notify.sql เรียกเมื่อมี proc นี้)
                        QUOTE_OPENED  ลูกค้าเปิดดูใบทางพอร์ทัลแล้ว 3 วันขึ้นไปยังไม่มีการติดต่อหลังเปิด
                        QUOTE_RENEW   ใบที่ได้ PO เมื่อปีก่อนจะครบรอบใน 30 วัน และลูกค้ายังไม่มีใบใหม่ใน 60 วัน
   ===================================================================== */
SET NOCOUNT ON;
GO

IF OBJECT_ID('dbo.Sys_SavedView') IS NULL
CREATE TABLE dbo.Sys_SavedView (
    ViewId     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Sys_SavedView PRIMARY KEY,
    LoginName  NVARCHAR(128)  NOT NULL,
    Page       NVARCHAR(200)  NOT NULL,     /* location.pathname */
    ListKey    NVARCHAR(60)   NOT NULL,     /* id ของกล่องรายการในหน้า */
    Name       NVARCHAR(60)   NOT NULL,
    Query      NVARCHAR(1000) NOT NULL,     /* q= from= to= chip= quick= s.<คีย์>= */
    CreatedAt  DATETIME2(0)   NOT NULL CONSTRAINT DF_Sys_SavedView_At DEFAULT (SYSDATETIME()),
    CONSTRAINT UQ_Sys_SavedView UNIQUE (LoginName, Page, ListKey, Name)
);
GO

IF OBJECT_ID('dbo.Sys_UserPref') IS NULL
CREATE TABLE dbo.Sys_UserPref (
    LoginName  NVARCHAR(128)  NOT NULL,
    PrefKey    VARCHAR(40)    NOT NULL,
    Value      NVARCHAR(400)  NULL,
    UpdatedAt  DATETIME2(0)   NOT NULL CONSTRAINT DF_Sys_UserPref_At DEFAULT (SYSDATETIME()),
    CONSTRAINT PK_Sys_UserPref PRIMARY KEY (LoginName, PrefKey)
);
GO

IF OBJECT_ID('dbo.Tr_SelfCheckIn') IS NULL
CREATE TABLE dbo.Tr_SelfCheckIn (
    CheckInId  INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Tr_SelfCheckIn PRIMARY KEY,
    AttendeeId INT            NOT NULL,
    DayNo      TINYINT        NOT NULL,
    Token      CHAR(32)       NOT NULL,
    Ip         VARCHAR(45)    NULL,
    At         DATETIME2(0)   NOT NULL CONSTRAINT DF_Tr_SelfCheckIn_At DEFAULT (SYSDATETIME())
);
GO

CREATE OR ALTER PROCEDURE dbo.sp_Qt_NotifyAdd
AS
BEGIN
    SET NOCOUNT ON;
    IF OBJECT_ID('tempdb..#n') IS NULL RETURN;
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    DECLARE @u TABLE (LoginName NVARCHAR(128) PRIMARY KEY, SK NVARCHAR(100));
    INSERT @u SELECT LoginName, REPLACE(REPLACE(LOWER(SaleName), N' ', N''), N'.', N'') FROM dbo.Sys_User WHERE IsActive = 1 AND NULLIF(SaleName, N'') IS NOT NULL;

    /* ลูกค้าเปิดดูใบแล้วยังไม่มีการติดต่อหลังเปิด */
    IF OBJECT_ID('dbo.v_Qt_FollowState') IS NOT NULL AND COL_LENGTH('dbo.v_Qt_FollowState', 'OpenLast') IS NOT NULL
        INSERT #n (LoginName, Kind, Title, Body, Href, DocRef, DueDate)
        SELECT u.LoginName, 'QUOTE_OPENED',
               N'ลูกค้าเปิดดู ' + f.QNNo + N' แล้วยังไม่ได้คุยต่อ',
               ISNULL(f.CustomerName, N'') + N' · เปิดล่าสุด ' + CONVERT(NVARCHAR(10), CAST(f.OpenLast AS DATE), 23)
                 + N' (' + CONVERT(NVARCHAR(10), f.Opens) + N' ครั้ง) · ' + FORMAT(f.QuoPrice, 'N0') + N' บาท',
               N'/quotation/#qn=' + f.QNNo, f.QNNo, @today
        FROM dbo.v_Qt_FollowState f
        JOIN @u u ON u.SK = REPLACE(REPLACE(LOWER(f.ControlBy), N' ', N''), N'.', N'')
        WHERE f.OpenLast IS NOT NULL AND CAST(f.OpenLast AS DATE) <= DATEADD(DAY, -3, @today)
          AND (f.LastContact IS NULL OR f.LastContact < CAST(f.OpenLast AS DATE));

    /* ครบรอบใบที่ได้งานปีก่อน : ให้เซลล์เปิดใบเดิมแล้วกด «คัดลอกเป็นใบใหม่» */
    DECLARE @a0 DATE = DATEADD(YEAR, -1, @today), @a1 DATE = DATEADD(DAY, 30, DATEADD(YEAR, -1, @today));
    INSERT #n (LoginName, Kind, Title, Body, Href, DocRef, DueDate)
    SELECT u.LoginName, 'QUOTE_RENEW',
           N'ครบรอบปีใบ ' + q.QNNo + N' : เสนอราคาใหม่',
           ISNULL(q.CustomerName, N'') + N' · ได้ PO ' + CONVERT(NVARCHAR(10), q.PODate, 23) + N' · '
             + FORMAT(ISNULL(q.OrderReceived, q.QuoPrice), 'N0') + N' บาท · เปิดใบแล้วกดคัดลอกเป็นใบใหม่',
           N'/quotation/#qn=' + q.QNNo, N'RENEW:' + q.QNNo, DATEADD(YEAR, 1, q.PODate)
    FROM dbo.Qt_Quotation q
    JOIN @u u ON u.SK = REPLACE(REPLACE(LOWER(q.ControlBy), N' ', N''), N'.', N'')
    WHERE q.QStatus IN ('PO_RECEIVED', 'PARTIAL_PO', 'JOB_RECEIVED', 'INVOICED')
      AND q.PODate BETWEEN @a0 AND @a1
      AND NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation n WHERE n.CustomerID = q.CustomerID AND n.QNNo <> q.QNNo
                      AND ISNULL(n.SubmitDate, CAST(n.CreatedAt AS DATE)) >= DATEADD(DAY, -60, @today));
END;
GO

IF OBJECT_DEFINITION(OBJECT_ID('dbo.sp_Sys_RefreshNotify')) NOT LIKE N'%sp_Qt_NotifyAdd%'
    PRINT N'คำเตือน : sp_Sys_RefreshNotify ยังไม่เรียก sp_Qt_NotifyAdd  รัน Database\Notify.sql อีกครั้ง';
GO
