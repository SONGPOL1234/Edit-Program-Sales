/* ขั้น 43 · ใบเสนอราคา Phase 1–5 + พอร์ทัลลูกค้า (รวมจาก Api/deploy/quotation-phase1/3/4 และ quotation-upgrade เดิม)
   รันซ้ำได้ · ต้องรันหลังขั้น 3 (Qt_Quotation) และ Procurement_Workflow (v_Pd_SalesDemand)
   Phase 1 : คู่บริการ เวอร์ชันใบ ร่างบนเซิร์ฟเวอร์ (Qt_EditorDraft)
   Phase 3 : จองสต็อกจาก PO ลูกค้า (sp_Pd_SyncReserved) + เหตุการณ์ workflow (Sys_WorkflowEvent)
   Phase 4 : ลิงก์พอร์ทัลลูกค้า (Cust_PortalLink) ลูกค้ายอมรับใบ (Qt_CustomerAccept) OTP อีเมล (Cust_PortalOtp) */
SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

/* ---------- Phase 1 ---------- */
SET XACT_ABORT ON;
BEGIN TRAN;
IF COL_LENGTH('dbo.Qt_Quotation', 'EditVersion') IS NULL
    ALTER TABLE dbo.Qt_Quotation ADD EditVersion ROWVERSION NOT NULL;
IF COL_LENGTH('dbo.Qt_QuotationItem', 'ServiceType') IS NULL
    ALTER TABLE dbo.Qt_QuotationItem ADD ServiceType VARCHAR(4) NULL
        CONSTRAINT CK_Qt_ItemService CHECK (ServiceType IN ('rep','cal','prod'));
IF COL_LENGTH('dbo.Qt_QuotationItem', 'PairID') IS NULL
    ALTER TABLE dbo.Qt_QuotationItem ADD PairID VARCHAR(64) NULL;
IF COL_LENGTH('dbo.Qt_QuotationItem', 'FaultDetail') IS NULL
    ALTER TABLE dbo.Qt_QuotationItem ADD FaultDetail NVARCHAR(2000) NULL;

/* Empty QN = new editor draft. No reserved QN or changes to the business workflow. */
IF OBJECT_ID('dbo.Qt_EditorDraft', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.Qt_EditorDraft (
        LoginName NVARCHAR(128) NOT NULL,
        QNNo NVARCHAR(30) NOT NULL,
        Body NVARCHAR(MAX) NOT NULL CHECK (ISJSON(Body) = 1),
        SavedAt DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        DraftVersion ROWVERSION NOT NULL,
        CONSTRAINT PK_Qt_EditorDraft PRIMARY KEY(LoginName, QNNo)
    );
    CREATE INDEX IX_Qt_EditorDraft_Expiry ON dbo.Qt_EditorDraft(SavedAt);
END;
COMMIT;
GO

/* ---------- Phase 3 ---------- */

IF OBJECT_ID('dbo.Sys_WorkflowEvent','U') IS NULL
BEGIN
  CREATE TABLE dbo.Sys_WorkflowEvent (
    EventId     BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    EventType   NVARCHAR(50)  NOT NULL,
    RefNo       NVARCHAR(100) NOT NULL,
    PayloadJson NVARCHAR(MAX) NULL,
    CreatedAt   DATETIME2(0)  NOT NULL CONSTRAINT DF_Sys_WorkflowEvent_At DEFAULT (SYSUTCDATETIME()),
    CreatedBy   NVARCHAR(100) NULL
  );
  CREATE INDEX IX_Sys_WorkflowEvent_Ref ON dbo.Sys_WorkflowEvent (RefNo, EventId DESC);
  CREATE INDEX IX_Sys_WorkflowEvent_Type ON dbo.Sys_WorkflowEvent (EventType, EventId DESC);
END
GO

/* รวมยอดจองจากใบสินค้าที่ได้ PO แล้ว ยังไม่ตัดสต็อก/ออก Invoice (v_Pd_SalesDemand) */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_SyncReserved
AS
BEGIN
  SET NOCOUNT ON;
  IF OBJECT_ID('dbo.v_Pd_SalesDemand','V') IS NULL
  BEGIN
    RAISERROR(N'ไม่พบ v_Pd_SalesDemand — ติดตั้ง Procurement_Workflow.sql ก่อน', 16, 1);
    RETURN;
  END;

  ;WITH d AS (
    SELECT ProductId, Qty = SUM(Qty)
    FROM dbo.v_Pd_SalesDemand
    GROUP BY ProductId
  )
  UPDATE p
     SET Reserved = ISNULL(d.Qty, 0)
  FROM dbo.Pd_Product p
  LEFT JOIN d ON d.ProductId = p.ProductId
  WHERE p.Active = 1
    AND ISNULL(p.Reserved, 0) <> ISNULL(d.Qty, 0);

  SELECT Updated = @@ROWCOUNT,
         ReservedTotal = (SELECT ISNULL(SUM(Reserved), 0) FROM dbo.Pd_Product WHERE Active = 1);
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Sys_WorkflowLog
  @EventType NVARCHAR(50),
  @RefNo     NVARCHAR(100),
  @Payload   NVARCHAR(MAX) = NULL,
  @UserName  NVARCHAR(100) = NULL
AS
BEGIN
  SET NOCOUNT ON;
  INSERT dbo.Sys_WorkflowEvent (EventType, RefNo, PayloadJson, CreatedBy)
  VALUES (@EventType, @RefNo, @Payload, @UserName);
  SELECT EventId = SCOPE_IDENTITY();
END
GO

/* ---------- Phase 4 + HUB / OTP ---------- */
IF OBJECT_ID('dbo.Cust_PortalLink','U') IS NULL
BEGIN
  CREATE TABLE dbo.Cust_PortalLink (
    LinkId      BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    Token       CHAR(32)      NOT NULL,
    Purpose     VARCHAR(10)   NOT NULL,  /* QUOTE | TRACK | CSAT | HUB */
    QNNo        NVARCHAR(30)  NULL,
    CustomerID  NVARCHAR(20)  NULL,
    Expires     DATE          NOT NULL,
    CreatedAt   DATETIME2(0)  NOT NULL CONSTRAINT DF_Cust_PortalLink_At DEFAULT (SYSUTCDATETIME()),
    CreatedBy   NVARCHAR(100) NULL,
    RevokedAt   DATETIME2(0)  NULL,
    LastAccess  DATETIME2(0)  NULL,
    CONSTRAINT UQ_Cust_PortalLink_Token UNIQUE (Token),
    CONSTRAINT CK_Cust_PortalLink_Purpose CHECK (Purpose IN ('QUOTE','TRACK','CSAT','HUB')),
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

/* ฐานที่ติดตั้ง Phase 4 รุ่นแรกไว้ : เพิ่มชนิด HUB (ข้ามถ้ามีแล้ว) */
IF OBJECT_ID('dbo.Cust_PortalLink','U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.check_constraints
     WHERE parent_object_id = OBJECT_ID('dbo.Cust_PortalLink') AND name = 'CK_Cust_PortalLink_Purpose' AND definition LIKE '%HUB%')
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
