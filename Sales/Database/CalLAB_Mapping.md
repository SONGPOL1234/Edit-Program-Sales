# จับคู่หน้าจอต้นแบบ กับฐานข้อมูลจริง CalLAB

> ลำดับติดตั้ง SQL ทั้งหมด และ Job อัตโนมัติ ดู [Install_Order.md](Install_Order.md)

อ้างอิง: `Database/CalLAB_Schema_Atlas.html` (พจนานุกรมคอลัมน์และความสัมพันธ์ทั้งหมดอยู่ใน [CalLAB_Schema.md](CalLAB_Schema.md)) และ `Database/CalLAB_Create.sql` (94 ตาราง ใน dbo)
ข้อควรรู้: ฐานจริงประกาศ FK ไว้แค่ 2 ตัว ความสัมพันธ์ที่เหลืออนุมานจากชื่อคอลัมน์ และคอลัมน์วันที่จำนวนมากเก็บเป็นข้อความ `NVARCHAR(10)`

## 0) โมดูลกับกลุ่มตารางเดิม : ตรวจกับโค้ดจริงแล้ว (2026-12-10)

กลุ่มตามแผนผัง `CalLAB_Schema.md` · "อ่านจริง" = มีวิว / sync ที่อ่านตารางนั้นอยู่ในระบบนี้

| โมดูล | กลุ่มเดิม | อ่านจริง (ผ่าน) | ยังไม่อ่าน |
|---|---|---|---|
| sales ใบเสนอราคา | Quotations + แคตตาล็อก | `Quotation`, `QuotationItem` (`v_CL_Quotation*`, `sp_Qt_SyncFromCalLAB`) · `QuotationCost` → `Qt_CostDetail` และ `QuotationRemark` → `Qt_FollowUpLog` (เพิ่มใน sync วันนี้) | `Description` / `SubDescription` ใช้แค่ชื่อเครื่องใน `v_CL_Instrument` ยังไม่ได้เป็นแคตตาล็อกราคาของหน้าขาย · `OrderConfirm`, `tblCurrency` |
| crm ลูกค้า | Customers & Sales | `Customer`, `Contact`, `tblCustomerRQ` (`v_CL_Customer`, `v_CL_Contact`, `sp_Cus_SyncFromCalLAB`) | `tblCommission`, `tblCommissionList` (ดูข้อสังเกต), `tblCustomerReq` |
| crm สถานะงาน | Calibration Workflow → Billing | `Instrument`, `History`, `Workorder`, `tblDelivery`, `tblInvoice` + `tblInvoiceList` (`v_CL_ItemStatus` → `St_ItemTrack`) | `tblTracking`, `tblBill` (สถานะยังไม่มีขั้นวางบิล) |
| finance | Billing + ฝั่งจ่าย | `tblDelivery`, `tblBill`, `tblInvoice`, `tblCreditNote`, `tblWHTax`, `tblPayable`, `tblPaymentV`, `tblIExpenses`, `tblEExpenses`, `tblExpData` (`Account_Bridge.sql`, ดู `Account_Mapping.md`) | — |
| crm Recall | Calibration Workflow | วันถึงกำหนดจาก `Instrument` + `History.NextDate` (`v_CL_CalEvent`, `v_CL_RecallDetail`, `sp_Rc_SyncFromCalLAB`) งานติดตามเก็บเองใน `Rc_*` | `TblRecall` (เป็นการทวนสอบเครื่องมือมาตรฐานของแล็บ ไม่ใช่ลูกค้า : ไม่ใช้) |
| procurement | Procurement | `tblSupplier` → `Pd_Supplier` · `tblPayable` (เจ้าหนี้เดิม) · `tblPR` `tblPRList` `tblPO` `tblPOList` อ่านอย่างเดียว (`Procurement_Bridge.sql` ลำดับ 35, หน้า `procurement/legacy.html`) ใบสั่ง รับของ เจ้าหนี้ที่ระบบนี้ทำเก็บใน `Pd_*` (เลข PO-V… ไม่ชนเลขเดิม) | — |
| repair | Quotations | ใบเสนอราคางานซ่อม = `Quotation.Subject` งานซ่อม (`v_CL_Quotation.QuotationType` ยึด Subject ก่อน QuotationType เดิม) ขั้นซ่อม ช่าง อะไหล่ ไม่มีในฐานเดิม : เก็บเองใน `Qt_Repair*` | — |
| kpi | Quotations + Billing | ยอดเสนอ `Quotation` (ผ่าน `Qt_Quotation`) ยอดบิล `tblInvoice` / `tblDelivery` (ผ่าน `St_ItemTrack`, `v_CL_Invoice`, `v_Ac_OpenInvoice`) สกอร์การ์ด บันทึกเหตุการณ์ ไม่มีตารางเดิม : เก็บเองใน `Kpi_*` `Crm_Activity` | — |
| training | ไม่มีสมุดขายหลักสูตร | ขายหลักสูตรให้ลูกค้า (หลักสูตร รุ่น ลงทะเบียน ผู้เรียน ใบประกาศ วิทยากร) ไม่มีตารางเดิม : เก็บเองใน `Tr_*` · วิทยากรภายในผูก `Tr_Trainer.TechId` → `Technical` แล้วแสดง `Traning` + `tbEducation` เดิมเป็นหลักฐานคุณสมบัติ (อ่านอย่างเดียว, `/api/training/staff`) · ใบเสนอราคา Training Fee เดิมมีวิว `v_CL_TrainingQuotation` แต่ยังไม่ได้ใช้ในหน้าใด | `Traning` `tbEducation` = ประวัติอบรม / การศึกษาของพนักงาน ไม่ใช่การขายหลักสูตร |
| crm pipeline | ไม่มีสมุดนี้ | โอกาสขายไม่มีตารางเดิม : เก็บเองใน `Crm_Opportunity` `Crm_OppStage` `Crm_OppHist` (ผูกลูกค้าด้วย CustomerID เดิม) | — |
| crm สินค้า / สต็อก | ไม่มีสมุดนี้ | ทะเบียนสินค้า สต็อก ไม่มีตารางเดิม : เก็บเองใน `Pd_Product` `Pd_ProductAlias` `Pd_StockMove` · บรรทัดขายสินค้าในใบเสนอเดิมอ่านผ่าน `v_CL_ProductSaleLine` → `Pd_SaleLine` | — |
| ops | ไม่มีสมุดนี้ | เฝ้าระบบไม่มีตารางเดิม : เก็บเองใน `Sys_ModuleCheck` (`Ops_Monitor.sql`) | — |

- ทวงหนี้ งบประมาณ กระทบยอดธนาคาร ไม่มีตารางเดิม : เก็บในตารางของระบบนี้เอง
- sync `QuotationCost` : เพิ่มเฉพาะใบที่ยังไม่มีต้นทุนในระบบนี้ (ไม่ทับที่แก้แล้ว) · `CDComm` / `PDComm` ถือเป็น COM % ตามหน้าจอ Cost Details **ต้องยืนยันกับข้อมูลจริง** ถ้าเป็นจำนวนเงินต้องแก้
- sync `QuotationRemark` : ช่องทาง OTHER ผล `CALLAB` ("บันทึกจากโปรแกรมเดิม" ไม่อยู่ในตัวเลือกหน้าจอ) ไม่เพิ่มซ้ำ (QN + วันที่ + ข้อความ) ข้อความตัดที่ 500 ตัว
  บันทึกเหล่านี้นับใน KPI ที่ใช้ `Qt_FollowUpLog` (เช่น AD_OSR ติดตามหลังออกหน้างาน 14 วัน และงานติดตามของเซลล์) เหมือนบันทึกในระบบนี้
- `tblCommission` = ค่าคอมที่จ่ายให้ผู้ติดต่อฝั่งลูกค้า (ชื่อ เบอร์ บัญชีธนาคาร) ไม่ใช่โครงเดียวกับ `Cus_Commission` (ตัวแทน → ลูกค้าปลายทาง) จึงยังไม่ย้าย ต้องตัดสินใจว่าจะเก็บหรือไม่ · **ตัดสินแล้ว** : ไม่ย้ายเข้า `Cus_Commission` อ่านอย่างเดียวผ่าน `v_CL_Commission` (ขั้น 45) แสดงแยกที่หน้าค่าคอม
- `tblTracking` = เวลาเข้า/ออกแต่ละแผนก (Rec Job Lab CS TM QA INV + StepP01..) ต่อ OrderNo ต่อเข้าหน้าสถานะแล้ว (ขั้น 44 `Status_DeptTrack.sql` : 7 แผนก ชื่อ TM ถือเป็นตรวจทางเทคนิค ต้องยืนยัน) · StepP / StepP01..12 ยังไม่รู้ความหมาย ยังไม่ใช้ · ฐานทดสอบไม่มีข้อมูล

## แนวทางที่เสนอ

1. **ไม่แก้ตารางเดิม** เพราะโปรแกรมเดิมยังเขียนข้อมูลลงตารางเหล่านี้อยู่
2. **อ่านข้อมูลผ่าน View** ที่ join ตารางจริง (ตั้งชื่อ `v_` ตามระบบ) แทนตาราง staging / ข้อมูลตัวอย่าง
3. **ข้อมูลที่ฐานเดิมไม่มี** (สถานะงาน Recall, เหตุผลไม่ได้งาน, พักงาน, log ติดตาม ฯลฯ) เก็บในตารางเสริมที่ขึ้นต้น `Rc_ / Qt_ / St_ ...` เหมือนเดิม โดยใช้คีย์ของตารางจริงเป็นตัวเชื่อม (OrderNo, QuotationNo, CustomerID)

## 1) Recall

| ฟิลด์ในหน้าจอ (Recall Detail) | ตารางจริง.คอลัมน์ |
|---|---|
| Receive No. / Rec. Date | `Instrument.ReceiveNo`, `Instrument.ReceiveDate` |
| ลูกค้าผู้ส่ง (Sender) | `Instrument.CustomerID` → `Customer.CustomerName` |
| ชื่อบน Cert (End User) | `Instrument.CustomerIDCert` → `Customer.CustomerName` |
| Sale | `Customer.TechId` → `Technical.TechName` (หรือ `Quotation.CommercialID`) |
| QN / Quo. Cost | `Instrument.QuotationNo` → `Quotation.QuotationNo`, `Quotation.Qprice` (ราคาต่อเครื่อง: `QuotationItem.UPrice`) |
| Cal. ID | **ต้องยืนยัน**: `Instrument.CalLab` หรือ `Instrument.AssetNo` |
| Description | `Instrument.DescriptionName` (เป็นรหัส 9 ตัว) → `Description.DescriptionName` |
| Model / Manuf / Serial | `Instrument.Model`, `Instrument.Manuf`, `Instrument.SerialNo` |
| Cert No. / Cal Date | `Instrument.CertNo` → `History.CertNo`, `History.CalDate` |
| Due Date | `Instrument.NextDate` / `History.NextDate` (ช่วงห่าง `Instrument.CalInterval`) |
| New QN | `Instrument.QuotationNoNew` (ตรงกับคอลัมน์ New QN ใน Excel พอดี) |

- `sp_Rc_LoadFromStaging` เปลี่ยนเป็นอ่านจาก `Instrument + History + Customer + Quotation` ได้เลย ไม่ต้อง import Excel
- `TblRecall` ในฐานจริง **เป็น recall ของเครื่องมือมาตรฐานของแล็บเอง** (ผูกกับ `Stands.CalCode`) ไม่ใช่ recall ลูกค้า
- ยังต้องเก็บเอง: สถานะงานติดตาม (`Rc_RecallTask`), ประวัติสถานะ, log การติดต่อ, เหตุผลยกเลิก, log อีเมล

## 2) Quotation List + Quotation Calibration (+ Sales Tracking ที่รวมเข้ามา)

| หน้าจอ | ตารางจริง |
|---|---|
| หัวใบ (QN, ลูกค้า, Inquiry/Submit Date, Type, Subject, ราคา, สกุลเงิน, Sale, PO, Order, สถานะ, Revision) | `Quotation` (`QuotationNo`, `Company`=CustomerID, `NameCustomer`, `InquiryDate`, `SubmitDate`, `QuotationType`, `Subject`, `Qprice`, `Currency`, `CommercialID`/`EngBy`, `PONo`, `PODate`, `OrderNo`, `OrderReceive`, `StatusQ`, `Revision`) |
| Cover Letter (Project, Payment, Price Validity, Delivery, Reference, Discount, Commission) | `Quotation.Project/Payment/PriceValidity/DeliveryDate/DeliveryTo/Reference/ChkDiscount/Discount/ComName/ComRate` |
| รายการ (Calculation Items) | `QuotationItem` (Description, DescriptionId, Manuf, Model, Range, SerialNo, Qty, UPrice, UDiscount, TPrice, Chk17025...) |
| สถานะ/PO/Invoice/Forecast **รายบรรทัด** | `QuotationItem.Status, PONo, PODate, INVNo, INVDate, Forcast` (มีอยู่แล้ว ตรงกับที่ออกแบบไว้) |
| Cost Details / GP% | `QuotationCost` (CDTotalCost, PDTotalCost ...) |
| บันทึกติดตาม (Follow up) | `QuotationRemark` (DateRemark, ByRemark, NoteRemark) |
| Customer Request No. | `tblCustomerRQ` (CRNo, QuotationNo) + `tblCustomerRQItem` |
| Catalog / ราคากลาง | `Description` + `SubDescription` (Prices, LabNo, ProcedureNo) |
| เลขเอกสาร | `tblFormNo.FormQNNo` |

- ยังต้องเก็บเอง: เหตุผลไม่ได้งาน, ประวัติเปลี่ยนสถานะ, ตัวเชื่อม QN ↔ งาน Recall, สำเนา revision ก่อนแก้
- `Quotation.DueDate` เป็นข้อความ 150 ตัว ไม่ใช่วันที่

## 3) Sales Dashboard (Sales Manager, GM, MD เท่านั้น)

- ยอดเสนอ / ยอดได้งาน / forecast: `Quotation` + `QuotationItem`
- ยอดออกบิลจริง: `tblInvoice` (+ `tblInvoiceList.OrderNo` → `Instrument`), ลดหนี้ `tblCreditNote`
- นับเฉพาะ Subject 4 ค่าทางธุรกิจ **ไม่นับ Rental** → ต้องดูค่าจริงใน `Quotation.Subject`
- สิทธิ์: ใช้ `PassWord.Level` หรือ `Technical.Position` / `Technical.UserGroupName` แทน `Sys_UserRole`

## 4) Status Checking

| ขั้น | ตารางจริง |
|---|---|
| รับเครื่อง (RECV) | `Instrument.ReceiveNo/ReceiveDate/ReceiveBy` |
| เปิด WO (INLAB) | `Workorder.WorkOrder/DateIssue/StartDate` (join `OrderNo`) |
| สอบเทียบ / ออก Cert | `History.CalDate`, `History.DateIssue`, `Instrument.FinishDate` |
| ส่งคืน | `Instrument.IssueNo` → `tblDelivery.IssueDate` |
| Invoice | `tblInvoiceList.OrderNo` → `tblInvoice.InvoiceNo/Date_out` |
| Invoice (IV) | `Instrument.Invoice/InvoiceDate` (สำรอง `tblDelivery.IssueNo` ที่ขึ้นต้น IV) |
| ใบกำกับภาษี/ใบเสร็จ (RV) = PAID | `tblInvoice` (InvoiceNo = RV..., RefNo = IV...) ตรงกับรายงาน Tax. Invoice Status เดิม |
| วางบิล | `tblBillList` → `tblBill` |
| Timeline รายแผนก | `tblTracking` (Rec/Job/Lab/CS/TM/QA/INV + วันที่ Finish) มีอยู่แล้ว 1:1 กับ OrderNo |

- `sp_St_SyncFromSources` ที่ใส่ชื่อตารางสมมติไว้ (`Lab_ReceiveItem`, `Lab_WorkOrder` ...) เปลี่ยนเป็นตารางข้างบนได้ทั้งหมด หรือทำเป็น View ไม่ต้อง sync เลย
- ยังต้องเก็บเอง: เหตุผลพักงาน (`St_HoldReason`) และหมายเหตุ
- **แก้แผน:** RV อยู่ใน `tblInvoice` (ดูจากรายงาน Tax. Invoice Status ใน `ข้อมูลรวม`) จึงใช้การมี RV เป็นสถานะ PAID แทน `PayMoney = 1`

## 5) Customer Master

- ลูกค้า: `Customer` (CustomerID, CustomerNo, ชื่อไทย/อังกฤษ, ที่อยู่, TaxNo, BranchName, CustomerType, ClientType, TechId=Sale, CustomerStatus)
- ผู้ติดต่อ: `Contact` (ไม่มีคอลัมน์ CustomerID ตรง ๆ น่าจะเป็น `IDnumber` ต้องยืนยัน)
- Customer Request: `tblCustomerReq` (Cert/Data/Onsite/Sticker/Special/Package)
- ค่าคอม Broker/Freelance: `tblCommission` + `tblCommissionList` + `tblCommmissionCond`
- ยังต้องเก็บเอง: ประเภท USER/BROKER/FREELANCE (หรือใช้ `CustomerType`), แผนก/หน่วยงาน, ความสัมพันธ์ Agent → End User, ประวัติ Sale ผู้ดูแล

## 6) Product & Stock

- ฐานจริง **ไม่มีตารางสินค้า/สต็อก**
- ใช้ร่วมได้: ผู้ขาย `tblSupplier`, PR/PO `tblPR/tblPRList/tblPO/tblPOList`, ตั้งหนี้ `tblPayable`, ขาย `Quotation` (Subject = Product)
- ตาราง `Pd_Product`, `Pd_StockMove` ฯลฯ ยังต้องสร้างใหม่

## 7) Training Management

- `Traning` / `tbEducation` ในฐานจริงคือ **ประวัติอบรมของพนักงาน** ไม่ใช่การขายคอร์สให้ลูกค้า
- ใช้ร่วมได้: วิทยากร = `Technical`, ลูกค้า = `Customer`, ขาย = `Quotation` (Subject = Training Fee)
- ตาราง `Tr_Course`, `Tr_Class`, `Tr_Registration` ฯลฯ ยังต้องสร้างใหม่

## คำถามที่ต้องยืนยันก่อนเขียน SQL จริง

> รัน `Database/PreInstall_Check.sql` บนฐานจริง (อ่านอย่างเดียว) ได้คำตอบข้อ 2, 3, 5 รายชื่อเซลล์จริงแทน sales A / sales B และ AgentNo ของ Broker_Mapping ในครั้งเดียว

1. ~~รูปแบบวันที่~~ **ยืนยันแล้ว: ปี ค.ศ.** (ฟังก์ชัน `fn_CL_Date` รองรับ dd/MM/yyyy และ yyyy-MM-dd)
2. Cal. ID: ใช้ `Instrument.CalLab` ไปก่อน (Cal. ID ในข้อมูล Recall ยาวไม่เกิน 10 ตัว ใส่ช่อง 15 ตัวได้พอดี) ยังรอตรวจกับข้อมูลจริง
3. Subject ที่นับยอดขาย: ใช้ Calibration Fee, Repair Fee, Training Fee, Product Sale (ตาราง `CL_SalesSubject` แก้ได้) ยังรอตรวจตัวสะกดจริง
4. ~~Contact~~ **ยืนยันแล้ว: ผูกด้วย `IDnumber`**
5. ฐานจริงเป็น SQL Server เวอร์ชันไหน (สคริปต์เดิมใช้ `CREATE OR ALTER` ต้อง 2016 SP1 ขึ้นไป)

ทางที่เร็วที่สุด: รัน `SELECT TOP 20 *` ของ `Instrument`, `History`, `Quotation`, `QuotationItem`, `Customer` แล้ว export เป็น Excel ส่งมา

## สิ่งที่พบเพิ่มจากการศึกษาทั้งโฟลเดอร์

- **Sales Tracking** ไม่ต้องทำแยก รวมเข้า Quotation List + Quotation Calibration (ตาม Notes.txt)
- **Quotation Status** (ภาพหน้าจอเดิม) Subject มี 5 ค่า: Calibration Fee, Repair Fee, Rental Fee, Training Fee, Product Sale ตรงกับที่ตั้งไว้ (นับยอด 4 ค่า ไม่นับ Rental)
- **Inv Status.XLSX** แยกยอด IV ตาม 4 Subject และ Customer Type (End Users / Broker) ใช้ทำยอดขายจริงใน Sales Dashboard ได้
- **Instrument Detail** (ภาพหน้าจอเดิม) = ประวัติราคาตามรุ่น จาก `QuotationItem` → `v_CL_PriceHistory`
- **Status Checking เดิม** มี Cal. ID ขึ้นต้น SALE/SEAL = สินค้าที่ขายผ่านการรับเข้า → `v_CL_ProductSaleInstrument` ใช้ทำประวัติขายสินค้า
- **Customer.XLSX** ช่อง Type มี End Users / Broker และชื่อบริษัทมีเลขนำหน้า (1Charoen...) ตรงกับที่ Customer_Design ออกแบบ Cus_Group ไว้
- **Broker_Mapping.xlsx** (135 ลูกค้า, 26 Agent) ยังรอเติม AgentNo ก่อนนำเข้า Cus_AgentLink
- **Summary Report** รายงานทั้งหมดย้ายไปอยู่ใน Sales Dashboard (ส่วน "รายงานยอดขาย") แล้ว ลบโฟลเดอร์เดิมแล้ว
- **Sales KPI** อยู่ในโฟลเดอร์ `Sales KPI` เปิดเป็นแท็บ "KPI เซลล์" ใน Sales Dashboard ทะเบียนเซลล์ใช้ `Kpi_SalesPerson` ที่เดียว (ดึงจาก `Technical`)
