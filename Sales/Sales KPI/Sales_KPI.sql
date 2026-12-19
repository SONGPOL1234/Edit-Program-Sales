/* =====================================================================
   Sales KPI (ตัวชี้วัดผลงานเซลล์)  -  SQL Server 2016 SP1 ขึ้นไป
   v5 : ทะเบียนเซลล์ที่เดียว (ดึงจาก CalLAB), กำไรจากต้นทุนใบเสนอราคา, Pipeline, งานอัตโนมัติ, บันทึก CSAT/ข้อร้องเรียน
   v4 : แยกเซลล์ 2 กลุ่ม
        กลุ่ม 1 (G1) ขายงานสอบเทียบ
        กลุ่ม 2 (G2) ขายงานซ่อม อบรม สินค้า  (ตั้งต้น sales A, sales B)
   ---------------------------------------------------------------------
   ต้องรันหลัง : Recall_System (Rc_*), Quotation_List (Qt_*, Sys_UserRole),
                Customer_Design (Cus_*), CalLAB_Bridge (CL_SalesSubject, v_Qt_SalesQuotation)
   ถ้ามี      : Training_Management (Tr_*), Product_Stock (Pd_*), Quotation_Calibration (Qt_CostDetail, Qt_SaleProfile)
                ไม่มีก็รันได้ KPI ที่ใช้ตารางเหล่านี้จะว่าง  ลำดับรันทั้งหมดดู Database/Install_Order.md

   โครงสร้าง
     1) Kpi_Definition    : รายการ KPI ทั้งหมด สูตร ทิศทาง เป้าเริ่มต้น
     2) Kpi_Target        : เป้า/น้ำหนักรายคน รายปี (override)
     3) Kpi_SalesTarget   : เป้ายอดขายรายเดือน แยกธุรกิจ  ** ที่เดียวของเป้ายอดขาย รวมอบรมด้วย (ส่วนที่ 8) **
        Kpi_GroupKpi      : ชุด KPI และน้ำหนักของแต่ละกลุ่ม
     4) sp_Kpi_Actual     : ค่าจริงทุก KPI แยกตาม Sale
     5) sp_Kpi_Scorecard  : ค่าจริง + เป้า + คะแนน + เกรด ตามชุด KPI ของกลุ่มเซลล์
     6) Kpi_Snapshot      : ปิดผลรายเดือน
     7) ทะเบียนเซลล์ / กลุ่ม / ชื่อแฝง, ผู้ดูแลลูกค้าแยกกลุ่ม, โอนลูกค้าระหว่างปี
          - ยอดขายและ Recall นับให้ผู้ดูแลลูกค้าของกลุ่มธุรกิจนั้น ณ วันที่ได้งาน / วันครบกำหนด
          - เป้ายอดขายของลูกค้าที่โอน ตั้งแต่วันที่โอนถึงสิ้นปี ย้ายไปให้ Sale ใหม่ (เฉพาะธุรกิจของกลุ่มที่โอน)
          - ลูกค้าที่รับโอนมา ไม่นับเป็นลูกค้าใหม่ / ลูกค้าที่โอนในปีใด ไม่คิด Retention ปีนั้น
     8) เป้าอบรม : sp_Tr_TargetProgress อ่านจาก Kpi_SalesTarget (BizNo 3)
     9) sp_Kpi_DataCheck  : ตรวจข้อมูลก่อนใช้ KPI จริง
    10) Pipeline           : v_Kpi_Pipeline / sp_Kpi_Pipeline  มูลค่ารอ PO + คาดการณ์ เทียบเป้า 3 เดือนข้างหน้า
    11) บันทึกข้อมูลคุณภาพ : sp_Kpi_SaveCsat, sp_Kpi_SaveComplaint, sp_Kpi_UpdateComplaint, sp_Qt_SetReferSale
    12) งานอัตโนมัติ       : sp_Kpi_Nightly (ทุกคืน), sp_Kpi_CloseLastMonth (วันที่ 1)  สร้าง Job ด้วย Database/SQL_Agent_Jobs.sql

   ลำดับติดตั้งครั้งแรก
     1. รันไฟล์นี้
     2. EXEC sp_Kpi_SyncSalesPerson (ดึงเซลล์จาก CalLAB Technical) แล้วเพิ่ม Kpi_SaleAlias สำหรับชื่อที่พิมพ์ต่างกัน รันซ้ำ
     3. เปลี่ยน sales A / sales B เป็นชื่อจริงของเซลล์กลุ่ม 2 (ดูตัวอย่างท้ายไฟล์)
     4. ใส่ SaleID ใน Kpi_SalesPerson, กำหนดผู้ดูแลกลุ่ม 2 ด้วย sp_Cus_SetGroupSale
     5. EXEC sp_Kpi_DataCheck จนไม่มีรายการสำคัญค้าง
     6. EXEC sp_Kpi_GenerateSalesTarget @Year = ...

   หลักการนับ
     - นับเฉพาะ Subject 4 ธุรกิจ (dbo.CL_SalesSubject) ไม่นับ Rental  BizNo 1 Cal, 2 Repair, 3 Training, 4 Product
     - QN ที่มีหลายธุรกิจ แยกสัดส่วนได้ใน Kpi_QuotationBizSplit
     - "ได้งาน" = QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED')  มูลค่า = ISNULL(OrderReceived, QuoPrice)
     - วันที่ของยอดขาย = PODate (ถ้าว่างใช้ InvoiceDate แล้วจึง SubmitDate)
     - ชื่อ Sale ผ่าน fn_Kpi_CleanSale ทุกครั้ง (ตัดคนที่สอง, จัดช่องว่าง, ชื่อแฝง)
   ===================================================================== */
SET NOCOUNT ON;
GO

/* ---------------------------------------------------------------------
   1) นิยาม KPI
   --------------------------------------------------------------------- */
IF OBJECT_ID('dbo.Kpi_Definition') IS NULL
CREATE TABLE dbo.Kpi_Definition (
    KpiCode       VARCHAR(20)   NOT NULL PRIMARY KEY,
    Category      VARCHAR(10)   NOT NULL CONSTRAINT CK_Kpi_Definition_Cat CHECK (Category IN ('RESULT','CUSTOMER','PROCESS','ACTIVITY','QUALITY')),
    KpiName       NVARCHAR(100) NOT NULL,
    Unit          NVARCHAR(20)  NOT NULL,                 -- ฿ / % / วัน / ราย / ครั้ง/100 QN
    Direction     CHAR(1)       NOT NULL CHECK (Direction IN ('H','L')),   -- H = ยิ่งมากยิ่งดี, L = ยิ่งน้อยยิ่งดี
    DefaultTarget DECIMAL(18,2) NOT NULL,                 -- RV_ACH ใช้ 100 (= 100% ของเป้ายอดขาย)
    DefaultWeight DECIMAL(5,2)  NOT NULL,                 -- รวมทุกตัว = 100
    Formula       NVARCHAR(400) NOT NULL,
    SortNo        TINYINT       NOT NULL,
    IsActive      BIT           NOT NULL DEFAULT 1
);
GO
/* รันซ้ำ : Kpi_Rules.sql (ขั้น 31) เปลี่ยนหมวดเป็น Balanced Scorecard (FINANCE / CUSTOMER / PROCESS / LEARN) และตั้ง CHECK ใหม่
   ถอด CHECK ก่อน MERGE ด้านล่างซึ่งยังใช้หมวดเดิม แล้วขั้น 31 จัดหมวดและตั้ง CHECK กลับเมื่อรันทั้งชุด */
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Kpi_Definition_Cat' AND parent_object_id = OBJECT_ID('dbo.Kpi_Definition')
           AND definition NOT LIKE '%RESULT%')
    ALTER TABLE dbo.Kpi_Definition DROP CONSTRAINT CK_Kpi_Definition_Cat;
GO
/* รันซ้ำได้ : อัปเดตชุด KPI ให้เป็นค่าล่าสุด (v4 เพิ่ม KPI กลุ่ม 2 / v2 เพิ่มความพึงพอใจ/ข้อร้องเรียน และทบทวนคำขอ ตาม ISO/IEC 17025) */
;WITH src (KpiCode, Category, KpiName, Unit, Direction, DefaultTarget, DefaultWeight, Formula, SortNo) AS (
  SELECT * FROM (VALUES
 ('RV_ACH',   'RESULT',   N'ยอดขายเทียบเป้า',                N'%',   'H', 100, 30, N'ยอดได้ PO ในช่วง ÷ เป้ายอดขายของช่วงเดียวกัน × 100', 1),
 ('WIN_RATE', 'RESULT',   N'อัตราได้ PO (Win rate)',          N'%',   'H',  80,  5, N'QN ได้ PO ÷ (ได้ PO + ไม่ได้งาน) นับตามวันที่ส่ง QN', 2),
 ('NEW_CUST', 'RESULT',   N'ลูกค้าใหม่',                      N'ราย', 'H',  12, 10, N'จำนวนลูกค้าที่ได้ PO ครั้งแรกในช่วงนี้ (ไม่เคยมี PO มาก่อน) เป้ารายปี เฉลี่ยตามจำนวนเดือน', 3),
 ('RECALL',   'CUSTOMER', N'Recall กลับมาสอบเทียบ',           N'%',   'H',  70, 15, N'เครื่องที่ครบกำหนดในช่วง และกลับมาสอบเทียบ (RECEIVED) ÷ เครื่องครบกำหนดทั้งหมด ไม่นับที่ยกเลิกเพราะเลิกใช้/ขายเครื่อง', 4),
 ('RETAIN',   'CUSTOMER', N'รักษาลูกค้าเดิม (Retention)',     N'%',   'H',  80, 10, N'ลูกค้าที่มี PO ใน 12 เดือนก่อนช่วง และมี PO อีกในช่วงนี้ ÷ ลูกค้าที่มี PO ใน 12 เดือนก่อนช่วง', 5),
 ('CSAT',     'CUSTOMER', N'ความพึงพอใจลูกค้า (CSAT)',        N'%',   'H',  85,  5, N'แบบสอบถามที่ให้ 4–5 คะแนน (จาก 5) ÷ แบบสอบถามที่ตอบกลับ ของลูกค้าที่ Sale ดูแล (ISO/IEC 17025 ข้อ 7.9 / 8.6)', 6),
 ('DAYS_PO',  'PROCESS',  N'เวลาส่ง QN → ได้ PO',             N'วัน', 'L',  14,  5, N'ค่าเฉลี่ย DATEDIFF(SubmitDate, PODate) ของ QN ที่ได้ PO ในช่วง', 7),
 ('FOLLOWUP', 'ACTIVITY', N'ติดตาม QN ตามรอบ',                N'%',   'H',  90,  5, N'1 − (QN ที่ถึงรอบติดตาม 7/14/30 วันแต่ยังไม่ติดตาม ÷ QN รอ PO ทั้งหมด)', 8),
 ('DATA_OK',  'ACTIVITY', N'บันทึกข้อมูลครบ',                 N'%',   'H',  95,  5, N'QN ได้ PO ที่มีเลข PO + วันที่ PO และ QN ไม่ได้งานที่ระบุเหตุผล ÷ QN ที่ปิดแล้วทั้งหมด', 9),
 ('COMPLAINT','QUALITY',  N'ข้อร้องเรียนที่เกิดจากเซลล์',      N'ครั้ง/100 QN','L', 1, 5, N'ข้อร้องเรียนที่สรุปว่าสาเหตุมาจาก Sale (เสนอราคาผิด แจ้งข้อมูลผิด ไม่ติดต่อกลับ ฯลฯ) × 100 ÷ QN ที่ส่งในช่วง (ISO/IEC 17025 ข้อ 7.9)', 10),
 ('REVIEW_OK','QUALITY',  N'ทบทวนคำขอผ่านครั้งแรก',           N'%',   'H',  95,  5, N'QN ที่ผ่านการทบทวนคำขอครั้งแรก (อยู่ในขอบข่าย, จุดสอบเทียบครบ, วิธีตกลงกับลูกค้า, ตรงความต้องการ) ÷ QN ที่ทบทวน (ISO/IEC 17025 ข้อ 7.1)', 11),
 /* แสดงผลอย่างเดียว (น้ำหนัก 0) */
 ('AGING30',  'PROCESS',  N'มูลค่า QN รอ PO เกิน 30 วัน',     N'%',   'L',  20,  0, N'มูลค่า QN สถานะ WAIT_PO ที่ส่งมาเกิน 30 วัน ÷ มูลค่า WAIT_PO ทั้งหมด (ณ วันสิ้นช่วง) ใช้ติดตาม pipeline', 12),
 ('NPS',      'CUSTOMER', N'Net Promoter Score',              N'คะแนน','H', 30,  0, N'% ลูกค้าที่ให้ 9–10 − % ที่ให้ 0–6 (คำถาม "จะแนะนำเราให้คนอื่นไหม" 0–10)', 13),
 ('RESP_DAY', 'PROCESS',  N'ส่ง QN หลังรับ Inquiry',           N'วัน', 'L',   2,  0, N'ค่าเฉลี่ย DATEDIFF(InquiryDate, SubmitDate) ต้องบันทึก InquiryDate ให้ครบก่อน', 14),
 ('ACTIVITY', 'ACTIVITY', N'จำนวนการติดต่อลูกค้า',            N'ครั้ง','H',  80,  0, N'Qt_FollowUpLog + Rc_ContactLog + Crm_Activity (บันทึกการติดต่อกลาง) ที่บันทึกโดย Sale ต่อเดือน', 15),
 ('GP_PCT',   'RESULT',   N'กำไรขั้นต้น',                    N'%',   'H',  25,  0, N'(ยอดขาย − ต้นทุน) ÷ ยอดขาย : สินค้าจาก Pd_SaleLine (ต้นทุน ณ วันขาย) + งานสอบเทียบ/ซ่อม/อบรมที่ได้ PO จาก Cost Details ในใบเสนอราคา (v_Qt_MarginPct)', 16),
 ('COLLECT',  'RESULT',   N'เก็บเงินได้ภายในเครดิต',           N'%',   'H',  90,  0, N'ใบแจ้งหนี้ที่มี RV ภายในเครดิตเทอม ÷ ใบแจ้งหนี้ที่ครบกำหนด (tblInvoice) ยังไม่คำนวณ', 17),
 /* v5 : PIPE_COVER  /  v4 : KPI ของเซลล์กลุ่ม 2 และเครดิตขายข้ามกลุ่ม (น้ำหนักจริงอยู่ใน Kpi_GroupKpi) */
 ('REPAIR_WIN','RESULT',  N'อนุมัติใบเสนอราคาซ่อม',          N'%',   'H',  70,  0, N'QN งานซ่อม (BizNo 2) ที่ได้ PO ÷ (ได้ PO + ไม่ได้งาน) ตามวันที่ส่ง QN', 18),
 ('XSELL',    'CUSTOMER', N'ลูกค้าสอบเทียบที่ซื้อเพิ่ม',       N'ราย', 'H',  30,  0, N'ลูกค้าที่มีงานสอบเทียบใน 12 เดือนก่อนวันสิ้นช่วง และได้ PO ซ่อม/อบรม/สินค้ากับ Sale คนนี้ในช่วง (เป้ารายปี เฉลี่ยตามเดือน)', 19),
 ('REORDER',  'CUSTOMER', N'ติดตามลูกค้าถึงรอบสั่งซ้ำ',        N'%',   'H',  90,  0, N'ลูกค้าที่ถึงรอบสั่งสินค้าซ้ำในช่วงและได้ติดตามแล้ว (Pd_ReorderFollow) ÷ ลูกค้าที่ถึงรอบ', 20),
 ('SEAT_FILL','CUSTOMER', N'ที่นั่งอบรม Public',               N'%',   'H',  70,  0, N'ผู้เข้าอบรม ÷ ที่นั่ง ของรอบ Public ที่เริ่มในช่วง (KPI ทีม เซลล์กลุ่ม 2 ทุกคนได้ค่าเดียวกัน)', 21),
 ('XREFER',   'CUSTOMER', N'ส่งต่องานให้กลุ่ม 2',              N'ราย', 'H',   0,  0, N'QN ซ่อม/อบรม/สินค้าที่ได้ PO และใบลงทะเบียนอบรม ที่ระบุ Sale คนนี้เป็นผู้แนะนำ (ReferSaleName) ใช้ติดตาม/คะแนนพิเศษ', 22),
 ('PIPE_COVER','PROCESS', N'Pipeline เทียบเป้า 3 เดือนข้างหน้า', N'%', 'H', 150, 0, N'มูลค่า QN รอ PO ที่ส่งไม่เกิน 90 วัน (ใช้ยอดคาดการณ์ถ้ามี) ÷ เป้ายอดขาย 3 เดือนถัดจากวันสิ้นช่วง ใช้ติดตาม', 23),
 /* Admin ฝ่ายขาย : หัวข้อจากแบบประเมิน FORM 491 ชีต Admin  ยังไม่มีแหล่งข้อมูลในระบบ จึงยังไม่คิดคะแนนจนกว่าจะมีตัวเลข */
 ('AD_ORDER', 'RESULT',   N'การจัดการคำสั่งซื้อ',             N'%',   'H',  20,  0, N'ยอดได้ PO ทั้งฝ่ายในช่วงนี้เทียบช่วงเดียวกันปีก่อน เป้าโตตั้งแต่ 20% ยังใช้ยอด PO เพราะใบแจ้งหนี้ปีก่อนในฐานไม่ครบช่วงเดียวกัน', 30),
 ('AD_WALK',  'PROCESS',  N'แจ้งงาน Walk-in',                 N'%',   'H', 100,  0, N'วันที่บันทึกว่าตรวจครบ 2 ครั้ง ÷ วันที่บันทึกในช่วง เป้า 100%', 31),
 ('AD_MEET',  'ACTIVITY', N'เอกสารสำหรับประชุม',              N'%',   'H', 100,  0, N'ครั้งที่บันทึกว่าเอกสารครบ ÷ ครั้งที่บันทึกประชุม เป้า 100%', 32),
 ('AD_INFO',  'PROCESS',  N'ส่งข้อมูลภายใน 1 วัน',            N'%',   'H', 100,  0, N'ฉบับที่บันทึกว่าส่งภายใน 1 วัน ÷ ฉบับที่บันทึก เป้า 100%', 33),
 ('AD_CERT',  'QUALITY',  N'ส่ง Certificate ผิด',             N'%',   'L',   1,  0, N'ครั้งที่บันทึกส่งใบรับรองแล้วทำเป็นโมฆะ ÷ ครั้งที่ส่งในช่วง เป้าไม่เกิน 1% คิดจากระบบ', 34),
 ('AD_GEAR',  'PROCESS',  N'ตรวจอุปกรณ์ Walk-in',             N'%',   'H', 100,  0, N'งานที่บันทึกว่าตรวจอุปกรณ์และแจ้งครบ ÷ งานที่บันทึก เป้า 100%', 35),
 ('AD_OSR',   'PROCESS',  N'ติดตาม On-site Report',           N'%',   'H',  95,  0, N'รายงานที่บันทึกว่าติดตามครบ ÷ รายงานที่บันทึก เป้าตั้งแต่ 95%', 36),
 ('AD_TRAIN', 'ACTIVITY', N'การอบรมตาม Road Map',            N'%',   'H', 100,  0, N'หัวข้อที่บันทึกว่าอบรมแล้ว ÷ หัวข้อที่บันทึก เป้า 100%', 37),
 /* กลุ่ม 2 ตามแบบ KPI-PRODUCT 2026 : แยกสินค้า ซ่อม อบรม  เป้าโตอยู่ใน Kpi_SalesTarget แล้ว (สินค้า 20% ซ่อม 10% อบรม 10%) */
 ('RV_PROD',  'RESULT',   N'ยอดสินค้าเทียบเป้า',             N'%',   'H', 100,  0, N'ยอดใบแจ้งหนี้สินค้าของคนนั้นในช่วง ÷ เป้า × 100 เมื่อมีใบสินค้า ถ้ายังไม่มีใบใช้ยอดได้ PO เป้าตั้งจากยอดปีก่อนบวก 20%', 38),
 ('RV_REP',   'RESULT',   N'ยอดซ่อมเทียบเป้า',               N'%',   'H', 100,  0, N'ยอดใบแจ้งหนี้งานซ่อมของคนนั้นในช่วง ÷ เป้า × 100 เมื่อมีใบซ่อม ถ้ายังไม่มีใบใช้ยอดได้ PO เป้าตั้งจากยอดปีก่อนบวก 10%', 39),
 ('RV_TRN',   'RESULT',   N'ยอดอบรมเทียบเป้า',               N'%',   'H', 100,  0, N'ยอดใบแจ้งหนี้งานอบรมของคนนั้นในช่วง ÷ เป้า × 100 เมื่อมีใบอบรม ถ้ายังไม่มีใบใช้ยอดได้ PO เป้าตั้งจากยอดปีก่อนบวก 10%', 40),
 ('RTN_RATE', 'QUALITY',  N'อัตราคืนสินค้า',                 N'%',   'L',   0,  0, N'จำนวนครั้งที่บันทึกคืนสินค้า ÷ จำนวนใบแจ้งหนี้สินค้าของคนนั้น × 100 เป้า 0% ยังไม่มีใบสินค้าจึงยังไม่คิดคะแนน', 41)
  ) v (KpiCode, Category, KpiName, Unit, Direction, DefaultTarget, DefaultWeight, Formula, SortNo))
MERGE dbo.Kpi_Definition AS d
USING src ON d.KpiCode = src.KpiCode
WHEN MATCHED THEN UPDATE SET Category = src.Category, KpiName = src.KpiName, Unit = src.Unit, Direction = src.Direction,
     DefaultTarget = src.DefaultTarget, DefaultWeight = src.DefaultWeight, Formula = src.Formula, SortNo = src.SortNo
WHEN NOT MATCHED THEN INSERT (KpiCode, Category, KpiName, Unit, Direction, DefaultTarget, DefaultWeight, Formula, SortNo)
     VALUES (src.KpiCode, src.Category, src.KpiName, src.Unit, src.Direction, src.DefaultTarget, src.DefaultWeight, src.Formula, src.SortNo);
GO

/* ---------------------------------------------------------------------
   1.1 ข้อมูลคุณภาพที่ฐานเดิมยังไม่มี (ISO/IEC 17025)
   --------------------------------------------------------------------- */
/* (ก) แบบสอบถามความพึงพอใจ : ส่งหลังส่งคืนเครื่อง/ออก Cert หรือปีละครั้ง  1 แถว = 1 แบบสอบถามที่ตอบกลับ */
IF OBJECT_ID('dbo.Kpi_CsatSurvey') IS NULL
BEGIN
CREATE TABLE dbo.Kpi_CsatSurvey (
    SurveyID     INT IDENTITY(1,1) PRIMARY KEY,
    SurveyDate   DATE          NOT NULL,
    CustomerID   NVARCHAR(20)  NOT NULL,
    SaleName     NVARCHAR(100) NULL,               -- ว่าง = ใช้ผู้ดูแลลูกค้า ณ วันที่ตอบ
    QNNo         NVARCHAR(30)  NULL,
    ReceiveNo    NVARCHAR(30)  NULL,               -- RN ของงานที่ถามความเห็น
    Channel      VARCHAR(10)   NOT NULL DEFAULT 'EMAIL' CHECK (Channel IN ('EMAIL','PHONE','PAPER','QR','VISIT')),
    ScoreOverall TINYINT       NOT NULL CHECK (ScoreOverall BETWEEN 1 AND 5),   -- ความพึงพอใจโดยรวม
    ScoreSales   TINYINT       NULL CHECK (ScoreSales BETWEEN 1 AND 5),         -- การบริการของเจ้าหน้าที่ขาย
    ScoreNPS     TINYINT       NULL CHECK (ScoreNPS BETWEEN 0 AND 10),          -- จะแนะนำต่อไหม
    Comment      NVARCHAR(1000) NULL,
    ComplaintID  INT NULL,                         -- ถ้าความเห็นกลายเป็นข้อร้องเรียน
    CreatedBy    NVARCHAR(100) NULL,
    CreatedAt    DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME()
);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Kpi_CsatSurvey' AND object_id = OBJECT_ID(N'dbo.Kpi_CsatSurvey'))
CREATE INDEX IX_Kpi_CsatSurvey ON dbo.Kpi_CsatSurvey(SurveyDate) INCLUDE (CustomerID, SaleName, ScoreOverall, ScoreSales, ScoreNPS);
END;
GO

/* (ข) ข้อร้องเรียน (ISO/IEC 17025 ข้อ 7.9) : ทุกข้อร้องเรียนบันทึกที่นี่ หน่วยงานคุณภาพสรุปสาเหตุ แล้วระบุว่าเกิดจาก Sale หรือไม่ */
IF OBJECT_ID('dbo.Kpi_ComplaintCategory') IS NULL
BEGIN
CREATE TABLE dbo.Kpi_ComplaintCategory (
    CategoryCode  VARCHAR(20)   PRIMARY KEY,
    CategoryText  NVARCHAR(100) NOT NULL,
    IsSalesDefault BIT          NOT NULL DEFAULT 0     -- ค่าเริ่มต้นของ IsSalesCaused (QA แก้ได้)
);
INSERT dbo.Kpi_ComplaintCategory VALUES
 ('WRONG_PRICE', N'เสนอราคาผิด / ราคาไม่ตรงที่ตกลง', 1),
 ('WRONG_SCOPE', N'รับงานนอกขอบข่าย / จุดสอบเทียบไม่ตรงที่ลูกค้าต้องการ', 1),
 ('WRONG_INFO',  N'แจ้งข้อมูลผิด (ระยะเวลา, เงื่อนไข, ชื่อบน Cert)', 1),
 ('NO_RESPONSE', N'ไม่ติดต่อกลับ / ตอบช้า', 1),
 ('LAB_RESULT',  N'ผลสอบเทียบ / ใบรับรอง', 0),
 ('DAMAGE',      N'เครื่องเสียหาย / สูญหาย', 0),
 ('DELIVERY',    N'ส่งคืนล่าช้า', 0),
 ('BILLING',     N'ใบแจ้งหนี้ / การเงิน', 0),
 ('OTHER',       N'อื่น ๆ', 0);
END;
GO
IF OBJECT_ID('dbo.Kpi_Complaint') IS NULL
BEGIN
CREATE TABLE dbo.Kpi_Complaint (
    ComplaintID   INT IDENTITY(1,1) PRIMARY KEY,
    ComplaintNo   NVARCHAR(30)  NULL,              -- เลขตามระบบเอกสารคุณภาพ
    ReceivedDate  DATE          NOT NULL,
    CustomerID    NVARCHAR(20)  NOT NULL,
    QNNo          NVARCHAR(30)  NULL,
    ReceiveNo     NVARCHAR(30)  NULL,
    CategoryCode  VARCHAR(20)   NOT NULL REFERENCES dbo.Kpi_ComplaintCategory(CategoryCode),
    IsSalesCaused BIT           NULL,              -- NULL = ยังสอบสวนไม่เสร็จ (ยังไม่นับ)
    SaleName      NVARCHAR(100) NULL,              -- Sale ที่เกี่ยวข้อง (ว่าง = ใช้ Sale ของ QN แล้วจึงผู้ดูแลลูกค้า)
    Description   NVARCHAR(1000) NOT NULL,
    RootCause     NVARCHAR(1000) NULL,
    Correction    NVARCHAR(1000) NULL,             -- การแก้ไข / ปฏิบัติการแก้ไข (CAR)
    Status        VARCHAR(10)   NOT NULL DEFAULT 'OPEN' CHECK (Status IN ('OPEN','INVEST','CLOSED','REJECTED')),
    ClosedDate    DATE          NULL,
    CreatedBy     NVARCHAR(100) NULL,
    CreatedAt     DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME()
);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Kpi_Complaint' AND object_id = OBJECT_ID(N'dbo.Kpi_Complaint'))
CREATE INDEX IX_Kpi_Complaint ON dbo.Kpi_Complaint(ReceivedDate) INCLUDE (CustomerID, QNNo, IsSalesCaused, SaleName, Status);
END;
GO

/* (ค) ทบทวนคำขอ ข้อเสนอ และสัญญา (ISO/IEC 17025 ข้อ 7.1) : 1 แถว = 1 ครั้งที่ทบทวน QN (ครั้งแรก Attempt = 1)
   ผู้ทบทวน = หัวหน้าแล็บ / QA ก่อนส่ง QN ให้ลูกค้า */
IF OBJECT_ID('dbo.Qt_ContractReview') IS NULL
BEGIN
CREATE TABLE dbo.Qt_ContractReview (
    ReviewID        INT IDENTITY(1,1) PRIMARY KEY,
    QNNo            NVARCHAR(30)  NOT NULL,
    Attempt         TINYINT       NOT NULL DEFAULT 1,
    ReviewDate      DATE          NOT NULL,
    ReviewedBy      NVARCHAR(100) NOT NULL,
    InScope         BIT           NOT NULL,         -- รายการ/ช่วงการวัดอยู่ในขอบข่ายที่ได้รับรอง (หรือระบุชัดว่านอกขอบข่าย)
    PointsComplete  BIT           NOT NULL,         -- ระบุจุดสอบเทียบ / ช่วง / ความไม่แน่นอนครบ
    MethodAgreed    BIT           NOT NULL,         -- วิธีสอบเทียบ / กฎการตัดสิน (decision rule) ตกลงกับลูกค้าแล้ว
    CustomerReqMet  BIT           NOT NULL,         -- ตรงกับคำขอลูกค้า (Cert name, onsite, sticker, ระยะเวลา, Customer Request)
    CapabilityOK    BIT           NOT NULL DEFAULT 1, -- แล็บมีเครื่องมือ/คน/เวลาพอ หรือส่งต่อผู้รับเหมาช่วงแจ้งลูกค้าแล้ว
    Result          AS CAST(CASE WHEN InScope = 1 AND PointsComplete = 1 AND MethodAgreed = 1 AND CustomerReqMet = 1 AND CapabilityOK = 1
                                 THEN 'PASS' ELSE 'REVISE' END AS VARCHAR(6)) PERSISTED,
    Note            NVARCHAR(500) NULL,
    CreatedAt       DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT UQ_Qt_ContractReview UNIQUE (QNNo, Attempt)
);
END;
GO
CREATE OR ALTER PROCEDURE dbo.sp_Qt_SaveContractReview
    @QNNo NVARCHAR(30), @ReviewedBy NVARCHAR(100), @InScope BIT, @PointsComplete BIT, @MethodAgreed BIT,
    @CustomerReqMet BIT, @CapabilityOK BIT = 1, @Note NVARCHAR(500) = NULL, @ReviewDate DATE = NULL
AS
BEGIN
    SET NOCOUNT ON;
    INSERT dbo.Qt_ContractReview (QNNo, Attempt, ReviewDate, ReviewedBy, InScope, PointsComplete, MethodAgreed, CustomerReqMet, CapabilityOK, Note)
    SELECT @QNNo, ISNULL(MAX(Attempt), 0) + 1, ISNULL(@ReviewDate, CAST(GETDATE() AS DATE)), @ReviewedBy,
           @InScope, @PointsComplete, @MethodAgreed, @CustomerReqMet, @CapabilityOK, @Note
    FROM dbo.Qt_ContractReview WHERE QNNo = @QNNo;
    SELECT TOP 1 * FROM dbo.Qt_ContractReview WHERE QNNo = @QNNo ORDER BY Attempt DESC;
END;
GO

/* ---------------------------------------------------------------------
   2) เป้า / น้ำหนักรายคน (override)  SaleName = N'*' ใช้กับทุกคนในปีนั้น
   --------------------------------------------------------------------- */
IF OBJECT_ID('dbo.Kpi_Target') IS NULL
CREATE TABLE dbo.Kpi_Target (
    KpiYear     SMALLINT      NOT NULL,
    SaleName    NVARCHAR(100) NOT NULL,
    KpiCode     VARCHAR(20)   NOT NULL REFERENCES dbo.Kpi_Definition(KpiCode),
    TargetValue DECIMAL(18,2) NULL,
    Weight      DECIMAL(5,2)  NULL,
    UpdatedBy   NVARCHAR(100) NULL,
    UpdatedAt   DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT PK_Kpi_Target PRIMARY KEY (KpiYear, SaleName, KpiCode)
);
GO

/* ---------------------------------------------------------------------
   3) เป้ายอดขายรายเดือน แยกธุรกิจ (BizNo = CL_SalesSubject.SortNo : 1 Cal, 2 Repair, 3 Training, 4 Product)
   --------------------------------------------------------------------- */
IF OBJECT_ID('dbo.Kpi_SalesTarget') IS NULL
CREATE TABLE dbo.Kpi_SalesTarget (
    KpiYear     SMALLINT      NOT NULL,
    KpiMonth    TINYINT       NOT NULL CHECK (KpiMonth BETWEEN 1 AND 12),
    SaleName    NVARCHAR(100) NOT NULL,
    BizNo       TINYINT       NOT NULL,
    BaseAmount  DECIMAL(18,2) NOT NULL DEFAULT 0,      -- ยอดเดือนเดียวกันของปีก่อน
    GrowthPct   DECIMAL(5,2)  NOT NULL DEFAULT 0,
    TargetAmount DECIMAL(18,2) NOT NULL,               -- แก้ไขเองได้หลังสร้าง
    UpdatedBy   NVARCHAR(100) NULL,
    UpdatedAt   DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT PK_Kpi_SalesTarget PRIMARY KEY (KpiYear, KpiMonth, SaleName, BizNo)
);
GO

/* ---------------------------------------------------------------------
   3.1 ชุด KPI ของแต่ละกลุ่มเซลล์  น้ำหนักรวมของแต่ละกลุ่ม = 100  (น้ำหนัก 0 = แสดงผล/ติดตามอย่างเดียว)
       TargetValue NULL = ใช้ Kpi_Definition.DefaultTarget  ลำดับเป้า : Kpi_Target รายคน -> Kpi_Target '*' -> ตารางนี้ -> ค่าเริ่มต้น
   --------------------------------------------------------------------- */
IF OBJECT_ID('dbo.Kpi_GroupKpi') IS NULL
CREATE TABLE dbo.Kpi_GroupKpi (
    GroupCode   CHAR(2)       NOT NULL,             -- REFERENCES Kpi_SalesGroup (สร้างในส่วนที่ 7)
    KpiCode     VARCHAR(20)   NOT NULL REFERENCES dbo.Kpi_Definition(KpiCode),
    Weight      DECIMAL(5,2)  NOT NULL,
    TargetValue DECIMAL(18,2) NULL,
    CONSTRAINT PK_Kpi_GroupKpi PRIMARY KEY (GroupCode, KpiCode)
);
GO
/* ค่าตั้งต้น : เพิ่มเฉพาะแถวที่ยังไม่มี (แก้น้ำหนักในตารางแล้วรันไฟล์ซ้ำได้ ไม่ทับ) */
INSERT dbo.Kpi_GroupKpi (GroupCode, KpiCode, Weight)
SELECT v.GroupCode, v.KpiCode, v.Weight FROM (VALUES
 ('G1','RV_ACH',30),('G1','WIN_RATE',5),('G1','NEW_CUST',10),('G1','RECALL',15),('G1','RETAIN',10),('G1','CSAT',5),
 ('G1','DAYS_PO',5),('G1','FOLLOWUP',5),('G1','DATA_OK',5),('G1','COMPLAINT',5),('G1','REVIEW_OK',5),
 ('G1','XREFER',0),('G1','GP_PCT',0),('G1','PIPE_COVER',0),('G1','AGING30',0),('G1','NPS',0),('G1','RESP_DAY',0),('G1','ACTIVITY',0),('G1','COLLECT',0),
 ('G2','RV_PROD',36),('G2','RV_REP',18),('G2','RV_TRN',18),('G2','CSAT',7),('G2','REVIEW_OK',7),('G2','COMPLAINT',7),
 ('G2','RTN_RATE',4),('G2','AD_TRAIN',3),
 ('G2','RV_ACH',0),('G2','GP_PCT',0),('G2','WIN_RATE',0),('G2','REPAIR_WIN',0),('G2','XSELL',0),('G2','REORDER',0),
 ('G2','SEAT_FILL',0),
 ('G2','NEW_CUST',0),('G2','PIPE_COVER',0),('G2','AGING30',0),('G2','FOLLOWUP',0),('G2','DATA_OK',0),('G2','NPS',0),('G2','ACTIVITY',0),('G2','COLLECT',0)
) v (GroupCode, KpiCode, Weight)
WHERE NOT EXISTS (SELECT 1 FROM dbo.Kpi_GroupKpi g WHERE g.GroupCode = v.GroupCode AND g.KpiCode = v.KpiCode);
/* เป้ากำไร : กลุ่ม 1 (งานสอบเทียบ) 30% ตาม Quotation Calibration  กลุ่ม 2 ใช้ค่าเริ่มต้น 25% */
UPDATE dbo.Kpi_GroupKpi SET TargetValue = 30 WHERE GroupCode = 'G1' AND KpiCode = 'GP_PCT' AND TargetValue IS NULL;
/* กลุ่ม 2 ตาม KPI-PRODUCT 2026 : สินค้า 36 ซ่อม 18 อบรม 18 ที่เหลือเป็นคุณภาพและการอบรม รวม 100 */
UPDATE g SET Weight = v.Weight
FROM dbo.Kpi_GroupKpi g
JOIN (VALUES
 ('RV_ACH',0),('GP_PCT',0),('WIN_RATE',0),('REPAIR_WIN',0),('XSELL',0),('REORDER',0),('SEAT_FILL',0),
 ('RV_PROD',36),('RV_REP',18),('RV_TRN',18),('CSAT',7),('REVIEW_OK',7),('COMPLAINT',7),('RTN_RATE',4),('AD_TRAIN',3)
) v (KpiCode, Weight) ON g.GroupCode = 'G2' AND g.KpiCode = v.KpiCode;
UPDATE dbo.Kpi_GroupKpi SET TargetValue = 95 WHERE GroupCode = 'G2' AND KpiCode = 'CSAT' AND TargetValue IS NULL;
UPDATE dbo.Kpi_GroupKpi SET TargetValue = 99.80 WHERE GroupCode = 'G2' AND KpiCode = 'REVIEW_OK' AND TargetValue IS NULL;
UPDATE dbo.Kpi_GroupKpi SET TargetValue = 0.20 WHERE GroupCode = 'G2' AND KpiCode = 'COMPLAINT' AND TargetValue IS NULL;
GO
/* Admin : น้ำหนักคิดจากแบบประเมิน (รวม 14) แล้วขยายให้รวม 100  ความถูกต้องของใบใช้ REVIEW_OK เป้า 99% ตามเกณฑ์ผิดไม่เกิน 1% */
IF OBJECT_ID('dbo.Kpi_SalesGroup') IS NOT NULL
AND NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesGroup WHERE GroupCode = 'AD')
    INSERT dbo.Kpi_SalesGroup (GroupCode, GroupName, BizList) VALUES ('AD', N'Admin ฝ่ายขาย', '');
INSERT dbo.Kpi_GroupKpi (GroupCode, KpiCode, Weight, TargetValue)
SELECT v.GroupCode, v.KpiCode, v.Weight, v.TargetValue FROM (VALUES
 ('AD','AD_ORDER',29, 20),('AD','AD_WALK',7, 100),('AD','AD_MEET',11, 100),('AD','AD_INFO',7, 100),
 ('AD','REVIEW_OK',11, 99),('AD','AD_CERT',7, 1),('AD','AD_GEAR',14, 100),('AD','AD_OSR',7, 95),('AD','AD_TRAIN',7, 100)
) v (GroupCode, KpiCode, Weight, TargetValue)
WHERE NOT EXISTS (SELECT 1 FROM dbo.Kpi_GroupKpi g WHERE g.GroupCode = v.GroupCode AND g.KpiCode = v.KpiCode);
GO
/* Admin กลุ่ม 2 : Ms. Kanyarat Wiangsmoot จาก KPI SALES ADMIN 2026 ชีต Admin Mind  น้ำหนักรวม 14 ขยายเป็น 100 */
IF OBJECT_ID('dbo.Kpi_SalesGroup') IS NOT NULL
AND NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesGroup WHERE GroupCode = 'A2')
    INSERT dbo.Kpi_SalesGroup (GroupCode, GroupName, BizList) VALUES ('A2', N'Admin กลุ่ม 2', '');
INSERT dbo.Kpi_GroupKpi (GroupCode, KpiCode, Weight, TargetValue)
SELECT v.GroupCode, v.KpiCode, v.Weight, v.TargetValue FROM (VALUES
 ('A2','AD_ORDER',28, 20),('A2','AD_WALK',11, 100),('A2','AD_MEET',11, 100),('A2','AD_INFO',7, 100),
 ('A2','REVIEW_OK',7, 99.90),('A2','AD_CERT',7, 1),('A2','AD_GEAR',14, 100),('A2','AD_OSR',11, 95),('A2','AD_TRAIN',4, 100)
) v (GroupCode, KpiCode, Weight, TargetValue)
WHERE NOT EXISTS (SELECT 1 FROM dbo.Kpi_GroupKpi g WHERE g.GroupCode = v.GroupCode AND g.KpiCode = v.KpiCode);
GO

/* =====================================================================
   7) เซลล์ กลุ่มเซลล์ และผู้ดูแลลูกค้า
      กลุ่ม 1 (G1) ขายงานสอบเทียบ · กลุ่ม 2 (G2) ขายงานซ่อม อบรม และสินค้า
   ===================================================================== */
/* QN ที่มีหลายธุรกิจในใบเดียว (เช่น สอบเทียบ + ซ่อม) ใส่สัดส่วนยอดแยกธุรกิจได้ ไม่ใส่ = ใช้ Subject ของใบ */
IF OBJECT_ID('dbo.Kpi_QuotationBizSplit') IS NULL
CREATE TABLE dbo.Kpi_QuotationBizSplit (
    QNNo    NVARCHAR(30)  NOT NULL,
    BizNo   TINYINT       NOT NULL,              -- 1 Cal, 2 Repair, 3 Training, 4 Product (CL_SalesSubject.SortNo)
    Amount  DECIMAL(18,2) NOT NULL,              -- ยอดของธุรกิจนี้ในใบ (ใช้เป็นสัดส่วน)
    CONSTRAINT PK_Kpi_QuotationBizSplit PRIMARY KEY (QNNo, BizNo)
);
GO
/* เครดิตการขายข้ามธุรกิจ : Sale กลุ่ม 1 ที่แนะนำงานซ่อม/อบรม/สินค้าให้กลุ่ม 2 (อบรมมี Tr_Registration.ReferSaleName อยู่แล้ว) */
IF COL_LENGTH('dbo.Qt_Quotation','ReferSaleName') IS NULL
    ALTER TABLE dbo.Qt_Quotation ADD ReferSaleName NVARCHAR(100) NULL;
GO

/* ---------- 7.1 ทะเบียนเซลล์ / ชื่อแฝง / กลุ่ม ---------- */
IF OBJECT_ID('dbo.Kpi_SalesGroup') IS NULL
BEGIN
CREATE TABLE dbo.Kpi_SalesGroup (
    GroupCode  CHAR(2)       NOT NULL PRIMARY KEY,
    GroupName  NVARCHAR(100) NOT NULL,
    BizList    VARCHAR(20)   NOT NULL             -- ธุรกิจที่ขาย (BizNo)
);
INSERT dbo.Kpi_SalesGroup VALUES ('G1', N'เซลล์กลุ่ม 1 : งานสอบเทียบ', '1'), ('G2', N'เซลล์กลุ่ม 2 : งานซ่อม อบรม สินค้า', '2,3,4');
END;
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesGroup WHERE GroupCode = 'AD')
    INSERT dbo.Kpi_SalesGroup (GroupCode, GroupName, BizList) VALUES ('AD', N'Admin ฝ่ายขาย', '');
IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesGroup WHERE GroupCode = 'A2')
    INSERT dbo.Kpi_SalesGroup (GroupCode, GroupName, BizList) VALUES ('A2', N'Admin กลุ่ม 2', '');
GO
IF OBJECT_ID('dbo.FK_Kpi_GroupKpi_Group') IS NULL
    ALTER TABLE dbo.Kpi_GroupKpi ADD CONSTRAINT FK_Kpi_GroupKpi_Group FOREIGN KEY (GroupCode) REFERENCES dbo.Kpi_SalesGroup(GroupCode);
GO
/* ชื่อมาตรฐานของเซลล์ 1 คน = 1 แถว  SaleID = รหัสใน Cus_* , TechId = Technical.TechId ใน CalLAB */
IF OBJECT_ID('dbo.Kpi_SalesPerson') IS NULL
CREATE TABLE dbo.Kpi_SalesPerson (
    SaleName  NVARCHAR(100) NOT NULL PRIMARY KEY,   -- ชื่อที่ใช้ในรายงาน
    SaleID    INT           NULL,
    TechId    NVARCHAR(5)   NULL,
    Email     NVARCHAR(200) NULL,
    IsActive  BIT           NOT NULL DEFAULT 1
);
GO
/* v5 : ทะเบียนเซลล์ที่เดียว  เบอร์มือถือ/อีเมลที่พิมพ์ในใบเสนอราคาเก็บที่นี่ (Qt_SaleProfile เป็นสำเนาให้หน้าพิมพ์เดิม) */
IF COL_LENGTH('dbo.Kpi_SalesPerson','MobileNo') IS NULL
    ALTER TABLE dbo.Kpi_SalesPerson ADD MobileNo NVARCHAR(30) NULL, Position NVARCHAR(80) NULL, UpdatedAt DATETIME2(0) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Kpi_SalesPerson_SaleID')
    CREATE UNIQUE INDEX UX_Kpi_SalesPerson_SaleID ON dbo.Kpi_SalesPerson(SaleID) WHERE SaleID IS NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Kpi_SalesPerson_TechId')
    CREATE UNIQUE INDEX UX_Kpi_SalesPerson_TechId ON dbo.Kpi_SalesPerson(TechId) WHERE TechId IS NOT NULL;
GO
/* ย้ายข้อมูลจาก Kpi_SaleMap (v3) มาไว้ใน Kpi_SalesPerson  (Kpi_SaleMap ไม่ใช้แล้ว ลบเองได้หลังตรวจ) */
IF OBJECT_ID('dbo.Kpi_SaleMap') IS NOT NULL
    EXEC (N'INSERT dbo.Kpi_SalesPerson (SaleName, SaleID)
            SELECT m.SaleName, m.SaleID FROM dbo.Kpi_SaleMap m
            WHERE NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson p WHERE p.SaleName = m.SaleName OR p.SaleID = m.SaleID);');
GO
/* ชื่อที่พิมพ์ต่างกันในเอกสาร เช่น 'Mr.Jenrop Meksoongnern' -> 'Mr. Jenrop Meksoongnern' */
IF OBJECT_ID('dbo.Kpi_SaleAlias') IS NULL
CREATE TABLE dbo.Kpi_SaleAlias (
    AliasName NVARCHAR(200) NOT NULL PRIMARY KEY,
    SaleName  NVARCHAR(100) NOT NULL REFERENCES dbo.Kpi_SalesPerson(SaleName)
);
GO
/* กลุ่มของเซลล์ตามช่วงเวลา (ย้ายกลุ่มได้ ValidTo NULL = ปัจจุบัน) */
IF OBJECT_ID('dbo.Kpi_SalesPersonGroup') IS NULL
CREATE TABLE dbo.Kpi_SalesPersonGroup (
    SaleName  NVARCHAR(100) NOT NULL REFERENCES dbo.Kpi_SalesPerson(SaleName),
    GroupCode CHAR(2)       NOT NULL REFERENCES dbo.Kpi_SalesGroup(GroupCode),
    ValidFrom DATE          NOT NULL,
    ValidTo   DATE          NULL,
    CONSTRAINT PK_Kpi_SalesPersonGroup PRIMARY KEY (SaleName, ValidFrom)
);
GO
/* ตั้งต้น : เซลล์กลุ่ม 2 = sales A, sales B (แก้เป็นชื่อจริงตามระบบ) คนอื่นเป็นกลุ่ม 1 ผ่าน sp_Kpi_SyncSalesPerson */
/* เฉพาะติดตั้งครั้งแรก (ยังไม่มีเซลล์เลย) : รันซ้ำหลังเปลี่ยนชื่อเป็นชื่อจริงแล้ว ต้องไม่ใส่ชื่อตั้งต้นกลับมา */
IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson)
BEGIN
    INSERT dbo.Kpi_SalesPerson (SaleName) VALUES (N'sales A'), (N'sales B');
    INSERT dbo.Kpi_SalesPersonGroup (SaleName, GroupCode, ValidFrom) VALUES (N'sales A', 'G2', '2000-01-01'), (N'sales B', 'G2', '2000-01-01');
END;
GO

/* แปลงชื่อในเอกสารเป็นชื่อมาตรฐาน : ตัดคนที่สองหลังจุลภาคออก (เครดิตคนแรก), จัดช่องว่างหลัง Mr./Ms. แล้วเทียบชื่อแฝง */
CREATE OR ALTER FUNCTION dbo.fn_Kpi_CleanSale (@Raw NVARCHAR(200))
RETURNS TABLE AS RETURN
SELECT SaleName = COALESCE(a1.SaleName, a2.SaleName, a3.SaleName, p.SaleName, NULLIF(x.Norm, N''), N'(ไม่ระบุ)')
FROM (SELECT First = LTRIM(RTRIM(CASE WHEN CHARINDEX(N',', ISNULL(@Raw, N'')) > 0 THEN LEFT(@Raw, CHARINDEX(N',', @Raw) - 1) ELSE ISNULL(@Raw, N'') END))) f
CROSS APPLY (SELECT Norm = LTRIM(RTRIM(REPLACE(REPLACE(REPLACE(f.First, N'.', N'. '), N'  ', N' '), N'  ', N' ')))) x
LEFT JOIN dbo.Kpi_SaleAlias   a1 ON a1.AliasName = LTRIM(RTRIM(@Raw))
LEFT JOIN dbo.Kpi_SaleAlias   a2 ON a2.AliasName = f.First
LEFT JOIN dbo.Kpi_SaleAlias   a3 ON a3.AliasName = x.Norm
LEFT JOIN dbo.Kpi_SalesPerson p  ON p.SaleName  = x.Norm;
GO
/* กลุ่มของเซลล์ ณ วันที่ (ไม่พบ = ให้ผู้เรียกใช้ 'G1') */
CREATE OR ALTER FUNCTION dbo.fn_Kpi_SaleGroupAt (@SaleName NVARCHAR(100), @At DATE)
RETURNS TABLE AS RETURN
SELECT TOP 1 g.GroupCode
FROM dbo.Kpi_SalesPersonGroup g
WHERE g.SaleName = @SaleName AND g.ValidFrom <= @At AND (g.ValidTo IS NULL OR g.ValidTo >= @At)
ORDER BY g.ValidFrom DESC;
GO
/* ย้ายกลุ่มมีผลตั้งแต่วันที่กำหนด แถวเดิมปิดวันก่อนหน้า คะแนนก่อนวันนั้นยังใช้กลุ่มเดิม */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_MoveSaleGroup
    @SaleName  NVARCHAR(100),
    @GroupCode CHAR(2),
    @From      DATE
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson WHERE SaleName = @SaleName AND IsActive = 1)
        THROW 50120, N'ไม่พบชื่อนี้ในทะเบียนเซลล์', 1;
    IF @GroupCode NOT IN ('G1', 'G2', 'AD', 'A2')
        THROW 50121, N'กลุ่มไม่ถูกต้อง', 1;
    IF @From IS NULL OR @From < '2000-01-01'
        THROW 50122, N'ระบุวันที่มีผล', 1;
    IF EXISTS (SELECT 1 FROM dbo.Kpi_SalesPersonGroup WHERE SaleName = @SaleName AND ValidFrom > @From)
        THROW 50123, N'มีกลุ่มที่มีผลหลังวันนี้แล้ว', 1;

    DECLARE @cur CHAR(2), @curFrom DATE;
    SELECT TOP (1) @cur = GroupCode, @curFrom = ValidFrom
    FROM dbo.Kpi_SalesPersonGroup
    WHERE SaleName = @SaleName AND ValidFrom <= @From AND (ValidTo IS NULL OR ValidTo >= @From)
    ORDER BY ValidFrom DESC;
    IF @cur = @GroupCode
        THROW 50124, N'ชื่อนี้อยู่กลุ่มนี้อยู่แล้ว', 1;

    BEGIN TRAN;
    IF @curFrom = @From
        UPDATE dbo.Kpi_SalesPersonGroup SET GroupCode = @GroupCode
        WHERE SaleName = @SaleName AND ValidFrom = @From;
    ELSE BEGIN
        IF @curFrom IS NOT NULL
            UPDATE dbo.Kpi_SalesPersonGroup SET ValidTo = DATEADD(DAY, -1, @From)
            WHERE SaleName = @SaleName AND ValidFrom = @curFrom AND (ValidTo IS NULL OR ValidTo >= @From);
        INSERT dbo.Kpi_SalesPersonGroup (SaleName, GroupCode, ValidFrom)
        VALUES (@SaleName, @GroupCode, @From);
    END
    COMMIT;
END;
GO

/* ---------- 7.2 ใบเสนอราคาสำหรับ KPI : ชื่อเซลล์มาตรฐาน + ธุรกิจ + กลุ่มของธุรกิจ ---------- */
CREATE OR ALTER VIEW dbo.v_Kpi_Quotation
AS
SELECT l.*,
       QNSale    = cs.SaleName,
       BizNo     = ISNULL(s.SortNo, 1),
       BizGroup  = CAST(CASE WHEN ISNULL(s.SortNo, 1) = 1 THEN 'G1' ELSE 'G2' END AS CHAR(2)),
       ReferSale = rs.SaleName
FROM dbo.v_Qt_SalesQuotation l
LEFT JOIN dbo.CL_SalesSubject s ON s.Subject = l.Subject
LEFT JOIN dbo.Qt_Quotation    q ON q.QNNo = l.QNNo
CROSS APPLY dbo.fn_Kpi_CleanSale(l.ControlBy) cs
OUTER APPLY (SELECT c.SaleName FROM dbo.fn_Kpi_CleanSale(q.ReferSaleName) c WHERE NULLIF(q.ReferSaleName, N'') IS NOT NULL) rs;
GO

/* ทะเบียนเซลล์ที่เดียว : รวม 3 แหล่งให้ตรงกัน (รันซ้ำได้ อยู่ใน sp_Kpi_Nightly)
   1) CalLAB Technical : พนักงานที่เป็น Sale ของลูกค้า (Customer.TechId) หรือของใบเสนอราคา (Quotation.CommercialID)
      ชื่อ = TechName (ชื่อเดียวกับ ControlBy ที่ CalLAB_Bridge ใส่ในใบเสนอราคา)  เติม TechId, อีเมล, ตำแหน่ง, สถานะ
   2) ชื่อที่พบในใบเสนอราคาและ Recall ที่ยังไม่มีในทะเบียน
   3) SaleID (INT ที่ Cus_* ใช้) = TechId ถ้าเป็นตัวเลข ไม่งั้นออกเลขใหม่ตั้งแต่ 9001
   4) Cus_Party.SaleID ที่ยังว่าง เติมจาก Cus_Party.SaleTechID (CalLAB_Bridge_Part2)
   5) Qt_SaleProfile : เติมเบอร์/อีเมลกลับมาที่ทะเบียนถ้ายังว่าง แล้วเขียนสำเนาจากทะเบียน (ทุกชื่อและชื่อแฝง) ให้หน้าพิมพ์ใบเสนอราคา
   6) คนที่ยังไม่มีกลุ่ม เข้ากลุ่ม 1 */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_SyncSalesPerson
AS
BEGIN
    SET NOCOUNT ON;
    /* 1) CalLAB Technical */
    IF OBJECT_ID('dbo.Technical') IS NOT NULL AND OBJECT_ID('dbo.Customer') IS NOT NULL AND OBJECT_ID('dbo.Quotation') IS NOT NULL
        EXEC sp_executesql N'
        SELECT t.TechId, c.SaleName, Email = NULLIF(LTRIM(RTRIM(t.EmailAddress)), N''''), Phone = NULLIF(LTRIM(RTRIM(t.Phone)), N''''),
               t.Position, IsActive = t.TechStatus
        INTO #tech
        FROM dbo.Technical t
        CROSS APPLY dbo.fn_Kpi_CleanSale(t.TechName) c
        WHERE c.SaleName <> N''(ไม่ระบุ)''
          AND (EXISTS (SELECT 1 FROM dbo.Customer x WHERE x.TechId = t.TechId) OR EXISTS (SELECT 1 FROM dbo.Quotation x WHERE x.CommercialID = t.TechId));
        /* คนที่มีชื่อแล้วแต่ยังไม่มี TechId */
        UPDATE p SET TechId = t.TechId, Email = ISNULL(p.Email, t.Email), MobileNo = ISNULL(p.MobileNo, t.Phone),
                     Position = t.Position, IsActive = t.IsActive, UpdatedAt = SYSDATETIME()
        FROM dbo.Kpi_SalesPerson p JOIN #tech t ON t.SaleName = p.SaleName
        WHERE (p.TechId IS NULL OR p.TechId = t.TechId)
          AND NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson o WHERE o.TechId = t.TechId AND o.SaleName <> p.SaleName);
        /* คนที่มี TechId แล้ว : อัปเดตสถานะ/ตำแหน่ง */
        UPDATE p SET Position = t.Position, IsActive = t.IsActive, Email = ISNULL(p.Email, t.Email), UpdatedAt = SYSDATETIME()
        FROM dbo.Kpi_SalesPerson p JOIN #tech t ON t.TechId = p.TechId;
        /* คนใหม่ */
        INSERT dbo.Kpi_SalesPerson (SaleName, TechId, Email, MobileNo, Position, IsActive, UpdatedAt)
        SELECT t.SaleName, t.TechId, t.Email, t.Phone, t.Position, t.IsActive, SYSDATETIME()
        FROM #tech t
        WHERE NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson p WHERE p.SaleName = t.SaleName OR p.TechId = t.TechId)
          AND t.SaleName NOT IN (SELECT SaleName FROM #tech GROUP BY SaleName HAVING COUNT(*) > 1);';

    /* 2) ชื่อในใบเสนอราคา / Recall */
    INSERT dbo.Kpi_SalesPerson (SaleName, UpdatedAt)
    SELECT DISTINCT c.SaleName, SYSDATETIME()
    FROM (SELECT ControlBy AS Raw FROM dbo.Qt_Quotation UNION SELECT SaleName FROM dbo.Rc_Equipment) r
    CROSS APPLY dbo.fn_Kpi_CleanSale(r.Raw) c
    WHERE c.SaleName <> N'(ไม่ระบุ)' AND NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson p WHERE p.SaleName = c.SaleName);

    /* 3) SaleID */
    UPDATE p SET SaleID = TRY_CAST(p.TechId AS INT)
    FROM dbo.Kpi_SalesPerson p
    WHERE p.SaleID IS NULL AND TRY_CAST(p.TechId AS INT) IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson o WHERE o.SaleID = TRY_CAST(p.TechId AS INT));
    ;WITH n AS (SELECT SaleName, rn = ROW_NUMBER() OVER (ORDER BY SaleName) FROM dbo.Kpi_SalesPerson
                WHERE SaleID IS NULL AND SaleName NOT IN (N'sales A', N'sales B'))
    UPDATE p SET SaleID = (SELECT ISNULL(MAX(CASE WHEN SaleID >= 9000 THEN SaleID END), 9000) FROM dbo.Kpi_SalesPerson) + n.rn
    FROM dbo.Kpi_SalesPerson p JOIN n ON n.SaleName = p.SaleName;

    /* 4) Cus_Party.SaleID จาก SaleTechID */
    IF COL_LENGTH('dbo.Cus_Party','SaleTechID') IS NOT NULL
        EXEC sp_executesql N'
        UPDATE c SET SaleID = p.SaleID
        FROM dbo.Cus_Party c JOIN dbo.Kpi_SalesPerson p ON p.TechId = c.SaleTechID
        WHERE c.SaleID IS NULL AND p.SaleID IS NOT NULL;';

    /* 5) Qt_SaleProfile */
    IF OBJECT_ID('dbo.Qt_SaleProfile') IS NOT NULL
        EXEC sp_executesql N'
        UPDATE p SET MobileNo = ISNULL(p.MobileNo, q.MobileNo), Email = ISNULL(p.Email, q.Email)
        FROM dbo.Kpi_SalesPerson p
        JOIN dbo.Qt_SaleProfile q ON q.SaleName = p.SaleName
                                  OR q.SaleName IN (SELECT a.AliasName FROM dbo.Kpi_SaleAlias a WHERE a.SaleName = p.SaleName)
        WHERE (p.MobileNo IS NULL AND q.MobileNo IS NOT NULL) OR (p.Email IS NULL AND q.Email IS NOT NULL);
        ;WITH src AS (
            SELECT SaleName, MobileNo, Email FROM dbo.Kpi_SalesPerson WHERE MobileNo IS NOT NULL OR Email IS NOT NULL
            UNION
            SELECT a.AliasName, p.MobileNo, p.Email FROM dbo.Kpi_SaleAlias a JOIN dbo.Kpi_SalesPerson p ON p.SaleName = a.SaleName
            WHERE (p.MobileNo IS NOT NULL OR p.Email IS NOT NULL) AND LEN(a.AliasName) <= 100)
        MERGE dbo.Qt_SaleProfile AS t
        USING src ON t.SaleName = src.SaleName
        WHEN MATCHED AND (ISNULL(t.MobileNo, N'''') <> ISNULL(src.MobileNo, N'''') OR ISNULL(t.Email, N'''') <> ISNULL(src.Email, N''''))
             THEN UPDATE SET MobileNo = src.MobileNo, Email = src.Email
        WHEN NOT MATCHED THEN INSERT (SaleName, MobileNo, Email) VALUES (src.SaleName, src.MobileNo, src.Email);';

    /* 6) กลุ่ม */
    INSERT dbo.Kpi_SalesPersonGroup (SaleName, GroupCode, ValidFrom)
    SELECT p.SaleName, 'G1', '2000-01-01' FROM dbo.Kpi_SalesPerson p
    WHERE NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPersonGroup g WHERE g.SaleName = p.SaleName);
END;
GO
/* แบบประเมิน FORM 491 ชีต Admin คือ Ms. Laorrat Changtongkorn  ไม่นับรวมในสกอร์การ์ดเซลล์กลุ่ม 1 ตั้งแต่ปี 2025 */
IF OBJECT_ID('dbo.Kpi_SalesPersonGroup') IS NOT NULL
AND EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson WHERE SaleName = N'Ms. Laorrat Changtongkorn')
BEGIN
    UPDATE dbo.Kpi_SalesPersonGroup
    SET ValidTo = '2024-12-31'
    WHERE SaleName = N'Ms. Laorrat Changtongkorn' AND GroupCode = 'G1' AND ValidTo IS NULL AND ValidFrom < '2025-01-01';
    IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPersonGroup WHERE SaleName = N'Ms. Laorrat Changtongkorn' AND ValidFrom = '2025-01-01')
        INSERT dbo.Kpi_SalesPersonGroup (SaleName, GroupCode, ValidFrom)
        VALUES (N'Ms. Laorrat Changtongkorn', 'AD', '2025-01-01');
END;
GO
/* KPI-PRODUCT 2026 : Ms. Chanida Wautach และ Mr. Jenrop Meksoongnern เป็นกลุ่ม 2 ตั้งแต่ปี 2026 */
UPDATE dbo.Kpi_SalesPersonGroup
SET ValidTo = '2025-12-31'
WHERE SaleName IN (N'Ms. Chanida Wautach', N'Mr. Jenrop Meksoongnern')
  AND GroupCode = 'G1' AND ValidTo IS NULL AND ValidFrom < '2026-01-01';
INSERT dbo.Kpi_SalesPersonGroup (SaleName, GroupCode, ValidFrom)
SELECT p.SaleName, 'G2', '2026-01-01'
FROM dbo.Kpi_SalesPerson p
WHERE p.SaleName IN (N'Ms. Chanida Wautach', N'Mr. Jenrop Meksoongnern')
  AND NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPersonGroup g WHERE g.SaleName = p.SaleName AND g.ValidFrom = '2026-01-01');
GO
/* Admin กลุ่ม 2 ตามรายชื่อใน KPI SALES ADMIN 2026 : ยังไม่อยู่ในทะเบียนเซลล์เพราะไม่มีใบเสนอราคาในชื่อนี้ */
IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson WHERE SaleName = N'Ms. Kanyarat Wiangsmoot')
    INSERT dbo.Kpi_SalesPerson (SaleName, Position, IsActive, UpdatedAt)
    VALUES (N'Ms. Kanyarat Wiangsmoot', N'Sales & Marketing Admin', 1, SYSDATETIME());
IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPersonGroup WHERE SaleName = N'Ms. Kanyarat Wiangsmoot' AND ValidFrom = '2026-01-01')
    INSERT dbo.Kpi_SalesPersonGroup (SaleName, GroupCode, ValidFrom)
    VALUES (N'Ms. Kanyarat Wiangsmoot', 'A2', '2026-01-01');
GO

/* ---------- 7.3 ผู้ดูแลลูกค้าแยกตามกลุ่ม ----------
   กลุ่ม 1 ใช้ของเดิม (Cus_Party.SaleID + Cus_SaleHist + sp_Cus_TransferSale)
   กลุ่ม 2 เก็บแยกใน Cus_GroupSale / Cus_GroupSaleHist เพื่อไม่กระทบโปรแกรม Customer Master เดิม */
IF COL_LENGTH('dbo.Cus_SaleTransfer','GroupCode') IS NULL
    ALTER TABLE dbo.Cus_SaleTransfer ADD GroupCode CHAR(2) NOT NULL CONSTRAINT DF_Cus_SaleTransfer_Group DEFAULT 'G1';
GO
IF OBJECT_ID('dbo.Cus_GroupSale') IS NULL
CREATE TABLE dbo.Cus_GroupSale (                       -- ผู้ดูแลปัจจุบันของกลุ่ม 2
    PartyID    INT     NOT NULL REFERENCES dbo.Cus_Party(PartyID),
    GroupCode  CHAR(2) NOT NULL REFERENCES dbo.Kpi_SalesGroup(GroupCode),
    SaleID     INT     NOT NULL,
    UpdatedAt  DATETIME2(0) NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT PK_Cus_GroupSale PRIMARY KEY (PartyID, GroupCode)
);
GO
IF OBJECT_ID('dbo.Cus_GroupSaleHist') IS NULL
BEGIN
CREATE TABLE dbo.Cus_GroupSaleHist (
    HistID     INT IDENTITY PRIMARY KEY,
    PartyID    INT     NOT NULL REFERENCES dbo.Cus_Party(PartyID),
    GroupCode  CHAR(2) NOT NULL,
    SaleID     INT     NOT NULL,
    ValidFrom  DATE    NOT NULL,
    ValidTo    DATE    NULL,
    TransferID INT     NULL,
    Note       NVARCHAR(300) NULL
);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Cus_GroupSaleHist' AND object_id = OBJECT_ID(N'dbo.Cus_GroupSaleHist'))
CREATE INDEX IX_Cus_GroupSaleHist ON dbo.Cus_GroupSaleHist(PartyID, GroupCode, ValidFrom);
END;
GO
/* กำหนดผู้ดูแลกลุ่ม 2 ครั้งแรก (ไม่ใช่การโอน) */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_SetGroupSale @PartyID INT, @SaleID INT, @GroupCode CHAR(2) = 'G2'
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @GroupCode = 'G1' THROW 50130, N'กลุ่ม 1 ใช้ Cus_Party.SaleID เดิม', 1;
    IF EXISTS (SELECT 1 FROM dbo.Cus_GroupSale WHERE PartyID = @PartyID AND GroupCode = @GroupCode)
        THROW 50131, N'ลูกค้ามีผู้ดูแลกลุ่มนี้แล้ว ให้ใช้ sp_Cus_TransferSaleGroup', 1;
    BEGIN TRAN;
    INSERT dbo.Cus_GroupSale (PartyID, GroupCode, SaleID) VALUES (@PartyID, @GroupCode, @SaleID);
    INSERT dbo.Cus_GroupSaleHist (PartyID, GroupCode, SaleID, ValidFrom, Note) VALUES (@PartyID, @GroupCode, @SaleID, '2000-01-01', N'กำหนดครั้งแรก');
    COMMIT;
END;
GO
/* โอนลูกค้าตามกลุ่ม : G1 เรียก sp_Cus_TransferSale เดิม, G2 โอนในตารางกลุ่ม แล้วย้ายเป้าเดือนที่เหลือทุกครั้ง */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_TransferSaleGroup
    @GroupCode CHAR(2), @FromSaleID INT, @ToSaleID INT, @PartyIDs NVARCHAR(MAX) = NULL,
    @EffectiveDate DATE = NULL, @ReasonCode VARCHAR(10) = 'OTHER', @Note NVARCHAR(300) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @EffectiveDate = ISNULL(@EffectiveDate, CAST(GETDATE() AS DATE));
    DECLARE @tid INT;
    IF @GroupCode = 'G1'
    BEGIN
        CREATE TABLE #r (TransferID INT, PartyCount INT);
        INSERT #r EXEC dbo.sp_Cus_TransferSale @FromSaleID = @FromSaleID, @ToSaleID = @ToSaleID, @PartyIDs = @PartyIDs,
                                               @EffectiveDate = @EffectiveDate, @ReasonCode = @ReasonCode, @Note = @Note;
        SELECT @tid = TransferID FROM #r;
        UPDATE dbo.Cus_SaleTransfer SET GroupCode = 'G1' WHERE TransferID = @tid;
    END
    ELSE
    BEGIN
        DECLARE @ids TABLE (PartyID INT PRIMARY KEY);
        INSERT @ids SELECT g.PartyID FROM dbo.Cus_GroupSale g
        WHERE g.GroupCode = @GroupCode AND g.SaleID = @FromSaleID
          AND (NULLIF(@PartyIDs, '') IS NULL OR g.PartyID IN (SELECT TRY_CAST(value AS INT) FROM STRING_SPLIT(@PartyIDs, ',')));
        BEGIN TRAN;
        INSERT dbo.Cus_SaleTransfer (FromSaleID, ToSaleID, EffectiveDate, ReasonCode, Note, IncludeUnits, MoveRecall, PartyCount, GroupCode)
        VALUES (@FromSaleID, @ToSaleID, @EffectiveDate, @ReasonCode, @Note, 0, 0, (SELECT COUNT(*) FROM @ids), @GroupCode);
        SET @tid = SCOPE_IDENTITY();
        UPDATE h SET ValidTo = DATEADD(DAY, -1, @EffectiveDate)
        FROM dbo.Cus_GroupSaleHist h JOIN @ids i ON i.PartyID = h.PartyID
        WHERE h.GroupCode = @GroupCode AND h.ValidTo IS NULL;
        INSERT dbo.Cus_GroupSaleHist (PartyID, GroupCode, SaleID, ValidFrom, TransferID, Note)
        SELECT PartyID, @GroupCode, @ToSaleID, @EffectiveDate, @tid, @Note FROM @ids;
        UPDATE g SET SaleID = @ToSaleID, UpdatedAt = SYSDATETIME()
        FROM dbo.Cus_GroupSale g JOIN @ids i ON i.PartyID = g.PartyID WHERE g.GroupCode = @GroupCode;
        COMMIT;
    END;
    EXEC dbo.sp_Kpi_ApplyTransfer @TransferID = @tid, @UserName = @UserName;
    SELECT TransferID = @tid;
END;
GO
CREATE OR ALTER PROCEDURE dbo.sp_Cus_UndoTransferGroup @TransferID INT, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @grp CHAR(2), @from INT, @to INT, @eff DATE;
    SELECT @grp = GroupCode, @from = FromSaleID, @to = ToSaleID, @eff = EffectiveDate
    FROM dbo.Cus_SaleTransfer WHERE TransferID = @TransferID AND UndoneAt IS NULL;
    IF @grp IS NULL THROW 50132, N'ไม่พบการโอน หรือย้อนกลับไปแล้ว', 1;
    EXEC dbo.sp_Kpi_UndoTransfer @TransferID = @TransferID, @UserName = @UserName;
    IF @grp = 'G1' BEGIN EXEC dbo.sp_Cus_UndoTransfer @TransferID = @TransferID; RETURN; END;
    BEGIN TRAN;
    UPDATE g SET SaleID = @from, UpdatedAt = SYSDATETIME()
    FROM dbo.Cus_GroupSale g JOIN dbo.Cus_GroupSaleHist h ON h.PartyID = g.PartyID AND h.GroupCode = g.GroupCode
    WHERE h.TransferID = @TransferID AND h.ValidTo IS NULL AND g.SaleID = @to;
    DELETE dbo.Cus_GroupSaleHist WHERE TransferID = @TransferID AND ValidTo IS NULL;
    UPDATE h SET ValidTo = NULL FROM dbo.Cus_GroupSaleHist h
    WHERE h.GroupCode = @grp AND h.ValidTo = DATEADD(DAY, -1, @eff)
      AND NOT EXISTS (SELECT 1 FROM dbo.Cus_GroupSaleHist x WHERE x.PartyID = h.PartyID AND x.GroupCode = h.GroupCode AND x.ValidTo IS NULL);
    UPDATE dbo.Cus_SaleTransfer SET UndoneAt = SYSDATETIME() WHERE TransferID = @TransferID;
    COMMIT;
END;
GO

/* ช่วงเวลาที่แต่ละ Sale ดูแลลูกค้า แยกกลุ่ม : เฉพาะลูกค้าที่เคยโอนในกลุ่มนั้น (และยังไม่ถูกย้อนกลับ) */
CREATE OR ALTER VIEW dbo.v_Kpi_CustOwner
AS
SELECT CustomerID = p.CustomerNo, GroupCode = CAST('G1' AS CHAR(2)), m.SaleName, h.ValidFrom, h.ValidTo, h.TransferID
FROM dbo.Cus_SaleHist h
JOIN dbo.Cus_Party       p ON p.PartyID = h.PartyID
JOIN dbo.Kpi_SalesPerson m ON m.SaleID  = h.SaleID
WHERE h.UnitID IS NULL
  AND EXISTS (SELECT 1 FROM dbo.Cus_SaleHist x JOIN dbo.Cus_SaleTransfer t ON t.TransferID = x.TransferID
              WHERE x.PartyID = h.PartyID AND t.UndoneAt IS NULL AND t.GroupCode = 'G1')
UNION ALL
SELECT p.CustomerNo, h.GroupCode, m.SaleName, h.ValidFrom, h.ValidTo, h.TransferID
FROM dbo.Cus_GroupSaleHist h
JOIN dbo.Cus_Party       p ON p.PartyID = h.PartyID
JOIN dbo.Kpi_SalesPerson m ON m.SaleID  = h.SaleID
WHERE EXISTS (SELECT 1 FROM dbo.Cus_GroupSaleHist x JOIN dbo.Cus_SaleTransfer t ON t.TransferID = x.TransferID
              WHERE x.PartyID = h.PartyID AND x.GroupCode = h.GroupCode AND t.UndoneAt IS NULL);
GO

/* รายการโอนต่อลูกค้า (ทุกกลุ่ม) */
CREATE OR ALTER VIEW dbo.v_Kpi_CustTransfer
AS
SELECT CustomerID = p.CustomerNo, t.GroupCode, t.TransferID, t.EffectiveDate, FromSale = mf.SaleName, ToSale = mt.SaleName
FROM dbo.Cus_SaleTransfer t
JOIN dbo.Cus_SaleHist h ON h.TransferID = t.TransferID AND h.UnitID IS NULL
JOIN dbo.Cus_Party    p ON p.PartyID = h.PartyID
LEFT JOIN dbo.Kpi_SalesPerson mf ON mf.SaleID = t.FromSaleID
LEFT JOIN dbo.Kpi_SalesPerson mt ON mt.SaleID = t.ToSaleID
WHERE t.UndoneAt IS NULL AND t.GroupCode = 'G1'
UNION ALL
SELECT p.CustomerNo, t.GroupCode, t.TransferID, t.EffectiveDate, mf.SaleName, mt.SaleName
FROM dbo.Cus_SaleTransfer t
JOIN dbo.Cus_GroupSaleHist h ON h.TransferID = t.TransferID
JOIN dbo.Cus_Party         p ON p.PartyID = h.PartyID
LEFT JOIN dbo.Kpi_SalesPerson mf ON mf.SaleID = t.FromSaleID
LEFT JOIN dbo.Kpi_SalesPerson mt ON mt.SaleID = t.ToSaleID
WHERE t.UndoneAt IS NULL AND t.GroupCode <> 'G1';
GO

/* ผู้ดูแลลูกค้าของกลุ่ม ณ วันที่ (คืนค่าว่าง = ลูกค้าไม่เคยโอนในกลุ่มนั้น ให้ใช้ Sale ของเอกสารตามเดิม) */
CREATE OR ALTER FUNCTION dbo.fn_Kpi_OwnerAt (@CustomerID NVARCHAR(20), @At DATE, @GroupCode CHAR(2))
RETURNS TABLE AS RETURN
SELECT TOP 1 o.SaleName
FROM dbo.v_Kpi_CustOwner o
WHERE o.CustomerID = @CustomerID AND o.GroupCode = @GroupCode
  AND o.ValidFrom <= @At AND (o.ValidTo IS NULL OR o.ValidTo >= @At)
ORDER BY o.ValidFrom DESC;
GO

/* ---------- 7.4 ยอดได้งาน (ใช้ร่วมกันทุก KPI) : 1 แถวต่อ QN ต่อธุรกิจ
   SaleName = ผู้ดูแลลูกค้าของกลุ่มธุรกิจนั้น ณ วันที่ได้งาน (ลูกค้าที่โอน) / Sale ของ QN (ลูกค้าทั่วไป)
   QNSale   = Sale ที่ออก QN เสมอ ---------- */
CREATE OR ALTER VIEW dbo.v_Kpi_Won
AS
SELECT l.QNNo,
       SaleName  = COALESCE(o.SaleName, l.QNSale),
       l.QNSale,
       IsTransferredCust = CAST(CASE WHEN o.SaleName IS NULL THEN 0 ELSE 1 END AS BIT),
       l.CustomerID,
       BizNo     = b.BizNo,
       BizGroup  = CAST(CASE WHEN b.BizNo = 1 THEN 'G1' ELSE 'G2' END AS CHAR(2)),
       WonDate   = d.WonDate,
       WonAmount = CAST(ISNULL(l.OrderReceived, l.QuoPrice) * b.Share AS DECIMAL(18,2)),
       l.ReferSale, l.SubmitDate, l.PODate, l.PONo, l.SourceType
FROM dbo.v_Kpi_Quotation l
CROSS APPLY (SELECT WonDate = COALESCE(l.PODate, l.InvoiceDate, l.SubmitDate)) d
CROSS APPLY (SELECT x.BizNo, Share = x.Amount / NULLIF(SUM(x.Amount) OVER (), 0)
             FROM dbo.Kpi_QuotationBizSplit x WHERE x.QNNo = l.QNNo
             UNION ALL
             SELECT l.BizNo, 1.0 WHERE NOT EXISTS (SELECT 1 FROM dbo.Kpi_QuotationBizSplit x WHERE x.QNNo = l.QNNo)) b
OUTER APPLY dbo.fn_Kpi_OwnerAt(l.CustomerID, d.WonDate, CASE WHEN b.BizNo = 1 THEN 'G1' ELSE 'G2' END) o
WHERE l.QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED');
GO

/* ---------- 7.5 Pipeline : QN รอ PO 1 แถวต่อ QN  SaleName = ผู้ดูแลลูกค้าของกลุ่มธุรกิจ ณ วันนี้ / Sale ของ QN
   IsCurrent = ส่งมาไม่เกิน 90 วัน (เกินกว่านั้นโอกาสได้ต่ำ ไม่นับใน PIPE_COVER) ---------- */
CREATE OR ALTER VIEW dbo.v_Kpi_Pipeline
AS
SELECT l.QNNo, SaleName = COALESCE(o.SaleName, l.QNSale), l.QNSale, l.BizNo, l.BizGroup, l.CustomerID, l.SubmitDate,
       AgeDays   = DATEDIFF(DAY, l.SubmitDate, CAST(GETDATE() AS DATE)),
       OpenValue = CAST(l.QuoPrice AS DECIMAL(18,2)),
       IsCurrent = CAST(CASE WHEN l.SubmitDate >= DATEADD(DAY, -90, CAST(GETDATE() AS DATE)) THEN 1 ELSE 0 END AS BIT)
FROM dbo.v_Kpi_Quotation l
OUTER APPLY dbo.fn_Kpi_OwnerAt(l.CustomerID, CAST(GETDATE() AS DATE), l.BizGroup) o
WHERE l.QStatus = 'WAIT_PO';
GO

/* สร้างเป้ารายเดือนจากยอดปีก่อน  เช่น Cal +10% Repair +10% Training +10% Product +20%
   EXEC dbo.sp_Kpi_GenerateSalesTarget @Year = 2027, @GrowthCal = 10, @GrowthRepair = 10, @GrowthProduct = 20;
   @GrowthTraining ไม่ใส่ = ใช้ Tr_Setting.TargetGrowthPct ของระบบอบรม (ตั้งค่าที่เดียว) ไม่มีตาราง = 10
   ผู้ดูแล ณ 1 ม.ค. ดูแยกกลุ่ม : เป้าสอบเทียบไปที่ผู้ดูแลกลุ่ม 1, เป้าซ่อม/อบรม/สินค้าไปที่ผู้ดูแลกลุ่ม 2 */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_GenerateSalesTarget
    @Year SMALLINT, @GrowthCal DECIMAL(5,2) = 10, @GrowthRepair DECIMAL(5,2) = 10,
    @GrowthTraining DECIMAL(5,2) = NULL, @GrowthProduct DECIMAL(5,2) = 20,
    @Overwrite BIT = 0, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @GrowthTraining IS NULL AND OBJECT_ID('dbo.Tr_Setting') IS NOT NULL
        EXEC sp_executesql N'SELECT @g = TRY_CAST(SettingValue AS DECIMAL(5,2)) FROM dbo.Tr_Setting WHERE SettingKey = ''TargetGrowthPct'';',
                           N'@g DECIMAL(5,2) OUTPUT', @g = @GrowthTraining OUTPUT;
    SET @GrowthTraining = ISNULL(@GrowthTraining, 10);
    BEGIN TRAN;
    IF @Overwrite = 1 DELETE dbo.Kpi_SalesTarget WHERE KpiYear = @Year;

    /* ฐาน = ยอดปีก่อน ให้ผู้ดูแลลูกค้า ณ 1 ม.ค. ของปีเป้า (ลูกค้าที่โอนไปแล้ว เป้าตามไปอยู่กับคนใหม่)
       การโอนที่เกิดระหว่างปีเป้า ใช้ sp_Kpi_ApplyTransfer ย้ายเฉพาะเดือนที่เหลือ */
    ;WITH b AS (
        SELECT SaleName = COALESCE(o.SaleName, w.SaleName), w.BizNo, M = MONTH(w.WonDate), Amt = SUM(w.WonAmount)
        FROM dbo.v_Kpi_Won w
        OUTER APPLY dbo.fn_Kpi_OwnerAt(w.CustomerID, DATEFROMPARTS(@Year, 1, 1), w.BizGroup) o
        WHERE w.WonDate >= DATEFROMPARTS(@Year - 1, 1, 1) AND w.WonDate < DATEFROMPARTS(@Year, 1, 1)
        GROUP BY COALESCE(o.SaleName, w.SaleName), w.BizNo, MONTH(w.WonDate))
    INSERT dbo.Kpi_SalesTarget (KpiYear, KpiMonth, SaleName, BizNo, BaseAmount, GrowthPct, TargetAmount, UpdatedBy)
    SELECT @Year, b.M, b.SaleName, b.BizNo, b.Amt, g.Pct, ROUND(b.Amt * (1 + g.Pct / 100), 0), @UserName
    FROM b
    CROSS APPLY (SELECT Pct = CASE b.BizNo WHEN 1 THEN @GrowthCal WHEN 2 THEN @GrowthRepair
                                           WHEN 3 THEN @GrowthTraining ELSE @GrowthProduct END) g
    WHERE NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesTarget t
                      WHERE t.KpiYear = @Year AND t.KpiMonth = b.M AND t.SaleName = b.SaleName AND t.BizNo = b.BizNo);
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   7.1 ย้ายเป้าเมื่อโอนลูกค้าระหว่างปี
       เป้าที่ย้าย = ยอดเดือนเดียวกันปีก่อนของลูกค้าที่ถูกโอน × (1 + GrowthPct ของ Sale เดิม)
       ตั้งแต่วันที่โอน (เดือนแรกคิดตามสัดส่วนวันที่เหลือ) จนจบทุกปีที่มีเป้าแล้ว
       ย้ายเฉพาะธุรกิจของกลุ่มที่โอน (G1 = สอบเทียบ, G2 = ซ่อม/อบรม/สินค้า)
       sp_Cus_TransferSaleGroup / sp_Cus_UndoTransferGroup เรียกให้อัตโนมัติ
   --------------------------------------------------------------------- */
IF OBJECT_ID('dbo.Kpi_TargetMove') IS NULL
CREATE TABLE dbo.Kpi_TargetMove (
    TransferID  INT           NOT NULL,
    KpiYear     SMALLINT      NOT NULL,
    KpiMonth    TINYINT       NOT NULL,
    BizNo       TINYINT       NOT NULL,
    FromSale    NVARCHAR(100) NOT NULL,
    ToSale      NVARCHAR(100) NOT NULL,
    Amount      DECIMAL(18,2) NOT NULL,
    MovedAt     DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT PK_Kpi_TargetMove PRIMARY KEY (TransferID, KpiYear, KpiMonth, BizNo)
);
GO
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_ApplyTransfer @TransferID INT, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF EXISTS (SELECT 1 FROM dbo.Kpi_TargetMove WHERE TransferID = @TransferID) RETURN;     -- ย้ายไปแล้ว

    DECLARE @eff DATE, @from NVARCHAR(100), @to NVARCHAR(100), @grp CHAR(2);
    SELECT @eff = t.EffectiveDate, @from = mf.SaleName, @to = mt.SaleName, @grp = t.GroupCode
    FROM dbo.Cus_SaleTransfer t
    LEFT JOIN dbo.Kpi_SalesPerson mf ON mf.SaleID = t.FromSaleID
    LEFT JOIN dbo.Kpi_SalesPerson mt ON mt.SaleID = t.ToSaleID
    WHERE t.TransferID = @TransferID AND t.UndoneAt IS NULL;
    IF @eff IS NULL RETURN;
    IF @from IS NULL OR @to IS NULL THROW 50120, N'ยังไม่ได้ใส่ SaleID ใน Kpi_SalesPerson ของ Sale เดิม/Sale ใหม่', 1;

    ;WITH cust AS (SELECT DISTINCT CustomerID FROM dbo.v_Kpi_CustTransfer WHERE TransferID = @TransferID),
    yrs AS (SELECT DISTINCT KpiYear FROM dbo.Kpi_SalesTarget WHERE KpiYear >= YEAR(@eff) AND SaleName = @from),
    base AS (
        SELECT y.KpiYear, M = MONTH(w.WonDate), w.BizNo, Amt = SUM(w.WonAmount)
        FROM yrs y
        JOIN dbo.v_Kpi_Won w ON w.WonDate >= DATEFROMPARTS(y.KpiYear - 1, 1, 1) AND w.WonDate < DATEFROMPARTS(y.KpiYear, 1, 1)
        JOIN cust c ON c.CustomerID = w.CustomerID
        WHERE w.BizGroup = @grp
        GROUP BY y.KpiYear, MONTH(w.WonDate), w.BizNo),
    mv AS (
        SELECT b.KpiYear, b.M, b.BizNo,
               Amount = ROUND(b.Amt * (1 + ISNULL(t.GrowthPct, 0) / 100)
                        * CASE WHEN b.KpiYear = YEAR(@eff) AND b.M = MONTH(@eff)
                               THEN (DAY(EOMONTH(@eff)) - DAY(@eff) + 1.0) / DAY(EOMONTH(@eff)) ELSE 1 END, 0)
        FROM base b
        LEFT JOIN dbo.Kpi_SalesTarget t ON t.KpiYear = b.KpiYear AND t.KpiMonth = b.M AND t.SaleName = @from AND t.BizNo = b.BizNo
        WHERE b.KpiYear > YEAR(@eff) OR b.M >= MONTH(@eff))
    SELECT * INTO #mv FROM mv WHERE Amount <> 0;

    BEGIN TRAN;
    INSERT dbo.Kpi_TargetMove (TransferID, KpiYear, KpiMonth, BizNo, FromSale, ToSale, Amount)
    SELECT @TransferID, KpiYear, M, BizNo, @from, @to, Amount FROM #mv;

    UPDATE t SET TargetAmount = CASE WHEN t.TargetAmount - m.Amount < 0 THEN 0 ELSE t.TargetAmount - m.Amount END,
                 UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    FROM dbo.Kpi_SalesTarget t JOIN #mv m ON m.KpiYear = t.KpiYear AND m.M = t.KpiMonth AND m.BizNo = t.BizNo
    WHERE t.SaleName = @from;

    UPDATE t SET TargetAmount = t.TargetAmount + m.Amount, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    FROM dbo.Kpi_SalesTarget t JOIN #mv m ON m.KpiYear = t.KpiYear AND m.M = t.KpiMonth AND m.BizNo = t.BizNo
    WHERE t.SaleName = @to;

    INSERT dbo.Kpi_SalesTarget (KpiYear, KpiMonth, SaleName, BizNo, BaseAmount, GrowthPct, TargetAmount, UpdatedBy)
    SELECT m.KpiYear, m.M, @to, m.BizNo, 0, 0, m.Amount, @UserName
    FROM #mv m
    WHERE NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesTarget t WHERE t.KpiYear = m.KpiYear AND t.KpiMonth = m.M AND t.BizNo = m.BizNo AND t.SaleName = @to);
    COMMIT;
END;
GO
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_UndoTransfer @TransferID INT, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE t SET TargetAmount = t.TargetAmount + m.Amount, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    FROM dbo.Kpi_SalesTarget t JOIN dbo.Kpi_TargetMove m
      ON m.KpiYear = t.KpiYear AND m.KpiMonth = t.KpiMonth AND m.BizNo = t.BizNo AND t.SaleName = m.FromSale
    WHERE m.TransferID = @TransferID;
    UPDATE t SET TargetAmount = CASE WHEN t.TargetAmount - m.Amount < 0 THEN 0 ELSE t.TargetAmount - m.Amount END,
                 UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    FROM dbo.Kpi_SalesTarget t JOIN dbo.Kpi_TargetMove m
      ON m.KpiYear = t.KpiYear AND m.KpiMonth = t.KpiMonth AND m.BizNo = t.BizNo AND t.SaleName = m.ToSale
    WHERE m.TransferID = @TransferID;
    DELETE dbo.Kpi_TargetMove WHERE TransferID = @TransferID;
    COMMIT;
END;
GO

/* เหตุการณ์ที่แบบประเมินต้องการ แต่ไม่มีตารางงานรองรับ : บันทึกจากหน้าเฝ้าระบบ แล้ว sp_Kpi_Actual นับเข้าคะแนน */
IF OBJECT_ID('dbo.Kpi_ProcessLog') IS NULL
CREATE TABLE dbo.Kpi_ProcessLog (
    LogId     INT IDENTITY PRIMARY KEY,
    KpiCode   VARCHAR(20)   NOT NULL,
    EventDate DATE          NOT NULL,
    SaleName  NVARCHAR(100) NOT NULL,
    Passed    BIT           NOT NULL,
    RefNo     NVARCHAR(80)  NULL,
    Note      NVARCHAR(400) NULL,
    CreatedBy NVARCHAR(100) NULL,
    CreatedAt DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT CK_Kpi_ProcessLog_Code CHECK (KpiCode IN ('AD_WALK','AD_MEET','AD_INFO','AD_GEAR','AD_OSR','AD_TRAIN','RTN_RATE'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Kpi_ProcessLog_Walk' AND object_id = OBJECT_ID('dbo.Kpi_ProcessLog'))
    CREATE UNIQUE INDEX UX_Kpi_ProcessLog_Walk ON dbo.Kpi_ProcessLog (SaleName, EventDate) WHERE KpiCode = 'AD_WALK';
GO

/* ---------------------------------------------------------------------
   4) คำนวณค่าจริง : 1 แถวต่อ Sale ต่อ KPI  (คำนวณทุก KPI ให้ทุกคน Scorecard เลือกตามชุดของกลุ่ม)
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_Actual
    @From DATE, @To DATE, @SaleName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @AsOf DATE = CASE WHEN @To > CAST(GETDATE() AS DATE) THEN CAST(GETDATE() AS DATE) ELSE @To END;
    DECLARE @U NVARCHAR(20) = N'(ไม่ระบุ)';

    IF OBJECT_ID('tempdb..#a') IS NOT NULL DROP TABLE #a;
    CREATE TABLE #a (SaleName NVARCHAR(100) NOT NULL, KpiCode VARCHAR(20) NOT NULL,
                     ActualValue DECIMAL(18,2) NULL, Numerator DECIMAL(18,2) NULL, Denominator DECIMAL(18,2) NULL,
                     PRIMARY KEY (SaleName, KpiCode));

    /* ดึงครั้งเดียว : ใบเสนอราคา (1 แถว/QN) และยอดได้งาน (1 แถว/QN/ธุรกิจ) ที่ทำความสะอาดชื่อแล้ว */
    SELECT QNNo, QNSale, BizNo, BizGroup, QStatus, CustomerID, SubmitDate, PODate, PONo, LostReasonCode,
           InquiryDate, WaitPODays, QuoPrice
    INTO #q FROM dbo.v_Kpi_Quotation;
    CREATE CLUSTERED INDEX IX_q ON #q (QNNo);
    SELECT QNNo, SaleName, QNSale, CustomerID, BizNo, BizGroup, WonDate, WonAmount, ReferSale
    INTO #w FROM dbo.v_Kpi_Won;
    CREATE CLUSTERED INDEX IX_w ON #w (CustomerID, WonDate);

    /* ใบแจ้งหนี้แยกธุรกิจ : สอบเทียบและซ่อมจาก St_ItemTrack (ซ่อมเมื่อใบเสนอราคาเป็น Repair)
       สินค้าจาก Pd_SaleLine ที่ไม่ได้ซ้ำกับใบสอบเทียบ  อบรมจากใบที่วางบิลแล้ว */
    CREATE TABLE #bill (
        SaleName NVARCHAR(100) NOT NULL,
        BizNo    TINYINT       NOT NULL,
        InvDate  DATE          NULL,
        Amount   DECIMAL(18,2) NOT NULL,
        InvKey   NVARCHAR(80)  NOT NULL
    );
    INSERT #bill
    SELECT cs.SaleName,
           CASE WHEN q.QuotationType = N'Repair' THEN 2 ELSE 1 END,
           t.InvoiceDate, ISNULL(t.UnitPrice, 0), CONVERT(NVARCHAR(80), t.InvoiceNo)
    FROM dbo.St_ItemTrack t
    LEFT JOIN dbo.Qt_Quotation q ON q.QNNo = t.QNNo
    CROSS APPLY dbo.fn_Kpi_CleanSale(t.ControlBy) cs
    WHERE NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL;
    IF OBJECT_ID('dbo.Pd_SaleLine') IS NOT NULL
        INSERT #bill
        SELECT cs.SaleName, 4, l.InvoiceDate, ISNULL(l.Qty, 0) * ISNULL(l.UnitPrice, 0), CONVERT(NVARCHAR(80), l.InvoiceNo)
        FROM dbo.Pd_SaleLine l
        CROSS APPLY dbo.fn_Kpi_CleanSale(l.SaleName) cs
        WHERE NOT EXISTS (SELECT 1 FROM dbo.St_ItemTrack t WHERE t.InvoiceNo = l.InvoiceNo);
    IF OBJECT_ID('dbo.Tr_Registration') IS NOT NULL AND OBJECT_ID('dbo.Tr_Class') IS NOT NULL
        INSERT #bill
        SELECT cs.SaleName, 3, COALESCE(g.InvoiceDate, c.EndDate, c.StartDate), ISNULL(g.Amount, 0),
               CONVERT(NVARCHAR(80), COALESCE(NULLIF(LTRIM(RTRIM(g.InvoiceNo)), N''), N'TR' + CONVERT(NVARCHAR(20), g.RegId)))
        FROM dbo.Tr_Registration g
        JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
        CROSS APPLY dbo.fn_Kpi_CleanSale(g.ReferSaleName) cs
        WHERE (g.PayStatus = 'INV' OR (g.PayStatus = 'PAID' AND g.InvoiceDate IS NOT NULL)) AND c.Status <> 'CANCEL';

    /* RV_ACH : ยอดได้งาน ÷ เป้าของเดือนที่อยู่ในช่วง (เดือนไม่เต็มคิดตามสัดส่วนวัน)  รวมทุกธุรกิจของคนนั้น */
    ;WITH act AS (
        SELECT SaleName, Amt = SUM(WonAmount) FROM #w
        WHERE WonDate BETWEEN @From AND @To GROUP BY SaleName),
    tgt AS (
        SELECT t.SaleName,
               Amt = SUM(t.TargetAmount *
                     (DATEDIFF(DAY, CASE WHEN m.MStart > @From THEN m.MStart ELSE @From END,
                                    CASE WHEN m.MEnd   < @To   THEN m.MEnd   ELSE @To   END) + 1.0)
                     / DAY(m.MEnd))
        FROM dbo.Kpi_SalesTarget t
        CROSS APPLY (SELECT MStart = DATEFROMPARTS(t.KpiYear, t.KpiMonth, 1),
                            MEnd   = EOMONTH(DATEFROMPARTS(t.KpiYear, t.KpiMonth, 1))) m
        WHERE m.MEnd >= @From AND m.MStart <= @To
        GROUP BY t.SaleName)
    INSERT #a SELECT COALESCE(a.SaleName, t.SaleName), 'RV_ACH',
                     CASE WHEN t.Amt > 0 THEN 100.0 * ISNULL(a.Amt, 0) / t.Amt END, ISNULL(a.Amt, 0), t.Amt
              FROM act a FULL JOIN tgt t ON t.SaleName = a.SaleName;

    /* กลุ่ม 2 : แยกสินค้า (BizNo 4) ซ่อม (2) อบรม (3)
       ธุรกิจที่มีใบแจ้งหนี้ในช่วง ใช้ยอดใบของคนนั้น ไม่เอาไปเฉลี่ยให้คนที่ใบไม่ได้ระบุชื่อ
       ธุรกิจที่ยังไม่มีใบเลย ใช้ยอดได้ PO เพื่อไม่ให้สกอร์ว่างทั้งที่งานยังอยู่บนใบเสนอราคา */
    ;WITH inv AS (
        SELECT SaleName, BizNo, Amt = SUM(Amount) FROM #bill
        WHERE InvDate BETWEEN @From AND @To AND BizNo IN (2, 3, 4) GROUP BY SaleName, BizNo),
    po AS (
        SELECT SaleName, BizNo, Amt = SUM(WonAmount) FROM #w
        WHERE WonDate BETWEEN @From AND @To AND BizNo IN (2, 3, 4) GROUP BY SaleName, BizNo),
    act AS (
        SELECT SaleName, BizNo, Amt FROM inv
        UNION ALL
        SELECT p.SaleName, p.BizNo, p.Amt FROM po p
        WHERE NOT EXISTS (SELECT 1 FROM inv i WHERE i.BizNo = p.BizNo)),
    tgt AS (
        SELECT t.SaleName, t.BizNo,
               Amt = SUM(t.TargetAmount *
                     (DATEDIFF(DAY, CASE WHEN m.MStart > @From THEN m.MStart ELSE @From END,
                                    CASE WHEN m.MEnd   < @To   THEN m.MEnd   ELSE @To   END) + 1.0)
                     / DAY(m.MEnd))
        FROM dbo.Kpi_SalesTarget t
        CROSS APPLY (SELECT MStart = DATEFROMPARTS(t.KpiYear, t.KpiMonth, 1),
                            MEnd   = EOMONTH(DATEFROMPARTS(t.KpiYear, t.KpiMonth, 1))) m
        WHERE t.BizNo IN (2, 3, 4) AND m.MEnd >= @From AND m.MStart <= @To
        GROUP BY t.SaleName, t.BizNo)
    INSERT #a SELECT COALESCE(a.SaleName, t.SaleName),
                     CASE COALESCE(a.BizNo, t.BizNo) WHEN 2 THEN 'RV_REP' WHEN 3 THEN 'RV_TRN' ELSE 'RV_PROD' END,
                     CASE WHEN t.Amt > 0 THEN 100.0 * ISNULL(a.Amt, 0) / t.Amt END, ISNULL(a.Amt, 0), t.Amt
              FROM act a FULL JOIN tgt t ON t.SaleName = a.SaleName AND t.BizNo = a.BizNo;

    /* WIN_RATE (ทุกธุรกิจ) และ REPAIR_WIN (งานซ่อม) : ตามวันที่ส่ง QN */
    INSERT #a
    SELECT q.QNSale, k.KpiCode,
           100.0 * SUM(CASE WHEN q.QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN 1 ELSE 0 END)
                 / NULLIF(SUM(CASE WHEN q.QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED','LOST') THEN 1 ELSE 0 END), 0),
           SUM(CASE WHEN q.QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') THEN 1 ELSE 0 END),
           SUM(CASE WHEN q.QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED','LOST') THEN 1 ELSE 0 END)
    FROM #q q
    CROSS APPLY (SELECT KpiCode = 'WIN_RATE' UNION ALL SELECT 'REPAIR_WIN' WHERE q.BizNo = 2) k
    WHERE q.SubmitDate BETWEEN @From AND @To AND q.QStatus NOT IN ('DRAFT','CANCELLED')
    GROUP BY q.QNSale, k.KpiCode;

    /* NEW_CUST : PO แรกของลูกค้าตกในช่วงนี้ (นับให้ Sale ของ PO แรก)
       ลูกค้าที่รับโอนมาในกลุ่มของธุรกิจนั้น (โอนก่อน/ในวันที่ได้ PO แรก) ไม่นับเป็นลูกค้าใหม่ */
    ;WITH f AS (
        SELECT CustomerID, SaleName, BizGroup, WonDate,
               rn = ROW_NUMBER() OVER (PARTITION BY CustomerID ORDER BY WonDate, QNNo, BizNo)
        FROM #w WHERE CustomerID IS NOT NULL)
    INSERT #a SELECT SaleName, 'NEW_CUST', COUNT(*), COUNT(*), NULL
    FROM f WHERE rn = 1 AND WonDate BETWEEN @From AND @To
      AND NOT EXISTS (SELECT 1 FROM dbo.v_Kpi_CustTransfer t
                      WHERE t.CustomerID = f.CustomerID AND t.GroupCode = f.BizGroup AND t.EffectiveDate <= f.WonDate)
    GROUP BY SaleName;

    /* RETAIN (งานสอบเทียบ) : ลูกค้าที่มี PO สอบเทียบใน 12 เดือนก่อน @From แล้วมี PO สอบเทียบอีกในช่วง */
    ;WITH base AS (
        SELECT CustomerID, SaleName,
               rn = ROW_NUMBER() OVER (PARTITION BY CustomerID ORDER BY WonDate DESC, QNNo DESC)
        FROM #w
        WHERE CustomerID IS NOT NULL AND BizGroup = 'G1' AND WonDate >= DATEADD(MONTH, -12, @From) AND WonDate < @From),
    b1 AS (SELECT b.CustomerID, b.SaleName,
                  Back = CASE WHEN EXISTS (SELECT 1 FROM #w w WHERE w.CustomerID = b.CustomerID AND w.BizGroup = 'G1'
                                           AND w.WonDate BETWEEN @From AND @To) THEN 1 ELSE 0 END
           FROM base b WHERE b.rn = 1
             /* ลูกค้าที่โอน (กลุ่ม 1) ในปีของช่วงนี้ ไม่คิด Retention ทั้ง Sale เดิมและ Sale ใหม่ */
             AND NOT EXISTS (SELECT 1 FROM dbo.v_Kpi_CustTransfer t WHERE t.CustomerID = b.CustomerID AND t.GroupCode = 'G1'
                             AND YEAR(t.EffectiveDate) BETWEEN YEAR(@From) AND YEAR(@To)))
    INSERT #a
    SELECT SaleName, 'RETAIN', 100.0 * SUM(Back) / COUNT(*), SUM(Back), COUNT(*)
    FROM b1 GROUP BY SaleName;

    /* XSELL : ลูกค้าที่มีงานสอบเทียบใน 12 เดือนก่อน @To และได้ PO ซ่อม/อบรม/สินค้าในช่วง นับให้ Sale ของงานกลุ่ม 2 */
    INSERT #a
    SELECT w.SaleName, 'XSELL', COUNT(DISTINCT w.CustomerID), COUNT(DISTINCT w.CustomerID), NULL
    FROM #w w
    WHERE w.BizGroup = 'G2' AND w.WonDate BETWEEN @From AND @To AND w.CustomerID IS NOT NULL
      AND EXISTS (SELECT 1 FROM #w c WHERE c.CustomerID = w.CustomerID AND c.BizGroup = 'G1'
                  AND c.WonDate > DATEADD(MONTH, -12, @To) AND c.WonDate <= @To)
    GROUP BY w.SaleName;

    /* RECALL : สูตรเดียวกับ dbo.fn_Rc_KPI / Recall KPI Dashboard = กลับมา ÷ (กลับมา + ยังตามได้ + เสียไป)
       = เครื่องครบกำหนดในช่วง (ถึง @AsOf) ไม่นับที่ยกเลิกเพราะเหตุผล StopRecall (เลิกใช้/ขาย)
       ลูกค้าที่โอน (กลุ่ม 1) นับให้ผู้ดูแล ณ วันครบกำหนด */
    INSERT #a
    SELECT SaleName = COALESCE(o.SaleName, cs.SaleName), 'RECALL',
           100.0 * SUM(CASE WHEN t.RecallStatus = 'RECEIVED' THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0),
           SUM(CASE WHEN t.RecallStatus = 'RECEIVED' THEN 1 ELSE 0 END), COUNT(*)
    FROM dbo.Rc_RecallTask t
    JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
    CROSS APPLY dbo.fn_Kpi_CleanSale(e.SaleName) cs
    OUTER APPLY dbo.fn_Kpi_OwnerAt(e.CustomerID, t.DueDate, 'G1') o
    WHERE t.DueDate BETWEEN @From AND @AsOf
      AND NOT (t.RecallStatus = 'CANCELLED' AND EXISTS (
               SELECT 1 FROM dbo.Rc_ContactLog cl JOIN dbo.Rc_CancelReason cr ON cr.ReasonCode = cl.CancelReasonCode
               WHERE cl.RecallID = t.RecallID AND cl.Result = 'CANCEL' AND cr.StopRecall = 1))
    GROUP BY COALESCE(o.SaleName, cs.SaleName);

    /* DAYS_PO : นับตาม Sale ที่ออก QN (1 แถว/QN) */
    INSERT #a
    SELECT QNSale, 'DAYS_PO', AVG(CAST(DATEDIFF(DAY, SubmitDate, PODate) AS DECIMAL(9,2))), SUM(DATEDIFF(DAY, SubmitDate, PODate)), COUNT(*)
    FROM #q
    WHERE QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') AND PODate BETWEEN @From AND @To
      AND SubmitDate IS NOT NULL AND PODate >= SubmitDate
    GROUP BY QNSale;

    /* AGING30 : ภาพ ณ วันนี้ (ช่วงย้อนหลังให้ดูจาก Kpi_Snapshot) */
    INSERT #a
    SELECT QNSale, 'AGING30',
           100.0 * SUM(CASE WHEN WaitPODays > 30 THEN QuoPrice ELSE 0 END) / NULLIF(SUM(QuoPrice), 0),
           SUM(CASE WHEN WaitPODays > 30 THEN QuoPrice ELSE 0 END), SUM(QuoPrice)
    FROM #q WHERE QStatus = 'WAIT_PO'
    GROUP BY QNSale;

    /* FOLLOWUP : ภาพ ณ วันนี้ */
    ;WITH w AS (SELECT QNSale AS SaleName, COUNT(*) AS N FROM #q
                WHERE QStatus = 'WAIT_PO' AND SubmitDate IS NOT NULL GROUP BY QNSale),
          d AS (SELECT cs.SaleName, COUNT(*) AS N FROM dbo.v_Qt_FollowUpDue f
                CROSS APPLY dbo.fn_Kpi_CleanSale(f.ControlBy) cs GROUP BY cs.SaleName)
    INSERT #a SELECT w.SaleName, 'FOLLOWUP', 100.0 * (w.N - ISNULL(d.N, 0)) / w.N, w.N - ISNULL(d.N, 0), w.N
    FROM w LEFT JOIN d ON d.SaleName = w.SaleName;

    /* DATA_OK */
    INSERT #a
    SELECT QNSale, 'DATA_OK', 100.0 * SUM(ok) / COUNT(*), SUM(ok), COUNT(*)
    FROM (SELECT QNSale,
                 ok = CASE WHEN QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') AND PONo IS NOT NULL AND PODate IS NOT NULL THEN 1
                           WHEN QStatus = 'LOST' AND LostReasonCode IS NOT NULL THEN 1 ELSE 0 END
          FROM #q
          WHERE SubmitDate BETWEEN @From AND @To AND QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED','LOST')) x
    GROUP BY QNSale;

    /* ---- KPI คุณภาพ / ความพึงพอใจ (ISO/IEC 17025) ----
       Sale = ที่ระบุไว้ -> Sale ของ QN -> ผู้ดูแลลูกค้า (กลุ่มของ QN, ไม่มี QN ใช้กลุ่ม 1) -> Sale ปัจจุบันใน Cus_Party */
    ;WITH sv AS (
        SELECT SaleName = COALESCE(vs.SaleName, NULLIF(q.QNSale, @U), o.SaleName, pm.SaleName, @U),
               Sc = ISNULL(v.ScoreSales, v.ScoreOverall), v.ScoreNPS
        FROM dbo.Kpi_CsatSurvey v
        OUTER APPLY (SELECT c.SaleName FROM dbo.fn_Kpi_CleanSale(v.SaleName) c WHERE NULLIF(v.SaleName, N'') IS NOT NULL) vs
        LEFT JOIN #q q ON q.QNNo = v.QNNo
        OUTER APPLY dbo.fn_Kpi_OwnerAt(v.CustomerID, v.SurveyDate, ISNULL(q.BizGroup, 'G1')) o
        LEFT JOIN dbo.Cus_Party       p  ON p.CustomerNo = v.CustomerID
        LEFT JOIN dbo.Kpi_SalesPerson pm ON pm.SaleID = p.SaleID
        WHERE v.SurveyDate BETWEEN @From AND @To)
    INSERT #a
    SELECT SaleName, 'CSAT', 100.0 * SUM(CASE WHEN Sc >= 4 THEN 1 ELSE 0 END) / COUNT(*), SUM(CASE WHEN Sc >= 4 THEN 1 ELSE 0 END), COUNT(*)
    FROM sv GROUP BY SaleName
    UNION ALL
    SELECT SaleName, 'NPS',
           100.0 * (SUM(CASE WHEN ScoreNPS >= 9 THEN 1 ELSE 0 END) - SUM(CASE WHEN ScoreNPS <= 6 THEN 1 ELSE 0 END)) / COUNT(ScoreNPS),
           NULL, COUNT(ScoreNPS)
    FROM sv GROUP BY SaleName HAVING COUNT(ScoreNPS) > 0;

    /* COMPLAINT : ข้อร้องเรียนที่สรุปว่าเกิดจาก Sale ต่อ 100 QN ที่ส่งในช่วง */
    ;WITH c AS (
        SELECT SaleName = COALESCE(ks.SaleName, NULLIF(q.QNSale, @U), o.SaleName, pm.SaleName, @U)
        FROM dbo.Kpi_Complaint k
        OUTER APPLY (SELECT x.SaleName FROM dbo.fn_Kpi_CleanSale(k.SaleName) x WHERE NULLIF(k.SaleName, N'') IS NOT NULL) ks
        LEFT JOIN #q q ON q.QNNo = k.QNNo
        OUTER APPLY dbo.fn_Kpi_OwnerAt(k.CustomerID, k.ReceivedDate, ISNULL(q.BizGroup, 'G1')) o
        LEFT JOIN dbo.Cus_Party       p  ON p.CustomerNo = k.CustomerID
        LEFT JOIN dbo.Kpi_SalesPerson pm ON pm.SaleID = p.SaleID
        WHERE k.ReceivedDate BETWEEN @From AND @To AND k.IsSalesCaused = 1 AND k.Status <> 'REJECTED'),
    cn AS (SELECT SaleName, N = COUNT(*) FROM c GROUP BY SaleName),
    qn AS (SELECT SaleName = QNSale, N = COUNT(*) FROM #q
           WHERE SubmitDate BETWEEN @From AND @To AND QStatus NOT IN ('DRAFT','CANCELLED') GROUP BY QNSale)
    INSERT #a
    SELECT COALESCE(qn.SaleName, cn.SaleName), 'COMPLAINT',
           100.0 * ISNULL(cn.N, 0) / CASE WHEN ISNULL(qn.N, 0) = 0 THEN 1 ELSE qn.N END, ISNULL(cn.N, 0), qn.N
    FROM qn FULL JOIN cn ON cn.SaleName = qn.SaleName;

    /* REVIEW_OK : QN ที่ส่งในช่วงและผ่านการทบทวนคำขอครั้งแรก ÷ QN ที่ทบทวน */
    INSERT #a
    SELECT q.QNSale, 'REVIEW_OK',
           100.0 * SUM(CASE WHEN r.Result = 'PASS' THEN 1 ELSE 0 END) / COUNT(*),
           SUM(CASE WHEN r.Result = 'PASS' THEN 1 ELSE 0 END), COUNT(*)
    FROM #q q
    JOIN dbo.Qt_ContractReview r ON r.QNNo = q.QNNo AND r.Attempt = 1
    WHERE q.SubmitDate BETWEEN @From AND @To AND q.QStatus NOT IN ('DRAFT','CANCELLED')
    GROUP BY q.QNSale;

    /* RESP_DAY (แสดงผล) */
    INSERT #a
    SELECT QNSale, 'RESP_DAY', AVG(CAST(DATEDIFF(DAY, InquiryDate, SubmitDate) AS DECIMAL(9,2))), NULL, COUNT(*)
    FROM #q
    WHERE SubmitDate BETWEEN @From AND @To AND InquiryDate IS NOT NULL AND SubmitDate >= InquiryDate
    GROUP BY QNSale;

    /* ACTIVITY (แสดงผล) : log ติดตาม QN + log Recall + บันทึกการติดต่อกลาง Crm_Activity
       Crm_Activity ติดตั้งทีหลังไฟล์นี้ (Crm_Activity.sql ลำดับ 26) จึงอ่านด้วย dynamic SQL เมื่อมีตาราง */
    CREATE TABLE #act (SaleName NVARCHAR(100) NOT NULL);
    INSERT #act
    SELECT q.QNSale FROM dbo.Qt_FollowUpLog f
    JOIN #q q ON q.QNNo = f.QNNo WHERE f.ContactDate BETWEEN @From AND @To
    UNION ALL
    SELECT cs.SaleName FROM dbo.Rc_ContactLog cl
    JOIN dbo.Rc_RecallTask t ON t.RecallID = cl.RecallID JOIN dbo.Rc_Equipment e ON e.EquipmentID = t.EquipmentID
    CROSS APPLY dbo.fn_Kpi_CleanSale(e.SaleName) cs
    WHERE cl.ContactDate BETWEEN @From AND @To;
    IF OBJECT_ID('dbo.Crm_Activity') IS NOT NULL
        EXEC sp_executesql N'INSERT #act SELECT cs.SaleName FROM dbo.Crm_Activity a
            CROSS APPLY dbo.fn_Kpi_CleanSale(a.SaleName) cs
            WHERE a.VoidAt IS NULL AND a.SaleName IS NOT NULL AND a.ActDate BETWEEN @From AND @To',
            N'@From DATE, @To DATE', @From = @From, @To = @To;
    INSERT #a
    SELECT SaleName, 'ACTIVITY', COUNT(*), COUNT(*), NULL FROM #act GROUP BY SaleName;

    /* XREFER : งานกลุ่ม 2 ที่ได้ PO และระบุผู้แนะนำ + ใบลงทะเบียนอบรมที่ระบุผู้แนะนำ (ไม่ผูก QN) */
    CREATE TABLE #xr (SaleName NVARCHAR(100), RefKey NVARCHAR(60));
    INSERT #xr SELECT DISTINCT ReferSale, QNNo FROM #w
    WHERE BizGroup = 'G2' AND ReferSale IS NOT NULL AND WonDate BETWEEN @From AND @To;

    /* ---- KPI ที่ใช้ตารางระบบอบรม / สินค้า : รันเมื่อมีตาราง (dynamic SQL กันไฟล์นี้ error ถ้ายังไม่ได้ติดตั้ง) ---- */
    IF OBJECT_ID('dbo.Tr_Registration') IS NOT NULL
        EXEC sp_executesql N'
        INSERT #xr
        SELECT cs.SaleName, N''TR'' + CAST(r.RegId AS NVARCHAR(20))
        FROM dbo.Tr_Registration r
        CROSS APPLY dbo.fn_Kpi_CleanSale(r.ReferSaleName) cs
        WHERE NULLIF(r.ReferSaleName, N'''') IS NOT NULL AND r.RegDate BETWEEN @From AND @To
          AND NOT EXISTS (SELECT 1 FROM #xr x WHERE x.RefKey = r.QuotationNo);',
        N'@From DATE, @To DATE', @From = @From, @To = @To;
    INSERT #a SELECT SaleName, 'XREFER', COUNT(DISTINCT RefKey), COUNT(DISTINCT RefKey), NULL
    FROM #xr WHERE SaleName <> @U GROUP BY SaleName;

    /* SEAT_FILL : KPI ทีม = ผู้เข้าอบรม ÷ ที่นั่ง ของรอบ Public ที่เริ่มในช่วง ให้เซลล์กลุ่ม 2 ทุกคน */
    IF OBJECT_ID('dbo.v_Tr_ClassSummary') IS NOT NULL
        EXEC sp_executesql N'
        ;WITH c AS (SELECT Pax = SUM(Pax), Seats = SUM(Seats) FROM dbo.v_Tr_ClassSummary
                    WHERE ClassType = ''P'' AND Status <> ''CANCEL'' AND StartDate BETWEEN @From AND @AsOf)
        INSERT #a
        SELECT p.SaleName, ''SEAT_FILL'', 100.0 * c.Pax / c.Seats, c.Pax, c.Seats
        FROM dbo.Kpi_SalesPerson p
        CROSS APPLY dbo.fn_Kpi_SaleGroupAt(p.SaleName, @To) g
        CROSS JOIN c
        WHERE p.IsActive = 1 AND g.GroupCode = ''G2'' AND c.Seats > 0;',
        N'@From DATE, @To DATE, @AsOf DATE', @From = @From, @To = @To, @AsOf = @AsOf;

    /* GP_PCT : กำไรขั้นต้น = สินค้า (Pd_SaleLine ตามใบแจ้งหนี้) + งานอื่นที่ได้ PO และมี Cost Details (v_Qt_MarginPct)
       งานสินค้า (BizNo 4) ไม่ใช้ Cost Details ของ QN เพื่อไม่นับซ้ำกับ Pd_SaleLine */
    CREATE TABLE #gp (SaleName NVARCHAR(100), GP DECIMAL(18,2), Sales DECIMAL(18,2));
    IF OBJECT_ID('dbo.Pd_SaleLine') IS NOT NULL
        EXEC sp_executesql N'
        INSERT #gp
        SELECT cs.SaleName, SUM(l.Qty * (l.UnitPrice - l.UnitCostAtSale)), SUM(l.Qty * l.UnitPrice)
        FROM dbo.Pd_SaleLine l
        CROSS APPLY dbo.fn_Kpi_CleanSale(l.SaleName) cs
        WHERE l.InvoiceDate BETWEEN @From AND @To
        GROUP BY cs.SaleName;',
        N'@From DATE, @To DATE', @From = @From, @To = @To;
    IF OBJECT_ID('dbo.v_Qt_MarginPct') IS NOT NULL
        EXEC sp_executesql N'
        INSERT #gp
        SELECT w.SaleName, SUM(w.WonAmount * m.GP / m.NetSales), SUM(w.WonAmount)
        FROM #w w JOIN dbo.v_Qt_MarginPct m ON m.QNNo = w.QNNo
        WHERE w.WonDate BETWEEN @From AND @To AND w.BizNo <> 4 AND m.NetSales > 0
        GROUP BY w.SaleName;',
        N'@From DATE, @To DATE', @From = @From, @To = @To;
    INSERT #a
    SELECT SaleName, 'GP_PCT', 100.0 * SUM(GP) / NULLIF(SUM(Sales), 0), SUM(GP), SUM(Sales)
    FROM #gp WHERE SaleName <> @U GROUP BY SaleName HAVING SUM(Sales) > 0;

    /* PIPE_COVER : มูลค่ารอ PO ÷ เป้า 3 เดือนถัดจาก @To (ภาพ ณ วันนี้ ใช้กับช่วงปัจจุบัน) */
    ;WITH pl AS (SELECT SaleName, Amt = SUM(OpenValue) FROM dbo.v_Kpi_Pipeline WHERE IsCurrent = 1 GROUP BY SaleName),
    tg AS (SELECT t.SaleName, Amt = SUM(t.TargetAmount) FROM dbo.Kpi_SalesTarget t
           WHERE DATEFROMPARTS(t.KpiYear, t.KpiMonth, 1) > EOMONTH(@To)
             AND DATEFROMPARTS(t.KpiYear, t.KpiMonth, 1) <= EOMONTH(DATEADD(MONTH, 3, @To))
           GROUP BY t.SaleName)
    INSERT #a
    SELECT tg.SaleName, 'PIPE_COVER', 100.0 * ISNULL(pl.Amt, 0) / tg.Amt, ISNULL(pl.Amt, 0), tg.Amt
    FROM tg LEFT JOIN pl ON pl.SaleName = tg.SaleName WHERE tg.Amt > 0;

    /* REORDER : ลูกค้าถึงรอบสั่งซ้ำในช่วง (ถึง @AsOf) ที่ได้ติดตามแล้ว (FollowStatus C/O/X) */
    IF OBJECT_ID('dbo.v_Pd_CustomerReorderDue') IS NOT NULL
        EXEC sp_executesql N'
        INSERT #a
        SELECT cs.SaleName, ''REORDER'',
               100.0 * SUM(CASE WHEN r.FollowStatus IS NOT NULL THEN 1 ELSE 0 END) / COUNT(*),
               SUM(CASE WHEN r.FollowStatus IS NOT NULL THEN 1 ELSE 0 END), COUNT(*)
        FROM dbo.v_Pd_CustomerReorderDue r
        CROSS APPLY dbo.fn_Kpi_CleanSale(r.SaleName) cs
        WHERE r.DueDate BETWEEN @From AND @AsOf
        GROUP BY cs.SaleName;',
        N'@From DATE, @AsOf DATE', @From = @From, @AsOf = @AsOf;

    /* Admin : ยอดทั้งฝ่ายเทียบปีก่อน และใบรับรองที่ส่งแล้วถูกทำเป็นโมฆะ ให้ทุกคนในกลุ่ม Admin */
    DECLARE @curAmt DECIMAL(18,2) = (SELECT SUM(WonAmount) FROM #w WHERE WonDate BETWEEN @From AND @To);
    DECLARE @prevAmt DECIMAL(18,2) = (SELECT SUM(WonAmount) FROM #w WHERE WonDate BETWEEN DATEADD(YEAR, -1, @From) AND DATEADD(YEAR, -1, @To));
    IF @prevAmt > 0
        INSERT #a
        SELECT p.SaleName, 'AD_ORDER', 100.0 * (ISNULL(@curAmt, 0) - @prevAmt) / @prevAmt, ISNULL(@curAmt, 0), @prevAmt
        FROM dbo.Kpi_SalesPerson p
        CROSS APPLY dbo.fn_Kpi_SaleGroupAt(p.SaleName, @To) g
        WHERE p.IsActive = 1 AND g.GroupCode IN ('AD', 'A2');
    IF OBJECT_ID('dbo.St_CertDelivery') IS NOT NULL
        INSERT #a
        SELECT p.SaleName, 'AD_CERT', 100.0 * v.Bad / v.AllN, v.Bad, v.AllN
        FROM dbo.Kpi_SalesPerson p
        CROSS APPLY dbo.fn_Kpi_SaleGroupAt(p.SaleName, @To) g
        CROSS JOIN (
            SELECT AllN = COUNT(*), Bad = SUM(CASE WHEN IsVoid = 1 THEN 1 ELSE 0 END)
            FROM dbo.St_CertDelivery WHERE SentDate BETWEEN @From AND @To
        ) v
        WHERE p.IsActive = 1 AND g.GroupCode IN ('AD', 'A2') AND v.AllN > 0;

    /* เหตุการณ์ที่บันทึกเอง : ไม่มีแถว = ยังไม่คิดคะแนน  อัตราคืนคิดเมื่อคนนั้นมีใบแจ้งหนี้สินค้า */
    IF OBJECT_ID('dbo.Kpi_ProcessLog') IS NOT NULL
    BEGIN
        INSERT #a
        SELECT l.SaleName, l.KpiCode,
               100.0 * SUM(CASE WHEN l.Passed = 1 THEN 1 ELSE 0 END) / COUNT(*),
               SUM(CASE WHEN l.Passed = 1 THEN 1 ELSE 0 END), COUNT(*)
        FROM dbo.Kpi_ProcessLog l
        WHERE l.EventDate BETWEEN @From AND @To
          AND l.KpiCode IN ('AD_WALK','AD_MEET','AD_INFO','AD_GEAR','AD_OSR','AD_TRAIN')
        GROUP BY l.SaleName, l.KpiCode;

        INSERT #a
        SELECT s.SaleName, 'RTN_RATE', 100.0 * ISNULL(r.N, 0) / s.InvN, ISNULL(r.N, 0), s.InvN
        FROM (
            SELECT SaleName, InvN = COUNT(DISTINCT InvKey) FROM #bill
            WHERE BizNo = 4 AND InvDate BETWEEN @From AND @To
            GROUP BY SaleName
        ) s
        LEFT JOIN (
            SELECT SaleName, N = COUNT(*) FROM dbo.Kpi_ProcessLog
            WHERE KpiCode = 'RTN_RATE' AND EventDate BETWEEN @From AND @To
            GROUP BY SaleName
        ) r ON r.SaleName = s.SaleName
        WHERE s.InvN > 0;
    END

    IF @SaleName IS NOT NULL DELETE #a WHERE SaleName <> @SaleName;
    /* ถ้าผู้เรียกสร้าง #KpiActual ไว้ (sp_Kpi_Scorecard) ให้ส่งผลลงตารางนั้น เพราะ INSERT ... EXEC ซ้อนกันไม่ได้ */
    IF OBJECT_ID('tempdb..#KpiActual') IS NOT NULL
        INSERT #KpiActual (SaleName, KpiCode, ActualValue, Numerator, Denominator) SELECT SaleName, KpiCode, ActualValue, Numerator, Denominator FROM #a;
    ELSE
        SELECT * FROM #a;
END;
GO

/* ---------------------------------------------------------------------
   5) Scorecard : คะแนนต่อ KPI = min(ค่าจริง/เป้า, 1.2) × น้ำหนัก  (KPI แบบ L ใช้ เป้า/ค่าจริง)
      ใช้ชุด KPI ของกลุ่มเซลล์ ณ วันสิ้นช่วง (Kpi_GroupKpi) ไม่พบกลุ่ม = กลุ่ม 1
      คะแนนรวม = ผลรวมคะแนน ÷ ผลรวมน้ำหนักของ KPI ที่มีข้อมูล × 100
      เกรด A ≥ 95, B ≥ 85, C ≥ 70, D < 70  (ให้เกรดเมื่อน้ำหนักที่มีข้อมูล ≥ 50)
      สิทธิ์ : SALES_MGR / GM / MD เห็นทุกคน, SALE เห็นเฉพาะของตัวเอง (Sys_UserRole.SaleName)
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_Scorecard
    @From DATE, @To DATE, @Login NVARCHAR(128) = NULL, @SaleName NVARCHAR(100) = NULL,
    @GroupCode CHAR(2) = NULL                  -- NULL = ทุกกลุ่ม
AS
BEGIN
    SET NOCOUNT ON;
    SET @Login = ISNULL(@Login, SUSER_SNAME());
    IF dbo.fn_CanViewSalesDashboard(@Login) = 0
    BEGIN
        SELECT @SaleName = SaleName FROM dbo.Sys_UserRole WHERE LoginName = @Login AND RoleCode = 'SALE' AND IsActive = 1;
        IF @SaleName IS NULL THROW 50110, N'ไม่มีสิทธิ์ดู KPI ของเซลล์', 1;
    END;

    DECLARE @Months DECIMAL(9,4) = (DATEDIFF(DAY, @From, @To) + 1) / 365.25 * 12;
    DECLARE @Y SMALLINT = YEAR(@To);

    CREATE TABLE #KpiActual (SaleName NVARCHAR(100), KpiCode VARCHAR(20), ActualValue DECIMAL(18,2), Numerator DECIMAL(18,2), Denominator DECIMAL(18,2));
    EXEC dbo.sp_Kpi_Actual @From = @From, @To = @To, @SaleName = @SaleName;

    ;WITH s AS (
        SELECT x.SaleName, GroupCode = ISNULL(g.GroupCode, 'G1')
        FROM (SELECT DISTINCT SaleName FROM #KpiActual WHERE SaleName <> N'(ไม่ระบุ)'
              UNION
              SELECT p.SaleName FROM dbo.Kpi_SalesPerson p
              CROSS APPLY dbo.fn_Kpi_SaleGroupAt(p.SaleName, @To) ag
              WHERE p.IsActive = 1 AND ag.GroupCode IN ('AD', 'A2')) x
        OUTER APPLY dbo.fn_Kpi_SaleGroupAt(x.SaleName, @To) g),
    k AS (
        SELECT s.SaleName, s.GroupCode, d.KpiCode, d.Category, d.KpiName, d.Unit, d.Direction, d.SortNo,
               /* เป้า 0 ของอัตราคืนสินค้าต้องคิดคะแนนได้ : ไม่คืนได้ 120% ของน้ำหนัก มีคืนแล้วคะแนนข้อนี้เป็น 0 */
               TargetValue = CASE WHEN d.KpiCode = 'RTN_RATE'
                                  THEN COALESCE(t1.TargetValue, t2.TargetValue, gk.TargetValue, d.DefaultTarget)
                                  ELSE NULLIF(COALESCE(t1.TargetValue, t2.TargetValue, gk.TargetValue, d.DefaultTarget), 0) END
                             * CASE WHEN d.KpiCode IN ('NEW_CUST','XSELL') THEN @Months / 12
                                    WHEN d.KpiCode = 'ACTIVITY' THEN @Months ELSE 1 END,
               Weight      = COALESCE(t1.Weight, gk.Weight),
               a.ActualValue, a.Numerator, a.Denominator
        FROM s
        JOIN dbo.Kpi_GroupKpi   gk ON gk.GroupCode = s.GroupCode
        JOIN dbo.Kpi_Definition d  ON d.KpiCode = gk.KpiCode AND d.IsActive = 1
        LEFT JOIN dbo.Kpi_Target t1 ON t1.KpiYear = @Y AND t1.SaleName = s.SaleName AND t1.KpiCode = d.KpiCode
        LEFT JOIN dbo.Kpi_Target t2 ON t2.KpiYear = @Y AND t2.SaleName = N'*'       AND t2.KpiCode = d.KpiCode
        LEFT JOIN #KpiActual a ON a.SaleName = s.SaleName AND a.KpiCode = d.KpiCode
        WHERE @GroupCode IS NULL OR s.GroupCode = @GroupCode),
    sc AS (
        SELECT k.*,
               Ratio = CASE WHEN ActualValue IS NULL OR TargetValue IS NULL THEN NULL
                            WHEN Direction = 'H' THEN ActualValue / TargetValue
                            WHEN ActualValue <= 0 THEN 1.2
                            ELSE TargetValue / ActualValue END
        FROM k)
    SELECT SaleName, GroupCode, KpiCode, Category, KpiName, Unit, Direction, SortNo, TargetValue, Weight, ActualValue, Numerator, Denominator,
           Score = CAST(CASE WHEN Ratio IS NULL THEN NULL WHEN Ratio > 1.2 THEN 1.2 ELSE Ratio END * Weight AS DECIMAL(9,2))
    INTO #sc FROM sc;

    /* เรียกจาก sp_Kpi_CloseMonth : ส่งผลลง #KpiScore แล้วจบ */
    IF OBJECT_ID('tempdb..#KpiScore') IS NOT NULL
    BEGIN
        INSERT #KpiScore (SaleName, GroupCode, KpiCode, TargetValue, Weight, ActualValue, Numerator, Denominator, Score)
        SELECT SaleName, GroupCode, KpiCode, TargetValue, Weight, ActualValue, Numerator, Denominator, Score FROM #sc;
        RETURN;
    END;

    /* ผลรายตัว */
    SELECT * FROM #sc ORDER BY GroupCode, SaleName, SortNo;

    /* สรุปต่อคน */
    ;WITH t AS (
        SELECT SaleName, GroupCode,
               Pct = 100.0 * SUM(Score) / NULLIF(SUM(CASE WHEN Score IS NOT NULL THEN Weight END), 0),
               WeightUsed = SUM(CASE WHEN Score IS NOT NULL THEN Weight END)
        FROM #sc WHERE Weight > 0 GROUP BY SaleName, GroupCode)
    SELECT SaleName, GroupCode, TotalScore = CAST(Pct AS DECIMAL(6,1)), WeightUsed,
           Grade = CASE WHEN ISNULL(WeightUsed, 0) < 50 THEN NULL      -- ข้อมูลน้อยเกินไป ยังไม่ให้เกรด
                        WHEN Pct >= 95 THEN 'A' WHEN Pct >= 85 THEN 'B' WHEN Pct >= 70 THEN 'C' ELSE 'D' END
    FROM t ORDER BY GroupCode, TotalScore DESC;
END;
GO

/* ---------------------------------------------------------------------
   6) ปิดผลรายเดือน (SQL Agent วันที่ 1 ของทุกเดือน : ปิดเดือนก่อน)
      EXEC dbo.sp_Kpi_CloseMonth @Year = 2026, @Month = 11;
   --------------------------------------------------------------------- */
IF OBJECT_ID('dbo.Kpi_Snapshot') IS NULL
CREATE TABLE dbo.Kpi_Snapshot (
    KpiYear     SMALLINT      NOT NULL,
    KpiMonth    TINYINT       NOT NULL,
    SaleName    NVARCHAR(100) NOT NULL,
    KpiCode     VARCHAR(20)   NOT NULL,
    TargetValue DECIMAL(18,2) NULL,
    ActualValue DECIMAL(18,2) NULL,
    Numerator   DECIMAL(18,2) NULL,
    Denominator DECIMAL(18,2) NULL,
    Weight      DECIMAL(5,2)  NULL,
    Score       DECIMAL(9,2)  NULL,
    ClosedBy    NVARCHAR(100) NOT NULL DEFAULT SUSER_SNAME(),
    ClosedAt    DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT PK_Kpi_Snapshot PRIMARY KEY (KpiYear, KpiMonth, SaleName, KpiCode)
);
GO
IF COL_LENGTH('dbo.Kpi_Snapshot','GroupCode') IS NULL
    ALTER TABLE dbo.Kpi_Snapshot ADD GroupCode CHAR(2) NULL;      -- กลุ่มของเซลล์ ณ เดือนที่ปิด
GO
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_CloseMonth @Year SMALLINT, @Month TINYINT, @Login NVARCHAR(128) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @From DATE = DATEFROMPARTS(@Year, @Month, 1);
    DECLARE @To   DATE = EOMONTH(@From);
    CREATE TABLE #KpiScore (SaleName NVARCHAR(100), GroupCode CHAR(2), KpiCode VARCHAR(20), TargetValue DECIMAL(18,2), Weight DECIMAL(5,2),
                            ActualValue DECIMAL(18,2), Numerator DECIMAL(18,2), Denominator DECIMAL(18,2), Score DECIMAL(9,2));
    EXEC dbo.sp_Kpi_Scorecard @From = @From, @To = @To, @Login = @Login;
    BEGIN TRAN;
    DELETE dbo.Kpi_Snapshot WHERE KpiYear = @Year AND KpiMonth = @Month;
    INSERT dbo.Kpi_Snapshot (KpiYear, KpiMonth, SaleName, GroupCode, KpiCode, TargetValue, ActualValue, Numerator, Denominator, Weight, Score)
    SELECT @Year, @Month, SaleName, GroupCode, KpiCode, TargetValue, ActualValue, Numerator, Denominator, Weight, Score FROM #KpiScore;
    COMMIT;
END;
GO

/* ---------------------------------------------------------------------
   8) เป้าอบรมใช้ที่เดียวกับเป้ายอดขาย
      - อัตราเติบโตของอบรม : Tr_Setting.TargetGrowthPct (sp_Kpi_GenerateSalesTarget อ่านค่านี้)
      - เป้ารายเดือน : Kpi_SalesTarget BizNo 3 (รวมทุกเซลล์) แทนการคำนวณแยกในระบบอบรม
      ถ้ารัน Training_Management.sql ซ้ำภายหลัง ให้รันส่วนนี้อีกครั้ง (sp_Tr_TargetProgress จะถูกทับเป็นแบบเดิม)
   --------------------------------------------------------------------- */
CREATE OR ALTER VIEW dbo.v_Kpi_TrainingTarget
AS
SELECT KpiYear, KpiMonth, Target = SUM(TargetAmount), Sales = COUNT(DISTINCT SaleName)
FROM dbo.Kpi_SalesTarget WHERE BizNo = 3
GROUP BY KpiYear, KpiMonth;
GO
IF OBJECT_ID('dbo.v_Tr_RevenueMonthly') IS NOT NULL
EXEC (N'CREATE OR ALTER PROCEDURE dbo.sp_Tr_TargetProgress @Year INT
AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @g DECIMAL(6,2) = ISNULL((SELECT TRY_CAST(SettingValue AS DECIMAL(6,2)) FROM dbo.Tr_Setting WHERE SettingKey = ''TargetGrowthPct''), 10) / 100.0;
  DECLARE @useKpi BIT = CASE WHEN EXISTS (SELECT 1 FROM dbo.v_Kpi_TrainingTarget WHERE KpiYear = @Year) THEN 1 ELSE 0 END;
  ;WITH mo AS (SELECT Mo FROM (VALUES (1),(2),(3),(4),(5),(6),(7),(8),(9),(10),(11),(12)) v (Mo)),
  r AS (SELECT m.Mo,
               Prev      = SUM(CASE WHEN m.Yr = @Year - 1 THEN m.Revenue END),
               Delivered = SUM(CASE WHEN m.Yr = @Year THEN m.Delivered END),
               Booked    = SUM(CASE WHEN m.Yr = @Year THEN m.Booked END),
               FromCalSale = SUM(CASE WHEN m.Yr = @Year AND m.Source = ''SALE'' THEN m.Revenue END)
        FROM dbo.v_Tr_RevenueMonthly m WHERE m.Yr IN (@Year - 1, @Year) GROUP BY m.Mo)
  SELECT mo.Mo,
         Target      = CASE WHEN @useKpi = 1 THEN ISNULL(k.Target, 0) ELSE ISNULL(r.Prev, 0) * (1 + @g) END,
         Delivered   = ISNULL(r.Delivered, 0),
         Booked      = ISNULL(r.Booked, 0),
         FromCalSale = ISNULL(r.FromCalSale, 0),
         TargetSource = CASE WHEN @useKpi = 1 THEN ''Kpi_SalesTarget'' ELSE ''ยอดปีก่อน × Tr_Setting'' END
  FROM mo
  LEFT JOIN r ON r.Mo = mo.Mo
  LEFT JOIN dbo.v_Kpi_TrainingTarget k ON k.KpiYear = @Year AND k.KpiMonth = mo.Mo
  WHERE r.Mo IS NOT NULL OR k.KpiMonth IS NOT NULL
  ORDER BY mo.Mo;
END;');
GO

/* ---------------------------------------------------------------------
   9) ตรวจข้อมูลก่อนใช้ KPI จริง  EXEC dbo.sp_Kpi_DataCheck;
      1 แถว = 1 ปัญหา  Severity : HIGH ทำให้ตัวเลขผิด / MED ทำให้ KPI บางตัวว่าง / LOW ควรแก้
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_DataCheck @Months INT = 24
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Since DATE = DATEADD(MONTH, -@Months, CAST(GETDATE() AS DATE));
    DECLARE @U NVARCHAR(20) = N'(ไม่ระบุ)';
    SELECT QNNo, QNSale, BizNo, BizGroup, QStatus, CustomerID, PODate, SubmitDate, ControlBy
    INTO #q FROM dbo.v_Kpi_Quotation WHERE ISNULL(SubmitDate, PODate) >= @Since;

    SELECT Severity, CheckCode, Item, N, HowToFix FROM (
    /* 1. Subject ที่ไม่อยู่ใน CL_SalesSubject : ไม่ถูกนับใน KPI เลย (Rental ตั้งใจไม่นับ ส่วนอื่นตรวจว่าลืมใส่หรือไม่) */
    SELECT Severity = 'MED', CheckCode = 'SUBJECT_NOT_COUNTED', Item = CAST(ISNULL(l.Subject, N'(ว่าง)') AS NVARCHAR(200)), N = COUNT(*),
           HowToFix = N'ถ้าเป็นงานขายหลัก เพิ่มใน CL_SalesSubject พร้อม SortNo (1 Cal 2 Repair 3 Training 4 Product)'
    FROM dbo.v_Qt_QuotationList l
    WHERE ISNULL(l.SubmitDate, l.PODate) >= @Since AND l.QStatus NOT IN ('DRAFT','CANCELLED')
      AND NOT EXISTS (SELECT 1 FROM dbo.CL_SalesSubject s WHERE s.Subject = l.Subject)
    GROUP BY l.Subject
    UNION ALL
    SELECT 'HIGH', 'BIZ_NO_INVALID', CAST(s.Subject AS NVARCHAR(200)) + N' SortNo=' + ISNULL(CAST(s.SortNo AS NVARCHAR(10)), N'NULL'), 1,
           N'SortNo ใน CL_SalesSubject ต้องเป็น 1–4 (ไม่ถูกต้อง = นับเป็นกลุ่ม 2)'
    FROM dbo.CL_SalesSubject s WHERE ISNULL(s.SortNo, 0) NOT BETWEEN 1 AND 4
    UNION ALL
    /* 2. ชื่อ Sale ในใบเสนอราคาที่ไม่อยู่ในทะเบียน */
    SELECT 'HIGH', 'SALE_UNKNOWN', q.QNSale + N'  (พิมพ์ว่า ' + MIN(ISNULL(q.ControlBy, N'')) + N')', COUNT(*),
           N'เพิ่มใน Kpi_SaleAlias ให้ชี้ไปชื่อมาตรฐาน หรือรัน sp_Kpi_SyncSalesPerson'
    FROM #q q WHERE q.QNSale <> @U AND NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson p WHERE p.SaleName = q.QNSale)
    GROUP BY q.QNSale
    UNION ALL
    SELECT 'MED', 'SALE_BLANK', N'QN ที่ไม่มีชื่อ Sale', COUNT(*), N'ใส่ ControlBy ในใบเสนอราคา'
    FROM #q q WHERE q.QNSale = @U HAVING COUNT(*) > 0
    UNION ALL
    /* 3. เซลล์ที่ไม่มีกลุ่ม ณ วันนี้ */
    SELECT 'HIGH', 'SALE_NO_GROUP', p.SaleName, 1, N'เพิ่มแถวใน Kpi_SalesPersonGroup (G1 หรือ G2)'
    FROM dbo.Kpi_SalesPerson p
    WHERE p.IsActive = 1 AND NOT EXISTS (SELECT 1 FROM dbo.fn_Kpi_SaleGroupAt(p.SaleName, CAST(GETDATE() AS DATE)))
    UNION ALL
    /* 4. เซลล์ตัวอย่างที่ยังไม่ได้แก้เป็นชื่อจริง / ยังไม่มี SaleID (โอนลูกค้าไม่ได้) */
    SELECT 'MED', 'SALE_PLACEHOLDER', p.SaleName, 1, N'แก้ sales A / sales B เป็นชื่อจริงตามที่ใช้ในใบเสนอราคา'
    FROM dbo.Kpi_SalesPerson p WHERE p.SaleName IN (N'sales A', N'sales B')
    UNION ALL
    SELECT 'LOW', 'SALE_NO_ID', p.SaleName, 1, N'ใส่ SaleID (รหัสใน Cus_Party) เพื่อใช้โอนลูกค้า / CSAT ที่ไม่มี QN'
    FROM dbo.Kpi_SalesPerson p WHERE p.IsActive = 1 AND p.SaleID IS NULL AND p.SaleName NOT IN (N'sales A', N'sales B')
    UNION ALL
    /* 5. QN ได้งานแต่ไม่มีวันที่ PO : ยอดไปตกเดือนของ Invoice/Submit */
    SELECT 'MED', 'WON_NO_PODATE', q.QNSale, COUNT(*), N'ใส่ PODate (และ PONo) ในใบเสนอราคาที่ได้งาน'
    FROM #q q WHERE q.QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') AND q.PODate IS NULL
    GROUP BY q.QNSale
    UNION ALL
    /* 6. ลูกค้าที่ซื้อซ่อม/อบรม/สินค้า แต่ยังไม่มีผู้ดูแลกลุ่ม 2 */
    SELECT 'LOW', 'CUST_NO_G2_OWNER', CAST(x.CustomerID AS NVARCHAR(200)), x.N,
           N'กำหนดผู้ดูแลกลุ่ม 2 ด้วย sp_Cus_SetGroupSale (ไม่กำหนดก็ได้ ยอดจะนับตาม Sale ของ QN)'
    FROM (SELECT q.CustomerID, N = COUNT(*) FROM #q q
          WHERE q.BizGroup = 'G2' AND q.QStatus IN ('PO_RECEIVED','PARTIAL_PO','JOB_RECEIVED','INVOICED') AND q.CustomerID IS NOT NULL
          GROUP BY q.CustomerID) x
    WHERE NOT EXISTS (SELECT 1 FROM dbo.Cus_GroupSale g JOIN dbo.Cus_Party p ON p.PartyID = g.PartyID
                      WHERE p.CustomerNo = x.CustomerID AND g.GroupCode = 'G2')
    UNION ALL
    /* 7. งานกลุ่ม 2 ที่ Sale กลุ่ม 1 ออก QN : ควรใส่ ReferSaleName และให้กลุ่ม 2 เป็นเจ้าของ หรือยืนยันว่าถูกต้อง */
    SELECT 'LOW', 'G2_BY_G1_SALE', q.QNSale, COUNT(*), N'ตรวจว่าใครควรได้ยอด ถ้า Sale กลุ่ม 1 แนะนำงาน ให้ใส่ ReferSaleName'
    FROM #q q
    OUTER APPLY dbo.fn_Kpi_SaleGroupAt(q.QNSale, ISNULL(q.SubmitDate, q.PODate)) g
    WHERE q.BizGroup = 'G2' AND ISNULL(g.GroupCode, 'G1') = 'G1' AND q.QNSale <> @U
    GROUP BY q.QNSale
    UNION ALL
    /* 8. น้ำหนักรวมของกลุ่มไม่เท่ากับ 100 */
    SELECT 'HIGH', 'WEIGHT_SUM', GroupCode + N' = ' + CAST(SUM(Weight) AS NVARCHAR(20)), 1, N'ปรับ Kpi_GroupKpi.Weight ให้รวม 100'
    FROM dbo.Kpi_GroupKpi GROUP BY GroupCode HAVING SUM(Weight) <> 100
    UNION ALL
    /* 9. ปีปัจจุบันยังไม่มีเป้ายอดขาย */
    SELECT 'HIGH', 'NO_SALES_TARGET', CAST(YEAR(GETDATE()) AS NVARCHAR(10)), 1, N'EXEC sp_Kpi_GenerateSalesTarget @Year = ปีนี้'
    WHERE NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesTarget WHERE KpiYear = YEAR(GETDATE()))
    ) r
    ORDER BY CASE Severity WHEN 'HIGH' THEN 1 WHEN 'MED' THEN 2 ELSE 3 END, CheckCode, N DESC;
END;
GO


/* ---------------------------------------------------------------------
   10) Pipeline เทียบเป้า  EXEC dbo.sp_Kpi_Pipeline;            -- 3 เดือนถัดไป ทุกคน
       ชุดที่ 1 : รายคน รายเดือน  เป้า / ได้แล้ว / คาดการณ์ (ForecastDate รายบรรทัดใน Quotation Calibration) / ส่วนที่ยังขาด
       ชุดที่ 2 : รายคน  Pipeline ปัจจุบัน (≤ 90 วัน) ÷ เป้า 3 เดือน = PIPE_COVER
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_Pipeline @AsOf DATE = NULL, @Months TINYINT = 3, @SaleName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET @AsOf = ISNULL(@AsOf, CAST(GETDATE() AS DATE));
    DECLARE @M0 DATE = DATEFROMPARTS(YEAR(@AsOf), MONTH(@AsOf), 1);
    CREATE TABLE #m (MStart DATE PRIMARY KEY);
    DECLARE @i INT = 0;
    WHILE @i < @Months BEGIN INSERT #m VALUES (DATEADD(MONTH, @i, @M0)); SET @i += 1; END;

    CREATE TABLE #fc (SaleName NVARCHAR(100), MStart DATE, Amt DECIMAL(18,2));
    IF OBJECT_ID('dbo.v_Qt_Forecast') IS NOT NULL
        EXEC sp_executesql N'
        INSERT #fc
        SELECT cs.SaleName, CAST(f.ForecastMonth + ''-01'' AS DATE), SUM(f.ForecastValue)
        FROM dbo.v_Qt_Forecast f CROSS APPLY dbo.fn_Kpi_CleanSale(f.ControlBy) cs
        GROUP BY cs.SaleName, f.ForecastMonth;';

    ;WITH tg AS (SELECT SaleName, MStart = DATEFROMPARTS(KpiYear, KpiMonth, 1), Amt = SUM(TargetAmount)
                 FROM dbo.Kpi_SalesTarget GROUP BY SaleName, KpiYear, KpiMonth),
    wn AS (SELECT SaleName, MStart = DATEFROMPARTS(YEAR(WonDate), MONTH(WonDate), 1), Amt = SUM(WonAmount)
           FROM dbo.v_Kpi_Won WHERE WonDate >= @M0 GROUP BY SaleName, YEAR(WonDate), MONTH(WonDate)),
    who AS (SELECT SaleName FROM tg UNION SELECT SaleName FROM wn UNION SELECT SaleName FROM #fc)
    SELECT w.SaleName, Mon = CONVERT(CHAR(7), m.MStart, 126),
           Target   = ISNULL(t.Amt, 0),
           Won      = ISNULL(n.Amt, 0),
           Forecast = ISNULL(f.Amt, 0),
           Gap      = ISNULL(t.Amt, 0) - ISNULL(n.Amt, 0) - ISNULL(f.Amt, 0)
    FROM (SELECT DISTINCT SaleName FROM who WHERE SaleName <> N'(ไม่ระบุ)' AND (@SaleName IS NULL OR SaleName = @SaleName)) w
    CROSS JOIN #m m
    LEFT JOIN tg t ON t.SaleName = w.SaleName AND t.MStart = m.MStart
    LEFT JOIN wn n ON n.SaleName = w.SaleName AND n.MStart = m.MStart
    LEFT JOIN (SELECT SaleName, MStart, Amt = SUM(Amt) FROM #fc GROUP BY SaleName, MStart) f ON f.SaleName = w.SaleName AND f.MStart = m.MStart
    WHERE t.Amt IS NOT NULL OR n.Amt IS NOT NULL OR f.Amt IS NOT NULL
    ORDER BY w.SaleName, m.MStart;

    ;WITH pl AS (SELECT SaleName, QN = COUNT(*), Amt = SUM(OpenValue), Old = SUM(CASE WHEN IsCurrent = 0 THEN OpenValue ELSE 0 END)
                 FROM dbo.v_Kpi_Pipeline GROUP BY SaleName),
    tg AS (SELECT SaleName, Amt = SUM(TargetAmount) FROM dbo.Kpi_SalesTarget
           WHERE DATEFROMPARTS(KpiYear, KpiMonth, 1) > EOMONTH(@AsOf) AND DATEFROMPARTS(KpiYear, KpiMonth, 1) <= EOMONTH(DATEADD(MONTH, 3, @AsOf))
           GROUP BY SaleName)
    SELECT SaleName = COALESCE(pl.SaleName, tg.SaleName), OpenQN = ISNULL(pl.QN, 0),
           PipelineCurrent = ISNULL(pl.Amt, 0) - ISNULL(pl.Old, 0), PipelineOver90 = ISNULL(pl.Old, 0),
           Target3M = tg.Amt,
           CoverPct = CAST(100.0 * (ISNULL(pl.Amt, 0) - ISNULL(pl.Old, 0)) / NULLIF(tg.Amt, 0) AS DECIMAL(7,1))
    FROM pl FULL JOIN tg ON tg.SaleName = pl.SaleName
    WHERE COALESCE(pl.SaleName, tg.SaleName) <> N'(ไม่ระบุ)' AND (@SaleName IS NULL OR COALESCE(pl.SaleName, tg.SaleName) = @SaleName)
    ORDER BY CoverPct;
END;
GO

/* ---------------------------------------------------------------------
   11) บันทึกข้อมูลคุณภาพ (หน้าจอ Sales KPI/KPI_Data_Entry.html)
   --------------------------------------------------------------------- */
/* แบบสอบถามความพึงพอใจ : @SurveyID NULL = เพิ่มใหม่ */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_SaveCsat
    @SurveyID INT = NULL, @SurveyDate DATE, @CustomerID NVARCHAR(20), @ScoreOverall TINYINT,
    @ScoreSales TINYINT = NULL, @ScoreNPS TINYINT = NULL, @QNNo NVARCHAR(30) = NULL, @ReceiveNo NVARCHAR(30) = NULL,
    @SaleName NVARCHAR(100) = NULL, @Channel VARCHAR(10) = 'EMAIL', @Comment NVARCHAR(1000) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF NULLIF(@SaleName, N'') IS NOT NULL SELECT @SaleName = SaleName FROM dbo.fn_Kpi_CleanSale(@SaleName);
    IF @SurveyID IS NULL
    BEGIN
        INSERT dbo.Kpi_CsatSurvey (SurveyDate, CustomerID, SaleName, QNNo, ReceiveNo, Channel, ScoreOverall, ScoreSales, ScoreNPS, Comment, CreatedBy)
        VALUES (@SurveyDate, @CustomerID, NULLIF(@SaleName, N''), NULLIF(@QNNo, N''), NULLIF(@ReceiveNo, N''), @Channel, @ScoreOverall, @ScoreSales, @ScoreNPS, @Comment, @UserName);
        SET @SurveyID = SCOPE_IDENTITY();
    END
    ELSE
        UPDATE dbo.Kpi_CsatSurvey SET SurveyDate = @SurveyDate, CustomerID = @CustomerID, SaleName = NULLIF(@SaleName, N''), QNNo = NULLIF(@QNNo, N''),
               ReceiveNo = NULLIF(@ReceiveNo, N''), Channel = @Channel, ScoreOverall = @ScoreOverall, ScoreSales = @ScoreSales,
               ScoreNPS = @ScoreNPS, Comment = @Comment
        WHERE SurveyID = @SurveyID;
    SELECT * FROM dbo.Kpi_CsatSurvey WHERE SurveyID = @SurveyID;
END;
GO
/* ข้อร้องเรียน : @ComplaintID NULL = รับเรื่องใหม่  ปิดเรื่อง (CLOSED) ต้องระบุว่าเกิดจาก Sale หรือไม่
   IsSalesCaused NULL ตอนปิด = ใช้ค่าเริ่มต้นของหมวด (Kpi_ComplaintCategory.IsSalesDefault) */
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_SaveComplaint
    @ComplaintID INT = NULL, @ReceivedDate DATE, @CustomerID NVARCHAR(20), @CategoryCode VARCHAR(20), @Description NVARCHAR(1000),
    @ComplaintNo NVARCHAR(30) = NULL, @QNNo NVARCHAR(30) = NULL, @ReceiveNo NVARCHAR(30) = NULL, @SaleName NVARCHAR(100) = NULL,
    @IsSalesCaused BIT = NULL, @RootCause NVARCHAR(1000) = NULL, @Correction NVARCHAR(1000) = NULL,
    @Status VARCHAR(10) = 'OPEN', @ClosedDate DATE = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF NULLIF(@SaleName, N'') IS NOT NULL SELECT @SaleName = SaleName FROM dbo.fn_Kpi_CleanSale(@SaleName);
    IF @Status = 'CLOSED'
    BEGIN
        IF @IsSalesCaused IS NULL SELECT @IsSalesCaused = IsSalesDefault FROM dbo.Kpi_ComplaintCategory WHERE CategoryCode = @CategoryCode;
        IF NULLIF(@RootCause, N'') IS NULL THROW 50140, N'ปิดข้อร้องเรียนต้องระบุสาเหตุ (Root cause)', 1;
        SET @ClosedDate = ISNULL(@ClosedDate, CAST(GETDATE() AS DATE));
    END;
    IF @ComplaintID IS NULL
    BEGIN
        INSERT dbo.Kpi_Complaint (ComplaintNo, ReceivedDate, CustomerID, QNNo, ReceiveNo, CategoryCode, IsSalesCaused, SaleName,
                                  Description, RootCause, Correction, Status, ClosedDate, CreatedBy)
        VALUES (@ComplaintNo, @ReceivedDate, @CustomerID, NULLIF(@QNNo, N''), NULLIF(@ReceiveNo, N''), @CategoryCode, @IsSalesCaused, NULLIF(@SaleName, N''),
                @Description, @RootCause, @Correction, @Status, @ClosedDate, @UserName);
        SET @ComplaintID = SCOPE_IDENTITY();
    END
    ELSE
        UPDATE dbo.Kpi_Complaint SET ComplaintNo = @ComplaintNo, ReceivedDate = @ReceivedDate, CustomerID = @CustomerID, QNNo = NULLIF(@QNNo, N''),
               ReceiveNo = NULLIF(@ReceiveNo, N''), CategoryCode = @CategoryCode, IsSalesCaused = @IsSalesCaused, SaleName = NULLIF(@SaleName, N''),
               Description = @Description, RootCause = @RootCause, Correction = @Correction, Status = @Status, ClosedDate = @ClosedDate
        WHERE ComplaintID = @ComplaintID;
    SELECT * FROM dbo.Kpi_Complaint WHERE ComplaintID = @ComplaintID;
END;
GO
/* ผู้แนะนำงาน (เครดิตขายข้ามกลุ่ม) : หน้า Quotation Calibration ช่อง "ผู้แนะนำ"  ส่ง NULL = ล้าง */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_SetReferSale @QNNo NVARCHAR(30), @ReferSaleName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @n NVARCHAR(100);
    IF NULLIF(@ReferSaleName, N'') IS NOT NULL
    BEGIN
        SELECT @n = SaleName FROM dbo.fn_Kpi_CleanSale(@ReferSaleName);
        IF NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson WHERE SaleName = @n) THROW 50141, N'ไม่พบชื่อผู้แนะนำในทะเบียนเซลล์', 1;
        IF EXISTS (SELECT 1 FROM dbo.Qt_Quotation q CROSS APPLY dbo.fn_Kpi_CleanSale(q.ControlBy) c WHERE q.QNNo = @QNNo AND c.SaleName = @n)
            THROW 50142, N'ผู้แนะนำต้องไม่ใช่ Sale ที่ออกใบเสนอราคา', 1;
    END;
    UPDATE dbo.Qt_Quotation SET ReferSaleName = @n WHERE QNNo = @QNNo;
END;
GO

/* ---------------------------------------------------------------------
   12) งานอัตโนมัติ (สร้าง Job ด้วย Database/SQL_Agent_Jobs.sql)
       ทุกคืน  : sp_CL_SyncAll (ดึงข้อมูล CalLAB) แล้วเรียก sp_Kpi_Nightly
       วันที่ 1 : sp_Kpi_CloseLastMonth ปิดผลเดือนก่อน (ปิดซ้ำได้ ถ้าแก้ข้อมูลย้อนหลังให้รันเองอีกครั้ง)
   --------------------------------------------------------------------- */
IF OBJECT_ID('dbo.Kpi_JobLog') IS NULL
CREATE TABLE dbo.Kpi_JobLog (
    LogID     INT IDENTITY PRIMARY KEY,
    JobName   VARCHAR(40)   NOT NULL,
    StartedAt DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME(),
    EndedAt   DATETIME2(0)  NULL,
    Result    VARCHAR(10)   NULL,
    Message   NVARCHAR(2000) NULL
);
GO
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_Nightly
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @id INT, @next SMALLINT = YEAR(GETDATE()) + 1;
    INSERT dbo.Kpi_JobLog (JobName) VALUES ('NIGHTLY'); SET @id = SCOPE_IDENTITY();
    BEGIN TRY
        EXEC dbo.sp_Kpi_SyncSalesPerson;
        /* ธันวาคม : เตรียมเป้าปีหน้าล่วงหน้า (ไม่ทับของที่มีอยู่) */
        IF MONTH(GETDATE()) = 12 AND NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesTarget WHERE KpiYear = @next)
            EXEC dbo.sp_Kpi_GenerateSalesTarget @Year = @next, @UserName = N'sp_Kpi_Nightly';
        UPDATE dbo.Kpi_JobLog SET EndedAt = SYSDATETIME(), Result = 'OK' WHERE LogID = @id;
    END TRY
    BEGIN CATCH
        UPDATE dbo.Kpi_JobLog SET EndedAt = SYSDATETIME(), Result = 'ERROR', Message = ERROR_MESSAGE() WHERE LogID = @id;
        THROW;
    END CATCH;
END;
GO
CREATE OR ALTER PROCEDURE dbo.sp_Kpi_CloseLastMonth @AsOf DATE = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @d DATE = DATEADD(MONTH, -1, ISNULL(@AsOf, CAST(GETDATE() AS DATE))), @id INT;
    DECLARE @y SMALLINT = YEAR(@d), @m TINYINT = MONTH(@d);
    INSERT dbo.Kpi_JobLog (JobName, Message) VALUES ('CLOSE_MONTH', CONCAT(@y, '-', @m)); SET @id = SCOPE_IDENTITY();
    BEGIN TRY
        /* เรียกในนามผู้มีสิทธิ์ดูทุกคน : Job ทำงานด้วยบัญชี SQL Agent ต้องมีใน Sys_UserRole เป็น SALES_MGR/GM/MD */
        EXEC dbo.sp_Kpi_CloseMonth @Year = @y, @Month = @m;
        UPDATE dbo.Kpi_JobLog SET EndedAt = SYSDATETIME(), Result = 'OK' WHERE LogID = @id;
    END TRY
    BEGIN CATCH
        UPDATE dbo.Kpi_JobLog SET EndedAt = SYSDATETIME(), Result = 'ERROR', Message = CONCAT(@y, '-', @m, ' : ', ERROR_MESSAGE()) WHERE LogID = @id;
        THROW;
    END CATCH;
END;
GO

/* ตัวอย่าง
   -- ทะเบียนเซลล์และกลุ่ม
   INSERT dbo.Kpi_SalesPerson (SaleName, SaleID) VALUES (N'Ms. Nattaya Kultee', 1);
   INSERT dbo.Kpi_SaleAlias (AliasName, SaleName) VALUES (N'Ms.Nattaya Kultee', N'Ms. Nattaya Kultee');
   EXEC dbo.sp_Kpi_SyncSalesPerson;                                   -- เติมชื่อที่เหลือเป็นกลุ่ม 1
   -- เปลี่ยน sales A เป็นชื่อจริง (ตัวอย่าง) : ใส่ชื่อจริงเป็นกลุ่ม 2 แล้วลบตัวอย่าง
   INSERT dbo.Kpi_SalesPerson (SaleName, SaleID) VALUES (N'Mr. Somchai Example', 7);
   INSERT dbo.Kpi_SalesPersonGroup (SaleName, GroupCode, ValidFrom) VALUES (N'Mr. Somchai Example', 'G2', '2000-01-01');
   DELETE dbo.Kpi_SalesPersonGroup WHERE SaleName = N'sales A'; DELETE dbo.Kpi_SalesPerson WHERE SaleName = N'sales A';
   -- เซลล์ย้ายกลุ่มกลางปี
   UPDATE dbo.Kpi_SalesPersonGroup SET ValidTo = '2027-06-30' WHERE SaleName = N'Mr. Somchai Example' AND ValidTo IS NULL;
   INSERT dbo.Kpi_SalesPersonGroup (SaleName, GroupCode, ValidFrom) VALUES (N'Mr. Somchai Example', 'G1', '2027-07-01');
   -- QN เดียวมีสอบเทียบ + ซ่อม
   INSERT dbo.Kpi_QuotationBizSplit (QNNo, BizNo, Amount) VALUES (N'QN2027-0001', 1, 30000), (N'QN2027-0001', 2, 12000);
   -- ผู้ดูแลกลุ่ม 2 และการโอน
   EXEC dbo.sp_Cus_SetGroupSale @PartyID = 125, @SaleID = 7;
   EXEC dbo.sp_Cus_TransferSaleGroup @GroupCode = 'G2', @FromSaleID = 7, @ToSaleID = 8, @PartyIDs = '125', @EffectiveDate = '2027-07-01', @ReasonCode = 'TERRITORY';
   EXEC dbo.sp_Cus_TransferSaleGroup @GroupCode = 'G1', @FromSaleID = 1, @ToSaleID = 2, @PartyIDs = '125', @EffectiveDate = '2027-07-01', @ReasonCode = 'TERRITORY';
   -- เป้า น้ำหนัก และผล
   EXEC dbo.sp_Kpi_DataCheck;
   EXEC dbo.sp_Kpi_GenerateSalesTarget @Year = 2027;                   -- อบรมใช้ Tr_Setting.TargetGrowthPct
   UPDATE dbo.Kpi_GroupKpi SET Weight = 20 WHERE GroupCode = 'G2' AND KpiCode = 'GP_PCT';   -- ปรับแล้วให้รวม 100
   INSERT dbo.Kpi_Target (KpiYear, SaleName, KpiCode, TargetValue) VALUES (2027, N'*', 'NEW_CUST', 15);
   EXEC dbo.sp_Kpi_Scorecard @From = '2027-01-01', @To = '2027-06-30', @GroupCode = 'G2';
   EXEC dbo.sp_Tr_TargetProgress @Year = 2027;
   EXEC dbo.sp_Kpi_CloseMonth @Year = 2027, @Month = 6;
   -- v5
   EXEC dbo.sp_Kpi_Pipeline;                                           -- 3 เดือนถัดไป
   EXEC dbo.sp_Qt_SetReferSale @QNNo = N'QN12701/26', @ReferSaleName = N'Ms. Nattaya Kultee';
   EXEC dbo.sp_Kpi_SaveCsat @SurveyDate = '2027-01-15', @CustomerID = N'CUS00966', @ScoreOverall = 5, @ScoreSales = 4, @ScoreNPS = 9;
   EXEC dbo.sp_Kpi_SaveComplaint @ReceivedDate = '2027-01-20', @CustomerID = N'CUS00966', @CategoryCode = 'WRONG_PRICE', @Description = N'ราคาไม่ตรงที่ตกลง';
   SELECT TOP 20 * FROM dbo.Kpi_JobLog ORDER BY LogID DESC;
*/

