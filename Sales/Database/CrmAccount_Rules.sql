/* กฎจาก CRM และบัญชีของ E-R-P Master ที่ใช้กับตารางที่มีอยู่แล้ว
   ทบทวนสัญญาก่อนส่งใบสอบเทียบ, อนุมัติเมื่อกำไรต่ำกว่า 30%, คำขอลูกค้า,
   ค่าคอมตัวแทน, กันเปิดใบใหม่เมื่อหนี้เกินวงเงิน
   รันซ้ำได้  ต้องเปิด QUOTED_IDENTIFIER เพราะ Cus_Commission.CommAmount เป็นคอลัมน์คำนวณ
   sqlcmd -I -f 65001 -i CrmAccount_Rules.sql */
SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID('dbo.Qt_QuoteApproval') IS NULL
CREATE TABLE dbo.Qt_QuoteApproval (
    ApprovalId   INT IDENTITY(1,1) PRIMARY KEY,
    QNNo         NVARCHAR(30)  NOT NULL,
    GPPct        DECIMAL(6,1)  NULL,
    MinGPPct     DECIMAL(5,2)  NOT NULL,
    Status       VARCHAR(10)   NOT NULL DEFAULT 'PENDING'
                 CHECK (Status IN ('PENDING','APPROVED','REJECTED')),
    Reason       NVARCHAR(500) NULL,
    RequestedBy  NVARCHAR(100) NULL,
    DecidedBy    NVARCHAR(100) NULL,
    DecidedAt    DATETIME2(0)  NULL,
    CreatedAt    DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Qt_QuoteApproval_QN' AND object_id = OBJECT_ID('dbo.Qt_QuoteApproval'))
    CREATE INDEX IX_Qt_QuoteApproval_QN ON dbo.Qt_QuoteApproval(QNNo, Status);
GO

/* ขออนุมัติเมื่อกำไรของใบต่ำกว่าเป้า 30% ใน v_Qt_MarginPct */
CREATE OR ALTER PROCEDURE dbo.sp_Qt_RequestQuoteApproval
    @QNNo NVARCHAR(30), @Reason NVARCHAR(500) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM dbo.Qt_Quotation WHERE QNNo = @QNNo)
        THROW 50420, N'ไม่พบใบเสนอราคา', 1;
    IF EXISTS (SELECT 1 FROM dbo.Qt_QuoteApproval WHERE QNNo = @QNNo AND Status = 'PENDING')
        THROW 50421, N'ใบนี้มีคำขออนุมัติที่ยังไม่ตัดสิน', 1;
    DECLARE @gp DECIMAL(6,1);
    SELECT @gp = GPPct FROM dbo.v_Qt_MarginPct WHERE QNNo = @QNNo;
    INSERT dbo.Qt_QuoteApproval (QNNo, GPPct, MinGPPct, Reason, RequestedBy)
    VALUES (@QNNo, @gp, 30, NULLIF(@Reason, N''), NULLIF(@UserName, N''));
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Qt_DecideQuoteApproval
    @QNNo NVARCHAR(30), @Decision VARCHAR(10), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF @Decision NOT IN ('APPROVED','REJECTED') THROW 50422, N'ผลการอนุมัติต้องเป็นอนุมัติหรือปฏิเสธ', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Qt_QuoteApproval WHERE QNNo = @QNNo AND Status = 'PENDING')
        THROW 50423, N'ไม่มีคำขอที่รออนุมัติ', 1;
    UPDATE dbo.Qt_QuoteApproval
       SET Status = @Decision, DecidedBy = NULLIF(@UserName, N''), DecidedAt = SYSDATETIME()
     WHERE QNNo = @QNNo AND Status = 'PENDING';
END;
GO

/* วงเงินว่าง = ยังไม่กำหนด จึงไม่กัน  เกินเมื่อหนี้ที่ยังไม่มีเลข RV บวกยอดใบใหม่มากกว่าวงเงิน */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_AssertCredit
    @CustomerNo VARCHAR(20), @Extra DECIMAL(18,2) = 0
AS
BEGIN
    SET NOCOUNT ON;
    IF NULLIF(@CustomerNo, '') IS NULL RETURN;
    DECLARE @limit DECIMAL(18,2) = (SELECT CreditLimit FROM dbo.Cus_Party WHERE CustomerNo = @CustomerNo AND IsActive = 1);
    IF @limit IS NULL RETURN;
    DECLARE @open DECIMAL(18,2) =
        ISNULL((SELECT SUM(ISNULL(UnitPrice, 0)) FROM dbo.St_ItemTrack
                WHERE CustomerID = @CustomerNo AND NULLIF(LTRIM(RTRIM(InvoiceNo)), N'') IS NOT NULL AND TaxInvoiceNo IS NULL), 0)
      + ISNULL((SELECT SUM(Qty * UnitPrice) FROM dbo.Pd_SaleLine WHERE CustomerId = @CustomerNo), 0);
    IF @open + ISNULL(@Extra, 0) > @limit
        THROW 50411, N'หนี้คงค้างเกินวงเงินเครดิต เปิดใบเสนอราคาใหม่ไม่ได้', 1;
END;
GO

/* คำขอระดับบริษัท : ส่งเฉพาะข้อที่ต้องการ  ข้อที่ไม่ได้ส่งจะถูกลบ */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_SaveRequests
    @CustomerNo VARCHAR(20), @Items NVARCHAR(MAX), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @id INT = (SELECT PartyID FROM dbo.Cus_Party WHERE CustomerNo = @CustomerNo AND IsActive = 1);
    IF @id IS NULL THROW 50430, N'ไม่พบลูกค้า', 1;
    IF ISJSON(@Items) <> 1 THROW 50431, N'รายการคำขอไม่ถูกต้อง', 1;
    IF EXISTS (
        SELECT 1 FROM OPENJSON(@Items) WITH (code VARCHAR(30) '$.code') j
        WHERE NOT EXISTS (SELECT 1 FROM dbo.Cus_RequestItem i WHERE i.ReqCode = j.code)
    ) THROW 50432, N'มีรหัสคำขอที่ไม่มีในรายการมาตรฐาน', 1;
    DELETE dbo.Cus_Request WHERE PartyID = @id AND UnitID IS NULL;
    INSERT dbo.Cus_Request (PartyID, UnitID, ReqCode, Mode, Note)
    SELECT @id, NULL, j.code, 'Y', NULLIF(j.note, N'')
    FROM OPENJSON(@Items) WITH (code VARCHAR(30) '$.code', note NVARCHAR(500) '$.note') j
    WHERE NULLIF(j.code, '') IS NOT NULL;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Cus_SaveCommission
    @AgentNo VARCHAR(20), @EndUserNo VARCHAR(20), @DocNo NVARCHAR(30), @DocDate DATE,
    @BaseAmount DECIMAL(14,2), @CommPct DECIMAL(5,2), @WHTAmount DECIMAL(14,2) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF @BaseAmount IS NULL OR @BaseAmount < 0 THROW 50440, N'ฐานคำนวณต้องไม่ติดลบ', 1;
    IF @CommPct IS NULL OR @CommPct < 0 OR @CommPct > 100 THROW 50441, N'เปอร์เซ็นต์ค่าคอมต้องอยู่ระหว่าง 0 ถึง 100', 1;
    DECLARE @agent INT, @agentType VARCHAR(20), @user INT, @userType VARCHAR(20);
    SELECT @agent = PartyID, @agentType = PartyType FROM dbo.Cus_Party WHERE CustomerNo = @AgentNo AND IsActive = 1;
    SELECT @user = PartyID, @userType = PartyType FROM dbo.Cus_Party WHERE CustomerNo = @EndUserNo AND IsActive = 1;
    IF @agent IS NULL OR @user IS NULL THROW 50442, N'ไม่พบตัวแทนหรือลูกค้าปลายทาง', 1;
    IF @agentType NOT IN ('BROKER','FREELANCE') THROW 50443, N'ผู้รับค่าคอมต้องเป็นนายหน้าหรือฟรีแลนซ์', 1;
    IF @userType <> 'USER' THROW 50444, N'ลูกค้าปลายทางต้องเป็นผู้ใช้บริการ', 1;
    IF NULLIF(@DocNo, N'') IS NULL OR @DocDate IS NULL THROW 50445, N'ต้องมีเลขที่เอกสารและวันที่', 1;
    INSERT dbo.Cus_Commission (AgentID, EndUserID, DocNo, DocDate, BaseAmount, CommPct, WHTAmount)
    VALUES (@agent, @user, @DocNo, @DocDate, @BaseAmount, @CommPct, @WHTAmount);
END;
GO

/* ผูกนายหน้ากับลูกค้าปลายทาง เพื่อให้หน้า Recall รู้ว่าต้องแจ้งใคร */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_SaveAgentLink
    @AgentNo VARCHAR(20), @EndUserNo VARCHAR(20), @NotifyVia VARCHAR(10) = 'AGENT',
    @Remark NVARCHAR(300) = NULL, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF @NotifyVia NOT IN ('AGENT','ENDUSER','BOTH') THROW 50450, N'ช่องทางแจ้งต้องเป็นนายหน้า ผู้ใช้ หรือทั้งคู่', 1;
    DECLARE @agent INT = (SELECT PartyID FROM dbo.Cus_Party WHERE CustomerNo = @AgentNo AND IsActive = 1 AND PartyType IN ('BROKER','FREELANCE'));
    DECLARE @user INT = (SELECT PartyID FROM dbo.Cus_Party WHERE CustomerNo = @EndUserNo AND IsActive = 1 AND PartyType = 'USER');
    IF @agent IS NULL THROW 50451, N'ไม่พบนายหน้าหรือฟรีแลนซ์', 1;
    IF @user IS NULL THROW 50452, N'ไม่พบลูกค้าปลายทาง', 1;
    IF EXISTS (SELECT 1 FROM dbo.Cus_AgentLink WHERE AgentID = @agent AND EndUserID = @user AND UnitID IS NULL AND EndDate IS NULL)
        UPDATE dbo.Cus_AgentLink SET NotifyVia = @NotifyVia, Remark = NULLIF(@Remark, N'')
        WHERE AgentID = @agent AND EndUserID = @user AND UnitID IS NULL AND EndDate IS NULL;
    ELSE
        INSERT dbo.Cus_AgentLink (AgentID, EndUserID, NotifyVia, Remark)
        VALUES (@agent, @user, @NotifyVia, NULLIF(@Remark, N''));
END;
GO
CREATE OR ALTER PROCEDURE dbo.sp_Cus_EndAgentLink
    @LinkID INT, @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM dbo.Cus_AgentLink WHERE LinkID = @LinkID AND EndDate IS NULL)
        THROW 50453, N'ไม่พบความสัมพันธ์ที่ยังใช้งาน', 1;
    UPDATE dbo.Cus_AgentLink SET EndDate = CAST(GETDATE() AS DATE) WHERE LinkID = @LinkID AND EndDate IS NULL;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Cus_SetCommissionStatus
    @CommID INT, @Status VARCHAR(10), @UserName NVARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    IF @Status NOT IN ('APPROVED','PAID','CANCELLED') THROW 50446, N'สถานะค่าคอมไม่ถูกต้อง', 1;
    DECLARE @cur VARCHAR(10) = (SELECT Status FROM dbo.Cus_Commission WHERE CommID = @CommID);
    IF @cur IS NULL THROW 50447, N'ไม่พบรายการค่าคอม', 1;
    IF @cur = 'PAID' OR @cur = 'CANCELLED' THROW 50448, N'รายการนี้ปิดไปแล้ว', 1;
    IF @Status = 'PAID' AND @cur <> 'APPROVED' THROW 50449, N'จ่ายได้เมื่ออนุมัติแล้ว', 1;
    UPDATE dbo.Cus_Commission
       SET Status = @Status, PaidDate = CASE WHEN @Status = 'PAID' THEN CAST(GETDATE() AS DATE) ELSE PaidDate END
     WHERE CommID = @CommID;
END;
GO

/* คำนวณค่าคอมมิชชันปลายเดือนอัตโนมัติ (Freelance/Broker ที่มี CommissionPct > 0)
   ฐาน = ใบเสนอราคาที่ออกบิลแล้วในเดือน (Qt_Quotation.InvoiceNo/InvoiceDate) ผูก End User -> Agent ผ่าน Cus_AgentLink
   ใส่เฉพาะรายการใหม่ (ไม่ซ้ำ AgentID+EndUserID+DocNo) สถานะ PENDING รออนุมัติในหน้า commission
   รัน: EXEC dbo.sp_Cus_CalculateCommission;                                   -- เดือนก่อนหน้า
        EXEC dbo.sp_Cus_CalculateCommission @YearMonth = '2026-11';
        EXEC dbo.sp_Cus_CalculateCommission @YearMonth = '2026-11', @PreviewOnly = 1;  -- ดูอย่างเดียว */
CREATE OR ALTER PROCEDURE dbo.sp_Cus_CalculateCommission
    @YearMonth  CHAR(7) = NULL,
    @PreviewOnly BIT = 0
AS
BEGIN
    SET NOCOUNT ON;
    IF @YearMonth IS NULL
        SET @YearMonth = CONVERT(CHAR(7), DATEADD(MONTH, -1, GETDATE()), 23);
    DECLARE @from DATE = CAST(@YearMonth + N'-01' AS DATE);
    DECLARE @to   DATE = DATEADD(DAY, -1, DATEADD(MONTH, 1, @from));

    SELECT q.InvoiceNo AS DocNo, q.InvoiceDate AS DocDate,
           u.PartyID AS EndUserID, l.AgentID,
           COALESCE(l.CommissionPct, p.CommissionPct) AS CommPct,
           ISNULL(p.WHTPct, 3) AS WHTPct,
           q.QuoPrice AS BaseAmount
    INTO #src
    FROM dbo.Qt_Quotation q
    JOIN dbo.Cus_Party u ON u.CustomerNo = q.CustomerID AND u.PartyType = 'USER' AND u.IsActive = 1
    JOIN dbo.Cus_AgentLink l ON l.EndUserID = u.PartyID AND l.EndDate IS NULL
    JOIN dbo.Cus_Party a ON a.PartyID = l.AgentID AND a.IsActive = 1
    LEFT JOIN dbo.Cus_AgentProfile p ON p.PartyID = a.PartyID
    WHERE NULLIF(LTRIM(RTRIM(q.InvoiceNo)), N'') IS NOT NULL
      AND q.InvoiceDate BETWEEN @from AND @to
      AND COALESCE(l.CommissionPct, p.CommissionPct) > 0;

    SELECT s.* INTO #new FROM #src s
    WHERE NOT EXISTS (SELECT 1 FROM dbo.Cus_Commission c
                      WHERE c.AgentID = s.AgentID AND c.EndUserID = s.EndUserID AND c.DocNo = s.DocNo);

    IF @PreviewOnly = 0
        INSERT dbo.Cus_Commission (AgentID, EndUserID, DocNo, DocDate, BaseAmount, CommPct, WHTAmount)
        SELECT AgentID, EndUserID, DocNo, DocDate, BaseAmount, CommPct,
               ROUND(BaseAmount * CommPct / 100.0 * WHTPct / 100.0, 2)
        FROM #new;

    SELECT Created   = (SELECT COUNT(*) FROM #new),
           Month     = @YearMonth,
           BaseTotal = ISNULL((SELECT SUM(BaseAmount) FROM #new), 0),
           CommTotal = ISNULL((SELECT SUM(ROUND(BaseAmount * CommPct / 100.0, 2)) FROM #new), 0),
           WHTTotal  = ISNULL((SELECT SUM(ROUND(BaseAmount * CommPct / 100.0 * WHTPct / 100.0, 2)) FROM #new), 0);
END;
GO
