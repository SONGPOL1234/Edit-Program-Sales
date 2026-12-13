/* Sales upgrade after Phase 1–5 : HUB portal · OTP อีเมลลูกค้า
   รันซ้ำได้  npm run db:quotation-upgrade */
SET NOCOUNT ON;

/* ขยายชนิดลิงก์พอร์ทัลให้มี HUB (ดูหลายใบของลูกค้า) */
IF OBJECT_ID('dbo.Cust_PortalLink','U') IS NOT NULL
BEGIN
  DECLARE @ck SYSNAME = (SELECT name FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID('dbo.Cust_PortalLink') AND name LIKE 'CK_Cust_PortalLink_Purpose%');
  IF @ck IS NOT NULL EXEC('ALTER TABLE dbo.Cust_PortalLink DROP CONSTRAINT [' + @ck + ']');
  ALTER TABLE dbo.Cust_PortalLink WITH CHECK
    ADD CONSTRAINT CK_Cust_PortalLink_Purpose CHECK (Purpose IN ('QUOTE','TRACK','CSAT','HUB'));
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Cust_PortalLink
  @Purpose    VARCHAR(10),
  @QNNo       NVARCHAR(30) = NULL,
  @CustomerID NVARCHAR(20) = NULL,
  @Days       INT = 14,
  @UserName   NVARCHAR(100) = NULL,
  @Token      CHAR(32) = NULL OUTPUT
AS
BEGIN
  SET NOCOUNT ON;
  SET @Purpose = UPPER(LTRIM(RTRIM(@Purpose)));
  SET @QNNo = NULLIF(LTRIM(RTRIM(@QNNo)), N'');
  SET @CustomerID = NULLIF(LTRIM(RTRIM(@CustomerID)), N'');
  IF @Purpose NOT IN ('QUOTE','TRACK','CSAT','HUB') THROW 52001, N'ชนิดลิงก์ไม่ถูกต้อง', 1;
  IF @Days IS NULL OR @Days < 1 OR @Days > 90 SET @Days = 14;
  IF @Purpose IN ('QUOTE','TRACK') AND @QNNo IS NULL THROW 52002, N'ต้องระบุเลขใบเสนอราคา', 1;
  IF @Purpose IN ('CSAT','HUB') AND @QNNo IS NULL AND @CustomerID IS NULL THROW 52003, N'ต้องระบุใบหรือลูกค้า', 1;

  IF @QNNo IS NOT NULL
  BEGIN
    DECLARE @cid NVARCHAR(20), @st VARCHAR(20);
    SELECT @cid = CustomerID, @st = QStatus FROM dbo.Qt_Quotation WHERE QNNo = @QNNo;
    IF @cid IS NULL THROW 52004, N'ไม่พบใบเสนอราคา', 1;
    IF @st IN ('LOST','CANCELLED') AND @Purpose <> 'HUB' THROW 52005, N'ใบนี้ปิดหรือไม่ได้งานแล้ว สร้างลิงก์ไม่ได้', 1;
    IF @CustomerID IS NULL SET @CustomerID = @cid;
  END

  SET @Token = LOWER(REPLACE(CONVERT(VARCHAR(36), NEWID()), '-', ''));
  INSERT dbo.Cust_PortalLink (Token, Purpose, QNNo, CustomerID, Expires, CreatedBy)
  VALUES (@Token, @Purpose, @QNNo, @CustomerID, DATEADD(DAY, @Days, CAST(GETDATE() AS DATE)), @UserName);
END
GO

IF OBJECT_ID('dbo.Cust_PortalOtp','U') IS NULL
BEGIN
  CREATE TABLE dbo.Cust_PortalOtp (
    OtpId       BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    Email       NVARCHAR(200) NOT NULL,
    Code        CHAR(6)       NOT NULL,
    CustomerID  NVARCHAR(20)  NULL,
    HubToken    CHAR(32)      NULL,
    Expires     DATETIME2(0)  NOT NULL,
    UsedAt      DATETIME2(0)  NULL,
    CreatedAt   DATETIME2(0)  NOT NULL CONSTRAINT DF_Cust_PortalOtp_At DEFAULT (SYSUTCDATETIME())
  );
  CREATE INDEX IX_Cust_PortalOtp_Email ON dbo.Cust_PortalOtp (Email, Expires DESC);
END
GO
