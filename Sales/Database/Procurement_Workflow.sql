/* =====================================================================
   Procurement_Workflow.sql : ขั้นตอนใบสั่งซื้อ การอนุมัติตามวงเงิน การรับของ เจ้าหนี้ ผลงานผู้ขาย ความต้องการจากใบเสนอราคา
   ลำดับติดตั้ง 17 (ต้องมี Product/Product_Stock.sql และ CalLAB_Bridge_Part2.sql ที่สร้าง Pd_ProductAlias ก่อน)  รันซ้ำได้
   รันด้วย sqlcmd ต้องใส่ -I -f 65001

   สถานะใบสั่งซื้อ (Pd_PurchaseOrder.Status)
     DRAFT ร่าง · WAITAPP รออนุมัติ · APPROVED อนุมัติแล้ว · SENT ส่งผู้ขายแล้ว · PARTIAL รับบางส่วน · RECEIVED รับครบ · CANCEL ยกเลิก
   กติกา
     - แก้รายการได้เฉพาะร่าง  ส่งอนุมัติแล้ว ยอดไม่เกินวงเงินขั้น 1 อนุมัติอัตโนมัติ
     - เกินวงเงินขั้น 1 ต้องผู้จัดการอนุมัติ  เกินวงเงินขั้น 2 ต้อง GM / MD  ผู้อนุมัติต้องไม่ใช่ผู้สร้างใบ
     - รับของได้เฉพาะใบที่ส่งผู้ขายแล้ว  รับเกินยอดค้างไม่ได้  วันที่รับไม่เป็นวันอนาคตและไม่ก่อนวันสั่ง
     - เลขเอกสารรับของ (ใบส่งของ / ใบกำกับ) ต้องมี และไม่ซ้ำในผู้ขายเดียวกัน
     - รับของแต่ละครั้งเป็นเจ้าหนี้ 1 ใบ ครบกำหนด = วันรับ + เครดิตผู้ขาย (Pd_Supplier.PaymentDays)
     - ยกเลิกต้องมีเหตุผล ใบที่รับครบแล้วยกเลิกไม่ได้
     - Invoice สินค้าจาก CalLAB (sp_Pd_SyncSalesFromCalLAB) ตัดสต็อกด้วย เฉพาะใบตั้งแต่ Pd_PurchaseSetting.StockFrom (วันที่ติดตั้งไฟล์นี้)
       ใบเดียวกันที่ตัดขายด้วยมือแล้ว (เลข Invoice + สินค้าเดียวกัน) ไม่ตัดซ้ำ
   A. คอลัมน์และตารางใหม่   B. views   C. procedures (THROW 50700–50729)
   หมายเหตุ : รัน Product_Stock.sql ซ้ำภายหลัง จะทับ v_Pd_Stock v_Pd_ReorderSuggest และ procedure ใบสั่งซื้อกลับเป็นแบบเดิม ให้รันไฟล์นี้ตามอีกครั้ง
              รัน CalLAB_Bridge_Part2.sql ซ้ำ จะทับ sp_Pd_SyncSalesFromCalLAB (ไม่ตัดสต็อก) ให้รันไฟล์นี้ตามเช่นกัน
   ===================================================================== */
SET NOCOUNT ON;
GO

/* ---------- A. คอลัมน์และตาราง ---------- */
IF COL_LENGTH('dbo.Pd_Supplier', 'PaymentDays') IS NULL
  ALTER TABLE dbo.Pd_Supplier ADD PaymentDays SMALLINT NOT NULL CONSTRAINT DF_Pd_Supplier_PayDays DEFAULT 30;
IF COL_LENGTH('dbo.Pd_Supplier', 'Address') IS NULL ALTER TABLE dbo.Pd_Supplier ADD Address NVARCHAR(400) NULL;

IF COL_LENGTH('dbo.Pd_PurchaseOrder', 'Currency') IS NULL
  ALTER TABLE dbo.Pd_PurchaseOrder ADD Currency CHAR(3) NOT NULL CONSTRAINT DF_Pd_PO_Cur DEFAULT 'THB';
IF COL_LENGTH('dbo.Pd_PurchaseOrder', 'FxEst') IS NULL
  ALTER TABLE dbo.Pd_PurchaseOrder ADD FxEst DECIMAL(12,6) NOT NULL CONSTRAINT DF_Pd_PO_Fx DEFAULT 1;
IF COL_LENGTH('dbo.Pd_PurchaseOrder', 'ApproveLevel') IS NULL ALTER TABLE dbo.Pd_PurchaseOrder ADD ApproveLevel TINYINT NULL;
IF COL_LENGTH('dbo.Pd_PurchaseOrder', 'SubmitAt') IS NULL ALTER TABLE dbo.Pd_PurchaseOrder ADD SubmitAt DATETIME2(0) NULL;
IF COL_LENGTH('dbo.Pd_PurchaseOrder', 'Approved1By') IS NULL ALTER TABLE dbo.Pd_PurchaseOrder ADD Approved1By NVARCHAR(50) NULL;
IF COL_LENGTH('dbo.Pd_PurchaseOrder', 'Approved1At') IS NULL ALTER TABLE dbo.Pd_PurchaseOrder ADD Approved1At DATETIME2(0) NULL;
IF COL_LENGTH('dbo.Pd_PurchaseOrder', 'Approved2By') IS NULL ALTER TABLE dbo.Pd_PurchaseOrder ADD Approved2By NVARCHAR(50) NULL;
IF COL_LENGTH('dbo.Pd_PurchaseOrder', 'Approved2At') IS NULL ALTER TABLE dbo.Pd_PurchaseOrder ADD Approved2At DATETIME2(0) NULL;
IF COL_LENGTH('dbo.Pd_PurchaseOrder', 'RejectNote') IS NULL ALTER TABLE dbo.Pd_PurchaseOrder ADD RejectNote NVARCHAR(300) NULL;
IF COL_LENGTH('dbo.Pd_PurchaseOrder', 'SentDate') IS NULL ALTER TABLE dbo.Pd_PurchaseOrder ADD SentDate DATE NULL;
IF COL_LENGTH('dbo.Pd_PurchaseOrder', 'SentBy') IS NULL ALTER TABLE dbo.Pd_PurchaseOrder ADD SentBy NVARCHAR(50) NULL;
IF COL_LENGTH('dbo.Pd_PurchaseOrder', 'CancelReason') IS NULL ALTER TABLE dbo.Pd_PurchaseOrder ADD CancelReason NVARCHAR(300) NULL;
IF COL_LENGTH('dbo.Pd_PurchaseOrder', 'CancelBy') IS NULL ALTER TABLE dbo.Pd_PurchaseOrder ADD CancelBy NVARCHAR(50) NULL;
IF COL_LENGTH('dbo.Pd_PurchaseOrder', 'CancelAt') IS NULL ALTER TABLE dbo.Pd_PurchaseOrder ADD CancelAt DATETIME2(0) NULL;

/* ราคาตอนสั่ง เก็บแยกจากราคาที่รับจริง (UnitCost ถูกทับตอนรับของ) ใช้คิดราคาเบี่ยงเบน */
IF COL_LENGTH('dbo.Pd_PurchaseOrderLine', 'OrderCost') IS NULL
BEGIN
  ALTER TABLE dbo.Pd_PurchaseOrderLine ADD OrderCost DECIMAL(14,4) NULL;
  EXEC (N'UPDATE dbo.Pd_PurchaseOrderLine SET OrderCost = UnitCost WHERE OrderCost IS NULL');
END

/* เจ้าหนี้ : 1 ใบรับของ = 1 ยอดค้างจ่ายผู้ขาย (มูลค่าสินค้าเป็นบาท ค่าขนส่ง ภาษีนำเข้า พิธีการ บันทึกเป็นค่าใช้จ่ายแยก) */
IF COL_LENGTH('dbo.Pd_PoReceipt', 'DueDate') IS NULL ALTER TABLE dbo.Pd_PoReceipt ADD DueDate DATE NULL;
IF COL_LENGTH('dbo.Pd_PoReceipt', 'SupInvoiceNo') IS NULL ALTER TABLE dbo.Pd_PoReceipt ADD SupInvoiceNo VARCHAR(30) NULL;
IF COL_LENGTH('dbo.Pd_PoReceipt', 'PaidDate') IS NULL ALTER TABLE dbo.Pd_PoReceipt ADD PaidDate DATE NULL;
IF COL_LENGTH('dbo.Pd_PoReceipt', 'PayRef') IS NULL ALTER TABLE dbo.Pd_PoReceipt ADD PayRef NVARCHAR(60) NULL;
IF COL_LENGTH('dbo.Pd_PoReceipt', 'PaidBy') IS NULL ALTER TABLE dbo.Pd_PoReceipt ADD PaidBy NVARCHAR(50) NULL;
GO

/* สถานะใหม่ : เปลี่ยน CHECK constraint ชื่อสุ่มของเดิมเป็นชื่อคงที่ */
DECLARE @ck SYSNAME, @sql NVARCHAR(400);
DECLARE c CURSOR LOCAL FAST_FORWARD FOR
  SELECT cc.name FROM sys.check_constraints cc
  JOIN sys.columns col ON col.object_id = cc.parent_object_id AND col.column_id = cc.parent_column_id
  WHERE cc.parent_object_id = OBJECT_ID('dbo.Pd_PurchaseOrder') AND col.name = 'Status' AND cc.name <> 'CK_Pd_PurchaseOrder_Status';
OPEN c; FETCH NEXT FROM c INTO @ck;
WHILE @@FETCH_STATUS = 0
BEGIN
  SET @sql = N'ALTER TABLE dbo.Pd_PurchaseOrder DROP CONSTRAINT ' + QUOTENAME(@ck);
  EXEC (@sql);
  FETCH NEXT FROM c INTO @ck;
END
CLOSE c; DEALLOCATE c;
IF OBJECT_ID('dbo.CK_Pd_PurchaseOrder_Status') IS NULL
  ALTER TABLE dbo.Pd_PurchaseOrder ADD CONSTRAINT CK_Pd_PurchaseOrder_Status
    CHECK (Status IN ('DRAFT','WAITAPP','APPROVED','SENT','PARTIAL','RECEIVED','CANCEL'));
GO

IF OBJECT_ID('dbo.Pd_PoReceiptLine') IS NULL
CREATE TABLE dbo.Pd_PoReceiptLine(
  ReceiptId  INT           NOT NULL CONSTRAINT FK_Pd_RcptLine_Head REFERENCES dbo.Pd_PoReceipt(ReceiptId),
  [LineNo]   SMALLINT      NOT NULL,
  ProductId  INT           NOT NULL REFERENCES dbo.Pd_Product(ProductId),
  Qty        DECIMAL(12,2) NOT NULL,
  OrderCost  DECIMAL(14,4) NULL,     -- ราคาตอนสั่ง (สกุลของใบสั่ง)
  Cost       DECIMAL(14,4) NOT NULL, -- ราคาที่รับจริง (สกุลของใบสั่ง)
  Landed     DECIMAL(14,4) NOT NULL, -- ต้นทุนต่อหน่วยเป็นบาท รวมค่านำเข้า
  CONSTRAINT PK_Pd_PoReceiptLine PRIMARY KEY (ReceiptId, [LineNo]));
GO

IF OBJECT_ID('dbo.Pd_PurchaseSetting') IS NULL
CREATE TABLE dbo.Pd_PurchaseSetting(
  Id          TINYINT       NOT NULL CONSTRAINT PK_Pd_PurchaseSetting PRIMARY KEY CONSTRAINT CK_Pd_PurchaseSetting_One CHECK (Id = 1),
  Approve1Amt DECIMAL(14,2) NOT NULL,  -- เกินยอดนี้ ผู้จัดการต้องอนุมัติ
  Approve2Amt DECIMAL(14,2) NOT NULL,  -- เกินยอดนี้ ต้อง GM / MD
  UpdatedBy   NVARCHAR(50)  NULL,
  UpdatedAt   DATETIME2(0)  NOT NULL CONSTRAINT DF_Pd_PurchaseSetting_At DEFAULT SYSDATETIME());
IF NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseSetting)
  INSERT dbo.Pd_PurchaseSetting (Id, Approve1Amt, Approve2Amt) VALUES (1, 50000, 200000);
/* Invoice สินค้าจาก CalLAB ตั้งแต่วันนี้ตัดสต็อก (ใบเก่าก่อนมีสต็อกในระบบ ไม่ตัดย้อนหลัง) */
IF COL_LENGTH('dbo.Pd_PurchaseSetting', 'StockFrom') IS NULL
BEGIN
  ALTER TABLE dbo.Pd_PurchaseSetting ADD StockFrom DATE NULL;
  EXEC (N'UPDATE dbo.Pd_PurchaseSetting SET StockFrom = CAST(GETDATE() AS DATE) WHERE StockFrom IS NULL');
END
GO

/* ข้อมูลเดิม : ครบกำหนดจ่าย = วันรับ + เครดิตผู้ขาย */
UPDATE r SET DueDate = DATEADD(DAY, s.PaymentDays, r.ReceiptDate)
FROM dbo.Pd_PoReceipt r
JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode
WHERE r.DueDate IS NULL;
GO

/* ---------- B. Views ---------- */
/* ความต้องการจากใบเสนอราคาสินค้า : ลูกค้าส่ง PO แล้ว ยังไม่ออก Invoice  จับคู่สินค้าผ่าน Pd_ProductAlias */
CREATE OR ALTER VIEW dbo.v_Pd_SalesDemand AS
SELECT q.QNNo, q.CustomerID, q.CustomerName, q.ControlBy, q.ReferSaleName, q.QStatus,
       i.LineNum, i.Description, Model = ISNULL(i.Model, N''), Qty = CAST(ISNULL(i.Qty, 1) AS DECIMAL(12,2)),
       i.PONo, i.PODate, a.ProductId, p.Sku, p.ProductName
FROM dbo.Qt_Quotation q
JOIN dbo.Qt_QuotationItem i ON i.QNNo = q.QNNo
JOIN dbo.Pd_ProductAlias a ON a.Description = i.Description AND a.Model = ISNULL(i.Model, N'')
JOIN dbo.Pd_Product p ON p.ProductId = a.ProductId
WHERE q.QuotationType = 'Product'
  AND q.QStatus NOT IN ('LOST','CANCELLED','INVOICED','DRAFT')
  AND NULLIF(LTRIM(RTRIM(i.PONo)), N'') IS NOT NULL
  AND NULLIF(LTRIM(RTRIM(i.InvoiceNo)), N'') IS NULL
  AND ISNULL(i.LineStatus, '') NOT IN ('LOST','INV');
GO

CREATE OR ALTER VIEW dbo.v_Pd_Stock AS
WITH s12 AS (
  SELECT ProductId, SUM(Qty) Qty12, SUM(Qty*UnitPrice) Amt12, MAX(InvoiceDate) LastSale
  FROM dbo.Pd_SaleLine WHERE InvoiceDate > DATEADD(DAY,-365,CAST(GETDATE() AS DATE)) GROUP BY ProductId),
oo AS (
  SELECT l.ProductId, SUM(l.Qty-l.QtyReceived) OnOrder
  FROM dbo.Pd_PurchaseOrderLine l JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo=l.VendorPONo
  WHERE h.Status IN ('DRAFT','WAITAPP','APPROVED','SENT','PARTIAL') GROUP BY l.ProductId)
SELECT p.ProductId,p.Sku,p.ProductName,p.Brand,p.Model,p.CategoryId,c.CategoryName,p.Unit,p.SupplierCode,
       p.OnHand,p.Reserved,p.Available,ISNULL(oo.OnOrder,0) OnOrder,p.ReorderPoint,
       p.AvgCost,p.ListPrice,
       CAST(CASE WHEN p.ListPrice>0 THEN (p.ListPrice-p.AvgCost)/p.ListPrice*100 END AS DECIMAL(7,2)) ListGPPct,
       c.MinGPPct, ISNULL(s12.Qty12,0) Qty12, ISNULL(s12.Amt12,0) Amt12, s12.LastSale,
       CAST(CASE WHEN ISNULL(s12.Qty12,0)>0 THEN p.Available/(s12.Qty12/365.0) END AS DECIMAL(9,1)) DaysCover,
       p.OnHand*p.AvgCost StockValue,
       CASE WHEN p.OnHand<=0 THEN 'OUT'
            WHEN p.Available+ISNULL(oo.OnOrder,0)<p.ReorderPoint THEN 'LOW'
            WHEN p.Available<p.ReorderPoint THEN 'INCOMING' ELSE 'OK' END StockStatus
FROM dbo.Pd_Product p
JOIN dbo.Pd_Category c ON c.CategoryId=p.CategoryId
LEFT JOIN s12 ON s12.ProductId=p.ProductId
LEFT JOIN oo  ON oo.ProductId=p.ProductId
WHERE p.Active=1;
GO

/* แนะนำสั่งซื้อ : หักของที่ลูกค้ารออยู่ (ส่ง PO แล้ว ยังไม่ออก Invoice) ออกจากยอดพร้อมขายก่อน
   Urgent = ของที่มีและกำลังมา ไม่พอส่งลูกค้าที่รออยู่ */
CREATE OR ALTER VIEW dbo.v_Pd_ReorderSuggest AS
WITH dm AS (
  SELECT ProductId, Demand = SUM(Qty), Quotes = COUNT(DISTINCT QNNo) FROM dbo.v_Pd_SalesDemand GROUP BY ProductId)
SELECT s.ProductId,s.Sku,s.ProductName,s.SupplierCode,sp.SupplierName,sp.LeadDays,
       s.Available,s.OnOrder,s.ReorderPoint,s.Qty12,s.AvgCost,
       CAST(CASE WHEN q.Need>s.ReorderPoint THEN q.Need ELSE s.ReorderPoint END AS DECIMAL(12,0)) SuggestQty,
       DemandQty = ISNULL(dm.Demand, 0), DemandQuotes = ISNULL(dm.Quotes, 0),
       Urgent = CASE WHEN e.Eff < 0 THEN 1 ELSE 0 END,
       ShortQty = CASE WHEN e.Eff < 0 THEN -e.Eff ELSE 0 END
FROM dbo.v_Pd_Stock s
JOIN dbo.Pd_Supplier sp ON sp.SupplierCode=s.SupplierCode
LEFT JOIN dm ON dm.ProductId = s.ProductId
CROSS APPLY (SELECT Eff = s.Available + s.OnOrder - ISNULL(dm.Demand, 0)) e
CROSS APPLY (SELECT CEILING(s.Qty12/365.0*(sp.LeadDays+30)) - e.Eff AS Need) q
WHERE e.Eff < s.ReorderPoint OR e.Eff < 0;
GO

/* ใบสั่งซื้อ 1 แถว : ยอดเป็นบาท (ประมาณจากอัตราแลกเปลี่ยนตอนสั่ง) ยอดค้างรับ เลยกำหนดส่งไหม */
CREATE OR ALTER VIEW dbo.v_Pd_POStatus AS
WITH l AS (
  SELECT VendorPONo, Lines = COUNT(*), Qty = SUM(Qty), Received = SUM(QtyReceived),
         Amount = SUM(Qty * ISNULL(OrderCost, UnitCost))
  FROM dbo.Pd_PurchaseOrderLine GROUP BY VendorPONo),
r AS (
  SELECT VendorPONo, Receipts = COUNT(*), FirstReceipt = MIN(ReceiptDate), LastReceipt = MAX(ReceiptDate), Landed = SUM(LandedThb)
  FROM dbo.Pd_PoReceipt GROUP BY VendorPONo)
SELECT h.VendorPONo, h.SupplierCode, s.SupplierName, h.PODate, h.ETA, h.Status, h.Remark, h.CreatedBy, h.CreatedAt,
       h.Currency, h.FxEst, h.ApproveLevel, h.SubmitAt, h.Approved1By, h.Approved1At, h.Approved2By, h.Approved2At, h.RejectNote,
       h.SentDate, h.SentBy, h.CancelReason, h.CancelBy, h.CancelAt,
       Lines = ISNULL(l.Lines, 0), Qty = ISNULL(l.Qty, 0), Received = ISNULL(l.Received, 0),
       OpenQty = ISNULL(l.Qty, 0) - ISNULL(l.Received, 0),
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

/* ผลงานผู้ขาย : ใบที่รับครบแล้ว ส่งตรงเวลากี่ % ใช้เวลาจริงกี่วันเทียบ LeadDays ราคารับจริงต่างจากตอนสั่งกี่ %
   รวมงานส่งซ่อมผู้รับเหมา (Qt_RepairSend) : ส่งกี่ครั้ง กลับมาแล้ว ใช้เวลาเฉลี่ย เกิน LeadDays กี่ครั้ง ค่าซ่อมรวม */
CREATE OR ALTER VIEW dbo.v_Pd_SupplierScore AS
WITH po AS (
  SELECT h.SupplierCode,
         Done = SUM(CASE WHEN h.Status = 'RECEIVED' THEN 1 ELSE 0 END),
         OnTime = SUM(CASE WHEN h.Status = 'RECEIVED' AND h.ETA IS NOT NULL AND p.LastReceipt <= h.ETA THEN 1 ELSE 0 END),
         LeadSum = SUM(CASE WHEN h.Status = 'RECEIVED' THEN DATEDIFF(DAY, ISNULL(h.SentDate, h.PODate), p.LastReceipt) END),
         OpenPO = SUM(CASE WHEN h.Status IN ('SENT','PARTIAL') THEN 1 ELSE 0 END),
         LatePO = SUM(p.IsLate),
         Spend = SUM(CASE WHEN h.Status IN ('PARTIAL','RECEIVED') OR (h.Status = 'CANCEL' AND p.Receipts > 0) THEN p.Landed ELSE 0 END),
         LastPO = MAX(h.PODate)
  FROM dbo.Pd_PurchaseOrder h JOIN dbo.v_Pd_POStatus p ON p.VendorPONo = h.VendorPONo
  WHERE h.Status <> 'CANCEL' OR p.Receipts > 0
  GROUP BY h.SupplierCode),
pv AS (
  SELECT h.SupplierCode, OrderAmt = SUM(rl.Qty * rl.OrderCost), PaidAmt = SUM(rl.Qty * rl.Cost)
  FROM dbo.Pd_PoReceiptLine rl
  JOIN dbo.Pd_PoReceipt r ON r.ReceiptId = rl.ReceiptId
  JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
  WHERE rl.OrderCost IS NOT NULL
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

/* เจ้าหนี้ผู้ขาย : ยอดสินค้าเป็นบาทของแต่ละใบรับ  ครบกำหนด เกินกำหนด จ่ายแล้ว */
CREATE OR ALTER VIEW dbo.v_Pd_Payable AS
SELECT r.ReceiptId, r.VendorPONo, h.SupplierCode, s.SupplierName, s.PaymentDays, r.ReceiptDate, r.DocNo, r.SupInvoiceNo,
       Amount = r.GoodsThb, ImportCost = r.LandedThb - r.GoodsThb,
       r.DueDate, r.PaidDate, r.PayRef, r.PaidBy,
       IsPaid = CASE WHEN r.PaidDate IS NULL THEN 0 ELSE 1 END,
       IsOver = CASE WHEN r.PaidDate IS NULL AND r.DueDate < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END,
       DaysOver = CASE WHEN r.PaidDate IS NULL AND r.DueDate < CAST(GETDATE() AS DATE)
                       THEN DATEDIFF(DAY, r.DueDate, CAST(GETDATE() AS DATE)) ELSE 0 END
FROM dbo.Pd_PoReceipt r
JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode;
GO

/* ---------- C. Procedures ---------- */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_SaveSupplier
  @SupplierCode VARCHAR(10), @SupplierName NVARCHAR(200), @LeadDays SMALLINT = 14,
  @TaxId VARCHAR(20) = NULL, @ContactName NVARCHAR(100) = NULL, @Tel VARCHAR(50) = NULL, @Email VARCHAR(150) = NULL,
  @PaymentTerm NVARCHAR(50) = NULL, @PaymentDays SMALLINT = NULL, @Address NVARCHAR(400) = NULL, @Active BIT = 1
AS
BEGIN
  SET NOCOUNT ON;
  IF NULLIF(LTRIM(RTRIM(@SupplierCode)), '') IS NULL OR NULLIF(LTRIM(RTRIM(@SupplierName)), '') IS NULL
    THROW 50020, N'ต้องมีรหัสและชื่อผู้ขาย', 1;
  IF @TaxId IS NOT NULL AND @TaxId NOT LIKE '%[^0-9]%' AND LEN(@TaxId) <> 13
    THROW 50700, N'เลขผู้เสียภาษีต้องมี 13 หลัก', 1;
  IF @Email IS NOT NULL AND @Email NOT LIKE '%_@_%._%' THROW 50701, N'อีเมลผู้ขายไม่ถูกต้อง', 1;
  IF @PaymentDays IS NOT NULL AND (@PaymentDays < 0 OR @PaymentDays > 365) THROW 50702, N'เครดิตต้องอยู่ระหว่าง 0 ถึง 365 วัน', 1;
  IF EXISTS (SELECT 1 FROM dbo.Pd_Supplier WHERE SupplierCode = @SupplierCode)
    UPDATE dbo.Pd_Supplier
       SET SupplierName = @SupplierName, LeadDays = ISNULL(@LeadDays, LeadDays), TaxId = @TaxId, ContactName = @ContactName,
           Tel = @Tel, Email = @Email, PaymentTerm = @PaymentTerm, PaymentDays = ISNULL(@PaymentDays, PaymentDays),
           Address = @Address, Active = ISNULL(@Active, Active)
     WHERE SupplierCode = @SupplierCode;
  ELSE
    INSERT dbo.Pd_Supplier (SupplierCode, SupplierName, LeadDays, TaxId, ContactName, Tel, Email, PaymentTerm, PaymentDays, Address, Active)
    VALUES (@SupplierCode, @SupplierName, ISNULL(@LeadDays, 14), @TaxId, @ContactName, @Tel, @Email, @PaymentTerm,
            ISNULL(@PaymentDays, 30), @Address, ISNULL(@Active, 1));
  SELECT SupplierCode FROM dbo.Pd_Supplier WHERE SupplierCode = @SupplierCode;
END
GO

/* สร้างใบสั่ง (ร่าง) จากรายการแนะนำ หรือรายการที่เลือก  ผู้ขายที่ปิดใช้งานสั่งไม่ได้ */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_CreatePOFromSuggest
  @SupplierCode VARCHAR(10), @User NVARCHAR(50)=NULL, @VendorPONo VARCHAR(20)=NULL OUTPUT, @Lines NVARCHAR(MAX)=NULL
AS
BEGIN
  SET XACT_ABORT ON;
  IF NOT EXISTS (SELECT 1 FROM dbo.Pd_Supplier WHERE SupplierCode = @SupplierCode) THROW 50703, N'ไม่พบผู้ขาย', 1;
  IF EXISTS (SELECT 1 FROM dbo.Pd_Supplier WHERE SupplierCode = @SupplierCode AND Active = 0)
    THROW 50704, N'ผู้ขายนี้ปิดใช้งานแล้ว สั่งซื้อไม่ได้', 1;
  DECLARE @src TABLE(ProductId INT, Qty DECIMAL(12,2), Cost DECIMAL(14,4), Sku VARCHAR(20));
  IF @Lines IS NULL
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM dbo.v_Pd_ReorderSuggest WHERE SupplierCode=@SupplierCode) RETURN;
    INSERT @src SELECT ProductId, SuggestQty, AvgCost, Sku
      FROM dbo.v_Pd_ReorderSuggest WHERE SupplierCode=@SupplierCode AND SuggestQty>0;
  END
  ELSE
  BEGIN
    INSERT @src
    SELECT p.ProductId, j.qty, ISNULL(j.cost, p.AvgCost), p.Sku
    FROM OPENJSON(@Lines) WITH (id INT, qty DECIMAL(12,2), cost DECIMAL(14,4)) j
    JOIN dbo.Pd_Product p ON p.ProductId = j.id
    WHERE p.SupplierCode = @SupplierCode AND j.qty > 0;
  END
  IF NOT EXISTS (SELECT 1 FROM @src) RETURN;
  DECLARE @yy CHAR(2)=RIGHT(CAST(YEAR(GETDATE()) AS VARCHAR),2);
  BEGIN TRAN;
    SELECT @VendorPONo='PO-V'+@yy+RIGHT('0000'+CAST(ISNULL(MAX(CAST(RIGHT(VendorPONo,4) AS INT)),0)+1 AS VARCHAR),4)
      FROM dbo.Pd_PurchaseOrder WITH (TABLOCKX) WHERE VendorPONo LIKE 'PO-V'+@yy+'%';
    IF @VendorPONo IS NULL SET @VendorPONo = 'PO-V' + @yy + '0001';
    INSERT dbo.Pd_PurchaseOrder(VendorPONo,SupplierCode,PODate,ETA,Status,CreatedBy)
    SELECT @VendorPONo,@SupplierCode,CAST(GETDATE() AS DATE),DATEADD(DAY,LeadDays,CAST(GETDATE() AS DATE)),'DRAFT',@User
      FROM dbo.Pd_Supplier WHERE SupplierCode=@SupplierCode;
    INSERT dbo.Pd_PurchaseOrderLine(VendorPONo,[LineNo],ProductId,Qty,UnitCost,OrderCost)
    SELECT @VendorPONo, ROW_NUMBER() OVER (ORDER BY Sku), ProductId, Qty, Cost, Cost FROM @src;
  COMMIT;
END
GO

/* แก้ใบร่าง : วันนัดส่ง หมายเหตุ สกุลเงิน และรายการ (JSON [{"id":1,"qty":5,"cost":420}] แทนรายการเดิมทั้งหมด) */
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
    IF NOT EXISTS (SELECT 1 FROM @src) THROW 50709, N'ใบสั่งต้องมีอย่างน้อย 1 รายการ', 1;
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
      DELETE dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @VendorPONo;
      INSERT dbo.Pd_PurchaseOrderLine (VendorPONo, [LineNo], ProductId, Qty, UnitCost, OrderCost)
      SELECT @VendorPONo, ROW_NUMBER() OVER (ORDER BY n), ProductId, Qty, Cost, Cost FROM @src;
    END
  COMMIT;
END
GO

/* ส่งอนุมัติ : ยอดไม่เกินวงเงินขั้น 1 อนุมัติอัตโนมัติ  คืน Status และ ApproveLevel */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_SubmitPO
  @VendorPONo VARCHAR(20), @User NVARCHAR(50) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  DECLARE @st VARCHAR(10), @amt DECIMAL(14,2), @lv TINYINT, @a1 DECIMAL(14,2), @a2 DECIMAL(14,2);
  SELECT @st = Status FROM dbo.Pd_PurchaseOrder WITH (UPDLOCK) WHERE VendorPONo = @VendorPONo;
  IF @st IS NULL THROW 50705, N'ไม่พบใบสั่งซื้อ', 1;
  IF @st <> 'DRAFT' THROW 50712, N'ส่งอนุมัติได้เฉพาะใบร่าง', 1;
  IF NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo = @VendorPONo) THROW 50709, N'ใบสั่งต้องมีอย่างน้อย 1 รายการ', 1;
  SELECT @amt = AmountThb FROM dbo.v_Pd_POStatus WHERE VendorPONo = @VendorPONo;
  SELECT @a1 = Approve1Amt, @a2 = Approve2Amt FROM dbo.Pd_PurchaseSetting WHERE Id = 1;
  SET @lv = CASE WHEN @amt > ISNULL(@a2, 200000) THEN 2 WHEN @amt > ISNULL(@a1, 50000) THEN 1 ELSE 0 END;
  UPDATE dbo.Pd_PurchaseOrder
     SET Status = CASE WHEN @lv = 0 THEN 'APPROVED' ELSE 'WAITAPP' END, ApproveLevel = @lv, SubmitAt = SYSDATETIME(),
         Approved1By = CASE WHEN @lv = 0 THEN N'อัตโนมัติ (ไม่เกินวงเงิน)' END, Approved1At = CASE WHEN @lv = 0 THEN SYSDATETIME() END,
         Approved2By = NULL, Approved2At = NULL, RejectNote = NULL
   WHERE VendorPONo = @VendorPONo;
  SELECT Status, ApproveLevel, Amount = @amt FROM dbo.Pd_PurchaseOrder WHERE VendorPONo = @VendorPONo;
END
GO

/* อนุมัติ / ตีกลับ : @Top = 1 คือ GM / MD  ขั้น 2 ผู้จัดการขายอนุมัติได้ขั้นแรก แล้วรอ GM / MD */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_ApprovePO
  @VendorPONo VARCHAR(20), @User NVARCHAR(50), @Top BIT = 0, @Approve BIT = 1, @Note NVARCHAR(300) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  DECLARE @st VARCHAR(10), @lv TINYINT, @by NVARCHAR(50), @a1 NVARCHAR(50);
  SELECT @st = Status, @lv = ApproveLevel, @by = CreatedBy, @a1 = Approved1By
    FROM dbo.Pd_PurchaseOrder WITH (UPDLOCK) WHERE VendorPONo = @VendorPONo;
  IF @st IS NULL THROW 50705, N'ไม่พบใบสั่งซื้อ', 1;
  IF @st <> 'WAITAPP' THROW 50713, N'ใบนี้ไม่ได้รออนุมัติ', 1;
  IF NULLIF(@User, N'') IS NULL OR @User = @by THROW 50714, N'ผู้สร้างใบสั่งอนุมัติใบของตัวเองไม่ได้', 1;
  IF @Approve = 0
  BEGIN
    IF NULLIF(LTRIM(RTRIM(@Note)), N'') IS NULL THROW 50715, N'ตีกลับต้องใส่เหตุผล', 1;
    UPDATE dbo.Pd_PurchaseOrder
       SET Status = 'DRAFT', RejectNote = @Note + N' (' + @User + N')', Approved1By = NULL, Approved1At = NULL, Approved2By = NULL, Approved2At = NULL
     WHERE VendorPONo = @VendorPONo;
    RETURN;
  END
  IF @lv = 2 AND @Top = 0
  BEGIN
    IF @a1 IS NOT NULL THROW 50716, N'ใบนี้ผู้จัดการอนุมัติแล้ว รอ GM / MD อนุมัติ', 1;
    UPDATE dbo.Pd_PurchaseOrder SET Approved1By = @User, Approved1At = SYSDATETIME() WHERE VendorPONo = @VendorPONo;
    RETURN;
  END
  IF @lv = 2
    UPDATE dbo.Pd_PurchaseOrder
       SET Status = 'APPROVED', Approved2By = @User, Approved2At = SYSDATETIME(),
           Approved1By = ISNULL(Approved1By, @User), Approved1At = ISNULL(Approved1At, SYSDATETIME())
     WHERE VendorPONo = @VendorPONo;
  ELSE
    UPDATE dbo.Pd_PurchaseOrder SET Status = 'APPROVED', Approved1By = @User, Approved1At = SYSDATETIME() WHERE VendorPONo = @VendorPONo;
END
GO

/* ส่งใบสั่งให้ผู้ขาย : วันนัดส่งที่ว่าง = วันส่ง + LeadDays */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_SendPO
  @VendorPONo VARCHAR(20), @User NVARCHAR(50) = NULL, @SentDate DATE = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  DECLARE @st VARCHAR(10), @pd DATE, @d DATE = ISNULL(@SentDate, CAST(GETDATE() AS DATE));
  SELECT @st = Status, @pd = PODate FROM dbo.Pd_PurchaseOrder WITH (UPDLOCK) WHERE VendorPONo = @VendorPONo;
  IF @st IS NULL THROW 50705, N'ไม่พบใบสั่งซื้อ', 1;
  IF @st <> 'APPROVED' THROW 50717, N'ส่งผู้ขายได้เฉพาะใบที่อนุมัติแล้ว', 1;
  IF @d > CAST(GETDATE() AS DATE) OR @d < @pd THROW 50718, N'วันส่งต้องไม่เป็นวันอนาคตและไม่ก่อนวันสั่ง', 1;
  UPDATE h SET Status = 'SENT', SentDate = @d, SentBy = @User, ETA = ISNULL(h.ETA, DATEADD(DAY, s.LeadDays, @d))
  FROM dbo.Pd_PurchaseOrder h JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode
  WHERE h.VendorPONo = @VendorPONo;
END
GO

/* ยกเลิก : ต้องมีเหตุผล  ใบที่รับบางส่วนแล้ว ยกเลิกยอดค้าง (ของที่รับแล้วยังอยู่) */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_CancelPO
  @VendorPONo VARCHAR(20), @User NVARCHAR(50) = NULL, @Reason NVARCHAR(300) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  DECLARE @st VARCHAR(10);
  SELECT @st = Status FROM dbo.Pd_PurchaseOrder WITH (UPDLOCK) WHERE VendorPONo = @VendorPONo;
  IF @st IS NULL THROW 50705, N'ไม่พบใบสั่งซื้อ', 1;
  IF @st IN ('RECEIVED','CANCEL') THROW 50719, N'ใบที่รับครบหรือยกเลิกแล้ว ยกเลิกไม่ได้', 1;
  IF NULLIF(LTRIM(RTRIM(@Reason)), N'') IS NULL THROW 50720, N'ยกเลิกต้องใส่เหตุผล', 1;
  UPDATE dbo.Pd_PurchaseOrder SET Status = 'CANCEL', CancelReason = @Reason, CancelBy = @User, CancelAt = SYSDATETIME()
   WHERE VendorPONo = @VendorPONo;
END
GO

/* รับของตาม PO : @Lines = JSON [{"line":1,"qty":5,"cost":420,"duty":5}]
   cost คือราคาต่อหน่วยในสกุลของใบสั่ง (ว่าง = ราคาตอนสั่ง) duty คือ % ภาษีของบรรทัด
   ค่าขนส่ง ประกัน พิธีการ และอื่น กระจายตามมูลค่าสินค้า แล้วเข้าทุนเฉลี่ยเป็นต้นทุนต่อหน่วย */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_ReceivePO
  @VendorPONo VARCHAR(20), @Lines NVARCHAR(MAX), @DocNo VARCHAR(30)=NULL, @User NVARCHAR(50)=NULL,
  @Fx DECIMAL(12,6)=NULL, @Freight DECIMAL(14,2)=0, @Insurance DECIMAL(14,2)=0, @Clearance DECIMAL(14,2)=0, @Other DECIMAL(14,2)=0,
  @ReceiptDate DATE=NULL, @SupInvoiceNo VARCHAR(30)=NULL, @ReceiptId INT=NULL OUTPUT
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
             WHERE h.SupplierCode = @sup AND r.DocNo = @DocNo)
    THROW 50724, N'เลขเอกสารรับของนี้ของผู้ขายรายนี้บันทึกไปแล้ว', 1;
  IF ISNULL(@Freight,0)<0 OR ISNULL(@Insurance,0)<0 OR ISNULL(@Clearance,0)<0 OR ISNULL(@Other,0)<0
    THROW 50000, N'ค่าใช้จ่ายนำเข้าติดลบไม่ได้', 1;
  DECLARE @rate DECIMAL(12,6) = CASE WHEN @Fx IS NULL OR @Fx<=0 THEN 1 ELSE @Fx END;
  DECLARE @ch DECIMAL(18,4) = ISNULL(@Freight,0)+ISNULL(@Insurance,0)+ISNULL(@Clearance,0)+ISNULL(@Other,0);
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
  BEGIN TRAN;
    UPDATE r SET Cost = ISNULL(r.Cost, ISNULL(l.OrderCost, l.UnitCost)), OrderCost = ISNULL(l.OrderCost, l.UnitCost), ProductId = l.ProductId
    FROM @r r JOIN dbo.Pd_PurchaseOrderLine l WITH (UPDLOCK) ON l.VendorPONo=@VendorPONo AND l.[LineNo]=r.[LineNo];
    IF EXISTS (SELECT 1 FROM @r r JOIN dbo.Pd_PurchaseOrderLine l ON l.VendorPONo=@VendorPONo AND l.[LineNo]=r.[LineNo]
               WHERE r.Qty > l.Qty - l.QtyReceived)
      THROW 50728, N'รับเกินยอดค้างของใบสั่ง (ถ้าผู้ขายส่งเกิน ให้แก้ใบสั่งก่อน)', 1;
    UPDATE @r SET Thb = Qty * ISNULL(Cost,0) * @rate;
    DECLARE @tot DECIMAL(18,4) = ISNULL((SELECT SUM(Thb) FROM @r), 0);
    UPDATE @r SET Landed = CAST(CASE WHEN Qty>0
      THEN (Thb + CASE WHEN @tot>0 THEN @ch*Thb/@tot ELSE 0 END + Thb*Duty/100.0) / Qty
      ELSE 0 END AS DECIMAL(14,4));
    INSERT dbo.Pd_PoReceipt(VendorPONo,ReceiptDate,DocNo,FxRate,Freight,Insurance,Clearance,OtherCost,GoodsThb,DutyThb,LandedThb,CreatedBy,DueDate,SupInvoiceNo)
    SELECT @VendorPONo, @d, @DocNo, @rate,
           ISNULL(@Freight,0), ISNULL(@Insurance,0), ISNULL(@Clearance,0), ISNULL(@Other,0),
           CAST(@tot AS DECIMAL(14,2)),
           CAST(ISNULL((SELECT SUM(Thb*Duty/100.0) FROM @r),0) AS DECIMAL(14,2)),
           CAST(@tot + @ch + ISNULL((SELECT SUM(Thb*Duty/100.0) FROM @r),0) AS DECIMAL(14,2)),
           @User, DATEADD(DAY, ISNULL(@payDays, 30), @d), NULLIF(LTRIM(RTRIM(@SupInvoiceNo)), '');
    SET @ReceiptId = SCOPE_IDENTITY();
    INSERT dbo.Pd_PoReceiptLine (ReceiptId, [LineNo], ProductId, Qty, OrderCost, Cost, Landed)
    SELECT @ReceiptId, [LineNo], ProductId, Qty, OrderCost, Cost, Landed FROM @r;
    DECLARE @ln SMALLINT,@q DECIMAL(12,2),@fob DECIMAL(14,4),@landed DECIMAL(14,4),@pid INT;
    DECLARE cur CURSOR LOCAL FAST_FORWARD FOR SELECT [LineNo], Qty, Cost, Landed, ProductId FROM @r;
    OPEN cur; FETCH NEXT FROM cur INTO @ln,@q,@fob,@landed,@pid;
    WHILE @@FETCH_STATUS=0
    BEGIN
      EXEC dbo.sp_Pd_Receive @ProductId=@pid,@Qty=@q,@UnitCost=@landed,@DocNo=@DocNo,@VendorPONo=@VendorPONo,@User=@User,@MoveDate=@d;
      UPDATE dbo.Pd_PurchaseOrderLine SET QtyReceived=QtyReceived+@q, UnitCost=@fob WHERE VendorPONo=@VendorPONo AND [LineNo]=@ln;
      FETCH NEXT FROM cur INTO @ln,@q,@fob,@landed,@pid;
    END
    CLOSE cur; DEALLOCATE cur;
    UPDATE dbo.Pd_PurchaseOrder
       SET Status = CASE WHEN NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrderLine WHERE VendorPONo=@VendorPONo AND QtyReceived<Qty)
                         THEN 'RECEIVED' ELSE 'PARTIAL' END
     WHERE VendorPONo=@VendorPONo;
  COMMIT;
  SELECT ReceiptId = @ReceiptId;
END
GO

/* เจ้าหนี้ : บันทึกเลขใบแจ้งหนี้ผู้ขาย วันครบกำหนด และการจ่าย (@PaidDate ว่าง = ยังไม่จ่าย / ยกเลิกการจ่าย) */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_PayReceipt
  @ReceiptId INT, @SupInvoiceNo VARCHAR(30) = NULL, @DueDate DATE = NULL, @PaidDate DATE = NULL,
  @PayRef NVARCHAR(60) = NULL, @User NVARCHAR(50) = NULL
AS
BEGIN
  SET XACT_ABORT ON; SET NOCOUNT ON;
  DECLARE @rd DATE;
  SELECT @rd = ReceiptDate FROM dbo.Pd_PoReceipt WITH (UPDLOCK) WHERE ReceiptId = @ReceiptId;
  IF @rd IS NULL THROW 50729, N'ไม่พบใบรับของ', 1;
  IF @PaidDate IS NOT NULL AND (@PaidDate > CAST(GETDATE() AS DATE) OR @PaidDate < @rd)
    THROW 50722, N'วันจ่ายต้องไม่เป็นวันอนาคตและไม่ก่อนวันรับของ', 1;
  IF @DueDate IS NOT NULL AND @DueDate < @rd THROW 50722, N'วันครบกำหนดต้องไม่ก่อนวันรับของ', 1;
  UPDATE dbo.Pd_PoReceipt
     SET SupInvoiceNo = NULLIF(LTRIM(RTRIM(@SupInvoiceNo)), ''), DueDate = ISNULL(@DueDate, DueDate),
         PaidDate = @PaidDate, PayRef = CASE WHEN @PaidDate IS NULL THEN NULL ELSE @PayRef END,
         PaidBy = CASE WHEN @PaidDate IS NULL THEN NULL ELSE @User END
   WHERE ReceiptId = @ReceiptId;
END
GO

/* ตั้งวงเงินอนุมัติ */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_SavePurchaseSetting
  @Approve1Amt DECIMAL(14,2), @Approve2Amt DECIMAL(14,2), @User NVARCHAR(50) = NULL
AS
BEGIN
  SET NOCOUNT ON;
  IF @Approve1Amt IS NULL OR @Approve2Amt IS NULL OR @Approve1Amt < 0 OR @Approve2Amt < @Approve1Amt
    THROW 50700, N'วงเงินขั้น 2 ต้องไม่น้อยกว่าขั้น 1', 1;
  UPDATE dbo.Pd_PurchaseSetting SET Approve1Amt = @Approve1Amt, Approve2Amt = @Approve2Amt, UpdatedBy = @User, UpdatedAt = SYSDATETIME() WHERE Id = 1;
END
GO

/* Invoice สินค้าจาก CalLAB → Pd_SaleLine (คิด GP เตือนซื้อซ้ำ) และตัดสต็อกเมื่อวันที่ใบ >= StockFrom
   กันซ้ำด้วยเลข Invoice + สินค้า : ใบที่ตัดขายด้วยมือ (sp_Pd_Issue) แล้วจะไม่ถูกบันทึกและตัดสต็อกอีก
   ต้นทุน ณ วันขายของใบเก่า = AvgCost ปัจจุบัน  ยอดคงเหลือติดลบได้ (ขายไปแล้วจริง แต่ยังไม่ได้รับเข้าในระบบ) */
CREATE OR ALTER PROCEDURE dbo.sp_Pd_SyncSalesFromCalLAB
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  DECLARE @from DATE = (SELECT StockFrom FROM dbo.Pd_PurchaseSetting WHERE Id = 1);
  IF OBJECT_ID('tempdb..#pd_new') IS NOT NULL DROP TABLE #pd_new;  /* ตารางชั่วคราวค้างใน connection ของ pool */
  SELECT InvoiceNo = LEFT(l.InvoiceNo, 30), l.InvoiceDate, QNNo = LEFT(l.QNNo, 20), CustomerId = LEFT(l.CustomerID, 20),
         SaleName = l.ControlBy, a.ProductId, Qty = CAST(l.Qty AS DECIMAL(12,2)), UnitPrice = l.NetUnitPrice, Cost = p.AvgCost,
         Cut = CASE WHEN @from IS NOT NULL AND l.InvoiceDate >= @from AND ISNULL(l.Qty, 0) > 0 THEN 1 ELSE 0 END
  INTO #pd_new
  FROM dbo.v_CL_ProductSaleLine l
  JOIN dbo.Pd_ProductAlias a ON a.Description = l.Description AND a.Model = ISNULL(l.Model, N'')
  JOIN dbo.Pd_Product p ON p.ProductId = a.ProductId
  WHERE l.InvoiceNo IS NOT NULL AND l.InvoiceDate IS NOT NULL AND l.CustomerID IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM dbo.Pd_SaleLine s WHERE s.InvoiceNo = LEFT(l.InvoiceNo, 30) AND s.ProductId = a.ProductId);
  BEGIN TRAN;
    INSERT dbo.Pd_SaleLine (InvoiceNo, InvoiceDate, QuotationNo, CustomerId, SaleName, ProductId, Qty, UnitPrice, UnitCostAtSale)
    SELECT InvoiceNo, InvoiceDate, QNNo, CustomerId, SaleName, ProductId, Qty, UnitPrice, Cost FROM #pd_new;
    UPDATE p SET OnHand = p.OnHand - d.Qty, UpdatedAt = SYSDATETIME()
    FROM dbo.Pd_Product p
    JOIN (SELECT ProductId, Qty = SUM(Qty) FROM #pd_new WHERE Cut = 1 GROUP BY ProductId) d ON d.ProductId = p.ProductId;
    INSERT dbo.Pd_StockMove (MoveDate, MoveType, ProductId, Qty, UnitCost, DocNo, CustomerId, Note, CreatedBy)
    SELECT InvoiceDate, 'IS', ProductId, -Qty, Cost, InvoiceNo, CustomerId, N'Invoice จาก CalLAB ' + ISNULL(QNNo, N''), N'CalLAB'
    FROM #pd_new WHERE Cut = 1;
  COMMIT;
  DROP TABLE #pd_new;
END
GO
