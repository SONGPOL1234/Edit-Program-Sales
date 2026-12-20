/* =====================================================================
   CalLAB Bridge ส่วนที่ 2 : Customer Master / Product & Stock / Training
   SQL Server 2016 SP1 ขึ้นไป  ·  รันหลัง CalLAB_Bridge.sql
   และหลัง Customer_Design.sql, Product_Stock.sql, Training_Management.sql
   ---------------------------------------------------------------------
   หลักการเดียวกับส่วนที่ 1 : ไม่แก้ตารางเดิมของ CalLAB  อ่านผ่าน View v_CL_* แล้วเติมตารางระบบใหม่
   คอลัมน์ที่เพิ่มในตารางระบบใหม่ (ไม่ใช่ตารางเดิม) ใช้เก็บรหัสอ้างอิงกลับไป CalLAB
   ===================================================================== */
SET NOCOUNT ON;
GO

/* =====================================================================
   A) CUSTOMER MASTER
   ===================================================================== */
IF COL_LENGTH('dbo.Cus_Party','LegacyCustomerID') IS NULL
    ALTER TABLE dbo.Cus_Party ADD LegacyCustomerID NVARCHAR(15) NULL, SaleTechID NVARCHAR(5) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Cus_Party_Legacy')
    CREATE UNIQUE INDEX UX_Cus_Party_Legacy ON dbo.Cus_Party(LegacyCustomerID) WHERE LegacyCustomerID IS NOT NULL;
GO
IF COL_LENGTH('dbo.Cus_Contact','LegacyContactID') IS NULL
    ALTER TABLE dbo.Cus_Contact ADD LegacyContactID INT NULL;
GO

/* ข้อ Customer Request เดิม (tblCustomerReq.Cert00..Package05) : ตั้งชื่อชั่วคราว แก้ LabelTH ภายหลังให้ตรงหน้าจอเดิม */
INSERT dbo.Cus_RequestItem (ReqCode, Section, LabelTH, SortNo)
SELECT v.ReqCode, v.Section, v.LabelTH, v.SortNo
FROM (VALUES
  ('L_CERT00','CERTIFICATE',N'Cert00 (ระบบเดิม)',0),
  ('L_CERT01','CERTIFICATE',N'Cert01 (ระบบเดิม)',1),
  ('L_CERT02','CERTIFICATE',N'Cert02 (ระบบเดิม)',2),
  ('L_CERT03','CERTIFICATE',N'Cert03 (ระบบเดิม)',3),
  ('L_CERT04','CERTIFICATE',N'Cert04 (ระบบเดิม)',4),
  ('L_CERT05','CERTIFICATE',N'Cert05 (ระบบเดิม)',5),
  ('L_CERT06','CERTIFICATE',N'Cert06 (ระบบเดิม)',6),
  ('L_CERT07','CERTIFICATE',N'Cert07 (ระบบเดิม)',7),
  ('L_CERT_NOTE','CERTIFICATE',N'CertReq ข้อความ (ระบบเดิม)',99),
  ('L_DATA00','DATA',N'Data00 (ระบบเดิม)',0),
  ('L_DATA01','DATA',N'Data01 (ระบบเดิม)',1),
  ('L_DATA02','DATA',N'Data02 (ระบบเดิม)',2),
  ('L_DATA03','DATA',N'Data03 (ระบบเดิม)',3),
  ('L_DATA04','DATA',N'Data04 (ระบบเดิม)',4),
  ('L_DATA05','DATA',N'Data05 (ระบบเดิม)',5),
  ('L_DATA06','DATA',N'Data06 (ระบบเดิม)',6),
  ('L_DATA07','DATA',N'Data07 (ระบบเดิม)',7),
  ('L_DATA08','DATA',N'Data08 (ระบบเดิม)',8),
  ('L_DATA09','DATA',N'Data09 (ระบบเดิม)',9),
  ('L_DATA10','DATA',N'Data10 (ระบบเดิม)',10),
  ('L_DATA11','DATA',N'Data11 (ระบบเดิม)',11),
  ('L_DATA_NOTE','DATA',N'DataReq ข้อความ (ระบบเดิม)',99),
  ('L_ONSITE00','ONSITE',N'Onsite00 (ระบบเดิม)',0),
  ('L_ONSITE01','ONSITE',N'Onsite01 (ระบบเดิม)',1),
  ('L_ONSITE02','ONSITE',N'Onsite02 (ระบบเดิม)',2),
  ('L_ONSITE03','ONSITE',N'Onsite03 (ระบบเดิม)',3),
  ('L_ONSITE04','ONSITE',N'Onsite04 (ระบบเดิม)',4),
  ('L_ONSITE05','ONSITE',N'Onsite05 (ระบบเดิม)',5),
  ('L_ONSITE_NOTE','ONSITE',N'OnsiteReq ข้อความ (ระบบเดิม)',99),
  ('L_STICKER00','STICKER',N'Sticker00 (ระบบเดิม)',0),
  ('L_STICKER01','STICKER',N'Sticker01 (ระบบเดิม)',1),
  ('L_STICKER02','STICKER',N'Sticker02 (ระบบเดิม)',2),
  ('L_STICKER03','STICKER',N'Sticker03 (ระบบเดิม)',3),
  ('L_STICKER04','STICKER',N'Sticker04 (ระบบเดิม)',4),
  ('L_STICKER05','STICKER',N'Sticker05 (ระบบเดิม)',5),
  ('L_STICKER06','STICKER',N'Sticker06 (ระบบเดิม)',6),
  ('L_STICKER07','STICKER',N'Sticker07 (ระบบเดิม)',7),
  ('L_STICKER_NOTE','STICKER',N'StickerReq ข้อความ (ระบบเดิม)',99),
  ('L_SPECIAL00','SPECIAL',N'Special00 (ระบบเดิม)',0),
  ('L_SPECIAL01','SPECIAL',N'Special01 (ระบบเดิม)',1),
  ('L_SPECIAL02','SPECIAL',N'Special02 (ระบบเดิม)',2),
  ('L_SPECIAL03','SPECIAL',N'Special03 (ระบบเดิม)',3),
  ('L_SPECIAL04','SPECIAL',N'Special04 (ระบบเดิม)',4),
  ('L_SPECIAL05','SPECIAL',N'Special05 (ระบบเดิม)',5),
  ('L_SPECIAL06','SPECIAL',N'Special06 (ระบบเดิม)',6),
  ('L_SPECIAL07','SPECIAL',N'Special07 (ระบบเดิม)',7),
  ('L_SPECIAL08','SPECIAL',N'Special08 (ระบบเดิม)',8),
  ('L_SPECIAL09','SPECIAL',N'Special09 (ระบบเดิม)',9),
  ('L_SPECIAL10','SPECIAL',N'Special10 (ระบบเดิม)',10),
  ('L_SPECIAL11','SPECIAL',N'Special11 (ระบบเดิม)',11),
  ('L_SPECIAL_NOTE','SPECIAL',N'SpecialReq ข้อความ (ระบบเดิม)',99),
  ('L_PACKAGE00','PACKAGE',N'Package00 (ระบบเดิม)',0),
  ('L_PACKAGE01','PACKAGE',N'Package01 (ระบบเดิม)',1),
  ('L_PACKAGE02','PACKAGE',N'Package02 (ระบบเดิม)',2),
  ('L_PACKAGE03','PACKAGE',N'Package03 (ระบบเดิม)',3),
  ('L_PACKAGE04','PACKAGE',N'Package04 (ระบบเดิม)',4),
  ('L_PACKAGE05','PACKAGE',N'Package05 (ระบบเดิม)',5),
  ('L_PACKAGE_NOTE','PACKAGE',N'PackageReq ข้อความ (ระบบเดิม)',99)
) v(ReqCode, Section, LabelTH, SortNo)
WHERE NOT EXISTS (SELECT 1 FROM dbo.Cus_RequestItem i WHERE i.ReqCode = v.ReqCode);
GO

/* ประเภทลูกค้าจาก CustomerType / ClientType เดิม  -- ตรวจสอบคำที่ใช้จริงด้วยชุดตรวจท้ายไฟล์ */
CREATE OR ALTER VIEW dbo.v_CL_CustomerParty
AS
SELECT c.CustomerID,
       CustomerNo   = CAST(LEFT(c.CustomerID, 20) AS VARCHAR(20)),
       PartyType    = CAST(CASE
                         WHEN CONCAT(c.CustomerType, N'|', c.ClientType) LIKE N'%broker%'  THEN 'BROKER'
                         WHEN CONCAT(c.CustomerType, N'|', c.ClientType) LIKE N'%freelan%' THEN 'FREELANCE'
                         ELSE 'USER' END AS VARCHAR(10)),
       AccountName  = COALESCE(NULLIF(LTRIM(RTRIM(c.CustomerName)), N''), NULLIF(LTRIM(RTRIM(c.CustomerNameEng)), N''), c.CustomerID),
       CertificateName = COALESCE(NULLIF(LTRIM(RTRIM(c.CustomerName)), N''), c.CustomerNameEng),
       NameTH       = c.CustomerName,
       TaxID        = CASE WHEN LEN(x.TaxDigits) = 13 THEN CAST(x.TaxDigits AS VARCHAR(13)) END,
       BranchNo     = CAST(CASE WHEN c.BranchName LIKE N'%ใหญ่%' OR c.BranchName LIKE N'%head%' OR c.BranchName LIKE N'%H.O%' THEN '00000'
                                WHEN TRY_CONVERT(INT, x.BranchDigits) IS NOT NULL THEN RIGHT('00000' + x.BranchDigits, 5) END AS VARCHAR(5)),
       SaleTechID   = c.TechId,
       Phone = c.PhoneNo, Fax = c.FaxNo, Email = c.CustomerEmail, Website = c.CustomerWebsite, MapUrl = c.Map,
       DiscountPct  = CAST(CASE WHEN c.DiscountP BETWEEN 0 AND 100 THEN c.DiscountP ELSE 0 END AS DECIMAL(5,2)),
       CreditTerm   = CAST(CASE WHEN c.CreditCheque = 1 THEN 'POSTCHEQUE' WHEN c.CreditCredit = 1 THEN 'CREDIT' WHEN c.CreditCash = 1 THEN 'CASH' END AS VARCHAR(10)),
       IsActive     = CAST(ISNULL(c.CustomerStatus, 1) AS BIT),        -- ตรวจสอบ: CustomerStatus = 1 คือใช้งานอยู่
       LegacyType   = LEFT(CONCAT(c.CustomerType, CASE WHEN NULLIF(c.ClientType, N'') IS NOT NULL THEN N' / ' + c.ClientType END), 30),
       LegacyContact = LEFT(c.ContactName, 300),
       BillAddress  = COALESCE(NULLIF(LTRIM(RTRIM(c.AddressAccount)), N''), NULLIF(LTRIM(RTRIM(c.Address)), N'')),
       OfficeAddress = NULLIF(LTRIM(RTRIM(c.Address)), N'')
FROM dbo.Customer c
CROSS APPLY (SELECT TaxDigits = REPLACE(REPLACE(REPLACE(ISNULL(c.TaxNo, N''), N'-', N''), N' ', N''), N'.', N''),
                    BranchDigits = NULLIF(LEFT(SUBSTRING(ISNULL(c.BranchName, N''), PATINDEX(N'%[0-9]%', ISNULL(c.BranchName, N'') + N'0'), 5),
                                               PATINDEX(N'%[^0-9]%', SUBSTRING(ISNULL(c.BranchName, N''), PATINDEX(N'%[0-9]%', ISNULL(c.BranchName, N'') + N'0'), 5) + N'x') - 1), N'')) x
WHERE NULLIF(c.CustomerID, N'') IS NOT NULL;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Cus_SyncFromCalLAB
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;

    /* 1) ลูกค้า : ประเภท (PartyType/LegalForm) ตั้งค่าตอนสร้างครั้งแรกเท่านั้น หลังจากนั้นแก้ในระบบใหม่ */
    MERGE dbo.Cus_Party AS t
    USING dbo.v_CL_CustomerParty AS s ON t.LegacyCustomerID = s.CustomerID
    WHEN MATCHED THEN UPDATE SET
        AccountName = s.AccountName, CertificateName = s.CertificateName, NameTH = s.NameTH, BranchNo = ISNULL(s.BranchNo, t.BranchNo),
        SaleTechID = s.SaleTechID, Phone = s.Phone, Fax = s.Fax, Email = s.Email, Website = s.Website, MapUrl = s.MapUrl,
        DiscountPct = s.DiscountPct, CreditTerm = ISNULL(s.CreditTerm, t.CreditTerm), IsActive = s.IsActive,
        LegacyType = s.LegacyType, LegacyContact = s.LegacyContact, UpdatedAt = SYSDATETIME()
    WHEN NOT MATCHED BY TARGET AND NOT EXISTS (SELECT 1 FROM dbo.Cus_Party p WHERE p.CustomerNo = s.CustomerNo) THEN INSERT
        (CustomerNo, PartyType, LegalForm, AccountName, CertificateName, NameTH, BranchNo, SaleTechID, Phone, Fax, Email, Website, MapUrl,
         DiscountPct, CreditTerm, IsActive, LegacyType, LegacyContact, LegacyCustomerID)
        VALUES (s.CustomerNo, s.PartyType, CASE WHEN s.PartyType = 'FREELANCE' THEN 'P' ELSE 'C' END, s.AccountName, s.CertificateName, s.NameTH,
         s.BranchNo, s.SaleTechID, s.Phone, s.Fax, s.Email, s.Website, s.MapUrl, s.DiscountPct, s.CreditTerm, s.IsActive,
         s.LegacyType, s.LegacyContact, s.CustomerID);

    /* 2) เลขผู้เสียภาษี : ใส่เฉพาะที่ไม่ชนกัน (ข้อมูลเดิมมีลูกค้าซ้ำได้) ที่ชนดูได้จาก v_CL_DuplicateTax */
    ;WITH s AS (
        SELECT p.PartyID, v.TaxID, Br = ISNULL(p.BranchNo, v.BranchNo),
               rn = ROW_NUMBER() OVER (PARTITION BY v.TaxID, ISNULL(p.BranchNo, v.BranchNo) ORDER BY v.IsActive DESC, v.CustomerID)
        FROM dbo.Cus_Party p JOIN dbo.v_CL_CustomerParty v ON v.CustomerID = p.LegacyCustomerID
        WHERE v.TaxID IS NOT NULL AND p.TaxID IS NULL)
    UPDATE p SET TaxID = s.TaxID
    FROM dbo.Cus_Party p JOIN s ON s.PartyID = p.PartyID
    WHERE s.rn = 1
      AND NOT EXISTS (SELECT 1 FROM dbo.Cus_Party x WHERE x.TaxID = s.TaxID AND ISNULL(x.BranchNo, '') = ISNULL(s.Br, '') AND x.PartyID <> p.PartyID);

    /* 3) ที่อยู่ : ที่อยู่ออกบิล สำนักงาน บนใบรับรอง เป็นของ CalLAB (แก้ที่นั่น) ข้อความเปลี่ยน = อัปเดต (ลูกค้าย้ายที่อยู่)
          ประวัติที่อยู่เดิมเก็บโดย trigger ใน Customer_Change.sql  ที่อยู่จัดส่งแก้ในระบบขาย ไม่แตะ  ยังไม่มีประเภทนั้น = เพิ่ม */
    UPDATE x SET AddressText = LEFT(a.Txt, 500)
    FROM dbo.Cus_Address x
    JOIN dbo.Cus_Party p ON p.PartyID = x.PartyID
    JOIN dbo.v_CL_CustomerParty v ON v.CustomerID = p.LegacyCustomerID
    CROSS APPLY (VALUES ('BILL', v.BillAddress), ('OFFICE', v.OfficeAddress), ('CERT', v.OfficeAddress)) a(AddrType, Txt)
    WHERE x.AddrType = a.AddrType AND a.Txt IS NOT NULL AND x.AddressText <> LEFT(a.Txt, 500);
    INSERT dbo.Cus_Address (PartyID, AddrType, AddressText, IsDefault)
    SELECT p.PartyID, a.AddrType, LEFT(a.Txt, 500), 1
    FROM dbo.Cus_Party p
    JOIN dbo.v_CL_CustomerParty v ON v.CustomerID = p.LegacyCustomerID
    CROSS APPLY (VALUES ('BILL', v.BillAddress), ('OFFICE', v.OfficeAddress), ('CERT', v.OfficeAddress)) a(AddrType, Txt)
    WHERE a.Txt IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM dbo.Cus_Address x WHERE x.PartyID = p.PartyID AND x.AddrType = a.AddrType);

    /* 4) ผู้ติดต่อ : Contact.IDnumber = CustomerID (ยืนยันแล้ว) */
    MERGE dbo.Cus_Contact AS t
    USING (SELECT p.PartyID, c.ContactID, c.ContactName, c.PositionC, c.PhoneC, c.FaxC, c.EmailC, c.IsDefault
           FROM dbo.v_CL_Contact c JOIN dbo.Cus_Party p ON p.LegacyCustomerID = c.CustomerID
           WHERE NULLIF(c.ContactName, N'') IS NOT NULL) AS s
       ON t.LegacyContactID = s.ContactID
    WHEN MATCHED THEN UPDATE SET PartyID = s.PartyID, ContactName = LEFT(s.ContactName, 150), Position = LEFT(s.PositionC, 100),
         Phone = LEFT(s.PhoneC, 100), Fax = LEFT(s.FaxC, 50), Email = LEFT(s.EmailC, 200), IsDefault = ISNULL(s.IsDefault, 0)
    WHEN NOT MATCHED THEN INSERT (PartyID, ContactName, Position, Phone, Fax, Email, IsDefault, LegacyContactID)
         VALUES (s.PartyID, LEFT(s.ContactName, 150), LEFT(s.PositionC, 100), LEFT(s.PhoneC, 100), LEFT(s.FaxC, 50), LEFT(s.EmailC, 200), ISNULL(s.IsDefault, 0), s.ContactID);

    /* 5) Customer Request ระดับบริษัท (UnitID = NULL) */
    INSERT dbo.Cus_Request (PartyID, UnitID, ReqCode, Mode)
    SELECT p.PartyID, NULL, f.ReqCode, 'Y'
    FROM dbo.tblCustomerReq r
    JOIN dbo.Cus_Party p ON p.LegacyCustomerID = r.CustomerID
    CROSS APPLY (VALUES
        ('L_CERT00', r.Cert00),
        ('L_CERT01', r.Cert01),
        ('L_CERT02', r.Cert02),
        ('L_CERT03', r.Cert03),
        ('L_CERT04', r.Cert04),
        ('L_CERT05', r.Cert05),
        ('L_CERT06', r.Cert06),
        ('L_CERT07', r.Cert07),
        ('L_DATA00', r.Data00),
        ('L_DATA01', r.Data01),
        ('L_DATA02', r.Data02),
        ('L_DATA03', r.Data03),
        ('L_DATA04', r.Data04),
        ('L_DATA05', r.Data05),
        ('L_DATA06', r.Data06),
        ('L_DATA07', r.Data07),
        ('L_DATA08', r.Data08),
        ('L_DATA09', r.Data09),
        ('L_DATA10', r.Data10),
        ('L_DATA11', r.Data11),
        ('L_ONSITE00', r.Onsite00),
        ('L_ONSITE01', r.Onsite01),
        ('L_ONSITE02', r.Onsite02),
        ('L_ONSITE03', r.Onsite03),
        ('L_ONSITE04', r.Onsite04),
        ('L_ONSITE05', r.Onsite05),
        ('L_STICKER00', r.Sticker00),
        ('L_STICKER01', r.Sticker01),
        ('L_STICKER02', r.Sticker02),
        ('L_STICKER03', r.Sticker03),
        ('L_STICKER04', r.Sticker04),
        ('L_STICKER05', r.Sticker05),
        ('L_STICKER06', r.Sticker06),
        ('L_STICKER07', r.Sticker07),
        ('L_SPECIAL00', r.Special00),
        ('L_SPECIAL01', r.Special01),
        ('L_SPECIAL02', r.Special02),
        ('L_SPECIAL03', r.Special03),
        ('L_SPECIAL04', r.Special04),
        ('L_SPECIAL05', r.Special05),
        ('L_SPECIAL06', r.Special06),
        ('L_SPECIAL07', r.Special07),
        ('L_SPECIAL08', r.Special08),
        ('L_SPECIAL09', r.Special09),
        ('L_SPECIAL10', r.Special10),
        ('L_SPECIAL11', r.Special11),
        ('L_PACKAGE00', r.Package00),
        ('L_PACKAGE01', r.Package01),
        ('L_PACKAGE02', r.Package02),
        ('L_PACKAGE03', r.Package03),
        ('L_PACKAGE04', r.Package04),
        ('L_PACKAGE05', r.Package05)
    ) f(ReqCode, Flag)
    WHERE f.Flag = 1
      AND NOT EXISTS (SELECT 1 FROM dbo.Cus_Request x WHERE x.PartyID = p.PartyID AND x.UnitID IS NULL AND x.ReqCode = f.ReqCode);

    MERGE dbo.Cus_Request AS t
    USING (SELECT p.PartyID, n.ReqCode, Note = LEFT(n.Txt, 500)
           FROM dbo.tblCustomerReq r JOIN dbo.Cus_Party p ON p.LegacyCustomerID = r.CustomerID
           CROSS APPLY (VALUES ('L_CERT_NOTE', r.CertReq), ('L_DATA_NOTE', r.DataReq), ('L_ONSITE_NOTE', r.OnsiteReq),
                               ('L_STICKER_NOTE', r.StickerReq), ('L_SPECIAL_NOTE', r.SpecialReq), ('L_PACKAGE_NOTE', r.PackageReq)) n(ReqCode, Txt)
           WHERE NULLIF(LTRIM(RTRIM(n.Txt)), N'') IS NOT NULL) AS s
       ON t.PartyID = s.PartyID AND t.UnitID IS NULL AND t.ReqCode = s.ReqCode
    WHEN MATCHED THEN UPDATE SET Note = s.Note
    WHEN NOT MATCHED THEN INSERT (PartyID, UnitID, ReqCode, Mode, Note) VALUES (s.PartyID, NULL, s.ReqCode, 'Y', s.Note);

    COMMIT;
END;
GO

/* ลูกค้าที่เลขผู้เสียภาษี + สาขาซ้ำกันในระบบเดิม (ควรรวม/ตรวจ) */
CREATE OR ALTER VIEW dbo.v_CL_DuplicateTax
AS
SELECT v.TaxID, v.BranchNo, v.CustomerID, v.AccountName, v.IsActive,
       DupCount = COUNT(*) OVER (PARTITION BY v.TaxID, v.BranchNo)
FROM dbo.v_CL_CustomerParty v
WHERE v.TaxID IS NOT NULL
  AND EXISTS (SELECT 1 FROM dbo.v_CL_CustomerParty d WHERE d.TaxID = v.TaxID AND ISNULL(d.BranchNo, '') = ISNULL(v.BranchNo, '') AND d.CustomerID <> v.CustomerID);
GO

/* =====================================================================
   B) PRODUCT & STOCK
      ฐานเดิมไม่มีตารางสินค้า/สต็อก : ใช้ผู้ขาย และประวัติขายจากใบเสนอราคา Subject = Product Sale
   ===================================================================== */

/* ผู้ขาย : tblSupplier -> Pd_Supplier (รหัสยาวเกิน 10 ตัวจะไม่ถูกนำเข้า ดู v_CL_SupplierSkipped) */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_SyncSupplierFromCalLAB
AS
BEGIN
    SET NOCOUNT ON;
    MERGE dbo.Pd_Supplier AS t
    USING (SELECT SupplierCode = CAST(LTRIM(RTRIM(SuppID)) AS VARCHAR(10)), SupplierName = LEFT(SuppName, 200),
                  TaxId = LEFT(REPLACE(TaxNo, N'-', N''), 20), ContactName = LEFT(ContactName, 100),
                  Tel = LEFT(PhoneNo, 50), Email = LEFT(EmailNo, 150), PaymentTerm = LEFT(PaymentTerm, 50)
           FROM dbo.tblSupplier
           WHERE NULLIF(LTRIM(RTRIM(SuppID)), N'') IS NOT NULL AND LEN(LTRIM(RTRIM(SuppID))) <= 10
             AND NULLIF(SuppName, N'') IS NOT NULL) AS s
       ON t.SupplierCode = s.SupplierCode
    WHEN MATCHED THEN UPDATE SET SupplierName = s.SupplierName, TaxId = s.TaxId, ContactName = s.ContactName,
         Tel = s.Tel, Email = s.Email, PaymentTerm = s.PaymentTerm
    WHEN NOT MATCHED THEN INSERT (SupplierCode, SupplierName, TaxId, ContactName, Tel, Email, PaymentTerm)
         VALUES (s.SupplierCode, s.SupplierName, s.TaxId, s.ContactName, s.Tel, s.Email, s.PaymentTerm);
END;
GO
CREATE OR ALTER VIEW dbo.v_CL_SupplierSkipped
AS
SELECT SuppID, SuppName FROM dbo.tblSupplier WHERE LEN(LTRIM(RTRIM(SuppID))) > 10 OR NULLIF(SuppName, N'') IS NULL;
GO

/* รายการขายสินค้าในระบบเดิม (จากใบเสนอราคา Product Sale) */
CREATE OR ALTER VIEW dbo.v_CL_ProductSaleLine
AS
SELECT q.QNNo, q.CustomerID, q.CustomerName, q.ControlBy, q.SubmitDate,
       i.LineNum, i.Description, i.Manuf, i.Model, i.Qty, i.UnitPrice, i.UDiscount,
       NetUnitPrice = CAST(i.UnitPrice - i.UDiscount AS DECIMAL(14,2)),
       i.PONo, i.PODate, i.InvoiceNo, i.InvoiceDate, i.LineStatus
FROM dbo.v_CL_Quotation q
JOIN dbo.v_CL_QuotationItem i ON i.QNNo = q.QNNo
WHERE q.Subject = N'Product Sale';
GO

/* จับคู่ชื่อสินค้าเดิม -> SKU (ทีมขายเติมครั้งเดียว ใช้ v_CL_ProductUnmapped ช่วยดูว่ายังขาดอะไร) */
IF OBJECT_ID('dbo.Pd_ProductAlias') IS NULL
CREATE TABLE dbo.Pd_ProductAlias (
    AliasID     INT IDENTITY PRIMARY KEY,
    ProductId   INT NOT NULL REFERENCES dbo.Pd_Product(ProductId),
    Description NVARCHAR(150) NOT NULL,
    Model       NVARCHAR(100) NOT NULL DEFAULT N'',
    CONSTRAINT UQ_Pd_ProductAlias UNIQUE (Description, Model)
);
GO
CREATE OR ALTER VIEW dbo.v_CL_ProductUnmapped
AS
SELECT l.Description, Model = ISNULL(l.Model, N''), Lines = COUNT(*), Qty = SUM(l.Qty), LastQN = MAX(l.QNNo), LastDate = MAX(l.SubmitDate)
FROM dbo.v_CL_ProductSaleLine l
WHERE NOT EXISTS (SELECT 1 FROM dbo.Pd_ProductAlias a WHERE a.Description = l.Description AND a.Model = ISNULL(l.Model, N''))
GROUP BY l.Description, ISNULL(l.Model, N'');
GO

/* ประวัติขายที่ออก Invoice แล้ว -> Pd_SaleLine (ใช้คิด GP และเตือนลูกค้าซื้อซ้ำ)  ไม่ตัดสต็อกย้อนหลัง
   ต้นทุน ณ วันขายของข้อมูลเก่าไม่มี : ใช้ AvgCost ปัจจุบันแทน */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_SyncSalesFromCalLAB
AS
BEGIN
    SET NOCOUNT ON;
    INSERT dbo.Pd_SaleLine (InvoiceNo, InvoiceDate, QuotationNo, CustomerId, SaleName, ProductId, Qty, UnitPrice, UnitCostAtSale)
    SELECT LEFT(l.InvoiceNo, 30), l.InvoiceDate, LEFT(l.QNNo, 20), LEFT(l.CustomerID, 20), l.ControlBy, a.ProductId,
           l.Qty, l.NetUnitPrice, p.AvgCost
    FROM dbo.v_CL_ProductSaleLine l
    JOIN dbo.Pd_ProductAlias a ON a.Description = l.Description AND a.Model = ISNULL(l.Model, N'')
    JOIN dbo.Pd_Product p ON p.ProductId = a.ProductId
    WHERE l.InvoiceNo IS NOT NULL AND l.InvoiceDate IS NOT NULL AND l.CustomerID IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM dbo.Pd_SaleLine s
                      WHERE s.InvoiceNo = LEFT(l.InvoiceNo, 30) AND s.QuotationNo = LEFT(l.QNNo, 20) AND s.ProductId = a.ProductId);
END;
GO

/* สินค้าที่ขายผ่านการรับเข้า : Cal. ID ขึ้นต้น SALE / SEAL (เห็นในหน้าจอ Status Checking เดิม) มี RN / IV / RV ครบ */
CREATE OR ALTER VIEW dbo.v_CL_ProductSaleInstrument
AS
SELECT s.CalID, s.ReceiveNo, s.ReceiveDate, s.CustomerID, s.CustomerName, s.Description, s.Model, s.Manuf,
       s.QNNo, s.UnitPrice, s.InvoiceNo, s.InvoiceDate, s.TaxInvoiceNo, s.TaxInvoiceDate, s.ControlBy
FROM dbo.v_CL_ItemStatus s
WHERE s.CalID LIKE N'SALE%' OR s.CalID LIKE N'SEAL%';
GO

/* =====================================================================
   C) TRAINING
      Traning / tbEducation ในฐานเดิมเป็นประวัติอบรมพนักงาน ใช้เป็นคุณวุฒิวิทยากรได้
   ===================================================================== */
IF COL_LENGTH('dbo.Tr_Trainer','TechId') IS NULL
    ALTER TABLE dbo.Tr_Trainer ADD TechId NVARCHAR(5) NULL;   -- วิทยากรภายใน = พนักงานใน Technical
GO

/* พนักงานที่ใช้เป็นวิทยากรได้ + ประวัติอบรมของตัวเอง */
CREATE OR ALTER VIEW dbo.v_CL_TrainerStaff
AS
SELECT t.TechId, t.TechName, t.NameThai, t.SurnameThai, t.Position, t.Department, t.Phone, t.EmailAddress, t.TechStatus,
       TrainerId = tr.TrainerId,
       CoursesTaken = (SELECT COUNT(*) FROM dbo.Traning x WHERE x.TechId = t.TechId),
       TrainingHours = (SELECT SUM(x.TranHours) FROM dbo.Traning x WHERE x.TechId = t.TechId),
       LastTraining = (SELECT MAX(dbo.fn_CL_Date(x.DateTran)) FROM dbo.Traning x WHERE x.TechId = t.TechId)
FROM dbo.Technical t
LEFT JOIN dbo.Tr_Trainer tr ON tr.TechId = t.TechId;
GO

/* เพิ่มพนักงานเป็นวิทยากร (ไม่ดึงทุกคนอัตโนมัติ) */
CREATE OR ALTER PROCEDURE dbo.sp_Tr_AddTrainerFromStaff @TechId NVARCHAR(5), @Expertise NVARCHAR(200) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM dbo.Tr_Trainer WHERE TechId = @TechId) RETURN;
    INSERT dbo.Tr_Trainer (TrainerName, Expertise, IsExternal, TechId)
    SELECT COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(NameThai, N' ', SurnameThai))), N''), TechName), @Expertise, 0, TechId
    FROM dbo.Technical WHERE TechId = @TechId;
END;
GO

/* เครื่องมือที่ลูกค้าส่งสอบเทียบใน 24 เดือน แยกหมวด (v_Tr_Leads ต้องใช้)
   หมวด: 0 มิติ 1 ความดัน 2 อุณหภูมิ 3 มวล 4 ไฟฟ้า 5 ทั่วไป  -- ตรวจสอบคำใน Instrument.Servicetype */
CREATE OR ALTER VIEW dbo.v_Cal_InstrumentByCustomer
AS
SELECT CustomerId = i.EndUserID,
       InstCategory = CAST(CASE
            WHEN i.Servicetype LIKE N'%dimension%'   OR i.Servicetype LIKE N'%มิติ%'      THEN 0
            WHEN i.Servicetype LIKE N'%pressure%'    OR i.Servicetype LIKE N'%ความดัน%'   THEN 1
            WHEN i.Servicetype LIKE N'%temp%'        OR i.Servicetype LIKE N'%อุณหภูมิ%' OR i.Servicetype LIKE N'%thermo%' THEN 2
            WHEN i.Servicetype LIKE N'%mass%'        OR i.Servicetype LIKE N'%weigh%'    OR i.Servicetype LIKE N'%balance%' OR i.Servicetype LIKE N'%มวล%' THEN 3
            WHEN i.Servicetype LIKE N'%electric%'    OR i.Servicetype LIKE N'%ไฟฟ้า%'     THEN 4
            ELSE 5 END AS TINYINT),
       Qty24m = COUNT(*)
FROM dbo.v_CL_Instrument i
WHERE i.ReceiveDate >= DATEADD(MONTH, -24, CAST(GETDATE() AS DATE)) AND i.EndUserID IS NOT NULL
GROUP BY i.EndUserID,
       CASE WHEN i.Servicetype LIKE N'%dimension%'   OR i.Servicetype LIKE N'%มิติ%'      THEN 0
            WHEN i.Servicetype LIKE N'%pressure%'    OR i.Servicetype LIKE N'%ความดัน%'   THEN 1
            WHEN i.Servicetype LIKE N'%temp%'        OR i.Servicetype LIKE N'%อุณหภูมิ%' OR i.Servicetype LIKE N'%thermo%' THEN 2
            WHEN i.Servicetype LIKE N'%mass%'        OR i.Servicetype LIKE N'%weigh%'    OR i.Servicetype LIKE N'%balance%' OR i.Servicetype LIKE N'%มวล%' THEN 3
            WHEN i.Servicetype LIKE N'%electric%'    OR i.Servicetype LIKE N'%ไฟฟ้า%'     THEN 4
            ELSE 5 END;
GO

/* ใบเสนอราคา Training Fee ที่ยังไม่ได้ผูกกับการลงทะเบียน (ให้ทีมอบรมตามต่อ) */
CREATE OR ALTER VIEW dbo.v_CL_TrainingQuotation
AS
SELECT q.QNNo, q.CustomerID, q.CustomerName, q.ControlBy, q.SubmitDate, q.QuoPrice, q.PONo, q.PODate, q.Project,
       Registered = CAST(CASE WHEN EXISTS (SELECT 1 FROM dbo.Tr_Registration r WHERE r.QuotationNo = q.QNNo) THEN 1 ELSE 0 END AS BIT)
FROM dbo.v_CL_Quotation q
WHERE q.Subject = N'Training Fee';
GO

/* =====================================================================
   C2) ประวัติราคาตามรุ่น (แทนหน้าจอ Instrument Detail เดิม: Quo. Date, QN, ลูกค้า, Manuf, Model, Description, Serial, TISI, ANAB, Sub, Price)
   ===================================================================== */
CREATE OR ALTER VIEW dbo.v_CL_PriceHistory
AS
SELECT QuoDate = COALESCE(q.SubmitDate, q.InquiryDate), q.QNNo, q.CustomerID, q.CustomerName, q.ControlBy, q.Subject,
       i.Manuf, i.Model, i.Description, i.SerialNo,
       TISI = i.Chk17025, ANAB = i.Chk17025_ANAB, Sub = CAST(CASE WHEN qi.ChkSub > 0 THEN 1 ELSE 0 END AS BIT),
       Price = i.UnitPrice, i.LineStatus
FROM dbo.v_CL_QuotationItem i
JOIN dbo.v_CL_Quotation q ON q.QNNo = i.QNNo
LEFT JOIN dbo.QuotationItem qi ON qi.QuotationNo = i.QNNo AND qi.Item = i.Item;
GO

/* =====================================================================
   D) รวมเข้า sp_CL_SyncAll
   ===================================================================== */
CREATE OR ALTER PROCEDURE dbo.sp_CL_SyncAll @SinceDays INT = 400
AS
BEGIN
    SET NOCOUNT ON;
    EXEC dbo.sp_Cus_SyncFromCalLAB;                      -- ลูกค้าก่อน ระบบอื่นอ้างถึง
    EXEC dbo.sp_Rc_SyncFromCalLAB;
    /* ครั้งแรก (ยังไม่มี QN) ดึงตั้งแต่ 1 ม.ค. ปีก่อน : เป้ายอดขายปีนี้ = ยอดปีก่อน x อัตราเติบโต ต้องมีข้อมูลทั้งปีก่อน */
    DECLARE @qtDays INT = @SinceDays;
    IF NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation)
        SET @qtDays = (SELECT MAX(d) FROM (VALUES (@SinceDays), (DATEDIFF(DAY, DATEFROMPARTS(YEAR(GETDATE()) - 1, 1, 1), GETDATE()))) v(d));
    EXEC dbo.sp_Qt_SyncFromCalLAB @SinceDays = @qtDays;
    EXEC dbo.sp_St_SyncFromSources @SinceDays = @SinceDays;
    EXEC dbo.sp_Pd_SyncSupplierFromCalLAB;
    EXEC dbo.sp_Pd_SyncSalesFromCalLAB;
    IF OBJECT_ID('dbo.sp_Cus_RefreshStatus') IS NOT NULL EXEC dbo.sp_Cus_RefreshStatus;
    IF OBJECT_ID('dbo.sp_Cus_SyncAgentProfileFromCalLAB') IS NOT NULL EXEC dbo.sp_Cus_SyncAgentProfileFromCalLAB;   -- เติม Profile ตัวแทนที่ยังขาด (ค่าคอม B2)
    IF OBJECT_ID('dbo.sp_Kpi_Nightly') IS NOT NULL EXEC dbo.sp_Kpi_Nightly;      -- ทะเบียนเซลล์ (Sales KPI) ต้องรันหลังลูกค้า/ใบเสนอราคา
END;
GO

/* =====================================================================
   E) ชุดตรวจ (รันแล้วดูผล)
   ===================================================================== */
/*
SELECT CustomerType, ClientType, n = COUNT(*) FROM dbo.Customer GROUP BY CustomerType, ClientType ORDER BY n DESC;  -- คำที่ใช้แยก Broker/Freelance
SELECT CustomerStatus, n = COUNT(*) FROM dbo.Customer GROUP BY CustomerStatus;                                      -- 1 = ใช้งานอยู่ ?
SELECT Servicetype, n = COUNT(*) FROM dbo.Instrument GROUP BY Servicetype ORDER BY n DESC;                           -- หมวดเครื่องมือ
SELECT TOP 50 * FROM dbo.v_CL_DuplicateTax ORDER BY TaxID;
SELECT * FROM dbo.v_CL_SupplierSkipped;
SELECT TOP 100 * FROM dbo.v_CL_ProductUnmapped ORDER BY Lines DESC;                                                 -- สินค้าที่ต้องจับคู่ SKU
*/
