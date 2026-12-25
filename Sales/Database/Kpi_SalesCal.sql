/* =====================================================================
   ลำดับ 42 : KPI เซลล์สอบเทียบ (Sales กลุ่ม 1) ตามแบบประเมิน KPI SALES 2027.xlsx
   9 หัวข้อ เต็ม 70 : 1.1 รายได้ 1.2 ลูกค้าใหม่ 1.3 สูญเสียลูกค้าเก่า 2.1 Cert ผิด 2.2 Complaint
                      2.3 ยืนยันงาน On-site 2.4 ความพึงพอใจ (Questionnaire) 3.1 Road Map QA 4.1 ติดตาม Recall
   ข้อมูลที่ระบบยังไม่มีเพิ่มที่นี่ :
     - St_CertDelivery.SalesCaused / ErrValue   ใบรับรองที่ยกเลิกเพราะผิดจากฝ่ายขาย และยอดเงิน
     - Kpi_Complaint.JobValue                   มูลค่างานของข้อร้องเรียน (ว่าง = คิดจากเลขรับงาน / QN)
     - Kpi_OnSiteJob                            เช็กลิสต์เตรียมงาน On-site 5 ข้อต่องาน
     - Kpi_RoadMap                              หัวข้ออบรม Road Map QA ต่อคนต่อปี
     - Kpi_HrMonth / Kpi_HrYear / Kpi_HrFactor  Part D/E หยุดงานและวินัย (เต็ม 30) ตัวคูณตัดคะแนนแก้ได้
     - Kpi_QaMonth / Kpi_QaYear                 รายงาน QA : % Cert. Error และ % Complaint รายเดือน / ทั้งปี (Average %) และ Questionnaire
     - Kpi_SalesCalHist                         ค่าเดิมก่อนแก้ / ยกเลิก
   ผลรายเดือน : sp_Kpi_SalesCalData (ใช้ร่วม) -> sp_Kpi_SalesCal (รายงาน /ops/) และ sp_Kpi_SalesCalActual
   (ต่อเข้า sp_Kpi_Actual ให้สกอร์การ์ดเห็นรหัส SC_*  น้ำหนักเริ่มต้น 0 ไม่เปลี่ยนเกรดเดิม)
   รันซ้ำได้  ต้องรันหลัง Sales_KPI.sql, SalesFlow_Rules.sql, Kpi_Rules.sql, Account_SalesDocs.sql, Account_Bridge.sql
   ===================================================================== */
SET NOCOUNT ON;
GO

/* ---------- 1) ตารางและคอลัมน์ ---------- */
IF COL_LENGTH('dbo.St_CertDelivery', 'SalesCaused') IS NULL
    ALTER TABLE dbo.St_CertDelivery ADD SalesCaused BIT NULL, ErrValue DECIMAL(18,2) NULL,
        CauseBy NVARCHAR(100) NULL, CauseAt DATETIME2(0) NULL;
GO
IF COL_LENGTH('dbo.Kpi_Complaint', 'JobValue') IS NULL
    ALTER TABLE dbo.Kpi_Complaint ADD JobValue DECIMAL(18,2) NULL;
GO
IF OBJECT_ID('dbo.Kpi_OnSiteJob') IS NULL
CREATE TABLE dbo.Kpi_OnSiteJob (
    JobId      INT IDENTITY CONSTRAINT PK_Kpi_OnSiteJob PRIMARY KEY,
    OnSiteDate DATE          NOT NULL,
    CustomerID NVARCHAR(20)  NOT NULL,
    QNNo       NVARCHAR(30)  NULL,
    SaleName   NVARCHAR(100) NOT NULL,
    ChkDate    BIT NOT NULL CONSTRAINT DF_Kpi_OnSite_D DEFAULT 0,   -- ยืนยันวันกับลูกค้า
    ChkPin     BIT NOT NULL CONSTRAINT DF_Kpi_OnSite_P DEFAULT 0,   -- ปักหมุดสถานที่
    ChkTrain   BIT NOT NULL CONSTRAINT DF_Kpi_OnSite_T DEFAULT 0,   -- อบรม / เอกสารเข้าพื้นที่
    ChkList    BIT NOT NULL CONSTRAINT DF_Kpi_OnSite_L DEFAULT 0,   -- List รายการเครื่อง
    ChkOther   BIT NOT NULL CONSTRAINT DF_Kpi_OnSite_O DEFAULT 0,   -- อื่น ๆ ตามที่ลูกค้าขอ
    Note       NVARCHAR(500) NULL,
    IsVoid     BIT NOT NULL CONSTRAINT DF_Kpi_OnSite_V DEFAULT 0,
    VoidReason NVARCHAR(300) NULL,
    CreatedBy  NVARCHAR(100) NULL,
    CreatedAt  DATETIME2(0)  NOT NULL CONSTRAINT DF_Kpi_OnSite_At DEFAULT SYSDATETIME(),
    UpdatedBy  NVARCHAR(100) NULL,
    UpdatedAt  DATETIME2(0)  NULL,
    CONSTRAINT CK_Kpi_OnSite_Void CHECK (IsVoid = 0 OR VoidReason IS NOT NULL)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Kpi_OnSiteJob_Date' AND object_id = OBJECT_ID('dbo.Kpi_OnSiteJob'))
    CREATE INDEX IX_Kpi_OnSiteJob_Date ON dbo.Kpi_OnSiteJob (OnSiteDate) INCLUDE (SaleName, IsVoid);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Kpi_OnSiteJob_QN' AND object_id = OBJECT_ID('dbo.Kpi_OnSiteJob'))
    CREATE UNIQUE INDEX UX_Kpi_OnSiteJob_QN ON dbo.Kpi_OnSiteJob (QNNo, OnSiteDate) WHERE IsVoid = 0 AND QNNo IS NOT NULL;
GO
IF OBJECT_ID('dbo.Kpi_RoadMap') IS NULL
CREATE TABLE dbo.Kpi_RoadMap (
    TopicId    INT IDENTITY CONSTRAINT PK_Kpi_RoadMap PRIMARY KEY,
    KpiYear    SMALLINT      NOT NULL,
    SaleName   NVARCHAR(100) NOT NULL,
    Topic      NVARCHAR(200) NOT NULL,
    DueMonth   TINYINT       NOT NULL CONSTRAINT CK_Kpi_RoadMap_M CHECK (DueMonth BETWEEN 1 AND 12),
    DoneDate   DATE          NULL,
    Note       NVARCHAR(300) NULL,
    IsVoid     BIT NOT NULL CONSTRAINT DF_Kpi_RoadMap_V DEFAULT 0,
    VoidReason NVARCHAR(300) NULL,
    CreatedBy  NVARCHAR(100) NULL,
    CreatedAt  DATETIME2(0)  NOT NULL CONSTRAINT DF_Kpi_RoadMap_At DEFAULT SYSDATETIME(),
    UpdatedBy  NVARCHAR(100) NULL,
    UpdatedAt  DATETIME2(0)  NULL,
    CONSTRAINT CK_Kpi_RoadMap_Void CHECK (IsVoid = 0 OR VoidReason IS NOT NULL)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Kpi_RoadMap_Topic' AND object_id = OBJECT_ID('dbo.Kpi_RoadMap'))
    CREATE UNIQUE INDEX UX_Kpi_RoadMap_Topic ON dbo.Kpi_RoadMap (KpiYear, SaleName, Topic) WHERE IsVoid = 0;
GO
IF OBJECT_ID('dbo.Kpi_SalesCalHist') IS NULL
CREATE TABLE dbo.Kpi_SalesCalHist (
    HistId    INT IDENTITY CONSTRAINT PK_Kpi_SalesCalHist PRIMARY KEY,
    Tbl       VARCHAR(10)   NOT NULL CONSTRAINT CK_Kpi_SalesCalHist_T CHECK (Tbl IN ('ONSITE', 'ROADMAP', 'CERT', 'COMPLAINT', 'HR', 'HRRULE', 'QA', 'QAYEAR')),
    RowId     INT           NOT NULL,
    Action    VARCHAR(10)   NOT NULL CONSTRAINT CK_Kpi_SalesCalHist_A CHECK (Action IN ('EDIT', 'VOID', 'MARK')),
    OldJson   NVARCHAR(MAX) NULL,
    Reason    NVARCHAR(300) NULL,
    ChangedBy NVARCHAR(100) NULL,
    ChangedAt DATETIME2(0)  NOT NULL CONSTRAINT DF_Kpi_SalesCalHist_At DEFAULT SYSDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Kpi_SalesCalHist_Row' AND object_id = OBJECT_ID('dbo.Kpi_SalesCalHist'))
    CREATE INDEX IX_Kpi_SalesCalHist_Row ON dbo.Kpi_SalesCalHist (Tbl, RowId);
GO

/* Part D/E ของแบบประเมิน : สถิติหยุดงานและระเบียบวินัย (ข้อมูลฝ่ายบุคคล ผู้จัดการกรอกรายเดือน)
   ตัวคูณตัดคะแนนแก้ได้ใน Kpi_HrFactor (ค่าเริ่มต้นตามคอลัมน์ "ตัด ×" ของแบบประเมิน) */
IF OBJECT_ID('dbo.Kpi_HrMonth') IS NULL
CREATE TABLE dbo.Kpi_HrMonth (
    HrId        INT IDENTITY CONSTRAINT PK_Kpi_HrMonth PRIMARY KEY,
    KpiYear     SMALLINT      NOT NULL,
    KpiMonth    TINYINT       NOT NULL CONSTRAINT CK_Kpi_HrMonth_M CHECK (KpiMonth BETWEEN 1 AND 12),
    SaleName    NVARCHAR(100) NOT NULL,
    Late        DECIMAL(6,2) NOT NULL CONSTRAINT DF_Kpi_Hr_Late DEFAULT 0,   -- มาสาย (วัน)
    SickCert    DECIMAL(6,2) NOT NULL CONSTRAINT DF_Kpi_Hr_SC   DEFAULT 0,   -- ลาป่วย มีใบรับรองแพทย์
    SickNoCert  DECIMAL(6,2) NOT NULL CONSTRAINT DF_Kpi_Hr_SN   DEFAULT 0,   -- ลาป่วย ไม่มีใบรับรองแพทย์
    BizAdv      DECIMAL(6,2) NOT NULL CONSTRAINT DF_Kpi_Hr_BA   DEFAULT 0,   -- ลากิจ ลาล่วงหน้า
    BizNoAdv    DECIMAL(6,2) NOT NULL CONSTRAINT DF_Kpi_Hr_BN   DEFAULT 0,   -- ลากิจ ไม่ลาล่วงหน้า
    UnpaidAdv   DECIMAL(6,2) NOT NULL CONSTRAINT DF_Kpi_Hr_UA   DEFAULT 0,   -- ลาไม่รับค่าจ้าง ล่วงหน้า
    UnpaidNoAdv DECIMAL(6,2) NOT NULL CONSTRAINT DF_Kpi_Hr_UN   DEFAULT 0,   -- ลาไม่รับค่าจ้าง ไม่ลาล่วงหน้า
    OtherLeave  DECIMAL(6,2) NOT NULL CONSTRAINT DF_Kpi_Hr_OL   DEFAULT 0,   -- ลาอื่นที่ตัดคะแนน
    Vacation    DECIMAL(6,2) NOT NULL CONSTRAINT DF_Kpi_Hr_VA   DEFAULT 0,   -- ลาพักร้อน (ไม่ตัด)
    Ordain      DECIMAL(6,2) NOT NULL CONSTRAINT DF_Kpi_Hr_OR   DEFAULT 0,   -- ลาบวช / คลอด (ไม่ตัด)
    WarnVerbal  DECIMAL(6,2) NOT NULL CONSTRAINT DF_Kpi_Hr_WV   DEFAULT 0,   -- ตักเตือนด้วยวาจา (ครั้ง)
    WarnWritten DECIMAL(6,2) NOT NULL CONSTRAINT DF_Kpi_Hr_WW   DEFAULT 0,   -- ตักเตือนเป็นลายลักษณ์อักษร
    Suspend     DECIMAL(6,2) NOT NULL CONSTRAINT DF_Kpi_Hr_SU   DEFAULT 0,   -- ตัดค่าจ้าง / พักงาน
    UpdatedBy   NVARCHAR(100) NULL,
    UpdatedAt   DATETIME2(0)  NOT NULL CONSTRAINT DF_Kpi_Hr_At DEFAULT SYSDATETIME(),
    CONSTRAINT UX_Kpi_HrMonth UNIQUE (KpiYear, KpiMonth, SaleName)
);
GO
IF OBJECT_ID('dbo.Kpi_HrYear') IS NULL
CREATE TABLE dbo.Kpi_HrYear (
    KpiYear       SMALLINT      NOT NULL,
    SaleName      NVARCHAR(100) NOT NULL,
    VacationRight DECIMAL(6,2)  NOT NULL CONSTRAINT DF_Kpi_HrYear_V DEFAULT 10,   -- ลาพักร้อนมีสิทธิ์ (วัน)
    UpdatedBy     NVARCHAR(100) NULL,
    UpdatedAt     DATETIME2(0)  NOT NULL CONSTRAINT DF_Kpi_HrYear_At DEFAULT SYSDATETIME(),
    CONSTRAINT PK_Kpi_HrYear PRIMARY KEY (KpiYear, SaleName)
);
GO
IF OBJECT_ID('dbo.Kpi_HrFactor') IS NULL
CREATE TABLE dbo.Kpi_HrFactor (
    Code   VARCHAR(12)   NOT NULL CONSTRAINT PK_Kpi_HrFactor PRIMARY KEY,
    Part   CHAR(1)       NOT NULL CONSTRAINT CK_Kpi_HrFactor_P CHECK (Part IN ('D', 'E')),
    Label  NVARCHAR(100) NOT NULL,
    Unit   NVARCHAR(10)  NOT NULL,
    Factor DECIMAL(5,2)  NOT NULL CONSTRAINT CK_Kpi_HrFactor_F CHECK (Factor BETWEEN 0 AND 100),
    SortNo TINYINT       NOT NULL
);
GO
INSERT dbo.Kpi_HrFactor (Code, Part, Label, Unit, Factor, SortNo)
SELECT v.Code, v.Part, v.Label, v.Unit, v.Factor, v.SortNo
FROM (VALUES
    ('Late',        'D', N'มาสาย',                              N'วัน',   1, 1),
    ('SickCert',    'D', N'ลาป่วย มีใบรับรองแพทย์',              N'วัน',   1, 2),
    ('SickNoCert',  'D', N'ลาป่วย ไม่มีใบรับรองแพทย์',           N'วัน',   2, 3),
    ('BizAdv',      'D', N'ลากิจ ลาล่วงหน้า',                    N'วัน',   1, 4),
    ('BizNoAdv',    'D', N'ลากิจ ไม่ลาล่วงหน้า',                 N'วัน',   2, 5),
    ('UnpaidAdv',   'D', N'ลาโดยไม่รับค่าจ้าง ล่วงหน้า',          N'วัน',   2, 6),
    ('UnpaidNoAdv', 'D', N'ลาโดยไม่รับค่าจ้าง ไม่ลาล่วงหน้า',     N'วัน',   4, 7),
    ('OtherLeave',  'D', N'ลาอื่นๆ ที่ตัดคะแนน (เช่น ลาแต่งงาน)', N'วัน',   1, 8),
    ('WarnVerbal',  'E', N'ถูกตักเตือนด้วยวาจา',                 N'ครั้ง', 5, 11),
    ('WarnWritten', 'E', N'ถูกตักเตือนเป็นลายลักษณ์อักษร',        N'ครั้ง', 10, 12),
    ('Suspend',     'E', N'ตัดค่าจ้าง / ถูกสั่งพักงาน',           N'ครั้ง', 20, 13)
) v (Code, Part, Label, Unit, Factor, SortNo)
WHERE NOT EXISTS (SELECT 1 FROM dbo.Kpi_HrFactor f WHERE f.Code = v.Code);
GO
/* ประวัติรองรับ Part D/E */
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Kpi_SalesCalHist_T' AND definition NOT LIKE '%''QA''%')
BEGIN
    ALTER TABLE dbo.Kpi_SalesCalHist DROP CONSTRAINT CK_Kpi_SalesCalHist_T;
    ALTER TABLE dbo.Kpi_SalesCalHist ADD CONSTRAINT CK_Kpi_SalesCalHist_T CHECK (Tbl IN ('ONSITE', 'ROADMAP', 'CERT', 'COMPLAINT', 'HR', 'HRRULE', 'QA'));
END
GO

/* ข้อ 2.1 2.2 2.4 : ตัวเลขรายเดือนต่อคนตามรายงานของ QA
   NULL = ยังไม่ได้ตรวจ / ยังไม่มีรายงาน   0 = ตรวจแล้วไม่พบ  (สองค่านี้ให้ผลต่างกันในแบบประเมิน ห้ามแทนกัน) */
IF OBJECT_ID('dbo.Kpi_QaMonth') IS NULL
CREATE TABLE dbo.Kpi_QaMonth (
    QaId       INT IDENTITY CONSTRAINT PK_Kpi_QaMonth PRIMARY KEY,
    KpiYear    SMALLINT      NOT NULL,
    KpiMonth   TINYINT       NOT NULL CONSTRAINT CK_Kpi_QaMonth_M CHECK (KpiMonth BETWEEN 1 AND 12),
    SaleName   NVARCHAR(100) NOT NULL,
    CertAll    INT NULL,             -- จำนวน Cert ทั้งหมดของคนนี้ (ฉบับ)
    CertErr    INT NULL,             -- Cert ที่ผิดจากฝ่ายขาย (ฉบับ)
    Complaint  INT NULL,             -- Complaint สาเหตุฝ่ายขาย (ฉบับ)
    SvPeople   INT NULL,             -- ลูกค้าที่ตอบแบบสอบถาม (ราย)
    SvSum      DECIMAL(9,2) NULL,    -- ผลรวมคะแนน 4 หัวข้อของฝ่ายขาย
    SvAnswers  INT NULL,             -- จำนวนคำตอบของ 4 หัวข้อ ไม่นับช่องว่าง
    UpdatedBy  NVARCHAR(100) NULL,
    UpdatedAt  DATETIME2(0)  NOT NULL CONSTRAINT DF_Kpi_Qa_At DEFAULT SYSDATETIME(),
    CONSTRAINT UX_Kpi_QaMonth UNIQUE (KpiYear, KpiMonth, SaleName),
    CONSTRAINT CK_Kpi_QaMonth_V CHECK (CertAll >= 0 AND CertErr >= 0 AND Complaint >= 0 AND SvPeople >= 0 AND SvSum >= 0 AND SvAnswers >= 0)
);
GO
/* ข้อ 2.1 2.2 (แบบประเมินฉบับ 25 ธ.ค. 2026) : QA ส่งมาเป็น % ของแต่ละเดือน และ % ทั้งปี (Average %)  ตัดเกรดจาก % ทั้งปี
   หน่วยเป็น % เช่น 0.12 = 0.12%   จำนวนฉบับ (CertAll CertErr Complaint) เป็นช่องของแบบเดิม ไม่รับค่าใหม่และไม่ใช้คิดเกรดแล้ว */
IF COL_LENGTH('dbo.Kpi_QaMonth', 'CertErrPct') IS NULL
    ALTER TABLE dbo.Kpi_QaMonth ADD
        CertErrPct   DECIMAL(9,4) NULL CONSTRAINT CK_Kpi_QaMonth_PE CHECK (CertErrPct BETWEEN 0 AND 100),
        ComplaintPct DECIMAL(9,4) NULL CONSTRAINT CK_Kpi_QaMonth_PC CHECK (ComplaintPct BETWEEN 0 AND 100);
GO
IF OBJECT_ID('dbo.Kpi_QaYear') IS NULL
BEGIN
    CREATE TABLE dbo.Kpi_QaYear (
        QaYearId     INT IDENTITY CONSTRAINT PK_Kpi_QaYear PRIMARY KEY,
        KpiYear      SMALLINT      NOT NULL,
        SaleName     NVARCHAR(100) NOT NULL,
        CertErrPct   DECIMAL(9,4)  NULL CONSTRAINT CK_Kpi_QaYear_PE CHECK (CertErrPct BETWEEN 0 AND 100),
        ComplaintPct DECIMAL(9,4)  NULL CONSTRAINT CK_Kpi_QaYear_PC CHECK (ComplaintPct BETWEEN 0 AND 100),
        UpdatedBy    NVARCHAR(100) NULL,
        UpdatedAt    DATETIME2(0)  NOT NULL CONSTRAINT DF_Kpi_QaYear_At DEFAULT SYSDATETIME(),
        CONSTRAINT UX_Kpi_QaYear UNIQUE (KpiYear, SaleName)
    );
    /* ครั้งแรก : จำนวนฉบับที่กรอกไว้ตามแบบเดิมแปลงเป็น % ให้ (เฉพาะเดือนที่กรอกครบคู่) */
    UPDATE dbo.Kpi_QaMonth SET CertErrPct   = CASE WHEN CertErr   <= CertAll THEN ROUND(100.0 * CertErr   / NULLIF(CertAll, 0), 4) END,
                               ComplaintPct = CASE WHEN Complaint <= CertAll THEN ROUND(100.0 * Complaint / NULLIF(CertAll, 0), 4) END
    WHERE CertAll > 0;
    INSERT dbo.Kpi_QaYear (KpiYear, SaleName, CertErrPct, ComplaintPct, UpdatedBy)
    SELECT x.KpiYear, x.SaleName, x.E, x.C, N'แปลงจากจำนวนฉบับ'
    FROM (SELECT KpiYear, SaleName,
                 E = ROUND(100.0 * SUM(CASE WHEN CertErrPct   IS NOT NULL THEN CertErr   END) / NULLIF(SUM(CASE WHEN CertErrPct   IS NOT NULL THEN CertAll END), 0), 4),
                 C = ROUND(100.0 * SUM(CASE WHEN ComplaintPct IS NOT NULL THEN Complaint END) / NULLIF(SUM(CASE WHEN ComplaintPct IS NOT NULL THEN CertAll END), 0), 4)
          FROM dbo.Kpi_QaMonth GROUP BY KpiYear, SaleName) x
    WHERE x.E IS NOT NULL OR x.C IS NOT NULL;
END
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Kpi_SalesCalHist_T' AND definition NOT LIKE '%QAYEAR%')
BEGIN
    ALTER TABLE dbo.Kpi_SalesCalHist DROP CONSTRAINT CK_Kpi_SalesCalHist_T;
    ALTER TABLE dbo.Kpi_SalesCalHist ADD CONSTRAINT CK_Kpi_SalesCalHist_T CHECK (Tbl IN ('ONSITE', 'ROADMAP', 'CERT', 'COMPLAINT', 'HR', 'HRRULE', 'QA', 'QAYEAR'));
END
GO

/* ---------- 2) ผู้ดูแลลูกค้า (พอร์ต) ณ วันที่ ----------
   ลูกค้าที่โอนกลุ่ม 1 = ผู้ดูแลตามประวัติโอน  ไม่เคยโอน = Sale ในทะเบียนลูกค้า  ไม่มี = Sale บนเอกสาร */
CREATE OR ALTER FUNCTION dbo.fn_Kpi_CalOwner (@CustomerID NVARCHAR(20), @At DATE, @DocSale NVARCHAR(200))
RETURNS TABLE AS RETURN
SELECT TOP (1) x.SaleName
FROM (
    SELECT k = 1, o.SaleName FROM dbo.fn_Kpi_OwnerAt(@CustomerID, @At, 'G1') o
    UNION ALL
    SELECT 2, s.SaleName FROM dbo.Cus_Party p JOIN dbo.Kpi_SalesPerson s ON s.SaleID = p.SaleID WHERE p.CustomerNo = @CustomerID
    UNION ALL
    SELECT 3, c.SaleName FROM dbo.fn_Kpi_CleanSale(@DocSale) c
) x
ORDER BY x.k;
GO

/* ---------- 3) ข้อมูลรายเดือนต่อคน (ใช้ร่วม) ----------
   ผู้เรียกสร้าง #SalesCal (SaleName, MStart, Code, Val) ไว้ก่อน  MStart NULL = ค่า ณ สิ้นช่วง (ฐานลูกค้า / สูญเสีย)
   REV  ใบแจ้งหนี้สอบเทียบ (QN ประเภท Calibration) หักใบลดหนี้ ก่อน VAT ตามวันที่เอกสาร ให้ผู้ดูแลลูกค้า ณ วันเอกสาร
   BASE เดือนเดียวกันของปีก่อน ของลูกค้าที่คนนี้ดูแล ณ เดือนเดียวกันของปีนี้
   NEW  ลูกค้าที่ได้ PO สอบเทียบครั้งแรกของปีในเดือนนี้ และปีก่อนไม่มีงานสอบเทียบ (ใบแจ้งหนี้หรือ PO)
   BCUST ลูกค้าที่มีงานสอบเทียบปีก่อน ตามพอร์ต ณ สิ้นช่วง   LOST ในนั้นที่ปีนี้ยังไม่มีงาน และเลยรอบ 12 เดือน + @GraceDays
   QA_ERR / QA_CMP      % Cert. Error / % Complaint รายเดือนตามรายงาน QA (Kpi_QaMonth)  ไม่มีแถว = ยังไม่กรอก
   QA_ERR_Y / QA_CMP_Y  % ทั้งปี (Average %) ของปีที่ @To อยู่ (Kpi_QaYear) ใช้ตัดเกรด
   SV_N / SV_SUM / SV_ANS     ผู้ตอบ / ผลรวมคะแนน / จำนวนคำตอบ ของ Questionnaire (Kpi_QaMonth)
   SYS_CERT / SYS_ERR / SYS_CMP  จำนวนฉบับที่ระบบนับเอง ใช้เทียบกับรายงาน QA เท่านั้น ไม่ใช้คิดเกรด
   OS_ALL / OS_OK งาน On-site / ที่เตรียมครบ 5 ข้อ   RM_DUE / RM_DONE หัวข้อ Road Map ถึงกำหนด / อบรมแล้ว
   RC_DUE / RC_FOL รายการ Recall ถึงกำหนด / ติดตามแล้ว (มีบันทึกติดต่อ หรือกลับมาสอบเทียบแล้ว) */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_SalesCalData
    @From DATE, @To DATE, @GraceDays INT = 30
AS
BEGIN
    SET NOCOUNT ON;
    IF OBJECT_ID('tempdb..#SalesCal') IS NULL THROW 51800, N'ต้องสร้าง #SalesCal ก่อนเรียก', 1;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    DECLARE @AsOf DATE = CASE WHEN @To > @Today THEN @Today ELSE @To END;
    DECLARE @Y INT = YEAR(@To);
    DECLARE @Y0 DATE = DATEFROMPARTS(@Y, 1, 1), @B0 DATE = DATEFROMPARTS(@Y - 1, 1, 1), @B1 DATE = DATEFROMPARTS(@Y - 1, 12, 31);
    DECLARE @U NVARCHAR(20) = N'(ไม่ระบุ)';

    /* ใบแจ้งหนี้สอบเทียบ : CalLAB + ที่ระบบนี้ออก (ไม่ซ้ำเลข) */
    CREATE TABLE #ci (InvNo NVARCHAR(30) NOT NULL PRIMARY KEY, InvDate DATE NULL, CustomerID NVARCHAR(20) NULL, Net DECIMAL(18,2) NOT NULL, DocSale NVARCHAR(200) NULL);
    INSERT #ci
    SELECT i.InvoiceNo, MIN(i.InvoiceDate), MIN(i.CustomerID), SUM(ISNULL(i.Net, 0)), MIN(i.SaleName)
    FROM dbo.v_CL_Invoice i
    JOIN dbo.Qt_Quotation q ON q.QNNo = i.QNNo AND q.QuotationType = N'Calibration'
    WHERE i.InvoiceNo IS NOT NULL
    GROUP BY i.InvoiceNo;
    INSERT #ci
    SELECT a.InvNo, a.InvDate, a.CustomerNo, a.Net, q.ControlBy
    FROM dbo.Ac_Inv a
    JOIN dbo.Qt_Quotation q ON q.QNNo = a.QNNo AND q.QuotationType = N'Calibration'
    WHERE a.Status = 'O' AND NOT EXISTS (SELECT 1 FROM #ci c WHERE c.InvNo = a.InvNo);

    /* รายการรายได้ : ใบแจ้งหนี้ (+) และใบลดหนี้ที่อ้างใบสอบเทียบ (−) ทั้งปีนี้และปีก่อน */
    CREATE TABLE #rv (DocDate DATE NOT NULL, CustomerID NVARCHAR(20) NULL, Amt DECIMAL(18,2) NOT NULL, DocSale NVARCHAR(200) NULL);
    INSERT #rv SELECT InvDate, CustomerID, Net, DocSale FROM #ci WHERE InvDate IS NOT NULL;
    INSERT #rv
    SELECT c.CreditDate, COALESCE(ci.CustomerID, c.CustomerID), -ISNULL(c.Diff, 0), ci.DocSale
    FROM dbo.v_CL_CreditNote c
    CROSS APPLY (SELECT InvNo = CASE WHEN c.RefKind = 'INV' THEN c.RefNo
                                     ELSE (SELECT TOP (1) r.InvoiceNo FROM dbo.v_CL_TaxInvoiceRef r WHERE r.ReceiptNo = c.RefNo) END) k
    JOIN #ci ci ON ci.InvNo = k.InvNo
    WHERE c.CreditDate IS NOT NULL;
    INSERT #rv
    SELECT c.CtDate, COALESCE(ci.CustomerID, c.CustomerNo), -c.Diff, ci.DocSale
    FROM dbo.Ac_Ct c
    CROSS APPLY (SELECT InvNo = CASE WHEN c.RefKind = 'INV' THEN c.RefNo
                                     ELSE (SELECT TOP (1) i.InvNo FROM dbo.Ac_Rv r JOIN dbo.Ac_Inv i ON i.InvId = r.InvId WHERE r.RvNo = c.RefNo) END) k
    JOIN #ci ci ON ci.InvNo = k.InvNo
    WHERE c.Status = 'O' AND NOT EXISTS (SELECT 1 FROM dbo.v_CL_CreditNote x WHERE x.CreditNo = c.CtNo);

    /* รายการที่ต้องหาผู้ดูแล : เก็บรวมแล้วหาครั้งเดียว (เรียกฟังก์ชันทีละแถวบนตารางชั่วคราวช้า)
       At = วันที่ใช้หาผู้ดูแล  MStart = เดือนที่ลงผล (NULL = ณ สิ้นช่วง)  Fixed = ชื่อที่ระบุไว้บนเอกสาร (ใช้ก่อน) */
    CREATE TABLE #ev (Code VARCHAR(10) NOT NULL, CustomerID NVARCHAR(20) NULL, At DATE NOT NULL, MStart DATE NULL,
                      DocSale NVARCHAR(200) NULL, Fixed NVARCHAR(100) NULL, Val DECIMAL(18,2) NOT NULL, Own NVARCHAR(100) NULL);

    /* REV */
    INSERT #ev (Code, CustomerID, At, MStart, DocSale, Val)
    SELECT 'REV', CustomerID, DocDate, DATEFROMPARTS(YEAR(DocDate), MONTH(DocDate), 1), DocSale, Amt
    FROM #rv WHERE DocDate BETWEEN @From AND @To;

    /* BASE : เอกสารปีก่อน ให้ผู้ดูแล ณ วันเดียวกันของปีนี้ (ไม่เกินวันนี้) */
    INSERT #ev (Code, CustomerID, At, MStart, DocSale, Val)
    SELECT 'BASE', CustomerID, CASE WHEN DATEADD(YEAR, 1, DocDate) > @Today THEN @Today ELSE DATEADD(YEAR, 1, DocDate) END,
           DATEFROMPARTS(YEAR(DocDate) + 1, MONTH(DocDate), 1), DocSale, Amt
    FROM #rv WHERE DocDate BETWEEN DATEADD(YEAR, -1, @From) AND DATEADD(YEAR, -1, @To);

    /* งานสอบเทียบต่อลูกค้า : ใบแจ้งหนี้ หรือ PO สอบเทียบ (กลุ่ม 1) */
    CREATE TABLE #work (CustomerID NVARCHAR(20) NOT NULL, WorkDate DATE NOT NULL, DocSale NVARCHAR(200) NULL, IsPO BIT NOT NULL);
    INSERT #work SELECT CustomerID, InvDate, DocSale, 0 FROM #ci WHERE CustomerID IS NOT NULL AND InvDate IS NOT NULL;
    INSERT #work SELECT CustomerID, WonDate, SaleName, 1 FROM dbo.v_Kpi_Won
    WHERE BizGroup = 'G1' AND CustomerID IS NOT NULL AND WonDate IS NOT NULL;
    CREATE INDEX IX_work ON #work (CustomerID, WorkDate);

    /* NEW : PO สอบเทียบครั้งแรกของปีนี้ตกในช่วง และปีก่อนไม่มีงาน */
    ;WITH f AS (
        SELECT CustomerID, WorkDate, DocSale,
               rn = ROW_NUMBER() OVER (PARTITION BY CustomerID ORDER BY WorkDate)
        FROM #work WHERE IsPO = 1 AND WorkDate BETWEEN @Y0 AND @To)
    INSERT #ev (Code, CustomerID, At, MStart, DocSale, Val)
    SELECT 'NEW', CustomerID, WorkDate, DATEFROMPARTS(YEAR(WorkDate), MONTH(WorkDate), 1), DocSale, 1
    FROM f
    WHERE f.rn = 1 AND f.WorkDate BETWEEN @From AND @To
      AND NOT EXISTS (SELECT 1 FROM #work w WHERE w.CustomerID = f.CustomerID AND w.WorkDate BETWEEN @B0 AND @B1);

    /* BCUST / LOST : ณ สิ้นช่วง */
    ;WITH b AS (
        SELECT CustomerID, LastDate = MAX(WorkDate), DocSale = MAX(DocSale)
        FROM #work WHERE WorkDate BETWEEN @B0 AND @B1 GROUP BY CustomerID)
    INSERT #ev (Code, CustomerID, At, MStart, DocSale, Val)
    SELECT v.Code, b.CustomerID, @AsOf, NULL, b.DocSale, v.Val
    FROM b
    CROSS APPLY (SELECT Lost = CASE WHEN NOT EXISTS (SELECT 1 FROM #work w WHERE w.CustomerID = b.CustomerID AND w.WorkDate BETWEEN @Y0 AND @AsOf)
                                     AND DATEADD(DAY, @GraceDays, DATEADD(MONTH, 12, b.LastDate)) < @AsOf THEN 1 ELSE 0 END) l
    CROSS APPLY (SELECT Code = 'BCUST', Val = 1 UNION ALL SELECT 'LOST', l.Lost) v;

    /* ตัวเลขที่ระบบนับเอง (ฉบับ) ไว้เทียบกับรายงาน QA
       SYS_CERT = เลขใบรับรองไม่ซ้ำตามวันที่ใบรับรอง   SYS_ERR = ยกเลิกการส่งและระบุว่าผิดจากฝ่ายขาย   SYS_CMP = ข้อร้องเรียนที่สาเหตุเป็นฝ่ายขาย */
    INSERT #ev (Code, CustomerID, At, MStart, DocSale, Val)
    SELECT 'SYS_CERT', x.CustomerID, x.D, DATEFROMPARTS(YEAR(x.D), MONTH(x.D), 1), x.Sale, 1
    FROM (SELECT t.CertNo, D = MAX(CAST(t.CertDate AS DATE)), CustomerID = MIN(t.CustomerID), Sale = MIN(t.ControlBy)
          FROM dbo.St_ItemTrack t WHERE NULLIF(LTRIM(RTRIM(t.CertNo)), '') IS NOT NULL AND t.CertDate IS NOT NULL GROUP BY t.CertNo) x
    WHERE x.D BETWEEN @From AND @To;
    INSERT #ev (Code, CustomerID, At, MStart, DocSale, Val)
    SELECT 'SYS_ERR', x.CustomerID, x.D, DATEFROMPARTS(YEAR(x.D), MONTH(x.D), 1), it.Sale, 1
    FROM (SELECT d.CertNo, D = MIN(d.SentDate), CustomerID = MIN(d.CustomerID), CalID = MIN(d.CalID), ReceiveNo = MIN(d.ReceiveNo)
          FROM dbo.St_CertDelivery d WHERE d.IsVoid = 1 AND d.SalesCaused = 1 GROUP BY d.CertNo) x
    OUTER APPLY (SELECT Sale = MIN(t.ControlBy) FROM dbo.St_ItemTrack t WHERE t.CalID = x.CalID AND t.ReceiveNo = x.ReceiveNo) it
    WHERE x.D BETWEEN @From AND @To;
    INSERT #ev (Code, CustomerID, At, MStart, DocSale, Fixed, Val)
    SELECT 'SYS_CMP', k.CustomerID, k.ReceivedDate, DATEFROMPARTS(YEAR(k.ReceivedDate), MONTH(k.ReceivedDate), 1), q.ControlBy, ks.SaleName, 1
    FROM dbo.Kpi_Complaint k
    OUTER APPLY (SELECT x.SaleName FROM dbo.fn_Kpi_CleanSale(k.SaleName) x WHERE NULLIF(k.SaleName, N'') IS NOT NULL) ks
    LEFT JOIN dbo.Qt_Quotation q ON q.QNNo = k.QNNo
    WHERE k.IsSalesCaused = 1 AND k.Status <> 'REJECTED' AND k.ReceivedDate BETWEEN @From AND @To;

    /* ผู้ดูแล : ชื่อบนเอกสารที่ระบุไว้ -> ประวัติโอนกลุ่ม 1 -> Sale ในทะเบียนลูกค้า -> Sale บนเอกสาร (เหมือน fn_Kpi_CalOwner) */
    SELECT CustomerID, SaleName, ValidFrom, ValidTo INTO #co FROM dbo.v_Kpi_CustOwner WHERE GroupCode = 'G1';
    SELECT CustomerID = p.CustomerNo, s.SaleName INTO #ps
    FROM dbo.Cus_Party p JOIN dbo.Kpi_SalesPerson s ON s.SaleID = p.SaleID
    WHERE p.CustomerNo IN (SELECT CustomerID FROM #ev);
    UPDATE e SET Own = COALESCE(e.Fixed, o.SaleName, ps.SaleName)
    FROM #ev e
    OUTER APPLY (SELECT TOP (1) c.SaleName FROM #co c
                 WHERE c.CustomerID = e.CustomerID AND c.ValidFrom <= e.At AND (c.ValidTo IS NULL OR c.ValidTo >= e.At)
                 ORDER BY c.ValidFrom DESC) o
    OUTER APPLY (SELECT TOP (1) x.SaleName FROM #ps x WHERE x.CustomerID = e.CustomerID) ps;
    SELECT DISTINCT DocSale INTO #ds FROM #ev WHERE Own IS NULL AND DocSale IS NOT NULL;
    UPDATE e SET Own = c.SaleName
    FROM #ev e JOIN (SELECT d.DocSale, cs.SaleName FROM #ds d CROSS APPLY dbo.fn_Kpi_CleanSale(d.DocSale) cs) c ON c.DocSale = e.DocSale
    WHERE e.Own IS NULL;
    INSERT #SalesCal (SaleName, MStart, Code, Val)
    SELECT ISNULL(Own, @U), MStart, Code, SUM(Val) FROM #ev GROUP BY ISNULL(Own, @U), MStart, Code;

    /* ข้อ 2.1 2.2 2.4 จากรายงาน QA : ช่องว่างไม่สร้างแถว (ต่างจาก 0) */
    INSERT #SalesCal (SaleName, MStart, Code, Val)
    SELECT h.SaleName, m.MStart, v.Code, v.Val
    FROM dbo.Kpi_QaMonth h
    CROSS APPLY (SELECT MStart = DATEFROMPARTS(h.KpiYear, h.KpiMonth, 1)) m
    CROSS APPLY (VALUES ('QA_ERR', CAST(h.CertErrPct AS DECIMAL(18,4))), ('QA_CMP', h.ComplaintPct),
                        ('SV_N', h.SvPeople), ('SV_SUM', h.SvSum), ('SV_ANS', h.SvAnswers)) v (Code, Val)
    WHERE v.Val IS NOT NULL AND m.MStart BETWEEN DATEFROMPARTS(YEAR(@From), MONTH(@From), 1) AND @To;
    INSERT #SalesCal (SaleName, MStart, Code, Val)
    SELECT y.SaleName, NULL, v.Code, v.Val
    FROM dbo.Kpi_QaYear y
    CROSS APPLY (VALUES ('QA_ERR_Y', y.CertErrPct), ('QA_CMP_Y', y.ComplaintPct)) v (Code, Val)
    WHERE y.KpiYear = YEAR(@To) AND v.Val IS NOT NULL;

    /* OS_ALL / OS_OK */
    INSERT #SalesCal (SaleName, MStart, Code, Val)
    SELECT cs.SaleName, m.MStart, v.Code, SUM(v.Val)
    FROM dbo.Kpi_OnSiteJob j
    CROSS APPLY dbo.fn_Kpi_CleanSale(j.SaleName) cs
    CROSS APPLY (SELECT MStart = DATEFROMPARTS(YEAR(j.OnSiteDate), MONTH(j.OnSiteDate), 1)) m
    CROSS APPLY (SELECT Code = 'OS_ALL', Val = 1
                 UNION ALL SELECT 'OS_OK', CASE WHEN j.ChkDate = 1 AND j.ChkPin = 1 AND j.ChkTrain = 1 AND j.ChkList = 1 AND j.ChkOther = 1 THEN 1 ELSE 0 END) v
    WHERE j.IsVoid = 0 AND j.OnSiteDate BETWEEN @From AND @To
    GROUP BY cs.SaleName, m.MStart, v.Code;

    /* RM_DUE / RM_DONE : หัวข้อที่ถึงกำหนดในเดือนนั้น และอบรมแล้ว (ถึงวันที่ดูผล) */
    INSERT #SalesCal (SaleName, MStart, Code, Val)
    SELECT cs.SaleName, m.MStart, v.Code, SUM(v.Val)
    FROM dbo.Kpi_RoadMap r
    CROSS APPLY dbo.fn_Kpi_CleanSale(r.SaleName) cs
    CROSS APPLY (SELECT MStart = DATEFROMPARTS(r.KpiYear, r.DueMonth, 1)) m
    CROSS APPLY (SELECT Code = 'RM_DUE', Val = 1
                 UNION ALL SELECT 'RM_DONE', CASE WHEN r.DoneDate IS NOT NULL AND r.DoneDate <= @AsOf THEN 1 ELSE 0 END) v
    WHERE r.IsVoid = 0 AND m.MStart BETWEEN DATEFROMPARTS(YEAR(@From), MONTH(@From), 1) AND @To
    GROUP BY cs.SaleName, m.MStart, v.Code;

    /* RC_DUE / RC_FOL : ถึงกำหนดในช่วง (ถึงวันนี้) ไม่นับที่ยกเลิกเพราะเลิกใช้ / ขายเครื่อง */
    INSERT #SalesCal (SaleName, MStart, Code, Val)
    SELECT x.SaleName, x.MStart, v.Code, SUM(v.Val)
    FROM (
        SELECT SaleName = COALESCE(o.SaleName, cs.SaleName), MStart = DATEFROMPARTS(YEAR(t.DueDate), MONTH(t.DueDate), 1),
               Fol = CASE WHEN t.RecallStatus = 'RECEIVED'
                            OR EXISTS (SELECT 1 FROM dbo.Rc_ContactLog cl WHERE cl.RecallID = t.RecallID AND cl.ContactDate <= @AsOf) THEN 1 ELSE 0 END
        FROM dbo.Rc_RecallTask t
        JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
        CROSS APPLY dbo.fn_Kpi_CleanSale(e.SaleName) cs
        OUTER APPLY dbo.fn_Kpi_OwnerAt(e.CustomerID, t.DueDate, 'G1') o
        WHERE t.DueDate BETWEEN @From AND @AsOf
          AND NOT (t.RecallStatus = 'CANCELLED' AND EXISTS (
                   SELECT 1 FROM dbo.Rc_ContactLog cl JOIN dbo.Rc_CancelReason cr ON cr.ReasonCode = cl.CancelReasonCode
                   WHERE cl.RecallID = t.RecallID AND cl.Result = 'CANCEL' AND cr.StopRecall = 1))
    ) x
    CROSS APPLY (SELECT Code = 'RC_DUE', Val = 1 UNION ALL SELECT 'RC_FOL', x.Fol) v
    GROUP BY x.SaleName, x.MStart, v.Code;
END;
GO

/* ---------- 4) รายงานทั้งปีสำหรับ /ops/ ----------
   ชุด 1 : ข้อมูลยาว (SaleName, M 1-12 / 0 = ณ สิ้นช่วง, Code, Val)   ชุด 2 : เซลล์กลุ่ม 1 ที่ยังใช้งาน */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_SalesCal @Year SMALLINT, @GraceDays INT = 30
AS
BEGIN
    SET NOCOUNT ON;
    IF @Year < 2000 OR @Year > 2100 THROW 51801, N'ปีไม่ถูกต้อง', 1;
    DECLARE @From DATE = DATEFROMPARTS(@Year, 1, 1), @To DATE = DATEFROMPARTS(@Year, 12, 31);
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    IF @From > @Today THROW 51802, N'ปีนี้ยังไม่เริ่ม', 1;
    IF @To > @Today SET @To = @Today;
    CREATE TABLE #SalesCal (SaleName NVARCHAR(100) NOT NULL, MStart DATE NULL, Code VARCHAR(10) NOT NULL, Val DECIMAL(18,4) NULL);
    EXEC dbo.sp_Kpi_SalesCalData @From = @From, @To = @To, @GraceDays = @GraceDays;
    SELECT SaleName, M = ISNULL(MONTH(MStart), 0), Code, Val = SUM(Val)
    FROM #SalesCal
    WHERE MStart IS NULL OR YEAR(MStart) = @Year
    GROUP BY SaleName, ISNULL(MONTH(MStart), 0), Code;
    SELECT p.SaleName, p.Position
    FROM dbo.Kpi_SalesPerson p
    OUTER APPLY dbo.fn_Kpi_SaleGroupAt(p.SaleName, @To) g
    WHERE p.IsActive = 1 AND ISNULL(g.GroupCode, 'G1') = 'G1'
    ORDER BY p.SaleName;
    SELECT AsOf = CONVERT(CHAR(10), @To, 23);
    /* Part D/E : รายเดือนของปี  สิทธิ์ลาพักร้อน  ตัวคูณตัดคะแนน */
    SELECT h.SaleName, h.KpiMonth, h.Late, h.SickCert, h.SickNoCert, h.BizAdv, h.BizNoAdv, h.UnpaidAdv, h.UnpaidNoAdv, h.OtherLeave, h.Vacation, h.Ordain,
           h.WarnVerbal, h.WarnWritten, h.Suspend
    FROM dbo.Kpi_HrMonth h WHERE h.KpiYear = @Year;
    SELECT SaleName, VacationRight FROM dbo.Kpi_HrYear WHERE KpiYear = @Year;
    SELECT Code, Part, Label, Unit, Factor, SortNo FROM dbo.Kpi_HrFactor ORDER BY SortNo;
    /* คนที่ทะเบียนระบุว่าอยู่กลุ่มอื่น ณ สิ้นช่วง : ไม่ให้คะแนนกลุ่ม 1 (คนกลุ่ม 1 ที่ลาออกแล้วยังเห็นผลของปีนั้น) */
    SELECT p.SaleName FROM dbo.Kpi_SalesPerson p
    CROSS APPLY dbo.fn_Kpi_SaleGroupAt(p.SaleName, @To) g WHERE g.GroupCode <> 'G1';
END;
GO

/* ---------- 5) ต่อเข้าสกอร์การ์ด : รหัส SC_* ----------
   ลูกค้าใหม่ On-site และ Questionnaire นับสะสมตั้งแต่ต้นปีถึงสิ้นช่วง เพราะเป้าและเกณฑ์ขั้นต่ำเป็นของทั้งปี
   รายได้เทียบเฉพาะเดือนที่จบแล้ว : เดือนที่ยังไม่จบเทียบกับฐานทั้งเดือนจะต่ำเกินจริง (แบบเดียวกับแบบประเมิน)
   Cert. Error / Complaint ใช้ % ทั้งปี (Average %) ของ QA ฉบับล่าสุด ไม่ว่าเลือกช่วงใดของปี  ถ้าอยู่นอกช่วงของ % รายเดือน = ยังไม่มีผล
   เก็บตัวตั้งเป็นส่วนในล้าน (0.254% = 2540 / 1000000) เพราะตัวตั้งและค่าจริงเก็บแค่ 2 ตำแหน่ง */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_SalesCalActual @From DATE, @To DATE
AS
BEGIN
    SET NOCOUNT ON;
    IF OBJECT_ID('tempdb..#a') IS NULL RETURN;
    DECLARE @Y0 DATE = DATEFROMPARTS(YEAR(@To), 1, 1);
    DECLARE @D0 DATE = CASE WHEN @From < @Y0 THEN @From ELSE @Y0 END;
    CREATE TABLE #SalesCal (SaleName NVARCHAR(100) NOT NULL, MStart DATE NULL, Code VARCHAR(10) NOT NULL, Val DECIMAL(18,4) NULL);
    EXEC dbo.sp_Kpi_SalesCalData @From = @D0, @To = @To;
    ;WITH s AS (
        SELECT SaleName,
               REV   = SUM(CASE WHEN Code = 'REV'  AND MStart >= DATEFROMPARTS(YEAR(@From), MONTH(@From), 1) AND EOMONTH(MStart) <= @To THEN Val END),
               BASE  = SUM(CASE WHEN Code = 'BASE' AND MStart >= DATEFROMPARTS(YEAR(@From), MONTH(@From), 1) AND EOMONTH(MStart) <= @To THEN Val END),
               NEWC  = SUM(CASE WHEN Code = 'NEW'  AND MStart >= @Y0 THEN Val END),
               BCUST = SUM(CASE WHEN Code = 'BCUST' THEN Val END),
               LOST  = SUM(CASE WHEN Code = 'LOST'  THEN Val END),
               OSA   = SUM(CASE WHEN Code = 'OS_ALL' AND MStart >= @Y0 THEN Val END),
               OSK   = SUM(CASE WHEN Code = 'OS_OK'  AND MStart >= @Y0 THEN Val END),
               RMD   = SUM(CASE WHEN Code = 'RM_DUE' AND MStart >= DATEFROMPARTS(YEAR(@From), MONTH(@From), 1) THEN Val END),
               RMK   = SUM(CASE WHEN Code = 'RM_DONE' AND MStart >= DATEFROMPARTS(YEAR(@From), MONTH(@From), 1) THEN Val END),
               RCD   = SUM(CASE WHEN Code = 'RC_DUE' AND MStart >= DATEFROMPARTS(YEAR(@From), MONTH(@From), 1) THEN Val END),
               RCF   = SUM(CASE WHEN Code = 'RC_FOL' AND MStart >= DATEFROMPARTS(YEAR(@From), MONTH(@From), 1) THEN Val END)
        FROM #SalesCal WHERE SaleName <> N'(ไม่ระบุ)' GROUP BY SaleName),
    qm AS (
        SELECT SaleName, MStart, SvN = MAX(CASE WHEN Code = 'SV_N' THEN Val END), SvS = MAX(CASE WHEN Code = 'SV_SUM' THEN Val END), SvA = MAX(CASE WHEN Code = 'SV_ANS' THEN Val END)
        FROM #SalesCal WHERE Code IN ('SV_N', 'SV_SUM', 'SV_ANS') GROUP BY SaleName, MStart),
    qr AS (
        SELECT y.SaleName,
               E = CASE WHEN m.E0 IS NULL OR y.CertErrPct   BETWEEN m.E0 - 0.0051 AND m.E1 + 0.0051 THEN y.CertErrPct END,
               C = CASE WHEN m.C0 IS NULL OR y.ComplaintPct BETWEEN m.C0 - 0.0051 AND m.C1 + 0.0051 THEN y.ComplaintPct END
        FROM dbo.Kpi_QaYear y
        OUTER APPLY (SELECT E0 = MIN(h.CertErrPct), E1 = MAX(h.CertErrPct), C0 = MIN(h.ComplaintPct), C1 = MAX(h.ComplaintPct)
                     FROM dbo.Kpi_QaMonth h WHERE h.KpiYear = y.KpiYear AND h.SaleName = y.SaleName) m
        WHERE y.KpiYear = YEAR(@To)),
    qs AS (SELECT SaleName, N = SUM(SvN), S = SUM(SvS), A = SUM(SvA) FROM qm WHERE MStart >= @Y0 GROUP BY SaleName),
    k AS (
        SELECT SaleName, KpiCode = 'SC_REV', A = CASE WHEN BASE > 0 THEN 100.0 * (ISNULL(REV, 0) - BASE) / BASE END, N = ISNULL(REV, 0), D = BASE FROM s WHERE REV IS NOT NULL OR BASE IS NOT NULL
        UNION ALL SELECT SaleName, 'SC_NEW',   CASE WHEN BCUST > 0 THEN 100.0 * ISNULL(NEWC, 0) / BCUST END, ISNULL(NEWC, 0), BCUST FROM s WHERE BCUST > 0 OR NEWC > 0
        UNION ALL SELECT SaleName, 'SC_LOST',  CASE WHEN BCUST > 0 THEN 100.0 * ISNULL(LOST, 0) / BCUST END, ISNULL(LOST, 0), BCUST FROM s WHERE BCUST > 0
        UNION ALL SELECT SaleName, 'SC_CERT',  E, E * 10000, 1000000 FROM qr WHERE E IS NOT NULL
        UNION ALL SELECT SaleName, 'SC_CMP',   C, C * 10000, 1000000 FROM qr WHERE C IS NOT NULL
        UNION ALL SELECT SaleName, 'SC_ONSITE', OSA - ISNULL(OSK, 0), OSA - ISNULL(OSK, 0), OSA FROM s WHERE OSA > 0
        UNION ALL SELECT q.SaleName, 'SC_CSAT', 100.0 * q.S / (q.A * 5), q.S, q.A * 5 FROM qs q JOIN s ON s.SaleName = q.SaleName
                  WHERE q.A > 0 AND s.BCUST > 0 AND q.N >= CASE WHEN CEILING(s.BCUST / 5.0) > 10 THEN CEILING(s.BCUST / 5.0) ELSE 10 END
        UNION ALL SELECT SaleName, 'SC_ROAD',  100.0 * ISNULL(RMK, 0) / RMD, ISNULL(RMK, 0), RMD FROM s WHERE RMD > 0
        UNION ALL SELECT SaleName, 'SC_RCFOL', 100.0 * ISNULL(RCF, 0) / RCD, ISNULL(RCF, 0), RCD FROM s WHERE RCD > 0)
    INSERT #a (SaleName, KpiCode, ActualValue, Numerator, Denominator)
    SELECT k.SaleName, k.KpiCode, k.A, k.N, k.D FROM k
    WHERE NOT EXISTS (SELECT 1 FROM #a x WHERE x.SaleName = k.SaleName AND x.KpiCode = k.KpiCode);
END;
GO

/* ต่อ sp_Kpi_Actual ที่ติดตั้งแล้ว (แบบเดียวกับ Kpi_Rules.sql)  รันซ้ำไม่ต่อซ้ำ */
DECLARE @def NVARCHAR(MAX) = OBJECT_DEFINITION(OBJECT_ID('dbo.sp_Kpi_Actual'));
DECLARE @anchor NVARCHAR(200) = N'IF @SaleName IS NOT NULL DELETE #a WHERE SaleName <> @SaleName;';
IF @def IS NULL THROW 51803, N'ไม่พบ sp_Kpi_Actual', 1;
IF CHARINDEX(N'sp_Kpi_SalesCalActual', @def) = 0
BEGIN
    IF CHARINDEX(@anchor, @def) = 0 THROW 51804, N'ไม่พบจุดต่อ KPI เซลล์สอบเทียบใน sp_Kpi_Actual', 1;
    SET @def = REPLACE(@def, @anchor,
        N'/* KPI เซลล์สอบเทียบตามแบบประเมิน (Kpi_SalesCal.sql ลำดับ 42) */' + CHAR(13) + CHAR(10)
        + N'    IF OBJECT_ID(''dbo.sp_Kpi_SalesCalActual'') IS NOT NULL EXEC dbo.sp_Kpi_SalesCalActual @From = @From, @To = @To;' + CHAR(13) + CHAR(10)
        + N'    ' + @anchor);
    DECLARE @at INT = CHARINDEX(N'PROCEDURE dbo.sp_Kpi_Actual', @def);
    IF @at = 0 THROW 51805, N'ไม่พบหัวโพรซีเจอร์', 1;
    SET @def = STUFF(@def, 1, @at - 1, N'CREATE OR ALTER ');
    EXEC sp_executesql @def;
END
GO

/* นิยาม KPI ตามแบบประเมิน : น้ำหนักเริ่มต้น 0 ในกลุ่ม 1 (ผู้จัดการตั้งน้ำหนักเองที่หน้าตั้งค่า KPI) */
MERGE dbo.Kpi_Definition AS d
USING (VALUES
    ('SC_REV',    'FINANCE',  N'1.1 รายได้บริการสอบเทียบที่รับรู้', N'%', 'H', 20,   N'ใบแจ้งหนี้บริการสอบเทียบในงวด หักใบลดหนี้ ก่อน VAT เทียบเดือนเดียวกันปีก่อนของลูกค้าที่คนนี้ดูแล (รายได้ − ฐาน) ÷ ฐาน เป้าโตอย่างน้อย 20% คิดจากระบบ', 17),
    ('SC_NEW',    'CUSTOMER', N'1.2 จำนวนลูกค้าใหม่',              N'%', 'H', 20,   N'ลูกค้าที่ไม่มีงานสอบเทียบในปีฐานและปิดการขายงานสอบเทียบได้ในปีนี้ (สะสมตั้งแต่ต้นปี) ÷ ฐานลูกค้าสอบเทียบปีก่อน ลูกค้าที่รับโอนมาไม่นับ เป้า 20% คิดจากระบบ', 31),
    ('SC_LOST',   'CUSTOMER', N'1.3 อัตราการสูญเสียลูกค้าเก่า',     N'%', 'L', 5,    N'ลูกค้าที่มีงานสอบเทียบในปีฐาน ปีนี้ยังไม่มีงานและเลยรอบ 12 เดือน + 30 วัน ÷ ฐานลูกค้าสอบเทียบปีก่อนตามพอร์ต เป้าไม่เกิน 5% คิดจากระบบ', 32),
    ('SC_CERT',   'PROCESS',  N'2.1 ความผิดพลาดภายใน',            N'%', 'L', 0.25, N'% Cert. Error ทั้งปี (Average %) ตามรายงาน KPI: Cert. Error (INT) - Sales ของ QA = Cert. ที่ผิดจากฝ่ายขาย ÷ Cert. ทั้งหมดของคนนี้ เป้าไม่เกิน 0.25%', 56),
    ('SC_CMP',    'PROCESS',  N'2.2 Complaint ฝ่ายขาย',            N'%', 'L', 0.10, N'% Complaint ทั้งปี (Average %) ตามรายงาน KPI: Customer Complaint - Sales ของ QA = Complaint สาเหตุฝ่ายขาย ÷ Cert. ทั้งหมดของคนนี้ เป้าไม่เกิน 0.10%', 57),
    ('SC_ONSITE', 'PROCESS',  N'2.3 การยืนยันงาน On-site',         N'งาน', 'L', 1,  N'งาน On-site ที่เตรียมไม่ครบ 5 ข้อ (ยืนยันวัน ปักหมุด อบรม List รายการ อื่นๆ) สะสมตั้งแต่ต้นปี เป้าไม่เกิน 1 งานต่อปี', 58),
    ('SC_CSAT',   'CUSTOMER', N'2.4 ความพึงพอใจของลูกค้า (Questionnaire)', N'%', 'H', 90, N'ผลรวมคะแนน 4 หัวข้อของฝ่ายขายจาก Questionnaire ÷ (จำนวนคำตอบ × 5) สะสมตั้งแต่ต้นปี เป้า 90% ตัดเกรดเมื่อผู้ตอบถึง 20% ของฐานลูกค้าและไม่น้อยกว่า 10 ราย', 59),
    ('SC_ROAD',   'LEARN',    N'3.1 การอบรมขอบข่ายตาม Road Map QA', N'%', 'H', 100,  N'หัวข้อตาม Road Map ของ QA ที่คนนี้อบรมครบ ÷ หัวข้อที่ถึงกำหนดสำหรับคนนี้ เป้า 100%', 73),
    ('SC_RCFOL',  'CUSTOMER', N'4.1 การติดตาม recall',             N'%', 'H', 100,  N'รายการถึงกำหนดสอบเทียบที่ติดตามกลับลูกค้าแล้ว (มีบันทึกติดต่อหรือกลับมาสอบเทียบ) ÷ รายการที่ถึงกำหนดในช่วงนั้น เป้า 100% คิดจากระบบ', 33)
) AS v (KpiCode, Category, KpiName, Unit, Direction, DefaultTarget, Formula, SortNo)
ON d.KpiCode = v.KpiCode
WHEN MATCHED THEN UPDATE SET Category = v.Category, KpiName = v.KpiName, Unit = v.Unit, Direction = v.Direction,
                             DefaultTarget = v.DefaultTarget, Formula = v.Formula, SortNo = v.SortNo
WHEN NOT MATCHED THEN INSERT (KpiCode, Category, KpiName, Unit, Direction, DefaultTarget, DefaultWeight, Formula, SortNo, IsActive)
    VALUES (v.KpiCode, v.Category, v.KpiName, v.Unit, v.Direction, v.DefaultTarget, 0, v.Formula, v.SortNo, 1);
GO
INSERT dbo.Kpi_GroupKpi (GroupCode, KpiCode, Weight, TargetValue)
SELECT 'G1', d.KpiCode, 0, d.DefaultTarget
FROM dbo.Kpi_Definition d
WHERE d.KpiCode LIKE 'SC[_]%'
  AND NOT EXISTS (SELECT 1 FROM dbo.Kpi_GroupKpi g WHERE g.GroupCode = 'G1' AND g.KpiCode = d.KpiCode);
GO

/* แบบประเมิน 2027 เปลี่ยนข้อ 2.3 จาก % ที่เตรียมครบ (เป้า 100) เป็นจำนวนงานที่ไม่ครบ (เป้า 1) : แก้เฉพาะเป้าเดิมที่ยังไม่มีใครเปลี่ยน */
UPDATE dbo.Kpi_GroupKpi SET TargetValue = 1 WHERE KpiCode = 'SC_ONSITE' AND TargetValue = 100;
GO

/* ---------- 6) บันทึก / แก้ไข ---------- */
/* งาน On-site : ใหม่ หรือแก้ (ผู้บันทึก / เซลล์ของงาน / ผู้จัดการ)  แก้หลังวันออกงานต้องมีเหตุผล  เดือนที่ปิด KPI แก้ไม่ได้ */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_SaveOnSite
    @JobId INT = NULL, @OnSiteDate DATE, @CustomerID NVARCHAR(20), @QNNo NVARCHAR(30) = NULL, @SaleName NVARCHAR(100) = NULL,
    @ChkDate BIT = 0, @ChkPin BIT = 0, @ChkTrain BIT = 0, @ChkList BIT = 0, @ChkOther BIT = 0,
    @Note NVARCHAR(500) = NULL, @User NVARCHAR(100) = NULL, @IsMgr BIT = 0, @Reason NVARCHAR(300) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N''); SET @QNNo = NULLIF(LTRIM(RTRIM(@QNNo)), N'');
    IF @OnSiteDate IS NULL THROW 51810, N'กรุณาใส่วันที่ออกงาน', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Cus_Party WHERE CustomerNo = @CustomerID) THROW 51811, N'ไม่พบรหัสลูกค้า', 1;
    IF @QNNo IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @QNNo AND CustomerID = @CustomerID)
        THROW 51812, N'ไม่พบใบเสนอราคานี้ของลูกค้ารายนี้', 1;
    IF NULLIF(LTRIM(RTRIM(@SaleName)), N'') IS NULL
        SELECT @SaleName = o.SaleName FROM dbo.fn_Kpi_CalOwner(@CustomerID, @OnSiteDate, NULL) o;
    IF NULLIF(LTRIM(RTRIM(@SaleName)), N'') IS NULL OR @SaleName = N'(ไม่ระบุ)' THROW 51813, N'กรุณาระบุเซลล์ของงาน', 1;
    SELECT @SaleName = c.SaleName FROM dbo.fn_Kpi_CleanSale(@SaleName) c;
    IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson WHERE SaleName = @SaleName) THROW 51823, N'ไม่พบชื่อเซลล์ในทะเบียน', 1;
    IF dbo.fn_Kpi_MonthClosed(@OnSiteDate) = 1 THROW 51814, N'เดือนนี้ปิดผล KPI แล้ว บันทึกย้อนหลังไม่ได้', 1;
    BEGIN TRAN;
    IF @JobId IS NULL
    BEGIN
        IF @QNNo IS NOT NULL AND EXISTS (SELECT 1 FROM dbo.Kpi_OnSiteJob WHERE QNNo = @QNNo AND OnSiteDate = @OnSiteDate AND IsVoid = 0)
            THROW 51815, N'งานนี้ (QN และวันที่เดียวกัน) บันทึกไว้แล้ว', 1;
        INSERT dbo.Kpi_OnSiteJob (OnSiteDate, CustomerID, QNNo, SaleName, ChkDate, ChkPin, ChkTrain, ChkList, ChkOther, Note, CreatedBy)
        VALUES (@OnSiteDate, @CustomerID, @QNNo, @SaleName, @ChkDate, @ChkPin, @ChkTrain, @ChkList, @ChkOther, @Note, @User);
        SET @JobId = SCOPE_IDENTITY();
    END
    ELSE
    BEGIN
        DECLARE @old DATE, @by NVARCHAR(100), @sale NVARCHAR(100);
        SELECT @old = OnSiteDate, @by = CreatedBy, @sale = SaleName FROM dbo.Kpi_OnSiteJob WITH (UPDLOCK) WHERE JobId = @JobId AND IsVoid = 0;
        IF @old IS NULL THROW 51816, N'ไม่พบงาน หรือยกเลิกไปแล้ว', 1;
        IF @IsMgr = 0 AND ISNULL(@by, N'') <> ISNULL(@User, N'')
           AND REPLACE(REPLACE(LOWER(@sale), N' ', N''), N'.', N'') <> REPLACE(REPLACE(LOWER(ISNULL(@User, N'')), N' ', N''), N'.', N'')
            THROW 51817, N'แก้ได้เฉพาะผู้บันทึก เซลล์ของงาน หรือผู้จัดการ', 1;
        IF dbo.fn_Kpi_MonthClosed(@old) = 1 THROW 51814, N'เดือนนี้ปิดผล KPI แล้ว บันทึกย้อนหลังไม่ได้', 1;
        IF @old < CAST(GETDATE() AS DATE) AND @Reason IS NULL THROW 51818, N'แก้งานที่ผ่านวันออกงานแล้วต้องระบุเหตุผล', 1;
        INSERT dbo.Kpi_SalesCalHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
        SELECT 'ONSITE', @JobId, 'EDIT', (SELECT * FROM dbo.Kpi_OnSiteJob WHERE JobId = @JobId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), @Reason, @User;
        UPDATE dbo.Kpi_OnSiteJob SET OnSiteDate = @OnSiteDate, CustomerID = @CustomerID, QNNo = @QNNo, SaleName = @SaleName,
               ChkDate = @ChkDate, ChkPin = @ChkPin, ChkTrain = @ChkTrain, ChkList = @ChkList, ChkOther = @ChkOther,
               Note = @Note, UpdatedBy = @User, UpdatedAt = SYSDATETIME()
        WHERE JobId = @JobId;
    END
    COMMIT;
    SELECT JobId = @JobId;
END;
GO
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_VoidOnSite @JobId INT, @Reason NVARCHAR(300), @User NVARCHAR(100) = NULL, @IsMgr BIT = 0
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
    IF @Reason IS NULL THROW 51819, N'กรุณาระบุเหตุผลที่ยกเลิก', 1;
    DECLARE @d DATE, @by NVARCHAR(100), @sale NVARCHAR(100);
    BEGIN TRAN;
    SELECT @d = OnSiteDate, @by = CreatedBy, @sale = SaleName FROM dbo.Kpi_OnSiteJob WITH (UPDLOCK) WHERE JobId = @JobId AND IsVoid = 0;
    IF @d IS NULL THROW 51816, N'ไม่พบงาน หรือยกเลิกไปแล้ว', 1;
    IF @IsMgr = 0 AND ISNULL(@by, N'') <> ISNULL(@User, N'')
       AND REPLACE(REPLACE(LOWER(@sale), N' ', N''), N'.', N'') <> REPLACE(REPLACE(LOWER(ISNULL(@User, N'')), N' ', N''), N'.', N'')
        THROW 51817, N'แก้ได้เฉพาะผู้บันทึก เซลล์ของงาน หรือผู้จัดการ', 1;
    IF dbo.fn_Kpi_MonthClosed(@d) = 1 THROW 51814, N'เดือนนี้ปิดผล KPI แล้ว บันทึกย้อนหลังไม่ได้', 1;
    INSERT dbo.Kpi_SalesCalHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    SELECT 'ONSITE', @JobId, 'VOID', (SELECT * FROM dbo.Kpi_OnSiteJob WHERE JobId = @JobId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), @Reason, @User;
    UPDATE dbo.Kpi_OnSiteJob SET IsVoid = 1, VoidReason = @Reason, UpdatedBy = @User, UpdatedAt = SYSDATETIME() WHERE JobId = @JobId;
    COMMIT;
END;
GO

/* หัวข้อ Road Map : ผู้จัดการ / QA ตั้งหัวข้อและบันทึกวันที่อบรมแล้ว  แก้ของเดิมต้องมีเหตุผล */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_SaveRoadMap
    @TopicId INT = NULL, @KpiYear SMALLINT, @SaleName NVARCHAR(100), @Topic NVARCHAR(200), @DueMonth TINYINT,
    @DoneDate DATE = NULL, @Note NVARCHAR(300) = NULL, @User NVARCHAR(100) = NULL, @Reason NVARCHAR(300) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N''); SET @Topic = NULLIF(LTRIM(RTRIM(@Topic)), N'');
    IF @KpiYear < 2000 OR @KpiYear > 2100 THROW 51820, N'ปีไม่ถูกต้อง', 1;
    IF @DueMonth NOT BETWEEN 1 AND 12 THROW 51821, N'เดือนที่ถึงกำหนดไม่ถูกต้อง', 1;
    IF @Topic IS NULL THROW 51822, N'กรุณาระบุหัวข้อ', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson WHERE SaleName = @SaleName) THROW 51823, N'ไม่พบชื่อเซลล์ในทะเบียน', 1;
    IF @DoneDate > CAST(GETDATE() AS DATE) THROW 51824, N'วันที่อบรมต้องไม่เกินวันนี้', 1;
    IF dbo.fn_Kpi_MonthClosed(DATEFROMPARTS(@KpiYear, @DueMonth, 1)) = 1 THROW 51814, N'เดือนนี้ปิดผล KPI แล้ว บันทึกย้อนหลังไม่ได้', 1;
    BEGIN TRAN;
    IF EXISTS (SELECT 1 FROM dbo.Kpi_RoadMap WHERE KpiYear = @KpiYear AND SaleName = @SaleName AND Topic = @Topic AND IsVoid = 0
               AND (@TopicId IS NULL OR TopicId <> @TopicId))
        THROW 51825, N'หัวข้อนี้ของคนนี้มีอยู่แล้วในปีนี้', 1;
    IF @TopicId IS NULL
    BEGIN
        INSERT dbo.Kpi_RoadMap (KpiYear, SaleName, Topic, DueMonth, DoneDate, Note, CreatedBy)
        VALUES (@KpiYear, @SaleName, @Topic, @DueMonth, @DoneDate, @Note, @User);
        SET @TopicId = SCOPE_IDENTITY();
    END
    ELSE
    BEGIN
        DECLARE @y SMALLINT, @m TINYINT;
        SELECT @y = KpiYear, @m = DueMonth FROM dbo.Kpi_RoadMap WITH (UPDLOCK) WHERE TopicId = @TopicId AND IsVoid = 0;
        IF @y IS NULL THROW 51826, N'ไม่พบหัวข้อ หรือยกเลิกไปแล้ว', 1;
        IF dbo.fn_Kpi_MonthClosed(DATEFROMPARTS(@y, @m, 1)) = 1 THROW 51814, N'เดือนนี้ปิดผล KPI แล้ว บันทึกย้อนหลังไม่ได้', 1;
        IF @Reason IS NULL THROW 51827, N'แก้หัวข้อเดิมต้องระบุเหตุผล', 1;
        INSERT dbo.Kpi_SalesCalHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
        SELECT 'ROADMAP', @TopicId, 'EDIT', (SELECT * FROM dbo.Kpi_RoadMap WHERE TopicId = @TopicId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), @Reason, @User;
        UPDATE dbo.Kpi_RoadMap SET KpiYear = @KpiYear, SaleName = @SaleName, Topic = @Topic, DueMonth = @DueMonth, DoneDate = @DoneDate,
               Note = @Note, UpdatedBy = @User, UpdatedAt = SYSDATETIME()
        WHERE TopicId = @TopicId;
    END
    COMMIT;
    SELECT TopicId = @TopicId;
END;
GO
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_VoidRoadMap @TopicId INT, @Reason NVARCHAR(300), @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
    IF @Reason IS NULL THROW 51819, N'กรุณาระบุเหตุผลที่ยกเลิก', 1;
    DECLARE @y SMALLINT, @m TINYINT;
    BEGIN TRAN;
    SELECT @y = KpiYear, @m = DueMonth FROM dbo.Kpi_RoadMap WITH (UPDLOCK) WHERE TopicId = @TopicId AND IsVoid = 0;
    IF @y IS NULL THROW 51826, N'ไม่พบหัวข้อ หรือยกเลิกไปแล้ว', 1;
    IF dbo.fn_Kpi_MonthClosed(DATEFROMPARTS(@y, @m, 1)) = 1 THROW 51814, N'เดือนนี้ปิดผล KPI แล้ว บันทึกย้อนหลังไม่ได้', 1;
    INSERT dbo.Kpi_SalesCalHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    SELECT 'ROADMAP', @TopicId, 'VOID', (SELECT * FROM dbo.Kpi_RoadMap WHERE TopicId = @TopicId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), @Reason, @User;
    UPDATE dbo.Kpi_RoadMap SET IsVoid = 1, VoidReason = @Reason, UpdatedBy = @User, UpdatedAt = SYSDATETIME() WHERE TopicId = @TopicId;
    COMMIT;
END;
GO

/* ใบรับรองที่ยกเลิกแล้ว : ระบุว่าผิดจากฝ่ายขายหรือไม่ และยอดเงิน (ข้อมูลประกอบ แบบประเมิน 2027 นับเป็นฉบับ) */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_MarkCertError
    @DeliveryID INT, @SalesCaused BIT, @ErrValue DECIMAL(18,2) = NULL, @User NVARCHAR(100) = NULL, @Reason NVARCHAR(300) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
    IF @SalesCaused IS NULL THROW 51830, N'กรุณาระบุว่าผิดจากฝ่ายขายหรือไม่', 1;
    IF @ErrValue < 0 THROW 51831, N'ยอดเงินต้องไม่ติดลบ', 1;
    DECLARE @d DATE, @v BIT, @old BIT;
    BEGIN TRAN;
    SELECT @d = SentDate, @v = IsVoid, @old = SalesCaused FROM dbo.St_CertDelivery WITH (UPDLOCK) WHERE DeliveryID = @DeliveryID;
    IF @d IS NULL THROW 51832, N'ไม่พบรายการส่งใบรับรอง', 1;
    IF @v = 0 THROW 51833, N'ระบุได้เฉพาะรายการที่ยกเลิกแล้ว', 1;
    IF dbo.fn_Kpi_MonthClosed(@d) = 1 THROW 51814, N'เดือนนี้ปิดผล KPI แล้ว บันทึกย้อนหลังไม่ได้', 1;
    IF @old IS NOT NULL AND @Reason IS NULL THROW 51834, N'เปลี่ยนค่าที่ระบุไว้แล้วต้องมีเหตุผล', 1;
    INSERT dbo.Kpi_SalesCalHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    SELECT 'CERT', @DeliveryID, 'MARK',
           (SELECT DeliveryID, SalesCaused, ErrValue, CauseBy, CauseAt FROM dbo.St_CertDelivery WHERE DeliveryID = @DeliveryID FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
           @Reason, @User;
    UPDATE dbo.St_CertDelivery SET SalesCaused = @SalesCaused, ErrValue = CASE WHEN @SalesCaused = 1 THEN @ErrValue END,
           CauseBy = @User, CauseAt = SYSDATETIME()
    WHERE DeliveryID = @DeliveryID;
    COMMIT;
END;
GO

/* มูลค่างานของข้อร้องเรียน (ข้อมูลประกอบ แบบประเมิน 2027 นับเป็นเรื่อง ไม่ใช้ยอดเงิน) */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_SetComplaintValue @ComplaintID INT, @JobValue DECIMAL(18,2) = NULL, @User NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @JobValue < 0 THROW 51831, N'ยอดเงินต้องไม่ติดลบ', 1;
    DECLARE @d DATE, @old DECIMAL(18,2), @has BIT = 0;
    BEGIN TRAN;
    SELECT @d = ReceivedDate, @old = JobValue, @has = 1 FROM dbo.Kpi_Complaint WITH (UPDLOCK) WHERE ComplaintID = @ComplaintID;
    IF @has = 0 THROW 51835, N'ไม่พบข้อร้องเรียน', 1;
    IF EXISTS (SELECT @old EXCEPT SELECT @JobValue)
    BEGIN
        IF dbo.fn_Kpi_MonthClosed(@d) = 1 THROW 51814, N'เดือนนี้ปิดผล KPI แล้ว บันทึกย้อนหลังไม่ได้', 1;
        INSERT dbo.Kpi_SalesCalHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
        SELECT 'COMPLAINT', @ComplaintID, 'EDIT', (SELECT ComplaintID, JobValue FROM dbo.Kpi_Complaint WHERE ComplaintID = @ComplaintID FOR JSON PATH, WITHOUT_ARRAY_WRAPPER),
               N'มูลค่างาน', @User;
        UPDATE dbo.Kpi_Complaint SET JobValue = @JobValue WHERE ComplaintID = @ComplaintID;
    END
    COMMIT;
END;
GO

/* ---------- 7) Part D/E : บันทึกรายเดือนของคนหนึ่งทั้งปี (ผู้จัดการ) ----------
   @Json = [{ m, Late, SickCert, ... , Suspend }]  เดือนที่ไม่ส่งมาไม่แตะ  ทั้งแถวเป็น 0 = ลบเดือนนั้น
   แก้ค่าที่มีอยู่แล้วต้องมีเหตุผล (ค่าเดิมเก็บใน Kpi_SalesCalHist Tbl = HR)  เดือนที่ปิดผล KPI แก้ไม่ได้ */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_SaveHrMonth
    @KpiYear SMALLINT, @SaleName NVARCHAR(100), @Json NVARCHAR(MAX), @VacationRight DECIMAL(6,2) = NULL,
    @User NVARCHAR(100) = NULL, @Reason NVARCHAR(300) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
    IF @KpiYear < 2000 OR @KpiYear > 2100 THROW 51840, N'ปีไม่ถูกต้อง', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson WHERE SaleName = @SaleName) THROW 51823, N'ไม่พบชื่อเซลล์ในทะเบียน', 1;
    IF ISJSON(@Json) = 0 THROW 51841, N'ข้อมูลไม่ถูกต้อง', 1;
    IF @VacationRight < 0 OR @VacationRight > 60 THROW 51842, N'สิทธิ์ลาพักร้อนไม่ถูกต้อง', 1;
    DECLARE @n TABLE (KpiMonth TINYINT PRIMARY KEY, Late DECIMAL(6,2), SickCert DECIMAL(6,2), SickNoCert DECIMAL(6,2), BizAdv DECIMAL(6,2),
        BizNoAdv DECIMAL(6,2), UnpaidAdv DECIMAL(6,2), UnpaidNoAdv DECIMAL(6,2), OtherLeave DECIMAL(6,2), Vacation DECIMAL(6,2), Ordain DECIMAL(6,2),
        WarnVerbal DECIMAL(6,2), WarnWritten DECIMAL(6,2), Suspend DECIMAL(6,2));
    INSERT @n
    SELECT m, ISNULL(Late, 0), ISNULL(SickCert, 0), ISNULL(SickNoCert, 0), ISNULL(BizAdv, 0), ISNULL(BizNoAdv, 0), ISNULL(UnpaidAdv, 0),
           ISNULL(UnpaidNoAdv, 0), ISNULL(OtherLeave, 0), ISNULL(Vacation, 0), ISNULL(Ordain, 0), ISNULL(WarnVerbal, 0), ISNULL(WarnWritten, 0), ISNULL(Suspend, 0)
    FROM OPENJSON(@Json) WITH (m TINYINT, Late DECIMAL(6,2), SickCert DECIMAL(6,2), SickNoCert DECIMAL(6,2), BizAdv DECIMAL(6,2), BizNoAdv DECIMAL(6,2),
        UnpaidAdv DECIMAL(6,2), UnpaidNoAdv DECIMAL(6,2), OtherLeave DECIMAL(6,2), Vacation DECIMAL(6,2), Ordain DECIMAL(6,2),
        WarnVerbal DECIMAL(6,2), WarnWritten DECIMAL(6,2), Suspend DECIMAL(6,2));
    IF EXISTS (SELECT 1 FROM @n WHERE KpiMonth NOT BETWEEN 1 AND 12) THROW 51843, N'เดือนไม่ถูกต้อง', 1;
    IF EXISTS (SELECT 1 FROM @n WHERE Late < 0 OR SickCert < 0 OR SickNoCert < 0 OR BizAdv < 0 OR BizNoAdv < 0 OR UnpaidAdv < 0 OR UnpaidNoAdv < 0
               OR OtherLeave < 0 OR Vacation < 0 OR Ordain < 0 OR WarnVerbal < 0 OR WarnWritten < 0 OR Suspend < 0)
        THROW 51844, N'จำนวนต้องไม่ติดลบ', 1;
    IF EXISTS (SELECT 1 FROM @n WHERE Late + SickCert + SickNoCert + BizAdv + BizNoAdv + UnpaidAdv + UnpaidNoAdv + OtherLeave + Vacation + Ordain > 31)
        THROW 51845, N'วันหยุดงานรวมในเดือนเกิน 31 วัน', 1;
    /* เดือนที่ค่าเปลี่ยน */
    DECLARE @chg TABLE (KpiMonth TINYINT PRIMARY KEY, HrId INT NULL);
    INSERT @chg
    SELECT n.KpiMonth, h.HrId
    FROM @n n
    LEFT JOIN dbo.Kpi_HrMonth h ON h.KpiYear = @KpiYear AND h.KpiMonth = n.KpiMonth AND h.SaleName = @SaleName
    WHERE NOT EXISTS (SELECT n.Late, n.SickCert, n.SickNoCert, n.BizAdv, n.BizNoAdv, n.UnpaidAdv, n.UnpaidNoAdv, n.OtherLeave, n.Vacation, n.Ordain, n.WarnVerbal, n.WarnWritten, n.Suspend
                      INTERSECT
                      SELECT ISNULL(h.Late, 0), ISNULL(h.SickCert, 0), ISNULL(h.SickNoCert, 0), ISNULL(h.BizAdv, 0), ISNULL(h.BizNoAdv, 0), ISNULL(h.UnpaidAdv, 0),
                             ISNULL(h.UnpaidNoAdv, 0), ISNULL(h.OtherLeave, 0), ISNULL(h.Vacation, 0), ISNULL(h.Ordain, 0), ISNULL(h.WarnVerbal, 0), ISNULL(h.WarnWritten, 0), ISNULL(h.Suspend, 0));
    IF EXISTS (SELECT 1 FROM @chg WHERE dbo.fn_Kpi_MonthClosed(DATEFROMPARTS(@KpiYear, KpiMonth, 1)) = 1)
        THROW 51814, N'เดือนนี้ปิดผล KPI แล้ว บันทึกย้อนหลังไม่ได้', 1;
    IF @Reason IS NULL AND EXISTS (SELECT 1 FROM @chg WHERE HrId IS NOT NULL)
        THROW 51846, N'แก้ตัวเลขเดือนที่บันทึกไว้แล้วต้องระบุเหตุผล', 1;
    BEGIN TRAN;
    INSERT dbo.Kpi_SalesCalHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    SELECT 'HR', c.HrId, 'EDIT', (SELECT * FROM dbo.Kpi_HrMonth WHERE HrId = c.HrId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), @Reason, @User
    FROM @chg c WHERE c.HrId IS NOT NULL;
    DELETE h FROM dbo.Kpi_HrMonth h JOIN @chg c ON c.HrId = h.HrId JOIN @n n ON n.KpiMonth = c.KpiMonth
    WHERE n.Late + n.SickCert + n.SickNoCert + n.BizAdv + n.BizNoAdv + n.UnpaidAdv + n.UnpaidNoAdv + n.OtherLeave + n.Vacation + n.Ordain
          + n.WarnVerbal + n.WarnWritten + n.Suspend = 0;
    UPDATE h SET Late = n.Late, SickCert = n.SickCert, SickNoCert = n.SickNoCert, BizAdv = n.BizAdv, BizNoAdv = n.BizNoAdv, UnpaidAdv = n.UnpaidAdv,
           UnpaidNoAdv = n.UnpaidNoAdv, OtherLeave = n.OtherLeave, Vacation = n.Vacation, Ordain = n.Ordain, WarnVerbal = n.WarnVerbal,
           WarnWritten = n.WarnWritten, Suspend = n.Suspend, UpdatedBy = @User, UpdatedAt = SYSDATETIME()
    FROM dbo.Kpi_HrMonth h JOIN @chg c ON c.HrId = h.HrId JOIN @n n ON n.KpiMonth = c.KpiMonth;
    INSERT dbo.Kpi_HrMonth (KpiYear, KpiMonth, SaleName, Late, SickCert, SickNoCert, BizAdv, BizNoAdv, UnpaidAdv, UnpaidNoAdv, OtherLeave, Vacation, Ordain,
                            WarnVerbal, WarnWritten, Suspend, UpdatedBy)
    SELECT @KpiYear, n.KpiMonth, @SaleName, n.Late, n.SickCert, n.SickNoCert, n.BizAdv, n.BizNoAdv, n.UnpaidAdv, n.UnpaidNoAdv, n.OtherLeave, n.Vacation, n.Ordain,
           n.WarnVerbal, n.WarnWritten, n.Suspend, @User
    FROM @n n JOIN @chg c ON c.KpiMonth = n.KpiMonth
    WHERE c.HrId IS NULL
      AND n.Late + n.SickCert + n.SickNoCert + n.BizAdv + n.BizNoAdv + n.UnpaidAdv + n.UnpaidNoAdv + n.OtherLeave + n.Vacation + n.Ordain
          + n.WarnVerbal + n.WarnWritten + n.Suspend > 0;
    IF @VacationRight IS NOT NULL
    BEGIN
        UPDATE dbo.Kpi_HrYear SET VacationRight = @VacationRight, UpdatedBy = @User, UpdatedAt = SYSDATETIME()
        WHERE KpiYear = @KpiYear AND SaleName = @SaleName AND VacationRight <> @VacationRight;
        IF @@ROWCOUNT = 0 AND NOT EXISTS (SELECT 1 FROM dbo.Kpi_HrYear WHERE KpiYear = @KpiYear AND SaleName = @SaleName)
            INSERT dbo.Kpi_HrYear (KpiYear, SaleName, VacationRight, UpdatedBy) VALUES (@KpiYear, @SaleName, @VacationRight, @User);
    END
    COMMIT;
    SELECT Changed = (SELECT COUNT(*) FROM @chg);
END;
GO

/* ตัวคูณตัดคะแนน Part D/E (ใช้กับทุกคน) : ต้องมีเหตุผล ค่าเดิมเก็บใน Kpi_SalesCalHist Tbl = HRRULE */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_SaveHrFactor @Json NVARCHAR(MAX), @User NVARCHAR(100) = NULL, @Reason NVARCHAR(300) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
    IF ISJSON(@Json) = 0 THROW 51841, N'ข้อมูลไม่ถูกต้อง', 1;
    DECLARE @n TABLE (Code VARCHAR(12) PRIMARY KEY, Factor DECIMAL(5,2));
    INSERT @n SELECT Code, Factor FROM OPENJSON(@Json) WITH (Code VARCHAR(12), Factor DECIMAL(5,2));
    IF EXISTS (SELECT 1 FROM @n n WHERE NOT EXISTS (SELECT 1 FROM dbo.Kpi_HrFactor f WHERE f.Code = n.Code)) THROW 51847, N'ไม่พบรายการตัดคะแนน', 1;
    IF EXISTS (SELECT 1 FROM @n WHERE Factor IS NULL OR Factor < 0 OR Factor > 100) THROW 51848, N'ตัวคูณต้องอยู่ระหว่าง 0 ถึง 100', 1;
    IF NOT EXISTS (SELECT 1 FROM @n n JOIN dbo.Kpi_HrFactor f ON f.Code = n.Code WHERE f.Factor <> n.Factor) RETURN;
    IF @Reason IS NULL THROW 51849, N'เปลี่ยนตัวคูณตัดคะแนนต้องระบุเหตุผล', 1;
    BEGIN TRAN;
    INSERT dbo.Kpi_SalesCalHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    SELECT 'HRRULE', 0, 'EDIT', (SELECT Code, Factor FROM dbo.Kpi_HrFactor FOR JSON PATH), @Reason, @User;
    UPDATE f SET Factor = n.Factor FROM dbo.Kpi_HrFactor f JOIN @n n ON n.Code = f.Code;
    COMMIT;
END;
GO

/* ---------- 8) รายงาน QA (ข้อ 2.1 2.2 2.4) ----------
   @Json     = [{ m, CertErrPct, ComplaintPct, SvPeople, SvSum, SvAnswers }]  เดือนที่ไม่ส่งมาไม่แตะ
   @YearJson = { CertErrPct, ComplaintPct }  % ทั้งปี (Average %) ของ QA ฉบับล่าสุด   ไม่ส่ง (NULL) = ไม่แตะ
   ช่องที่ไม่ส่งหรือ null = ยังไม่มีข้อมูล  0 = QA รายงาน 0  ว่างทั้งแถว = ลบเดือนนั้น
   แก้ % / จำนวนรายเดือนที่มีอยู่แล้วต้องมีเหตุผล (เติมช่องที่ยังว่างไม่ต้อง)  เดือนที่ปิดผล KPI แก้ไม่ได้
   % ทั้งปีเปลี่ยนตามรายงานฉบับล่าสุดได้โดยไม่ต้องมีเหตุผล (ค่าเดิมอยู่ในประวัติ) จนกว่าจะปิดเดือน ธ.ค. */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_SaveQaMonth
    @KpiYear SMALLINT, @SaleName NVARCHAR(100), @Json NVARCHAR(MAX), @User NVARCHAR(100) = NULL, @Reason NVARCHAR(300) = NULL,
    @YearJson NVARCHAR(MAX) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
    IF @KpiYear < 2000 OR @KpiYear > 2100 THROW 51850, N'ปีไม่ถูกต้อง', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson WHERE SaleName = @SaleName) THROW 51823, N'ไม่พบชื่อเซลล์ในทะเบียน', 1;
    IF ISJSON(@Json) = 0 OR ISJSON(@YearJson) = 0 THROW 51841, N'ข้อมูลไม่ถูกต้อง', 1;
    DECLARE @n TABLE (KpiMonth TINYINT PRIMARY KEY, CertErrPct DECIMAL(9,4), ComplaintPct DECIMAL(9,4), SvPeople INT, SvSum DECIMAL(9,2), SvAnswers INT);
    INSERT @n SELECT m, CertErrPct, ComplaintPct, SvPeople, SvSum, SvAnswers
    FROM OPENJSON(@Json) WITH (m TINYINT, CertErrPct DECIMAL(9,4), ComplaintPct DECIMAL(9,4), SvPeople INT, SvSum DECIMAL(9,2), SvAnswers INT);
    DECLARE @ye DECIMAL(9,4), @yc DECIMAL(9,4);
    SELECT @ye = CertErrPct, @yc = ComplaintPct FROM OPENJSON(@YearJson) WITH (CertErrPct DECIMAL(9,4), ComplaintPct DECIMAL(9,4));
    IF EXISTS (SELECT 1 FROM @n WHERE KpiMonth NOT BETWEEN 1 AND 12) THROW 51843, N'เดือนไม่ถูกต้อง', 1;
    IF EXISTS (SELECT 1 FROM @n WHERE SvPeople < 0 OR SvSum < 0 OR SvAnswers < 0) THROW 51844, N'จำนวนต้องไม่ติดลบ', 1;
    /* 0.0012 มักมาจากพิมพ์สัดส่วนแทน % : รับเฉพาะ 0 หรือ 0.01 ขึ้นไป */
    IF EXISTS (SELECT 1 FROM (SELECT v = CertErrPct FROM @n UNION ALL SELECT ComplaintPct FROM @n UNION ALL SELECT @ye UNION ALL SELECT @yc) x
               WHERE x.v < 0 OR x.v > 100 OR (x.v > 0 AND x.v < 0.01))
        THROW 51855, N'เลขเปอร์เซ็นต์ไม่ถูก พิมพ์ตามรายงาน QA เช่น 0.12 หมายถึง 0.12%%', 1;
    IF EXISTS (SELECT 1 FROM @n WHERE COALESCE(CertErrPct, ComplaintPct, SvPeople, SvSum, SvAnswers) IS NOT NULL
               AND DATEFROMPARTS(@KpiYear, KpiMonth, 1) > CAST(GETDATE() AS DATE))
       OR (COALESCE(@ye, @yc) IS NOT NULL AND @KpiYear > YEAR(GETDATE()))
        THROW 51851, N'กรอกเดือนที่ยังไม่ถึงไม่ได้', 1;
    IF EXISTS (SELECT 1 FROM @n WHERE CASE WHEN SvPeople IS NULL THEN 0 ELSE 1 END + CASE WHEN SvSum IS NULL THEN 0 ELSE 1 END
                                      + CASE WHEN SvAnswers IS NULL THEN 0 ELSE 1 END IN (1, 2))
        THROW 51852, N'Questionnaire ต้องกรอกให้ครบ 3 ช่องในเดือนเดียวกัน (ผู้ตอบ ผลรวมคะแนน จำนวนคำตอบ)', 1;
    IF EXISTS (SELECT 1 FROM @n WHERE SvAnswers > SvPeople * 4) THROW 51853, N'จำนวนคำตอบเกิน 4 หัวข้อต่อผู้ตอบ 1 ราย', 1;
    IF EXISTS (SELECT 1 FROM @n WHERE SvSum > SvAnswers * 5 OR SvSum < SvAnswers) THROW 51854, N'ผลรวมคะแนนต้องอยู่ระหว่าง 1 ถึง 5 คะแนนต่อคำตอบ', 1;
    BEGIN TRAN;
    DECLARE @chg TABLE (KpiMonth TINYINT PRIMARY KEY, QaId INT NULL, Overwrite BIT NOT NULL);
    INSERT @chg
    SELECT n.KpiMonth, h.QaId,
           CASE WHEN (h.CertErrPct IS NOT NULL AND (n.CertErrPct IS NULL OR n.CertErrPct <> h.CertErrPct))
                  OR (h.ComplaintPct IS NOT NULL AND (n.ComplaintPct IS NULL OR n.ComplaintPct <> h.ComplaintPct))
                  OR (h.SvPeople IS NOT NULL AND (n.SvPeople IS NULL OR n.SvPeople <> h.SvPeople))
                  OR (h.SvSum IS NOT NULL AND (n.SvSum IS NULL OR n.SvSum <> h.SvSum)) OR (h.SvAnswers IS NOT NULL AND (n.SvAnswers IS NULL OR n.SvAnswers <> h.SvAnswers))
                THEN 1 ELSE 0 END
    FROM @n n
    LEFT JOIN dbo.Kpi_QaMonth h WITH (UPDLOCK, HOLDLOCK) ON h.KpiYear = @KpiYear AND h.KpiMonth = n.KpiMonth AND h.SaleName = @SaleName
    WHERE NOT EXISTS (SELECT n.CertErrPct, n.ComplaintPct, n.SvPeople, n.SvSum, n.SvAnswers
                      INTERSECT SELECT h.CertErrPct, h.ComplaintPct, h.SvPeople, h.SvSum, h.SvAnswers);
    IF EXISTS (SELECT 1 FROM @chg WHERE dbo.fn_Kpi_MonthClosed(DATEFROMPARTS(@KpiYear, KpiMonth, 1)) = 1)
        THROW 51814, N'เดือนนี้ปิดผล KPI แล้ว บันทึกย้อนหลังไม่ได้', 1;
    IF @Reason IS NULL AND EXISTS (SELECT 1 FROM @chg WHERE Overwrite = 1) THROW 51846, N'แก้ตัวเลขเดือนที่บันทึกไว้แล้วต้องระบุเหตุผล', 1;
    INSERT dbo.Kpi_SalesCalHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
    SELECT 'QA', c.QaId, 'EDIT', (SELECT * FROM dbo.Kpi_QaMonth WHERE QaId = c.QaId FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES), @Reason, @User
    FROM @chg c WHERE c.QaId IS NOT NULL;
    UPDATE h SET CertErrPct = n.CertErrPct, ComplaintPct = n.ComplaintPct, SvPeople = n.SvPeople, SvSum = n.SvSum, SvAnswers = n.SvAnswers,
           UpdatedBy = @User, UpdatedAt = SYSDATETIME()
    FROM dbo.Kpi_QaMonth h JOIN @chg c ON c.QaId = h.QaId JOIN @n n ON n.KpiMonth = c.KpiMonth;
    DELETE h FROM dbo.Kpi_QaMonth h JOIN @chg c ON c.QaId = h.QaId
    WHERE COALESCE(h.CertErrPct, h.ComplaintPct, h.SvPeople, h.SvSum, h.SvAnswers) IS NULL;
    INSERT dbo.Kpi_QaMonth (KpiYear, KpiMonth, SaleName, CertErrPct, ComplaintPct, SvPeople, SvSum, SvAnswers, UpdatedBy)
    SELECT @KpiYear, n.KpiMonth, @SaleName, n.CertErrPct, n.ComplaintPct, n.SvPeople, n.SvSum, n.SvAnswers, @User
    FROM @n n JOIN @chg c ON c.KpiMonth = n.KpiMonth WHERE c.QaId IS NULL;

    DECLARE @yearChanged BIT = 0;
    IF @YearJson IS NOT NULL
    BEGIN
        DECLARE @id INT, @oe DECIMAL(9,4), @oc DECIMAL(9,4);
        SELECT @id = QaYearId, @oe = CertErrPct, @oc = ComplaintPct
        FROM dbo.Kpi_QaYear WITH (UPDLOCK, HOLDLOCK) WHERE KpiYear = @KpiYear AND SaleName = @SaleName;
        IF NOT EXISTS (SELECT @ye, @yc INTERSECT SELECT @oe, @oc)
        BEGIN
            IF dbo.fn_Kpi_MonthClosed(DATEFROMPARTS(@KpiYear, 12, 1)) = 1 THROW 51856, N'ปิดผล KPI เดือน ธ.ค. แล้ว แก้เปอร์เซ็นต์ทั้งปีไม่ได้', 1;
            SET @yearChanged = 1;
            IF @id IS NOT NULL
                INSERT dbo.Kpi_SalesCalHist (Tbl, RowId, Action, OldJson, Reason, ChangedBy)
                SELECT 'QAYEAR', @id, 'EDIT', (SELECT * FROM dbo.Kpi_QaYear WHERE QaYearId = @id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES), @Reason, @User;
            IF COALESCE(@ye, @yc) IS NULL DELETE dbo.Kpi_QaYear WHERE QaYearId = @id;
            ELSE IF @id IS NULL INSERT dbo.Kpi_QaYear (KpiYear, SaleName, CertErrPct, ComplaintPct, UpdatedBy) VALUES (@KpiYear, @SaleName, @ye, @yc, @User);
            ELSE UPDATE dbo.Kpi_QaYear SET CertErrPct = @ye, ComplaintPct = @yc, UpdatedBy = @User, UpdatedAt = SYSDATETIME() WHERE QaYearId = @id;
        END
    END
    COMMIT;
    SELECT Changed = (SELECT COUNT(*) FROM @chg), YearChanged = @yearChanged;
END;
GO
