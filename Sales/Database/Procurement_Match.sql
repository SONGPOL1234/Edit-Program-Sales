/* =====================================================================
   52) จับคู่สามทาง ใบสั่งซื้อ ↔ ใบรับของ ↔ ใบแจ้งหนี้ผู้ขาย (รายงาน ไม่เปลี่ยนการทำงานเดิม)
   ตอนรับของระบบกันรับเกินยอดสั่ง และราคาที่ต่างจากใบสั่งเกิน CostVarPct อยู่แล้ว
   ตอนจ่ายกันยอดใบแจ้งหนี้ที่ต่างจากยอดรับของ (สินค้า + VAT) เกิน CostVarPct
   วิวนี้รวมสามยอดไว้ด้วยกันให้บัญชี / จัดซื้อตรวจก่อนจ่าย และเห็นส่วนต่างที่อยู่ในเกณฑ์แต่ไม่เท่ากัน
     MatchStatus  AMOUNT = ยอดใบแจ้งหนี้ไม่เท่ายอดรับของ (เกิน 1 บาท)
                  PRICE  = ราคารับของต่างจากราคาในใบสั่ง
                  NO_INV = ยังไม่มีเลขใบแจ้งหนี้ผู้ขาย
                  OK     = ตรงกันทั้งสามทาง
   ===================================================================== */
CREATE OR ALTER VIEW dbo.v_Pd_ThreeWay
AS
SELECT r.ReceiptId, r.VendorPONo, h.SupplierCode, s.SupplierName, h.Currency, r.FxRate,
       r.ReceiptDate, r.DocNo, r.SupInvoiceNo, r.DueDate, r.PaidDate, r.PaidAmt,
       x.Lines, x.Qty,
       PoAmt = x.PoAmt,                       -- ราคาตามใบสั่ง × จำนวนที่รับ (สกุลของใบสั่ง)
       RecAmt = x.RecAmt,                     -- ราคาที่รับจริง × จำนวน (สกุลของใบสั่ง)
       PriceVar = x.RecAmt - x.PoAmt,
       PriceVarPct = CAST(CASE WHEN x.PoAmt > 0 THEN (x.RecAmt - x.PoAmt) * 100.0 / x.PoAmt END AS DECIMAL(7,2)),
       PriceLines = x.PriceLines,
       GoodsThb = r.GoodsThb, VatAmt = ISNULL(r.VatAmt, 0),
       Expect = r.GoodsThb + ISNULL(r.VatAmt, 0),
       r.InvoiceAmt,
       InvVar = CASE WHEN r.InvoiceAmt IS NULL THEN NULL ELSE r.InvoiceAmt - (r.GoodsThb + ISNULL(r.VatAmt, 0)) END,
       MatchStatus = CASE
           WHEN r.InvoiceAmt IS NOT NULL AND ABS(r.InvoiceAmt - (r.GoodsThb + ISNULL(r.VatAmt, 0))) > 1 THEN 'AMOUNT'
           WHEN x.PriceLines > 0 THEN 'PRICE'
           WHEN NULLIF(LTRIM(r.SupInvoiceNo), '') IS NULL THEN 'NO_INV'
           ELSE 'OK' END,
       /* ใบสั่งยังรับไม่ครบ : บอกว่ายังมีของค้างจากผู้ขาย */
       PoOpenQty = (SELECT SUM(CASE WHEN l.Qty > ISNULL(l.QtyReceived, 0) THEN l.Qty - ISNULL(l.QtyReceived, 0) ELSE 0 END)
                    FROM dbo.Pd_PurchaseOrderLine l WHERE l.VendorPONo = r.VendorPONo AND l.LineKind = 'S'),
       PoStatus = h.Status
FROM dbo.Pd_PoReceipt r
JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
LEFT JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode
CROSS APPLY (
    SELECT Lines = COUNT(*), Qty = SUM(rl.Qty),
           PoAmt = CAST(SUM(rl.Qty * ISNULL(rl.OrderCost, rl.Cost)) AS DECIMAL(14,2)),
           RecAmt = CAST(SUM(rl.Qty * rl.Cost) AS DECIMAL(14,2)),
           PriceLines = SUM(CASE WHEN rl.OrderCost IS NOT NULL AND ABS(rl.Cost - rl.OrderCost) >= 0.01 THEN 1 ELSE 0 END)
    FROM dbo.Pd_PoReceiptLine rl WHERE rl.ReceiptId = r.ReceiptId
) x
WHERE r.Status = 'OK';
GO
