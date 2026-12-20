/* สมัครรับรายงานตามบทบาท
   ตาราง Sys_ReportSubscription ระบุว่ารายงานแต่ละตัว (WEEKLY / COMMISSION / CALQUALITY) ส่งให้บทบาทใดบ้าง
   ค่าเริ่มต้น = ผู้บริหาร (SALES_MGR / GM / MD) เท่ากับพฤติกรรมเดิมของ tools/recipients.js
   หน้าแก้ไข : ผู้ดูแลระบบ > รายงานตามบทบาท (public/admin/reports.html) ผ่าน /api/reports
   tools/weekly-report.js / commission-monthly.js / calquality-check.js อ่านผู้รับจากตารางนี้ (ถ้าไม่มีตารางใช้ผู้บริหารตามเดิม)
   รันซ้ำได้  รันหลัง Auth_Customer.sql (ต้องมี Sys_Role / Sys_UserRole) :
     sqlcmd -S .\SQLEXPRESS -E -d CalLAB -I -f 65001 -i Report_Subscription.sql
   ตรวจ : SELECT * FROM dbo.Sys_ReportSubscription; */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID('dbo.Sys_ReportSubscription') IS NULL
CREATE TABLE dbo.Sys_ReportSubscription (
    ReportCode VARCHAR(20)   NOT NULL,
    RoleCode   VARCHAR(20)   NOT NULL,
    IsActive   BIT           NOT NULL CONSTRAINT DF_Sys_ReportSub_Active DEFAULT 1,
    UpdatedAt  DATETIME2(0)  NOT NULL CONSTRAINT DF_Sys_ReportSub_At DEFAULT SYSDATETIME(),
    UpdatedBy  NVARCHAR(100) NULL,
    CONSTRAINT PK_Sys_ReportSubscription PRIMARY KEY (ReportCode, RoleCode)
);
GO

/* ค่าเริ่มต้น : ผู้บริหาร (ถ้าทั้งตารางยังว่าง) */
IF NOT EXISTS (SELECT 1 FROM dbo.Sys_ReportSubscription)
BEGIN
    INSERT dbo.Sys_ReportSubscription (ReportCode, RoleCode) VALUES
        (N'WEEKLY',     N'SALES_MGR'), (N'WEEKLY',     N'GM'), (N'WEEKLY',     N'MD'),
        (N'COMMISSION', N'SALES_MGR'), (N'COMMISSION', N'GM'), (N'COMMISSION', N'MD'),
        (N'CALQUALITY', N'SALES_MGR'), (N'CALQUALITY', N'GM'), (N'CALQUALITY', N'MD'),
        (N'WARRANTY',   N'SALES_MGR'), (N'WARRANTY',   N'GM'), (N'WARRANTY',   N'MD');
END
GO

/* บันทึกบทบาทที่สมัครรับรายงาน : @Roles = JSON array ของ RoleCode  (ปิดเดิมทั้งหมดแล้วเปิดตามที่เลือก) */
CREATE OR ALTER PROCEDURE dbo.sp_Sys_SaveReportSubscription
    @ReportCode VARCHAR(20),
    @Roles      NVARCHAR(400),
    @ByUser     NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    UPDATE dbo.Sys_ReportSubscription SET IsActive = 0, UpdatedAt = SYSDATETIME(), UpdatedBy = @ByUser
    WHERE ReportCode = @ReportCode;

    IF NULLIF(@Roles, N'') IS NOT NULL
    BEGIN
        DECLARE @r TABLE (RoleCode VARCHAR(20) PRIMARY KEY);
        INSERT @r (RoleCode)
        SELECT value FROM OPENJSON(@Roles) WHERE value IN (SELECT RoleCode FROM dbo.Sys_Role);

        MERGE dbo.Sys_ReportSubscription AS t
        USING @r AS s ON t.ReportCode = @ReportCode AND t.RoleCode = s.RoleCode
        WHEN MATCHED THEN UPDATE SET IsActive = 1, UpdatedAt = SYSDATETIME(), UpdatedBy = @ByUser
        WHEN NOT MATCHED BY TARGET THEN INSERT (ReportCode, RoleCode, IsActive, UpdatedAt, UpdatedBy)
            VALUES (@ReportCode, s.RoleCode, 1, SYSDATETIME(), @ByUser);
    END;

    SELECT Count = COUNT(*) FROM dbo.Sys_ReportSubscription WHERE ReportCode = @ReportCode AND IsActive = 1;
END;
GO