/* กฎจัดซื้อ : ราคาเกินเกณฑ์ค้างรออนุมัติ · จ่ายต้องมีใบแจ้งหนี้และห้ามซ้ำ · ยกเลิกจ่ายต้องมีเหตุผล
   ปิดยอดค้างแทนการยกเลิกใบที่รับบางส่วน · ยกเลิกใบรับ / คืนผู้ขาย · บรรทัดบริการไม่เข้าสต็อก
   ราคาหลายผู้ขาย · ใบขอซื้อ · ภาษีและเจ้าหนี้คนละราย · ประวัติอนุมัติ
   รันหลัง Procurement_Workflow.sql (ลำดับ 17) และ Repair_Counter.sql (มีสินค้า SVC-REPAIR)
   ถ้ารัน Procurement_Workflow.sql ซ้ำ วิวและโปรซีเจอร์ชุดนั้นทับของไฟล์นี้ ต้องรันไฟล์นี้อีกครั้ง */
SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

/* ---------- ตั้งค่า ---------- */
IF COL_LENGTH('dbo.Pd_PurchaseSetting', 'CostVarPct') IS NULL
  ALTER TABLE dbo.Pd_PurchaseSetting ADD CostVarPct DECIMAL(6,2) NOT NULL
    CONSTRAINT DF_Pd_PurchaseSetting_Var DEFAULT 5;
IF COL_LENGTH('dbo.Pd_PurchaseSetting', 'RfqMinAmt') IS NULL
  ALTER TABLE dbo.Pd_PurchaseSetting ADD RfqMinAmt DECIMAL(14,2) NOT NULL
    CONSTRAINT DF_Pd_PurchaseSetting_Rfq DEFAULT 200000;
GO
UPDATE dbo.Pd_PurchaseSetting SET CostVarPct = 5 WHERE CostVarPct IS NULL;
UPDATE dbo.Pd_PurchaseSetting SET RfqMinAmt = 200000 WHERE RfqMinAmt IS NULL;
GO

/* ปิดยอดค้าง : ใบที่รับมาบางส่วนแล้วไม่ให้เป็น CANCEL */
IF OBJECT_ID('dbo.CK_Pd_PurchaseOrder_Status') IS NOT NULL
  ALTER TABLE dbo.Pd_PurchaseOrder DROP CONSTRAINT CK_Pd_PurchaseOrder_Status;
ALTER TABLE dbo.Pd_PurchaseOrder ADD CONSTRAINT CK_Pd_PurchaseOrder_Status
  CHECK (Status IN ('DRAFT','WAITAPP','APPROVED','SENT','PARTIAL','RECEIVED','CANCEL','CLOSED'));
GO

IF COL_LENGTH('dbo.Pd_PurchaseOrder', 'QNNo') IS NULL
  ALTER TABLE dbo.Pd_PurchaseOrder ADD QNNo NVARCHAR(30) NULL;
GO

IF COL_LENGTH('dbo.Pd_PurchaseOrderLine', 'LineKind') IS NULL
  ALTER TABLE dbo.Pd_PurchaseOrderLine ADD LineKind CHAR(1) NOT NULL
    CONSTRAINT DF_Pd_PoLine_Kind DEFAULT 'S';
IF COL_LENGTH('dbo.Pd_PurchaseOrderLine', 'Description') IS NULL
  ALTER TABLE dbo.Pd_PurchaseOrderLine ADD Description NVARCHAR(200) NULL;
GO
IF OBJECT_ID('dbo.CK_Pd_PoLine_Kind') IS NOT NULL
  ALTER TABLE dbo.Pd_PurchaseOrderLine DROP CONSTRAINT CK_Pd_PoLine_Kind;
ALTER TABLE dbo.Pd_PurchaseOrderLine ADD CONSTRAINT CK_Pd_PoLine_Kind CHECK (LineKind IN ('S','E'));
/* ใบสั่งค่าซ่อมผู้รับเหมาที่มีอยู่แล้วไม่เข้าสต็อก */
UPDATE l SET LineKind = 'E'
FROM dbo.Pd_PurchaseOrderLine l
JOIN dbo.Pd_Product p ON p.ProductId = l.ProductId
WHERE p.Sku = 'SVC-REPAIR' AND l.LineKind <> 'E';
GO

IF COL_LENGTH('dbo.Pd_PoReceipt', 'Status') IS NULL
  ALTER TABLE dbo.Pd_PoReceipt ADD Status VARCHAR(8) NOT NULL
    CONSTRAINT DF_Pd_PoReceipt_Status DEFAULT 'OK';
IF COL_LENGTH('dbo.Pd_PoReceipt', 'VatAmt') IS NULL
  ALTER TABLE dbo.Pd_PoReceipt ADD VatAmt DECIMAL(14,2) NOT NULL CONSTRAINT DF_Pd_PoReceipt_Vat DEFAULT 0;
IF COL_LENGTH('dbo.Pd_PoReceipt', 'WhtAmt') IS NULL
  ALTER TABLE dbo.Pd_PoReceipt ADD WhtAmt DECIMAL(14,2) NOT NULL CONSTRAINT DF_Pd_PoReceipt_Wht DEFAULT 0;
IF COL_LENGTH('dbo.Pd_PoReceipt', 'PaidAmt') IS NULL
  ALTER TABLE dbo.Pd_PoReceipt ADD PaidAmt DECIMAL(14,2) NOT NULL CONSTRAINT DF_Pd_PoReceipt_PaidAmt DEFAULT 0;
IF COL_LENGTH('dbo.Pd_PoReceipt', 'PayBatch') IS NULL
  ALTER TABLE dbo.Pd_PoReceipt ADD PayBatch VARCHAR(40) NULL;
IF COL_LENGTH('dbo.Pd_PoReceipt', 'InvoiceAmt') IS NULL
  ALTER TABLE dbo.Pd_PoReceipt ADD InvoiceAmt DECIMAL(14,2) NULL;
GO
IF OBJECT_ID('dbo.CK_Pd_PoReceipt_Status') IS NOT NULL
  ALTER TABLE dbo.Pd_PoReceipt DROP CONSTRAINT CK_Pd_PoReceipt_Status;
ALTER TABLE dbo.Pd_PoReceipt ADD CONSTRAINT CK_Pd_PoReceipt_Status CHECK (Status IN ('OK','HOLD','VOID'));
GO

IF OBJECT_ID('dbo.Pd_PoPayLog') IS NULL
CREATE TABLE dbo.Pd_PoPayLog(
  LogId      INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Pd_PoPayLog PRIMARY KEY,
  ReceiptId  INT           NOT NULL CONSTRAINT FK_Pd_PoPayLog_Rcpt REFERENCES dbo.Pd_PoReceipt(ReceiptId) ON DELETE CASCADE,
  Action     VARCHAR(10)   NOT NULL,
  Amount     DECIMAL(14,2) NULL,
  InvoiceNo  VARCHAR(30)   NULL,
  PaidDate   DATE          NULL,
  Reason     NVARCHAR(300) NULL,
  ByName     NVARCHAR(50)  NULL,
  At         DATETIME2(0)  NOT NULL CONSTRAINT DF_Pd_PoPayLog_At DEFAULT SYSDATETIME());
GO

IF OBJECT_ID('dbo.Pd_PoApproveLog') IS NULL
CREATE TABLE dbo.Pd_PoApproveLog(
  LogId       INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Pd_PoApproveLog PRIMARY KEY,
  VendorPONo  VARCHAR(20)   NOT NULL CONSTRAINT FK_Pd_PoApproveLog_PO REFERENCES dbo.Pd_PurchaseOrder(VendorPONo) ON DELETE CASCADE,
  Action      VARCHAR(10)   NOT NULL,
  ByName      NVARCHAR(50)  NULL,
  Note        NVARCHAR(300) NULL,
  At          DATETIME2(0)  NOT NULL CONSTRAINT DF_Pd_PoApproveLog_At DEFAULT SYSDATETIME());
GO

IF OBJECT_ID('dbo.Pd_PoCredit') IS NULL
CREATE TABLE dbo.Pd_PoCredit(
  CreditId   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Pd_PoCredit PRIMARY KEY,
  ReceiptId  INT           NOT NULL CONSTRAINT FK_Pd_PoCredit_Rcpt REFERENCES dbo.Pd_PoReceipt(ReceiptId) ON DELETE CASCADE,
  [LineNo]   SMALLINT      NOT NULL,
  Qty        DECIMAL(12,2) NOT NULL,
  Amount     DECIMAL(14,2) NOT NULL,
  Reason     NVARCHAR(300) NOT NULL,
  ByName     NVARCHAR(50)  NULL,
  At         DATETIME2(0)  NOT NULL CONSTRAINT DF_Pd_PoCredit_At DEFAULT SYSDATETIME());
GO

/* เจ้าหนี้คนละราย : ค่าขนส่ง อากร พิธีการ ที่ระบุผู้รับเงิน */
IF OBJECT_ID('dbo.Pd_PoCharge') IS NULL
CREATE TABLE dbo.Pd_PoCharge(
  ChargeId   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Pd_PoCharge PRIMARY KEY,
  ReceiptId  INT           NOT NULL CONSTRAINT FK_Pd_PoCharge_Rcpt REFERENCES dbo.Pd_PoReceipt(ReceiptId) ON DELETE CASCADE,
  Kind       VARCHAR(10)   NOT NULL,
  Payee      NVARCHAR(200) NOT NULL,
  Amount     DECIMAL(14,2) NOT NULL,
  PaidDate   DATE          NULL,
  PayRef     NVARCHAR(60)  NULL,
  PaidBy     NVARCHAR(50)  NULL);
GO

IF OBJECT_ID('dbo.Pd_SupplierPrice') IS NULL
CREATE TABLE dbo.Pd_SupplierPrice(
  ProductId    INT           NOT NULL REFERENCES dbo.Pd_Product(ProductId) ON DELETE CASCADE,
  SupplierCode VARCHAR(10)   NOT NULL REFERENCES dbo.Pd_Supplier(SupplierCode) ON DELETE CASCADE,
  Price        DECIMAL(14,4) NOT NULL,
  Note         NVARCHAR(200) NULL,
  UpdatedBy    NVARCHAR(50)  NULL,
  UpdatedAt    DATETIME2(0)  NOT NULL CONSTRAINT DF_Pd_SupplierPrice_At DEFAULT SYSDATETIME(),
  CONSTRAINT PK_Pd_SupplierPrice PRIMARY KEY (ProductId, SupplierCode));
GO

IF OBJECT_ID('dbo.Pd_PurchaseRequest') IS NULL
CREATE TABLE dbo.Pd_PurchaseRequest(
  PrId         INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Pd_PurchaseRequest PRIMARY KEY,
  NeedBy       DATE          NULL,
  ProductId    INT           NULL,
  Description  NVARCHAR(200) NOT NULL,
  Qty          DECIMAL(12,2) NOT NULL,
  QNNo         NVARCHAR(30)  NULL,
  Status       VARCHAR(10)   NOT NULL CONSTRAINT DF_Pd_PR_Status DEFAULT 'OPEN',
  VendorPONo   VARCHAR(20)   NULL,
  RequestedBy  NVARCHAR(50)  NULL,
  CreatedAt    DATETIME2(0)  NOT NULL CONSTRAINT DF_Pd_PR_At DEFAULT SYSDATETIME());
GO
/* แก้ / ยกเลิกใบขอซื้อ (เฉพาะใบที่ยัง OPEN) : เก็บผู้แก้ล่าสุดและเหตุผลที่ยกเลิก */
IF COL_LENGTH('dbo.Pd_PurchaseRequest', 'UpdatedBy') IS NULL
  ALTER TABLE dbo.Pd_PurchaseRequest ADD UpdatedBy NVARCHAR(50) NULL, UpdatedAt DATETIME2(0) NULL,
    CancelReason NVARCHAR(200) NULL, CancelledBy NVARCHAR(50) NULL, CancelledAt DATETIME2(0) NULL;
GO

/* ---------- วิว ---------- */
CREATE OR ALTER VIEW dbo.v_Pd_POStatus AS
WITH l AS (
  SELECT VendorPONo, Lines = COUNT(*), Qty = SUM(Qty), Received = SUM(QtyReceived),
         Amount = SUM(Qty * ISNULL(OrderCost, UnitCost))
  FROM dbo.Pd_PurchaseOrderLine GROUP BY VendorPONo),
r AS (
  SELECT VendorPONo, Receipts = COUNT(*), FirstReceipt = MIN(ReceiptDate), LastReceipt = MAX(ReceiptDate), Landed = SUM(LandedThb)
  FROM dbo.Pd_PoReceipt WHERE Status = 'OK' GROUP BY VendorPONo)
SELECT h.VendorPONo, h.SupplierCode, s.SupplierName, h.PODate, h.ETA, h.Status, h.Remark, h.CreatedBy, h.CreatedAt,
       h.Currency, h.FxEst, h.ApproveLevel, h.SubmitAt, h.Approved1By, h.Approved1At, h.Approved2By, h.Approved2At, h.RejectNote,
       h.SentDate, h.SentBy, h.CancelReason, h.CancelBy, h.CancelAt, h.QNNo,
       Lines = ISNULL(l.Lines, 0), Qty = ISNULL(l.Qty, 0), Received = ISNULL(l.Received, 0),
       OpenQty = CASE WHEN h.Status = 'CLOSED' THEN 0 ELSE ISNULL(l.Qty, 0) - ISNULL(l.Received, 0) END,
       Amount = CAST(ISNULL(l.Amount, 0) AS DECIMAL(14,2)),
       AmountThb = CAST(ISNULL(l.Amount, 0) * h.FxEst AS DECIMAL(14,2)),
       Receipts = ISNULL(r.Receipts, 0), r.FirstReceipt, r.LastReceipt, Landed = ISNULL(r.Landed, 0),
       IsLate = CASE WHEN h.Status IN ('SENT','PARTIAL') AND h.ETA < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END,
       DaysLate = CASE WHEN h.Status IN ('SENT','PARTIAL') AND h.ETA < CAST(GETDATE() AS DATE)
                       THEN DATEDIFF(DAY, h.ETA, CAST(GETDATE() AS DATE)) ELSE 0 END
FROM dbo.Pd_PurchaseOrder h
JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode
LEFT JOIN l ON l.VendorPONo = h.VendorPONo
LEFT JOIN r ON r.VendorPONo = h.VendorPONo;
GO

CREATE OR ALTER VIEW dbo.v_Pd_SupplierScore AS
WITH po AS (
  SELECT h.SupplierCode,
         Done = SUM(CASE WHEN h.Status IN ('RECEIVED','CLOSED') THEN 1 ELSE 0 END),
         OnTime = SUM(CASE WHEN h.Status IN ('RECEIVED','CLOSED') AND h.ETA IS NOT NULL AND p.LastReceipt <= h.ETA THEN 1 ELSE 0 END),
         LeadSum = SUM(CASE WHEN h.Status IN ('RECEIVED','CLOSED') THEN DATEDIFF(DAY, ISNULL(h.SentDate, h.PODate), p.LastReceipt) END),
         OpenPO = SUM(CASE WHEN h.Status IN ('SENT','PARTIAL') THEN 1 ELSE 0 END),
         LatePO = SUM(p.IsLate),
         Spend = SUM(CASE WHEN h.Status IN ('PARTIAL','RECEIVED','CLOSED') OR (h.Status = 'CANCEL' AND p.Receipts > 0) THEN p.Landed ELSE 0 END),
         LastPO = MAX(h.PODate)
  FROM dbo.Pd_PurchaseOrder h JOIN dbo.v_Pd_POStatus p ON p.VendorPONo = h.VendorPONo
  WHERE h.Status <> 'CANCEL' OR p.Receipts > 0
  GROUP BY h.SupplierCode),
pv AS (
  SELECT h.SupplierCode, OrderAmt = SUM(rl.Qty * rl.OrderCost), PaidAmt = SUM(rl.Qty * rl.Cost)
  FROM dbo.Pd_PoReceiptLine rl
  JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = rl.ReceiptId
  JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
  WHERE rl.OrderCost IS NOT NULL AND r.Status = 'OK'
  GROUP BY h.SupplierCode),
rp AS (
  SELECT s.SupplierCode, Sends = COUNT(*),
         Back = SUM(CASE WHEN s.ReceivedDate IS NOT NULL THEN 1 ELSE 0 END),
         DaysSum = SUM(CASE WHEN s.ReceivedDate IS NOT NULL THEN DATEDIFF(DAY, s.SentDate, s.ReceivedDate) END),
         OnTime = SUM(CASE WHEN s.ReceivedDate IS NOT NULL AND DATEDIFF(DAY, s.SentDate, s.ReceivedDate) <= sp.LeadDays THEN 1 ELSE 0 END),
         OpenLate = SUM(CASE WHEN s.ReceivedDate IS NULL AND DATEADD(DAY, sp.LeadDays, s.SentDate) < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END),
         Cost = SUM(ISNULL(s.Cost, 0))
  FROM dbo.Qt_RepairSend s JOIN dbo.Pd_Supplier sp ON sp.SupplierCode = s.SupplierCode
  WHERE s.SentDate IS NOT NULL
  GROUP BY s.SupplierCode)
SELECT s.SupplierCode, s.SupplierName, s.LeadDays, s.PaymentDays, s.Active,
       PODone = ISNULL(po.Done, 0), POOnTime = ISNULL(po.OnTime, 0),
       OnTimePct = CAST(CASE WHEN po.Done > 0 THEN 100.0 * po.OnTime / po.Done END AS DECIMAL(5,1)),
       AvgLead = CAST(CASE WHEN po.Done > 0 THEN 1.0 * po.LeadSum / po.Done END AS DECIMAL(6,1)),
       OpenPO = ISNULL(po.OpenPO, 0), LatePO = ISNULL(po.LatePO, 0), Spend = ISNULL(po.Spend, 0), po.LastPO,
       PriceVarPct = CAST(CASE WHEN pv.OrderAmt > 0 THEN 100.0 * (pv.PaidAmt - pv.OrderAmt) / pv.OrderAmt END AS DECIMAL(7,2)),
       RepairSends = ISNULL(rp.Sends, 0), RepairBack = ISNULL(rp.Back, 0),
       RepairAvgDays = CAST(CASE WHEN rp.Back > 0 THEN 1.0 * rp.DaysSum / rp.Back END AS DECIMAL(6,1)),
       RepairOnTimePct = CAST(CASE WHEN rp.Back > 0 THEN 100.0 * rp.OnTime / rp.Back END AS DECIMAL(5,1)),
       RepairOpenLate = ISNULL(rp.OpenLate, 0), RepairCost = ISNULL(rp.Cost, 0)
FROM dbo.Pd_Supplier s
LEFT JOIN po ON po.SupplierCode = s.SupplierCode
LEFT JOIN pv ON pv.SupplierCode = s.SupplierCode
LEFT JOIN rp ON rp.SupplierCode = s.SupplierCode;
GO

CREATE OR ALTER VIEW dbo.v_Pd_Payable AS
SELECT r.ReceiptId, r.VendorPONo, h.SupplierCode, s.SupplierName, s.PaymentDays, r.ReceiptDate, r.DocNo, r.SupInvoiceNo,
       Kind = CAST('GOODS' AS VARCHAR(10)),
       Amount = CAST(
         CASE WHEN r.PaidDate IS NULL
              THEN r.GoodsThb + r.VatAmt - r.WhtAmt - ISNULL(cr.Amt, 0) - r.PaidAmt
              ELSE r.GoodsThb + r.VatAmt - r.WhtAmt END AS DECIMAL(14,2)),
       ImportCost = CAST(CASE WHEN ch.N > 0 THEN 0 ELSE r.LandedThb - r.GoodsThb END AS DECIMAL(14,2)),
       r.DueDate, r.PaidDate, r.PayRef, r.PaidBy,
       IsPaid = CASE WHEN r.PaidDate IS NULL THEN 0 ELSE 1 END,
       IsOver = CASE WHEN r.PaidDate IS NULL AND r.DueDate < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END,
       DaysOver = CASE WHEN r.PaidDate IS NULL AND r.DueDate < CAST(GETDATE() AS DATE)
                       THEN DATEDIFF(DAY, r.DueDate, CAST(GETDATE() AS DATE)) ELSE 0 END
FROM dbo.Pd_PoReceipt r
JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode
LEFT JOIN (SELECT ReceiptId, Amt = SUM(Amount) FROM dbo.Pd_PoCredit GROUP BY ReceiptId) cr ON cr.ReceiptId = r.ReceiptId
LEFT JOIN (SELECT ReceiptId, N = COUNT(*) FROM dbo.Pd_PoCharge GROUP BY ReceiptId) ch ON ch.ReceiptId = r.ReceiptId
WHERE r.Status = 'OK'
UNION ALL
SELECT ReceiptId = -c.ChargeId, r.VendorPONo, h.SupplierCode, SupplierName = c.Payee, s.PaymentDays,
       r.ReceiptDate, DocNo = c.Kind, SupInvoiceNo = r.SupInvoiceNo, Kind = c.Kind,
       Amount = c.Amount, ImportCost = CAST(0 AS DECIMAL(14,2)),
       r.DueDate, c.PaidDate, c.PayRef, c.PaidBy,
       IsPaid = CASE WHEN c.PaidDate IS NULL THEN 0 ELSE 1 END,
       IsOver = CASE WHEN c.PaidDate IS NULL AND r.DueDate < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END,
       DaysOver = CASE WHEN c.PaidDate IS NULL AND r.DueDate < CAST(GETDATE() AS DATE)
                       THEN DATEDIFF(DAY, r.DueDate, CAST(GETDATE() AS DATE)) ELSE 0 END
FROM dbo.Pd_PoCharge c
JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = c.ReceiptId AND r.Status = 'OK'
JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode;
GO

/* ---------- โปรซีเจอร์ ---------- */
/* เข้าสต็อกจากใบรับที่สถานะ OK บรรทัดบริการและ SVC-REPAIR ไม่ขยับสต็อก */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_ApplyReceipt
  @ReceiptId INT, @User NVARCHAR(50) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  DECLARE @no VARCHAR(20), @doc VARCHAR(30), @d DATE, @st VARCHAR(8);
  SELECT @no = VendorPONo, @doc = DocNo, @d = ReceiptDate, @st = Status
  FROM dbo.Pd_PoReceipt WITH (UPDLOCK) WHERE ReceiptId = @ReceiptId;
  IF @no IS NULL THROW 50729, N'ไม่พบใบรับของ', 1;
  IF @st <> 'OK' THROW 50748, N'ใบรับนี้ยังไม่พร้อมเข้าสต็อก', 1;
  DECLARE @ln SMALLINT, @q DECIMAL(12,2), @fob DECIMAL(14,4), @landed DECIMAL(14,4), @pid INT, @kind CHAR(1), @sku VARCHAR(40);
  DECLARE cur CURSOR LOCAL FAST_FORWARD FOR
    SELECT rl.[LineNo], rl.Qty, rl.Cost, rl.Landed, rl.ProductId, l.LineKind, p.Sku
    FROM dbo.Pd_PoReceiptLine rl
    JOIN dbo.Pd_PurchaseOrderLine l ON l.VendorPONo = @no AND l.[LineNo] = rl.[LineNo]
    LEFT JOIN dbo.Pd_Product p ON p.ProductId = rl.ProductId
    WHERE rl.ReceiptId = @ReceiptId;
  OPEN cur; FETCH NEXT FROM cur INTO @ln, @q, @fob, @landed, @pid, @kind, @sku;
  WHILE @@FETCH_STATUS = 0
  BEGIN
    IF @kind = 'E' OR @sku = 'SVC-REPAIR'
      UPDATE dbo.Pd_PurchaseOrderLine SET QtyReceived = QtyReceived + @q, UnitCost = @fob
       WHERE VendorPONo = @no AND [LineNo] = @ln;
    ELSE
    BEGIN
      EXEC dbo.sp_Pd_Receive @ProductId = @pid, @Qty = @q, @UnitCost = @landed, @DocNo = @doc,
           @VendorPONo = @no, @User = @User, @MoveDate = @d;
      UPDATE dbo.Pd_PurchaseOrderLine SET QtyReceived = QtyReceived + @q, UnitCost = @fob
       WHERE VendorPONo = @no AND [LineNo] = @ln;
    END
    FETCH NEXT FROM cur INTO @ln, @q, @fob, @landed, @pid, @kind, @sku;
  END
  CLOSE cur; DEALLOCATE cur;
  UPDATE dbo.Pd_PurchaseOrder
     SET Status = CASE WHEN NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @no AND QtyReceived < Qty)
                       THEN 'RECEIVED' ELSE 'PARTIAL' END
   WHERE VendorPONo = @no AND Status IN ('SENT','PARTIAL','APPROVED');
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Pd_SubmitPO
  @VendorPONo VARCHAR(20), @User NVARCHAR(50) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  DECLARE @st VARCHAR(10), @amt DECIMAL(14,2), @lv TINYINT, @a1 DECIMAL(14,2), @a2 DECIMAL(14,2), @rfq DECIMAL(14,2);
  SELECT @st = Status FROM dbo.Pd_PurchaseOrder WITH (UPDLOCK) WHERE VendorPONo = @VendorPONo;
  IF @st IS NULL THROW 50705, N'ไม่พบใบสั่งซื้อ', 1;
  IF @st <> 'DRAFT' THROW 50712, N'ส่งอนุมัติได้เฉพาะใบร่าง', 1;
  IF NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @VendorPONo) THROW 50709, N'ใบสั่งต้องมีอย่างน้อย 1 รายการ', 1;
  SELECT @amt = AmountThb FROM dbo.v_Pd_POStatus WHERE VendorPONo = @VendorPONo;
  SELECT @a1 = Approve1Amt, @a2 = Approve2Amt, @rfq = RfqMinAmt FROM dbo.Pd_PurchaseSetting WHERE Id = 1;
  /* มีการบันทึกราคาผู้ขายแล้ว และยอดเกินวงเงินขอราคา : ต้องมีอย่างน้อย 3 ราย ถ้ายังไม่เคยบันทึกราคา ไม่ขวางใบเดิม */
  IF @amt > ISNULL(@rfq, 200000)
     AND EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine l
                 JOIN dbo.Pd_SupplierPrice pr ON pr.ProductId = l.ProductId
                 WHERE l.VendorPONo = @VendorPONo AND l.ProductId IS NOT NULL)
     AND (SELECT COUNT(DISTINCT pr.SupplierCode) FROM dbo.Pd_PurchaseOrderLine l
          JOIN dbo.Pd_SupplierPrice pr ON pr.ProductId = l.ProductId
          WHERE l.VendorPONo = @VendorPONo) < 3
    THROW 50741, N'ยอดเกินวงเงินขอราคา ต้องมีราคาผู้ขายอย่างน้อย 3 ราย', 1;
  SET @lv = CASE WHEN @amt > ISNULL(@a2, 200000) THEN 2 WHEN @amt > ISNULL(@a1, 50000) THEN 1 ELSE 0 END;
  UPDATE dbo.Pd_PurchaseOrder
     SET Status = CASE WHEN @lv = 0 THEN 'APPROVED' ELSE 'WAITAPP' END, ApproveLevel = @lv, SubmitAt = SYSDATETIME(),
         Approved1By = CASE WHEN @lv = 0 THEN N'อัตโนมัติ (ไม่เกินวงเงิน)' END, Approved1At = CASE WHEN @lv = 0 THEN SYSDATETIME() END,
         Approved2By = NULL, Approved2At = NULL, RejectNote = NULL
   WHERE VendorPONo = @VendorPONo;
  SELECT Status, ApproveLevel, Amount = @amt FROM dbo.Pd_PurchaseOrder WHERE VendorPONo = @VendorPONo;
END
GO

/* ใบที่รับบางส่วนแล้ว = ปิดยอดค้าง ไม่เปลี่ยนทั้งใบเป็นยกเลิก */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_CancelPO
  @VendorPONo VARCHAR(20), @User NVARCHAR(50) = NULL, @Reason NVARCHAR(300) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  DECLARE @st VARCHAR(10);
  SELECT @st = Status FROM dbo.Pd_PurchaseOrder WITH (UPDLOCK) WHERE VendorPONo = @VendorPONo;
  IF @st IS NULL THROW 50705, N'ไม่พบใบสั่งซื้อ', 1;
  IF @st IN ('RECEIVED','CANCEL','CLOSED') THROW 50719, N'ใบที่รับครบหรือยกเลิกแล้ว ยกเลิกไม่ได้', 1;
  IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50720, N'ยกเลิกต้องใส่เหตุผล', 1;
  IF @st = 'PARTIAL'
    UPDATE dbo.Pd_PurchaseOrder
       SET Status = 'CLOSED', CancelReason = @Reason, CancelBy = @User, CancelAt = SYSDATETIME()
     WHERE VendorPONo = @VendorPONo;
  ELSE
    UPDATE dbo.Pd_PurchaseOrder
       SET Status = 'CANCEL', CancelReason = @Reason, CancelBy = @User, CancelAt = SYSDATETIME()
     WHERE VendorPONo = @VendorPONo;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Pd_ReceivePO
  @VendorPONo VARCHAR(20), @Lines NVARCHAR(MAX), @DocNo VARCHAR(30) = NULL, @User NVARCHAR(50) = NULL,
  @Fx DECIMAL(12,6) = NULL, @Freight DECIMAL(14,2) = 0, @Insurance DECIMAL(14,2) = 0, @Clearance DECIMAL(14,2) = 0, @Other DECIMAL(14,2) = 0,
  @ReceiptDate DATE = NULL, @SupInvoiceNo VARCHAR(30) = NULL, @ReceiptId INT = NULL OUTPUT,
  @AcceptVar BIT = 0, @VatAmt DECIMAL(14,2) = 0, @WhtAmt DECIMAL(14,2) = 0,
  @FreightPayee NVARCHAR(200) = NULL, @DutyPayee NVARCHAR(200) = NULL, @ClearPayee NVARCHAR(200) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  DECLARE @st VARCHAR(10), @pd DATE, @sup VARCHAR(10), @payDays SMALLINT, @d DATE = ISNULL(@ReceiptDate, CAST(GETDATE() AS DATE));
  SELECT @st = h.Status, @pd = h.PODate, @sup = h.SupplierCode, @payDays = s.PaymentDays
  FROM dbo.Pd_PurchaseOrder h JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode
  WHERE h.VendorPONo = @VendorPONo;
  IF @st IS NULL THROW 50705, N'ไม่พบใบสั่งซื้อ', 1;
  IF @st NOT IN ('SENT','PARTIAL') THROW 50721, N'รับของได้เฉพาะใบสั่งที่ส่งผู้ขายแล้ว', 1;
  IF @d > CAST(GETDATE() AS DATE) OR @d < @pd THROW 50722, N'วันที่รับต้องไม่เป็นวันอนาคตและไม่ก่อนวันสั่ง', 1;
  SET @DocNo = NULLIF(LTRIM(RTRIM(@DocNo)), '');
  IF @DocNo IS NULL THROW 50723, N'ต้องใส่เลขเอกสารรับของ (ใบส่งของ / ใบกำกับของผู้ขาย)', 1;
  IF EXISTS (SELECT 1 FROM dbo.Pd_PoReceipt r JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
             WHERE h.SupplierCode = @sup AND r.DocNo = @DocNo AND r.Status <> 'VOID')
    THROW 50724, N'เลขเอกสารรับของนี้ของผู้ขายรายนี้บันทึกไปแล้ว', 1;
  IF ISNULL(@Freight,0)<0 OR ISNULL(@Insurance,0)<0 OR ISNULL(@Clearance,0)<0 OR ISNULL(@Other,0)<0
     OR ISNULL(@VatAmt,0)<0 OR ISNULL(@WhtAmt,0)<0
    THROW 50000, N'ค่าใช้จ่ายนำเข้าติดลบไม่ได้', 1;
  DECLARE @rate DECIMAL(12,6) = CASE WHEN @Fx IS NULL OR @Fx<=0 THEN 1 ELSE @Fx END;
  DECLARE @ch DECIMAL(18,4) = ISNULL(@Freight,0)+ISNULL(@Insurance,0)+ISNULL(@Clearance,0)+ISNULL(@Other,0);
  DECLARE @pct DECIMAL(6,2) = ISNULL((SELECT CostVarPct FROM dbo.Pd_PurchaseSetting WHERE Id = 1), 5);
  DECLARE @r TABLE([LineNo] SMALLINT, Qty DECIMAL(12,2), Cost DECIMAL(14,4), Duty DECIMAL(6,2), Thb DECIMAL(18,4), Landed DECIMAL(14,4),
                   OrderCost DECIMAL(14,4), ProductId INT);
  INSERT @r([LineNo], Qty, Cost, Duty)
  SELECT j.line, j.qty, j.cost, ISNULL(j.duty,0)
  FROM OPENJSON(@Lines) WITH (line SMALLINT, qty DECIMAL(12,2), cost DECIMAL(14,4), duty DECIMAL(6,2)) j
  WHERE j.qty>0;
  IF NOT EXISTS (SELECT 1 FROM @r) THROW 50725, N'ไม่มีรายการที่รับ', 1;
  IF EXISTS (SELECT 1 FROM @r WHERE Duty<0 OR Duty>100) THROW 50000, N'ภาษีนำเข้าต้องอยู่ระหว่าง 0 ถึง 100', 1;
  IF EXISTS (SELECT [LineNo] FROM @r GROUP BY [LineNo] HAVING COUNT(*) > 1) THROW 50726, N'บรรทัดเดียวกันส่งมาซ้ำ', 1;
  IF EXISTS (SELECT 1 FROM @r r WHERE NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine l WHERE l.VendorPONo=@VendorPONo AND l.[LineNo]=r.[LineNo]))
    THROW 50727, N'มีบรรทัดที่ไม่อยู่ในใบสั่งนี้', 1;
  DECLARE @rst VARCHAR(8), @over BIT = 0, @dutyThb DECIMAL(14,2);
  BEGIN TRAN;
    UPDATE r SET Cost = ISNULL(r.Cost, ISNULL(l.OrderCost, l.UnitCost)), OrderCost = ISNULL(l.OrderCost, l.UnitCost), ProductId = l.ProductId
    FROM @r r JOIN dbo.Pd_PurchaseOrderLine l WITH (UPDLOCK) ON l.VendorPONo=@VendorPONo AND l.[LineNo]=r.[LineNo];
    IF EXISTS (SELECT 1 FROM @r r JOIN dbo.Pd_PurchaseOrderLine l ON l.VendorPONo=@VendorPONo AND l.[LineNo]=r.[LineNo]
               WHERE r.Qty > l.Qty - l.QtyReceived)
      THROW 50728, N'รับเกินยอดค้างของใบสั่ง (ถ้าผู้ขายส่งเกิน ให้แก้ใบสั่งก่อน)', 1;
    IF EXISTS (SELECT 1 FROM @r WHERE ISNULL(OrderCost,0) > 0 AND ABS(ISNULL(Cost,0) - OrderCost) * 100.0 > OrderCost * @pct)
      SET @over = 1;
    SET @rst = CASE WHEN @over = 1 AND ISNULL(@AcceptVar, 0) = 0 THEN 'HOLD' ELSE 'OK' END;
    UPDATE @r SET Thb = Qty * ISNULL(Cost,0) * @rate;
    DECLARE @tot DECIMAL(18,4) = ISNULL((SELECT SUM(Thb) FROM @r), 0);
    UPDATE @r SET Landed = CAST(CASE WHEN Qty>0
      THEN (Thb + CASE WHEN @tot>0 THEN @ch*Thb/@tot ELSE 0 END + Thb*Duty/100.0) / Qty
      ELSE 0 END AS DECIMAL(14,4));
    SET @dutyThb = CAST(ISNULL((SELECT SUM(Thb*Duty/100.0) FROM @r),0) AS DECIMAL(14,2));
    INSERT dbo.Pd_PoReceipt(VendorPONo,ReceiptDate,DocNo,FxRate,Freight,Insurance,Clearance,OtherCost,GoodsThb,DutyThb,LandedThb,CreatedBy,DueDate,SupInvoiceNo,Status,VatAmt,WhtAmt)
    SELECT @VendorPONo, @d, @DocNo, @rate,
           ISNULL(@Freight,0), ISNULL(@Insurance,0), ISNULL(@Clearance,0), ISNULL(@Other,0),
           CAST(@tot AS DECIMAL(14,2)), @dutyThb,
           CAST(@tot + @ch + @dutyThb AS DECIMAL(14,2)),
           @User, DATEADD(DAY, ISNULL(@payDays, 30), @d), NULLIF(LTRIM(RTRIM(@SupInvoiceNo)), ''),
           @rst, ISNULL(@VatAmt,0), ISNULL(@WhtAmt,0);
    SET @ReceiptId = SCOPE_IDENTITY();
    INSERT dbo.Pd_PoReceiptLine (ReceiptId, [LineNo], ProductId, Qty, OrderCost, Cost, Landed)
    SELECT @ReceiptId, [LineNo], ProductId, Qty, OrderCost, Cost, Landed FROM @r;
    IF NULLIF(LTRIM(RTRIM(@FreightPayee)), N'') IS NOT NULL AND ISNULL(@Freight,0) > 0
      INSERT dbo.Pd_PoCharge (ReceiptId, Kind, Payee, Amount) VALUES (@ReceiptId, 'FREIGHT', @FreightPayee, @Freight);
    IF NULLIF(LTRIM(RTRIM(@FreightPayee)), N'') IS NOT NULL AND ISNULL(@Insurance,0) > 0
      INSERT dbo.Pd_PoCharge (ReceiptId, Kind, Payee, Amount) VALUES (@ReceiptId, 'INSURANCE', @FreightPayee, @Insurance);
    IF NULLIF(LTRIM(RTRIM(@ClearPayee)), N'') IS NOT NULL AND ISNULL(@Clearance,0) > 0
      INSERT dbo.Pd_PoCharge (ReceiptId, Kind, Payee, Amount) VALUES (@ReceiptId, 'CLEAR', @ClearPayee, @Clearance);
    IF NULLIF(LTRIM(RTRIM(@DutyPayee)), N'') IS NOT NULL AND @dutyThb > 0
      INSERT dbo.Pd_PoCharge (ReceiptId, Kind, Payee, Amount) VALUES (@ReceiptId, 'DUTY', @DutyPayee, @dutyThb);
    IF NULLIF(LTRIM(RTRIM(@ClearPayee)), N'') IS NOT NULL AND ISNULL(@Other,0) > 0
      INSERT dbo.Pd_PoCharge (ReceiptId, Kind, Payee, Amount) VALUES (@ReceiptId, 'OTHER', @ClearPayee, @Other);
    IF @rst = 'OK' EXEC dbo.sp_Pd_ApplyReceipt @ReceiptId = @ReceiptId, @User = @User;
  COMMIT;
  SELECT ReceiptId = @ReceiptId, Hold = CASE WHEN @rst = 'HOLD' THEN 1 ELSE 0 END;
END
GO

/* ผู้จัดการรับราคาที่ต่างจากใบสั่งเกินเกณฑ์ */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_PostHold
  @ReceiptId INT, @User NVARCHAR(50) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  BEGIN TRAN;
    IF NOT EXISTS (SELECT 1 FROM dbo.Pd_PoReceipt WITH (UPDLOCK) WHERE ReceiptId = @ReceiptId AND Status = 'HOLD')
      THROW 50748, N'ไม่มีใบรับที่รออนุมัติส่วนต่างราคา', 1;
    UPDATE dbo.Pd_PoReceipt SET Status = 'OK' WHERE ReceiptId = @ReceiptId;
    EXEC dbo.sp_Pd_ApplyReceipt @ReceiptId = @ReceiptId, @User = @User;
  COMMIT;
END
GO

/* ยกเลิกใบรับที่ยังไม่จ่าย : กลับสต็อกและทุนเฉลี่ย */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_VoidReceipt
  @ReceiptId INT, @User NVARCHAR(50) = NULL, @Reason NVARCHAR(300) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50750, N'ยกเลิกใบรับต้องใส่เหตุผล', 1;
  DECLARE @no VARCHAR(20), @st VARCHAR(8), @paid DATE, @doc VARCHAR(30);
  BEGIN TRAN;
    SELECT @no = VendorPONo, @st = Status, @paid = PaidDate, @doc = DocNo
    FROM dbo.Pd_PoReceipt WITH (UPDLOCK) WHERE ReceiptId = @ReceiptId;
    IF @no IS NULL THROW 50729, N'ไม่พบใบรับของ', 1;
    IF @st = 'VOID' THROW 50748, N'ใบรับนี้ยกเลิกไปแล้ว', 1;
    IF @st = 'HOLD'
    BEGIN
      UPDATE dbo.Pd_PoReceipt SET Status = 'VOID' WHERE ReceiptId = @ReceiptId;
      COMMIT;
      RETURN;
    END
    IF @paid IS NOT NULL THROW 50749, N'จ่ายแล้ว ยกเลิกการจ่ายก่อนจึงยกเลิกใบรับได้', 1;
    DECLARE @ln SMALLINT, @q DECIMAL(12,2), @landed DECIMAL(14,4), @pid INT, @kind CHAR(1), @sku VARCHAR(40);
    DECLARE @oh DECIMAL(12,2), @avg DECIMAL(14,4), @new DECIMAL(14,4);
    DECLARE cur CURSOR LOCAL FAST_FORWARD FOR
      SELECT rl.[LineNo], rl.Qty, rl.Landed, rl.ProductId, l.LineKind, p.Sku
      FROM dbo.Pd_PoReceiptLine rl
      JOIN dbo.Pd_PurchaseOrderLine l ON l.VendorPONo = @no AND l.[LineNo] = rl.[LineNo]
      LEFT JOIN dbo.Pd_Product p ON p.ProductId = rl.ProductId
      WHERE rl.ReceiptId = @ReceiptId;
    OPEN cur; FETCH NEXT FROM cur INTO @ln, @q, @landed, @pid, @kind, @sku;
    WHILE @@FETCH_STATUS = 0
    BEGIN
      IF @kind <> 'E' AND ISNULL(@sku, '') <> 'SVC-REPAIR'
      BEGIN
        SELECT @oh = OnHand, @avg = AvgCost FROM dbo.Pd_Product WITH (UPDLOCK) WHERE ProductId = @pid;
        IF ISNULL(@oh, 0) < @q THROW 50751, N'สต็อกถูกจ่ายออกแล้ว ยกเลิกใบรับทั้งใบไม่ได้ ให้คืนผู้ขายเท่าที่เหลือ', 1;
        SET @new = CASE WHEN @oh - @q > 0 THEN (@oh * @avg - @q * @landed) / (@oh - @q) ELSE 0 END;
        UPDATE dbo.Pd_Product SET OnHand = OnHand - @q, AvgCost = @new, UpdatedAt = SYSDATETIME() WHERE ProductId = @pid;
        INSERT dbo.Pd_StockMove (MoveDate, MoveType, ProductId, Qty, UnitCost, DocNo, VendorPONo, Note, CreatedBy)
        VALUES (CAST(GETDATE() AS DATE), 'ADJ', @pid, -@q, @landed, @doc, @no, LEFT(N'ยกเลิกใบรับ ' + ISNULL(@Reason, N''), 300), @User);
      END
      UPDATE dbo.Pd_PurchaseOrderLine
         SET QtyReceived = CASE WHEN QtyReceived - @q < 0 THEN 0 ELSE QtyReceived - @q END
       WHERE VendorPONo = @no AND [LineNo] = @ln;
      FETCH NEXT FROM cur INTO @ln, @q, @landed, @pid, @kind, @sku;
    END
    CLOSE cur; DEALLOCATE cur;
    UPDATE dbo.Pd_PoReceipt SET Status = 'VOID', PaidAmt = 0 WHERE ReceiptId = @ReceiptId;
    UPDATE dbo.Pd_PurchaseOrder
       SET Status = CASE
             WHEN EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @no AND QtyReceived > 0)
                  AND EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @no AND QtyReceived < Qty)
               THEN 'PARTIAL'
             WHEN EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @no AND QtyReceived > 0)
               THEN 'RECEIVED'
             ELSE 'SENT' END
     WHERE VendorPONo = @no AND Status IN ('PARTIAL','RECEIVED','SENT');
    INSERT dbo.Pd_PoPayLog (ReceiptId, Action, Reason, ByName) VALUES (@ReceiptId, 'VOIDGR', @Reason, @User);
  COMMIT;
END
GO

/* คืนผู้ขาย : ลดสต็อกและลดยอดเจ้าหนี้ของใบที่ยังไม่จ่าย */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_ReturnVendor
  @ReceiptId INT, @LineNo SMALLINT, @Qty DECIMAL(12,2), @User NVARCHAR(50) = NULL, @Reason NVARCHAR(300) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50750, N'คืนผู้ขายต้องใส่เหตุผล', 1;
  IF ISNULL(@Qty, 0) <= 0 THROW 50752, N'จำนวนที่คืนต้องมากกว่า 0', 1;
  DECLARE @no VARCHAR(20), @st VARCHAR(8), @paid DATE, @rate DECIMAL(12,6), @cost DECIMAL(14,4), @landed DECIMAL(14,4);
  DECLARE @pid INT, @have DECIMAL(12,2), @back DECIMAL(12,2), @kind CHAR(1), @sku VARCHAR(40);
  DECLARE @oh DECIMAL(12,2), @avg DECIMAL(14,4), @new DECIMAL(14,4), @amt DECIMAL(14,2);
  BEGIN TRAN;
    SELECT @no = r.VendorPONo, @st = r.Status, @paid = r.PaidDate, @rate = r.FxRate
    FROM dbo.Pd_PoReceipt r WITH (UPDLOCK) WHERE r.ReceiptId = @ReceiptId;
    IF @no IS NULL THROW 50729, N'ไม่พบใบรับของ', 1;
    IF @st <> 'OK' THROW 50748, N'คืนได้เฉพาะใบรับที่เข้าสต็อกแล้ว', 1;
    IF @paid IS NOT NULL THROW 50749, N'จ่ายแล้ว ยกเลิกการจ่ายก่อนจึงคืนผู้ขายได้', 1;
    SELECT @cost = rl.Cost, @landed = rl.Landed, @pid = rl.ProductId, @have = rl.Qty, @kind = l.LineKind, @sku = p.Sku
    FROM dbo.Pd_PoReceiptLine rl
    JOIN dbo.Pd_PurchaseOrderLine l ON l.VendorPONo = @no AND l.[LineNo] = rl.[LineNo]
    LEFT JOIN dbo.Pd_Product p ON p.ProductId = rl.ProductId
    WHERE rl.ReceiptId = @ReceiptId AND rl.[LineNo] = @LineNo;
    IF @have IS NULL THROW 50727, N'ไม่มีบรรทัดนี้ในใบรับ', 1;
    SELECT @back = ISNULL(SUM(Qty), 0) FROM dbo.Pd_PoCredit WHERE ReceiptId = @ReceiptId AND [LineNo] = @LineNo;
    IF @Qty > @have - @back THROW 50752, N'คืนเกินจำนวนที่รับในใบนี้', 1;
    IF @kind <> 'E' AND ISNULL(@sku, '') <> 'SVC-REPAIR'
    BEGIN
      SELECT @oh = OnHand, @avg = AvgCost FROM dbo.Pd_Product WITH (UPDLOCK) WHERE ProductId = @pid;
      IF ISNULL(@oh, 0) < @Qty THROW 50751, N'สต็อกไม่พอสำหรับจำนวนที่คืน', 1;
      SET @new = CASE WHEN @oh - @Qty > 0 THEN (@oh * @avg - @Qty * @landed) / (@oh - @Qty) ELSE 0 END;
      UPDATE dbo.Pd_Product SET OnHand = OnHand - @Qty, AvgCost = @new, UpdatedAt = SYSDATETIME() WHERE ProductId = @pid;
      INSERT dbo.Pd_StockMove (MoveDate, MoveType, ProductId, Qty, UnitCost, DocNo, VendorPONo, Note, CreatedBy)
      VALUES (CAST(GETDATE() AS DATE), 'ADJ', @pid, -@Qty, @landed, LEFT(@no, 30), @no, LEFT(N'คืนผู้ขาย ' + @Reason, 300), @User);
    END
    SET @amt = CAST(@Qty * ISNULL(@cost, 0) * ISNULL(@rate, 1) AS DECIMAL(14,2));
    INSERT dbo.Pd_PoCredit (ReceiptId, [LineNo], Qty, Amount, Reason, ByName) VALUES (@ReceiptId, @LineNo, @Qty, @amt, @Reason, @User);
    UPDATE dbo.Pd_PurchaseOrderLine
       SET QtyReceived = CASE WHEN QtyReceived - @Qty < 0 THEN 0 ELSE QtyReceived - @Qty END
     WHERE VendorPONo = @no AND [LineNo] = @LineNo;
    UPDATE dbo.Pd_PurchaseOrder
       SET Status = CASE
             WHEN EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @no AND QtyReceived > 0)
                  AND EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @no AND QtyReceived < Qty)
               THEN 'PARTIAL'
             WHEN NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @no AND QtyReceived > 0)
               THEN 'SENT'
             ELSE Status END
     WHERE VendorPONo = @no AND Status IN ('PARTIAL','RECEIVED');
  COMMIT;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Pd_PayReceipt
  @ReceiptId INT, @SupInvoiceNo VARCHAR(30) = NULL, @DueDate DATE = NULL, @PaidDate DATE = NULL,
  @PayRef NVARCHAR(60) = NULL, @User NVARCHAR(50) = NULL,
  @Reason NVARCHAR(300) = NULL, @InvoiceAmt DECIMAL(14,2) = NULL, @PayAmt DECIMAL(14,2) = NULL, @PayBatch VARCHAR(40) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  IF @ReceiptId < 0
  BEGIN
    DECLARE @cid INT = -@ReceiptId;
    IF NOT EXISTS (SELECT 1 FROM dbo.Pd_PoCharge WHERE ChargeId = @cid) THROW 50729, N'ไม่พบค่าใช้จ่ายนี้', 1;
    IF @PaidDate IS NULL AND EXISTS (SELECT 1 FROM dbo.Pd_PoCharge WHERE ChargeId = @cid AND PaidDate IS NOT NULL)
    BEGIN
      IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50743, N'ยกเลิกการจ่ายต้องใส่เหตุผล', 1;
      UPDATE dbo.Pd_PoCharge SET PaidDate = NULL, PayRef = NULL, PaidBy = NULL WHERE ChargeId = @cid;
    END
    ELSE IF @PaidDate IS NOT NULL
      UPDATE dbo.Pd_PoCharge SET PaidDate = @PaidDate, PayRef = @PayRef, PaidBy = @User WHERE ChargeId = @cid;
    RETURN;
  END
  DECLARE @rd DATE, @curPaid DATE, @curInv VARCHAR(30), @by NVARCHAR(50), @goods DECIMAL(14,2), @vat DECIMAL(14,2), @paidAmt DECIMAL(14,2);
  DECLARE @sup VARCHAR(10), @st VARCHAR(8), @pct DECIMAL(6,2), @inv VARCHAR(30), @batch VARCHAR(40), @expect DECIMAL(14,2), @credit DECIMAL(14,2);
  SELECT @rd = r.ReceiptDate, @curPaid = r.PaidDate, @curInv = r.SupInvoiceNo, @by = r.CreatedBy,
         @goods = r.GoodsThb, @vat = r.VatAmt, @paidAmt = r.PaidAmt, @st = r.Status, @sup = h.SupplierCode
  FROM dbo.Pd_PoReceipt r WITH (UPDLOCK)
  JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
  WHERE r.ReceiptId = @ReceiptId;
  IF @rd IS NULL THROW 50729, N'ไม่พบใบรับของ', 1;
  IF @st <> 'OK' THROW 50748, N'จ่ายได้เฉพาะใบรับที่เข้าสต็อกแล้ว', 1;
  IF @PaidDate IS NOT NULL AND (@PaidDate > CAST(GETDATE() AS DATE) OR @PaidDate < @rd)
    THROW 50722, N'วันจ่ายต้องไม่เป็นวันอนาคตและไม่ก่อนวันรับของ', 1;
  IF @DueDate IS NOT NULL AND @DueDate < @rd THROW 50722, N'วันครบกำหนดต้องไม่ก่อนวันรับของ', 1;
  IF @PaidDate IS NULL AND @PayAmt IS NULL AND @curPaid IS NOT NULL
  BEGIN
    IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50743, N'ยกเลิกการจ่ายต้องใส่เหตุผล', 1;
    INSERT dbo.Pd_PoPayLog (ReceiptId, Action, Amount, InvoiceNo, PaidDate, Reason, ByName)
    VALUES (@ReceiptId, 'VOID', @goods, @curInv, @curPaid, @Reason, @User);
    UPDATE dbo.Pd_PoReceipt
       SET DueDate = ISNULL(@DueDate, DueDate), PaidDate = NULL, PayRef = NULL, PaidBy = NULL, PaidAmt = 0, PayBatch = NULL
     WHERE ReceiptId = @ReceiptId;
    RETURN;
  END
  IF @curPaid IS NOT NULL AND @PaidDate IS NOT NULL THROW 50742, N'ใบนี้จ่ายแล้ว ถ้าจะแก้ให้ยกเลิกการจ่ายก่อน', 1;
  IF @PaidDate IS NULL AND @PayAmt IS NULL
  BEGIN
    UPDATE dbo.Pd_PoReceipt
       SET SupInvoiceNo = NULLIF(LTRIM(RTRIM(ISNULL(@SupInvoiceNo, SupInvoiceNo))), ''),
           DueDate = ISNULL(@DueDate, DueDate)
     WHERE ReceiptId = @ReceiptId;
    RETURN;
  END
  SET @inv = NULLIF(LTRIM(RTRIM(ISNULL(@SupInvoiceNo, @curInv))), '');
  IF @inv IS NULL THROW 50745, N'ต้องมีเลขใบแจ้งหนี้ผู้ขาย', 1;
  IF NULLIF(@User, N'') IS NOT NULL AND @User = @by THROW 50744, N'คนรับของจ่ายใบที่ตัวเองรับไม่ได้', 1;
  SET @batch = ISNULL(NULLIF(LTRIM(RTRIM(@PayBatch)), ''), CONVERT(VARCHAR(40), NEWID()));
  IF EXISTS (SELECT 1 FROM dbo.Pd_PoReceipt r
             JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
             WHERE h.SupplierCode = @sup AND r.ReceiptId <> @ReceiptId AND r.Status = 'OK'
               AND r.SupInvoiceNo = @inv AND ISNULL(r.PayBatch, '') <> @batch)
    THROW 50746, N'เลขใบแจ้งหนี้ผู้ขายนี้ใช้กับใบรับอื่นแล้ว', 1;
  SELECT @credit = ISNULL(SUM(Amount), 0) FROM dbo.Pd_PoCredit WHERE ReceiptId = @ReceiptId;
  SET @expect = @goods + ISNULL(@vat, 0);
  SET @pct = ISNULL((SELECT CostVarPct FROM dbo.Pd_PurchaseSetting WHERE Id = 1), 5);
  IF @InvoiceAmt IS NOT NULL AND @expect > 0 AND ABS(@InvoiceAmt - @expect) * 100.0 > @expect * @pct
    THROW 50747, N'ยอดตามใบแจ้งหนี้ไม่ใกล้ยอดรับของ', 1;
  DECLARE @remain DECIMAL(14,2) = @goods + ISNULL(@vat, 0) - ISNULL((SELECT WhtAmt FROM dbo.Pd_PoReceipt WHERE ReceiptId = @ReceiptId), 0) - @credit - ISNULL(@paidAmt, 0);
  IF @remain < 0 SET @remain = 0;
  IF @PayAmt IS NOT NULL AND @PayAmt > @remain + 0.009 THROW 50755, N'จ่ายเกินยอดค้าง', 1;
  IF @PayAmt IS NOT NULL AND @PayAmt > 0 AND @PayAmt < @remain - 0.009 AND @PaidDate IS NULL
  BEGIN
    UPDATE dbo.Pd_PoReceipt
       SET SupInvoiceNo = @inv, DueDate = ISNULL(@DueDate, DueDate), InvoiceAmt = @InvoiceAmt,
           PaidAmt = PaidAmt + @PayAmt, PayRef = @PayRef, PayBatch = @batch
     WHERE ReceiptId = @ReceiptId;
    INSERT dbo.Pd_PoPayLog (ReceiptId, Action, Amount, InvoiceNo, Reason, ByName)
    VALUES (@ReceiptId, 'PART', @PayAmt, @inv, @PayRef, @User);
    RETURN;
  END
  UPDATE dbo.Pd_PoReceipt
     SET SupInvoiceNo = @inv, DueDate = ISNULL(@DueDate, DueDate), InvoiceAmt = ISNULL(@InvoiceAmt, @expect),
         PaidDate = ISNULL(@PaidDate, CAST(GETDATE() AS DATE)), PayRef = @PayRef, PaidBy = @User,
         PaidAmt = @goods + ISNULL(@vat, 0), PayBatch = @batch
   WHERE ReceiptId = @ReceiptId;
  INSERT dbo.Pd_PoPayLog (ReceiptId, Action, Amount, InvoiceNo, PaidDate, Reason, ByName)
  VALUES (@ReceiptId, 'PAY', @goods, @inv, ISNULL(@PaidDate, CAST(GETDATE() AS DATE)), @PayRef, @User);
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Pd_AddExpenseLine
  @VendorPONo VARCHAR(20), @Description NVARCHAR(200), @Qty DECIMAL(12,2), @Cost DECIMAL(14,4), @User NVARCHAR(50) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  IF NULLIF(LTRIM(RTRIM(@Description)), N'') IS NULL OR ISNULL(@Qty, 0) <= 0 OR @Cost IS NULL OR @Cost < 0
    THROW 50753, N'บรรทัดบริการต้องมีรายละเอียด จำนวน และราคา', 1;
  DECLARE @st VARCHAR(10), @pid INT, @ln SMALLINT;
  SELECT @st = Status FROM dbo.Pd_PurchaseOrder WHERE VendorPONo = @VendorPONo;
  IF @st IS NULL THROW 50705, N'ไม่พบใบสั่งซื้อ', 1;
  IF @st <> 'DRAFT' THROW 50706, N'เพิ่มบรรทัดบริการได้เฉพาะใบร่าง', 1;
  SELECT @pid = ProductId FROM dbo.Pd_Product WHERE Sku = 'SVC-REPAIR';
  IF @pid IS NULL THROW 50753, N'ยังไม่มีรายการค่าบริการ SVC-REPAIR', 1;
  SELECT @ln = ISNULL(MAX([LineNo]), 0) + 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @VendorPONo;
  INSERT dbo.Pd_PurchaseOrderLine (VendorPONo, [LineNo], ProductId, Qty, UnitCost, OrderCost, LineKind, Description)
  VALUES (@VendorPONo, @ln, @pid, @Qty, @Cost, @Cost, 'E', @Description);
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Pd_SaveSupplierPrice
  @ProductId INT, @SupplierCode VARCHAR(10), @Price DECIMAL(14,4), @Note NVARCHAR(200) = NULL, @User NVARCHAR(50) = NULL
AS
BEGIN
  SET NOCOUNT ON;
  IF @Price IS NULL OR @Price < 0 THROW 50710, N'ราคาต้องไม่ติดลบ', 1;
  IF NOT EXISTS (SELECT 1 FROM dbo.Pd_Product WHERE ProductId = @ProductId) THROW 50711, N'ไม่พบสินค้า', 1;
  IF NOT EXISTS (SELECT 1 FROM dbo.Pd_Supplier WHERE SupplierCode = @SupplierCode AND Active = 1) THROW 50703, N'ไม่พบผู้ขาย', 1;
  MERGE dbo.Pd_SupplierPrice AS t
  USING (SELECT @ProductId AS ProductId, @SupplierCode AS SupplierCode) AS s
  ON t.ProductId = s.ProductId AND t.SupplierCode = s.SupplierCode
  WHEN MATCHED THEN UPDATE SET Price = @Price, Note = @Note, UpdatedBy = @User, UpdatedAt = SYSDATETIME()
  WHEN NOT MATCHED THEN INSERT (ProductId, SupplierCode, Price, Note, UpdatedBy) VALUES (@ProductId, @SupplierCode, @Price, @Note, @User);
END
GO

/* ส่ง @PrId = แก้ใบเดิม (ต้องยัง OPEN และ @CanAll = 0 แก้ได้เฉพาะใบที่ตัวเองขอ)  ไม่ส่ง = ใบใหม่ */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_SavePR
  @Description NVARCHAR(200), @Qty DECIMAL(12,2), @ProductId INT = NULL, @NeedBy DATE = NULL,
  @QNNo NVARCHAR(30) = NULL, @User NVARCHAR(50) = NULL, @PrId INT = NULL OUTPUT, @CanAll BIT = 1
AS
BEGIN
  SET NOCOUNT ON;
  IF NULLIF(LTRIM(RTRIM(@Description)), N'') IS NULL OR ISNULL(@Qty, 0) <= 0
    THROW 50754, N'ใบขอซื้อต้องมีรายการและจำนวน', 1;
  IF @ProductId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Pd_Product WHERE ProductId = @ProductId)
    THROW 50754, N'ไม่พบสินค้ารหัสนี้', 1;
  IF @PrId IS NULL
  BEGIN
    INSERT dbo.Pd_PurchaseRequest (NeedBy, ProductId, Description, Qty, QNNo, RequestedBy)
    VALUES (@NeedBy, @ProductId, @Description, @Qty, NULLIF(LTRIM(RTRIM(@QNNo)), N''), @User);
    SET @PrId = SCOPE_IDENTITY();
    RETURN;
  END
  DECLARE @st VARCHAR(10), @by NVARCHAR(50);
  SELECT @st = Status, @by = RequestedBy FROM dbo.Pd_PurchaseRequest WITH (UPDLOCK) WHERE PrId = @PrId;
  IF @st IS NULL THROW 50754, N'ไม่พบใบขอซื้อ', 1;
  IF @st <> 'OPEN' THROW 50754, N'แก้ได้เฉพาะใบขอซื้อที่ยังไม่เปิดใบสั่งและยังไม่ยกเลิก', 1;
  IF ISNULL(@CanAll, 0) = 0 AND ISNULL(@by, N'') <> ISNULL(@User, N'') THROW 50754, N'แก้ได้เฉพาะใบขอซื้อที่ตัวเองขอ', 1;
  UPDATE dbo.Pd_PurchaseRequest
  SET NeedBy = @NeedBy, ProductId = @ProductId, Description = @Description, Qty = @Qty, QNNo = NULLIF(LTRIM(RTRIM(@QNNo)), N''),
      UpdatedBy = @User, UpdatedAt = SYSDATETIME()
  WHERE PrId = @PrId;
END
GO

/* ยกเลิกใบขอซื้อ : ต้องยัง OPEN ต้องมีเหตุผล  @CanAll = 0 ยกเลิกได้เฉพาะใบที่ตัวเองขอ  ไม่ลบแถว */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_CancelPR
  @PrId INT, @Reason NVARCHAR(200), @User NVARCHAR(50) = NULL, @CanAll BIT = 1
AS
BEGIN
  SET NOCOUNT ON;
  IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50754, N'ยกเลิกใบขอซื้อต้องระบุเหตุผล', 1;
  DECLARE @st VARCHAR(10), @by NVARCHAR(50);
  SELECT @st = Status, @by = RequestedBy FROM dbo.Pd_PurchaseRequest WITH (UPDLOCK) WHERE PrId = @PrId;
  IF @st IS NULL THROW 50754, N'ไม่พบใบขอซื้อ', 1;
  IF @st <> 'OPEN' THROW 50754, N'ยกเลิกได้เฉพาะใบขอซื้อที่ยังไม่เปิดใบสั่ง', 1;
  IF ISNULL(@CanAll, 0) = 0 AND ISNULL(@by, N'') <> ISNULL(@User, N'') THROW 50754, N'ยกเลิกได้เฉพาะใบขอซื้อที่ตัวเองขอ', 1;
  UPDATE dbo.Pd_PurchaseRequest
  SET Status = 'CANCEL', CancelReason = LTRIM(RTRIM(@Reason)), CancelledBy = @User, CancelledAt = SYSDATETIME()
  WHERE PrId = @PrId;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_Pd_TakePR
  @PrId INT, @User NVARCHAR(50) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  DECLARE @st VARCHAR(10), @pid INT, @qty DECIMAL(12,2), @qn NVARCHAR(30), @sup VARCHAR(10), @cost DECIMAL(14,4), @lines NVARCHAR(MAX), @no VARCHAR(20);
  SELECT @st = Status, @pid = ProductId, @qty = Qty, @qn = QNNo FROM dbo.Pd_PurchaseRequest WHERE PrId = @PrId;
  IF @st IS NULL THROW 50754, N'ไม่พบใบขอซื้อ', 1;
  IF @st = 'CANCEL' THROW 50754, N'ใบขอซื้อนี้ถูกยกเลิกแล้ว', 1;
  IF @st <> 'OPEN' THROW 50754, N'ใบขอซื้อนี้ถูกนำไปเปิดใบสั่งแล้ว', 1;
  IF @pid IS NULL THROW 50753, N'คำขอค่าบริการ ให้เปิดใบสั่งร่างแล้วเพิ่มบรรทัดบริการ', 1;
  SELECT @sup = SupplierCode, @cost = AvgCost FROM dbo.Pd_Product WHERE ProductId = @pid;
  IF @sup IS NULL THROW 50711, N'สินค้านี้ยังไม่ได้ผูกผู้ขาย', 1;
  SET @lines = N'[{"id":' + CAST(@pid AS VARCHAR(12)) + N',"qty":' + CONVERT(VARCHAR(20), @qty) + N',"cost":' + CONVERT(VARCHAR(30), ISNULL(@cost, 0)) + N'}]';
  EXEC dbo.sp_Pd_CreatePOFromSuggest @SupplierCode = @sup, @User = @User, @VendorPONo = @no OUTPUT, @Lines = @lines;
  IF @no IS NULL THROW 50704, N'สร้างใบสั่งจากคำขอไม่ได้', 1;
  UPDATE dbo.Pd_PurchaseRequest SET Status = 'PO', VendorPONo = @no WHERE PrId = @PrId;
  IF @qn IS NOT NULL UPDATE dbo.Pd_PurchaseOrder SET QNNo = @qn WHERE VendorPONo = @no;
  SELECT VendorPONo = @no;
END
GO

/* บันทึกใบร่าง : คงบรรทัดบริการไว้ */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_SavePO
  @VendorPONo VARCHAR(20), @ETA DATE = NULL, @Remark NVARCHAR(300) = NULL, @Currency CHAR(3) = 'THB',
  @FxEst DECIMAL(12,6) = 1, @Lines NVARCHAR(MAX) = NULL, @User NVARCHAR(50) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  DECLARE @st VARCHAR(10), @sup VARCHAR(10), @pd DATE;
  SELECT @st = Status, @sup = SupplierCode, @pd = PODate FROM dbo.Pd_PurchaseOrder WHERE VendorPONo = @VendorPONo;
  IF @st IS NULL THROW 50705, N'ไม่พบใบสั่งซื้อ', 1;
  IF @st <> 'DRAFT' THROW 50706, N'แก้ได้เฉพาะใบร่าง (ส่งอนุมัติแล้วต้องให้ผู้อนุมัติตีกลับก่อน)', 1;
  IF @ETA IS NOT NULL AND @ETA < @pd THROW 50707, N'วันนัดส่งต้องไม่ก่อนวันสั่ง', 1;
  IF @FxEst IS NULL OR @FxEst <= 0 THROW 50708, N'อัตราแลกเปลี่ยนต้องมากกว่า 0', 1;
  DECLARE @src TABLE(n INT IDENTITY, ProductId INT, Qty DECIMAL(12,2), Cost DECIMAL(14,4));
  IF @Lines IS NOT NULL
  BEGIN
    INSERT @src (ProductId, Qty, Cost)
    SELECT j.id, j.qty, j.cost FROM OPENJSON(@Lines) WITH (id INT, qty DECIMAL(12,2), cost DECIMAL(14,4)) j;
    IF NOT EXISTS (SELECT 1 FROM @src) AND NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @VendorPONo AND LineKind = 'E')
      THROW 50709, N'ใบสั่งต้องมีอย่างน้อย 1 รายการ', 1;
    IF EXISTS (SELECT 1 FROM @src WHERE ISNULL(Qty, 0) <= 0 OR Cost IS NULL OR Cost < 0)
      THROW 50710, N'จำนวนต้องมากกว่า 0 และราคาต้องไม่ติดลบ', 1;
    IF EXISTS (SELECT 1 FROM @src s LEFT JOIN dbo.Pd_Product p ON p.ProductId = s.ProductId WHERE p.ProductId IS NULL OR ISNULL(p.SupplierCode, '') <> @sup)
      THROW 50711, N'มีสินค้าที่ไม่ได้ผูกกับผู้ขายของใบนี้', 1;
  END
  BEGIN TRAN;
    UPDATE dbo.Pd_PurchaseOrder
       SET ETA = @ETA, Remark = @Remark, Currency = ISNULL(NULLIF(@Currency, ''), 'THB'), FxEst = @FxEst
     WHERE VendorPONo = @VendorPONo;
    IF @Lines IS NOT NULL
    BEGIN
      DELETE dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @VendorPONo AND LineKind <> 'E';
      DECLARE @base SMALLINT = ISNULL((SELECT MAX([LineNo]) FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @VendorPONo), 0);
      INSERT dbo.Pd_PurchaseOrderLine (VendorPONo, [LineNo], ProductId, Qty, UnitCost, OrderCost, LineKind)
      SELECT @VendorPONo, @base + ROW_NUMBER() OVER (ORDER BY n), ProductId, Qty, Cost, Cost, 'S' FROM @src;
    END
  COMMIT;
END
GO

IF OBJECT_ID('dbo.tr_Pd_PoApproval', 'TR') IS NOT NULL
  DROP TRIGGER dbo.tr_Pd_PoApproval;
GO
CREATE TRIGGER dbo.tr_Pd_PoApproval ON dbo.Pd_PurchaseOrder
AFTER UPDATE
AS
BEGIN
  SET NOCOUNT ON;
  INSERT dbo.Pd_PoApproveLog (VendorPONo, Action, ByName, Note)
  SELECT i.VendorPONo, v.Action,
         COALESCE(i.Approved2By, i.Approved1By, i.CancelBy, i.CreatedBy),
         COALESCE(i.RejectNote, i.CancelReason)
  FROM inserted i
  JOIN deleted d ON d.VendorPONo = i.VendorPONo
  CROSS APPLY (SELECT Action = CASE
      WHEN i.Status = 'WAITAPP' AND d.Status <> 'WAITAPP' THEN 'SUBMIT'
      WHEN i.Status = 'DRAFT' AND d.Status = 'WAITAPP' THEN 'REJECT'
      WHEN i.Status = 'APPROVED' AND d.Status <> 'APPROVED' THEN 'APPROVE'
      WHEN i.Status = 'CLOSED' AND d.Status <> 'CLOSED' THEN 'CLOSE'
      WHEN i.Status = 'CANCEL' AND d.Status <> 'CANCEL' THEN 'CANCEL'
      WHEN ISNULL(i.Approved1By, N'') <> ISNULL(d.Approved1By, N'') AND i.Approved1By IS NOT NULL THEN 'APPROVE1'
      ELSE NULL END) v
  WHERE v.Action IS NOT NULL;
END
GO
