/* =====================================================================
   Sample_Account_Data.sql : เอกสารบัญชีตัวอย่างในตาราง CalLAB เดิม (ฐานทดสอบเท่านั้น)
   Install_TestDB.ps1 รันต่อจาก Sample_CalLAB_Data.sql  รันซ้ำได้ (ลบของตัวอย่างชุดนี้ก่อนแล้วสร้างใหม่)
   ข้อมูลผูกกับตัวอย่างเดิม :
     IV  หัวใบจาก Instrument.Invoice (ยอด = ราคาเครื่อง  ทุกใบที่ 7 มีส่วนลดท้ายใบ 5%)  ใบที่มี RV แล้วติ๊กจ่ายเงินแล้ว
     BL  วางบิลรวม IV ตามลูกค้า + เดือน (IV ที่จ่ายแล้ว หรือทุกใบที่ 3)
     CT  ลดหนี้ 3 ใบ : อ้าง IV ที่ยังค้าง (ลด 10%), อ้าง RV, อ้าง IV ยอดไม่เปลี่ยน (Grand 0)
     AP / PM / EI / EE / WH  วันที่ย้อนจากวันนี้ ผู้ขาย SP001-SP003
   ===================================================================== */
SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRAN;

DELETE dbo.tblDeliveryItem WHERE IssueNo LIKE N'IV%';
DELETE dbo.tblDelivery     WHERE IssueNo LIKE N'IV%';
DELETE dbo.tblBillList;  DELETE dbo.tblBill;
DELETE dbo.tblCreditNoteItem;  DELETE dbo.tblCreditNote;
DELETE dbo.tblPaymentVList;  DELETE dbo.tblPaymentV;
DELETE dbo.tblPayable;  DELETE dbo.tblIExpenses;  DELETE dbo.tblEExpenses;  DELETE dbo.tblWHTax;
DELETE dbo.tblExpData;  DELETE dbo.tblExpSubData;  DELETE dbo.tblExpMainData;

DECLARE @today DATE = CAST(GETDATE() AS DATE);
DECLARE @yy NCHAR(2) = RIGHT(CONVERT(NCHAR(4), YEAR(@today)), 2);

/* ---------- IV ---------- */
;WITH g AS (
    SELECT InvoiceNo = LTRIM(RTRIM(i.Invoice)),
           D = MIN(TRY_CONVERT(DATE, i.InvoiceDate, 103)),
           CustomerID = MIN(i.CustomerID), QN = MIN(NULLIF(i.QuotationNo, N'')), RecvNo = MIN(i.ReceiveNo), PO = MIN(NULLIF(i.PoNo, N'')),
           Total = ROUND(SUM(ISNULL(i.CalCost, 0)), 2),
           Paid = MAX(CASE WHEN l.OrderNo IS NULL THEN 0 ELSE 1 END)
    FROM dbo.Instrument i
    LEFT JOIN dbo.tblInvoiceList l ON l.OrderNo = i.OrderNo
    WHERE LTRIM(RTRIM(i.Invoice)) LIKE N'IV%'
    GROUP BY LTRIM(RTRIM(i.Invoice))
), r AS (
    SELECT g.*, rn = ROW_NUMBER() OVER (ORDER BY g.InvoiceNo) FROM g
)
INSERT dbo.tblDelivery (IssueNo, IssueDate, CustomerID, Vat, VatPrice, TotalPrice, GrandTotalPrice, QuotationNo, ReceiveNo, RequestNo,
                        Payment, DueDate, Subject, DiscountPrice, ChkDiscountUnit, PayMoney, WHTax, Comments, Billed, BilledDate, DeliveryName)
SELECT r.InvoiceNo, r.D, r.CustomerID, 7, m.Vat, r.Total, m.Net + m.Vat, r.QN, r.RecvNo, r.PO,
       CASE WHEN r.rn % 2 = 0 THEN N'Credit 45 Days' ELSE N'Credit 30 Days' END,
       DATEADD(DAY, CASE WHEN r.rn % 2 = 0 THEN 45 ELSE 30 END, r.D),
       N'Calibration Fee', m.Disc, 0, r.Paid, 3, N'งานบริการสามารถหัก ภาษี ณ ที่จ่ายได้ 3 %',
       CASE WHEN r.Paid = 1 OR r.rn % 3 = 0 THEN 1 ELSE 0 END,
       CASE WHEN r.Paid = 1 OR r.rn % 3 = 0 THEN DATEADD(DAY, 3, r.D) END,
       N'Test Deliverer'
FROM r
CROSS APPLY (SELECT Disc = CASE WHEN r.rn % 7 = 0 THEN ROUND(r.Total * 0.05, 2) ELSE 0 END) d
CROSS APPLY (SELECT Disc = d.Disc, Net = r.Total - d.Disc, Vat = ROUND((r.Total - d.Disc) * 0.07, 2)) m
WHERE r.D IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM dbo.tblDelivery x WHERE x.IssueNo = r.InvoiceNo);

INSERT dbo.tblDeliveryItem (IssueNo, ItemNo, Description, Manuf, Model, Unit, Range, Qty, UDiscount, UPrice, TPrice)
SELECT LTRIM(RTRIM(i.Invoice)), ROW_NUMBER() OVER (PARTITION BY LTRIM(RTRIM(i.Invoice)) ORDER BY i.OrderNo),
       LEFT(CONCAT(COALESCE(d.DescriptionName, i.DescriptionName), N'_Model: ', i.Model, N'_S/N: ', i.SerialNo), 150),
       LEFT(i.Manuf, 150), LEFT(i.Model, 100), N'PCS', NULL, 1, 0, ISNULL(i.CalCost, 0), ISNULL(i.CalCost, 0)
FROM dbo.Instrument i
LEFT JOIN dbo.Description d ON d.DescriptionId = i.DescriptionName
WHERE EXISTS (SELECT 1 FROM dbo.tblDelivery v WHERE v.IssueNo = LTRIM(RTRIM(i.Invoice)));

/* ---------- BL ---------- */
;WITH b AS (
    SELECT v.IssueNo, v.IssueDate, v.CustomerID, v.TotalPrice, v.DiscountPrice, v.VatPrice, v.GrandTotalPrice, v.BilledDate,
           Grp = DENSE_RANK() OVER (ORDER BY v.CustomerID, CONVERT(CHAR(7), v.IssueDate, 23))
    FROM dbo.tblDelivery v WHERE v.IssueNo LIKE N'IV%' AND v.Billed = 1
)
SELECT * INTO #bill FROM b;

INSERT dbo.tblBill (BillNo, Date_out, CustomerID, DiscountPrice, Vat, VatPrice, TotalPrice, GrandTotalPrice, Note, RefNo, BillPerson, Date_bill)
SELECT CONCAT(N'BL', RIGHT(CONCAT(N'0000', Grp), 5), N'/', RIGHT(CONVERT(NCHAR(4), YEAR(MAX(IssueDate))), 2)),
       MAX(BilledDate), MIN(CustomerID), SUM(DiscountPrice), 7, SUM(VatPrice), SUM(TotalPrice - DiscountPrice), SUM(GrandTotalPrice), NULL,
       LEFT(STUFF((SELECT N' , ' + x.IssueNo FROM #bill x WHERE x.Grp = b.Grp ORDER BY x.IssueNo FOR XML PATH('')), 1, 3, N''), 150),
       N'Test Billing', MAX(BilledDate)
FROM #bill b GROUP BY Grp;

INSERT dbo.tblBillList (BillNo, ItemNo, InvoiceNo, InvoiceDate, Description, TotalPrice, GrandTotalPrice, WHTax)
SELECT CONCAT(N'BL', RIGHT(CONCAT(N'0000', b.Grp), 5), N'/', RIGHT(CONVERT(NCHAR(4), YEAR(t.MaxD)), 2)),
       ROW_NUMBER() OVER (PARTITION BY b.Grp ORDER BY b.IssueNo), b.IssueNo, b.IssueDate, N'Calibration Fee',
       b.TotalPrice - b.DiscountPrice, b.GrandTotalPrice, 3
FROM #bill b
JOIN (SELECT Grp, MaxD = MAX(IssueDate) FROM #bill GROUP BY Grp) t ON t.Grp = b.Grp;
DROP TABLE #bill;

/* ---------- CT ---------- */
DECLARE @ivOpen NVARCHAR(15), @ivSame NVARCHAR(15), @rv NVARCHAR(15);
SELECT TOP (1) @ivOpen = IssueNo FROM dbo.tblDelivery WHERE IssueNo LIKE N'IV%' AND PayMoney = 0 AND TotalPrice > 1000 ORDER BY TotalPrice DESC;
SELECT TOP (1) @ivSame = IssueNo FROM dbo.tblDelivery WHERE IssueNo LIKE N'IV%' AND PayMoney = 0 AND IssueNo <> @ivOpen ORDER BY IssueDate DESC;
SELECT TOP (1) @rv = InvoiceNo FROM dbo.tblInvoice WHERE ISNULL(DisableInv, 0) = 0 AND TotalPrice > 1000 ORDER BY Date_out DESC;

INSERT dbo.tblCreditNote (CreditNoteNo, Date_out, CustomerID, Subject, Vat, VatPrice, DiffPrice, TotalPrice, GrandTotalPrice, ApprovBy,
                          RefDocNo, RefDate, TotalPriceRef, Notes, RefDocInv, RefDocBill, RefDocTaxInv)
SELECT CONCAT(N'CT0000', x.n, N'/', @yy), DATEADD(DAY, -x.ago, @today), v.CustomerID, N'Calibration Fee', 7,
       ROUND(x.diff * 0.07, 2), x.diff, v.TotalPrice - v.DiscountPrice - x.diff, ROUND(x.diff * 1.07, 2), N'T001',
       v.IssueNo, v.IssueDate, v.TotalPrice - v.DiscountPrice, x.note, 1, 0, 0
FROM (VALUES (1, 20, N'ลดราคา 10% ตามที่ตกลง'), (3, 5, N'แก้ชื่อรายการ ยอดไม่เปลี่ยน')) x0(n, ago, note)
JOIN dbo.tblDelivery v ON v.IssueNo = CASE x0.n WHEN 1 THEN @ivOpen ELSE @ivSame END
CROSS APPLY (SELECT n = x0.n, ago = x0.ago, note = x0.note,
                    diff = CASE x0.n WHEN 1 THEN ROUND((v.TotalPrice - v.DiscountPrice) * 0.10, 2) ELSE 0 END) x;

INSERT dbo.tblCreditNote (CreditNoteNo, Date_out, CustomerID, Subject, Vat, VatPrice, DiffPrice, TotalPrice, GrandTotalPrice, ApprovBy,
                          RefDocNo, RefDate, TotalPriceRef, Notes, RefDocInv, RefDocBill, RefDocTaxInv)
SELECT CONCAT(N'CT00002/', @yy), DATEADD(DAY, -10, @today), r.CustomerID, N'Calibration Fee', 7, ROUND(500 * 0.07, 2), 500,
       r.TotalPrice - 500, 535, N'T001', r.InvoiceNo, r.Date_out, r.TotalPrice, N'คืนเงินบางส่วน', 0, 0, 1
FROM dbo.tblInvoice r WHERE r.InvoiceNo = @rv;

INSERT dbo.tblCreditNoteItem (CreditNoteNo, ItemNo, Description, Manuf, Model, Unit, Range, Qty, PrevUprice, UPrice, TPrice)
SELECT CreditNoteNo, 1, N'CAL. ' + ISNULL(Subject, N''), NULL, NULL, N'PCS', NULL, 1, TotalPriceRef, TotalPrice, TotalPrice
FROM dbo.tblCreditNote;

/* ---------- รหัสค่าใช้จ่าย ---------- */
INSERT dbo.tblExpMainData (ExpMainCode, ExpMainName) VALUES
 (N'50', N'ต้นทุนบริการ'), (N'51', N'ค่าแรง'), (N'52', N'ค่าใช้จ่ายในการขาย'), (N'54', N'ค่าใช้จ่ายในการบริหาร'), (N'58', N'ค่ารับรอง');
INSERT dbo.tblExpSubData (ExpMainCode, ExpSubCode, ExpSubName) VALUES
 (N'50', N'501', N'ซื้อสินค้า'), (N'50', N'503', N'จ้างภายนอก'), (N'51', N'511', N'ค่าจ้าง'), (N'52', N'521', N'ค่าเดินทาง'),
 (N'54', N'542', N'ยานพาหนะ'), (N'54', N'546', N'ขนส่ง'), (N'58', N'581', N'ของขวัญ');
INSERT dbo.tblExpData (ExpSubCode, ExpCode, ExpName) VALUES
 (N'501', N'50101', N'ค่าเครื่องมือเพื่อขาย'), (N'503', N'50301', N'ค่าจ้างบุคคลภายนอกสอบเทียบ - เครื่องมือลูกค้า'),
 (N'503', N'50304', N'ค่าจ้างบุคคลภายนอกสอบเทียบ - Freelance'), (N'511', N'51102', N'ค่าจ้างแรงงานชั่วคราว'),
 (N'521', N'52104', N'ค่าน้ำมัน'), (N'542', N'54203', N'ค่าเช่ารถบริษัท'), (N'542', N'54205', N'ค่าน้ำมันรถเช่า'),
 (N'546', N'54601', N'ค่าขนส่งสินค้า,เครื่องมือ'), (N'581', N'58102', N'ค่าของขวัญของกำนัล-ลูกค้า');

/* ---------- AP ---------- */
INSERT dbo.tblPayable (PayableID, Date_out, TaxInvNo, SuppID, ExpCode, Vat, VatPrice, TotalPrice, DiscountPrice, GrandTotalPrice, DueDate, Remarks, PoNo, WHTax, WHPrice)
SELECT CONCAT(N'AP000', a.n, N'/', @yy), DATEADD(DAY, -a.ago, @today), a.inv, a.supp, a.code, 7,
       ROUND((a.total - a.disc) * 0.07, 2), a.total, a.disc,
       ROUND((a.total - a.disc) * 1.07, 2) - ROUND((a.total - a.disc) * a.wht / 100.0, 2),
       DATEADD(DAY, 30 - a.ago, @today), NULL, a.po, a.wht, ROUND((a.total - a.disc) * a.wht / 100.0, 2)
FROM (VALUES (1, 70, N'INV-A1001', N'SP001', N'50301', 20000.0, 0.0, 3, N'PO0001/' + @yy),
             (2, 50, N'INV-A1002', N'SP001', N'50301', 12500.0, 500.0, 3, N'PO0002/' + @yy),
             (3, 40, N'IV2612-00362', N'SP002', N'54203', 11400.0, 0.0, 5, N''),
             (4, 25, N'IV2612-00363', N'SP002', N'54203', 11400.0, 0.0, 5, N''),
             (5, 10, N'PN6911-037', N'SP003', N'50101', 3401.87, 0.0, 0, N'PO0003/' + @yy),
             (6, 2, N'PN6911-038', N'SP003', N'50101', 5948.41, 0.0, 0, N'PO0004/' + @yy)) a(n, ago, inv, supp, code, total, disc, wht, po);

/* ---------- PM : จ่าย AP 1-3 และค่าของขวัญที่ไม่ผ่าน AP ---------- */
INSERT dbo.tblPaymentV (PaymentNo, Date_out, Subject, SuppID, TotalPrice, GrandTotalPrice, Cash, Cheque, Transfers, Others, OtherName, ChequeNo, ChequeDate, BankName, BranchName, PaymentTerm)
SELECT CONCAT(N'PM', @yy, N'000', p.n), DATEADD(DAY, -p.ago, @today), p.subj, p.supp, 0, 0, 0, 0, 1, 0, N'', N'0072215712', DATEADD(DAY, -p.ago, @today),
       N'ธนาคารไทยพาณิชย์ จำกัด', N'-', N'Credit 30 Days'
FROM (VALUES (1, 40, N'50301 ค่าจ้างบุคคลภายนอกสอบเทียบ - เครื่องมือลูกค้า', N'SP001'),
             (2, 12, N'54203 ค่าเช่ารถบริษัท', N'SP002'),
             (3, 4, N'58102 ค่าของขวัญของกำนัล-ลูกค้า', N'SP003')) p(n, ago, subj, supp);

INSERT dbo.tblPaymentVList (PaymentNo, ItemNo, PoNo, InvNo, InvDate, Description, Vat, WHTax, VatPrice, WHPrice, TotalPrice, GrandTotalPrice)
SELECT CONCAT(N'PM', @yy, N'0001'), ROW_NUMBER() OVER (ORDER BY a.PayableID), a.PoNo, a.TaxInvNo, a.Date_out, N'', 7, a.WHTax, a.VatPrice, a.WHPrice,
       a.TotalPrice - a.DiscountPrice, a.GrandTotalPrice
FROM dbo.tblPayable a WHERE a.SuppID = N'SP001'
UNION ALL
SELECT CONCAT(N'PM', @yy, N'0002'), 1, a.PoNo, a.TaxInvNo, a.Date_out, N'', 7, a.WHTax, a.VatPrice, a.WHPrice,
       a.TotalPrice - a.DiscountPrice, a.GrandTotalPrice
FROM dbo.tblPayable a WHERE a.TaxInvNo = N'IV2612-00362'
UNION ALL
SELECT CONCAT(N'PM', @yy, N'0003'), x.n, x.po, x.inv, DATEADD(DAY, -4, @today), N'', 7, 0, ROUND(x.amt * 0.07, 2), 0, x.amt, ROUND(x.amt * 1.07, 2)
FROM (VALUES (1, N'PO1330/' + @yy, N'กระเช้าของขวัญ', 12639.25), (2, N'PO1331/' + @yy, N'ของขวัญลูกค้า', 11537.38)) x(n, po, inv, amt);

UPDATE p SET TotalPrice = s.T, GrandTotalPrice = s.G
FROM dbo.tblPaymentV p
JOIN (SELECT PaymentNo, T = SUM(TotalPrice), G = SUM(GrandTotalPrice) FROM dbo.tblPaymentVList GROUP BY PaymentNo) s ON s.PaymentNo = p.PaymentNo;

/* ---------- EI / EE ---------- */
INSERT dbo.tblIExpenses (IExpID, Date_exp, DocumentNo, SuppID, ListName, Vat, VatPrice, TotalPrice, GrandTotalPrice, Remarks, ExpCode)
SELECT CONCAT(N'EI000', e.n, N'/', @yy), DATEADD(DAY, -e.ago, @today), e.doc, e.supp, e.list, 7,
       ROUND(e.amt * 0.07, 2), e.amt, ROUND(e.amt * 1.07, 2), NULL, e.code
FROM (VALUES (1, 3, N'TI5217S2003A-2612-01', N'SP003', N'ค่าน้ำมัน คุณพีระ', N'52104', 2766.36),
             (2, 3, N'RT69120193', N'SP001', N'ค่าจ้างสอบเทียบเครื่องมือ', N'50301', 2500.00),
             (3, 9, N'TI5268G2551A-2612-01', N'SP003', N'ค่าน้ำมันรถเช่า ทะเบียน 3ขข-3025', N'54205', 934.58),
             (4, 15, N'IV2608024', N'SP002', N'ค่าซ่อมแซม - เครื่องมือ STD.', N'50301', 43020.00),
             (5, 38, N'FT6903010', N'SP001', N'ซื้อ - เครื่องมือเพื่อขาย', N'50101', 8250.00),
             (6, 45, N'TI52Y732459A-2611-01', N'SP003', N'ค่าน้ำมันรถเช่า ทะเบียน 3ฒส-441', N'54205', 1869.16)) e(n, ago, doc, supp, list, code, amt);

INSERT dbo.tblEExpenses (EExpID, Date_exp, DocumentNo, Company, ListName, Prices, ByName, Remarks, ExpCode)
SELECT CONCAT(N'EE000', e.n, N'/', @yy), DATEADD(DAY, -e.ago, @today), NULL, e.who, e.list, e.amt, N'Test Account', NULL, e.code
FROM (VALUES (1, 1, N'นาย ก่อเฉลิม ทดสอบ', N'ค่าเช่ารถยนต์', N'54203', 1000.00),
             (2, 8, N'นางสาว พิมพ์เพชร ทดสอบ', N'ค่าจ้างนักศึกษาฝึกงาน', N'51102', 3000.00),
             (3, 8, N'นาย ณัฐพรรษ ทดสอบ', N'ค่าจ้างนักศึกษาฝึกงาน', N'51102', 1800.00),
             (4, 9, N'DHL EXPRESS (TEST)', N'ค่าขนส่งสินค้า,เครื่องมือ', N'54601', 2187.32),
             (5, 40, N'นาง ยุพิน ทดสอบ', N'ค่าจ้างบุคคลภายนอกสอบเทียบ - Freelance', N'50304', 29032.00)) e(n, ago, who, list, code, amt);

/* ---------- WH : บุคคลธรรมดา (ภ.ง.ด.3) และนิติบุคคล (ภ.ง.ด.53) ---------- */
INSERT dbo.tblWHTax (WHID, Date_wh, DocumentNo, RunningNo, ListName, TaxNo, Vat, VatType, VatPrice, TotalPrice, GrandTotalPrice, VatTypeNo, PaymentType, DocNo)
SELECT CONCAT(N'WH000', w.n, N'/', @yy), DATEADD(DAY, -w.ago, @today), RIGHT(CONCAT(N'000', w.n), 4), N'01', w.who, w.tax, w.pct, w.kind,
       ROUND(w.amt * w.pct / 100.0, 2), w.amt, w.amt - ROUND(w.amt * w.pct / 100.0, 2), w.form, 1, RIGHT(CONCAT(N'000', w.n), 4)
FROM (VALUES (1, 40, N'Test Supplier 1 Co., Ltd.', N'0105546096453', 3.0, N'ค่าบริการ', 20000.00, 7),
             (2, 25, N'Test Supplier 2 Co., Ltd.', N'0105560036543', 5.0, N'ค่าเช่า', 11400.00, 7),
             (3, 12, N'Test Supplier 2 Co., Ltd.', N'0105560036543', 5.0, N'ค่าเช่า', 11400.00, 7),
             (4, 40, N'นาง ยุพิน ทดสอบ', N'3610200203206', 3.0, N'ค่าบริการ', 29032.00, 4),
             (5, 8, N'นางสาว พิมพ์เพชร ทดสอบ', N'1104200215818', 3.0, N'ค่าบริการ', 3000.00, 4)) w(n, ago, who, tax, pct, kind, amt, form);

COMMIT;

SELECT Doc = 'IV', n = COUNT(*) FROM dbo.tblDelivery WHERE IssueNo LIKE N'IV%'
UNION ALL SELECT 'BL', COUNT(*) FROM dbo.tblBill
UNION ALL SELECT 'CT', COUNT(*) FROM dbo.tblCreditNote
UNION ALL SELECT 'AP', COUNT(*) FROM dbo.tblPayable
UNION ALL SELECT 'PM', COUNT(*) FROM dbo.tblPaymentV
UNION ALL SELECT 'EI', COUNT(*) FROM dbo.tblIExpenses
UNION ALL SELECT 'EE', COUNT(*) FROM dbo.tblEExpenses
UNION ALL SELECT 'WH', COUNT(*) FROM dbo.tblWHTax;
