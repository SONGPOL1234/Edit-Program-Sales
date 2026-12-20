/* =====================================================================
   SQL Agent Jobs ของระบบขาย  -  รันในฐานข้อมูลที่ติดตั้งระบบ (USE <ฐานของ CalLAB> ก่อนรัน)
   รันซ้ำได้ : ลบ Job ชื่อเดิมแล้วสร้างใหม่
     1) Sales - Nightly Sync      ทุกวัน 02:00  EXEC dbo.sp_CL_SyncAll        (ข้อมูล CalLAB + ทะเบียนเซลล์ + เป้าปีหน้าในเดือน ธ.ค.)
     2) Calibration Recall - Daily ทุกวัน 07:30 อัปเดตงาน Recall, แจ้งเตือน 90/60/30, อีเมลสรุปให้ Sale (แทนตัวอย่างใน Recall_System.sql 3.4)
     3) Sales KPI - Close Month   วันที่ 1 03:00 EXEC dbo.sp_Kpi_CloseLastMonth
     4) Sales - Notify            ทุกวัน 08:00  EXEC dbo.sp_Sys_RefreshNotify   (รายการในระบบ  การส่งอีเมล/LINE อยู่ที่ Register-SalesJobs.ps1)
     5) Sales - Nightly Backup    ทุกวัน 01:30  EXEC dbo.sp_Sys_BackupDatabase  (เฉพาะฐาน  โฟลเดอร์ไฟล์แนบสำรองคู่กันด้วย Api/tools/backup-sales.ps1)
   บัญชีที่ SQL Agent ใช้ต้องมีใน Sys_UserRole เป็น SALES_MGR / GM / MD (sp_Kpi_Scorecard ตรวจสิทธิ์)
   SQL Express ไม่มี SQL Server Agent : ใช้ Register-SalesJobs.ps1 สร้างงานชุดเดียวกันใน Windows Task Scheduler
   ผลการทำงานดูได้ที่ msdb (Job History) และ dbo.Kpi_JobLog  งานของ Task Scheduler ดูที่ Kpi_JobLog กับประวัติงานใน Task Scheduler
   ===================================================================== */
SET NOCOUNT ON;
DECLARE @db SYSNAME = DB_NAME();
IF @db IN ('master','msdb','model','tempdb') THROW 50150, N'ให้ USE ฐานข้อมูลของระบบก่อนรันสคริปต์นี้', 1;

DECLARE @jobs TABLE (JobName SYSNAME, Cmd NVARCHAR(400), FreqType INT, FreqInterval INT, StartTime INT, NeedObj SYSNAME);
INSERT @jobs VALUES
 (N'Sales - Nightly Sync',      N'EXEC dbo.sp_CL_SyncAll;',            4, 1, 020000, N'dbo.sp_CL_SyncAll'),
 (N'Calibration Recall - Daily', N'EXEC dbo.sp_Rc_RunDaily; EXEC dbo.sp_Rc_SendNotifications @SendToCustomer = 0; EXEC dbo.sp_Rc_DailySaleSummary;', 4, 1, 073000, N'dbo.sp_Rc_RunDaily'),
 (N'Sales KPI - Close Month',   N'EXEC dbo.sp_Kpi_CloseLastMonth;',   16, 1, 030000, N'dbo.sp_Kpi_CloseLastMonth'),   -- 16 = รายเดือน วันที่ FreqInterval
 (N'Sales - Commission',       N'EXEC dbo.sp_Cus_CalculateCommission;', 16, 1, 040000, N'dbo.sp_Cus_CalculateCommission'),   -- ค่าคอมเดือนก่อนหน้า (แจ้งผ่าน outbox-worker)
 (N'Sales - Notify',           N'EXEC dbo.sp_Sys_RefreshNotify;',     4, 1, 080000, N'dbo.sp_Sys_RefreshNotify'),
 (N'Sales - Credit Hold',      N'EXEC dbo.sp_Cus_RefreshCreditHold;', 4, 1, 023000, N'dbo.sp_Cus_RefreshCreditHold'),   -- ระงับ/ปลดวงเงินเครดิตอัตโนมัติ แล้วแจ้งผ่าน outbox
 (N'Sales - Nightly Backup',   N'EXEC dbo.sp_Sys_BackupDatabase;',    4, 1, 013000, N'dbo.sp_Sys_BackupDatabase');

DECLARE @n SYSNAME, @c NVARCHAR(400), @ft INT, @fi INT, @st INT, @o SYSNAME, @jid UNIQUEIDENTIFIER;
DECLARE cur CURSOR LOCAL FAST_FORWARD FOR SELECT JobName, Cmd, FreqType, FreqInterval, StartTime, NeedObj FROM @jobs;
OPEN cur; FETCH NEXT FROM cur INTO @n, @c, @ft, @fi, @st, @o;
WHILE @@FETCH_STATUS = 0
BEGIN
    IF OBJECT_ID(@o) IS NULL
        PRINT N'ข้าม ' + @n + N' : ยังไม่มี ' + @o;
    ELSE
    BEGIN
        IF EXISTS (SELECT 1 FROM msdb.dbo.sysjobs WHERE name = @n) EXEC msdb.dbo.sp_delete_job @job_name = @n;
        SET @jid = NULL;
        EXEC msdb.dbo.sp_add_job @job_name = @n, @enabled = 1, @description = N'ระบบขาย (Sales) สร้างจาก SQL_Agent_Jobs.sql', @job_id = @jid OUTPUT;
        EXEC msdb.dbo.sp_add_jobstep @job_id = @jid, @step_name = N'run', @subsystem = N'TSQL', @database_name = @db, @command = @c,
                                     @retry_attempts = 1, @retry_interval = 10;
        EXEC msdb.dbo.sp_add_jobschedule @job_id = @jid, @name = N'schedule', @freq_type = @ft, @freq_interval = @fi,
                                         @freq_recurrence_factor = 1, @active_start_time = @st;
        EXEC msdb.dbo.sp_add_jobserver @job_id = @jid, @server_name = N'(local)';
        PRINT N'สร้าง ' + @n;
    END;
    FETCH NEXT FROM cur INTO @n, @c, @ft, @fi, @st, @o;
END;
CLOSE cur; DEALLOCATE cur;
GO
/* ตรวจ
SELECT j.name, j.enabled, s.next_run_date, s.next_run_time FROM msdb.dbo.sysjobs j JOIN msdb.dbo.sysjobschedules s ON s.job_id = j.job_id WHERE j.name LIKE N'Sales%';
EXEC msdb.dbo.sp_start_job @job_name = N'Sales - Nightly Sync';      -- ทดลองรันทันที
SELECT TOP 20 * FROM dbo.Kpi_JobLog ORDER BY LogID DESC;
*/
