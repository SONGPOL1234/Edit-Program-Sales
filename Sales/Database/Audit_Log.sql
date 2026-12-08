/* บันทึกการกระทำ : ใคร ทำอะไร กับเอกสารไหน เมื่อไร และค่าที่ส่งเข้ามา
   API เขียนให้ทุก POST ที่สำเร็จ  รันซ้ำได้ */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID('dbo.Sys_AuditLog') IS NULL
CREATE TABLE dbo.Sys_AuditLog (
    AuditID     BIGINT IDENTITY PRIMARY KEY,
    At          DATETIME2(0)  NOT NULL CONSTRAINT DF_Sys_AuditLog_At DEFAULT SYSDATETIME(),
    LoginName   NVARCHAR(128) NULL,
    DisplayName NVARCHAR(100) NULL,
    Method      VARCHAR(8)    NOT NULL,
    Path        NVARCHAR(300) NOT NULL,
    DocRef      NVARCHAR(80)  NULL,
    Action      NVARCHAR(80)  NULL,
    StatusCode  INT           NOT NULL,
    Detail      NVARCHAR(MAX) NULL,
    Ip          VARCHAR(45)   NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Sys_AuditLog_At' AND object_id = OBJECT_ID('dbo.Sys_AuditLog'))
    CREATE INDEX IX_Sys_AuditLog_At ON dbo.Sys_AuditLog (At DESC, AuditID DESC);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Sys_AuditLog_Doc' AND object_id = OBJECT_ID('dbo.Sys_AuditLog'))
    CREATE INDEX IX_Sys_AuditLog_Doc ON dbo.Sys_AuditLog (DocRef, AuditID DESC);
GO
