/* สำรองฐานข้อมูล
   คู่กับโฟลเดอร์ไฟล์แนบ (Api/storage) ซึ่งไม่อยู่ในฐานและไม่อยู่ใน git
   งานที่สำรองทั้งคู่คือ Api/tools/backup-sales.ps1
   sp_Sys_BackupDatabase สำรองเฉพาะฐาน ไปที่โฟลเดอร์ใน Sys_BackupSetting
   รันซ้ำได้ */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID('dbo.Sys_BackupSetting') IS NULL
CREATE TABLE dbo.Sys_BackupSetting (
    Id    INT NOT NULL CONSTRAINT PK_Sys_BackupSetting PRIMARY KEY,
    DbDir NVARCHAR(400) NOT NULL,
    CONSTRAINT CK_Sys_BackupSetting_One CHECK (Id = 1)
);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Sys_BackupSetting WHERE Id = 1)
    INSERT dbo.Sys_BackupSetting (Id, DbDir) VALUES (1, N'D:\SalesBackup\db');
GO

CREATE OR ALTER PROCEDURE dbo.sp_Sys_BackupDatabase
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @dir NVARCHAR(400) = (SELECT DbDir FROM dbo.Sys_BackupSetting WHERE Id = 1);
    IF NULLIF(LTRIM(RTRIM(@dir)), N'') IS NULL THROW 50920, N'ยังไม่ได้ตั้งโฟลเดอร์สำรองใน Sys_BackupSetting', 1;
    IF @dir LIKE N'%''%' OR @dir LIKE N'%[;]%' THROW 50921, N'โฟลเดอร์สำรองใช้เครื่องหมายคำพูดหรือเซมิโคลอนไม่ได้', 1;
    DECLARE @file NVARCHAR(500) =
        @dir + CASE WHEN RIGHT(@dir, 1) IN (N'\', N'/') THEN N'' ELSE N'\' END
        + DB_NAME() + N'_' + CONVERT(CHAR(8), GETDATE(), 112) + N'.bak';
    DECLARE @sql NVARCHAR(MAX) =
        N'BACKUP DATABASE ' + QUOTENAME(DB_NAME()) + N' TO DISK = N''' + REPLACE(@file, N'''', N'''''') + N''' WITH INIT, CHECKSUM';
    EXEC (@sql);
    SELECT BackupFile = @file;
END;
GO
