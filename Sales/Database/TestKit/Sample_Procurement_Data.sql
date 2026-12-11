/* ข้อมูลตัวอย่างใบขอซื้อ (tblPR) และใบสั่งซื้อ (tblPO) ของโปรแกรมเดิม สำหรับฐาน TestKit เท่านั้น
   รันหลัง Sample_Account_Data.sql (ใช้ผู้ขาย SP001..SP003 และตั้งหนี้ AP0001/26.. ที่อ้าง PO0001/26..PO0004/26)  รันซ้ำได้ (ล้างแล้วใส่ใหม่) */
SET NOCOUNT ON;
IF OBJECT_ID('dbo.zz_TestKit') IS NULL THROW 50000, N'ใช้ได้เฉพาะฐาน TestKit', 1;

DELETE dbo.tblPOList; DELETE dbo.tblPO; DELETE dbo.tblPRList; DELETE dbo.tblPR;

INSERT dbo.tblPR (PRNo, Date_out, SuppID, Vat, VatPrice, TotalPrice, GrandTotalPrice, Discount, FixAsset, Expense, Others, OtherName,
    QuantationNo, PRTo, PRFrom, Department, ExpCode, RequestID, AttachFileName, PONo,
    DepartmentAppvID, Date_TMAppv, DepartmentAppv, LabAppvID, Date_LMAppv, LabAppv, PurchaseAppvID, Date_PMAppv, PurchaseAppv, MDGM_Sign, MDAppvID, Date_MDAppv, MDAppv)
VALUES
 (N'PR0001/26', '2026-09-25', N'SP001', 7, 1400, 20000, 21400, 0, 0, 1, 0, N'', NULL, N'จัดซื้อ', N'แล็บไฟฟ้า', N'Lab', N'50301', N'T001', N'', N'PO0001/26',
  N'T002', '2026-09-26', 1, N'T003', '2026-09-26', 1, N'T004', '2026-09-27', 1, 0, N'', NULL, 0),
 (N'PR0002/26', '2026-10-15', N'SP001', 7, 840, 12000, 12840, 0, 0, 1, 0, N'', NULL, N'จัดซื้อ', N'แล็บมิติ', N'Lab', N'50301', N'T001', N'', N'PO0002/26',
  N'T002', '2026-10-15', 1, N'T003', '2026-10-16', 1, N'T004', '2026-10-16', 1, 0, N'', NULL, 0),
 (N'PR0003/26', '2026-11-20', N'SP003', 7, 3640, 52000, 55640, 0, 1, 0, 0, N'', NULL, N'จัดซื้อ', N'แล็บไฟฟ้า', N'Lab', N'50304', N'T001', N'', N'',
  N'T002', '2026-11-21', 1, N'T003', '2026-11-21', 1, N'T004', '2026-11-22', 1, 1, N'', NULL, 0),
 (N'PR0004/26', '2026-12-05', N'SP002', 7, 70, 1000, 1070, 0, 0, 0, 1, N'วัสดุสิ้นเปลือง', NULL, N'จัดซื้อ', N'ธุรการ', N'Admin', N'50101', N'T005', N'', N'',
  N'', NULL, 0, N'', NULL, 0, N'', NULL, 0, 0, N'', NULL, 0);

INSERT dbo.tblPRList (PRNo, ItemNo, Description, Qty, Price, Unit, Discount, TotalPrice, ExpCode, Manuf) VALUES
 (N'PR0001/26', 1, N'Standard resistor 1 ohm', 2, 10000, N'ea', 0, 20000, N'50301', N'Fluke'),
 (N'PR0002/26', 1, N'Gauge block set calibration', 1, 12000, N'set', 0, 12000, N'50301', N'Mitutoyo'),
 (N'PR0003/26', 1, N'Multifunction calibrator', 1, 52000, N'ea', 0, 52000, N'50304', N'Fluke'),
 (N'PR0004/26', 1, N'Cleaning kit', 10, 100, N'pcs', 0, 1000, N'50101', N'');

INSERT dbo.tblPO (PONo, Date_out, SuppID, Vat, VatPrice, TotalPrice, GrandTotalPrice, PRNo, QuantationNo, Discount, PaymentCash, PaymentCredit, PaymentTerm, ManagementID, Date_Management)
VALUES
 (N'PO0001/26', '2026-09-28', N'SP001', 7, 1400, 20000, 21400, N'PR0001/26', NULL, 0, 0, 1, N'เครดิต 30 วัน', N'T004', '2026-09-28'),
 (N'PO0002/26', '2026-10-17', N'SP001', 7, 840, 12000, 12840, N'PR0002/26', NULL, 0, 0, 1, N'เครดิต 30 วัน', N'T004', '2026-10-17'),
 (N'PO0003/26', '2026-11-25', N'SP003', 7, 245, 3500, 3745, N'', NULL, 0, 1, 0, N'', N'T004', '2026-11-25'),
 (N'PO0004/26', '2026-12-02', N'SP003', 7, 420, 6000, 6420, N'', NULL, 0, 0, 1, N'เครดิต 45 วัน', N'T004', '2026-12-02'),
 (N'PO0005/26', '2026-12-08', N'SP002', 7, 210, 3000, 3210, N'', NULL, 0, 0, 1, N'เครดิต 30 วัน', N'T004', '2026-12-08');

INSERT dbo.tblPOList (PONo, ItemNo, Description, Qty, Price, Unit, ExpCode, Manuf) VALUES
 (N'PO0001/26', 1, N'Standard resistor 1 ohm', 2, 10000, N'ea', N'50301', N'Fluke'),
 (N'PO0002/26', 1, N'Gauge block set calibration', 1, 12000, N'set', N'50301', N'Mitutoyo'),
 (N'PO0003/26', 1, N'Test leads', 5, 700, N'set', N'50304', N'Fluke'),
 (N'PO0004/26', 1, N'Thermocouple type K', 4, 1000, N'ea', N'50304', N''),
 (N'PO0004/26', 2, N'Calibration bath fluid', 2, 1000, N'L', N'50304', N''),
 (N'PO0005/26', 1, N'Office paper A4', 30, 100, N'ream', N'50101', N'');
