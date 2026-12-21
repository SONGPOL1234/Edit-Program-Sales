/* =====================================================================
   67) งานบัญชีให้ใช้ง่ายขึ้น  (รันซ้ำได้)  ต้องลงหลังขั้น 23 (Notify.sql) และ 63 (Account_Tools.sql)
   1. Ac_BankProfile      รูปแบบคอลัมน์ไฟล์ statement ธนาคารที่บันทึกไว้ (หน้า กระทบยอดธนาคาร > นำเข้าไฟล์)
      Ac_BankImport       บันทึกการนำเข้าแต่ละครั้ง (ไฟล์ จำนวนแถว ที่ข้ามเพราะซ้ำ ผู้นำเข้า)
   2. Ac_Attach           รูปใบเสร็จ / ใบกำกับที่แนบกับรายจ่าย (EXP) ใบสำคัญเงินสดย่อย (PCV) และตั้งหนี้ (AP)
                          ไฟล์อยู่ในโฟลเดอร์ FILES_DIR ของเซิร์ฟเวอร์ ตารางนี้เก็บชื่อและที่อยู่
   3. Ac_Setting          .AttachRequiredOver ยอดที่ต้องแนบรูปก่อนอนุมัติรายจ่าย / เบิกชดเชย (0 = ไม่บังคับ ค่าเริ่มต้น)
                          .TaxEFiling ยื่นภาษีทางอินเทอร์เน็ต (1 = ครบกำหนด ภ.ง.ด. วันที่ 15 ภ.พ.30 วันที่ 23)
   4. sp_Ac_NotifyAdd     แจ้งเตือนงานบัญชี เติมเข้า #n ของ sp_Sys_RefreshNotify (Notify.sql เรียกเมื่อมี proc นี้)
                          PAYRUN_APPROVAL  รอบจ่ายผู้ขายรออนุมัติ  ถึงผู้จัดการที่ไม่ใช่คนสร้าง (ส่งอีเมลด่วนทุก 15 นาทีเหมือนงานอนุมัติอื่น)
                          PAYRUN_DUE       รอบจ่ายที่อนุมัติแล้วถึงวันจ่าย  ถึงแผนกบัญชี
                          TAX_DUE          ใกล้ครบกำหนดยื่น ภ.ง.ด.3 / 53 และ ภ.พ.30 ของเดือนก่อน  ถึงแผนกบัญชี (ตั้งแต่วันที่ 1 ถึงวันครบกำหนด)
   ===================================================================== */
SET NOCOUNT ON;
GO

/* ---------- 1) นำเข้า statement ธนาคาร ---------- */
IF OBJECT_ID('dbo.Ac_BankProfile') IS NULL
CREATE TABLE dbo.Ac_BankProfile (
    ProfileId   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Ac_BankProfile PRIMARY KEY,
    Name        NVARCHAR(60)   NOT NULL CONSTRAINT UQ_Ac_BankProfile_Name UNIQUE,
    Mapping     NVARCHAR(1000) NOT NULL,   /* JSON : คอลัมน์วันที่ รายการ ยอด / ถอน ฝาก อ้างอิง แถวหัว รูปแบบวันที่ */
    UpdatedBy   NVARCHAR(100)  NULL,
    UpdatedAt   DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_BankProfile_At DEFAULT (SYSDATETIME())
);
GO
IF OBJECT_ID('dbo.Ac_BankImport') IS NULL
CREATE TABLE dbo.Ac_BankImport (
    ImportId    INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Ac_BankImport PRIMARY KEY,
    FileName    NVARCHAR(200)  NULL,
    ProfileName NVARCHAR(60)   NULL,
    FromDate    DATE           NULL,
    ToDate      DATE           NULL,
    Rows        INT            NOT NULL,
    Added       INT            NOT NULL,
    Skipped     INT            NOT NULL,
    Matched     INT            NULL,
    ByName      NVARCHAR(100)  NULL,
    At          DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_BankImport_At DEFAULT (SYSDATETIME())
);
GO

/* ---------- 2) ไฟล์แนบ ---------- */
IF OBJECT_ID('dbo.Ac_Attach') IS NULL
CREATE TABLE dbo.Ac_Attach (
    AttachId    INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Ac_Attach PRIMARY KEY,
    Kind        VARCHAR(4)     NOT NULL CONSTRAINT CK_Ac_Attach_Kind CHECK (Kind IN ('EXP', 'PCV', 'AP')),
    RefId       INT            NOT NULL,
    FileName    NVARCHAR(200)  NOT NULL,
    StoredPath  NVARCHAR(400)  NOT NULL,
    ContentType VARCHAR(50)    NOT NULL,
    SizeBytes   INT            NOT NULL,
    IsRemoved   BIT            NOT NULL CONSTRAINT DF_Ac_Attach_Rm DEFAULT (0),
    RemovedBy   NVARCHAR(100)  NULL,
    UploadedBy  NVARCHAR(100)  NULL,
    UploadedAt  DATETIME2(0)   NOT NULL CONSTRAINT DF_Ac_Attach_At DEFAULT (SYSDATETIME())
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Ac_Attach_Ref' AND object_id = OBJECT_ID('dbo.Ac_Attach'))
    CREATE INDEX IX_Ac_Attach_Ref ON dbo.Ac_Attach (Kind, RefId) WHERE IsRemoved = 0;
GO

/* ---------- 3) ค่าตั้ง ---------- */
IF COL_LENGTH('dbo.Ac_Setting', 'AttachRequiredOver') IS NULL
    ALTER TABLE dbo.Ac_Setting ADD AttachRequiredOver DECIMAL(18,2) NOT NULL
        CONSTRAINT DF_Ac_Setting_AttachOver DEFAULT (0) CONSTRAINT CK_Ac_Setting_AttachOver CHECK (AttachRequiredOver >= 0);
GO
IF COL_LENGTH('dbo.Ac_Setting', 'TaxEFiling') IS NULL
    ALTER TABLE dbo.Ac_Setting ADD TaxEFiling BIT NOT NULL CONSTRAINT DF_Ac_Setting_EFiling DEFAULT (1);
GO

/* ---------- 4) แจ้งเตือนงานบัญชี ----------
   เรียกจาก sp_Sys_RefreshNotify หลังสร้าง #n (ตาราง temp ของผู้เรียก มองเห็นได้ใน proc ที่ซ้อน) */
CREATE OR ALTER PROCEDURE dbo.sp_Ac_NotifyAdd
AS
BEGIN
    SET NOCOUNT ON;
    IF OBJECT_ID('tempdb..#n') IS NULL RETURN;
    DECLARE @today DATE = CAST(GETDATE() AS DATE);

    /* รอบจ่ายรออนุมัติ : ผู้จัดการที่ไม่ใช่คนสร้างรอบ */
    INSERT #n (LoginName, Kind, Title, Body, Href, DocRef, DueDate)
    SELECT DISTINCT u.LoginName, 'PAYRUN_APPROVAL',
           N'รออนุมัติรอบจ่าย ' + h.RunNo,
           N'จ่ายวันที่ ' + CONVERT(NVARCHAR(10), h.PayDate, 23) + N' · ' + CONVERT(NVARCHAR(10), x.n) + N' รายการ · '
             + FORMAT(x.amt, 'N2') + N' บาท · สร้างโดย ' + ISNULL(h.CreatedBy, N'-'),
           N'/finance/payrun.html?id=' + CONVERT(NVARCHAR(12), h.RunId),
           h.RunNo, h.PayDate
    FROM dbo.Ac_PayRun h
    CROSS APPLY (SELECT n = COUNT(*), amt = ISNULL(SUM(l.Amount), 0) FROM dbo.Ac_PayRunLine l WHERE l.RunId = h.RunId) x
    JOIN dbo.Sys_User u ON u.IsActive = 1
    JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.IsActive = 1 AND r.RoleCode IN ('SALES_MGR', 'GM', 'MD')
    WHERE h.Status = 'D' AND ISNULL(h.CreatedBy, N'') <> u.DisplayName;

    /* อนุมัติแล้วถึงวันจ่าย : แผนกบัญชี */
    INSERT #n (LoginName, Kind, Title, Body, Href, DocRef, DueDate)
    SELECT DISTINCT u.LoginName, 'PAYRUN_DUE',
           N'ถึงวันจ่ายรอบ ' + h.RunNo,
           N'อนุมัติโดย ' + ISNULL(h.ApprovedBy, N'-') + N' · ดาวน์โหลดไฟล์โอนเงิน แล้วบันทึกผลการจ่าย',
           N'/finance/payrun.html?id=' + CONVERT(NVARCHAR(12), h.RunId),
           h.RunNo, h.PayDate
    FROM dbo.Ac_PayRun h
    JOIN dbo.Sys_User u ON u.IsActive = 1
    JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.IsActive = 1 AND r.RoleCode = 'ACCOUNT'
    WHERE h.Status = 'A' AND h.PayDate <= @today;

    /* กำหนดยื่นภาษีของเดือนก่อน : ภ.ง.ด.3 / 53 (เฉพาะเดือนที่มีหัก ณ ที่จ่าย) และ ภ.พ.30 (ยื่นทุกเดือนแม้ไม่มียอด) */
    DECLARE @ef BIT = ISNULL((SELECT TaxEFiling FROM dbo.Ac_Setting WHERE SettingId = 1), 1);
    DECLARE @m0 DATE = DATEADD(MONTH, -1, DATEFROMPARTS(YEAR(@today), MONTH(@today), 1));
    DECLARE @mk CHAR(7) = CONVERT(CHAR(7), @m0, 23);
    DECLARE @mth NVARCHAR(20) = CONVERT(NVARCHAR(2), MONTH(@m0)) + N'/' + CONVERT(NVARCHAR(4), YEAR(@m0) + 543);
    DECLARE @dWht DATE = DATEFROMPARTS(YEAR(@today), MONTH(@today), CASE WHEN @ef = 1 THEN 15 ELSE 7 END);
    DECLARE @dVat DATE = DATEFROMPARTS(YEAR(@today), MONTH(@today), CASE WHEN @ef = 1 THEN 23 ELSE 15 END);
    DECLARE @tax TABLE (DocRef NVARCHAR(80), Title NVARCHAR(200), Body NVARCHAR(500), Due DATE);
    IF OBJECT_ID('dbo.v_Ac_WHTaxAll') IS NOT NULL
        INSERT @tax
        SELECT N'PND' + CASE f.FormNo WHEN 4 THEN N'3' ELSE N'53' END + N':' + @mk,
               N'ยื่น ภ.ง.ด.' + CASE f.FormNo WHEN 4 THEN N'3' ELSE N'53' END + N' เดือน ' + @mth + N' ภายใน ' + CONVERT(NVARCHAR(10), @dWht, 23),
               CONVERT(NVARCHAR(10), f.n) + N' ใบ · ภาษีที่หัก ' + FORMAT(f.tax, 'N2') + N' บาท · ดาวน์โหลดไฟล์ที่หน้า ภาษี > ไฟล์ยื่น',
               @dWht
        FROM (SELECT FormNo, n = COUNT(*), tax = SUM(Tax) FROM dbo.v_Ac_WHTaxAll
              WHERE IsVoid = 0 AND FormNo IN (4, 7) AND CONVERT(CHAR(7), WHDate, 23) = @mk GROUP BY FormNo) f
        WHERE @today <= @dWht;
    IF @today <= @dVat
        INSERT @tax VALUES (N'PP30:' + @mk, N'ยื่น ภ.พ.30 เดือน ' + @mth + N' ภายใน ' + CONVERT(NVARCHAR(10), @dVat, 23),
               N'ตรวจภาษีซื้อที่หน้า ภาษี > ตรวจก่อนยื่น แล้วดาวน์โหลดรายงานภาษีซื้อ / ขาย', @dVat);

    INSERT #n (LoginName, Kind, Title, Body, Href, DocRef, DueDate)
    SELECT DISTINCT u.LoginName, 'TAX_DUE', t.Title, t.Body, N'/finance/tax.html?month=' + @mk + N'#files', t.DocRef, t.Due
    FROM @tax t
    JOIN dbo.Sys_User u ON u.IsActive = 1
    JOIN dbo.Sys_UserRole r ON r.LoginName = u.LoginName AND r.IsActive = 1 AND r.RoleCode = 'ACCOUNT';
END;
GO

/* Notify.sql รุ่นเก่าที่ยังไม่มีจุดเรียก : แจ้งให้รัน Notify.sql ใหม่ (ไม่แก้ proc ของขั้นอื่นจากไฟล์นี้) */
IF OBJECT_DEFINITION(OBJECT_ID('dbo.sp_Sys_RefreshNotify')) NOT LIKE N'%sp_Ac_NotifyAdd%'
    PRINT N'คำเตือน : sp_Sys_RefreshNotify ยังไม่เรียก sp_Ac_NotifyAdd  รัน Database\Notify.sql อีกครั้ง';
GO
