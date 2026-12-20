/* =====================================================================
   Login + สิทธิ์ตามบทบาท และ ทะเบียนลูกค้า (Customer Master) ของระบบขาย
   ต้องมีก่อน : Quotation_List.sql (Sys_UserRole), Customer_Design.sql, CalLAB_Bridge_Part2.sql,
               SalesFlow_Rules.sql (Crm_Opportunity, Qt_ApprovalLevel)
   รันซ้ำได้ · ไม่แตะตาราง CalLAB เดิม

   A) Login
      - รหัสผ่านเก็บเป็น hash (scrypt) ที่ API สร้าง ฐานไม่เห็นรหัสจริง
      - session เก็บเฉพาะ SHA-256 ของ token ใน cookie
      - ผิด 5 ครั้งติด ล็อก 15 นาที · ผู้ใช้ใหม่และรีเซ็ตรหัส ต้องเปลี่ยนรหัสตอนเข้าครั้งแรก
   B) ลูกค้า
      - ลูกค้าที่มาจาก CalLAB (LegacyCustomerID) : ชื่อ ที่อยู่ เบอร์ ฯลฯ ยังแก้ในโปรแกรม CalLAB (sync ทุกคืนทับ)
        ระบบใหม่แก้ได้เฉพาะ ประเภท เลขผู้เสียภาษี (ถ้ายังว่าง) เครดิตวัน วงเงิน หมายเหตุ ผู้ติดต่อที่เพิ่มเอง ที่อยู่จัดส่ง
      - ลูกค้าที่สร้างในระบบใหม่ : รหัส N00001 (ลูกค้า) / B00001 (Broker) / F00001 (Freelance) แก้ได้ทั้งหมด
        เมื่อ CalLAB สร้างลูกค้ารายเดียวกันแล้ว ใช้ "รวมลูกค้า" ย้ายประวัติไปรหัส CalLAB
   ===================================================================== */
SET NOCOUNT ON;
GO

/* ---------- A1. บทบาท ---------- */
IF OBJECT_ID('dbo.Sys_Role') IS NULL
CREATE TABLE dbo.Sys_Role (
    RoleCode  VARCHAR(20)  NOT NULL CONSTRAINT PK_Sys_Role PRIMARY KEY,
    RoleText  NVARCHAR(100) NOT NULL,
    SortNo    TINYINT NOT NULL
);
GO
MERGE dbo.Sys_Role t USING (VALUES
    ('SALE',      N'Sale',                         1),
    ('SALES_MGR', N'ผู้จัดการฝ่ายขาย',              2),
    ('GM',        N'ผู้อำนวยการ (GM)',              3),
    ('MD',        N'กรรมการผู้จัดการ (MD)',         4),
    ('ACCOUNT',   N'บัญชี / การเงิน',               5),
    ('STAFF',     N'เจ้าหน้าที่ (แล็บ / ธุรการ)',     6),
    ('ADMIN',     N'ผู้ดูแลระบบ (จัดการผู้ใช้)',      7)
) s (RoleCode, RoleText, SortNo) ON t.RoleCode = s.RoleCode
WHEN MATCHED THEN UPDATE SET RoleText = s.RoleText, SortNo = s.SortNo
WHEN NOT MATCHED THEN INSERT (RoleCode, RoleText, SortNo) VALUES (s.RoleCode, s.RoleText, s.SortNo);
GO
/* Sys_UserRole เดิมยังไม่มี ACCOUNT : เปลี่ยน CHECK เป็น FK ไป Sys_Role */
DECLARE @ck SYSNAME, @s NVARCHAR(400);
DECLARE c CURSOR LOCAL FAST_FORWARD FOR
    SELECT name FROM sys.check_constraints WHERE parent_object_id = OBJECT_ID('dbo.Sys_UserRole') AND definition LIKE '%RoleCode%';
OPEN c; FETCH NEXT FROM c INTO @ck;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @s = N'ALTER TABLE dbo.Sys_UserRole DROP CONSTRAINT ' + QUOTENAME(@ck); EXEC (@s);
    FETCH NEXT FROM c INTO @ck;
END
CLOSE c; DEALLOCATE c;
GO
IF OBJECT_ID('dbo.FK_Sys_UserRole_Role') IS NULL
    ALTER TABLE dbo.Sys_UserRole WITH CHECK ADD CONSTRAINT FK_Sys_UserRole_Role FOREIGN KEY (RoleCode) REFERENCES dbo.Sys_Role(RoleCode);
GO

/* ระดับอนุมัติ ↔ บทบาท (ระดับสูงอนุมัติแทนระดับต่ำได้) */
IF COL_LENGTH('dbo.Qt_ApprovalLevel', 'RoleCode') IS NULL
    ALTER TABLE dbo.Qt_ApprovalLevel ADD RoleCode VARCHAR(20) NULL;
GO
UPDATE dbo.Qt_ApprovalLevel SET RoleCode = CASE LevelNo WHEN 1 THEN 'SALES_MGR' WHEN 2 THEN 'GM' ELSE 'MD' END WHERE RoleCode IS NULL;
GO

/* ---------- A2. ผู้ใช้ / session / ประวัติเข้าระบบ ---------- */
IF OBJECT_ID('dbo.Sys_User') IS NULL
CREATE TABLE dbo.Sys_User (
    LoginName    NVARCHAR(128) NOT NULL CONSTRAINT PK_Sys_User PRIMARY KEY,
    DisplayName  NVARCHAR(100) NOT NULL,            -- ชื่อที่บันทึกเป็นผู้แก้ไข / ผู้อนุมัติ (Sale ใช้ชื่อตรงกับ Kpi_SalesPerson)
    SaleName     NVARCHAR(100) NULL,                -- ผูกกับ Sale (บทบาท SALE เห็นงานของชื่อนี้)
    Email        NVARCHAR(200) NULL,
    PasswordHash VARCHAR(200)  NOT NULL,
    MustChange   BIT NOT NULL CONSTRAINT DF_Sys_User_Must DEFAULT 1,
    IsActive     BIT NOT NULL CONSTRAINT DF_Sys_User_Active DEFAULT 1,
    FailedCount  INT NOT NULL CONSTRAINT DF_Sys_User_Failed DEFAULT 0,
    LockedUntil  DATETIME2(0) NULL,
    LastLoginAt  DATETIME2(0) NULL,
    PasswordAt   DATETIME2(0) NULL,
    CreatedAt    DATETIME2(0) NOT NULL CONSTRAINT DF_Sys_User_Created DEFAULT SYSDATETIME(),
    CreatedBy    NVARCHAR(100) NULL,
    UpdatedAt    DATETIME2(0) NULL,
    UpdatedBy    NVARCHAR(100) NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Sys_User_Display')
    CREATE UNIQUE INDEX UX_Sys_User_Display ON dbo.Sys_User(DisplayName);
GO
IF OBJECT_ID('dbo.Sys_Session') IS NULL
CREATE TABLE dbo.Sys_Session (
    TokenHash   CHAR(64)      NOT NULL CONSTRAINT PK_Sys_Session PRIMARY KEY,   -- SHA-256 hex ของ token
    LoginName   NVARCHAR(128) NOT NULL CONSTRAINT FK_Sys_Session_User REFERENCES dbo.Sys_User(LoginName),
    CreatedAt   DATETIME2(0)  NOT NULL CONSTRAINT DF_Sys_Session_Created DEFAULT SYSDATETIME(),
    ExpiresAt   DATETIME2(0)  NOT NULL,             -- ไม่ใช้งานเกินนี้ = หมดอายุ (เลื่อนเมื่อใช้งาน)
    AbsoluteAt  DATETIME2(0)  NOT NULL,             -- หมดอายุแน่นอน
    LastSeenAt  DATETIME2(0)  NOT NULL CONSTRAINT DF_Sys_Session_Seen DEFAULT SYSDATETIME(),
    Ip          VARCHAR(45)   NULL,
    UserAgent   NVARCHAR(200) NULL,
    RevokedAt   DATETIME2(0)  NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Sys_Session_Login')
    CREATE INDEX IX_Sys_Session_Login ON dbo.Sys_Session(LoginName) INCLUDE (RevokedAt, ExpiresAt);
GO
IF OBJECT_ID('dbo.Sys_LoginLog') IS NULL
CREATE TABLE dbo.Sys_LoginLog (
    LogID     BIGINT IDENTITY CONSTRAINT PK_Sys_LoginLog PRIMARY KEY,
    At        DATETIME2(0)  NOT NULL CONSTRAINT DF_Sys_LoginLog_At DEFAULT SYSDATETIME(),
    LoginName NVARCHAR(128) NOT NULL,
    Ok        BIT NOT NULL,
    Reason    NVARCHAR(100) NULL,
    Ip        VARCHAR(45)   NULL
);
GO

/* ผู้ใช้ + บทบาท : บันทึกโดยผู้ดูแลระบบ
   @Roles = JSON array เช่น ["SALE"]  @PasswordHash ใส่เมื่อสร้างใหม่หรือรีเซ็ต (ผู้ใช้ต้องเปลี่ยนตอนเข้าครั้งแรก) */
CREATE OR ALTER PROCEDURE dbo.sp_Sys_SaveUser
    @LoginName NVARCHAR(128), @DisplayName NVARCHAR(100), @SaleName NVARCHAR(100) = NULL, @Email NVARCHAR(200) = NULL,
    @Roles NVARCHAR(400), @IsActive BIT = 1, @PasswordHash VARCHAR(200) = NULL, @ByUser NVARCHAR(100)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    SET @LoginName = LOWER(LTRIM(RTRIM(@LoginName)));
    SET @DisplayName = NULLIF(LTRIM(RTRIM(@DisplayName)), N'');
    SET @SaleName = NULLIF(LTRIM(RTRIM(@SaleName)), N'');
    SET @Email = NULLIF(LTRIM(RTRIM(@Email)), N'');
    IF @LoginName IS NULL OR @LoginName = N'' THROW 50500, N'กรุณาใส่ชื่อเข้าระบบ', 1;
    IF @DisplayName IS NULL THROW 50501, N'กรุณาใส่ชื่อที่แสดง', 1;
    IF ISJSON(@Roles) = 0 THROW 50502, N'บทบาทไม่ถูกต้อง', 1;

    DECLARE @r TABLE (RoleCode VARCHAR(20) PRIMARY KEY);
    INSERT @r SELECT DISTINCT CAST([value] AS VARCHAR(20)) FROM OPENJSON(@Roles);
    IF NOT EXISTS (SELECT 1 FROM @r) THROW 50503, N'ต้องมีบทบาทอย่างน้อยหนึ่งบทบาท', 1;
    IF EXISTS (SELECT 1 FROM @r r WHERE NOT EXISTS (SELECT 1 FROM dbo.Sys_Role s WHERE s.RoleCode = r.RoleCode))
        THROW 50502, N'บทบาทไม่ถูกต้อง', 1;
    IF EXISTS (SELECT 1 FROM @r WHERE RoleCode = 'SALE') AND @SaleName IS NULL
        THROW 50506, N'บทบาท Sale ต้องเลือกชื่อ Sale ที่ผูกด้วย', 1;
    IF @SaleName IS NOT NULL AND OBJECT_ID('dbo.Kpi_SalesPerson') IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson WHERE SaleName = @SaleName)
        THROW 50506, N'ไม่พบชื่อ Sale นี้ในทะเบียนพนักงานขาย', 1;
    IF @Email IS NOT NULL AND @Email NOT LIKE N'%_@_%._%' THROW 50507, N'อีเมลไม่ถูกต้อง', 1;
    IF EXISTS (SELECT 1 FROM dbo.Sys_User WHERE DisplayName = @DisplayName AND LoginName <> @LoginName)
        THROW 50501, N'ชื่อที่แสดงนี้มีผู้ใช้อื่นใช้แล้ว (ชื่อนี้บันทึกเป็นผู้แก้ไข ต้องไม่ซ้ำ)', 1;

    BEGIN TRAN;
    DECLARE @isNew BIT = CASE WHEN EXISTS (SELECT 1 FROM dbo.Sys_User WITH (UPDLOCK, HOLDLOCK) WHERE LoginName = @LoginName) THEN 0 ELSE 1 END;
    IF @isNew = 1 AND @PasswordHash IS NULL THROW 50505, N'ผู้ใช้ใหม่ต้องตั้งรหัสผ่านชั่วคราว', 1;

    /* ต้องเหลือผู้ดูแลระบบที่ใช้งานได้อย่างน้อยหนึ่งคน */
    IF (@IsActive = 0 OR NOT EXISTS (SELECT 1 FROM @r WHERE RoleCode = 'ADMIN'))
       AND EXISTS (SELECT 1 FROM dbo.Sys_UserRole WHERE LoginName = @LoginName AND RoleCode = 'ADMIN' AND IsActive = 1)
       AND NOT EXISTS (SELECT 1 FROM dbo.Sys_UserRole ur JOIN dbo.Sys_User u ON u.LoginName = ur.LoginName
                       WHERE ur.RoleCode = 'ADMIN' AND ur.IsActive = 1 AND u.IsActive = 1 AND ur.LoginName <> @LoginName)
        THROW 50504, N'ต้องเหลือผู้ดูแลระบบที่ใช้งานได้อย่างน้อยหนึ่งคน', 1;

    IF @isNew = 1
        INSERT dbo.Sys_User (LoginName, DisplayName, SaleName, Email, PasswordHash, MustChange, IsActive, PasswordAt, CreatedBy)
        VALUES (@LoginName, @DisplayName, @SaleName, @Email, @PasswordHash, 1, @IsActive, SYSDATETIME(), @ByUser);
    ELSE
        UPDATE dbo.Sys_User SET DisplayName = @DisplayName, SaleName = @SaleName, Email = @Email, IsActive = @IsActive,
               PasswordHash = ISNULL(@PasswordHash, PasswordHash),
               MustChange = CASE WHEN @PasswordHash IS NULL THEN MustChange ELSE 1 END,
               PasswordAt = CASE WHEN @PasswordHash IS NULL THEN PasswordAt ELSE SYSDATETIME() END,
               FailedCount = CASE WHEN @PasswordHash IS NULL THEN FailedCount ELSE 0 END,
               LockedUntil = CASE WHEN @PasswordHash IS NULL THEN LockedUntil ELSE NULL END,
               UpdatedAt = SYSDATETIME(), UpdatedBy = @ByUser
        WHERE LoginName = @LoginName;

    DELETE dbo.Sys_UserRole WHERE LoginName = @LoginName AND RoleCode NOT IN (SELECT RoleCode FROM @r);
    UPDATE ur SET IsActive = 1, SaleName = CASE WHEN ur.RoleCode = 'SALE' THEN @SaleName ELSE NULL END
    FROM dbo.Sys_UserRole ur WHERE ur.LoginName = @LoginName;
    INSERT dbo.Sys_UserRole (LoginName, RoleCode, SaleName, IsActive)
    SELECT @LoginName, r.RoleCode, CASE WHEN r.RoleCode = 'SALE' THEN @SaleName END, 1
    FROM @r r WHERE NOT EXISTS (SELECT 1 FROM dbo.Sys_UserRole x WHERE x.LoginName = @LoginName AND x.RoleCode = r.RoleCode);

    /* ปิดใช้งาน หรือ รีเซ็ตรหัส : ออกจากระบบทุกเครื่อง */
    IF @IsActive = 0 OR (@isNew = 0 AND @PasswordHash IS NOT NULL)
        UPDATE dbo.Sys_Session SET RevokedAt = SYSDATETIME() WHERE LoginName = @LoginName AND RevokedAt IS NULL;
    COMMIT;
    SELECT LoginName = @LoginName, Created = @isNew;
END;
GO

/* ผลการเข้าระบบ : ผิด 5 ครั้งติด ล็อก 15 นาที */
CREATE OR ALTER PROCEDURE dbo.sp_Sys_LoginAttempt
    @LoginName NVARCHAR(128), @Ok BIT, @Reason NVARCHAR(100) = NULL, @Ip VARCHAR(45) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    INSERT dbo.Sys_LoginLog (LoginName, Ok, Reason, Ip) VALUES (LEFT(@LoginName, 128), @Ok, @Reason, @Ip);
    IF @Ok = 1
        UPDATE dbo.Sys_User SET FailedCount = 0, LockedUntil = NULL, LastLoginAt = SYSDATETIME() WHERE LoginName = @LoginName;
    ELSE
        UPDATE dbo.Sys_User
        SET FailedCount = CASE WHEN FailedCount + 1 >= 5 THEN 0 ELSE FailedCount + 1 END,
            LockedUntil = CASE WHEN FailedCount + 1 >= 5 THEN DATEADD(MINUTE, 15, SYSDATETIME()) ELSE LockedUntil END
        WHERE LoginName = @LoginName;
END;
GO

/* เปลี่ยนรหัสผ่านเอง : ยกเลิก session อื่นทั้งหมด (เว้น session ที่ใช้อยู่) */
CREATE OR ALTER PROCEDURE dbo.sp_Sys_SetPassword
    @LoginName NVARCHAR(128), @PasswordHash VARCHAR(200), @KeepToken CHAR(64) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
    UPDATE dbo.Sys_User SET PasswordHash = @PasswordHash, MustChange = 0, PasswordAt = SYSDATETIME(), UpdatedAt = SYSDATETIME(), UpdatedBy = DisplayName
    WHERE LoginName = @LoginName AND IsActive = 1;
    IF @@ROWCOUNT = 0 THROW 50508, N'ไม่พบผู้ใช้', 1;
    UPDATE dbo.Sys_Session SET RevokedAt = SYSDATETIME()
    WHERE LoginName = @LoginName AND RevokedAt IS NULL AND (@KeepToken IS NULL OR TokenHash <> @KeepToken);
    COMMIT;
END;
GO

/* =====================================================================
   B) ทะเบียนลูกค้า
   ===================================================================== */
IF COL_LENGTH('dbo.Cus_Party', 'Note') IS NULL
    ALTER TABLE dbo.Cus_Party ADD Note NVARCHAR(500) NULL, CreatedBy NVARCHAR(100) NULL, UpdatedBy NVARCHAR(100) NULL, MergedInto VARCHAR(20) NULL;
GO
IF COL_LENGTH('dbo.Cus_Party', 'PhoneExt') IS NULL
    ALTER TABLE dbo.Cus_Party ADD PhoneExt NVARCHAR(20) NULL;
GO
IF COL_LENGTH('dbo.Cus_Contact', 'UpdatedBy') IS NULL
    ALTER TABLE dbo.Cus_Contact ADD CreatedAt DATETIME2(0) NULL, CreatedBy NVARCHAR(100) NULL, UpdatedAt DATETIME2(0) NULL, UpdatedBy NVARCHAR(100) NULL;
GO
IF COL_LENGTH('dbo.Cus_Address', 'UpdatedBy') IS NULL
    ALTER TABLE dbo.Cus_Address ADD UpdatedAt DATETIME2(0) NULL, UpdatedBy NVARCHAR(100) NULL;
GO
IF OBJECT_ID('dbo.Cus_MergeLog') IS NULL
CREATE TABLE dbo.Cus_MergeLog (
    MergeID   INT IDENTITY CONSTRAINT PK_Cus_MergeLog PRIMARY KEY,
    FromNo    VARCHAR(20) NOT NULL,
    IntoNo    VARCHAR(20) NOT NULL,
    Moved     NVARCHAR(MAX) NULL,           -- JSON : ตาราง → จำนวนแถวที่ย้าย
    MergedBy  NVARCHAR(100) NOT NULL,
    MergedAt  DATETIME2(0) NOT NULL CONSTRAINT DF_Cus_MergeLog_At DEFAULT SYSDATETIME()
);
GO

/* ชื่อสำหรับเทียบหาลูกค้าซ้ำ : ตัดคำนำหน้า/ต่อท้ายนิติบุคคล ช่องว่าง และเครื่องหมาย */
CREATE OR ALTER FUNCTION dbo.fn_Cus_NormName (@s NVARCHAR(400))
RETURNS NVARCHAR(400)
WITH SCHEMABINDING
AS
BEGIN
    DECLARE @x NVARCHAR(400) = LOWER(ISNULL(@s, N''));
    SELECT @x = REPLACE(@x, w, N'') FROM (VALUES
        (N'ห้างหุ้นส่วนจำกัด'), (N'บริษัท'), (N'จำกัด'), (N'มหาชน'), (N'หจก.'), (N'บจก.'), (N'บมจ.'), (N'ประเทศไทย'), (N'สำนักงานใหญ่'),
        (N'co.,'), (N'co.'), (N'ltd.'), (N'ltd'), (N'limited'), (N'company'), (N'public'), (N'corporation'), (N'corp.'), (N'inc.'),
        (N'(thailand)'), (N'thailand'), (N' '), (N'.'), (N','), (N'('), (N')'), (N'-'), (N'&'), (N''''), (N'"'), (NCHAR(160))
    ) v (w);
    RETURN @x;
END;
GO

/* เลขประจำตัวผู้เสียภาษี / บัตรประชาชน 13 หลัก : หลักสุดท้ายเป็นเลขตรวจสอบ */
CREATE OR ALTER FUNCTION dbo.fn_Cus_TaxOk (@t VARCHAR(20))
RETURNS BIT
WITH SCHEMABINDING
AS
BEGIN
    IF @t IS NULL OR LEN(@t) <> 13 OR @t LIKE '%[^0-9]%' RETURN 0;
    DECLARE @i INT = 1, @sum INT = 0;
    WHILE @i <= 12 BEGIN SET @sum += CAST(SUBSTRING(@t, @i, 1) AS INT) * (14 - @i); SET @i += 1; END;
    RETURN CASE WHEN (11 - @sum % 11) % 10 = CAST(RIGHT(@t, 1) AS INT) THEN 1 ELSE 0 END;
END;
GO

CREATE OR ALTER VIEW dbo.v_Cus_Master
AS
SELECT p.PartyID, p.CustomerNo, p.PartyType, p.LegalForm, p.AccountName, p.CertificateName, p.NameTH, p.TaxID, p.BranchNo,
       p.Phone, p.PhoneExt, p.Fax, p.Email, p.Website, p.MapUrl, p.DiscountPct, p.CreditTerm, p.CreditDays, p.CreditLimit,
       p.IsActive, p.CustomerStatus, p.Note, p.MergedInto, p.LegacyCustomerID,
       Source = CASE WHEN p.LegacyCustomerID IS NULL THEN 'NEW' ELSE 'CALLAB' END,
       p.SaleID, SaleName = s.SaleName,
       Contacts = (SELECT COUNT(*) FROM dbo.Cus_Contact c WHERE c.PartyID = p.PartyID AND c.IsActive = 1),
       p.CreatedAt, p.CreatedBy, p.UpdatedAt, p.UpdatedBy
FROM dbo.Cus_Party p
LEFT JOIN dbo.Kpi_SalesPerson s ON s.SaleID = p.SaleID;
GO

/* บันทึกลูกค้า
   @CustomerNo NULL = สร้างใหม่  @Json : type legal name certName nameTH tax branch phone phoneExt fax email website map
                                         saleId creditTerm creditDays creditLimit discount note active contact{name position phone mobile email}
   @CanCredit = 0 : แก้เงื่อนไขเครดิต (term/days/limit/discount) ไม่ได้   @FromOppID : แปลงผู้สนใจในไปป์ไลน์เป็นลูกค้า */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_SaveParty
    @CustomerNo VARCHAR(20) = NULL, @Json NVARCHAR(MAX), @CanCredit BIT = 0, @UserName NVARCHAR(100), @FromOppID INT = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF ISJSON(@Json) = 0 THROW 50510, N'ข้อมูลลูกค้าไม่ถูกต้อง', 1;
    DECLARE @type VARCHAR(10) = NULLIF(JSON_VALUE(@Json, '$.type'), ''),
            @legal CHAR(1) = NULLIF(JSON_VALUE(@Json, '$.legal'), ''),
            @name NVARCHAR(200) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.name'))), N''),
            @certName NVARCHAR(200) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.certName'))), N''),
            @nameTH NVARCHAR(200) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.nameTH'))), N''),
            @tax VARCHAR(13) = NULLIF(REPLACE(REPLACE(JSON_VALUE(@Json, '$.tax'), '-', ''), ' ', ''), ''),
            @branch VARCHAR(5) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.branch'))), ''),
            @phone NVARCHAR(100) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.phone'))), N''),
            @phoneExt NVARCHAR(20) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.phoneExt'))), N''),
            @fax NVARCHAR(100) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.fax'))), N''),
            @email NVARCHAR(200) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.email'))), N''),
            @web NVARCHAR(200) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.website'))), N''),
            @map NVARCHAR(400) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.map'))), N''),
            @saleId INT = TRY_CAST(NULLIF(JSON_VALUE(@Json, '$.saleId'), '') AS INT),
            @term VARCHAR(10) = NULLIF(JSON_VALUE(@Json, '$.creditTerm'), ''),
            @days SMALLINT = TRY_CAST(NULLIF(JSON_VALUE(@Json, '$.creditDays'), '') AS SMALLINT),
            @limit DECIMAL(18,2) = TRY_CAST(NULLIF(JSON_VALUE(@Json, '$.creditLimit'), '') AS DECIMAL(18,2)),
            @disc DECIMAL(5,2) = ISNULL(TRY_CAST(NULLIF(JSON_VALUE(@Json, '$.discount'), '') AS DECIMAL(5,2)), 0),
            @note NVARCHAR(500) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.note'))), N''),
            @active BIT = ISNULL(TRY_CAST(JSON_VALUE(@Json, '$.active') AS BIT), 1);
    IF @UserName IS NULL THROW 50509, N'ต้องเข้าระบบก่อนบันทึก', 1;

    DECLARE @pid INT, @legacy NVARCHAR(30);
    DECLARE @cur TABLE (CreditTerm VARCHAR(10), CreditDays SMALLINT, CreditLimit DECIMAL(18,2), DiscountPct DECIMAL(5,2), TaxID VARCHAR(13), BranchNo VARCHAR(5), PartyType VARCHAR(10), LegalForm CHAR(1));
    IF @CustomerNo IS NOT NULL
    BEGIN
        SELECT @pid = PartyID, @legacy = LegacyCustomerID FROM dbo.Cus_Party WHERE CustomerNo = @CustomerNo;
        IF @pid IS NULL THROW 50519, N'ไม่พบลูกค้า', 1;
        IF EXISTS (SELECT 1 FROM dbo.Cus_Party WHERE PartyID = @pid AND MergedInto IS NOT NULL) THROW 50519, N'ลูกค้านี้ถูกรวมเข้ากับรหัสอื่นแล้ว', 1;
        INSERT @cur SELECT CreditTerm, CreditDays, CreditLimit, DiscountPct, TaxID, BranchNo, PartyType, LegalForm FROM dbo.Cus_Party WHERE PartyID = @pid;
        /* แก้บางช่อง : ช่องที่ไม่ได้ส่งมา = คงค่าเดิม */
        DECLARE @k TABLE ([key] NVARCHAR(50) PRIMARY KEY);
        INSERT @k SELECT DISTINCT [key] FROM OPENJSON(@Json);
        SELECT @type   = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'type')        THEN @type   ELSE p.PartyType END,
               @legal  = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'legal')       THEN @legal  ELSE p.LegalForm END,
               @name   = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'name')        THEN @name   ELSE p.AccountName END,
               @certName = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'certName')  THEN @certName ELSE p.CertificateName END,
               @nameTH = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'nameTH')      THEN @nameTH ELSE p.NameTH END,
               @tax    = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'tax')         THEN @tax    ELSE p.TaxID END,
               @branch = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'branch')      THEN @branch ELSE p.BranchNo END,
               @phone  = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'phone')       THEN @phone  ELSE p.Phone END,
               @phoneExt = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'phoneExt')  THEN @phoneExt ELSE p.PhoneExt END,
               @fax    = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'fax')         THEN @fax    ELSE p.Fax END,
               @email  = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'email')       THEN @email  ELSE p.Email END,
               @web    = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'website')     THEN @web    ELSE p.Website END,
               @map    = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'map')         THEN @map    ELSE p.MapUrl END,
               @saleId = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'saleId')      THEN @saleId ELSE p.SaleID END,
               @note   = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'note')        THEN @note   ELSE p.Note END,
               @active = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'active')      THEN @active ELSE p.IsActive END,
               @term   = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'creditTerm')  THEN @term   ELSE p.CreditTerm END,
               @days   = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'creditDays')  THEN @days   ELSE p.CreditDays END,
               @limit  = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'creditLimit') THEN @limit  ELSE p.CreditLimit END,
               @disc   = CASE WHEN EXISTS (SELECT 1 FROM @k WHERE [key] = 'discount')    THEN @disc   ELSE p.DiscountPct END
        FROM dbo.Cus_Party p WHERE p.PartyID = @pid;
        /* ข้อมูลที่ CalLAB เป็นเจ้าของ : ใช้ค่าปัจจุบัน (sync ทุกคืนทับ) */
        IF @legacy IS NOT NULL
            SELECT @name = AccountName, @certName = CertificateName, @nameTH = NameTH, @phone = Phone, @fax = Fax, @email = Email,
                   @web = Website, @map = MapUrl, @disc = DiscountPct, @active = IsActive,
                   @term = ISNULL(CreditTerm, @term), @branch = ISNULL(BranchNo, @branch)
            FROM dbo.Cus_Party WHERE PartyID = @pid;
    END

    IF @name IS NULL THROW 50511, N'กรุณาใส่ชื่อลูกค้า (ชื่อออกบิล)', 1;
    SET @type = ISNULL(@type, 'USER');
    IF NOT EXISTS (SELECT 1 FROM dbo.Cus_PartyType WHERE PartyType = @type) THROW 50512, N'ประเภทลูกค้าไม่ถูกต้อง', 1;
    SET @legal = CASE WHEN @type = 'FREELANCE' THEN 'P' ELSE ISNULL(@legal, 'C') END;
    IF @legal NOT IN ('C', 'P') THROW 50513, N'รูปแบบลูกค้าไม่ถูกต้อง (นิติบุคคล / บุคคลธรรมดา)', 1;
    /* ตรวจเฉพาะเลขที่ใส่ / แก้ : เลขเดิมจาก CalLAB ที่ผิดรูปแบบไม่กันการแก้ช่องอื่น */
    IF @tax IS NOT NULL AND dbo.fn_Cus_TaxOk(@tax) = 0 AND NOT EXISTS (SELECT 1 FROM @cur WHERE TaxID = @tax)
        THROW 50514, N'เลขประจำตัวผู้เสียภาษี / บัตรประชาชน ต้องเป็นตัวเลข 13 หลักที่ถูกต้อง', 1;
    IF @legal = 'C' AND @tax IS NOT NULL SET @branch = ISNULL(@branch, '00000');
    IF @legal = 'P' SET @branch = NULL;
    IF @branch IS NOT NULL AND (LEN(@branch) <> 5 OR @branch LIKE '%[^0-9]%') THROW 50514, N'สาขาต้องเป็นตัวเลข 5 หลัก (00000 = สำนักงานใหญ่)', 1;
    IF @email IS NOT NULL AND @email NOT LIKE N'%_@_%._%' THROW 50517, N'อีเมลไม่ถูกต้อง', 1;
    IF @term IS NOT NULL AND @term NOT IN ('CASH', 'CREDIT', 'POSTCHEQUE') THROW 50518, N'เงื่อนไขการชำระไม่ถูกต้อง', 1;
    IF @days < 0 OR @days > 365 OR @limit < 0 OR @disc < 0 OR @disc > 100 THROW 50518, N'เครดิตวัน วงเงิน หรือส่วนลดไม่ถูกต้อง', 1;
    IF @saleId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Kpi_SalesPerson WHERE SaleID = @saleId AND IsActive = 1)
        THROW 50520, N'ไม่พบ Sale ผู้ดูแล', 1;

    /* เงื่อนไขเครดิต : เฉพาะบัญชี / ผู้จัดการ */
    IF @CanCredit = 0
    BEGIN
        IF @pid IS NULL AND (ISNULL(@term, 'CASH') <> 'CASH' OR @days IS NOT NULL OR @limit IS NOT NULL OR @disc <> 0)
            THROW 50518, N'เงื่อนไขเครดิต (เครดิตวัน วงเงิน ส่วนลด) ตั้งได้เฉพาะบัญชีหรือผู้จัดการ', 1;
        IF @pid IS NOT NULL AND EXISTS (SELECT 1 FROM @cur c WHERE ISNULL(c.CreditTerm, '') <> ISNULL(@term, '') OR ISNULL(c.CreditDays, -1) <> ISNULL(@days, -1)
                                           OR ISNULL(c.CreditLimit, -1) <> ISNULL(@limit, -1) OR c.DiscountPct <> @disc)
            THROW 50518, N'เงื่อนไขเครดิต (เครดิตวัน วงเงิน ส่วนลด) แก้ได้เฉพาะบัญชีหรือผู้จัดการ', 1;
        IF @pid IS NULL SET @term = 'CASH';
    END

    /* ลูกค้าซ้ำ : เลขผู้เสียภาษี + สาขา */
    DECLARE @dup NVARCHAR(300) = (SELECT TOP 1 CustomerNo + N' ' + AccountName FROM dbo.Cus_Party
                                  WHERE TaxID = @tax AND ISNULL(BranchNo, '') = ISNULL(@branch, '') AND (@pid IS NULL OR PartyID <> @pid));
    IF @tax IS NOT NULL AND @dup IS NOT NULL
    BEGIN
        DECLARE @m NVARCHAR(400) = N'เลขผู้เสียภาษีและสาขานี้มีในทะเบียนแล้ว : ' + @dup;
        THROW 50515, @m, 1;
    END

    BEGIN TRAN;
    DECLARE @created BIT = 0;
    IF @pid IS NULL
    BEGIN
        DECLARE @pre CHAR(1) = CASE @type WHEN 'BROKER' THEN 'B' WHEN 'FREELANCE' THEN 'F' ELSE 'N' END;
        DECLARE @next INT = 1 + ISNULL((SELECT MAX(TRY_CAST(SUBSTRING(CustomerNo, 2, 10) AS INT)) FROM dbo.Cus_Party WITH (UPDLOCK, HOLDLOCK)
                                        WHERE CustomerNo LIKE @pre + '[0-9][0-9][0-9][0-9][0-9]'), 0);
        SET @CustomerNo = @pre + RIGHT('00000' + CAST(@next AS VARCHAR(10)), 5);
        INSERT dbo.Cus_Party (CustomerNo, PartyType, LegalForm, AccountName, CertificateName, NameTH, TaxID, BranchNo, SaleID,
                              Phone, PhoneExt, Fax, Email, Website, MapUrl, DiscountPct, CreditTerm, CreditDays, CreditLimit, IsActive,
                              CustomerStatus, Note, CreatedBy, CreatedAt)
        VALUES (@CustomerNo, @type, @legal, @name, ISNULL(@certName, @name), @nameTH, @tax, @branch, @saleId,
                @phone, @phoneExt, @fax, @email, @web, @map, @disc, @term, @days, @limit, 1, 'PROSPECT', @note, @UserName, SYSDATETIME());
        SET @pid = SCOPE_IDENTITY(); SET @created = 1;

        /* แผนกแรก : ลูกค้าปลายทางได้แผนกหลักเสมอ ชื่อว่างใช้ "หลัก" · Broker / Freelance สร้างเมื่อกรอกชื่อ */
        DECLARE @uName NVARCHAR(150) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.unit'))), N'');
        IF @uName IS NULL AND @type = 'USER' SET @uName = N'หลัก';
        DECLARE @unitId INT = NULL;
        IF @uName IS NOT NULL
        BEGIN
            INSERT dbo.Cus_Unit (PartyID, UnitCode, UnitName, IsDefault, IsActive)
            VALUES (@pid, '01', LEFT(@uName, 150), 1, 1);
            SET @unitId = SCOPE_IDENTITY();
        END

        DECLARE @cName NVARCHAR(150) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.contact.name'))), N'');
        IF @cName IS NOT NULL
            INSERT dbo.Cus_Contact (PartyID, UnitID, ContactName, Position, Phone, Mobile, Email, IsDefault, IsRecall, IsActive, CreatedAt, CreatedBy)
            VALUES (@pid, @unitId, @cName, NULLIF(JSON_VALUE(@Json, '$.contact.position'), N''), NULLIF(JSON_VALUE(@Json, '$.contact.phone'), N''),
                    NULLIF(JSON_VALUE(@Json, '$.contact.mobile'), N''), NULLIF(JSON_VALUE(@Json, '$.contact.email'), N''), 1, 1, 1, SYSDATETIME(), @UserName);
    END
    ELSE
        UPDATE dbo.Cus_Party SET
            PartyType = @type, LegalForm = @legal, AccountName = @name, CertificateName = ISNULL(@certName, @name), NameTH = @nameTH,
            TaxID = @tax, BranchNo = @branch, Phone = @phone, PhoneExt = @phoneExt, Fax = @fax, Email = @email, Website = @web, MapUrl = @map,
            SaleID = CASE WHEN @legacy IS NULL THEN @saleId ELSE SaleID END,
            DiscountPct = @disc, CreditTerm = @term, CreditDays = @days, CreditLimit = @limit, IsActive = @active,
            Note = @note, UpdatedAt = SYSDATETIME(), UpdatedBy = @UserName
        WHERE PartyID = @pid;

    /* แปลงผู้สนใจในไปป์ไลน์ : ผูกดีลกับรหัสลูกค้า */
    IF @FromOppID IS NOT NULL
    BEGIN
        IF NOT EXISTS (SELECT 1 FROM dbo.Crm_Opportunity WHERE OppID = @FromOppID AND ClosedAt IS NULL AND CustomerID IS NULL)
            THROW 50521, N'ดีลนี้ปิดแล้ว หรือผูกกับลูกค้าแล้ว', 1;
        UPDATE dbo.Crm_Opportunity SET CustomerID = @CustomerNo, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME() WHERE OppID = @FromOppID;
    END
    COMMIT;
    SELECT CustomerNo = @CustomerNo, Created = @created;
END;
GO

/* ผู้ติดต่อ : ที่มาจาก CalLAB แก้ได้เฉพาะ "รับอีเมล Recall" และ "ใช้งาน" (sync ทับชื่อ เบอร์ อีเมล ทุกคืน) */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_SaveContact
    @ContactID INT = NULL, @CustomerNo VARCHAR(20), @Json NVARCHAR(MAX), @UserName NVARCHAR(100)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF ISJSON(@Json) = 0 THROW 50530, N'ข้อมูลผู้ติดต่อไม่ถูกต้อง', 1;
    IF @UserName IS NULL THROW 50509, N'ต้องเข้าระบบก่อนบันทึก', 1;
    DECLARE @pid INT = (SELECT PartyID FROM dbo.Cus_Party WHERE CustomerNo = @CustomerNo AND MergedInto IS NULL);
    IF @pid IS NULL THROW 50519, N'ไม่พบลูกค้า', 1;
    DECLARE @name NVARCHAR(150) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.name'))), N''),
            @pos NVARCHAR(100) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.position'))), N''),
            @phone NVARCHAR(100) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.phone'))), N''),
            @mobile NVARCHAR(50) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.mobile'))), N''),
            @email NVARCHAR(200) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.email'))), N''),
            @unit INT = TRY_CAST(JSON_VALUE(@Json, '$.unitId') AS INT),
            @def BIT = ISNULL(TRY_CAST(JSON_VALUE(@Json, '$.isDefault') AS BIT), 0),
            @recall BIT = ISNULL(TRY_CAST(JSON_VALUE(@Json, '$.isRecall') AS BIT), 0),
            @active BIT = ISNULL(TRY_CAST(JSON_VALUE(@Json, '$.active') AS BIT), 1);
    IF @unit IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Cus_Unit WHERE UnitID = @unit AND PartyID = @pid)
        THROW 50535, N'แผนกนี้ไม่ใช่ของลูกค้ารายนี้', 1;

    BEGIN TRAN;
    IF @ContactID IS NOT NULL
    BEGIN
        DECLARE @legacy INT, @cur NVARCHAR(150);
        SELECT @legacy = LegacyContactID, @cur = ContactName FROM dbo.Cus_Contact WITH (UPDLOCK) WHERE ContactID = @ContactID AND PartyID = @pid;
        IF @cur IS NULL THROW 50531, N'ไม่พบผู้ติดต่อ', 1;
        IF @legacy IS NOT NULL
        BEGIN
            UPDATE dbo.Cus_Contact SET IsRecall = @recall, IsActive = @active, UnitID = @unit, UpdatedAt = SYSDATETIME(), UpdatedBy = @UserName WHERE ContactID = @ContactID;
            COMMIT; SELECT ContactID = @ContactID; RETURN;
        END
    END
    IF @name IS NULL THROW 50532, N'กรุณาใส่ชื่อผู้ติดต่อ', 1;
    IF @email IS NOT NULL AND @email NOT LIKE N'%_@_%._%' THROW 50533, N'อีเมลผู้ติดต่อไม่ถูกต้อง', 1;
    IF @recall = 1 AND @email IS NULL THROW 50534, N'ผู้รับอีเมล Recall ต้องมีอีเมล', 1;
    IF @def = 1 AND @active = 1 UPDATE dbo.Cus_Contact SET IsDefault = 0 WHERE PartyID = @pid AND IsDefault = 1 AND ContactID <> ISNULL(@ContactID, 0);
    IF @ContactID IS NULL
    BEGIN
        INSERT dbo.Cus_Contact (PartyID, UnitID, ContactName, Position, Phone, Mobile, Email, IsDefault, IsRecall, IsActive, CreatedAt, CreatedBy)
        VALUES (@pid, @unit, @name, @pos, @phone, @mobile, @email, @def, @recall, @active, SYSDATETIME(), @UserName);
        SET @ContactID = SCOPE_IDENTITY();
    END
    ELSE
        UPDATE dbo.Cus_Contact SET ContactName = @name, Position = @pos, Phone = @phone, Mobile = @mobile, Email = @email, UnitID = @unit,
               IsDefault = CASE WHEN @active = 0 THEN 0 ELSE @def END, IsRecall = @recall, IsActive = @active,
               UpdatedAt = SYSDATETIME(), UpdatedBy = @UserName
        WHERE ContactID = @ContactID;
    COMMIT;
    SELECT ContactID = @ContactID;
END;
GO

/* แผนก / หน่วยงานของลูกค้า : รหัสซ้ำในบริษัทเดียวกันไม่ได้ แผนกเริ่มต้นมีได้แผนกเดียว */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_SaveUnit
    @UnitID INT = NULL, @CustomerNo VARCHAR(20), @Json NVARCHAR(MAX), @UserName NVARCHAR(100)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF ISJSON(@Json) = 0 THROW 50536, N'ข้อมูลแผนกไม่ถูกต้อง', 1;
    IF @UserName IS NULL THROW 50509, N'ต้องเข้าระบบก่อนบันทึก', 1;
    DECLARE @pid INT = (SELECT PartyID FROM dbo.Cus_Party WHERE CustomerNo = @CustomerNo AND MergedInto IS NULL);
    IF @pid IS NULL THROW 50519, N'ไม่พบลูกค้า', 1;
    DECLARE @code VARCHAR(10) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.code'))), ''),
            @name NVARCHAR(150) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.name'))), N''),
            @phone NVARCHAR(100) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.phone'))), N''),
            @email NVARCHAR(200) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.email'))), N''),
            @remark NVARCHAR(300) = NULLIF(LTRIM(RTRIM(JSON_VALUE(@Json, '$.remark'))), N''),
            @def BIT = ISNULL(TRY_CAST(JSON_VALUE(@Json, '$.isDefault') AS BIT), 0),
            @active BIT = ISNULL(TRY_CAST(JSON_VALUE(@Json, '$.active') AS BIT), 1);
    IF @name IS NULL THROW 50537, N'กรุณาใส่ชื่อแผนก', 1;
    IF @email IS NOT NULL AND @email NOT LIKE N'%_@_%._%' THROW 50538, N'อีเมลแผนกไม่ถูกต้อง', 1;
    IF @code IS NULL
    BEGIN
        DECLARE @n INT = 1 + ISNULL((SELECT MAX(TRY_CAST(UnitCode AS INT)) FROM dbo.Cus_Unit WHERE PartyID = @pid), 0);
        SET @code = RIGHT('00' + CAST(@n AS VARCHAR(10)), 2);
    END
    IF @code NOT LIKE '[A-Za-z0-9]%' OR @code LIKE '%[^A-Za-z0-9]%' THROW 50539, N'รหัสแผนกใช้ได้เฉพาะตัวอักษรและตัวเลข', 1;
    IF EXISTS (SELECT 1 FROM dbo.Cus_Unit WHERE PartyID = @pid AND UnitCode = @code AND (@UnitID IS NULL OR UnitID <> @UnitID))
        THROW 50540, N'รหัสแผนกนี้มีแล้ว', 1;
    IF @UnitID IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Cus_Unit WHERE UnitID = @UnitID AND PartyID = @pid)
        THROW 50541, N'ไม่พบแผนก', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Cus_Unit WHERE PartyID = @pid AND IsActive = 1 AND (@UnitID IS NULL OR UnitID <> @UnitID))
        SET @def = 1;
    IF @active = 0 SET @def = 0;

    BEGIN TRAN;
    IF @def = 1 AND @active = 1
        UPDATE dbo.Cus_Unit SET IsDefault = 0 WHERE PartyID = @pid AND IsDefault = 1 AND (@UnitID IS NULL OR UnitID <> @UnitID);
    IF @UnitID IS NULL
    BEGIN
        INSERT dbo.Cus_Unit (PartyID, UnitCode, UnitName, Phone, Email, Remark, IsDefault, IsActive)
        VALUES (@pid, @code, @name, @phone, @email, @remark, CASE WHEN @active = 1 THEN @def ELSE 0 END, @active);
        SET @UnitID = SCOPE_IDENTITY();
    END
    ELSE
        UPDATE dbo.Cus_Unit SET UnitCode = @code, UnitName = @name, Phone = @phone, Email = @email, Remark = @remark,
               IsDefault = CASE WHEN @active = 1 THEN @def ELSE 0 END, IsActive = @active
        WHERE UnitID = @UnitID;
    IF NOT EXISTS (SELECT 1 FROM dbo.Cus_Unit WHERE PartyID = @pid AND IsDefault = 1 AND IsActive = 1)
        UPDATE dbo.Cus_Unit SET IsDefault = 1
        WHERE UnitID = (SELECT TOP (1) UnitID FROM dbo.Cus_Unit WHERE PartyID = @pid AND IsActive = 1 ORDER BY UnitCode);
    COMMIT;
    SELECT UnitID = @UnitID;
END;
GO

/* ที่อยู่ : หนึ่งที่อยู่หลักต่อประเภท  ลูกค้าจาก CalLAB แก้ได้เฉพาะที่อยู่จัดส่ง (DELIVERY) */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_SaveAddress
    @CustomerNo VARCHAR(20), @AddrType VARCHAR(10), @Text NVARCHAR(500), @Province NVARCHAR(100) = NULL, @PostCode VARCHAR(5) = NULL,
    @UserName NVARCHAR(100)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @UserName IS NULL THROW 50509, N'ต้องเข้าระบบก่อนบันทึก', 1;
    DECLARE @pid INT, @legacy NVARCHAR(30);
    SELECT @pid = PartyID, @legacy = LegacyCustomerID FROM dbo.Cus_Party WHERE CustomerNo = @CustomerNo AND MergedInto IS NULL;
    IF @pid IS NULL THROW 50519, N'ไม่พบลูกค้า', 1;
    IF @AddrType NOT IN ('BILL', 'CERT', 'OFFICE', 'DELIVERY') THROW 50540, N'ประเภทที่อยู่ไม่ถูกต้อง', 1;
    IF @legacy IS NOT NULL AND @AddrType <> 'DELIVERY' THROW 50541, N'ที่อยู่ออกบิล / บนใบรับรอง / สำนักงาน ของลูกค้าจาก CalLAB แก้ในโปรแกรม CalLAB', 1;
    SET @Text = NULLIF(LTRIM(RTRIM(@Text)), N'');
    SET @PostCode = NULLIF(LTRIM(RTRIM(@PostCode)), '');
    IF @PostCode IS NOT NULL AND (LEN(@PostCode) <> 5 OR @PostCode LIKE '%[^0-9]%') THROW 50542, N'รหัสไปรษณีย์ต้องเป็นตัวเลข 5 หลัก', 1;

    BEGIN TRAN;
    DECLARE @aid INT = (SELECT TOP 1 AddressID FROM dbo.Cus_Address WITH (UPDLOCK, HOLDLOCK)
                        WHERE PartyID = @pid AND AddrType = @AddrType ORDER BY IsDefault DESC, AddressID);
    IF @Text IS NULL
        DELETE dbo.Cus_Address WHERE AddressID = @aid;
    ELSE IF @aid IS NULL
        INSERT dbo.Cus_Address (PartyID, AddrType, AddressText, Province, PostCode, IsDefault, UpdatedAt, UpdatedBy)
        VALUES (@pid, @AddrType, @Text, NULLIF(LTRIM(RTRIM(@Province)), N''), @PostCode, 1, SYSDATETIME(), @UserName);
    ELSE
        UPDATE dbo.Cus_Address SET AddressText = @Text, Province = NULLIF(LTRIM(RTRIM(@Province)), N''), PostCode = @PostCode,
               IsDefault = 1, UpdatedAt = SYSDATETIME(), UpdatedBy = @UserName
        WHERE AddressID = @aid;
    COMMIT;
END;
GO

/* รวมลูกค้า : ย้ายประวัติของลูกค้าที่สร้างในระบบใหม่ (@FromNo) ไปที่ @IntoNo แล้วปิดรหัสเดิม
   ใช้เมื่อ CalLAB สร้างลูกค้ารายเดียวกันแล้ว หรือสร้างซ้ำในระบบใหม่ */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_Merge
    @FromNo VARCHAR(20), @IntoNo VARCHAR(20), @UserName NVARCHAR(100)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @UserName IS NULL THROW 50509, N'ต้องเข้าระบบก่อนบันทึก', 1;
    DECLARE @f INT, @fLegacy NVARCHAR(30), @fMerged VARCHAR(20), @i INT, @iActive BIT, @iMerged VARCHAR(20);
    SELECT @f = PartyID, @fLegacy = LegacyCustomerID, @fMerged = MergedInto FROM dbo.Cus_Party WHERE CustomerNo = @FromNo;
    SELECT @i = PartyID, @iActive = IsActive, @iMerged = MergedInto FROM dbo.Cus_Party WHERE CustomerNo = @IntoNo;
    IF @f IS NULL OR @i IS NULL THROW 50550, N'ไม่พบลูกค้า', 1;
    IF @f = @i THROW 50551, N'เลือกลูกค้าคนละรหัส', 1;
    IF @fLegacy IS NOT NULL THROW 50552, N'รวมได้เฉพาะลูกค้าที่สร้างในระบบใหม่ (ลูกค้าจาก CalLAB ให้รวมในโปรแกรม CalLAB)', 1;
    IF @fMerged IS NOT NULL THROW 50553, N'ลูกค้านี้ถูกรวมไปแล้ว', 1;
    IF @iMerged IS NOT NULL OR @iActive = 0 THROW 50554, N'ลูกค้าปลายทางถูกปิดหรือรวมไปแล้ว', 1;

    DECLARE @moved TABLE (T SYSNAME, N INT);
    DECLARE @t SYSNAME, @c SYSNAME, @sql NVARCHAR(MAX), @n INT;
    BEGIN TRAN;
    /* 1) ตารางที่อ้างรหัสลูกค้าเป็นข้อความ */
    DECLARE r CURSOR LOCAL FAST_FORWARD FOR
        SELECT v.T, v.C FROM (VALUES
            ('Qt_Quotation','CustomerID'), ('Crm_Opportunity','CustomerID'), ('Cus_ServiceContract','CustomerNo'),
            ('Kpi_Complaint','CustomerID'), ('Kpi_CsatSurvey','CustomerID'), ('Pd_ReorderFollow','CustomerId'),
            ('Pd_StockMove','CustomerId'), ('Tr_Class','CustomerId'), ('Tr_LeadFollow','CustomerId'), ('Tr_Registration','CustomerId'),
            ('Rc_CustomerContact','CustomerID'), ('St_CertDelivery','CustomerID'),
            /* รายเดียวกัน : หนี้สินค้า บันทึกทวงหนี้ และเครื่องใน Recall ย้ายตามด้วย */
            ('Pd_SaleLine','CustomerId'), ('Ac_CollectLog','CustomerID'), ('Rc_Equipment','CustomerID')
        ) v (T, C)
        WHERE COL_LENGTH('dbo.' + v.T, v.C) IS NOT NULL;
    OPEN r; FETCH NEXT FROM r INTO @t, @c;
    WHILE @@FETCH_STATUS = 0
    BEGIN
        SET @sql = N'UPDATE dbo.' + QUOTENAME(@t) + N' SET ' + QUOTENAME(@c) + N' = @Into WHERE ' + QUOTENAME(@c) + N' = @From; SET @n = @@ROWCOUNT;';
        EXEC sp_executesql @sql, N'@Into VARCHAR(20), @From VARCHAR(20), @n INT OUTPUT', @IntoNo, @FromNo, @n OUTPUT;
        IF @n > 0 INSERT @moved VALUES (@t, @n);
        FETCH NEXT FROM r INTO @t, @c;
    END
    CLOSE r; DEALLOCATE r;
    /* ชื่อลูกค้าในใบเสนอราคาใช้ชื่อของรหัสปลายทาง */
    IF EXISTS (SELECT 1 FROM @moved WHERE T = 'Qt_Quotation')
        UPDATE q SET CustomerName = p.AccountName FROM dbo.Qt_Quotation q JOIN dbo.Cus_Party p ON p.PartyID = @i
        WHERE q.CustomerID = @IntoNo AND q.CustomerName <> p.AccountName AND q.QStatus IN ('DRAFT');

    /* 2) ตารางลูก (PartyID) : ย้ายทั้งหมด ยกเว้นที่ชนกับของปลายทาง (ปลายทางชนะ) */
    UPDATE dbo.Cus_Contact SET PartyID = @i, IsDefault = 0 WHERE PartyID = @f; SET @n = @@ROWCOUNT; IF @n > 0 INSERT @moved VALUES ('Cus_Contact', @n);
    UPDATE a SET PartyID = @i FROM dbo.Cus_Address a
    WHERE a.PartyID = @f AND NOT EXISTS (SELECT 1 FROM dbo.Cus_Address x WHERE x.PartyID = @i AND x.AddrType = a.AddrType);
    SET @n = @@ROWCOUNT; IF @n > 0 INSERT @moved VALUES ('Cus_Address', @n);
    DELETE dbo.Cus_Address WHERE PartyID = @f;
    UPDATE r2 SET PartyID = @i FROM dbo.Cus_Request r2
    WHERE r2.PartyID = @f AND r2.UnitID IS NULL AND NOT EXISTS (SELECT 1 FROM dbo.Cus_Request x WHERE x.PartyID = @i AND x.UnitID IS NULL AND x.ReqCode = r2.ReqCode);
    SET @n = @@ROWCOUNT; IF @n > 0 INSERT @moved VALUES ('Cus_Request', @n);
    DELETE dbo.Cus_Request WHERE PartyID = @f AND UnitID IS NULL;
    /* แผนก : รหัสที่ปลายทางยังไม่มีให้ย้ายทั้งแถว รหัสที่ซ้ำให้ชี้ผู้ติดต่อและคำขอไปแผนกปลายทางแล้วลบของต้นทาง */
    DECLARE @umap TABLE (OldID INT PRIMARY KEY, NewID INT NOT NULL);
    INSERT @umap (OldID, NewID)
    SELECT s.UnitID, d.UnitID FROM dbo.Cus_Unit s
    JOIN dbo.Cus_Unit d ON d.PartyID = @i AND d.UnitCode = s.UnitCode
    WHERE s.PartyID = @f;
    UPDATE u SET PartyID = @i, IsDefault = CASE WHEN EXISTS (SELECT 1 FROM dbo.Cus_Unit x WHERE x.PartyID = @i AND x.IsDefault = 1) THEN 0 ELSE u.IsDefault END
    FROM dbo.Cus_Unit u WHERE u.PartyID = @f AND NOT EXISTS (SELECT 1 FROM @umap m WHERE m.OldID = u.UnitID);
    SET @n = @@ROWCOUNT; IF @n > 0 INSERT @moved VALUES ('Cus_Unit', @n);
    UPDATE c SET UnitID = m.NewID FROM dbo.Cus_Contact c JOIN @umap m ON m.OldID = c.UnitID;
    UPDATE r3 SET UnitID = m.NewID FROM dbo.Cus_Request r3 JOIN @umap m ON m.OldID = r3.UnitID;
    UPDATE l2 SET UnitID = m.NewID FROM dbo.Cus_AgentLink l2 JOIN @umap m ON m.OldID = l2.UnitID;
    UPDATE h SET UnitID = m.NewID FROM dbo.Cus_SaleHist h JOIN @umap m ON m.OldID = h.UnitID;
    UPDATE r4 SET PartyID = @i FROM dbo.Cus_Request r4
    JOIN dbo.Cus_Unit u ON u.UnitID = r4.UnitID AND u.PartyID = @i
    WHERE r4.PartyID = @f AND NOT EXISTS (SELECT 1 FROM dbo.Cus_Request x WHERE x.PartyID = @i AND x.UnitID = r4.UnitID AND x.ReqCode = r4.ReqCode);
    DELETE dbo.Cus_Request WHERE PartyID = @f;
    DELETE dbo.Cus_Unit WHERE PartyID = @f;
    UPDATE g SET PartyID = @i FROM dbo.Cus_GroupSale g
    WHERE g.PartyID = @f AND NOT EXISTS (SELECT 1 FROM dbo.Cus_GroupSale x WHERE x.PartyID = @i AND x.GroupCode = g.GroupCode);
    DELETE dbo.Cus_GroupSale WHERE PartyID = @f;
    UPDATE dbo.Cus_GroupSaleHist SET PartyID = @i WHERE PartyID = @f;
    UPDATE dbo.Cus_SaleHist SET PartyID = @i WHERE PartyID = @f;
    UPDATE dbo.Cus_StatusHist SET PartyID = @i WHERE PartyID = @f;
    UPDATE dbo.Cus_Commission SET EndUserID = @i WHERE EndUserID = @f;
    UPDATE dbo.Cus_Commission SET AgentID = @i WHERE AgentID = @f;
    UPDATE l SET EndUserID = @i FROM dbo.Cus_AgentLink l
    WHERE l.EndUserID = @f AND NOT EXISTS (SELECT 1 FROM dbo.Cus_AgentLink x WHERE x.EndUserID = @i AND ISNULL(x.UnitID, -1) = ISNULL(l.UnitID, -1) AND x.AgentID = l.AgentID);
    DELETE dbo.Cus_AgentLink WHERE EndUserID = @f;
    UPDATE l SET AgentID = @i FROM dbo.Cus_AgentLink l
    WHERE l.AgentID = @f AND NOT EXISTS (SELECT 1 FROM dbo.Cus_AgentLink x WHERE x.AgentID = @i AND ISNULL(x.UnitID, -1) = ISNULL(l.UnitID, -1) AND x.EndUserID = l.EndUserID);
    DELETE dbo.Cus_AgentLink WHERE AgentID = @f;
    IF NOT EXISTS (SELECT 1 FROM dbo.Cus_AgentProfile WHERE PartyID = @i) UPDATE dbo.Cus_AgentProfile SET PartyID = @i WHERE PartyID = @f;
    DELETE dbo.Cus_AgentProfile WHERE PartyID = @f;

    /* 3) ข้อมูลที่ปลายทางยังว่าง เติมจากรหัสเดิม (ไม่ทับ) */
    DECLARE @fTax VARCHAR(13), @fBr VARCHAR(5), @fDays SMALLINT, @fLimit DECIMAL(18,2), @fSale INT, @fNote NVARCHAR(500);
    SELECT @fTax = TaxID, @fBr = BranchNo, @fDays = CreditDays, @fLimit = CreditLimit, @fSale = SaleID, @fNote = Note FROM dbo.Cus_Party WHERE PartyID = @f;
    UPDATE dbo.Cus_Party SET IsActive = 0, MergedInto = @IntoNo, TaxID = NULL, UpdatedAt = SYSDATETIME(), UpdatedBy = @UserName WHERE PartyID = @f;
    UPDATE i SET BranchNo = CASE WHEN i.TaxID IS NULL AND @fTax IS NOT NULL THEN ISNULL(i.BranchNo, @fBr) ELSE i.BranchNo END,
                 TaxID = CASE WHEN i.TaxID IS NULL AND @fTax IS NOT NULL
                               AND NOT EXISTS (SELECT 1 FROM dbo.Cus_Party x WHERE x.TaxID = @fTax AND ISNULL(x.BranchNo, '') = ISNULL(ISNULL(i.BranchNo, @fBr), '') AND x.PartyID <> @i)
                              THEN @fTax ELSE i.TaxID END,
                 CreditDays = ISNULL(i.CreditDays, @fDays), CreditLimit = ISNULL(i.CreditLimit, @fLimit), SaleID = ISNULL(i.SaleID, @fSale),
                 Note = LEFT(ISNULL(i.Note + N' · ', N'') + N'รวมจาก ' + @FromNo + ISNULL(N' : ' + @fNote, N''), 500),
                 UpdatedAt = SYSDATETIME(), UpdatedBy = @UserName
    FROM dbo.Cus_Party i WHERE i.PartyID = @i;

    /* ประวัติชื่อ / ที่อยู่ และการเปลี่ยนนิติบุคคล (Customer_Change.sql ลำดับ 19) ตามไปรหัสปลายทาง */
    IF OBJECT_ID('dbo.Cus_PartyHist') IS NOT NULL
        EXEC sp_executesql N'UPDATE dbo.Cus_PartyHist SET PartyID = @i WHERE PartyID = @f', N'@i INT, @f INT', @i, @f;
    IF OBJECT_ID('dbo.Cus_Succession') IS NOT NULL
        EXEC sp_executesql N'UPDATE dbo.Cus_Succession SET IntoNo = @Into WHERE IntoNo = @From;
                             UPDATE dbo.Cus_Succession SET DebtorNo = @Into WHERE DebtorNo = @From;',
             N'@Into VARCHAR(20), @From VARCHAR(20)', @IntoNo, @FromNo;

    DECLARE @json NVARCHAR(MAX) = (SELECT T AS t, N AS n FROM @moved FOR JSON PATH);
    INSERT dbo.Cus_MergeLog (FromNo, IntoNo, Moved, MergedBy) VALUES (@FromNo, @IntoNo, @json, @UserName);
    COMMIT;
    SELECT Moved = ISNULL(@json, N'[]');
END;
GO
/* ---------- B9. ตรวจข้อมูลก่อนย้าย (ลูกค้าจาก CalLAB ที่ประเภทเดิมอาจผิด) ----------
   ระบบเดิมเก็บ Broker ปนกับลูกค้า : Type = Broker / "-" และช่อง Contact Name ที่ขึ้นต้นด้วย "ลูกค้า…" (ชื่อนายหน้าที่พามา)
   ผู้ตรวจเลือกประเภทใหม่ ผูกนายหน้า แล้วกดตรวจแล้ว  sync ทุกคืนไม่ทับประเภทที่แก้แล้ว (ตั้งครั้งแรกเท่านั้น) */
IF OBJECT_ID('dbo.Cus_DataReview') IS NULL
CREATE TABLE dbo.Cus_DataReview (
    PartyID     INT PRIMARY KEY REFERENCES dbo.Cus_Party(PartyID),
    ReviewedBy  NVARCHAR(100) NOT NULL,
    ReviewedAt  DATETIME2(0) NOT NULL DEFAULT SYSDATETIME(),
    Note        NVARCHAR(300) NULL
);
GO
CREATE OR ALTER VIEW dbo.v_Cus_ReviewQueue AS
SELECT p.PartyID, p.CustomerNo, p.AccountName, p.PartyType, p.LegacyType, p.LegacyContact,
       Reason = CASE WHEN p.LegacyContact LIKE N'ลูกค้า%' THEN 'CONTACT'
                     WHEN p.LegacyType LIKE N'Broker%' THEN 'BROKER'
                     ELSE 'NO_TYPE' END,
       Agents = STUFF((SELECT N', ' + a.CustomerNo + N' ' + a.AccountName
                       FROM dbo.Cus_AgentLink l JOIN dbo.Cus_Party a ON a.PartyID = l.AgentID
                       WHERE l.EndUserID = p.PartyID AND l.EndDate IS NULL
                       ORDER BY a.AccountName FOR XML PATH(''), TYPE).value('.', 'NVARCHAR(MAX)'), 1, 2, N''),
       Clients = (SELECT COUNT(*) FROM dbo.Cus_AgentLink l WHERE l.AgentID = p.PartyID AND l.EndDate IS NULL),
       ReviewedBy = r.ReviewedBy, ReviewedAt = r.ReviewedAt, ReviewNote = r.Note
FROM dbo.Cus_Party p
LEFT JOIN dbo.Cus_DataReview r ON r.PartyID = p.PartyID
WHERE p.LegacyCustomerID IS NOT NULL AND p.IsActive = 1 AND p.MergedInto IS NULL
  AND (p.LegacyContact LIKE N'ลูกค้า%' OR p.LegacyType LIKE N'Broker%'
       OR NULLIF(LTRIM(RTRIM(p.LegacyType)), N'') IS NULL OR LTRIM(p.LegacyType) LIKE N'-%');
GO
CREATE OR ALTER PROCEDURE dbo.sp_Cus_ReviewSave
    @CustomerNo VARCHAR(20), @PartyType VARCHAR(10) = NULL, @AgentNo VARCHAR(20) = NULL,
    @Done BIT = 1, @Note NVARCHAR(300) = NULL, @UserName NVARCHAR(100)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @pid INT, @type VARCHAR(10);
    SELECT @pid = PartyID, @type = PartyType FROM dbo.Cus_Party WHERE CustomerNo = @CustomerNo AND MergedInto IS NULL;
    IF @pid IS NULL THROW 50540, N'ไม่พบลูกค้า', 1;
    SET @PartyType = NULLIF(@PartyType, ''); SET @AgentNo = NULLIF(@AgentNo, '');
    IF @PartyType IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Cus_PartyType WHERE PartyType = @PartyType)
        THROW 50541, N'ประเภทลูกค้าไม่ถูกต้อง', 1;
    BEGIN TRAN;
    IF @PartyType IS NOT NULL AND @PartyType <> @type
    BEGIN
        IF @PartyType <> 'USER' AND EXISTS (SELECT 1 FROM dbo.Cus_AgentLink WHERE EndUserID = @pid AND EndDate IS NULL)
            THROW 50542, N'ลูกค้านี้ผูกกับนายหน้าอยู่ ยกเลิกการผูกที่หน้านายหน้าก่อน แล้วจึงเปลี่ยนเป็น Broker / Freelance', 1;
        IF @PartyType = 'USER' AND EXISTS (SELECT 1 FROM dbo.Cus_AgentLink WHERE AgentID = @pid AND EndDate IS NULL)
            THROW 50543, N'รายนี้เป็นนายหน้าที่ดูแลลูกค้าอยู่ ยกเลิกการผูกก่อน แล้วจึงเปลี่ยนเป็นลูกค้าปลายทาง', 1;
        UPDATE dbo.Cus_Party SET PartyType = @PartyType,
               LegalForm = CASE WHEN @PartyType = 'FREELANCE' THEN 'P' ELSE LegalForm END,
               BranchNo = CASE WHEN @PartyType = 'FREELANCE' THEN NULL ELSE BranchNo END,
               UpdatedAt = SYSDATETIME(), UpdatedBy = @UserName
        WHERE PartyID = @pid;
        IF @PartyType <> 'USER' AND NOT EXISTS (SELECT 1 FROM dbo.Cus_AgentProfile WHERE PartyID = @pid)
            INSERT dbo.Cus_AgentProfile (PartyID, WHTPct) VALUES (@pid, CASE WHEN @PartyType = 'FREELANCE' THEN 3 END);
        SET @type = @PartyType;
    END;
    IF @AgentNo IS NOT NULL
    BEGIN
        IF @type <> 'USER' THROW 50544, N'ผูกนายหน้าได้เฉพาะลูกค้าปลายทาง (End User)', 1;
        EXEC dbo.sp_Cus_SaveAgentLink @AgentNo = @AgentNo, @EndUserNo = @CustomerNo, @NotifyVia = 'AGENT',
             @Remark = N'ผูกจากการตรวจข้อมูลก่อนย้าย', @UserName = @UserName;
    END;
    IF @Done = 1
        MERGE dbo.Cus_DataReview AS t USING (SELECT PartyID = @pid) AS s ON t.PartyID = s.PartyID
        WHEN MATCHED THEN UPDATE SET ReviewedBy = @UserName, ReviewedAt = SYSDATETIME(), Note = NULLIF(@Note, N'')
        WHEN NOT MATCHED THEN INSERT (PartyID, ReviewedBy, Note) VALUES (@pid, @UserName, NULLIF(@Note, N''));
    ELSE
        DELETE dbo.Cus_DataReview WHERE PartyID = @pid;
    COMMIT;
END;
GO
PRINT N'Auth_Customer.sql : ติดตั้งแล้ว';
GO
