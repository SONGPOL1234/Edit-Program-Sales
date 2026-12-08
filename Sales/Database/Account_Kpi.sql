/* KPI บัญชี : บันทึกใบที่ออกผิด ค่ารายเดือนที่ใช้คิดคะแนน และการยืนยันเดือน
   รันซ้ำได้  เกรดคิดที่ API ไม่เก็บเกรดไว้ในตาราง */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID('dbo.Ac_DocError') IS NULL
CREATE TABLE dbo.Ac_DocError (
    ErrorId   INT IDENTITY PRIMARY KEY,
    DocKind   VARCHAR(4)    NOT NULL CHECK (DocKind IN ('INV', 'TAX')),
    Found     VARCHAR(8)    NOT NULL CHECK (Found IN ('INTERNAL', 'EXTERNAL')),
    Cause     VARCHAR(8)    NOT NULL CHECK (Cause IN ('ACCOUNT', 'OTHER')),
    DocNo     NVARCHAR(30)  NOT NULL,
    DocDate   DATE          NOT NULL,
    Note      NVARCHAR(400) NULL,
    CreatedBy NVARCHAR(100) NULL,
    CreatedAt DATETIME2(0)  NOT NULL CONSTRAINT DF_Ac_DocError_At DEFAULT SYSDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Ac_DocError_Date' AND object_id = OBJECT_ID('dbo.Ac_DocError'))
    CREATE INDEX IX_Ac_DocError_Date ON dbo.Ac_DocError (DocDate, DocKind, Cause);
GO

IF OBJECT_ID('dbo.Ac_KpiClose') IS NULL
CREATE TABLE dbo.Ac_KpiClose (
    KpiYear  INT NOT NULL,
    KpiMonth INT NOT NULL,
    ClosedBy NVARCHAR(100) NULL,
    ClosedAt DATETIME2(0) NOT NULL CONSTRAINT DF_Ac_KpiClose_At DEFAULT SYSDATETIME(),
    CONSTRAINT PK_Ac_KpiClose PRIMARY KEY (KpiYear, KpiMonth),
    CONSTRAINT CK_Ac_KpiClose_Month CHECK (KpiMonth BETWEEN 1 AND 12)
);
GO

IF OBJECT_ID('dbo.Ac_KpiEntry') IS NULL
CREATE TABLE dbo.Ac_KpiEntry (
    KpiYear      INT            NOT NULL,
    KpiMonth     INT            NOT NULL,
    KpiCode      VARCHAR(12)    NOT NULL,
    Numerator    DECIMAL(18,2)  NOT NULL,
    Denominator  DECIMAL(18,2)  NOT NULL,
    Note         NVARCHAR(400)  NULL,
    UpdatedBy    NVARCHAR(100)  NULL,
    UpdatedAt    DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_KpiEntry_At DEFAULT SYSDATETIME(),
    CONSTRAINT PK_Ac_KpiEntry PRIMARY KEY (KpiYear, KpiMonth, KpiCode),
    CONSTRAINT CK_Ac_KpiEntry_Month CHECK (KpiMonth BETWEEN 1 AND 12),
    CONSTRAINT CK_Ac_KpiEntry_Code CHECK (KpiCode IN ('INT_ERR', 'EXT_ERR', 'TAX_ERR', 'BAD_DEBT', 'CHASE')),
    CONSTRAINT CK_Ac_KpiEntry_Num CHECK (Numerator >= 0 AND Denominator > 0 AND Numerator <= Denominator)
);
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Ac_KpiEntry_Code' AND parent_object_id = OBJECT_ID('dbo.Ac_KpiEntry'))
    ALTER TABLE dbo.Ac_KpiEntry DROP CONSTRAINT CK_Ac_KpiEntry_Code;
GO

IF OBJECT_ID('dbo.Ac_KpiTopic') IS NULL
CREATE TABLE dbo.Ac_KpiTopic (
    TopicId    INT IDENTITY PRIMARY KEY,
    KpiCode    VARCHAR(12)    NOT NULL CONSTRAINT UQ_Ac_KpiTopic_Code UNIQUE,
    KpiName    NVARCHAR(80)   NOT NULL,
    NumLabel   NVARCHAR(40)   NOT NULL,
    DenLabel   NVARCHAR(40)   NOT NULL,
    Direction  CHAR(1)        NOT NULL CONSTRAINT CK_Ac_KpiTopic_Dir CHECK (Direction IN ('H', 'L')),
    TargetPct  DECIMAL(9,2)   NOT NULL,
    Weight     DECIMAL(5,1)   NOT NULL,
    IsActive   BIT            NOT NULL CONSTRAINT DF_Ac_KpiTopic_Active DEFAULT 1,
    CreatedBy  NVARCHAR(100)  NULL,
    CreatedAt  DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_KpiTopic_At DEFAULT SYSDATETIME(),
    CONSTRAINT CK_Ac_KpiTopic_Target CHECK (TargetPct > 0 AND TargetPct <= 100),
    CONSTRAINT CK_Ac_KpiTopic_Weight CHECK (Weight >= 1 AND Weight <= 30)
);
GO

IF OBJECT_ID('dbo.Ac_KpiPerson') IS NULL
CREATE TABLE dbo.Ac_KpiPerson (
    PersonId     INT IDENTITY PRIMARY KEY,
    PersonName   NVARCHAR(80)  NOT NULL,
    PositionName NVARCHAR(80)  NOT NULL,
    IsActive     BIT           NOT NULL CONSTRAINT DF_Ac_KpiPerson_Active DEFAULT 1,
    CreatedBy    NVARCHAR(100) NULL,
    CreatedAt    DATETIME2(0)  NOT NULL CONSTRAINT DF_Ac_KpiPerson_At DEFAULT SYSDATETIME()
);
GO

IF COL_LENGTH('dbo.Ac_KpiEntry', 'PersonId') IS NULL
    ALTER TABLE dbo.Ac_KpiEntry ADD PersonId INT NOT NULL CONSTRAINT DF_Ac_KpiEntry_Person DEFAULT 0;
GO
IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'PK_Ac_KpiEntry')
   AND NOT EXISTS (
        SELECT 1
        FROM sys.index_columns ic
        JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
        JOIN sys.key_constraints k ON k.parent_object_id = ic.object_id AND k.unique_index_id = ic.index_id
        WHERE k.name = 'PK_Ac_KpiEntry' AND c.name = 'PersonId')
BEGIN
    ALTER TABLE dbo.Ac_KpiEntry DROP CONSTRAINT PK_Ac_KpiEntry;
    ALTER TABLE dbo.Ac_KpiEntry ADD CONSTRAINT PK_Ac_KpiEntry PRIMARY KEY (KpiYear, KpiMonth, KpiCode, PersonId);
END
GO

IF COL_LENGTH('dbo.Ac_KpiTopic', 'OwnerPersonId') IS NULL
    ALTER TABLE dbo.Ac_KpiTopic ADD OwnerPersonId INT NOT NULL CONSTRAINT DF_Ac_KpiTopic_Owner DEFAULT 0;
GO

IF OBJECT_ID('dbo.Ac_KpiAssign') IS NULL
CREATE TABLE dbo.Ac_KpiAssign (
    PersonId INT            NOT NULL,
    KpiCode  VARCHAR(12)    NOT NULL,
    Weight   DECIMAL(5,1)   NOT NULL,
    IsActive BIT            NOT NULL CONSTRAINT DF_Ac_KpiAssign_Active DEFAULT 1,
    CONSTRAINT PK_Ac_KpiAssign PRIMARY KEY (PersonId, KpiCode),
    CONSTRAINT FK_Ac_KpiAssign_Person FOREIGN KEY (PersonId) REFERENCES dbo.Ac_KpiPerson (PersonId),
    CONSTRAINT CK_Ac_KpiAssign_Code CHECK (KpiCode IN ('INT_ERR', 'EXT_ERR', 'TAX_ERR', 'COLLECT', 'BAD_DEBT', 'CHASE')),
    CONSTRAINT CK_Ac_KpiAssign_Weight CHECK (Weight >= 1 AND Weight <= 30)
);
GO
