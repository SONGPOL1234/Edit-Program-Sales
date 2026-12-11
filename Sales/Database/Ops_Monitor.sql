/* =====================================================================
   Ops_Monitor.sql : เฝ้าสำหรับผู้จัดการฝ่ายขาย รวมบัญชีที่ดูอยู่
   รันซ้ำได้  รันด้วย sqlcmd ต้องใส่ -I -f 65001

   Sys_ModuleCheck          หนึ่งแถวต่อการตรวจหนึ่งครั้ง เก็บ 90 วัน
   v_Sys_ModuleCheckLatest  ผลล่าสุดของแต่ละการตรวจ
   sp_Sys_RunModuleChecks   ตรวจวัตถุหลักของ sales crm training repair procurement
                            บัญชีจาก v_Ac_OpenInvoice (ค้าง เกินกำหนด เกินวงเงิน)
                            และผลล่าสุดของซิงก์คืน / ปิดเดือนใน Kpi_JobLog
   สถานะ OK ปกติ · WARN ต้องดู · FAIL ใช้ไม่ได้
   ใบค้างมีได้ตามปกติ  เกินกำหนดหรือเกินวงเงินจึงเป็น WARN
   ===================================================================== */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID('dbo.Sys_ModuleCheck') IS NULL
CREATE TABLE dbo.Sys_ModuleCheck (
    CheckId    INT IDENTITY PRIMARY KEY,
    ModuleCode VARCHAR(20)   NOT NULL,
    CheckCode  VARCHAR(40)   NOT NULL,
    Title      NVARCHAR(120) NOT NULL,
    Status     VARCHAR(10)   NOT NULL CHECK (Status IN ('OK', 'WARN', 'FAIL')),
    Detail     NVARCHAR(400) NULL,
    CheckedAt  DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME(),
    CheckedBy  NVARCHAR(100) NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Sys_ModuleCheck_Latest' AND object_id = OBJECT_ID('dbo.Sys_ModuleCheck'))
    CREATE INDEX IX_Sys_ModuleCheck_Latest ON dbo.Sys_ModuleCheck (ModuleCode, CheckCode, CheckId DESC);
GO

CREATE OR ALTER VIEW dbo.v_Sys_ModuleCheckLatest
AS
SELECT CheckId, ModuleCode, CheckCode, Title, Status, Detail, CheckedAt, CheckedBy
FROM (
    SELECT *, rn = ROW_NUMBER() OVER (PARTITION BY ModuleCode, CheckCode ORDER BY CheckId DESC)
    FROM dbo.Sys_ModuleCheck
) x
WHERE rn = 1;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Sys_RunModuleChecks @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DELETE dbo.Sys_ModuleCheck WHERE CheckedAt < DATEADD(DAY, -90, SYSDATETIME());

    DECLARE @c TABLE (
        Seq INT IDENTITY, ModuleCode VARCHAR(20), CheckCode VARCHAR(40), Title NVARCHAR(120), Obj SYSNAME, Unit NVARCHAR(20)
    );
    INSERT @c (ModuleCode, CheckCode, Title, Obj, Unit) VALUES
        ('sales', 'quotation', N'ใบเสนอราคา', 'dbo.Qt_Quotation', N'ใบ'),
        ('crm', 'customers', N'ทะเบียนลูกค้า', 'dbo.Cus_Party', N'ราย'),
        ('crm', 'recall', N'งาน Recall', 'dbo.Rc_RecallTask', N'งาน'),
        ('training', 'classes', N'รุ่นอบรม', 'dbo.Tr_Class', N'รุ่น'),
        ('repair', 'jobs', N'ใบซ่อม', 'dbo.v_Qt_RepairJob', N'ใบ'),
        ('procurement', 'suppliers', N'ผู้ขาย', 'dbo.Pd_Supplier', N'ราย'),
        ('procurement', 'orders', N'ใบสั่งซื้อ', 'dbo.Pd_PurchaseOrder', N'ใบ');

    DECLARE @i INT = 1, @max INT = (SELECT COUNT(*) FROM @c);
    DECLARE @m VARCHAR(20), @code VARCHAR(40), @title NVARCHAR(120), @obj SYSNAME, @unit NVARCHAR(20);
    DECLARE @n INT, @sql NVARCHAR(300);
    WHILE @i <= @max
    BEGIN
        SELECT @m = ModuleCode, @code = CheckCode, @title = Title, @obj = Obj, @unit = Unit FROM @c WHERE Seq = @i;
        IF OBJECT_ID(@obj) IS NULL
            INSERT dbo.Sys_ModuleCheck (ModuleCode, CheckCode, Title, Status, Detail, CheckedBy)
            VALUES (@m, @code, @title, 'FAIL', N'ไม่พบ ' + @obj, @User);
        ELSE BEGIN
            SET @n = 0;
            SET @sql = N'SELECT @n = COUNT(*) FROM ' + @obj;
            EXEC sp_executesql @sql, N'@n INT OUTPUT', @n = @n OUTPUT;
            INSERT dbo.Sys_ModuleCheck (ModuleCode, CheckCode, Title, Status, Detail, CheckedBy)
            VALUES (@m, @code, @title, 'OK', CONCAT(N'มี ', @n, N' ', @unit), @User);
        END
        SET @i += 1;
    END

    /* บัญชีที่ผู้จัดการฝ่ายขายดู : นิยามเกินกำหนดเดียวกับ v_Ac_OpenInvoice */
    DECLARE @res VARCHAR(10), @ended DATETIME2(0), @msg NVARCHAR(400), @st VARCHAR(10), @detail NVARCHAR(400);
    DECLARE @openN INT = 0, @openAmt DECIMAL(18,2) = 0, @overN INT = 0, @overAmt DECIMAL(18,2) = 0, @overDays INT = 0, @limN INT = 0;
    IF OBJECT_ID('dbo.v_Ac_OpenInvoice') IS NULL
        INSERT dbo.Sys_ModuleCheck (ModuleCode, CheckCode, Title, Status, Detail, CheckedBy) VALUES
            ('finance', 'open-invoice', N'ใบแจ้งหนี้ค้าง', 'FAIL', N'ไม่พบ dbo.v_Ac_OpenInvoice', @User),
            ('finance', 'overdue', N'หนี้เกินกำหนด', 'FAIL', N'ไม่พบ dbo.v_Ac_OpenInvoice', @User),
            ('finance', 'over-limit', N'ลูกค้าเกินวงเงิน', 'FAIL', N'ไม่พบ dbo.v_Ac_OpenInvoice', @User);
    ELSE BEGIN
        SELECT @openN = COUNT(*),
               @openAmt = ISNULL(SUM(Amount), 0),
               @overN = ISNULL(SUM(CASE WHEN IsOver = 1 THEN 1 ELSE 0 END), 0),
               @overAmt = ISNULL(SUM(CASE WHEN IsOver = 1 THEN Amount ELSE 0 END), 0),
               @overDays = ISNULL(MAX(CASE WHEN IsOver = 1 THEN DaysOver END), 0)
        FROM dbo.v_Ac_OpenInvoice;
        INSERT dbo.Sys_ModuleCheck (ModuleCode, CheckCode, Title, Status, Detail, CheckedBy)
        VALUES ('finance', 'open-invoice', N'ใบแจ้งหนี้ค้าง', 'OK',
                CONCAT(N'ค้าง ', @openN, N' ใบ รวม ', CONVERT(VARCHAR(30), CAST(@openAmt AS MONEY), 1), N' บาท'), @User);
        IF @overN > 0
            SELECT @st = 'WARN', @detail = CONCAT(N'เกินกำหนด ', @overN, N' ใบ รวม ', CONVERT(VARCHAR(30), CAST(@overAmt AS MONEY), 1), N' บาท นานสุด ', @overDays, N' วัน');
        ELSE
            SELECT @st = 'OK', @detail = N'ไม่มีใบเกินกำหนด';
        INSERT dbo.Sys_ModuleCheck (ModuleCode, CheckCode, Title, Status, Detail, CheckedBy)
        VALUES ('finance', 'overdue', N'หนี้เกินกำหนด', @st, @detail, @User);
        SELECT @limN = COUNT(*)
        FROM (
            SELECT p.CustomerNo
            FROM dbo.Cus_Party p
            JOIN dbo.v_Ac_OpenInvoice o ON o.CustomerID = p.CustomerNo
            WHERE p.IsActive = 1 AND p.CreditLimit > 0
            GROUP BY p.CustomerNo, p.CreditLimit
            HAVING SUM(o.Amount) > p.CreditLimit
        ) x;
        IF @limN > 0
            SELECT @st = 'WARN', @detail = CONCAT(N'เกินวงเงิน ', @limN, N' ราย');
        ELSE
            SELECT @st = 'OK', @detail = N'ไม่มีลูกค้าที่หนี้เกินวงเงินที่กำหนด';
        INSERT dbo.Sys_ModuleCheck (ModuleCode, CheckCode, Title, Status, Detail, CheckedBy)
        VALUES ('finance', 'over-limit', N'ลูกค้าเกินวงเงิน', @st, @detail, @User);
    END

    /* ซิงก์คืน : ปกติถ้ารันสำเร็จภายใน 36 ชั่วโมง */
    SELECT TOP (1) @res = Result, @ended = EndedAt, @msg = Message
    FROM dbo.Kpi_JobLog WHERE JobName = 'NIGHTLY' ORDER BY LogID DESC;
    IF @ended IS NULL AND @res IS NULL
        SELECT @st = 'WARN', @detail = N'ยังไม่มีการรัน';
    ELSE IF @res <> 'OK'
        SELECT @st = 'FAIL', @detail = CONCAT(N'ผล ', @res, N' ', NULLIF(@msg, N''));
    ELSE IF @ended < DATEADD(HOUR, -36, SYSDATETIME())
        SELECT @st = 'WARN', @detail = CONCAT(N'สำเร็จล่าสุด ', CONVERT(CHAR(16), @ended, 120), N' เกิน 36 ชั่วโมง');
    ELSE
        SELECT @st = 'OK', @detail = CONCAT(N'สำเร็จล่าสุด ', CONVERT(CHAR(16), @ended, 120));
    INSERT dbo.Sys_ModuleCheck (ModuleCode, CheckCode, Title, Status, Detail, CheckedBy)
    VALUES ('ops', 'nightly', N'ซิงก์ CalLAB', @st, @detail, @User);

    /* ปิดเดือน : วันที่ 1 ยังไม่รันวันนี้ได้ หลังนั้นต้องเป็นเดือนก่อน */
    DECLARE @py SMALLINT = YEAR(DATEADD(MONTH, -1, GETDATE())), @pm TINYINT = MONTH(DATEADD(MONTH, -1, GETDATE()));
    DECLARE @expect NVARCHAR(20) = CONCAT(@py, '-', @pm);
    DECLARE @older NVARCHAR(20) = CONCAT(YEAR(DATEADD(MONTH, -2, GETDATE())), '-', MONTH(DATEADD(MONTH, -2, GETDATE())));
    SET @res = NULL; SET @ended = NULL; SET @msg = NULL;
    SELECT TOP (1) @res = Result, @ended = EndedAt, @msg = Message
    FROM dbo.Kpi_JobLog WHERE JobName = 'CLOSE_MONTH' ORDER BY LogID DESC;
    IF @ended IS NULL AND @res IS NULL
        SELECT @st = 'WARN', @detail = N'ยังไม่มีการรัน';
    ELSE IF @res <> 'OK'
        SELECT @st = 'FAIL', @detail = CONCAT(N'ผล ', @res, N' ', NULLIF(@msg, N''));
    ELSE IF @msg = @expect
        SELECT @st = 'OK', @detail = CONCAT(N'ปิดเดือน ', @msg, N' เมื่อ ', CONVERT(CHAR(16), @ended, 120));
    ELSE IF DAY(GETDATE()) = 1 AND @msg = @older
        SELECT @st = 'OK', @detail = CONCAT(N'ปิดเดือน ', @msg, N' แล้ว รอรันของเดือน ', @expect, N' วันนี้');
    ELSE
        SELECT @st = 'WARN', @detail = CONCAT(N'ล่าสุด ', @msg, N' เมื่อ ', CONVERT(CHAR(16), @ended, 120), N' ยังไม่ปิดเดือน ', @expect);
    INSERT dbo.Sys_ModuleCheck (ModuleCode, CheckCode, Title, Status, Detail, CheckedBy)
    VALUES ('ops', 'close-month', N'ปิดเดือน KPI', @st, @detail, @User);
END;
GO
