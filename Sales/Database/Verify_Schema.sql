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

IF OBJECT_ID(N'dbo.sp_Qt_AssertEdit') IS NULL OR OBJECT_ID(N'dbo.sp_Qt_AssertTransition') IS NULL OR OBJECT_ID(N'dbo.sp_Qt_VoidFollowUp') IS NULL
   OR OBJECT_ID(N'dbo.sp_Qt_RemoveFile') IS NULL OR OBJECT_ID(N'dbo.sp_Qt_WithdrawQuoteApproval') IS NULL OR OBJECT_ID(N'dbo.sp_Qt_AssertLineTransition') IS NULL
    THROW 50920, N'ยังไม่มีกติกาแก้ใบเสนอราคา : รัน Quotation_Lock.sql', 1;
IF OBJECT_ID(N'dbo.sp_Crm_EditActivity') IS NULL OR OBJECT_ID(N'dbo.sp_Kpi_VoidCsat') IS NULL OR OBJECT_ID(N'dbo.sp_Crm_VoidOpp') IS NULL
   OR OBJECT_ID(N'dbo.sp_Cus_UpdateContract') IS NULL OR OBJECT_ID(N'dbo.sp_Rc_VoidContactLog') IS NULL
    THROW 50921, N'ยังไม่มีการแก้ / ยกเลิกข้อมูล CRM : รัน Crm_Edit.sql', 1;
IF OBJECT_ID(N'dbo.Ac_EditHist') IS NULL OR OBJECT_ID(N'dbo.sp_Ac_EditCashIn') IS NULL OR OBJECT_ID(N'dbo.sp_Ac_EditExpense') IS NULL
   OR OBJECT_ID(N'dbo.sp_Ac_EditBankLine') IS NULL OR OBJECT_ID(N'dbo.sp_Ac_VoidCollectLog') IS NULL OR COL_LENGTH('dbo.St_WriteOff', 'CancelReason') IS NULL
    THROW 50922, N'ยังไม่มีการแก้ / ยกเลิกรายการบัญชี : รัน Account_Edit.sql', 1;

IF OBJECT_ID(N'dbo.Tr_EditHist') IS NULL OR OBJECT_ID(N'dbo.sp_Tr_EditReg') IS NULL OR OBJECT_ID(N'dbo.sp_Tr_RejectDiscount') IS NULL
   OR OBJECT_ID(N'dbo.sp_Tr_AssertTrainerFree') IS NULL OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Tr_SetBilling')) NOT LIKE N'%51503%'
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.v_Ac_Receipt')) NOT LIKE N'%fn_Tr_InvKey%'
    THROW 50923, N'ยังไม่มีการแก้ / ยกเลิกงานอบรม หรือ Finance_Books.sql ทับ v_Ac_Receipt : รัน Training_Edit.sql', 1;

IF OBJECT_ID(N'dbo.Qt_RepairEditHist') IS NULL OR OBJECT_ID(N'dbo.sp_Qt_CancelRepairSend') IS NULL OR OBJECT_ID(N'dbo.sp_Qt_SaveRepairSetting') IS NULL
   OR OBJECT_ID(N'dbo.sp_Qt_SetRepairPhoto') IS NULL OR COL_LENGTH('dbo.Qt_RepairStage', 'StorageCharge') IS NULL
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Qt_DeleteDraft')) NOT LIKE N'%51601%'
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.v_Qt_RepairJob')) NOT LIKE N'%StorageCharge%'
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.v_Pd_SupplierScore')) NOT LIKE N'%s.Status <> ''CANCEL''%'
    THROW 50924, N'ยังไม่มีการแก้ / ยกเลิกงานซ่อม หรือไฟล์ก่อนหน้าทับ (Quotation_Calibration / Repair_Counter / Procurement_Rules) : รัน Repair_Edit.sql', 1;

IF OBJECT_ID(N'dbo.Pd_EditHist') IS NULL OR COL_LENGTH('dbo.Pd_PoPayLog', 'CashAmt') IS NULL OR OBJECT_ID(N'dbo.fn_Pd_ReceiptNet') IS NULL
   OR OBJECT_ID(N'dbo.sp_Pd_EditReceipt') IS NULL OR OBJECT_ID(N'dbo.sp_Pd_RecallPO') IS NULL OR OBJECT_ID(N'dbo.sp_Pd_ReopenPO') IS NULL
   OR OBJECT_ID(N'dbo.sp_Pd_DeleteDraftPO') IS NULL OR OBJECT_ID(N'dbo.sp_Pd_DeleteExpenseLine') IS NULL OR OBJECT_ID(N'dbo.sp_Pd_DeleteSupplierPrice') IS NULL
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Pd_PayReceipt')) NOT LIKE N'%CashAmt%'
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Pd_ReceivePO')) NOT LIKE N'%sp_Ac_AssertOpen%'
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Pd_SaveSupplier')) NOT LIKE N'%51720%'
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.v_Ac_CashOut')) NOT LIKE N'%Pd_PoPayLog%'
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.v_Ac_VatMonth')) NOT LIKE N'%POCN%'
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.v_Pd_Payable')) NOT LIKE N'%PaidAmt = CAST%'
    THROW 50925, N'ยังไม่มีการแก้ / ยกเลิกงานจัดซื้อ หรือไฟล์ก่อนหน้าทับ (Procurement_Workflow / Procurement_Rules / Account_Bridge) : รัน Procurement_Edit.sql', 1;

IF OBJECT_ID(N'dbo.Kpi_OnSiteJob') IS NULL OR OBJECT_ID(N'dbo.Kpi_HrMonth') IS NULL OR OBJECT_ID(N'dbo.sp_Kpi_SaveHrMonth') IS NULL OR OBJECT_ID(N'dbo.Kpi_RoadMap') IS NULL OR OBJECT_ID(N'dbo.Kpi_SalesCalHist') IS NULL
   OR OBJECT_ID(N'dbo.sp_Kpi_SalesCal') IS NULL OR OBJECT_ID(N'dbo.sp_Kpi_SalesCalActual') IS NULL
   OR COL_LENGTH(N'dbo.St_CertDelivery', N'SalesCaused') IS NULL OR COL_LENGTH(N'dbo.Kpi_Complaint', N'JobValue') IS NULL
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Kpi_Actual')) NOT LIKE N'%sp_Kpi_SalesCalActual%'
   OR OBJECT_ID(N'dbo.Kpi_QaMonth') IS NULL OR OBJECT_ID(N'dbo.sp_Kpi_SaveQaMonth') IS NULL
   OR OBJECT_ID(N'dbo.Kpi_QaYear') IS NULL OR COL_LENGTH(N'dbo.Kpi_QaMonth', N'CertErrPct') IS NULL
    THROW 50926, N'ยังไม่มี KPI เซลล์สอบเทียบ หรือ Sales_KPI.sql / Kpi_Rules.sql ทับจุดต่อ : รัน Kpi_SalesCal.sql', 1;

IF OBJECT_ID(N'dbo.Qt_EditorDraft') IS NULL OR COL_LENGTH(N'dbo.Qt_QuotationItem', N'ServiceType') IS NULL
   OR OBJECT_ID(N'dbo.Sys_WorkflowEvent') IS NULL OR OBJECT_ID(N'dbo.sp_Pd_SyncReserved') IS NULL
   OR OBJECT_ID(N'dbo.Cust_PortalLink') IS NULL OR OBJECT_ID(N'dbo.Qt_CustomerAccept') IS NULL OR OBJECT_ID(N'dbo.Cust_PortalOtp') IS NULL
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Cust_PortalLink')) NOT LIKE N'%HUB%'
    THROW 50927, N'ยังไม่มีใบเสนอราคา Phase 1-5 / พอร์ทัลลูกค้า : รัน Quotation_Portal.sql', 1;

IF OBJECT_ID(N'dbo.v_St_DeptTrack') IS NULL
    THROW 50929, N'ยังไม่มีเวลาแต่ละแผนก : รัน Status_DeptTrack.sql', 1;
IF OBJECT_ID(N'dbo.v_CL_Commission') IS NULL OR OBJECT_ID(N'dbo.v_CL_CommissionLine') IS NULL
    THROW 50930, N'ยังไม่มีค่าคอมจากโปรแกรมเดิม : รัน Legacy_Commission.sql', 1;
IF OBJECT_ID(N'dbo.v_Ac_DocReadiness') IS NULL
    THROW 50931, N'ยังไม่มีความพร้อมย้ายเอกสารบัญชี : รัน Account_Readiness.sql', 1;
IF OBJECT_ID(N'dbo.v_CL_DataQuality') IS NULL
    THROW 50938, N'ยังไม่มีชุดตรวจคุณภาพข้อมูล CalLAB : รัน CalLAB_Readiness.sql', 1;
IF OBJECT_ID(N'dbo.v_Qt_RepairWarranty') IS NULL
    THROW 50939, N'ยังไม่มีวิวติดตามประกันงานซ่อม : รัน Repair_Warranty.sql', 1;
IF OBJECT_ID(N'dbo.v_CL_Decommission') IS NULL
    THROW 50940, N'ยังไม่มีวิวรายงานปิดระบบ CalLAB : รัน CalLAB_Decommission.sql', 1;
IF OBJECT_ID(N'dbo.v_Qt_FollowState') IS NULL OR OBJECT_ID(N'dbo.Qt_Kit') IS NULL OR OBJECT_ID(N'dbo.v_Cus_AccountPlan') IS NULL
   OR OBJECT_ID(N'dbo.Crm_SuggestDismiss') IS NULL OR COL_LENGTH(N'dbo.Crm_Activity', N'GeoLat') IS NULL OR COL_LENGTH(N'dbo.Cus_Party', N'GeoLat') IS NULL
   OR OBJECT_ID(N'dbo.Qt_QuoteOpen') IS NULL OR OBJECT_ID(N'dbo.sp_Qt_QuoteOpened') IS NULL OR COL_LENGTH(N'dbo.v_Qt_FollowState', N'OpenLast') IS NULL
    THROW 50934, N'ยังไม่มีเครื่องมือเพิ่มยอดขาย (ติดตามใบ ลูกค้าเปิดดูใบ ชุดรายการ เป้าลูกค้าหลัก เช็กอิน) : รัน Sales_Growth.sql', 1;
IF OBJECT_ID(N'dbo.Sys_Outbox') IS NULL OR OBJECT_ID(N'dbo.sp_Sys_OutboxEnqueue') IS NULL
    THROW 50941, N'ยังไม่มีคิวส่งออก (ส่งใบเสนอราคาทางอีเมล) : รัน Outbox.sql', 1;
IF OBJECT_ID(N'dbo.Ac_Setting') IS NULL OR OBJECT_ID(N'dbo.v_Ac_Journal') IS NULL OR OBJECT_ID(N'dbo.v_Ac_VatIssue') IS NULL OR OBJECT_ID(N'dbo.Ac_PayRun') IS NULL OR OBJECT_ID(N'dbo.v_Ac_AssetDep') IS NULL OR OBJECT_ID(N'dbo.fn_Ac_TaxIdOk') IS NULL
    THROW 50942, N'ยังไม่มีเครื่องมือบัญชี (ปิดงวด ภาษี รอบจ่าย ใบแจ้งยอด สมุดรายวัน) : รัน Account_Tools.sql', 1;
IF OBJECT_ID(N'dbo.Ac_Attach') IS NULL OR OBJECT_ID(N'dbo.Ac_BankProfile') IS NULL OR OBJECT_ID(N'dbo.sp_Ac_NotifyAdd') IS NULL OR COL_LENGTH(N'dbo.Ac_Setting', N'AttachRequiredOver') IS NULL
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Sys_RefreshNotify')) NOT LIKE N'%sp_Ac_NotifyAdd%'
    THROW 50950, N'ยังไม่มีงานบัญชีใช้ง่ายขึ้น (นำเข้า statement แนบรูป แจ้งเตือนรอบจ่ายและภาษี) : รัน Account_Usability.sql และ Notify.sql', 1;
IF OBJECT_ID(N'dbo.Sys_SavedView') IS NULL OR OBJECT_ID(N'dbo.Sys_UserPref') IS NULL OR OBJECT_ID(N'dbo.Tr_SelfCheckIn') IS NULL OR OBJECT_ID(N'dbo.sp_Qt_NotifyAdd') IS NULL
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Sys_RefreshNotify')) NOT LIKE N'%sp_Qt_NotifyAdd%'
    THROW 50951, N'ยังไม่มีตัวกรองที่บันทึกไว้ ค่าผู้ใช้ เช็กชื่อด้วย QR และแจ้งเตือนเซลล์ : รัน Usability_Common.sql และ Notify.sql', 1;
IF OBJECT_ID(N'dbo.Cust_PortalBooking') IS NULL OR OBJECT_ID(N'dbo.sp_Cust_PortalBook') IS NULL OR OBJECT_ID(N'dbo.sp_Cust_PortalBookingSet') IS NULL
    THROW 50932, N'ยังไม่มีการขอนัดจากพอร์ทัล : รัน Portal_Booking.sql', 1;
IF OBJECT_ID(N'dbo.Sys_AssistantLog') IS NULL
    THROW 50933, N'ยังไม่มีบันทึกการใช้ผู้ช่วย : รัน Assistant_Log.sql', 1;
IF OBJECT_ID(N'dbo.sp_Cust_PortalRepairDecide') IS NULL OR OBJECT_ID(N'dbo.sp_Cust_PortalTrainRegister') IS NULL OR OBJECT_ID(N'dbo.v_Cust_PortalClass') IS NULL
    THROW 50935, N'ยังไม่มีงานที่ลูกค้าทำเองในพอร์ทัล : รัน Portal_SelfService.sql', 1;
IF OBJECT_ID(N'dbo.sp_Pd_CountPost') IS NULL OR OBJECT_ID(N'dbo.v_Pd_Count') IS NULL
    THROW 50936, N'ยังไม่มีการนับสต็อกเป็นรอบ : รัน Stock_Count.sql', 1;
IF OBJECT_ID(N'dbo.v_Pd_ThreeWay') IS NULL
    THROW 50937, N'ยังไม่มีรายงานจับคู่สามทาง : รัน Procurement_Match.sql', 1;

IF OBJECT_ID(N'dbo.Kpi_GroupKpiYear') IS NULL OR OBJECT_ID(N'dbo.fn_Kpi_FormLevel') IS NULL OR OBJECT_ID(N'dbo.sp_Kpi_SaveGroupWeightsYear') IS NULL
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Kpi_Scorecard')) NOT LIKE N'%fn_Kpi_GroupKpiAt%'
    THROW 50962, N'KPI sales กลุ่ม 1 ยังไม่ใช้ 9 หัวข้อของปี 2027 หรือ Sales_KPI.sql ทับจุดต่อ : รัน Kpi_SalesCal_2027.sql', 1;
IF EXISTS (SELECT 1 FROM dbo.Kpi_GroupKpi WHERE GroupCode <> 'G1')
    THROW 50963, N'ยังมี KPI ของกลุ่มอื่นนอกจาก Sales กลุ่ม 1 (Sales_KPI.sql เติมค่าตั้งต้นกลับมา) : รัน Kpi_G1Only.sql', 1;
IF OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Kpi_SaveGroupWeights')) NOT LIKE N'%KPI มีเฉพาะ Sales กลุ่ม 1%'
   OR OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Kpi_SaveGroupWeightsYear')) NOT LIKE N'%KPI มีเฉพาะ Sales กลุ่ม 1%'
    THROW 50964, N'บันทึกน้ำหนัก KPI ยังเปิดให้กลุ่มอื่น : รัน Kpi_G1Only.sql', 1;

IF DATABASE_PRINCIPAL_ID(N'SalesApp') IS NULL
   OR EXISTS (SELECT 1 FROM sys.tables t WHERE (t.name LIKE N'Qt[_]%' OR t.name LIKE N'Kpi[_]%' OR t.name LIKE N'Ac[_]%' OR t.name LIKE N'Cus[_]%' OR t.name LIKE N'Cust[_]%' OR t.name LIKE N'Pd[_]%' OR t.name LIKE N'Tr[_]%' OR t.name LIKE N'Rc[_]%' OR t.name LIKE N'Sys[_]%' OR t.name LIKE N'Crm[_]%' OR t.name LIKE N'St[_]%' OR t.name LIKE N'CL[_]%')
              AND NOT EXISTS (SELECT 1 FROM sys.database_permissions p WHERE p.major_id = t.object_id
                              AND p.grantee_principal_id = DATABASE_PRINCIPAL_ID(N'SalesApp') AND p.permission_name = N'INSERT'))
    THROW 50928, N'บทบาท SalesApp ยังไม่มี หรือตารางใหม่ยังไม่ได้สิทธิ์เขียน : รัน Grant_App.sql ท้ายสุด', 1;

SELECT CheckName = N'schema', Result = N'OK';
GO
