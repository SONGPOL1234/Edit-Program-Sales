/* =====================================================================
   61) เครื่องมือเพิ่มยอดขายของ Sale และ CRM  (รันซ้ำได้)
   1. v_Qt_FollowState     สถานะการติดตามใบเสนอราคาที่รอ PO ที่เดียว (บันทึกติดตาม Qt_FollowUpLog + บันทึกการติดต่อ Crm_Activity ที่อ้าง QN)
                           ขั้นบันได 3 / 7 / 14 / 30 วันหลังส่ง : ครบขั้นแล้วยังไม่มีการติดต่อหลังวันนั้น = ถึงกำหนดตาม
                           วันนัดติดตาม = วันนัดของบันทึกล่าสุดเท่านั้น (นัดเก่าที่ตามไปแล้วไม่ค้าง)
   2. Crm_SuggestDismiss   งานแนะนำที่ Sale กด "ข้าม" ไว้ ไม่ขึ้นอีกจนถึงวันที่กำหนด
   3. Qt_Kit               ชุดรายการสำเร็จรูปของใบเสนอราคา (ทั่วไป หรือของลูกค้ารายเดียว) เก็บบรรทัดเป็น JSON
   4. Cus_AccountPlan      เป้ายอดต่อปีของลูกค้าหลัก + v_Cus_AccountPlan ยอดจริงเทียบเป้า ยอดปีก่อนช่วงเดียวกัน ใบรอ PO และ Recall ที่ยังไม่ออกใบ
   5. พิกัดเข้าพบ           Crm_Activity.GeoLat / GeoLng / GeoAcc / PhotoPath (เช็กอินจากมือถือ เก็บเฉพาะตอนกดเช็กอิน ไม่ติดตามตำแหน่ง)
                           Cus_Party.GeoLat / GeoLng พิกัดลูกค้า ตั้งจากการเช็กอินครั้งแรกหรือกดตั้งเอง
   6. Qt_QuoteOpen         ลูกค้าเปิดดูใบเสนอราคาทางพอร์ทัลเมื่อไร กี่ครั้ง (เปิดซ้ำภายใน 30 นาทีนับครั้งเดียว)
                           v_Qt_FollowState แสดงอีเมลที่ส่งล่าสุด (Qt_QuoteMail ขั้น 25) และการเปิดดูของลูกค้าด้วย
   ===================================================================== */
SET NOCOUNT ON;
GO

/* ---------- 6) ลูกค้าเปิดดูใบเสนอราคา (สร้างก่อน view ข้อ 1 ที่อ้างถึง) ---------- */
IF OBJECT_ID('dbo.Qt_QuoteOpen') IS NULL
CREATE TABLE dbo.Qt_QuoteOpen (
    QNNo     NVARCHAR(30)  NOT NULL CONSTRAINT PK_Qt_QuoteOpen PRIMARY KEY,
    FirstAt  DATETIME2(0)  NOT NULL,
    LastAt   DATETIME2(0)  NOT NULL,
    Opens    INT           NOT NULL CONSTRAINT DF_Qt_QuoteOpen_Opens DEFAULT (1) CONSTRAINT CK_Qt_QuoteOpen_Opens CHECK (Opens >= 1)
);
GO
CREATE OR ALTER PROCEDURE dbo.sp_Qt_QuoteOpened
    @QNNo NVARCHAR(30)
AS
BEGIN
    /* เรียกจากพอร์ทัลเมื่อลูกค้าเปิดใบ  คืน First = 1 ถ้าเป็นการเปิดครั้งแรก */
    SET NOCOUNT ON;
    DECLARE @Now DATETIME2(0) = SYSDATETIME(), @First BIT = 0;
    UPDATE dbo.Qt_QuoteOpen WITH (UPDLOCK, HOLDLOCK)
       SET Opens = Opens + CASE WHEN LastAt < DATEADD(MINUTE, -30, @Now) THEN 1 ELSE 0 END, LastAt = @Now
     WHERE QNNo = @QNNo;
    IF @@ROWCOUNT = 0 AND EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @QNNo)
    BEGIN
        INSERT dbo.Qt_QuoteOpen (QNNo, FirstAt, LastAt) VALUES (@QNNo, @Now, @Now);
        SET @First = 1;
    END;
    SELECT [First] = @First;
END;
GO

/* ---------- 1) สถานะการติดตามใบเสนอราคา ---------- */
CREATE OR ALTER VIEW dbo.v_Qt_FollowState AS
SELECT q.QNNo, q.CustomerID, q.CustomerName, q.ControlBy, q.ReferSaleName, q.QStatus, q.QuotationType,
       QuoPrice = ISNULL(q.QuoPrice, 0), q.SubmitDate, a.Age, l.Lv,
       LvDate = CASE WHEN l.Lv > 0 THEN DATEADD(DAY, l.Lv, q.SubmitDate) END,
       Touches = ISNULL(f.NLog, 0) + ISNULL(c.NAct, 0),
       FirstContact = CASE WHEN c.FirstAct IS NOT NULL AND (f.FirstLog IS NULL OR c.FirstAct < f.FirstLog) THEN c.FirstAct ELSE f.FirstLog END,
       lc.LastContact,
       NextFollow = nx.NextFollowDate,
       MailedAt = ml.SentAt, MailedTo = ml.SentTo,
       OpenFirst = op.FirstAt, OpenLast = op.LastAt, Opens = ISNULL(op.Opens, 0),
       IsDue = CASE WHEN nx.NextFollowDate <= a.Today AND (lc.LastContact IS NULL OR lc.LastContact < nx.NextFollowDate) THEN 1
                    WHEN nx.NextFollowDate > a.Today THEN 0
                    WHEN l.Lv > 0 AND (lc.LastContact IS NULL OR lc.LastContact < DATEADD(DAY, l.Lv, q.SubmitDate)) THEN 1
                    ELSE 0 END,
       DueDate = CASE WHEN nx.NextFollowDate <= a.Today AND (lc.LastContact IS NULL OR lc.LastContact < nx.NextFollowDate) THEN nx.NextFollowDate
                      WHEN l.Lv > 0 THEN DATEADD(DAY, l.Lv, q.SubmitDate) END,
       Why = CASE WHEN nx.NextFollowDate <= a.Today AND (lc.LastContact IS NULL OR lc.LastContact < nx.NextFollowDate) THEN N'ถึงวันนัดติดตาม'
                  WHEN nx.NextFollowDate > a.Today THEN NULL
                  WHEN l.Lv > 0 AND (lc.LastContact IS NULL OR lc.LastContact < DATEADD(DAY, l.Lv, q.SubmitDate))
                  THEN N'ครบ ' + CONVERT(NVARCHAR(10), l.Lv) + N' วัน ยังไม่ติดตาม' END
FROM dbo.Qt_Quotation q
CROSS APPLY (SELECT Today = CAST(GETDATE() AS DATE), Age = DATEDIFF(DAY, q.SubmitDate, CAST(GETDATE() AS DATE))) a
CROSS APPLY (SELECT Lv = CASE WHEN a.Age >= 30 THEN 30 WHEN a.Age >= 14 THEN 14 WHEN a.Age >= 7 THEN 7 WHEN a.Age >= 3 THEN 3 ELSE 0 END) l
OUTER APPLY (SELECT NLog = COUNT(*), FirstLog = MIN(x.ContactDate), LastLog = MAX(x.ContactDate)
             FROM dbo.Qt_FollowUpLog x WHERE x.QNNo = q.QNNo) f
OUTER APPLY (SELECT NAct = COUNT(*), FirstAct = MIN(x.ActDate), LastAct = MAX(x.ActDate)
             FROM dbo.Crm_Activity x WHERE x.QNNo = q.QNNo AND x.VoidAt IS NULL) c
OUTER APPLY (SELECT TOP (1) x.NextFollowDate FROM dbo.Qt_FollowUpLog x
             WHERE x.QNNo = q.QNNo ORDER BY x.ContactDate DESC, x.LogID DESC) nx
CROSS APPLY (SELECT LastContact = CASE WHEN c.LastAct IS NOT NULL AND (f.LastLog IS NULL OR c.LastAct > f.LastLog) THEN c.LastAct ELSE f.LastLog END) lc
OUTER APPLY (SELECT TOP (1) m.SentAt, m.SentTo FROM dbo.Qt_QuoteMail m WHERE m.QNNo = q.QNNo ORDER BY m.SentAt DESC, m.MailID DESC) ml
LEFT JOIN dbo.Qt_QuoteOpen op ON op.QNNo = q.QNNo
WHERE q.QStatus IN ('WAIT_PO', 'PARTIAL_PO') AND q.SubmitDate IS NOT NULL;
GO

/* ---------- 2) งานแนะนำที่ข้ามไว้ ---------- */
IF OBJECT_ID('dbo.Crm_SuggestDismiss') IS NULL
CREATE TABLE dbo.Crm_SuggestDismiss (
    LoginName  NVARCHAR(100) NOT NULL,
    Kind       VARCHAR(12)   NOT NULL,
    RefKey     NVARCHAR(60)  NOT NULL,
    Until      DATE          NOT NULL,
    Reason     NVARCHAR(200) NULL,
    CreatedAt  DATETIME2(0)  NOT NULL CONSTRAINT DF_Crm_SuggestDismiss_At DEFAULT SYSDATETIME(),
    CONSTRAINT PK_Crm_SuggestDismiss PRIMARY KEY (LoginName, Kind, RefKey)
);
GO

/* ---------- 3) ชุดรายการสำเร็จรูป ---------- */
IF OBJECT_ID('dbo.Qt_Kit') IS NULL
CREATE TABLE dbo.Qt_Kit (
    KitID        INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Qt_Kit PRIMARY KEY,
    Name         NVARCHAR(150) NOT NULL,
    CustomerID   NVARCHAR(20)  NULL,                 -- NULL = ใช้ได้กับทุกลูกค้า
    Note         NVARCHAR(300) NULL,
    Lines        NVARCHAR(MAX) NOT NULL CONSTRAINT CK_Qt_Kit_Json CHECK (ISJSON(Lines) = 1),
    LineCount    INT           NOT NULL,
    Amount       DECIMAL(18,2) NOT NULL CONSTRAINT DF_Qt_Kit_Amt DEFAULT 0,
    FromQNNo     NVARCHAR(30)  NULL,
    IsActive     BIT           NOT NULL CONSTRAINT DF_Qt_Kit_Active DEFAULT 1,
    UsedCount    INT           NOT NULL CONSTRAINT DF_Qt_Kit_Used DEFAULT 0,
    LastUsedAt   DATETIME2(0)  NULL,
    CreatedBy    NVARCHAR(100) NOT NULL,
    CreatedLogin NVARCHAR(100) NULL,
    CreatedAt    DATETIME2(0)  NOT NULL CONSTRAINT DF_Qt_Kit_At DEFAULT SYSDATETIME(),
    UpdatedBy    NVARCHAR(100) NULL,
    UpdatedAt    DATETIME2(0)  NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Qt_Kit_Cust' AND object_id = OBJECT_ID('dbo.Qt_Kit'))
    CREATE INDEX IX_Qt_Kit_Cust ON dbo.Qt_Kit (CustomerID, IsActive);
GO

/* ---------- 4) เป้ายอดลูกค้าหลัก ---------- */
IF OBJECT_ID('dbo.Cus_AccountPlan') IS NULL
CREATE TABLE dbo.Cus_AccountPlan (
    CustomerNo NVARCHAR(30)  NOT NULL,
    PlanYear   SMALLINT      NOT NULL CONSTRAINT CK_Cus_AccountPlan_Year CHECK (PlanYear BETWEEN 2020 AND 2100),
    Target     DECIMAL(18,2) NOT NULL CONSTRAINT CK_Cus_AccountPlan_Target CHECK (Target > 0),
    Note       NVARCHAR(500) NULL,
    UpdatedBy  NVARCHAR(100) NOT NULL,
    UpdatedAt  DATETIME2(0)  NOT NULL CONSTRAINT DF_Cus_AccountPlan_At DEFAULT SYSDATETIME(),
    CONSTRAINT PK_Cus_AccountPlan PRIMARY KEY (CustomerNo, PlanYear)
);
GO

/* ยอดจริง = ใบที่ออก Invoice แล้ว (สอบเทียบ St_ItemTrack · ขายสินค้า Pd_SaleLine · อบรม Tr_Registration) ชุดเดียวกับรายงานลูกค้าเสี่ยงหาย
   Cut = วันนี้ (ปีปัจจุบัน) หรือสิ้นปี (ปีที่ผ่านไปแล้ว)  PrevSame = ปีก่อนถึงวันเดียวกัน
   RecallDue = ราคาครั้งล่าสุดของเครื่องที่ครบกำหนดในปีนั้นและยังไม่ออกใบใหม่ */
CREATE OR ALTER VIEW dbo.v_Cus_AccountPlan AS
WITH act AS (
    SELECT CustomerID = t.CustomerID, D = CAST(COALESCE(t.InvoiceDate, t.TaxInvoiceDate) AS DATE), Amt = ISNULL(t.UnitPrice, 0)
    FROM dbo.St_ItemTrack t
    WHERE NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL
    UNION ALL
    SELECT CONVERT(NVARCHAR(20), s.CustomerId), CAST(s.InvoiceDate AS DATE), s.Qty * s.UnitPrice
    FROM dbo.Pd_SaleLine s
    WHERE NULLIF(LTRIM(RTRIM(s.InvoiceNo)), N'') IS NOT NULL
    UNION ALL
    SELECT CONVERT(NVARCHAR(20), g.CustomerId), CAST(COALESCE(g.PaidDate, g.InvoiceDate, c.EndDate, c.StartDate) AS DATE), g.Amount
    FROM dbo.Tr_Registration g LEFT JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    WHERE c.Status <> 'CANCEL'
)
SELECT ap.CustomerNo, ap.PlanYear, ap.Target, ap.Note, ap.UpdatedBy, ap.UpdatedAt,
       p.AccountName, p.PartyID, p.IsActive, Sale = sp.SaleName, Sale2 = sp2.SaleName,
       k.Cut, k.YearStart, k.YearEnd,
       Elapsed = CAST(DATEDIFF(DAY, k.YearStart, k.Cut) + 1 AS DECIMAL(9,4)) / (DATEDIFF(DAY, k.YearStart, k.YearEnd) + 1),
       Actual = ISNULL(x.Actual, 0), PrevSame = ISNULL(x.PrevSame, 0), PrevYear = ISNULL(x.PrevYear, 0),
       LastDate = x.LastDate,
       OpenQuote = ISNULL(oq.Amt, 0), OpenQuoteN = ISNULL(oq.N, 0),
       RecallDue = ISNULL(rc.Amt, 0), RecallDueN = ISNULL(rc.N, 0)
FROM dbo.Cus_AccountPlan ap
JOIN dbo.Cus_Party p ON p.CustomerNo = ap.CustomerNo
LEFT JOIN dbo.Kpi_SalesPerson sp ON sp.SaleID = p.SaleID
LEFT JOIN dbo.Cus_GroupSale gs ON gs.PartyID = p.PartyID AND gs.GroupCode = 'G2'
LEFT JOIN dbo.Kpi_SalesPerson sp2 ON sp2.SaleID = gs.SaleID
CROSS APPLY (SELECT YearStart = DATEFROMPARTS(ap.PlanYear, 1, 1), YearEnd = DATEFROMPARTS(ap.PlanYear, 12, 31),
                    Cut = CASE WHEN CAST(GETDATE() AS DATE) > DATEFROMPARTS(ap.PlanYear, 12, 31) THEN DATEFROMPARTS(ap.PlanYear, 12, 31)
                               WHEN CAST(GETDATE() AS DATE) < DATEFROMPARTS(ap.PlanYear, 1, 1) THEN DATEFROMPARTS(ap.PlanYear, 1, 1)
                               ELSE CAST(GETDATE() AS DATE) END) k
OUTER APPLY (SELECT Actual   = SUM(CASE WHEN a.D BETWEEN w.Ys AND w.Cut THEN a.Amt ELSE 0 END),
                    PrevSame = SUM(CASE WHEN a.D BETWEEN w.Ps AND w.PCut THEN a.Amt ELSE 0 END),
                    PrevYear = SUM(CASE WHEN a.D BETWEEN w.Ps AND w.Pe THEN a.Amt ELSE 0 END),
                    LastDate = MAX(a.D)
             FROM act a
             CROSS JOIN (SELECT Ys = k.YearStart, Cut = k.Cut, Ps = DATEADD(YEAR, -1, k.YearStart),
                                PCut = DATEADD(YEAR, -1, k.Cut), Pe = DATEADD(YEAR, -1, k.YearEnd)) w  /* ค่าจากแถวนอกต้องอยู่ในตารางย่อย จึงรวมกับ a.D ได้ */
             WHERE a.CustomerID = ap.CustomerNo AND a.D >= w.Ps) x
OUTER APPLY (SELECT Amt = SUM(ISNULL(q.QuoPrice, 0)), N = COUNT(*) FROM dbo.Qt_Quotation q
             WHERE q.CustomerID = ap.CustomerNo AND q.QStatus IN ('WAIT_PO', 'PARTIAL_PO')) oq
OUTER APPLY (SELECT Amt = SUM(ISNULL(r.ItemPrice, 0)), N = COUNT(*) FROM dbo.v_Rc_RecallList r
             WHERE r.CustomerID = ap.CustomerNo AND r.RecallStatus IN ('OPEN', 'OVERDUE', 'NOTIFIED')
               AND r.NewQNNo IS NULL AND r.DueDate <= k.YearEnd) rc;
GO

/* ---------- 5) พิกัดเข้าพบลูกค้า ---------- */
IF COL_LENGTH('dbo.Crm_Activity', 'GeoLat') IS NULL
    ALTER TABLE dbo.Crm_Activity ADD GeoLat DECIMAL(9,6) NULL, GeoLng DECIMAL(9,6) NULL, GeoAcc INT NULL,
                                     PhotoPath NVARCHAR(400) NULL, PhotoType VARCHAR(30) NULL;
GO
IF COL_LENGTH('dbo.Cus_Party', 'GeoLat') IS NULL
    ALTER TABLE dbo.Cus_Party ADD GeoLat DECIMAL(9,6) NULL, GeoLng DECIMAL(9,6) NULL,
                                  GeoSetBy NVARCHAR(100) NULL, GeoSetAt DATETIME2(0) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Crm_Activity_Geo')
    ALTER TABLE dbo.Crm_Activity ADD CONSTRAINT CK_Crm_Activity_Geo
        CHECK ((GeoLat IS NULL AND GeoLng IS NULL) OR (GeoLat BETWEEN -90 AND 90 AND GeoLng BETWEEN -180 AND 180));
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Cus_Party_Geo')
    ALTER TABLE dbo.Cus_Party ADD CONSTRAINT CK_Cus_Party_Geo
        CHECK ((GeoLat IS NULL AND GeoLng IS NULL) OR (GeoLat BETWEEN -90 AND 90 AND GeoLng BETWEEN -180 AND 180));
GO
