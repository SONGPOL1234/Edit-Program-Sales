/* Quotation Phase 4 : Customer Portal magic-link · อนุมัติออนไลน์ · QR ติดตามงาน
   รันซ้ำได้  ติดตั้งด้วย npm run db:quotation-phase4 */
SET NOCOUNT ON;

IF OBJECT_ID('dbo.Cust_PortalLink','U') IS NULL
BEGIN
  CREATE TABLE dbo.Cust_PortalLink (
    LinkId      BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    Token       CHAR(32)      NOT NULL,
    Purpose     VARCHAR(10)   NOT NULL,  /* QUOTE | TRACK | CSAT */
    QNNo        NVARCHAR(30)  NULL,
    CustomerID  NVARCHAR(20)  NULL,
    Expires     DATE          NOT NULL,
    CreatedAt   DATETIME2(0)  NOT NULL CONSTRAINT DF_Cust_PortalLink_At DEFAULT (SYSUTCDATETIME()),
    CreatedBy   NVARCHAR(100) NULL,
    RevokedAt   DATETIME2(0)  NULL,
    LastAccess  DATETIME2(0)  NULL,
    CONSTRAINT UQ_Cust_PortalLink_Token UNIQUE (Token),
    CONSTRAINT CK_Cust_PortalLink_Purpose CHECK (Purpose IN ('QUOTE','TRACK','CSAT')),
    CONSTRAINT CK_Cust_PortalLink_Target CHECK (QNNo IS NOT NULL OR CustomerID IS NOT NULL)
  );
  CREATE INDEX IX_Cust_PortalLink_QN ON dbo.Cust_PortalLink (QNNo, Purpose) WHERE QNNo IS NOT NULL;
  CREATE INDEX IX_Cust_PortalLink_Cust ON dbo.Cust_PortalLink (CustomerID, Purpose) WHERE CustomerID IS NOT NULL;
END
GO

IF OBJECT_ID('dbo.Qt_CustomerAccept','U') IS NULL
BEGIN
  CREATE TABLE dbo.Qt_CustomerAccept (
    AcceptId    BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    QNNo        NVARCHAR(30)  NOT NULL,
    AcceptedAt  DATETIME2(0)  NOT NULL CONSTRAINT DF_Qt_CustomerAccept_At DEFAULT (SYSUTCDATETIME()),
    Note        NVARCHAR(500) NULL,
    LinkId      BIGINT        NULL,
    Token       CHAR(32)      NULL,
    CONSTRAINT FK_Qt_CustomerAccept_QN FOREIGN KEY (QNNo) REFERENCES dbo.Qt_Quotation (QNNo)
  );
  CREATE INDEX IX_Qt_CustomerAccept_QN ON dbo.Qt_CustomerAccept (QNNo, AcceptId DESC);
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
  IF @Purpose NOT IN ('QUOTE','TRACK','CSAT') THROW 52001, N'ชนิดลิงก์ไม่ถูกต้อง', 1;
  IF @Days IS NULL OR @Days < 1 OR @Days > 90 SET @Days = 14;
  IF @Purpose IN ('QUOTE','TRACK') AND @QNNo IS NULL THROW 52002, N'ต้องระบุเลขใบเสนอราคา', 1;
  IF @Purpose = 'CSAT' AND @QNNo IS NULL AND @CustomerID IS NULL THROW 52003, N'ต้องระบุใบหรือลูกค้า', 1;

  IF @QNNo IS NOT NULL
  BEGIN
    DECLARE @cid NVARCHAR(20), @st VARCHAR(20);
    SELECT @cid = CustomerID, @st = QStatus FROM dbo.Qt_Quotation WHERE QNNo = @QNNo;
    IF @cid IS NULL THROW 52004, N'ไม่พบใบเสนอราคา', 1;
    IF @st IN ('LOST','CANCELLED') THROW 52005, N'ใบนี้ปิดหรือไม่ได้งานแล้ว สร้างลิงก์ไม่ได้', 1;
    IF @CustomerID IS NULL SET @CustomerID = @cid;
  END

  SET @Token = LOWER(REPLACE(CONVERT(VARCHAR(36), NEWID()), '-', ''));
  INSERT dbo.Cust_PortalLink (Token, Purpose, QNNo, CustomerID, Expires, CreatedBy)
  VALUES (@Token, @Purpose, @QNNo, @CustomerID, DATEADD(DAY, @Days, CAST(GETDATE() AS DATE)), @UserName);
END
GO
