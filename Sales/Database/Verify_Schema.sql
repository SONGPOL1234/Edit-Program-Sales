/* ตรวจว่า proc ที่ไฟล์ต้นทางทับกันลงเอยที่เวอร์ชันล่าสุด
   รันท้าย Install-Sales.ps1  ผิดข้อใดข้อหนึ่ง THROW ทันที ไม่ปล่อยให้ระบบพังแบบเงียบ */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.parameters
    WHERE object_id = OBJECT_ID(N'dbo.sp_Cus_AssertCredit') AND name = N'@Action')
    THROW 50901, N'sp_Cus_AssertCredit ไม่รับ @Action : ตรวจวงเงินตอนได้ PO จะ error  ต้องจบที่ Quotation_Guard.sql', 1;

IF OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Pd_SyncSalesFromCalLAB')) NOT LIKE N'%StockFrom%'
    THROW 50902, N'sp_Pd_SyncSalesFromCalLAB ไม่ตัดสต็อก : Invoice สินค้าจะไม่ตัดของ  ต้องจบที่ Procurement_Workflow.sql', 1;

IF NOT EXISTS (
    SELECT 1 FROM sys.parameters
    WHERE object_id = OBJECT_ID(N'dbo.sp_Qt_SetRepairStage') AND name = N'@SetDevice')
    THROW 50903, N'sp_Qt_SetRepairStage เป็นขั้นงานซ่อมแบบเก่า  ต้องจบที่ Repair_Workflow.sql', 1;

IF OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Tr_TargetProgress')) NOT LIKE N'%v_Kpi_TrainingTarget%'
    THROW 50904, N'sp_Tr_TargetProgress ถูก Training_Management.sql ทับ  ต้องจบที่ Sales_KPI.sql', 1;

IF OBJECT_ID(N'dbo.Sys_AuditLog') IS NULL
    THROW 50905, N'ยังไม่มี Sys_AuditLog : รัน Audit_Log.sql', 1;

IF OBJECT_ID(N'dbo.sp_Sys_RefreshNotify') IS NULL
    THROW 50906, N'ยังไม่มี sp_Sys_RefreshNotify : รัน Notify.sql', 1;

IF OBJECT_ID(N'dbo.sp_Sys_BackupDatabase') IS NULL
    THROW 50907, N'ยังไม่มี sp_Sys_BackupDatabase : รัน Backup_Plan.sql', 1;

IF OBJECT_ID(N'dbo.Crm_Activity') IS NULL
    THROW 50908, N'ยังไม่มี Crm_Activity : รัน Crm_Activity.sql', 1;

IF OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Kpi_Actual')) NOT LIKE N'%Crm_Activity%'
    THROW 50909, N'sp_Kpi_Actual ไม่นับ Crm_Activity ใน KPI ACTIVITY : รัน Sales_KPI.sql ใหม่', 1;

IF OBJECT_DEFINITION(OBJECT_ID(N'dbo.v_Ac_OpenInvoice')) NOT LIKE N'%v_CL_Invoice%'
    THROW 50910, N'v_Ac_OpenInvoice ไม่อ่านหัว IV จริง : ลูกหนี้จะกลับไปใช้ผลรวมราคาเครื่อง  ต้องจบที่ Account_Bridge.sql', 1;

IF OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Ac_ArAsOf')) NOT LIKE N'%v_CL_Invoice%'
    THROW 50912, N'sp_Ac_ArAsOf ถูก Finance_Collect.sql ทับ : ลูกหนี้ ณ วันที่ไม่ตรงกับรายการค้าง  ต้องจบที่ Account_Bridge.sql', 1;

IF OBJECT_ID(N'dbo.v_Ac_CashOut') IS NULL OR OBJECT_ID(N'dbo.v_Ac_VatMonth') IS NULL OR OBJECT_ID(N'dbo.v_Ac_PayableAll') IS NULL
    THROW 50911, N'ยังไม่มีวิวบัญชี (v_Ac_CashOut / v_Ac_VatMonth / v_Ac_PayableAll) : รัน Account_Bridge.sql', 1;

IF OBJECT_ID(N'dbo.Ac_DocSeries') IS NULL OR OBJECT_ID(N'dbo.Ac_WHCert') IS NULL OR OBJECT_ID(N'dbo.sp_Ac_NextDocNo') IS NULL
    THROW 50914, N'ยังไม่มีตารางผู้ออกเอกสาร / 50 ทวิ ของระบบนี้ : รัน Account_Issue.sql', 1;

IF OBJECT_DEFINITION(OBJECT_ID(N'dbo.v_Ac_WhtMonth')) NOT LIKE N'%v_Ac_WHTaxAll%'
    THROW 50913, N'v_Ac_WhtMonth ถูก Account_Bridge.sql ทับ : ภ.ง.ด.3 / 53 ไม่นับ 50 ทวิ ที่ระบบนี้ออก  ต้องจบที่ Account_Issue.sql', 1;

IF OBJECT_ID(N'dbo.Ac_Inv') IS NULL OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.v_Ac_VatMonth')) NOT LIKE N'%Ac_Rv%'
    THROW 50915, N'ภาษี / ลูกหนี้ / เงินออก ไม่นับเอกสารที่ระบบนี้ออก (IVN RVN APN PMN) : รัน Account_SalesDocs.sql แล้ว Account_Bridge.sql', 1;

IF OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Qt_SyncFromCalLAB')) NOT LIKE N'%QuotationCost%'
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Qt_SyncFromCalLAB')) NOT LIKE N'%QuotationRemark%'
    THROW 50916, N'sync ใบเสนอราคาไม่ดึงต้นทุน (QuotationCost) และบันทึกติดตาม (QuotationRemark) : รัน CalLAB_Bridge.sql ใหม่ แล้ว CalLAB_Bridge_Part2.sql และ Procurement_Workflow.sql', 1;

IF OBJECT_ID(N'dbo.v_CL_PurchaseOrder') IS NULL OR OBJECT_ID(N'dbo.v_CL_PurchaseRequest') IS NULL
    THROW 50917, N'ยังไม่มีวิวใบขอซื้อ / ใบสั่งซื้อของโปรแกรมเดิม : รัน Procurement_Bridge.sql', 1;

IF OBJECT_ID(N'dbo.sp_Pd_CancelPR') IS NULL
   OR NOT EXISTS (SELECT 1 FROM sys.parameters WHERE object_id = OBJECT_ID(N'dbo.sp_Pd_SavePR') AND name = N'@CanAll')
    THROW 50918, N'ใบขอซื้อยังแก้ / ยกเลิกไม่ได้ : รัน Procurement_Rules.sql', 1;

IF NOT EXISTS (SELECT 1 FROM sys.parameters WHERE object_id = OBJECT_ID(N'dbo.sp_Tr_SaveCourse') AND name = N'@Active')
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Tr_OpenClass')) NOT LIKE N'%50136%'
    THROW 50919, N'หลักสูตรยังเลิกใช้ไม่ได้ : รัน Training/Training_Management.sql', 1;

SELECT CheckName = N'schema', Result = N'OK';
GO
