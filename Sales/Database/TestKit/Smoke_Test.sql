/* =====================================================================
   ตรวจฐานทดสอบหลังติดตั้ง  (Install_TestDB.ps1 รันให้อัตโนมัติ หรือเปิดใน SSMS แล้วรันเองก็ได้)
   1) จำนวนข้อมูลที่ต้องมี หลัง sp_CL_SyncAll
   2) ทุก View อ่านได้ (ไม่มีคอลัมน์/ตารางที่อ้างผิด)
   3) Stored procedure หลักของทุกหน้าจอรันผ่าน
   4) object ที่ถูกอ้างถึงแต่ไม่มีอยู่จริง
   ผล : ตาราง Check / Result (PASS / FAIL / WARN)  มี FAIL = จบด้วย error
   batch ที่ขึ้นต้น --@quiet : Install_TestDB.ps1 ไม่แสดงผลลัพธ์ของ batch นั้น (มีแต่ผลของ proc)
   ===================================================================== */
SET NOCOUNT ON;
IF OBJECT_ID('tempdb..#smoke') IS NOT NULL DROP TABLE #smoke;
CREATE TABLE #smoke (ID INT IDENTITY, Area NVARCHAR(30), [Check] NVARCHAR(200), Expect NVARCHAR(40), Actual NVARCHAR(400), Result VARCHAR(4));
GO

/* ---------- 1) จำนวนข้อมูล ---------- */
DECLARE @chk TABLE (Area NVARCHAR(30), Name NVARCHAR(200), Q NVARCHAR(MAX), Op VARCHAR(2), Val INT, Sev VARCHAR(4));
INSERT @chk VALUES
 (N'CalLAB',  N'Instrument มีข้อมูล',                         N'SELECT COUNT(*) FROM dbo.Instrument',                               '>', 0, 'FAIL'),
 (N'CalLAB',  N'Quotation มีข้อมูล',                          N'SELECT COUNT(*) FROM dbo.Quotation',                                '>', 0, 'FAIL'),
 (N'Bridge',  N'วันที่ข้อความที่แปลงไม่ได้ (Instrument)',      N'SELECT COUNT(*) FROM dbo.Instrument WHERE (NULLIF(ReceiveDate,N'''') IS NOT NULL AND dbo.fn_CL_Date(ReceiveDate) IS NULL) OR (NULLIF(NextDate,N'''') IS NOT NULL AND dbo.fn_CL_Date(NextDate) IS NULL)', '=', 0, 'FAIL'),
 (N'Bridge',  N'v_CL_Instrument ครบทุกแถวของ Instrument',     N'SELECT ABS((SELECT COUNT(*) FROM dbo.v_CL_Instrument) - (SELECT COUNT(*) FROM dbo.Instrument))', '=', 0, 'FAIL'),
 (N'Bridge',  N'v_CL_RecallDetail มีข้อมูล',                  N'SELECT COUNT(*) FROM dbo.v_CL_RecallDetail',                        '>', 0, 'FAIL'),
 (N'Bridge',  N'v_CL_ItemStatus มีข้อมูล',                    N'SELECT COUNT(*) FROM dbo.v_CL_ItemStatus',                          '>', 0, 'FAIL'),
 (N'Recall',  N'Rc_Equipment',                                N'SELECT COUNT(*) FROM dbo.Rc_Equipment',                             '>', 0, 'FAIL'),
 (N'Recall',  N'Rc_CalEvent',                                 N'SELECT COUNT(*) FROM dbo.Rc_CalEvent',                              '>', 0, 'FAIL'),
 (N'Recall',  N'Rc_RecallTask',                               N'SELECT COUNT(*) FROM dbo.Rc_RecallTask',                            '>', 0, 'FAIL'),
 (N'Recall',  N'งาน Recall ที่กลับมาแล้ว (RECEIVED)',          N'SELECT COUNT(*) FROM dbo.Rc_RecallTask WHERE RecallStatus = ''RECEIVED''', '>', 0, 'FAIL'),
 (N'Recall',  N'งาน Recall ที่ยังค้าง (OPEN/OVERDUE/...)',     N'SELECT COUNT(*) FROM dbo.Rc_RecallTask WHERE RecallStatus NOT IN (''RECEIVED'',''CANCELLED'')', '>', 0, 'FAIL'),
 (N'Recall',  N'อัตรากลับมาสอบเทียบ 12 เดือนที่ครบกำหนดแล้ว (%)', N'SELECT CAST(100.0 * SUM(CASE WHEN RecallStatus = ''RECEIVED'' THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0) AS INT) FROM dbo.Rc_RecallTask WHERE DueDate BETWEEN DATEADD(MONTH, -12, GETDATE()) AND GETDATE()', '>', 20, 'WARN'),
 (N'Recall',  N'Rc_Equipment มีชื่อ Sale',                    N'SELECT COUNT(*) FROM dbo.Rc_Equipment WHERE IsActive = 1 AND NULLIF(SaleName, N'''') IS NULL', '=', 0, 'WARN'),
 (N'Quote',   N'Qt_Quotation',                                N'SELECT COUNT(*) FROM dbo.Qt_Quotation',                             '>', 0, 'FAIL'),
 (N'Quote',   N'Qt_Quotation ครบตาม Quotation (400 วันที่ sync)', N'SELECT COUNT(*) FROM dbo.v_CL_Quotation q WHERE NULLIF(q.QNNo, N'''') IS NOT NULL AND COALESCE(q.SubmitDate, q.InquiryDate) >= DATEADD(DAY, -400, CAST(GETDATE() AS DATE)) AND NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation t WHERE t.QNNo = q.QNNo)', '=', 0, 'FAIL'),
 (N'Quote',   N'Qt_QuotationItem',                            N'SELECT COUNT(*) FROM dbo.Qt_QuotationItem',                         '>', 0, 'FAIL'),
 (N'Quote',   N'QN รอ PO (WAIT_PO)',                          N'SELECT COUNT(*) FROM dbo.Qt_Quotation WHERE QStatus = ''WAIT_PO''',  '>', 0, 'WARN'),
 (N'Quote',   N'QN ที่ได้ PO/รับงานแล้ว',                       N'SELECT COUNT(*) FROM dbo.Qt_Quotation WHERE QStatus IN (''PO_RECEIVED'',''PARTIAL_PO'',''JOB_RECEIVED'',''INVOICED'')', '>', 0, 'WARN'),
 (N'Quote',   N'Subject ที่ไม่นับยอดขาย (Rental) ไม่อยู่ใน v_Qt_SalesQuotation', N'SELECT COUNT(*) FROM dbo.v_Qt_SalesQuotation WHERE Subject = N''Rental Fee''', '=', 0, 'FAIL'),
 (N'Status',  N'St_ItemTrack',                                N'SELECT COUNT(*) FROM dbo.St_ItemTrack',                             '>', 0, 'FAIL'),
 (N'Status',  N'มีงานค้างหลายขั้น (StatusCode ต่างกัน)',       N'SELECT COUNT(DISTINCT StatusCode) FROM dbo.v_St_Status',            '>', 2, 'WARN'),
 (N'Status',  N'งานที่ชำระแล้ว (มี RV)',                       N'SELECT COUNT(*) FROM dbo.St_ItemTrack WHERE TaxInvoiceNo IS NOT NULL', '>', 0, 'WARN'),
 (N'Customer',N'Cus_Party (sync จาก Customer)',               N'SELECT COUNT(*) FROM dbo.Cus_Party',                                '>', 0, 'FAIL'),
 (N'Customer',N'Cus_Contact (sync จาก Contact)',              N'SELECT COUNT(*) FROM dbo.Cus_Contact',                              '>', 0, 'WARN'),
 (N'KPI',     N'Kpi_SalesPerson (จาก Technical)',             N'SELECT COUNT(*) FROM dbo.Kpi_SalesPerson WHERE TechId IS NOT NULL', '>', 0, 'FAIL'),
 (N'KPI',     N'Kpi_SalesTarget',                             N'SELECT COUNT(*) FROM dbo.Kpi_SalesTarget',                          '>', 0, 'WARN'),
 (N'KPI',     N'Kpi_JobLog ไม่มี error',                      N'SELECT COUNT(*) FROM dbo.Kpi_JobLog WHERE Result = ''ERROR''',      '=', 0, 'WARN'),
 (N'Account', N'v_CL_Invoice มีหัว IV',                        N'SELECT COUNT(*) FROM dbo.v_CL_Invoice',                             '>', 0, 'WARN'),
 (N'Account', N'IV : Net + VAT = Grand',                       N'SELECT COUNT(*) FROM dbo.v_CL_Invoice WHERE ABS(Net + Vat - Grand) > 1', '=', 0, 'WARN'),
 (N'Account', N'RV : Net + VAT - WHT = Grand',                 N'SELECT COUNT(*) FROM dbo.v_CL_TaxInvoice WHERE IsCancelled = 0 AND ABS(Net + Vat - Wht - Grand) > 1', '=', 0, 'WARN'),
 (N'Account', N'AP : Net + VAT - WHT = Grand',                 N'SELECT COUNT(*) FROM dbo.v_CL_Payable WHERE ABS(Total - Discount + Vat - Wht - Grand) > 1', '=', 0, 'WARN'),
 (N'Account', N'RV ที่ไม่ยกเลิกหา IV ที่อ้างได้',               N'SELECT COUNT(*) FROM dbo.v_CL_TaxInvoice r WHERE r.IsCancelled = 0 AND NOT EXISTS (SELECT 1 FROM dbo.v_CL_TaxInvoiceRef x WHERE x.ReceiptNo = r.ReceiptNo)', '=', 0, 'WARN'),
 (N'Account', N'ลูกหนี้สอบเทียบใช้ยอดหัว IV',                  N'SELECT COUNT(*) FROM dbo.v_Ac_OpenInvoice WHERE Biz = ''CAL'' AND AmountSrc = ''IV''', '>', 0, 'WARN'),
 (N'Account', N'ภาษีขายรายเดือนมีข้อมูล',                      N'SELECT COUNT(*) FROM dbo.v_Ac_VatMonth WHERE Side = ''OUT''',        '>', 0, 'WARN'),
 (N'Account', N'ชนิดที่ระบบนี้ออก โปรแกรมเดิมไม่ออกซ้ำหลังวันเริ่ม', N'SELECT ISNULL(SUM(LegacyAfter), 0) FROM dbo.v_Ac_DocSeries',       '=', 0, 'FAIL'),
 (N'Account', N'เลข 50 ทวิ ไม่ชนกับโปรแกรมเดิม',                N'SELECT COUNT(*) FROM dbo.Ac_WHCert w JOIN dbo.tblWHTax t ON LTRIM(RTRIM(t.WHID)) = w.WHNo', '=', 0, 'FAIL');

DECLARE @a NVARCHAR(30), @n NVARCHAR(200), @q NVARCHAR(MAX), @op VARCHAR(2), @v INT, @sev VARCHAR(4), @r INT;
DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT Area, Name, Q, Op, Val, Sev FROM @chk;
OPEN c; FETCH NEXT FROM c INTO @a, @n, @q, @op, @v, @sev;
WHILE @@FETCH_STATUS = 0
BEGIN
    BEGIN TRY
        SET @r = NULL;
        DECLARE @sql NVARCHAR(MAX) = N'SELECT @r = (' + @q + N');';
        EXEC sp_executesql @sql, N'@r INT OUTPUT', @r = @r OUTPUT;
        INSERT #smoke (Area, [Check], Expect, Actual, Result)
        VALUES (@a, @n, @op + ' ' + CAST(@v AS VARCHAR(10)), CAST(@r AS NVARCHAR(20)),
                CASE WHEN (@op = '>' AND @r > @v) OR (@op = '=' AND @r = @v) THEN 'PASS' ELSE @sev END);
    END TRY
    BEGIN CATCH
        INSERT #smoke (Area, [Check], Expect, Actual, Result) VALUES (@a, @n, @op + ' ' + CAST(@v AS VARCHAR(10)), LEFT(ERROR_MESSAGE(), 400), @sev);
    END CATCH;
    FETCH NEXT FROM c INTO @a, @n, @q, @op, @v, @sev;
END;
CLOSE c; DEALLOCATE c;
GO

/* ---------- 2) ทุก View อ่านได้ ---------- */
DECLARE @v NVARCHAR(300), @sql NVARCHAR(MAX), @bad INT = 0, @cnt INT = 0;
DECLARE c CURSOR LOCAL FAST_FORWARD FOR
    SELECT QUOTENAME(SCHEMA_NAME(schema_id)) + N'.' + QUOTENAME(name) FROM sys.views ORDER BY name;
OPEN c; FETCH NEXT FROM c INTO @v;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @cnt += 1;
    BEGIN TRY
        SET @sql = N'DECLARE @x INT; SELECT TOP (1) @x = 1 FROM ' + @v + N';';
        EXEC (@sql);
    END TRY
    BEGIN CATCH
        SET @bad += 1;
        INSERT #smoke (Area, [Check], Expect, Actual, Result) VALUES (N'View', @v, N'อ่านได้', LEFT(ERROR_MESSAGE(), 400), 'FAIL');
    END CATCH;
    FETCH NEXT FROM c INTO @v;
END;
CLOSE c; DEALLOCATE c;
INSERT #smoke (Area, [Check], Expect, Actual, Result)
VALUES (N'View', N'View ทั้งหมดอ่านได้', CAST(@cnt AS NVARCHAR(10)) + N' view', CAST(@cnt - @bad AS NVARCHAR(10)) + N' ผ่าน', CASE WHEN @bad = 0 THEN 'PASS' ELSE 'FAIL' END);
GO

--@quiet
/* ---------- 3) Stored procedure หลักของแต่ละหน้าจอ (ผลลัพธ์ไม่แสดง ดูแค่ว่ารันผ่าน) ---------- */
DECLARE @t0 DATE = DATEFROMPARTS(YEAR(GETDATE()), 1, 1), @t1 DATE = CAST(GETDATE() AS DATE);
DECLARE @m0 DATE = DATEADD(MONTH, -1, DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1));
DECLARE @m1 DATE = EOMONTH(@m0);
DECLARE @p TABLE (Area NVARCHAR(30), Name NVARCHAR(200), Sql NVARCHAR(MAX));
INSERT @p VALUES
 (N'Recall',   N'sp_Rc_RecallScreen (90 วันข้างหน้า)', N'EXEC dbo.sp_Rc_RecallScreen @From = @t1, @To = @d90;'),
 (N'Recall',   N'fn_Rc_KPI',                          N'SELECT * FROM dbo.fn_Rc_KPI(@t1, 90);'),
 (N'Quote',    N'sp_Qt_Search (ปีนี้)',                N'EXEC dbo.sp_Qt_Search @Year = @y;'),
 (N'Quote',    N'sp_Qt_SalesDashboard (ปีนี้)',        N'EXEC dbo.sp_Qt_SalesDashboard @From = @t0, @To = @t1;'),
 (N'Status',   N'sp_St_Search (งานค้าง)',              N'EXEC dbo.sp_St_Search @View = ''INLAB'';'),
 (N'Status',   N'sp_St_Backlog',                      N'EXEC dbo.sp_St_Backlog;'),
 (N'KPI',      N'sp_Kpi_Actual (เดือนก่อน)',           N'EXEC dbo.sp_Kpi_Actual @From = @m0, @To = @m1;'),
 (N'KPI',      N'sp_Kpi_Scorecard (เดือนก่อน)',        N'EXEC dbo.sp_Kpi_Scorecard @From = @m0, @To = @m1;'),
 (N'KPI',      N'sp_Kpi_Pipeline',                    N'EXEC dbo.sp_Kpi_Pipeline;'),
 (N'KPI',      N'sp_Kpi_DataCheck ไม่มีรายการ HIGH',   N'DECLARE @dc TABLE (Severity VARCHAR(10), CheckCode VARCHAR(40), Item NVARCHAR(400), N INT, HowToFix NVARCHAR(400));
     INSERT @dc EXEC dbo.sp_Kpi_DataCheck;
     DECLARE @h NVARCHAR(400) = (SELECT TOP (1) CheckCode + N'' : '' + ISNULL(Item, N'''') FROM @dc WHERE Severity = ''HIGH'');
     IF @h IS NOT NULL THROW 50193, @h, 1;'),
 (N'Customer', N'sp_Cus_TransferSale + Undo (rollback)', N'BEGIN TRAN;
     DECLARE @p INT, @f INT, @to INT, @tid INT, @ids NVARCHAR(20);
     SELECT TOP (1) @p = p.PartyID, @f = p.SaleID FROM dbo.Cus_Party p WHERE p.SaleID IS NOT NULL ORDER BY p.PartyID;
     SELECT TOP (1) @to = SaleID FROM dbo.Kpi_SalesPerson WHERE SaleID IS NOT NULL AND SaleID <> @f;
     IF @p IS NULL OR @to IS NULL THROW 50190, N''ไม่มีลูกค้าที่มี SaleID หรือเซลล์ปลายทาง'', 1;
     SET @ids = CAST(@p AS NVARCHAR(20));
     DECLARE @r TABLE (TransferID INT, PartyCount INT);
     INSERT @r EXEC dbo.sp_Cus_TransferSale @FromSaleID = @f, @ToSaleID = @to, @PartyIDs = @ids;
     SELECT @tid = TransferID FROM @r;
     IF NOT EXISTS (SELECT 1 FROM dbo.Cus_Party WHERE PartyID = @p AND SaleID = @to) THROW 50191, N''โอนแล้ว SaleID ไม่เปลี่ยน'', 1;
     EXEC dbo.sp_Cus_UndoTransfer @TransferID = @tid;
     IF NOT EXISTS (SELECT 1 FROM dbo.Cus_Party WHERE PartyID = @p AND SaleID = @f) THROW 50192, N''ย้อนกลับแล้ว SaleID ไม่กลับ'', 1;
     ROLLBACK;');
DECLARE @a NVARCHAR(30), @n NVARCHAR(200), @s NVARCHAR(MAX), @d90 DATE = DATEADD(DAY, 90, CAST(GETDATE() AS DATE)), @y INT = YEAR(GETDATE());
DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT Area, Name, Sql FROM @p;
OPEN c; FETCH NEXT FROM c INTO @a, @n, @s;
WHILE @@FETCH_STATUS = 0
BEGIN
    BEGIN TRY
        EXEC sp_executesql @s, N'@t0 DATE, @t1 DATE, @m0 DATE, @m1 DATE, @d90 DATE, @y INT', @t0, @t1, @m0, @m1, @d90, @y;
        INSERT #smoke (Area, [Check], Expect, Actual, Result) VALUES (@a, @n, N'รันผ่าน', N'ok', 'PASS');
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK;
        INSERT #smoke (Area, [Check], Expect, Actual, Result) VALUES (@a, @n, N'รันผ่าน', LEFT(ERROR_MESSAGE(), 400), 'FAIL');
    END CATCH;
    FETCH NEXT FROM c INTO @a, @n, @s;
END;
CLOSE c; DEALLOCATE c;
GO

/* ---------- 4) object ที่ถูกอ้างแต่ไม่มีจริง (proc/view/function อ้างตารางผิดชื่อ) ---------- */
INSERT #smoke (Area, [Check], Expect, Actual, Result)
SELECT N'Ref', OBJECT_NAME(d.referencing_id) + N' -> ' + ISNULL(d.referenced_schema_name + N'.', N'') + d.referenced_entity_name,
       N'มี object', N'ไม่พบ', 'WARN'
FROM sys.sql_expression_dependencies d
WHERE d.referenced_id IS NULL AND d.referenced_database_name IS NULL AND d.referenced_server_name IS NULL
  AND d.referenced_schema_name IS NOT NULL          -- ไม่มี schema = alias ใน UPDATE/DELETE หรือ inserted/deleted ไม่ใช่ปัญหา
  AND d.referenced_entity_name NOT LIKE N'#%' AND d.referenced_entity_name NOT LIKE N'@%'
  AND OBJECT_ID(ISNULL(d.referenced_schema_name, N'dbo') + N'.' + d.referenced_entity_name) IS NULL
  AND TYPE_ID(d.referenced_entity_name) IS NULL
  AND d.is_ambiguous = 0
GROUP BY d.referencing_id, d.referenced_schema_name, d.referenced_entity_name;
GO

/* ---------- สรุป ---------- */
SELECT Area, [Check], Expect, Actual, Result FROM #smoke ORDER BY CASE Result WHEN 'FAIL' THEN 0 WHEN 'WARN' THEN 1 ELSE 2 END, ID;
SELECT Total = COUNT(*), Pass = SUM(CASE WHEN Result = 'PASS' THEN 1 ELSE 0 END),
       Warn = SUM(CASE WHEN Result = 'WARN' THEN 1 ELSE 0 END), Fail = SUM(CASE WHEN Result = 'FAIL' THEN 1 ELSE 0 END)
FROM #smoke;
GO

/* ---------- มี FAIL = จบด้วย error (แยก batch ให้ผลด้านบนแสดงก่อน) ---------- */
DECLARE @f INT = (SELECT COUNT(*) FROM #smoke WHERE Result = 'FAIL');
IF @f > 0
BEGIN
    DECLARE @m NVARCHAR(200) = N'Smoke test ไม่ผ่าน ' + CAST(@f AS NVARCHAR(10)) + N' รายการ (ดูตารางด้านบน)';
    THROW 50180, @m, 1;
END;
GO
