/* =====================================================================
   46) ความพร้อมย้ายเอกสารบัญชีจาก CalLAB (หน้า ผู้ออกเอกสารบัญชี)
   อ่านอย่างเดียว : ใบสุดท้ายในโปรแกรมเดิมและจำนวนที่ออก 30 / 365 วันล่าสุด ต่อชนิด
   ใช้ตัดสินว่าเลิกใช้หน้าจอนั้นในโปรแกรมเดิมแล้วหรือยัง ก่อนตั้งให้ระบบนี้ออก
   ===================================================================== */
CREATE OR ALTER VIEW dbo.v_Ac_DocReadiness
AS
WITH L AS (
    SELECT Kind = 'IV', D = CAST(InvoiceDate AS DATE) FROM dbo.v_CL_Invoice
    UNION ALL SELECT 'BL', CAST(BillDate AS DATE) FROM dbo.v_CL_Bill
    UNION ALL SELECT 'RV', CAST(ReceiptDate AS DATE) FROM dbo.v_CL_TaxInvoice
    UNION ALL SELECT 'CT', CAST(CreditDate AS DATE) FROM dbo.v_CL_CreditNote
    UNION ALL SELECT 'AP', CAST(APDate AS DATE) FROM dbo.v_CL_Payable
    UNION ALL SELECT 'PM', CAST(PayDate AS DATE) FROM dbo.v_CL_PaymentVoucher
    UNION ALL SELECT 'EI', CAST(Date_exp AS DATE) FROM dbo.tblIExpenses
    UNION ALL SELECT 'EE', CAST(Date_exp AS DATE) FROM dbo.tblEExpenses
    UNION ALL SELECT 'WH', CAST(Date_wh AS DATE) FROM dbo.tblWHTax
)
SELECT s.Kind,
       LegacyLast = MAX(L.D),
       Legacy30   = SUM(CASE WHEN L.D >= DATEADD(DAY, -30, CAST(GETDATE() AS DATE)) THEN 1 ELSE 0 END),
       Legacy365  = SUM(CASE WHEN L.D >= DATEADD(DAY, -365, CAST(GETDATE() AS DATE)) THEN 1 ELSE 0 END)
FROM dbo.Ac_DocSeries s
LEFT JOIN L ON L.Kind = s.Kind AND L.D IS NOT NULL AND L.D <= CAST(GETDATE() AS DATE)
GROUP BY s.Kind;
GO
