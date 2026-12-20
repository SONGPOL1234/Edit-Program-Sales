/* =====================================================================
   Customer_Change.sql : ลูกค้าเปลี่ยนชื่อ ย้ายที่อยู่ และเปลี่ยนนิติบุคคล
   ลำดับติดตั้ง 19 (ต้องมี 9 CalLAB_Bridge_Part2, 14 Auth_Customer, 15 Finance_Collect, 18 Quotation_Guard ก่อน)  รันซ้ำได้
   รันด้วย sqlcmd ต้องใส่ -I -f 65001

   A. Cus_PartyHist            ประวัติการเปลี่ยนชื่อ (ออกบิล / บนใบรับรอง / ภาษาไทย) เลขผู้เสียภาษี สาขา ที่อยู่ และการเปลี่ยนนิติบุคคล
                               ค้นลูกค้าด้วยชื่อเดิมได้ และขึ้นในไทม์ไลน์ลูกค้า 360
   B. tr_Cus_Party_Hist        เก็บค่าเดิมทุกครั้งที่ชื่อ / เลขภาษี / สาขาเปลี่ยน ทั้งที่แก้ในระบบขายและที่ CalLAB sync มา
                               ลูกค้าจาก CalLAB : ชื่อแก้ได้ที่ CalLAB เท่านั้น จึงบันทึกผู้แก้เป็น "CalLAB"
                               เหตุผลจากหน้าจอส่งผ่าน SESSION_CONTEXT('cus_reason')
                               ชื่อออกบิลเปลี่ยน : ใบเสนอราคาร่างของลูกค้านี้เปลี่ยนชื่อตาม (ใบที่ส่งแล้วคงชื่อเดิม)
   C. tr_Cus_Address_Hist      เก็บที่อยู่เดิมเมื่อแก้หรือลบ (ที่อยู่ของ CalLAB = ผู้แก้ "CalLAB")
   D. sp_Cus_Succeed           เปลี่ยนนิติบุคคล (เลขผู้เสียภาษีใหม่ ควบรวม ขายกิจการ) จากรหัสเดิมไปรหัสใหม่ ต่างจาก "รวมลูกค้า" (รายเดียวกันสร้างซ้ำ)
                               ย้ายเฉพาะงานที่ยังเดินต่อ : ใบเสนอราคาร่าง / รอ PO ดีลที่ยังเปิด สัญญาที่ใช้งาน ติดตามอบรม / ซื้อซ้ำ
                               ผู้ติดต่อที่เพิ่มในระบบขาย นายหน้า คำขอลูกค้า ผู้ดูแล เครื่อง Recall ที่ไม่ได้ผูกกับ CalLAB
                               ประวัติ (ใบที่ได้งานแล้ว ใบแจ้งหนี้ ใบรับรอง) อยู่ที่รหัสเดิม
                               หนี้ค้าง : KEEP = คงไว้ที่รหัสเดิม (ยังทวงในชื่อเดิม นับในวงเงินของรหัสใหม่ แสดงในลูกค้า 360)
                                          TRANSFER = มีสัญญารับภาระหนี้ ใบค้างของรหัสเดิมเป็นหนี้ของรหัสใหม่ (v_Ac_OpenInvoice)
                               รหัสเดิมปิดใช้งาน เปิดใบเสนอราคาใหม่ไม่ได้ (sp_Cus_AssertCredit)
                               ลูกค้าจาก CalLAB : เครื่องในทะเบียนเครื่องของ CalLAB ต้องย้ายลูกค้าใน CalLAB (sync ทุกคืนทับ)
                               THROW 50560–50569
   รัน Auth_Customer.sql / Finance_Collect.sql / Quotation_Guard.sql ซ้ำได้โดยไม่ต้องรันไฟล์นี้ใหม่
   ===================================================================== */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

/* ---------- A. ประวัติ ---------- */
IF OBJECT_ID('dbo.Cus_PartyHist') IS NULL
CREATE TABLE dbo.Cus_PartyHist (
    HistID        INT IDENTITY PRIMARY KEY,
    PartyID       INT           NOT NULL,
    Kind          VARCHAR(10)   NOT NULL CHECK (Kind IN ('NAME','CERTNAME','NAMETH','TAX','BRANCH','ADDRESS','SUCCEED','SUCCESSOR')),
    Field         VARCHAR(10)   NULL,            /* ที่อยู่ : ประเภท (BILL / OFFICE / CERT / DELIVERY) */
    OldValue      NVARCHAR(600) NULL,
    NewValue      NVARCHAR(600) NULL,
    Reason        NVARCHAR(300) NULL,
    EffectiveDate DATE          NULL,
    ChangedBy     NVARCHAR(100) NULL,
    ChangedAt     DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Cus_PartyHist_Party')
    CREATE INDEX IX_Cus_PartyHist_Party ON dbo.Cus_PartyHist (PartyID, HistID);
GO

/* ---------- B. ชื่อ เลขภาษี สาขา ---------- */
CREATE OR ALTER TRIGGER dbo.tr_Cus_Party_Hist ON dbo.Cus_Party AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT (UPDATE(AccountName) OR UPDATE(CertificateName) OR UPDATE(NameTH) OR UPDATE(TaxID) OR UPDATE(BranchNo)) RETURN;
    DECLARE @reason NVARCHAR(300) = CONVERT(NVARCHAR(300), SESSION_CONTEXT(N'cus_reason'));
    ;WITH ch AS (
        SELECT i.PartyID, i.CustomerNo, i.LegacyCustomerID, i.UpdatedBy, x.Kind, x.OldV, x.NewV
        FROM inserted i
        JOIN deleted d ON d.PartyID = i.PartyID
        CROSS APPLY (VALUES
            ('NAME',     d.AccountName,     i.AccountName),
            ('CERTNAME', d.CertificateName, i.CertificateName),
            ('NAMETH',   d.NameTH,          i.NameTH),
            ('TAX',      CONVERT(NVARCHAR(20), d.TaxID),    CONVERT(NVARCHAR(20), i.TaxID)),
            ('BRANCH',   CONVERT(NVARCHAR(20), d.BranchNo), CONVERT(NVARCHAR(20), i.BranchNo))) x (Kind, OldV, NewV)
        /* รวมลูกค้า (MergedInto) ล้างเลขภาษีของรหัสเดิม : ไม่นับเป็นการเปลี่ยน  ค่าว่างครั้งแรก (เติมข้อมูล) ไม่เก็บ */
        WHERE ISNULL(x.OldV, N'') <> ISNULL(x.NewV, N'') AND NULLIF(x.OldV, N'') IS NOT NULL
          AND NOT (i.MergedInto IS NOT NULL AND d.MergedInto IS NULL))
    INSERT dbo.Cus_PartyHist (PartyID, Kind, OldValue, NewValue, Reason, ChangedBy)
    SELECT PartyID, Kind, LEFT(OldV, 600), LEFT(NewV, 600), @reason,
           CASE WHEN LegacyCustomerID IS NOT NULL AND Kind IN ('NAME','CERTNAME','NAMETH') THEN N'CalLAB' ELSE UpdatedBy END
    FROM ch;

    /* ใบเสนอราคาร่างใช้ชื่อออกบิลใหม่ */
    UPDATE q SET CustomerName = i.AccountName
    FROM dbo.Qt_Quotation q
    JOIN inserted i ON i.CustomerNo = q.CustomerID
    JOIN deleted d ON d.PartyID = i.PartyID
    WHERE q.QStatus = 'DRAFT' AND d.AccountName <> i.AccountName AND q.CustomerName = d.AccountName;
END;
GO

/* ---------- C. ที่อยู่ ---------- */
CREATE OR ALTER TRIGGER dbo.tr_Cus_Address_Hist ON dbo.Cus_Address AFTER UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @reason NVARCHAR(300) = CONVERT(NVARCHAR(300), SESSION_CONTEXT(N'cus_reason'));
    DECLARE @user NVARCHAR(100) = CONVERT(NVARCHAR(100), SESSION_CONTEXT(N'cus_user'));
    INSERT dbo.Cus_PartyHist (PartyID, Kind, Field, OldValue, NewValue, Reason, ChangedBy)
    SELECT d.PartyID, 'ADDRESS', d.AddrType,
           LEFT(d.AddressText + ISNULL(N' ' + d.Province, N'') + ISNULL(N' ' + d.PostCode, N''), 600),
           LEFT(i.AddressText + ISNULL(N' ' + i.Province, N'') + ISNULL(N' ' + i.PostCode, N''), 600),
           @reason,
           CASE WHEN p.LegacyCustomerID IS NOT NULL AND d.AddrType <> 'DELIVERY' THEN N'CalLAB' ELSE COALESCE(@user, i.UpdatedBy) END
    FROM deleted d
    LEFT JOIN inserted i ON i.AddressID = d.AddressID
    JOIN dbo.Cus_Party p ON p.PartyID = d.PartyID
    /* ย้ายที่อยู่ไปรหัสอื่นตอนรวมลูกค้า (PartyID เปลี่ยน) ไม่ใช่การย้ายที่อยู่ */
    WHERE (i.AddressID IS NULL AND p.MergedInto IS NULL)
       OR (i.PartyID = d.PartyID AND ISNULL(i.AddressText, N'') + N'|' + ISNULL(i.Province, N'') + N'|' + ISNULL(i.PostCode, N'')
                                  <> ISNULL(d.AddressText, N'') + N'|' + ISNULL(d.Province, N'') + N'|' + ISNULL(d.PostCode, N''));
END;
GO

/* ---------- D. เปลี่ยนนิติบุคคล ---------- */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_Succeed
    @FromNo VARCHAR(20), @IntoNo VARCHAR(20), @EffectiveDate DATE, @Reason NVARCHAR(300), @DebtMode VARCHAR(10), @UserName NVARCHAR(100)
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    IF @UserName IS NULL THROW 50509, N'ต้องเข้าระบบก่อนบันทึก', 1;
    SET @Reason = NULLIF(LTRIM(RTRIM(@Reason)), N'');
    IF @Reason IS NULL THROW 50560, N'กรุณาระบุเหตุผล เช่น เปลี่ยนชื่อและเลขผู้เสียภาษีหลังควบรวมกิจการ', 1;
    IF @EffectiveDate IS NULL THROW 50561, N'กรุณาระบุวันที่มีผล', 1;
    IF @DebtMode NOT IN ('KEEP','TRANSFER') THROW 50562, N'เลือกวิธีจัดการหนี้ค้าง (คงไว้ที่รหัสเดิม / โอนไปรหัสใหม่)', 1;
    DECLARE @f INT, @fLegacy NVARCHAR(30), @fMerged VARCHAR(20), @fName NVARCHAR(200), @i INT, @iActive BIT, @iMerged VARCHAR(20), @iName NVARCHAR(200);
    SELECT @f = PartyID, @fLegacy = LegacyCustomerID, @fMerged = MergedInto, @fName = AccountName FROM dbo.Cus_Party WHERE CustomerNo = @FromNo;
    SELECT @i = PartyID, @iActive = IsActive, @iMerged = MergedInto, @iName = AccountName FROM dbo.Cus_Party WHERE CustomerNo = @IntoNo;
    IF @f IS NULL OR @i IS NULL THROW 50563, N'ไม่พบลูกค้า', 1;
    IF @f = @i THROW 50564, N'เลือกรหัสใหม่คนละรหัสกับรหัสเดิม (เปลี่ยนชื่อหรือที่อยู่อย่างเดียว ให้แก้ที่รหัสเดิม)', 1;
    IF @fMerged IS NOT NULL THROW 50565, N'รหัสเดิมถูกรวมเข้ากับรหัสอื่นแล้ว', 1;
    IF EXISTS (SELECT 1 FROM dbo.Cus_Succession WHERE FromNo = @FromNo) THROW 50566, N'รหัสเดิมเปลี่ยนนิติบุคคลไปแล้ว', 1;
    IF @iMerged IS NOT NULL OR @iActive = 0 OR EXISTS (SELECT 1 FROM dbo.Cus_Succession WHERE FromNo = @IntoNo)
        THROW 50567, N'รหัสใหม่ถูกปิด รวม หรือเปลี่ยนนิติบุคคลไปแล้ว', 1;

    DECLARE @moved TABLE (T NVARCHAR(60), N INT);
    DECLARE @n INT;
    BEGIN TRAN;
    /* 1) งานที่ยังเดินต่อ */
    UPDATE dbo.Qt_Quotation SET CustomerID = @IntoNo, CustomerName = @iName
    WHERE CustomerID = @FromNo AND QStatus IN ('DRAFT','WAIT_PO');
    SET @n = @@ROWCOUNT; IF @n > 0 INSERT @moved VALUES (N'ใบเสนอราคาร่าง / รอ PO', @n);
    UPDATE dbo.Crm_Opportunity SET CustomerID = @IntoNo WHERE CustomerID = @FromNo AND Stage NOT IN ('WON','LOST');
    SET @n = @@ROWCOUNT; IF @n > 0 INSERT @moved VALUES (N'ดีลที่ยังเปิด', @n);
    UPDATE dbo.Cus_ServiceContract SET CustomerNo = @IntoNo, UpdatedBy = @UserName, UpdatedAt = SYSDATETIME()
    WHERE CustomerNo = @FromNo AND IsActive = 1 AND (EndDate IS NULL OR EndDate >= @EffectiveDate);
    SET @n = @@ROWCOUNT; IF @n > 0 INSERT @moved VALUES (N'สัญญารายปี', @n);
    IF OBJECT_ID('dbo.Tr_LeadFollow') IS NOT NULL
    BEGIN
        UPDATE f SET CustomerId = @IntoNo FROM dbo.Tr_LeadFollow f
        WHERE f.CustomerId = @FromNo AND NOT EXISTS (SELECT 1 FROM dbo.Tr_LeadFollow x WHERE x.CustomerId = @IntoNo AND x.LeadType = f.LeadType AND ISNULL(x.CourseId, -1) = ISNULL(f.CourseId, -1));
        SET @n = @@ROWCOUNT; IF @n > 0 INSERT @moved VALUES (N'ติดตามอบรม', @n);
    END
    IF OBJECT_ID('dbo.Pd_ReorderFollow') IS NOT NULL
    BEGIN
        UPDATE f SET CustomerId = @IntoNo FROM dbo.Pd_ReorderFollow f
        WHERE f.CustomerId = @FromNo AND NOT EXISTS (SELECT 1 FROM dbo.Pd_ReorderFollow x WHERE x.CustomerId = @IntoNo AND x.ProductId = f.ProductId);
        SET @n = @@ROWCOUNT; IF @n > 0 INSERT @moved VALUES (N'ติดตามซื้อซ้ำ', @n);
    END
    UPDATE dbo.Rc_CustomerContact SET CustomerID = @IntoNo WHERE CustomerID = @FromNo AND IsActive = 1;
    SET @n = @@ROWCOUNT; IF @n > 0 INSERT @moved VALUES (N'ผู้รับแจ้ง Recall', @n);
    /* เครื่อง : ที่ผูกกับทะเบียนเครื่องของ CalLAB ย้ายที่ CalLAB (sync ทับ) ย้ายได้เฉพาะเครื่องที่ไม่ได้ผูก */
    UPDATE dbo.Rc_Equipment SET CustomerID = @IntoNo WHERE CustomerID = @FromNo AND (IsWeakKey = 1 OR @fLegacy IS NULL);
    SET @n = @@ROWCOUNT; IF @n > 0 INSERT @moved VALUES (N'เครื่องใน Recall', @n);
    SET @n = (SELECT COUNT(*) FROM dbo.Rc_Equipment WHERE CustomerID = @FromNo);
    IF @n > 0 INSERT @moved VALUES (N'เครื่องที่ต้องย้ายลูกค้าในโปรแกรม CalLAB', @n);

    /* 2) ข้อมูลของลูกค้า : แผนก ผู้ติดต่อที่เพิ่มในระบบขาย (ของ CalLAB sync ทับ) นายหน้า คำขอ ผู้ดูแล */
    DECLARE @umap TABLE (OldID INT PRIMARY KEY, NewID INT NOT NULL);
    INSERT @umap (OldID, NewID)
    SELECT s.UnitID, d.UnitID FROM dbo.Cus_Unit s
    JOIN dbo.Cus_Unit d ON d.PartyID = @i AND d.UnitCode = s.UnitCode
    WHERE s.PartyID = @f;
    UPDATE u SET PartyID = @i, IsDefault = CASE WHEN EXISTS (SELECT 1 FROM dbo.Cus_Unit x WHERE x.PartyID = @i AND x.IsDefault = 1) THEN 0 ELSE u.IsDefault END
    FROM dbo.Cus_Unit u WHERE u.PartyID = @f AND NOT EXISTS (SELECT 1 FROM @umap m WHERE m.OldID = u.UnitID);
    SET @n = @@ROWCOUNT; IF @n > 0 INSERT @moved VALUES (N'แผนก', @n);
    UPDATE c SET UnitID = m.NewID FROM dbo.Cus_Contact c JOIN @umap m ON m.OldID = c.UnitID;
    UPDATE l0 SET UnitID = m.NewID FROM dbo.Cus_AgentLink l0 JOIN @umap m ON m.OldID = l0.UnitID;
    DELETE dbo.Cus_Unit WHERE PartyID = @f;
    UPDATE dbo.Cus_Contact SET PartyID = @i, IsDefault = 0 WHERE PartyID = @f AND LegacyContactID IS NULL AND IsActive = 1;
    SET @n = @@ROWCOUNT; IF @n > 0 INSERT @moved VALUES (N'ผู้ติดต่อ', @n);
    UPDATE l SET EndUserID = @i FROM dbo.Cus_AgentLink l
    WHERE l.EndUserID = @f AND l.EndDate IS NULL
      AND NOT EXISTS (SELECT 1 FROM dbo.Cus_AgentLink x WHERE x.EndUserID = @i AND ISNULL(x.UnitID, -1) = ISNULL(l.UnitID, -1) AND x.AgentID = l.AgentID);
    SET @n = @@ROWCOUNT; IF @n > 0 INSERT @moved VALUES (N'นายหน้า', @n);
    INSERT dbo.Cus_Request (PartyID, UnitID, ReqCode, Mode, Note)
    SELECT @i, NULL, r.ReqCode, r.Mode, r.Note FROM dbo.Cus_Request r
    WHERE r.PartyID = @f AND r.UnitID IS NULL AND NOT EXISTS (SELECT 1 FROM dbo.Cus_Request x WHERE x.PartyID = @i AND x.UnitID IS NULL AND x.ReqCode = r.ReqCode);
    SET @n = @@ROWCOUNT; IF @n > 0 INSERT @moved VALUES (N'คำขอลูกค้า (คัดลอก)', @n);
    INSERT dbo.Cus_GroupSale (PartyID, GroupCode, SaleID)
    SELECT @i, g.GroupCode, g.SaleID FROM dbo.Cus_GroupSale g
    WHERE g.PartyID = @f AND NOT EXISTS (SELECT 1 FROM dbo.Cus_GroupSale x WHERE x.PartyID = @i AND x.GroupCode = g.GroupCode);
    UPDATE i SET SaleID = ISNULL(i.SaleID, f.SaleID), CreditTerm = ISNULL(i.CreditTerm, f.CreditTerm), CreditDays = ISNULL(i.CreditDays, f.CreditDays),
                 Note = LEFT(ISNULL(i.Note + N' · ', N'') + N'รับช่วงจาก ' + @FromNo + N' ' + @fName, 500), UpdatedAt = SYSDATETIME(), UpdatedBy = @UserName
    FROM dbo.Cus_Party i CROSS JOIN dbo.Cus_Party f WHERE i.PartyID = @i AND f.PartyID = @f;

    /* 3) หนี้ค้าง และปิดรหัสเดิม */
    UPDATE dbo.Cus_Succession SET DebtorNo = @IntoNo WHERE DebtorNo = @FromNo AND DebtMode = 'TRANSFER';   /* หนี้ที่เคยโอนมาที่รหัสเดิม ต่อไปรหัสใหม่ */
    DECLARE @json NVARCHAR(MAX) = (SELECT T AS t, N AS n FROM @moved FOR JSON PATH);
    INSERT dbo.Cus_Succession (FromNo, IntoNo, EffectiveDate, Reason, DebtMode, DebtorNo, Moved, CreatedBy)
    VALUES (@FromNo, @IntoNo, @EffectiveDate, @Reason, @DebtMode, CASE WHEN @DebtMode = 'TRANSFER' THEN @IntoNo END, @json, @UserName);
    UPDATE dbo.Cus_Party SET IsActive = 0, UpdatedAt = SYSDATETIME(), UpdatedBy = @UserName WHERE PartyID = @f;
    INSERT dbo.Cus_PartyHist (PartyID, Kind, OldValue, NewValue, Reason, EffectiveDate, ChangedBy)
    VALUES (@f, 'SUCCEED', @FromNo + N' ' + @fName, @IntoNo + N' ' + @iName, @Reason, @EffectiveDate, @UserName),
           (@i, 'SUCCESSOR', @FromNo + N' ' + @fName, @IntoNo + N' ' + @iName, @Reason, @EffectiveDate, @UserName);
    COMMIT;
    SELECT Moved = ISNULL(@json, N'[]'),
           OpenAr = (SELECT ISNULL(SUM(Amount), 0) FROM dbo.v_Ac_OpenInvoice WHERE OrigCustomerID = @FromNo);
END;
GO
