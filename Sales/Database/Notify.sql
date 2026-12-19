/* แจ้งเตือนในระบบ : รออนุมัติ, ใบใกล้หมดอายุยืนราคา, ลูกค้าเลยวันนัดจ่าย
   sp_Sys_RefreshNotify สร้างรายการที่ยังเปิดอยู่ให้ผู้ที่เกี่ยวข้อง
   การส่งอีเมลหรือ LINE ทำที่ Api/tools/notify-send.js (ต้องตั้งค่าไว้ก่อน)
   วันยืนราคาของใบที่ไม่มี Due Date = วันส่ง + 30 วัน  ให้ตรงกับ VALID_DAYS ใน modules/sales/quotation.js
   รันซ้ำได้ */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID('dbo.Sys_Notify') IS NULL
CREATE TABLE dbo.Sys_Notify (
    NotifyID  BIGINT IDENTITY PRIMARY KEY,
    LoginName NVARCHAR(128) NOT NULL,
    Kind      VARCHAR(20)   NOT NULL,
    Title     NVARCHAR(200) NOT NULL,
    Body      NVARCHAR(500) NULL,
    Href      NVARCHAR(300) NULL,
    DocRef    NVARCHAR(80)  NULL,
    DueDate   DATE          NULL,
    Source    VARCHAR(10)   NOT NULL CONSTRAINT DF_Sys_Notify_Src DEFAULT 'JOB',
    CreatedAt DATETIME2(0)  NOT NULL CONSTRAINT DF_Sys_Notify_At DEFAULT SYSDATETIME(),
    ReadAt    DATETIME2(0)  NULL,
    MailedAt  DATETIME2(0)  NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Sys_Notify_User' AND object_id = OBJECT_ID('dbo.Sys_Notify'))
    CREATE INDEX IX_Sys_Notify_User ON dbo.Sys_Notify (LoginName, ReadAt, NotifyID DESC);
GO

CREATE OR ALTER PROCEDURE dbo.sp_Sys_RefreshNotify
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    DECLARE @key TABLE (LoginName NVARCHAR(128) PRIMARY KEY, SaleKey NVARCHAR(100) NULL);
    INSERT @key
    SELECT u.LoginName, REPLACE(REPLACE(LOWER(u.SaleName), N' ', N''), N'.', N'')
    FROM dbo.Sys_User u WHERE u.IsActive = 1;

    IF OBJECT_ID('tempdb..#n') IS NOT NULL DROP TABLE #n;
    CREATE TABLE #n (
        LoginName NVARCHAR(128) NOT NULL,
        Kind VARCHAR(20) NOT NULL,
        Title NVARCHAR(200) NOT NULL,
        Body NVARCHAR(500) NULL,
        Href NVARCHAR(300) NULL,
        DocRef NVARCHAR(80) NULL,
        DueDate DATE NULL
    );

    /* อนุมัติใบเสนอราคาที่ยังค้าง  ตามระดับที่บทบาทนั้นตัดสินได้ และไม่ใช่คนขอเอง */
    INSERT #n (LoginName, Kind, Title, Body, Href, DocRef)
    SELECT DISTINCT u.LoginName, 'APPROVAL',
           N'รออนุมัติ ' + a.QNNo,
           N'ระดับ ' + CONVERT(NVARCHAR(10), s.CurrentLevel) + N' · ' + ISNULL(q.CustomerName, N''),
           N'/quotation/approve.html?no=' + a.QNNo,
           a.QNNo
    FROM dbo.Qt_QuoteApproval a
    JOIN dbo.v_Qt_ApprovalState s ON s.ApprovalId = a.ApprovalId AND s.State = 'PENDING'
    JOIN dbo.Qt_Quotation q ON q.QNNo = a.QNNo
    JOIN dbo.Sys_User u ON u.IsActive = 1
    JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.IsActive = 1
    WHERE a.Status = 'PENDING'
      AND ISNULL(a.RequestedBy, N'') <> u.DisplayName
      AND (
            (s.CurrentLevel <= 1 AND r.RoleCode IN ('SALES_MGR', 'GM', 'MD'))
         OR (s.CurrentLevel = 2 AND r.RoleCode IN ('GM', 'MD'))
         OR (s.CurrentLevel >= 3 AND r.RoleCode = 'MD'));

    /* ใบรอ PO ที่วันยืนราคาอยู่ใน 7 วันข้างหน้า ของ Sale ที่เป็น Control By */
    INSERT #n (LoginName, Kind, Title, Body, Href, DocRef, DueDate)
    SELECT k.LoginName, 'QUOTE_EXPIRE',
           N'ใบใกล้หมดอายุ ' + q.QNNo,
           ISNULL(q.CustomerName, N''),
           N'/quotation/',
           q.QNNo,
           COALESCE(q.DueDate, DATEADD(DAY, 30, q.SubmitDate))
    FROM dbo.Qt_Quotation q
    JOIN @key k ON k.SaleKey IS NOT NULL
     AND k.SaleKey = REPLACE(REPLACE(LOWER(q.ControlBy), N' ', N''), N'.', N'')
    WHERE q.QStatus = 'WAIT_PO'
      AND COALESCE(q.DueDate, DATEADD(DAY, 30, q.SubmitDate)) >= @today
      AND COALESCE(q.DueDate, DATEADD(DAY, 30, q.SubmitDate)) < DATEADD(DAY, 8, @today);

    /* นัดจ่ายแล้วเลยวัน ใบนั้นยังค้าง แจ้ง Sale ผู้ดูแลลูกค้า */
    INSERT #n (LoginName, Kind, Title, Body, Href, DocRef, DueDate)
    SELECT k.LoginName, 'PAY_LATE',
           N'เลยวันนัดจ่าย ' + l.InvoiceNo,
           ISNULL(p.AccountName, l.CustomerID),
           N'/my-work/',
           l.InvoiceNo,
           l.PromiseDate
    FROM dbo.Ac_CollectLog l
    JOIN dbo.v_Ac_OpenInvoice o ON o.InvoiceNo = l.InvoiceNo AND o.CustomerID = l.CustomerID
    JOIN dbo.Cus_Party p ON p.CustomerNo = l.CustomerID
    JOIN dbo.Kpi_SalesPerson s ON s.SaleID = p.SaleID
    JOIN @key k ON k.SaleKey = REPLACE(REPLACE(LOWER(s.SaleName), N' ', N''), N'.', N'')
    WHERE l.Result = 'PROMISE' AND l.PromiseDate < @today
      AND l.LogID = (
          SELECT MAX(x.LogID) FROM dbo.Ac_CollectLog x
          WHERE x.InvoiceNo = l.InvoiceNo AND x.CustomerID = l.CustomerID);

    /* อบรมอีก 3 วัน : แจ้งเจ้าหน้าที่และผู้จัดการ */
    INSERT #n (LoginName, Kind, Title, Body, Href, DocRef, DueDate)
    SELECT DISTINCT u.LoginName, 'TRAIN_SOON',
           N'อบรมอีก 3 วัน ' + c.ClassNo,
           co.CourseName,
           N'/training/today.html',
           c.ClassNo,
           c.StartDate
    FROM dbo.Tr_Class c
    JOIN dbo.Tr_Course co ON co.CourseId = c.CourseId
    JOIN dbo.Sys_User u ON u.IsActive = 1
    JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.IsActive = 1 AND r.RoleCode IN ('STAFF', 'SALES_MGR', 'GM', 'MD')
    WHERE c.Status = 'OPEN' AND c.StartDate = DATEADD(DAY, 3, @today);

    /* ที่นั่งยังไม่ถึงจุดคุ้มทุน ใน 7 วันก่อนเริ่ม */
    INSERT #n (LoginName, Kind, Title, Body, Href, DocRef, DueDate)
    SELECT DISTINCT u.LoginName, 'TRAIN_FILL',
           N'ที่นั่งยังไม่คุ้มทุน ' + f.ClassNo,
           N'ต้องมี ' + CONVERT(NVARCHAR(10), f.BreakEvenPax) + N' คน ตอนนี้ ' + CONVERT(NVARCHAR(10), f.Pax),
           N'/training/today.html',
           f.ClassNo,
           f.StartDate
    FROM dbo.v_Tr_ClassFinance f
    JOIN dbo.Sys_User u ON u.IsActive = 1
    JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.IsActive = 1 AND r.RoleCode IN ('STAFF', 'SALES_MGR', 'GM', 'MD')
    WHERE f.Status = 'OPEN' AND f.BreakEvenPax IS NOT NULL AND f.Pax < f.BreakEvenPax
      AND f.StartDate BETWEEN @today AND DATEADD(DAY, 7, @today);

    /* อนุมัติอื่นที่ค้าง (ส่งทันทีทุก 15 นาทีด้วย notify-send --urgent) : ไม่แจ้งคนที่ขอเอง
       ใบสั่งซื้อ ขั้น 1 ผู้จัดการ / ขั้น 2 (ยอดเกินวงเงินที่สอง) GM MD · รายจ่าย · ตัดหนี้ · ส่วนลดอบรม : ผู้จัดการ */
    INSERT #n (LoginName, Kind, Title, Body, Href, DocRef)
    SELECT DISTINCT u.LoginName, 'PO_APPROVAL',
           N'รออนุมัติใบสั่งซื้อ ' + h.VendorPONo + CASE WHEN h.Approved1By IS NOT NULL THEN N' (ขั้น 2)' ELSE N'' END,
           ISNULL(s.SupplierName, h.SupplierCode),
           N'/procurement/purchase.html#no=' + h.VendorPONo, h.VendorPONo
    FROM dbo.Pd_PurchaseOrder h
    LEFT JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode
    JOIN dbo.Sys_User u ON u.IsActive = 1
    JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.IsActive = 1
    WHERE h.Status = 'WAITAPP'
      AND ISNULL(h.CreatedBy, N'') <> u.DisplayName AND ISNULL(h.Approved1By, N'') <> u.DisplayName
      AND ((h.Approved1By IS NULL AND r.RoleCode IN ('SALES_MGR', 'GM', 'MD'))
        OR (h.Approved1By IS NOT NULL AND h.ApproveLevel >= 2 AND r.RoleCode IN ('GM', 'MD')));

    INSERT #n (LoginName, Kind, Title, Body, Href, DocRef)
    SELECT DISTINCT u.LoginName, 'EXP_APPROVAL',
           N'รออนุมัติรายจ่าย #' + CONVERT(NVARCHAR(20), e.ExpenseId),
           ISNULL(e.Payee, N'') + N' · ' + FORMAT(e.Amount, 'N2') + N' บาท',
           N'/finance/expense.html', CONVERT(NVARCHAR(80), e.ExpenseId)
    FROM dbo.Ac_Expense e
    JOIN dbo.Sys_User u ON u.IsActive = 1
    JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.IsActive = 1 AND r.RoleCode IN ('SALES_MGR', 'GM', 'MD')
    WHERE e.IsActive = 1 AND e.Status = 'P' AND ISNULL(e.UpdatedBy, N'') <> u.DisplayName;

    INSERT #n (LoginName, Kind, Title, Body, Href, DocRef)
    SELECT DISTINCT u.LoginName, 'WO_APPROVAL',
           N'รออนุมัติตัดหนี้สูญ ' + w.InvoiceNo,
           ISNULL(w.CustomerName, N'') + N' · ' + FORMAT(w.Amount, 'N2') + N' บาท',
           N'/finance/writeoff.html', CONVERT(NVARCHAR(80), w.WriteOffId)
    FROM dbo.St_WriteOff w
    JOIN dbo.Sys_User u ON u.IsActive = 1
    JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.IsActive = 1 AND r.RoleCode IN ('SALES_MGR', 'GM', 'MD')
    WHERE w.Status = 'P' AND ISNULL(w.RequestedBy, N'') <> u.DisplayName;

    IF COL_LENGTH('dbo.Tr_Registration', 'DiscountStatus') IS NOT NULL
        EXEC sys.sp_executesql N'
        INSERT #n (LoginName, Kind, Title, Body, Href, DocRef)
        SELECT DISTINCT u.LoginName, ''TR_DISC_APPROVAL'',
               N''รออนุมัติส่วนลดอบรม #'' + CONVERT(NVARCHAR(20), g.RegId),
               ISNULL(p.AccountName, g.CustomerId) + N'' · ขอเหลือ '' + FORMAT(g.AskAmount, ''N2'') + N'' บาท'',
               N''/training/#reg'', CONVERT(NVARCHAR(80), g.RegId)
        FROM dbo.Tr_Registration g
        LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = g.CustomerId
        JOIN dbo.Sys_User u ON u.IsActive = 1
        JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.IsActive = 1 AND r.RoleCode IN (''SALES_MGR'', ''GM'', ''MD'')
        WHERE g.DiscountStatus = ''P'' AND ISNULL(g.DiscountBy, N'''') <> u.DisplayName;';

    /* ค่าฝากเครื่องซ่อมที่ส่งคืนแล้วแต่ยังไม่อยู่ในใบแจ้งหนี้ : แจ้งบัญชี (วิวมาจาก Repair_Edit.sql ขั้น 40)
       ใช้ dynamic SQL : ตอนติดตั้งทั้งชุด ขั้น 16 สร้าง v_Qt_RepairJob รุ่นที่ยังไม่มี InvoiceNo วิวนี้จึงใช้ไม่ได้จนถึงขั้น 40 */
    IF OBJECT_ID('dbo.v_Qt_StorageToBill', 'V') IS NOT NULL
        EXEC sys.sp_executesql N'
        INSERT #n (LoginName, Kind, Title, Body, Href, DocRef)
        SELECT DISTINCT u.LoginName, ''STORAGE_BILL'',
               N''ค่าฝากรอเรียกเก็บ '' + b.QNNo,
               ISNULL(b.CustomerName, N'''') + N'' · '' + FORMAT(b.StorageCharge, ''N2'') + N'' บาท'',
               N''/finance/storagebill.html'',
               b.QNNo
        FROM dbo.v_Qt_StorageToBill b
        JOIN dbo.Sys_User u ON u.IsActive = 1
        JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.IsActive = 1 AND r.RoleCode = ''ACCOUNT''
        WHERE b.Due = 1 AND b.StorageBilledInv IS NULL;';

    /* เช่าเครื่องมือ (ขั้น 49) : ใกล้วันคืน 3 วัน / เลยวันคืน แจ้ง Sale ของลูกค้าและเจ้าหน้าที่ · เลยวันคืนแจ้งผู้จัดการขายด้วย
       ใบรับรองเครื่องให้เช่าจะหมดใน 30 วัน (หรือหมดก่อนวันคืนของการจองที่มีอยู่) แจ้งเจ้าหน้าที่ */
    IF OBJECT_ID('dbo.v_Rt_Contract', 'V') IS NOT NULL
        EXEC sys.sp_executesql N'
        INSERT #n (LoginName, Kind, Title, Body, Href, DocRef, DueDate)
        SELECT DISTINCT u.LoginName, CASE WHEN c.DaysToEnd < 0 THEN ''RENT_LATE'' ELSE ''RENT_DUE'' END,
               CASE WHEN c.DaysToEnd < 0 THEN N''เลยวันคืนเครื่องเช่า '' ELSE N''ใกล้วันคืนเครื่องเช่า '' END + c.ContractNo,
               ISNULL(c.CustomerName, c.CustomerID) + N'' · '' + ISNULL(c.UnitCodes, N'''')
                 + CASE WHEN c.DaysToEnd < 0 THEN N'' · เกิน '' + CONVERT(NVARCHAR(10), -c.DaysToEnd) + N'' วัน'' ELSE N'''' END,
               N''/rental/?no='' + c.ContractNo,
               c.ContractNo,
               c.EndDate
        FROM dbo.v_Rt_Contract c
        JOIN dbo.Sys_User u ON u.IsActive = 1
        WHERE c.Status = ''OUT'' AND c.DaysToEnd <= 3
          AND (EXISTS (SELECT 1 FROM dbo.Sys_UserRole r WHERE r.LoginName = u.LoginName AND r.IsActive = 1
                         AND (r.RoleCode = ''STAFF'' OR (c.DaysToEnd < 0 AND r.RoleCode = ''SALES_MGR'')))
               OR REPLACE(REPLACE(LOWER(u.SaleName), N'' '', N''''), N''.'', N'''') = REPLACE(REPLACE(LOWER(c.SaleName), N'' '', N''''), N''.'', N''''));

        INSERT #n (LoginName, Kind, Title, Body, Href, DocRef, DueDate)
        SELECT DISTINCT u.LoginName, ''RENT_CAL'',
               N''สอบเทียบเครื่องให้เช่า '' + t.UnitCode,
               t.Description + N'' · ครบ '' + ISNULL(CONVERT(CHAR(10), t.CalDue, 23), N''-'')
                 + CASE WHEN t.NextBooking IS NOT NULL THEN N'' · จองถัดไป '' + CONVERT(CHAR(10), t.NextBooking, 23) ELSE N'''' END,
               N''/rental/units.html'',
               t.UnitCode,
               t.CalDue
        FROM dbo.v_Rt_Unit t
        JOIN dbo.Sys_UserRole r ON r.IsActive = 1 AND r.RoleCode = ''STAFF''
        JOIN dbo.Sys_User u ON u.LoginName = r.LoginName AND u.IsActive = 1
        WHERE t.Status IN (''AVAILABLE'', ''OUT'')
          AND (t.CalDue IS NULL OR t.CalDays <= 30
               OR EXISTS (SELECT 1 FROM dbo.Rt_ContractUnit x JOIN dbo.Rt_Contract c ON c.ContractId = x.ContractId
                          WHERE x.UnitId = t.UnitId AND c.Status = ''BOOKED'' AND c.EndDate > t.CalDue));';

    /* งานซ่อมเกินเกณฑ์ (SLA ใน Qt_RepairSetting) : ค้างในขั้นนานเกินเกณฑ์ หรือเลยวันที่สัญญาคืนลูกค้า
       ขั้นในห้องซ่อม (รับ ตรวจ ซ่อม รออะไหล่) แจ้งช่างและเจ้าหน้าที่  ขั้นที่รอลูกค้า (เสนอราคา เสร็จ ส่งคืน) แจ้ง Sale ผู้ดูแลและเจ้าหน้าที่
       เลยวันสัญญาคืนแจ้งผู้จัดการขายด้วย  ใช้ dynamic SQL : ReturnLate มีตั้งแต่ Repair_Counter.sql */
    IF COL_LENGTH('dbo.v_Qt_RepairJob', 'ReturnLate') IS NOT NULL
        EXEC sys.sp_executesql N'
        INSERT #n (LoginName, Kind, Title, Body, Href, DocRef, DueDate)
        SELECT DISTINCT u.LoginName, ''REPAIR_LATE'',
               CASE WHEN j.ReturnLate = 1 THEN N''งานซ่อมเลยวันสัญญาคืน '' ELSE N''งานซ่อมค้างเกินเกณฑ์ '' END + j.QNNo,
               ISNULL(j.CustomerName, j.CustomerID) + N'' · '' + ISNULL(j.Model, N'''')
                 + N'' · ขั้น '' + CASE j.Stage WHEN ''RECV'' THEN N''รับเครื่อง'' WHEN ''CHECK'' THEN N''ตรวจอาการ'' WHEN ''QUOTE'' THEN N''รออนุมัติราคา''
                                    WHEN ''FIX'' THEN N''ซ่อม'' WHEN ''PART'' THEN N''รออะไหล่'' WHEN ''DONE'' THEN N''ซ่อมเสร็จ'' WHEN ''BACK'' THEN N''ส่งคืนแล้วรอวางบิล'' ELSE j.Stage END
                 + CASE WHEN j.IsLate = 1 THEN N'' '' + CONVERT(NVARCHAR(10), j.StageDays) + N'' วัน (เกณฑ์ '' + CONVERT(NVARCHAR(10), j.StageLimit) + N'')'' ELSE N'''' END
                 + CASE WHEN j.ReturnLate = 1 THEN N'' · สัญญาคืน '' + CONVERT(NVARCHAR(10), j.ReturnDue, 103) ELSE N'''' END,
               N''/quotation/#qn='' + j.QNNo,
               j.QNNo,
               j.ReturnDue
        FROM dbo.v_Qt_RepairJob j
        JOIN dbo.Sys_User u ON u.IsActive = 1
        WHERE j.IsOpen = 1 AND (j.IsLate = 1 OR j.ReturnLate = 1)
          AND (EXISTS (SELECT 1 FROM dbo.Sys_UserRole r WHERE r.LoginName = u.LoginName AND r.IsActive = 1
                         AND (r.RoleCode = ''STAFF''
                              OR (r.RoleCode = ''TECH'' AND j.Stage IN (''RECV'', ''CHECK'', ''FIX'', ''PART''))
                              OR (r.RoleCode = ''SALES_MGR'' AND j.ReturnLate = 1)))
               OR (j.Stage IN (''QUOTE'', ''DONE'', ''BACK'') OR j.ReturnLate = 1)
                  AND REPLACE(REPLACE(LOWER(u.SaleName), N'' '', N''''), N''.'', N'''') = REPLACE(REPLACE(LOWER(j.ControlBy), N'' '', N''''), N''.'', N''''));';

    /* ยอดขายกลางเดือนตามไม่ทันเป้า : ตั้งแต่วันที่ 15 ยอด PO ที่ได้เดือนนี้ (Control By) ต่ำกว่า 70% ของเป้าตามสัดส่วนวันที่ผ่านไป
       แจ้ง Sale คนนั้นและผู้จัดการขาย  เป้ามาจาก Kpi_SalesTarget (รวมทุกธุรกิจของเดือน)  DocRef = ปีเดือน:ชื่อ Sale */
    IF OBJECT_ID('dbo.Kpi_SalesTarget') IS NOT NULL AND DAY(GETDATE()) >= 15
        EXEC sys.sp_executesql N'
        DECLARE @d0 DATE = DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1);
        DECLARE @pace DECIMAL(9,4) = CAST(DAY(GETDATE()) AS DECIMAL(9,4)) / DAY(EOMONTH(GETDATE()));
        WITH t AS (
            SELECT SaleName, SK = REPLACE(REPLACE(LOWER(SaleName), N'' '', N''''), N''.'', N''''), Target = SUM(TargetAmount)
            FROM dbo.Kpi_SalesTarget WHERE KpiYear = YEAR(@d0) AND KpiMonth = MONTH(@d0) GROUP BY SaleName HAVING SUM(TargetAmount) > 0),
        w AS (
            SELECT SK = REPLACE(REPLACE(LOWER(ControlBy), N'' '', N''''), N''.'', N''''), Won = SUM(ISNULL(OrderReceived, QuoPrice))
            FROM dbo.Qt_Quotation
            WHERE QStatus IN (''PO_RECEIVED'', ''PARTIAL_PO'', ''JOB_RECEIVED'', ''INVOICED'') AND PODate >= @d0
            GROUP BY REPLACE(REPLACE(LOWER(ControlBy), N'' '', N''''), N''.'', N'''')),
        g AS (
            SELECT t.SaleName, t.SK, t.Target, Won = ISNULL(w.Won, 0)
            FROM t LEFT JOIN w ON w.SK = t.SK
            WHERE ISNULL(w.Won, 0) < t.Target * @pace * 0.7)
        INSERT #n (LoginName, Kind, Title, Body, Href, DocRef, DueDate)
        SELECT DISTINCT u.LoginName, ''KPI_PACE'',
               N''ยอดขายเดือนนี้ตามไม่ทันเป้า : '' + g.SaleName,
               N''ได้ '' + FORMAT(g.Won, ''N0'') + N'' จากเป้า '' + FORMAT(g.Target, ''N0'') + N'' บาท ('' + FORMAT(g.Won * 100.0 / g.Target, ''N0'')
                 + N''%) · ผ่านเดือนมา '' + FORMAT(@pace * 100, ''N0'') + N''%'',
               N''/insights/'',
               CONVERT(CHAR(6), @d0, 112) + N'':'' + LEFT(g.SaleName, 70),
               EOMONTH(@d0)
        FROM g
        JOIN dbo.Sys_User u ON u.IsActive = 1
        WHERE REPLACE(REPLACE(LOWER(u.SaleName), N'' '', N''''), N''.'', N'''') = g.SK
           OR EXISTS (SELECT 1 FROM dbo.Sys_UserRole r WHERE r.LoginName = u.LoginName AND r.IsActive = 1 AND r.RoleCode = ''SALES_MGR'');';

    DELETE n
    FROM dbo.Sys_Notify n
    WHERE n.Source = 'JOB' AND n.ReadAt IS NULL
      AND NOT EXISTS (
          SELECT 1 FROM #n x
          WHERE x.LoginName = n.LoginName AND x.Kind = n.Kind AND x.DocRef = n.DocRef);

    INSERT dbo.Sys_Notify (LoginName, Kind, Title, Body, Href, DocRef, DueDate, Source)
    SELECT x.LoginName, x.Kind, x.Title, x.Body, x.Href, x.DocRef, x.DueDate, 'JOB'
    FROM #n x
    WHERE NOT EXISTS (
        SELECT 1 FROM dbo.Sys_Notify n
        WHERE n.Source = 'JOB' AND n.LoginName = x.LoginName AND n.Kind = x.Kind AND n.DocRef = x.DocRef
          AND (n.ReadAt IS NULL OR n.ReadAt >= DATEADD(DAY, -7, SYSDATETIME())));

    SELECT Added = @@ROWCOUNT;
END;
GO
