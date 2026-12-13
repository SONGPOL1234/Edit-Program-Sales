/* จัดซื้อ : สัญญาผู้ขาย + ไฟล์แนบใบสั่ง  รันซ้ำได้
   ใช้กับฐานที่มี Pd_Supplier / Pd_PurchaseOrder แล้ว */
SET NOCOUNT ON;
SET XACT_ABORT ON;

IF OBJECT_ID(N'dbo.Pd_SupplierContract', N'U') IS NULL
CREATE TABLE dbo.Pd_SupplierContract (
  ContractId   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Pd_SupplierContract PRIMARY KEY,
  SupplierCode VARCHAR(10)  NOT NULL,
  Title        NVARCHAR(200) NOT NULL,
  StartDate    DATE NULL,
  EndDate      DATE NULL,
  Amount       DECIMAL(18, 2) NULL,
  Note         NVARCHAR(400) NULL,
  IsActive     BIT NOT NULL CONSTRAINT DF_Pd_SupplierContract_Active DEFAULT (1),
  CreatedBy    NVARCHAR(50) NULL,
  CreatedAt    DATETIME2(0) NOT NULL CONSTRAINT DF_Pd_SupplierContract_At DEFAULT (SYSUTCDATETIME()),
  EndedBy      NVARCHAR(50) NULL,
  EndedAt      DATETIME2(0) NULL,
  CONSTRAINT FK_Pd_SupplierContract_Sup FOREIGN KEY (SupplierCode) REFERENCES dbo.Pd_Supplier (SupplierCode)
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Pd_SupplierContract_Sup' AND object_id = OBJECT_ID(N'dbo.Pd_SupplierContract'))
  CREATE INDEX IX_Pd_SupplierContract_Sup ON dbo.Pd_SupplierContract (SupplierCode, IsActive);
GO

IF OBJECT_ID(N'dbo.Pd_PoFile', N'U') IS NULL
CREATE TABLE dbo.Pd_PoFile (
  FileID      INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Pd_PoFile PRIMARY KEY,
  VendorPONo  VARCHAR(20)  NOT NULL,
  Kind        VARCHAR(10)  NOT NULL,
  FileName    NVARCHAR(200) NOT NULL,
  StoredPath  NVARCHAR(400) NOT NULL,
  ContentType VARCHAR(50)  NOT NULL,
  SizeBytes   INT NOT NULL,
  UploadedBy  NVARCHAR(100) NULL,
  UploadedAt  DATETIME2(0) NOT NULL CONSTRAINT DF_Pd_PoFile_At DEFAULT (SYSUTCDATETIME()),
  CONSTRAINT FK_Pd_PoFile_PO FOREIGN KEY (VendorPONo) REFERENCES dbo.Pd_PurchaseOrder (VendorPONo),
  CONSTRAINT CK_Pd_PoFile_Kind CHECK (Kind IN ('PO', 'QUOTE', 'OTHER'))
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Pd_PoFile_PO' AND object_id = OBJECT_ID(N'dbo.Pd_PoFile'))
  CREATE INDEX IX_Pd_PoFile_PO ON dbo.Pd_PoFile (VendorPONo, Kind);
GO

IF OBJECT_ID(N'dbo.Pd_PoFileRemoved', N'U') IS NULL
CREATE TABLE dbo.Pd_PoFileRemoved (
  FileID      INT NOT NULL,
  VendorPONo  VARCHAR(20)  NOT NULL,
  Kind        VARCHAR(10)  NOT NULL,
  FileName    NVARCHAR(200) NOT NULL,
  StoredPath  NVARCHAR(400) NOT NULL,
  ContentType VARCHAR(50)  NOT NULL,
  SizeBytes   INT NOT NULL,
  UploadedBy  NVARCHAR(100) NULL,
  UploadedAt  DATETIME2(0) NULL,
  RemovedBy   NVARCHAR(100) NOT NULL,
  RemovedAt   DATETIME2(0) NOT NULL CONSTRAINT DF_Pd_PoFileRemoved_At DEFAULT (SYSUTCDATETIME()),
  Reason      NVARCHAR(300) NULL
);
GO

PRINT N'Procurement_Docs : Pd_SupplierContract / Pd_PoFile พร้อมแล้ว';
GO
