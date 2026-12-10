/* =====================================================================
   Account_Bridge.sql : เอกสารบัญชีของ CalLAB (อ่านอย่างเดียว) + ยอดจริงให้หน้าการเงิน
   ลำดับติดตั้ง 33 (ต้องมี CalLAB_Bridge, Finance_Books, Procurement_Rules, Account_SalesDocs ก่อน)  รันซ้ำได้
   รันด้วย sqlcmd ต้องใส่ -I -f 65001
   ---------------------------------------------------------------------
   หลักการเดียวกับ CalLAB_Bridge : ไม่แก้ตารางเดิม (โปรแกรมเดิมยังออกเอกสารอยู่) อ่านผ่าน View v_CL_* เท่านั้น
   ที่มาของแต่ละหน้าจอเดิม ดู Database/Account_Mapping.md

     IV  ใบแจ้งหนี้            tblDelivery (IssueNo ขึ้นต้น IV) / tblDeliveryItem    -> v_CL_Invoice, v_CL_InvoiceLine
     RV  ใบกำกับภาษี/ใบเสร็จ   tblInvoice / tblInvoiceItem, RefNo อ้าง IV            -> v_CL_TaxInvoice, v_CL_TaxInvoiceLine, v_CL_TaxInvoiceRef
     BL  ใบวางบิล              tblBill / tblBillList                                 -> v_CL_Bill, v_CL_BillLine
     CT  ใบลดหนี้              tblCreditNote / tblCreditNoteItem                     -> v_CL_CreditNote, v_CL_CreditNoteLine
     AP  ตั้งเจ้าหนี้           tblPayable                                            -> v_CL_Payable
     PM  ใบสำคัญจ่าย           tblPaymentV / tblPaymentVList                         -> v_CL_PaymentVoucher, v_CL_PaymentVoucherLine
     EI / EE ค่าใช้จ่ายมี / ไม่มี VAT  tblIExpenses / tblEExpenses                   -> v_CL_Expense
     WH  หนังสือรับรองหัก ณ ที่จ่าย tblWHTax                                          -> v_CL_WHTax
     รหัสค่าใช้จ่าย              tblExpData / tblExpSubData / tblExpMainData           -> v_CL_ExpCode

   สรุปที่หน้าการเงินอ่าน
     v_Ac_VatMonth    ภาษีขาย (RV ที่ไม่ยกเลิก หักใบลดหนี้ที่อ้าง RV) และภาษีซื้อ (AP, EI, สมุดรายจ่าย, ใบรับของจัดซื้อ) รายเดือน
     v_Ac_WhtMonth    หัก ณ ที่จ่ายที่บริษัทหักผู้อื่น แยกแบบ ภ.ง.ด.
     v_Ac_PayableAll  เจ้าหนี้ : ใบรับของจัดซื้อ (ระบบใหม่) + AP เดิม ที่ PO ไม่ซ้ำกัน
     v_Ac_CashOut     เงินออก : สมุดรายจ่าย + จ่ายเจ้าหนี้จัดซื้อ + PM / EI / EE เดิม
     v_Ac_OpenInvoice (ทับของ Finance_Books) ยอดสอบเทียบจากหัวใบ IV จริง หักใบลดหนี้ ครบกำหนดจาก DueDate ของใบ

   ยอดเงินทุกวิว : Net = ก่อน VAT หลังส่วนลดท้ายใบ  Vat = ภาษี  Grand = ยอดในใบ
     IV : Grand = Net + Vat             (ลูกค้าหัก ณ ที่จ่ายตอนจ่าย)
     RV / AP / PM : Grand = Net + Vat - Wht
   จุดที่ "เดา" จากชื่อคอลัมน์ กำกับ  -- ตรวจสอบ  ไว้ ใช้ชุดตรวจท้ายไฟล์ยืนยันกับข้อมูลจริง
   ===================================================================== */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

/* ---------------------------------------------------------------------
   1) ขาย : IV / RV / BL / CT
   --------------------------------------------------------------------- */
CREATE OR ALTER VIEW dbo.v_CL_Invoice
AS
SELECT InvoiceNo   = d.IssueNo,                          -- คีย์ตรง (ไม่ตัดช่องว่าง) ให้ join ใช้ PK ได้ : = ของ SQL Server ไม่สนช่องว่างท้ายอยู่แล้ว
       InvoiceDate = CAST(d.IssueDate AS DATE),
       CustomerID  = LTRIM(RTRIM(d.CustomerID)),
       c.CustomerName, SaleName = sl.TechName,
       Subject     = NULLIF(LTRIM(RTRIM(d.Subject)), N''),
       Total       = CAST(ISNULL(d.TotalPrice, 0) AS DECIMAL(18,2)),
       Discount    = CAST(ISNULL(d.DiscountPrice, 0) AS DECIMAL(18,2)),
       Net         = CAST(ISNULL(d.TotalPrice, 0) - ISNULL(d.DiscountPrice, 0) AS DECIMAL(18,2)),   -- ตรวจสอบ: Total ยังไม่หัก Special Discount
       VatPct      = d.Vat,
       Vat         = CAST(ISNULL(d.VatPrice, 0) AS DECIMAL(18,2)),
       WhtPct      = d.WHTax,
       Grand       = CAST(ISNULL(d.GrandTotalPrice, 0) AS DECIMAL(18,2)),
       QNNo        = NULLIF(LTRIM(RTRIM(d.QuotationNo)), N''),
       ReceiveNo   = NULLIF(LTRIM(RTRIM(d.ReceiveNo)), N''),
       PONo        = NULLIF(LTRIM(RTRIM(d.RequestNo)), N''),       -- ตรวจสอบ: ช่อง Order No. บนหน้าจอ (เลข PO ลูกค้า)
       PayTerm     = NULLIF(LTRIM(RTRIM(d.Payment)), N''),
       DueDate     = CAST(d.DueDate AS DATE),
       IsPaid      = CAST(ISNULL(d.PayMoney, 0) AS BIT),            -- ติ๊ก "จ่ายเงินแล้ว" ในโปรแกรมเดิม
       IsBilled    = CAST(ISNULL(d.Billed, 0) AS BIT),
       BilledDate  = CAST(d.BilledDate AS DATE),
       Receiver    = NULLIF(LTRIM(RTRIM(d.ReceiveName)), N''),
       Deliverer   = NULLIF(LTRIM(RTRIM(d.DeliveryName)), N''),
       Comments    = NULLIF(LTRIM(RTRIM(d.Comments)), N''),
       Note        = CAST(d.Note AS NVARCHAR(4000))
FROM dbo.tblDelivery d
LEFT JOIN dbo.Customer  c  ON c.CustomerID = d.CustomerID
LEFT JOIN dbo.Technical sl ON sl.TechId = c.TechId
WHERE d.IssueNo LIKE N'IV%';
GO

CREATE OR ALTER VIEW dbo.v_CL_InvoiceLine
AS
SELECT InvoiceNo = i.IssueNo, i.ItemNo, i.Description, i.Manuf, i.Model, i.Unit, i.Range,
       Qty = ISNULL(i.Qty, 0), DiscPct = CAST(ISNULL(i.UDiscount, 0) AS DECIMAL(9,2)),
       UnitPrice = CAST(ISNULL(i.UPrice, 0) AS DECIMAL(18,2)), Amount = CAST(ISNULL(i.TPrice, 0) AS DECIMAL(18,2))
FROM dbo.tblDeliveryItem i
WHERE i.IssueNo LIKE N'IV%';
GO

/* เครื่องมือในใบ IV (แท็บ Instrument Items ของหน้าจอเดิม) */
CREATE OR ALTER VIEW dbo.v_CL_InvoiceInstrument
AS
SELECT InvoiceNo = LTRIM(RTRIM(v.Invoice)), v.InvoiceDate, v.CalID, v.CertNo, v.ReceiveNo, v.QNNo,
       v.Description, v.Model, v.Manuf, v.SerialNo, v.CustomerID, UnitPrice = CAST(v.CalCost AS DECIMAL(18,2)), v.OrderNo
FROM dbo.v_CL_Instrument v
WHERE NULLIF(LTRIM(RTRIM(v.Invoice)), N'') IS NOT NULL;
GO

CREATE OR ALTER VIEW dbo.v_CL_TaxInvoice
AS
SELECT ReceiptNo   = r.InvoiceNo,
       ReceiptDate = CAST(r.Date_out AS DATE),
       CustomerID  = LTRIM(RTRIM(r.CustomerID)),
       c.CustomerName, SaleName = sl.TechName,
       Subject     = NULLIF(LTRIM(RTRIM(r.Subject)), N''),
       RefNo       = NULLIF(LTRIM(RTRIM(r.RefNo)), N''),
       Total       = CAST(ISNULL(r.TotalPrice, 0) AS DECIMAL(18,2)),
       Discount    = CAST(ISNULL(r.DiscountPrice, 0) AS DECIMAL(18,2)),
       Net         = CAST(ISNULL(r.TotalPrice, 0) - ISNULL(r.DiscountPrice, 0) AS DECIMAL(18,2)),   -- ตรวจสอบ: เหมือน IV
       VatPct      = r.Vat,
       Vat         = CAST(ISNULL(r.VatPrice, 0) AS DECIMAL(18,2)),
       WhtPct      = r.WHTax,
       Wht         = CAST(ISNULL(r.WHTaxPrice, 0) AS DECIMAL(18,2)),
       Grand       = CAST(ISNULL(r.GrandTotalPrice, 0) AS DECIMAL(18,2)),
       PayMethod   = CASE WHEN r.Transfers = 1 THEN 'TRANSFER' WHEN r.Cheque = 1 THEN 'CHEQUE'
                          WHEN r.Others = 1 THEN 'OTHER' WHEN r.Cash = 1 THEN 'CASH' END,
       PayOther    = NULLIF(LTRIM(RTRIM(r.OtherName)), N''),
       ChequeNo    = NULLIF(LTRIM(RTRIM(r.ChequeNo)), N''),       -- หน้าจอเดิมใช้ช่องนี้เป็นเลขบัญชีด้วย
       ChequeDate  = CAST(r.ChequeDate AS DATE),                    -- = Transfer Date บนหน้าจอ
       BankName    = NULLIF(LTRIM(RTRIM(r.BankName)), N''),
       BranchName  = NULLIF(LTRIM(RTRIM(r.BranchName)), N''),
       PaidAmount  = CAST(r.ChequeCost AS DECIMAL(18,2)),           -- ตรวจสอบ: ช่อง Total Amount ใต้ข้อมูลธนาคาร
       IsPaid      = CAST(ISNULL(r.PayMoney, 0) AS BIT),
       IsCancelled = CAST(ISNULL(r.DisableInv, 0) AS BIT),
       SignBy      = sg.TechName,
       Note        = NULLIF(LTRIM(RTRIM(r.Note)), N'')
FROM dbo.tblInvoice r
LEFT JOIN dbo.Customer  c  ON c.CustomerID = r.CustomerID
LEFT JOIN dbo.Technical sl ON sl.TechId = c.TechId
LEFT JOIN dbo.Technical sg ON sg.TechId = r.AccSignID;
GO

CREATE OR ALTER VIEW dbo.v_CL_TaxInvoiceLine
AS
SELECT ReceiptNo = i.InvoiceNo, i.ItemNo, i.Description, i.Manuf, i.Model, i.Unit, i.Range,
       Qty = ISNULL(i.Qty, 0), DiscPct = CAST(ISNULL(i.UDiscount, 0) AS DECIMAL(9,2)),
       UnitPrice = CAST(ISNULL(i.UPrice, 0) AS DECIMAL(18,2)), Amount = CAST(ISNULL(i.TPrice, 0) AS DECIMAL(18,2))
FROM dbo.tblInvoiceItem i;
GO

/* RV -> IV : 1 RV อ้างได้หลาย IV ("IV10910/26 , IV10911/26")  แยกเลขจาก RefNo ไม่ใช้ STRING_SPLIT (ฐานจริงอาจตั้ง compatibility ต่ำกว่า 130)
   และจากเครื่องมือใน RV (tblInvoiceList.OrderNo -> Instrument.Invoice)
   ReceiptDate / IsCancelled อยู่ในกลุ่ม : กรอง ReceiptDate >= วันที่ IV แล้ววิวไม่ต้องแยกเลขของ RV ทุกใบ */
CREATE OR ALTER VIEW dbo.v_CL_TaxInvoiceRef
AS
WITH n AS (
    SELECT TOP (150) p = ROW_NUMBER() OVER (ORDER BY (SELECT NULL))
    FROM (VALUES (0),(0),(0),(0),(0),(0),(0),(0),(0),(0),(0),(0),(0),(0),(0)) a(x)
    CROSS JOIN (VALUES (0),(0),(0),(0),(0),(0),(0),(0),(0),(0)) b(x)
), byRef AS (
    SELECT ReceiptNo = LTRIM(RTRIM(r.InvoiceNo)), ReceiptDate = CAST(r.Date_out AS DATE),
           IsCancelled = CAST(ISNULL(r.DisableInv, 0) AS BIT),
           InvoiceNo = LEFT(s.Tail, PATINDEX(N'%[^A-Za-z0-9/-]%', s.Tail + N' ') - 1)
    FROM dbo.tblInvoice r
    JOIN n ON n.p <= LEN(r.RefNo) - 1
    CROSS APPLY (SELECT Tail = SUBSTRING(r.RefNo, n.p, 30)) s
    WHERE SUBSTRING(r.RefNo, n.p, 2) = N'IV'
      AND (n.p = 1 OR SUBSTRING(r.RefNo, n.p - 1, 1) LIKE N'[^A-Za-z0-9]')
), byItem AS (
    SELECT DISTINCT ReceiptNo = LTRIM(RTRIM(l.InvoiceNo)), ReceiptDate = CAST(r.Date_out AS DATE),
           IsCancelled = CAST(ISNULL(r.DisableInv, 0) AS BIT), InvoiceNo = LTRIM(RTRIM(i.Invoice))
    FROM dbo.tblInvoiceList l
    JOIN dbo.tblInvoice r ON r.InvoiceNo = l.InvoiceNo
    JOIN dbo.Instrument i ON i.OrderNo = l.OrderNo
    WHERE NULLIF(LTRIM(RTRIM(i.Invoice)), N'') IS NOT NULL
)
SELECT ReceiptNo, InvoiceNo, ReceiptDate, IsCancelled, Src = MIN(Src)          -- 'ITEM' < 'REF' : พบทั้งสองทางนับคู่เดียว
FROM (SELECT ReceiptNo, InvoiceNo, ReceiptDate, IsCancelled, Src = 'REF' FROM byRef WHERE LEN(InvoiceNo) > 2
      UNION ALL
      SELECT ReceiptNo, InvoiceNo, ReceiptDate, IsCancelled, 'ITEM' FROM byItem) x
GROUP BY ReceiptNo, InvoiceNo, ReceiptDate, IsCancelled;
GO

CREATE OR ALTER VIEW dbo.v_CL_Bill
AS
SELECT BillNo   = LTRIM(RTRIM(b.BillNo)),
       DocDate  = CAST(b.Date_out AS DATE),
       BillDate = CAST(b.Date_bill AS DATE),                        -- วันที่ไปวางบิล
       CustomerID = LTRIM(RTRIM(b.CustomerID)), c.CustomerName,
       BilledBy = NULLIF(LTRIM(RTRIM(b.BillPerson)), N''),
       RefNo    = NULLIF(LTRIM(RTRIM(b.RefNo)), N''),
       Total    = CAST(ISNULL(b.TotalPrice, 0) AS DECIMAL(18,2)),
       Discount = CAST(ISNULL(b.DiscountPrice, 0) AS DECIMAL(18,2)),
       VatPct   = b.Vat,
       Vat      = CAST(ISNULL(b.VatPrice, 0) AS DECIMAL(18,2)),
       Grand    = CAST(ISNULL(b.GrandTotalPrice, 0) AS DECIMAL(18,2)),
       Note     = CAST(b.Note AS NVARCHAR(4000))
FROM dbo.tblBill b
LEFT JOIN dbo.Customer c ON c.CustomerID = b.CustomerID;
GO

CREATE OR ALTER VIEW dbo.v_CL_BillLine
AS
SELECT BillNo = LTRIM(RTRIM(l.BillNo)), l.ItemNo, InvoiceNo = LTRIM(RTRIM(l.InvoiceNo)),
       InvoiceDate = CAST(l.InvoiceDate AS DATE), l.Description,
       Total = CAST(ISNULL(l.TotalPrice, 0) AS DECIMAL(18,2)), Grand = CAST(ISNULL(l.GrandTotalPrice, 0) AS DECIMAL(18,2)),
       WhtPct = l.WHTax
FROM dbo.tblBillList l;
GO

/* ใบลดหนี้ : Diff = ยอดที่ลดก่อน VAT (Ref. Total - Total ใหม่)  Grand = Diff + VAT  -- ตรวจสอบกับแผนกบัญชี */
CREATE OR ALTER VIEW dbo.v_CL_CreditNote
AS
SELECT CreditNo  = LTRIM(RTRIM(n.CreditNoteNo)),
       CreditDate = CAST(n.Date_out AS DATE),
       CustomerID = LTRIM(RTRIM(n.CustomerID)), c.CustomerName,
       Subject   = NULLIF(LTRIM(RTRIM(n.Subject)), N''),
       RefKind   = CASE WHEN n.RefDocTaxInv = 1 THEN 'RV' WHEN n.RefDocBill = 1 THEN 'BILL' WHEN n.RefDocInv = 1 THEN 'INV' END,
       RefNo     = NULLIF(LTRIM(RTRIM(n.RefDocNo)), N''),
       RefDate   = CAST(n.RefDate AS DATE),
       RefTotal  = CAST(ISNULL(n.TotalPriceRef, 0) AS DECIMAL(18,2)),
       NewTotal  = CAST(ISNULL(n.TotalPrice, 0) AS DECIMAL(18,2)),
       Diff      = CAST(ISNULL(n.DiffPrice, 0) AS DECIMAL(18,2)),
       VatPct    = n.Vat,
       Vat       = CAST(ISNULL(n.VatPrice, 0) AS DECIMAL(18,2)),
       Grand     = CAST(ISNULL(n.GrandTotalPrice, 0) AS DECIMAL(18,2)),
       ApprovedBy = ap.TechName,
       Note      = NULLIF(LTRIM(RTRIM(n.Notes)), N'')
FROM dbo.tblCreditNote n
LEFT JOIN dbo.Customer  c  ON c.CustomerID = n.CustomerID
LEFT JOIN dbo.Technical ap ON ap.TechId = n.ApprovBy;
GO

CREATE OR ALTER VIEW dbo.v_CL_CreditNoteLine
AS
SELECT CreditNo = LTRIM(RTRIM(i.CreditNoteNo)), i.ItemNo, i.Description, i.Unit, Qty = ISNULL(i.Qty, 0),
       PrevUnitPrice = CAST(ISNULL(i.PrevUprice, 0) AS DECIMAL(18,2)),
       UnitPrice = CAST(ISNULL(i.UPrice, 0) AS DECIMAL(18,2)), Amount = CAST(ISNULL(i.TPrice, 0) AS DECIMAL(18,2))
FROM dbo.tblCreditNoteItem i;
GO

/* ---------------------------------------------------------------------
   2) จ่าย : รหัสค่าใช้จ่าย / AP / PM / EI / EE / WH
   --------------------------------------------------------------------- */
CREATE OR ALTER VIEW dbo.v_CL_ExpCode
AS
SELECT ExpCode = LTRIM(RTRIM(e.ExpCode)), ExpName = LTRIM(RTRIM(e.ExpName)),
       SubCode = LTRIM(RTRIM(e.ExpSubCode)), SubName = s.ExpSubName,
       MainCode = s.ExpMainCode, MainName = m.ExpMainName
FROM dbo.tblExpData e
OUTER APPLY (SELECT TOP (1) x.ExpMainCode, x.ExpSubName FROM dbo.tblExpSubData x WHERE x.ExpSubCode = e.ExpSubCode) s
OUTER APPLY (SELECT TOP (1) y.ExpMainName FROM dbo.tblExpMainData y WHERE y.ExpMainCode = s.ExpMainCode) m;
GO

CREATE OR ALTER VIEW dbo.v_CL_PaymentVoucherLine
AS
SELECT PaymentNo = LTRIM(RTRIM(l.PaymentNo)), l.ItemNo,
       PONo = NULLIF(LTRIM(RTRIM(l.PoNo)), N''), InvNo = NULLIF(LTRIM(RTRIM(l.InvNo)), N''),
       InvDate = CAST(l.InvDate AS DATE), l.Description,
       Total = CAST(ISNULL(l.TotalPrice, 0) AS DECIMAL(18,2)),
       VatPct = l.Vat, Vat = CAST(ISNULL(l.VatPrice, 0) AS DECIMAL(18,2)),
       WhtPct = l.WHTax, Wht = CAST(ISNULL(l.WHPrice, 0) AS DECIMAL(18,2)),
       Grand = CAST(ISNULL(l.GrandTotalPrice, 0) AS DECIMAL(18,2))
FROM dbo.tblPaymentVList l;
GO

CREATE OR ALTER VIEW dbo.v_CL_PaymentVoucher
AS
SELECT PaymentNo  = LTRIM(RTRIM(p.PaymentNo)),
       PayDate    = CAST(p.Date_out AS DATE),
       SuppID     = LTRIM(RTRIM(p.SuppID)), s.SuppName,
       Subject    = NULLIF(LTRIM(RTRIM(p.Subject)), N''),          -- เช่น "58102 ค่าของขวัญของกำนัล-ลูกค้า"
       ExpCode    = NULLIF(LEFT(LTRIM(p.Subject), PATINDEX(N'%[^0-9]%', LTRIM(p.Subject) + N' ') - 1), N''),
       Total      = CAST(ISNULL(p.TotalPrice, 0) AS DECIMAL(18,2)),
       Grand      = CAST(ISNULL(p.GrandTotalPrice, 0) AS DECIMAL(18,2)),
       PayMethod  = CASE WHEN p.Transfers = 1 THEN 'TRANSFER' WHEN p.Cheque = 1 THEN 'CHEQUE'
                         WHEN p.Others = 1 THEN 'OTHER' WHEN p.Cash = 1 THEN 'CASH' END,
       PayOther   = NULLIF(LTRIM(RTRIM(p.OtherName)), N''),
       ChequeNo   = NULLIF(LTRIM(RTRIM(p.ChequeNo)), N''),          -- = Account No./Cheque No.
       ChequeDate = CAST(p.ChequeDate AS DATE),
       BankName   = NULLIF(LTRIM(RTRIM(p.BankName)), N''),
       BranchName = NULLIF(LTRIM(RTRIM(p.BranchName)), N''),
       PayTerm    = NULLIF(LTRIM(RTRIM(p.PaymentTerm)), N'')
FROM dbo.tblPaymentV p
LEFT JOIN dbo.tblSupplier s ON s.SuppID = p.SuppID;
GO

/* ตั้งหนี้เดิม : จ่ายแล้วเมื่อมี PM ของผู้ขายเดียวกันที่อ้างเลขใบกำกับผู้ขาย หรือ PO เดียวกัน */
CREATE OR ALTER VIEW dbo.v_CL_Payable
AS
SELECT APNo       = LTRIM(RTRIM(a.PayableID)),
       APDate     = CAST(a.Date_out AS DATE),
       SupInvoiceNo = NULLIF(LTRIM(RTRIM(a.TaxInvNo)), N''),
       SuppID     = LTRIM(RTRIM(a.SuppID)), s.SuppName,
       ExpCode    = NULLIF(LTRIM(RTRIM(a.ExpCode)), N''), e.ExpName,
       PONo       = NULLIF(LTRIM(RTRIM(a.PoNo)), N''),
       DueDate    = CAST(a.DueDate AS DATE),
       Total      = CAST(ISNULL(a.TotalPrice, 0) AS DECIMAL(18,2)),
       Discount   = CAST(ISNULL(a.DiscountPrice, 0) AS DECIMAL(18,2)),
       VatPct     = a.Vat,
       Vat        = CAST(ISNULL(a.VatPrice, 0) AS DECIMAL(18,2)),
       WhtPct     = a.WHTax,
       Wht        = CAST(ISNULL(a.WHPrice, 0) AS DECIMAL(18,2)),
       Grand      = CAST(ISNULL(a.GrandTotalPrice, 0) AS DECIMAL(18,2)),
       Remarks    = NULLIF(LTRIM(RTRIM(a.Remarks)), N''),
       pv.PaymentNo, PaidDate = pv.PayDate,
       IsPaid     = CAST(CASE WHEN pv.PaymentNo IS NULL THEN 0 ELSE 1 END AS BIT)
FROM dbo.tblPayable a
LEFT JOIN dbo.tblSupplier s ON s.SuppID = a.SuppID
LEFT JOIN dbo.v_CL_ExpCode e ON e.ExpCode = LTRIM(RTRIM(a.ExpCode))
OUTER APPLY (SELECT TOP (1) PaymentNo = LTRIM(RTRIM(p.PaymentNo)), PayDate = CAST(p.Date_out AS DATE)
             FROM dbo.tblPaymentVList l
             JOIN dbo.tblPaymentV p ON p.PaymentNo = l.PaymentNo
             WHERE p.SuppID = a.SuppID
               AND ((NULLIF(LTRIM(RTRIM(a.TaxInvNo)), N'') IS NOT NULL AND LTRIM(RTRIM(l.InvNo)) = LTRIM(RTRIM(a.TaxInvNo)))
                 OR (NULLIF(LTRIM(RTRIM(a.PoNo)), N'') IS NOT NULL AND LTRIM(RTRIM(l.PoNo)) = LTRIM(RTRIM(a.PoNo))))
             ORDER BY p.Date_out) pv;
GO

/* EI = มีใบกำกับภาษี (ผู้ขายในทะเบียน)  EE = ไม่มี VAT (ผู้รับเงินพิมพ์ชื่อเอง) */
CREATE OR ALTER VIEW dbo.v_CL_Expense
AS
SELECT Src = CAST('EI' AS CHAR(2)), ExpNo = LTRIM(RTRIM(x.IExpID)), ExpDate = CAST(x.Date_exp AS DATE),
       DocNo = NULLIF(LTRIM(RTRIM(x.DocumentNo)), N''),
       Payee = COALESCE(s.SuppName, x.SuppID), SuppID = NULLIF(LTRIM(RTRIM(x.SuppID)), N''),
       ExpCode = NULLIF(LTRIM(RTRIM(x.ExpCode)), N''), e.ExpName,
       Title = x.ListName,
       Net = CAST(ISNULL(x.TotalPrice, 0) AS DECIMAL(18,2)), VatPct = x.Vat,
       Vat = CAST(ISNULL(x.VatPrice, 0) AS DECIMAL(18,2)), Amount = CAST(ISNULL(x.GrandTotalPrice, 0) AS DECIMAL(18,2)),
       ByName = CAST(NULL AS NVARCHAR(50)), Remarks = NULLIF(LTRIM(RTRIM(x.Remarks)), N'')
FROM dbo.tblIExpenses x
LEFT JOIN dbo.tblSupplier s ON s.SuppID = x.SuppID
LEFT JOIN dbo.v_CL_ExpCode e ON e.ExpCode = LTRIM(RTRIM(x.ExpCode))
UNION ALL
SELECT 'EE', LTRIM(RTRIM(x.EExpID)), CAST(x.Date_exp AS DATE),
       NULLIF(LTRIM(RTRIM(x.DocumentNo)), N''),
       x.Company, NULL,
       NULLIF(LTRIM(RTRIM(x.ExpCode)), N''), e.ExpName,
       x.ListName,
       CAST(ISNULL(x.Prices, 0) AS DECIMAL(18,2)), 0,
       CAST(0 AS DECIMAL(18,2)), CAST(ISNULL(x.Prices, 0) AS DECIMAL(18,2)),
       NULLIF(LTRIM(RTRIM(x.ByName)), N''), NULLIF(LTRIM(RTRIM(x.Remarks)), N'')
FROM dbo.tblEExpenses x
LEFT JOIN dbo.v_CL_ExpCode e ON e.ExpCode = LTRIM(RTRIM(x.ExpCode));
GO

/* หนังสือรับรองหัก ณ ที่จ่าย (50 ทวิ) ที่บริษัทหักผู้อื่น
   FormNo / PayMode ใช้เลขข้อตามแบบ 50 ทวิ : (4) ภ.ง.ด.3 (7) ภ.ง.ด.53 ...  และ (1) หัก ณ ที่จ่าย (2) ออกให้ตลอดไป (3) ออกให้ครั้งเดียว (4) อื่น ๆ
   TaxNo ของบุคคลคือเลขบัตรประชาชน : ส่งออกนอกหน้าบัญชีต้องปิดบางส่วน */
CREATE OR ALTER VIEW dbo.v_CL_WHTax
AS
SELECT WHNo     = LTRIM(RTRIM(w.WHID)),
       WHDate   = CAST(w.Date_wh AS DATE),
       BookNo   = NULLIF(LTRIM(RTRIM(w.RunningNo)), N''),           -- ตรวจสอบ: ช่อง Book No. / Customer No. บนหน้าจอ
       DocNo    = NULLIF(LTRIM(RTRIM(COALESCE(NULLIF(w.DocNo, N''), w.DocumentNo))), N''),
       PayeeName = w.ListName,
       TaxNo    = NULLIF(LTRIM(RTRIM(w.TaxNo)), N''),
       IncomeType = NULLIF(LTRIM(RTRIM(w.VatType)), N''),          -- ค่าบริการ / ค่าเช่า ...
       FormNo   = w.VatTypeNo,
       FormName = CASE w.VatTypeNo WHEN 1 THEN N'ภ.ง.ด.1ก' WHEN 2 THEN N'ภ.ง.ด.1ก พิเศษ' WHEN 3 THEN N'ภ.ง.ด.2'
                                   WHEN 4 THEN N'ภ.ง.ด.3' WHEN 5 THEN N'ภ.ง.ด.2ก' WHEN 6 THEN N'ภ.ง.ด.3ก'
                                   WHEN 7 THEN N'ภ.ง.ด.53' END,
       PayMode  = w.PaymentType,
       Base     = CAST(ISNULL(w.TotalPrice, 0) AS DECIMAL(18,2)),
       Pct      = CAST(w.Vat AS DECIMAL(9,2)),
       Tax      = CAST(ISNULL(w.VatPrice, 0) AS DECIMAL(18,2))
FROM dbo.tblWHTax w;
GO

/* ---------------------------------------------------------------------
   3) สรุปให้หน้าการเงิน
   --------------------------------------------------------------------- */

/* ภาษีมูลค่าเพิ่มรายเดือน (ภ.พ.30)
   ภาษีขาย : RV ที่ไม่ยกเลิก ตามวันที่ RV (งานบริการ จุดภาษีคือวันรับเงิน) หักใบลดหนี้ที่อ้าง RV
             Biz แยกจาก Subject ของ RV  ตรวจสอบ: ค่าอบรมที่ไม่ได้ออก RV ในโปรแกรมเดิมไม่อยู่ในนี้
   ภาษีซื้อ : AP เดิม, EI เดิม, สมุดรายจ่ายที่อนุมัติแล้ว, ใบรับของจัดซื้อ (PO ที่มีใน AP เดิมแล้วไม่นับซ้ำ) */
CREATE OR ALTER VIEW dbo.v_Ac_VatMonth
AS
WITH x AS (
    SELECT Side = 'OUT', Src = 'RV', D = ReceiptDate, Base = Net, Vat,
           Biz = CASE WHEN Subject LIKE N'%Product%' THEN 'PRD' WHEN Subject LIKE N'%Train%' THEN 'TRN' ELSE 'CAL' END
    FROM dbo.v_CL_TaxInvoice WHERE IsCancelled = 0
    UNION ALL
    SELECT 'OUT', 'CN', CreditDate, -Diff, -Vat,
           CASE WHEN Subject LIKE N'%Product%' THEN 'PRD' WHEN Subject LIKE N'%Train%' THEN 'TRN' ELSE 'CAL' END
    FROM dbo.v_CL_CreditNote WHERE RefKind = 'RV'
    UNION ALL
    /* เอกสารที่ระบบนี้ออก (Account_SalesDocs.sql) : RVN ภาษีขาย, CTN ที่อ้าง RVN ลดภาษีขาย, APN ภาษีซื้อ */
    SELECT 'OUT', 'RVN', r.RvDate, r.Net, r.Vat,
           CASE WHEN i.Subject LIKE N'%Product%' THEN 'PRD' WHEN i.Subject LIKE N'%Train%' THEN 'TRN' ELSE 'CAL' END
    FROM dbo.Ac_Rv r JOIN dbo.Ac_Inv i ON i.InvId = r.InvId WHERE r.Status = 'O'
    UNION ALL
    SELECT 'OUT', 'CTN', CtDate, -Diff, -Vat,
           CASE WHEN Subject LIKE N'%Product%' THEN 'PRD' WHEN Subject LIKE N'%Train%' THEN 'TRN' ELSE 'CAL' END
    FROM dbo.Ac_Ct WHERE Status = 'O' AND RefKind = 'RV'
    UNION ALL
    SELECT 'IN', 'APN', ApDate, Net, Vat, NULL FROM dbo.Ac_Ap WHERE Status = 'O' AND Vat <> 0
    UNION ALL
    SELECT 'IN', 'AP', APDate, Total - Discount, Vat, NULL FROM dbo.v_CL_Payable WHERE Vat <> 0
    UNION ALL
    SELECT 'IN', 'EI', ExpDate, Net, Vat, NULL FROM dbo.v_CL_Expense WHERE Src = 'EI' AND Vat <> 0
    UNION ALL
    /* สมุดรายจ่าย : Amount คือเงินที่จ่ายจริง (รวมภาษีซื้อ) */
    SELECT 'IN', 'EXP', ExpenseDate, Amount - VatAmt, VatAmt, NULL FROM dbo.Ac_Expense WHERE IsActive = 1 AND Status = 'A' AND VatAmt <> 0
    UNION ALL
    SELECT 'IN', 'PO', r.ReceiptDate, r.GoodsThb, r.VatAmt, NULL
    FROM dbo.Pd_PoReceipt r
    WHERE r.Status = 'OK' AND r.VatAmt <> 0
      AND NOT EXISTS (SELECT 1 FROM dbo.tblPayable a WHERE LTRIM(RTRIM(a.PoNo)) = r.VendorPONo)
)
SELECT Month = CONVERT(CHAR(7), D, 23), Side, Src, Biz, n = COUNT(*),
       Base = CAST(SUM(Base) AS DECIMAL(18,2)), Vat = CAST(SUM(Vat) AS DECIMAL(18,2))
FROM x
WHERE D IS NOT NULL
GROUP BY CONVERT(CHAR(7), D, 23), Side, Src, Biz;
GO

CREATE OR ALTER VIEW dbo.v_Ac_WhtMonth
AS
SELECT Month = CONVERT(CHAR(7), WHDate, 23), FormNo, FormName, n = COUNT(*),
       Base = CAST(SUM(Base) AS DECIMAL(18,2)), Tax = CAST(SUM(Tax) AS DECIMAL(18,2))
FROM dbo.v_CL_WHTax
WHERE WHDate IS NOT NULL
GROUP BY CONVERT(CHAR(7), WHDate, 23), FormNo, FormName;
GO

/* เจ้าหนี้ทุกแหล่ง (คอลัมน์ชุดเดียวกับ v_Pd_Payable + Src)  Amount = ยอดที่ต้องจ่าย (Net + VAT - หัก ณ ที่จ่าย)
   AP เดิมที่ PO อยู่ในจัดซื้อระบบใหม่แล้วไม่นับซ้ำ  ReceiptId ของ AP เดิมเป็น NULL (บันทึกจ่ายจากหน้านี้ไม่ได้ ไปจ่ายในโปรแกรมเดิม) */
CREATE OR ALTER VIEW dbo.v_Ac_PayableAll
AS
SELECT Src = CAST('PO' AS VARCHAR(10)), ReceiptId, VendorPONo = CONVERT(NVARCHAR(20), VendorPONo),
       SupplierCode = CONVERT(NVARCHAR(15), SupplierCode), SupplierName = CONVERT(NVARCHAR(200), SupplierName),
       PaymentDays, ReceiptDate, DocNo = CONVERT(NVARCHAR(30), DocNo), SupInvoiceNo = CONVERT(NVARCHAR(30), SupInvoiceNo),
       Kind = CONVERT(VARCHAR(10), Kind), Amount, ImportCost, DueDate, PaidDate,
       PayRef = CONVERT(NVARCHAR(60), PayRef), PaidBy = CONVERT(NVARCHAR(100), PaidBy),
       ExpCode = CAST(NULL AS NVARCHAR(15)), IsPaid, IsOver, DaysOver
FROM dbo.v_Pd_Payable
UNION ALL
SELECT 'CALLAB', NULL, a.PONo, a.SuppID, a.SuppName, NULL, a.APDate, a.APNo, a.SupInvoiceNo,
       'AP', a.Grand, CAST(0 AS DECIMAL(14,2)), a.DueDate, a.PaidDate, a.PaymentNo, NULL, a.ExpCode,
       IsPaid = CAST(a.IsPaid AS INT),
       IsOver = CASE WHEN a.IsPaid = 0 AND a.DueDate < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END,
       DaysOver = CASE WHEN a.IsPaid = 0 AND a.DueDate < CAST(GETDATE() AS DATE) THEN DATEDIFF(DAY, a.DueDate, CAST(GETDATE() AS DATE)) ELSE 0 END
FROM dbo.v_CL_Payable a
WHERE NOT EXISTS (SELECT 1 FROM dbo.Pd_PurchaseOrder h WHERE a.PONo IS NOT NULL AND h.VendorPONo = a.PONo)
UNION ALL
/* ตั้งหนี้ที่ระบบนี้ออก (APN) จ่ายด้วยใบสำคัญจ่าย PMN */
SELECT 'BOOK', NULL, a.PONo, NULL, a.SupplierName, NULL, a.ApDate, a.ApNo, a.SupInvoiceNo,
       'AP', a.Grand, CAST(0 AS DECIMAL(14,2)), a.DueDate, p.PayDate, p.PmNo, NULL, a.ExpCode,
       IsPaid = CAST(a.Paid AS INT),
       IsOver = CASE WHEN a.Paid = 0 AND a.DueDate < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END,
       DaysOver = CASE WHEN a.Paid = 0 AND a.DueDate < CAST(GETDATE() AS DATE) THEN DATEDIFF(DAY, a.DueDate, CAST(GETDATE() AS DATE)) ELSE 0 END
FROM dbo.Ac_Ap a
LEFT JOIN dbo.Ac_Pm p ON p.PmId = a.PmId AND p.Status = 'O'
WHERE a.Status = 'O';
GO

/* เงินออกจริงรายรายการ : กระแสเงินสด งบ และรายงานรายจ่ายอ่านจากที่นี่
   ตรวจสอบกับแผนกบัญชี: EI / EE ไม่ได้จ่ายผ่าน PM ซ้ำ (ถ้าซ้ำ ให้ตัด EI / EE ออกที่วิวนี้จุดเดียว) */
CREATE OR ALTER VIEW dbo.v_Ac_CashOut
AS
SELECT Src = CAST('EXP' AS VARCHAR(6)), Ref = CONVERT(NVARCHAR(30), ExpenseId), PaidDate = ExpenseDate,
       Payee = CONVERT(NVARCHAR(200), Payee), Title = CONVERT(NVARCHAR(250), Title),
       ExpCode = CAST(NULL AS NVARCHAR(15)), Category = CONVERT(NVARCHAR(250), Category), Amount = CAST(Amount AS DECIMAL(18,2))
FROM dbo.Ac_Expense WHERE IsActive = 1 AND Status = 'A'
UNION ALL
SELECT 'PO', CONVERT(NVARCHAR(30), r.VendorPONo), r.PaidDate, s.SupplierName, CONVERT(NVARCHAR(250), N'จ่ายผู้ขาย ' + r.VendorPONo),
       NULL, N'จัดซื้อ', CAST(r.GoodsThb + ISNULL(r.VatAmt, 0) - ISNULL(r.WhtAmt, 0) AS DECIMAL(18,2))
FROM dbo.Pd_PoReceipt r
JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = r.VendorPONo
JOIN dbo.Pd_Supplier s ON s.SupplierCode = h.SupplierCode
WHERE r.PaidDate IS NOT NULL AND r.Status = 'OK'
UNION ALL
SELECT 'POCHG', CONVERT(NVARCHAR(30), c.ChargeId), c.PaidDate, CONVERT(NVARCHAR(200), c.Payee), CONVERT(NVARCHAR(250), c.Kind),
       NULL, N'จัดซื้อ', CAST(c.Amount AS DECIMAL(18,2))
FROM dbo.Pd_PoCharge c WHERE c.PaidDate IS NOT NULL
UNION ALL
SELECT 'PM', p.PaymentNo, p.PayDate, p.SuppName, p.Subject, p.ExpCode, e.ExpName, p.Grand
FROM dbo.v_CL_PaymentVoucher p
LEFT JOIN dbo.v_CL_ExpCode e ON e.ExpCode = p.ExpCode
WHERE NOT EXISTS (SELECT 1 FROM dbo.tblPaymentVList l JOIN dbo.Pd_PurchaseOrder h ON h.VendorPONo = LTRIM(RTRIM(l.PoNo))
                  WHERE l.PaymentNo = p.PaymentNo)
UNION ALL
SELECT Src, ExpNo, ExpDate, Payee, Title, ExpCode, ExpName, Amount FROM dbo.v_CL_Expense
UNION ALL
/* ใบสำคัญจ่ายที่ระบบนี้ออก (PMN) */
SELECT 'PMN', p.PmNo, p.PayDate, p.SupplierName, CONVERT(NVARCHAR(250), COALESCE(p.Note, N'จ่ายเจ้าหนี้ ' + p.PmNo)), NULL, N'เจ้าหนี้', p.Grand
FROM dbo.Ac_Pm p WHERE p.Status = 'O';
GO

/* ---------------------------------------------------------------------
   4) ทับ v_Ac_OpenInvoice ของ Finance_Books.sql
      สอบเทียบ (CAL) : ยอด = Net ของหัว IV จริง (ไม่ใช่ผลรวมราคาต่อเครื่อง) หักใบลดหนี้ที่อ้าง IV
                       ถ้า IV รับเงินไปบางเครื่องแล้ว คิดตามสัดส่วนราคาเครื่องที่ยังไม่มี RV
                       ไม่มีหัว IV (ข้อมูลเก่า / ฐานทดสอบ) ใช้ผลรวมราคาต่อเครื่องเหมือนเดิม  AmountSrc บอกว่ามาจากไหน
      ครบกำหนด : DueDate ในใบ IV ถ้ามี ไม่งั้นวันที่ใบ + เครดิตเทอมเหมือนเดิม
      ยอดทุก Biz ยังเป็นยอดก่อน VAT เหมือนเดิม (วงเงินเครดิต KPI และการรับเงินบางส่วนใช้ฐานนี้)
   --------------------------------------------------------------------- */
CREATE OR ALTER VIEW dbo.v_Ac_OpenInvoice
AS
WITH cfg AS (
    SELECT PayDays = ISNULL((SELECT TOP (1) PayFollowDays FROM dbo.St_Setting), 30),
           Today = CAST(GETDATE() AS DATE)
), cash AS (
    SELECT InvoiceNo, Biz, Settle = SUM(Amount + Discount)
    FROM dbo.Ac_CashIn
    WHERE IsActive = 1
    GROUP BY InvoiceNo, Biz
), cn AS (
    SELECT RefNo, Diff = SUM(Diff) FROM dbo.v_CL_CreditNote WHERE RefKind = 'INV' AND RefNo IS NOT NULL GROUP BY RefNo
), cal AS (
    SELECT t.InvoiceNo, InvoiceDate = MIN(t.InvoiceDate),
           CustomerID = MIN(t.CustomerID), CustomerName = MIN(t.CustomerName), SaleName = MIN(t.ControlBy),
           Items = SUM(CASE WHEN t.TaxInvoiceNo IS NULL THEN 1 ELSE 0 END),
           OpenSum = SUM(CASE WHEN t.TaxInvoiceNo IS NULL THEN ISNULL(t.UnitPrice, 0) ELSE 0 END),
           AllSum = SUM(ISNULL(t.UnitPrice, 0))
    FROM dbo.St_ItemTrack t
    WHERE NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM dbo.St_WriteOff w WHERE w.InvoiceNo = t.InvoiceNo AND w.Status = 'A')
    GROUP BY t.InvoiceNo
    HAVING SUM(CASE WHEN t.TaxInvoiceNo IS NULL THEN 1 ELSE 0 END) > 0
), iv AS (
    SELECT InvoiceNo = cal.InvoiceNo, Biz = CONVERT(CHAR(3), 'CAL'), cal.InvoiceDate,
           cal.CustomerID, cal.CustomerName, cal.SaleName, cal.Items,
           Amount = CASE WHEN h.InvoiceNo IS NULL THEN cal.OpenSum
                         WHEN cal.AllSum > 0 THEN h.Net * cal.OpenSum / cal.AllSum
                         ELSE h.Net END - ISNULL(cn.Diff, 0),
           InvoiceNet = COALESCE(h.Net, cal.AllSum), DueDate = h.DueDate,
           AmountSrc = CONVERT(VARCHAR(4), CASE WHEN h.InvoiceNo IS NULL THEN 'ITEM' ELSE 'IV' END)
    FROM cal
    OUTER APPLY (SELECT TOP (1) v.InvoiceNo, v.Net, v.DueDate FROM dbo.v_CL_Invoice v WHERE v.InvoiceNo = cal.InvoiceNo) h
    LEFT JOIN cn ON cn.RefNo = cal.InvoiceNo
    UNION ALL
    SELECT CONVERT(NVARCHAR(30), s.InvoiceNo), 'PRD', MIN(s.InvoiceDate),
           CONVERT(NVARCHAR(20), MIN(s.CustomerId)), MIN(COALESCE(p.AccountName, s.CustomerId)), MIN(s.SaleName),
           COUNT(*), SUM(s.Qty * s.UnitPrice), SUM(s.Qty * s.UnitPrice), NULL, 'LINE'
    FROM dbo.Pd_SaleLine s
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = s.CustomerId
    WHERE NOT EXISTS (SELECT 1 FROM dbo.St_ItemTrack t WHERE t.InvoiceNo = s.InvoiceNo)
      AND NOT EXISTS (SELECT 1 FROM dbo.St_WriteOff w WHERE w.InvoiceNo = s.InvoiceNo AND w.Status = 'A')
    GROUP BY s.InvoiceNo
    UNION ALL
    SELECT k.InvoiceNo, 'TRN', MIN(COALESCE(g.InvoiceDate, c.EndDate, c.StartDate)),
           CONVERT(NVARCHAR(20), MIN(g.CustomerId)), MIN(COALESCE(p.AccountName, g.CustomerId)), MIN(g.ReferSaleName),
           COUNT(*), SUM(ISNULL(g.Amount, 0)), SUM(ISNULL(g.Amount, 0)), NULL, 'TRN'
    FROM dbo.Tr_Registration g
    JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = g.CustomerId
    CROSS APPLY (SELECT InvoiceNo = CONVERT(NVARCHAR(30), COALESCE(NULLIF(LTRIM(RTRIM(g.InvoiceNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), g.RegId)))) k
    WHERE g.PayStatus = 'INV' AND c.Status <> 'CANCEL'
      AND NOT EXISTS (SELECT 1 FROM dbo.St_WriteOff w WHERE w.InvoiceNo = k.InvoiceNo AND w.Status = 'A')
    GROUP BY k.InvoiceNo
    UNION ALL
    /* ใบแจ้งหนี้ที่ระบบนี้ออก (Account_SalesDocs.sql) : ออกแล้ว ยังไม่มีใบกำกับ/ใบเสร็จ  ยอดก่อน VAT หักใบลดหนี้ที่ไม่ยกเลิก */
    SELECT CONVERT(NVARCHAR(30), i.InvNo), 'OTH', i.InvDate, CONVERT(NVARCHAR(20), i.CustomerNo), i.CustomerName, CAST(NULL AS NVARCHAR(100)),
           (SELECT COUNT(*) FROM dbo.Ac_InvLine l WHERE l.InvId = i.InvId),
           i.Net - ISNULL((SELECT SUM(c.Diff) FROM dbo.Ac_Ct c WHERE c.Status = 'O' AND c.RefKind = 'INV' AND c.RefId = i.InvId), 0),
           i.Net, i.DueDate, 'BOOK'
    FROM dbo.Ac_Inv i
    WHERE i.Status = 'O' AND i.Paid = 0
      AND NOT EXISTS (SELECT 1 FROM dbo.St_WriteOff w WHERE w.InvoiceNo = i.InvNo AND w.Status = 'A')
)
SELECT iv.InvoiceNo, iv.Biz, iv.InvoiceDate,
       CustomerID = CONVERT(NVARCHAR(20), COALESCE(sc.DebtorNo, iv.CustomerID)), iv.CustomerName, OrigCustomerID = iv.CustomerID,
       SaleName = COALESCE(NULLIF(LTRIM(RTRIM(iv.SaleName)), N''), sp.SaleName), OwnerSale = sp.SaleName,
       iv.Items, Amount = CAST(iv.Amount - ISNULL(cash.Settle, 0) AS DECIMAL(18,2)),
       CreditDays = p.CreditDays, CreditLimit = p.CreditLimit,
       Due = d.Due,
       DaysOver = DATEDIFF(DAY, d.Due, cfg.Today),
       IsOver = CASE WHEN d.Due < cfg.Today THEN 1 ELSE 0 END,
       Contacts = ISNULL(n.Contacts, 0),
       LastContact = c.ContactDate, LastChannel = c.Channel, LastResult = c.Result, LastNote = c.Note, LastBy = c.CreatedBy,
       PromiseDate = c.PromiseDate, PromiseAmt = c.PromiseAmt,
       ExpectDate = COALESCE(c.PromiseDate, d.Due),
       InvoiceNet = CAST(iv.InvoiceNet AS DECIMAL(18,2)), iv.AmountSrc,
       DueSrc = CONVERT(VARCHAR(4), CASE WHEN iv.DueDate IS NOT NULL THEN 'IV' ELSE 'TERM' END)
FROM iv
CROSS JOIN cfg
LEFT JOIN cash ON cash.InvoiceNo = iv.InvoiceNo AND cash.Biz = iv.Biz
LEFT JOIN dbo.Cus_Succession sc ON sc.FromNo = iv.CustomerID AND sc.DebtMode = 'TRANSFER'
LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = COALESCE(sc.DebtorNo, iv.CustomerID)
LEFT JOIN dbo.Kpi_SalesPerson sp ON sp.SaleID = p.SaleID
CROSS APPLY (SELECT Due = COALESCE(iv.DueDate, DATEADD(DAY, ISNULL(p.CreditDays, cfg.PayDays), iv.InvoiceDate))) d
OUTER APPLY (SELECT TOP (1) l.ContactDate, l.Channel, l.Result, l.Note, l.CreatedBy, l.PromiseDate, l.PromiseAmt
             FROM dbo.Ac_CollectLog l WHERE l.InvoiceNo = iv.InvoiceNo
             ORDER BY l.ContactDate DESC, l.LogID DESC) c
OUTER APPLY (SELECT Contacts = COUNT(*) FROM dbo.Ac_CollectLog l WHERE l.InvoiceNo = iv.InvoiceNo) n
WHERE iv.Amount - ISNULL(cash.Settle, 0) > 0.009;
GO

/* ทับ sp_Ac_ArAsOf ของ Finance_Collect.sql : ลูกหนี้ ณ วันที่ ใช้นิยามเดียวกับ v_Ac_OpenInvoice ข้างบน
   สอบเทียบ = Net ของหัว IV ตามสัดส่วนเครื่องที่ยังไม่มี RV ณ วันนั้น หักใบลดหนี้ที่ออกถึงวันนั้น  ครบกำหนด = Due Date ในใบ ถ้ามี */
CREATE OR ALTER PROCEDURE dbo.sp_Ac_ArAsOf
    @At DATE
AS
BEGIN
    SET NOCOUNT ON;
    IF @At IS NULL THROW 50620, N'ระบุวันที่', 1;
    DECLARE @Today DATE = CAST(GETDATE() AS DATE);
    DECLARE @PayDays INT = ISNULL((SELECT TOP (1) PayFollowDays FROM dbo.St_Setting), 30);
    ;WITH item AS (
        SELECT t.InvoiceNo, t.InvoiceDate, t.CustomerID, Price = ISNULL(t.UnitPrice, 0),
               IsOpen = CASE WHEN (@At >= @Today AND NULLIF(LTRIM(RTRIM(t.TaxInvoiceNo)), N'') IS NULL)
                               OR (@At < @Today AND (t.InvoiceDate IS NULL OR t.InvoiceDate <= @At)
                                   AND (NULLIF(LTRIM(RTRIM(t.TaxInvoiceNo)), N'') IS NULL OR t.TaxInvoiceDate > @At))
                             THEN 1 ELSE 0 END
        FROM dbo.St_ItemTrack t
        WHERE NULLIF(LTRIM(RTRIM(t.InvoiceNo)), N'') IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM dbo.St_WriteOff w WHERE w.InvoiceNo = t.InvoiceNo AND w.Status = 'A'
                          AND (@At >= @Today OR CAST(w.ApprovedAt AS DATE) <= @At))
    ), calSum AS (
        SELECT InvoiceNo, InvoiceDate = MIN(CASE WHEN IsOpen = 1 THEN InvoiceDate END), CustomerID = MIN(CustomerID),
               OpenSum = SUM(CASE WHEN IsOpen = 1 THEN Price ELSE 0 END), AllSum = SUM(Price)
        FROM item GROUP BY InvoiceNo HAVING SUM(IsOpen) > 0
    ), cal AS (
        SELECT c.InvoiceNo, c.InvoiceDate, c.CustomerID,
               Amount = CASE WHEN h.InvoiceNo IS NULL THEN c.OpenSum
                             WHEN c.AllSum > 0 THEN h.Net * c.OpenSum / c.AllSum
                             ELSE h.Net END
                        - ISNULL((SELECT SUM(n.Diff) FROM dbo.v_CL_CreditNote n
                                  WHERE n.RefKind = 'INV' AND n.RefNo = c.InvoiceNo AND (@At >= @Today OR n.CreditDate <= @At)), 0),
               Due = h.DueDate
        FROM calSum c
        OUTER APPLY (SELECT TOP (1) v.InvoiceNo, v.Net, v.DueDate FROM dbo.v_CL_Invoice v WHERE v.InvoiceNo = c.InvoiceNo) h
    ), prd AS (
        SELECT InvoiceNo = CONVERT(NVARCHAR(30), s.InvoiceNo), InvoiceDate = MIN(s.InvoiceDate),
               CustomerID = CONVERT(NVARCHAR(20), MIN(s.CustomerId)), Amount = SUM(s.Qty * s.UnitPrice)
        FROM dbo.Pd_SaleLine s
        WHERE NOT EXISTS (SELECT 1 FROM dbo.St_ItemTrack t WHERE t.InvoiceNo = s.InvoiceNo)
          AND (@At >= @Today OR s.InvoiceDate IS NULL OR s.InvoiceDate <= @At)
          AND NOT EXISTS (SELECT 1 FROM dbo.St_WriteOff w WHERE w.InvoiceNo = s.InvoiceNo AND w.Status = 'A'
                          AND (@At >= @Today OR CAST(w.ApprovedAt AS DATE) <= @At))
        GROUP BY s.InvoiceNo
    ), trn AS (
        SELECT k.InvoiceNo, InvoiceDate = MIN(COALESCE(g.InvoiceDate, c.EndDate, c.StartDate)),
               CustomerID = CONVERT(NVARCHAR(20), MIN(g.CustomerId)), Amount = SUM(ISNULL(g.Amount, 0))
        FROM dbo.Tr_Registration g
        JOIN dbo.Tr_Class c ON c.ClassNo = g.ClassNo
        CROSS APPLY (SELECT InvoiceNo = CONVERT(NVARCHAR(30), COALESCE(NULLIF(LTRIM(RTRIM(g.InvoiceNo)), ''), 'TRN-' + CONVERT(VARCHAR(12), g.RegId)))) k
        WHERE c.Status <> 'CANCEL'
          AND (
            (@At >= @Today AND g.PayStatus = 'INV')
            OR (@At < @Today AND COALESCE(g.InvoiceDate, c.EndDate, c.StartDate) <= @At
                AND (g.PayStatus = 'INV' OR (g.PayStatus = 'PAID' AND g.PaidDate > @At)))
          )
          AND NOT EXISTS (SELECT 1 FROM dbo.St_WriteOff w WHERE w.InvoiceNo = k.InvoiceNo AND w.Status = 'A'
                          AND (@At >= @Today OR CAST(w.ApprovedAt AS DATE) <= @At))
        GROUP BY k.InvoiceNo
    ), bk AS (
        /* ใบแจ้งหนี้ที่ระบบนี้ออก : ค้าง ณ วันที่ = ออกแล้วถึงวันนั้น และยังไม่มีใบกำกับที่ออกถึงวันนั้น (ใช้กติกาเดียวกับ v_Ac_OpenInvoice เมื่อเป็นวันนี้) */
        SELECT InvoiceNo = CONVERT(NVARCHAR(30), i.InvNo), i.InvDate, CustomerID = CONVERT(NVARCHAR(20), i.CustomerNo),
               Amount = i.Net - ISNULL((SELECT SUM(c.Diff) FROM dbo.Ac_Ct c WHERE c.Status = 'O' AND c.RefKind = 'INV' AND c.RefId = i.InvId
                                        AND (@At >= @Today OR c.CtDate <= @At)), 0),
               Due = i.DueDate
        FROM dbo.Ac_Inv i
        WHERE i.Status = 'O'
          AND ((@At >= @Today AND i.Paid = 0)
            OR (@At < @Today AND i.InvDate <= @At
                AND NOT EXISTS (SELECT 1 FROM dbo.Ac_Rv r WHERE r.InvId = i.InvId AND r.Status = 'O' AND r.RvDate <= @At)))
          AND NOT EXISTS (SELECT 1 FROM dbo.St_WriteOff w WHERE w.InvoiceNo = i.InvNo AND w.Status = 'A'
                          AND (@At >= @Today OR CAST(w.ApprovedAt AS DATE) <= @At))
    ), iv AS (
        SELECT InvoiceNo, InvoiceDate, CustomerID, Amount, Due FROM cal
        UNION ALL SELECT InvoiceNo, InvoiceDate, CustomerID, Amount, CAST(NULL AS DATE) FROM prd
        UNION ALL SELECT InvoiceNo, InvoiceDate, CustomerID, Amount, CAST(NULL AS DATE) FROM trn
        UNION ALL SELECT InvoiceNo, InvDate, CustomerID, Amount, Due FROM bk WHERE Amount > 0.009
    )
    SELECT OpenN = COUNT(*),
           OpenAmt = CAST(ISNULL(SUM(iv.Amount), 0) AS DECIMAL(18, 2)),
           OverN = ISNULL(SUM(CASE WHEN d.Due < @At THEN 1 ELSE 0 END), 0),
           OverAmt = CAST(ISNULL(SUM(CASE WHEN d.Due < @At THEN iv.Amount ELSE 0 END), 0) AS DECIMAL(18, 2))
    FROM iv
    LEFT JOIN dbo.Cus_Succession sc ON sc.FromNo = iv.CustomerID AND sc.DebtMode = 'TRANSFER'
    LEFT JOIN dbo.Cus_Party p ON p.CustomerNo = COALESCE(sc.DebtorNo, iv.CustomerID)
    CROSS APPLY (SELECT Due = COALESCE(iv.Due, DATEADD(DAY, ISNULL(p.CreditDays, @PayDays), iv.InvoiceDate))) d
    WHERE iv.Amount > 0.009;
END;
GO

/* ---------------------------------------------------------------------
   5) ตรวจข้อมูลจริงก่อนใช้งาน (รันทีละชุดแล้วดูผล) — ยืนยันจุด "ตรวจสอบ" ข้างบน
   --------------------------------------------------------------------- */
/*
-- เลขเอกสารใน tblDelivery มีอะไรบ้าง (IV ทั้งหมด หรือมีใบส่งของ DO ปน)
SELECT Prefix = LEFT(IssueNo, 2), n = COUNT(*) FROM dbo.tblDelivery GROUP BY LEFT(IssueNo, 2);

-- สูตรยอด : ควรเป็น 0 แถว (ถ้ามีมาก แปลว่า Total หักส่วนลดแล้ว ให้แก้ Net ใน v_CL_Invoice / v_CL_TaxInvoice)
SELECT TOP 50 InvoiceNo, Total, Discount, Vat, Grand FROM dbo.v_CL_Invoice WHERE ABS(Net + Vat - Grand) > 1;
SELECT TOP 50 ReceiptNo, Total, Discount, Vat, Wht, Grand FROM dbo.v_CL_TaxInvoice WHERE IsCancelled = 0 AND ABS(Net + Vat - Wht - Grand) > 1;
SELECT TOP 50 APNo, Total, Discount, Vat, Wht, Grand FROM dbo.v_CL_Payable WHERE ABS(Total - Discount + Vat - Wht - Grand) > 1;

-- RV ที่หา IV ไม่เจอ / IV ที่มีมากกว่า 1 RV
SELECT TOP 50 r.ReceiptNo, r.RefNo FROM dbo.v_CL_TaxInvoice r WHERE r.IsCancelled = 0 AND NOT EXISTS (SELECT 1 FROM dbo.v_CL_TaxInvoiceRef x WHERE x.ReceiptNo = r.ReceiptNo);
SELECT TOP 50 InvoiceNo, n = COUNT(DISTINCT ReceiptNo) FROM dbo.v_CL_TaxInvoiceRef GROUP BY InvoiceNo HAVING COUNT(DISTINCT ReceiptNo) > 1;

-- ยอด IV จริง เทียบผลรวมราคาต่อเครื่อง (ส่วนต่างที่ระบบใหม่เคยแสดงผิด)
SELECT TOP 50 v.InvoiceNo, v.Net, ItemSum = SUM(t.UnitPrice), Diff = v.Net - SUM(t.UnitPrice)
FROM dbo.v_CL_Invoice v JOIN dbo.St_ItemTrack t ON t.InvoiceNo = v.InvoiceNo
GROUP BY v.InvoiceNo, v.Net HAVING ABS(v.Net - SUM(t.UnitPrice)) > 1 ORDER BY ABS(v.Net - SUM(t.UnitPrice)) DESC;

-- ช่อง PayMoney ของ IV/RV ตรงกับการมี RV ไหม
SELECT IvPaid = v.IsPaid, HasRV = CASE WHEN EXISTS (SELECT 1 FROM dbo.v_CL_TaxInvoiceRef x WHERE x.InvoiceNo = v.InvoiceNo) THEN 1 ELSE 0 END, n = COUNT(*)
FROM dbo.v_CL_Invoice v GROUP BY v.IsPaid, CASE WHEN EXISTS (SELECT 1 FROM dbo.v_CL_TaxInvoiceRef x WHERE x.InvoiceNo = v.InvoiceNo) THEN 1 ELSE 0 END;

-- ใบลดหนี้ : Diff / Grand / ชนิดเอกสารอ้างอิง
SELECT * FROM dbo.v_CL_CreditNote ORDER BY CreditDate DESC;

-- แบบ ภ.ง.ด. ที่ใช้จริง และช่องเลขที่
SELECT FormNo, FormName, PayMode, n = COUNT(*) FROM dbo.v_CL_WHTax GROUP BY FormNo, FormName, PayMode;
SELECT TOP 20 WHID, DocumentNo, RunningNo, DocNo FROM dbo.tblWHTax ORDER BY Date_wh DESC;

-- PM ที่จ่าย EI / EE ซ้ำ (ถ้ามี ต้องตัดออกจาก v_Ac_CashOut)
SELECT TOP 50 p.PaymentNo, l.InvNo, e.Src, e.ExpNo, e.DocNo
FROM dbo.v_CL_PaymentVoucherLine l JOIN dbo.v_CL_PaymentVoucher p ON p.PaymentNo = l.PaymentNo
JOIN dbo.v_CL_Expense e ON e.DocNo = l.InvNo;
*/
