/* ตารางจำว่ารันสคริปต์ลำดับไหนไปแล้ว
   Install-Sales.ps1 เป็นผู้บันทึกแถวหลังแต่ละไฟล์สำเร็จ  รันไฟล์นี้ซ้ำได้ */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID('dbo.Sys_SchemaVersion') IS NULL
CREATE TABLE dbo.Sys_SchemaVersion (
    VersionNo  INT            NOT NULL CONSTRAINT PK_Sys_SchemaVersion PRIMARY KEY,
    ScriptFile NVARCHAR(260)  NOT NULL,
    ScriptHash CHAR(64)       NULL,
    AppliedAt  DATETIME2(0)   NOT NULL CONSTRAINT DF_Sys_SchemaVersion_At DEFAULT SYSDATETIME(),
    AppliedBy  NVARCHAR(128)  NOT NULL CONSTRAINT DF_Sys_SchemaVersion_By DEFAULT SUSER_SNAME(),
    Note       NVARCHAR(400)  NULL
);
GO
