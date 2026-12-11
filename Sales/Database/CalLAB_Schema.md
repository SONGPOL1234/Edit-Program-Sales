# CalLAB · พจนานุกรมฐานข้อมูลเดิม (dbo)

> สกัดจาก [CalLAB_Schema_Atlas.html](CalLAB_Schema_Atlas.html) (แผนผังแบบ interactive) · การจับคู่กับหน้าจอใหม่ดู [CalLAB_Mapping.md](CalLAB_Mapping.md)

**94 ตาราง · 1176 คอลัมน์ · 101 ความสัมพันธ์** (FK ประกาศจริง 2, อนุมานจากชื่อคอลัมน์ 99)

## ข้อสังเกตสำคัญ

- **FK จริงมีแค่ 2 ตัว**: `QuotationItem.QuotationNo` และ `QuotationRemark.QuotationNo` → `Quotation.QuotationNo` ที่เหลือเป็นการอนุมาน ต้อง join เองและข้อมูลอาจไม่ครบคู่ (orphan)
- **คีย์เชื่อมเป็นรหัสข้อความ ไม่ใช่ ID ตัวเลข**: `QuotationNo`, `OrderNo`, `CustomerID`, `TechId`, `CalCode`, `DescriptionId`, `SuppID`, `PONo`, `PRNo`
- **67 ตารางไม่มี Primary Key** (รวม `Stands`, `QuotationItem`, `tblInvoice`, `tblSupplier`, `Workorder`) ระวังแถวซ้ำ
- **วันที่เก็บเป็นข้อความ 35 คอลัมน์** (`NVARCHAR(10)` ฯลฯ) เช่น `Quotation.SubmitDate/ReceiveDate`, `Instrument.ReceiveDate/NextDate/FinishDate`, `History.CalDate/NextDate`, `Stands.CalDate/DateDue` ต้องแปลงก่อนเทียบ/เรียง · `Quotation.DueDate` เป็นข้อความ 150 ตัว
- **ความยาวคอลัมน์คู่ join ไม่ตรงกัน 26 คู่** เช่น `Workorder.TechId` 90 vs `Technical.TechId` 5, `tblPO.PRNo` 40 vs `tblPR.PRNo` 10, `DescriptionId` 8 vs 9 → ใช้ `LTRIM/RTRIM` และระวัง implicit conversion
- **ตารางศูนย์กลาง** (จำนวนเส้นเชื่อม): Instrument 15, Technical 13, Stands 12, Quotation 11, Customer 11, tblSupplier 9, History 7
- **1:1**: `QuotationCost`↔`Quotation`, `tblCustomerReq`↔`Customer`, `tblTracking`↔`Instrument` (ผ่าน OrderNo)
- **ตารางโดดเดี่ยว 19 ตัว** (ไม่มีเส้นเชื่อม): ตั้งค่า/เลขเอกสาร (`tblFormNo`, `tblControlNo`, `tblCompany`, `tblTMSetting`), สำรอง (`Description_BK`, `SubDescription_BK`), ขยะ (`Paste Errors`) ฯลฯ
- **`TblRecall` = recall เครื่องมือมาตรฐานของแล็บเอง** (ผูก `Stands.CalCode`) ไม่ใช่ recall ลูกค้า · ชื่อสะกดผิดที่ต้องพิมพ์ตามจริง: `tblCommmissionCond` (m 3 ตัว), `Traning`, `Mantan`, `Acces`, `Manufac`, `Technical.TerminatonDate`, `Procedure.RevissionDate`
- ระบบเงินเดือน/สิทธิ์: ผู้ใช้อยู่ที่ `Technical` (+ `PassWord.Level`, `tblUserGroup`)

## กลุ่มตาราง (Domains)

| # | กลุ่ม | ความหมาย | ตาราง |
|---|---|---|---|
| 1 | Customers & Sales | ลูกค้า ผู้ติดต่อ คำขอ และค่าคอมมิชชัน | `Customer`, `tblCustomerReq`, `tblCustomerRQ`, `tblCustomerRQItem`, `Contact`, `tblCommission`, `tblCommissionList`, `tblCommmissionCond`, `tblAddressReport` |
| 2 | Quotations | ใบเสนอราคา รายการ ต้นทุน และการยืนยันคำสั่งซื้อ | `Quotation`, `QuotationItem`, `QuotationRemark`, `QuotationCost`, `OrderConfirm`, `tblCurrency` |
| 3 | Billing & Receivables | ใบส่งของ ใบแจ้งหนี้ ใบวางบิล และใบลดหนี้ | `tblInvoice`, `tblInvoiceList`, `tblInvoiceItem`, `tblBill`, `tblBillList`, `tblDelivery`, `tblDeliveryItem`, `tblCreditNote`, `tblCreditNoteItem`, `tblWHTax` |
| 4 | People & Payroll | พนักงาน สิทธิ์ใช้งาน การฝึกอบรม และเงินเดือน | `Technical`, `PassWord`, `tblUserGroup`, `tblPL`, `tbEducation`, `Traning`, `JobDescription`, `tblSalary`, `Product_R`, `ProductR`, `JobNumber`, `tblBonus`, `tblCalendar` |
| 5 | Calibration Workflow | รับเครื่องมือ สั่งงาน ติดตามสถานะ และออกใบรับรอง | `Instrument`, `History`, `HistoryStand`, `Workorder`, `tblTracking`, `Report`, `Procedure`, `tblLabName`, `tblHistoryEnv`, `tblResult`, `tblResultType`, `tblStatus` |
| 6 | Standards & Equipment | เครื่องมือมาตรฐาน การสอบกลับ และการบำรุงรักษา | `Stands`, `tblStandTrace`, `tblTrace`, `Acces`, `Accessories`, `Visuals`, `CheckList`, `Mantan`, `ScheduleStandard`, `TblRecall`, `tblTMSetting` |
| 7 | System & Settings | การตั้งค่าระบบ เลขเอกสาร และข้อมูลบริษัท | `tblCompany`, `tblFormNo`, `tblControlNo`, `tblFunction`, `FunctionName`, `Pass`, `Groups`, `Paste Errors` |
| 8 | Catalog & Master Data | รายการบริการ ราคา ผู้ผลิต และหน่วย | `Description`, `SubDescription`, `Manufac`, `tblUnit`, `AccessDescription`, `tblTermPayment`, `tblBankName`, `Description_BK`, `SubDescription_BK` |
| 9 | Procurement & Payables | ผู้ขาย PR/PO ค่าใช้จ่าย การจ่ายเงิน และงานส่งช่วง | `tblSupplier`, `tblPR`, `tblPRList`, `tblPO`, `tblPOList`, `tblPayable`, `tblPaymentV`, `tblPaymentVList`, `tblCheque`, `tblIExpenses`, `tblEExpenses`, `tblExpMainData`, `tblExpSubData`, `tblExpData`, `tblSubContact`, `tblSubContactList` |

## ความสัมพันธ์ทั้งหมด (ลูก.คอลัมน์ → แม่.คอลัมน์)

### Customers & Sales

| ลูก | → แม่ | ชนิด |
|---|---|---|
| `Customer.TechId` | `Technical.TechId` | อนุมาน · N:1 |
| `tblCustomerReq.CustomerID` | `Customer.CustomerID` | อนุมาน · 1:1 |
| `tblCustomerRQ.CustomerID` | `Customer.CustomerID` | อนุมาน · N:1 |
| `tblCustomerRQ.QuotationNo` | `Quotation.QuotationNo` | อนุมาน · N:1 |
| `tblCustomerRQItem.CRID` | `tblCustomerRQ.CRID` | อนุมาน · N:1 |
| `tblCommission.CustomerNo` | `Customer.CustomerNo` | อนุมาน · N:1 |
| `tblCommissionList.CommNo` | `tblCommission.CommNo` | อนุมาน · N:1 |
| `tblCommission.CondTypeNo` | `tblCommmissionCond.CondTypeNo` | อนุมาน · N:1 |

### Quotations

| ลูก | → แม่ | ชนิด |
|---|---|---|
| `QuotationItem.QuotationNo` | `Quotation.QuotationNo` | FK จริง · N:1 |
| `QuotationRemark.QuotationNo` | `Quotation.QuotationNo` | FK จริง · N:1 |
| `QuotationItem.QuotationID` | `Quotation.QuotationID` | อนุมาน · N:1 |
| `QuotationRemark.QuotationID` | `Quotation.QuotationID` | อนุมาน · N:1 |
| `OrderConfirm.QuotationID` | `Quotation.QuotationID` | อนุมาน · N:1 |
| `QuotationCost.QuotationNo` | `Quotation.QuotationNo` | อนุมาน · 1:1 |
| `Quotation.Currency` | `tblCurrency.Currency` | อนุมาน · N:1 |
| `Quotation.TechnicalID` | `Technical.TechId` | อนุมาน · N:1 |
| `QuotationItem.DescriptionId` | `Description.DescriptionId` | อนุมาน · N:1 |

### Billing & Receivables

| ลูก | → แม่ | ชนิด |
|---|---|---|
| `tblDelivery.CustomerID` | `Customer.CustomerID` | อนุมาน · N:1 |
| `tblDelivery.QuotationNo` | `Quotation.QuotationNo` | อนุมาน · N:1 |
| `tblDeliveryItem.IssueNo` | `tblDelivery.IssueNo` | อนุมาน · N:1 |
| `tblInvoice.CustomerID` | `Customer.CustomerID` | อนุมาน · N:1 |
| `tblInvoice.BankName` | `tblBankName.BankName` | อนุมาน · N:1 |
| `tblInvoiceList.InvoiceNo` | `tblInvoice.InvoiceNo` | อนุมาน · N:1 |
| `tblInvoiceList.OrderNo` | `Instrument.OrderNo` | อนุมาน · N:1 |
| `tblInvoiceItem.InvoiceNo` | `tblInvoice.InvoiceNo` | อนุมาน · N:1 |
| `tblBill.CustomerID` | `Customer.CustomerID` | อนุมาน · N:1 |
| `tblBillList.BillNo` | `tblBill.BillNo` | อนุมาน · N:1 |
| `tblBillList.InvoiceNo` | `tblInvoice.InvoiceNo` | อนุมาน · N:1 |
| `tblCreditNote.CustomerID` | `Customer.CustomerID` | อนุมาน · N:1 |
| `tblCreditNoteItem.CreditNoteNo` | `tblCreditNote.CreditNoteNo` | อนุมาน · N:1 |

### People & Payroll

| ลูก | → แม่ | ชนิด |
|---|---|---|
| `PassWord.TechID` | `Technical.TechId` | อนุมาน · N:1 |
| `Technical.PLID` | `tblPL.PLID` | อนุมาน · N:1 |
| `Technical.UserGroupName` | `tblUserGroup.UserGroupName` | อนุมาน · N:1 |
| `tbEducation.TechId` | `Technical.TechId` | อนุมาน · N:1 |
| `Traning.TechId` | `Technical.TechId` | อนุมาน · N:1 |
| `JobDescription.TechId` | `Technical.TechId` | อนุมาน · N:1 |
| `tblSalary.TechId` | `Technical.TechId` | อนุมาน · N:1 |
| `Product_R.TechId` | `Technical.TechId` | อนุมาน · N:1 |
| `ProductR.TechId` | `Technical.TechId` | อนุมาน · N:1 |
| `Product_R.JobNo` | `JobNumber.JobNo` | อนุมาน · N:1 |
| `ProductR.JobNo` | `JobNumber.JobNo` | อนุมาน · N:1 |

### Calibration Workflow

| ลูก | → แม่ | ชนิด |
|---|---|---|
| `Instrument.CustomerID` | `Customer.CustomerID` | อนุมาน · N:1 |
| `Instrument.QuotationNo` | `Quotation.QuotationNo` | อนุมาน · N:1 |
| `Instrument.IssueNo` | `tblDelivery.IssueNo` | อนุมาน · N:1 |
| `Instrument.CertNo` | `History.CertNo` | อนุมาน · N:1 |
| `Instrument.LabNo` | `tblLabName.LabNo` | อนุมาน · N:1 |
| `Instrument.ReportNo` | `Report.ReportNo` | อนุมาน · N:1 |
| `Instrument.ProcedureNo` | `Procedure.ProcedureID` | อนุมาน · N:1 |
| `Instrument.Manuf` | `Manufac.Manuf` | อนุมาน · N:1 |
| `Instrument.Unit` | `tblUnit.Unit` | อนุมาน · N:1 |
| `Instrument.TermPayment` | `tblTermPayment.TermPayment` | อนุมาน · N:1 |
| `Workorder.OrderNo` | `Instrument.OrderNo` | อนุมาน · N:1 |
| `Workorder.TechId` | `Technical.TechId` | อนุมาน · N:1 |
| `tblTracking.OrderNo` | `Instrument.OrderNo` | อนุมาน · 1:1 |
| `History.OrderNo` | `Instrument.OrderNo` | อนุมาน · N:1 |
| `History.CustomerID` | `Customer.CustomerID` | อนุมาน · N:1 |
| `History.TechID` | `Technical.TechId` | อนุมาน · N:1 |
| `History.ReportID` | `Report.ReportNo` | อนุมาน · N:1 |
| `History.ProcedureID` | `Procedure.ProcedureID` | อนุมาน · N:1 |
| `HistoryStand.CertNo` | `History.CertNo` | อนุมาน · N:1 |
| `HistoryStand.StandID` | `Stands.CalCode` | อนุมาน · N:1 |
| `tblResult.ResultTypeID` | `tblResultType.ResultTypeID` | อนุมาน · N:1 |

### Standards & Equipment

| ลูก | → แม่ | ชนิด |
|---|---|---|
| `Stands.DescriptionId` | `Description.DescriptionId` | อนุมาน · N:1 |
| `Stands.CustomerId` | `Customer.CustomerID` | อนุมาน · N:1 |
| `Stands.Manuf` | `Manufac.Manuf` | อนุมาน · N:1 |
| `tblStandTrace.StandID` | `Stands.CalCode` | อนุมาน · N:1 |
| `tblStandTrace.Trace` | `tblTrace.Trace` | อนุมาน · N:1 |
| `Acces.CalCode` | `Stands.CalCode` | อนุมาน · N:1 |
| `Accessories.CalCode` | `Stands.CalCode` | อนุมาน · N:1 |
| `Visuals.CalCode` | `Stands.CalCode` | อนุมาน · N:1 |
| `CheckList.CalCode` | `Stands.CalCode` | อนุมาน · N:1 |
| `CheckList.IssueNo` | `tblDelivery.IssueNo` | อนุมาน · N:1 |
| `Mantan.CalCode` | `Stands.CalCode` | อนุมาน · N:1 |
| `Mantan.SuppID` | `tblSupplier.SuppID` | อนุมาน · N:1 |
| `ScheduleStandard.CalCode` | `Stands.CalCode` | อนุมาน · N:1 |
| `TblRecall.CalCode` | `Stands.CalCode` | อนุมาน · N:1 |

### Catalog & Master Data

| ลูก | → แม่ | ชนิด |
|---|---|---|
| `SubDescription.DescriptionId` | `Description.DescriptionId` | อนุมาน · N:1 |
| `SubDescription.LabNo` | `tblLabName.LabNo` | อนุมาน · N:1 |
| `SubDescription.ProcedureNo` | `Procedure.ProcedureID` | อนุมาน · N:1 |

### Procurement & Payables

| ลูก | → แม่ | ชนิด |
|---|---|---|
| `tblPR.SuppID` | `tblSupplier.SuppID` | อนุมาน · N:1 |
| `tblPR.ExpCode` | `tblExpData.ExpCode` | อนุมาน · N:1 |
| `tblPRList.PRNo` | `tblPR.PRNo` | อนุมาน · N:1 |
| `tblPO.SuppID` | `tblSupplier.SuppID` | อนุมาน · N:1 |
| `tblPO.PRNo` | `tblPR.PRNo` | อนุมาน · N:1 |
| `tblPOList.PONo` | `tblPO.PONo` | อนุมาน · N:1 |
| `tblPayable.SuppID` | `tblSupplier.SuppID` | อนุมาน · N:1 |
| `tblPayable.PoNo` | `tblPO.PONo` | อนุมาน · N:1 |
| `tblPayable.ExpCode` | `tblExpData.ExpCode` | อนุมาน · N:1 |
| `tblPaymentV.SuppID` | `tblSupplier.SuppID` | อนุมาน · N:1 |
| `tblPaymentVList.PaymentNo` | `tblPaymentV.PaymentNo` | อนุมาน · N:1 |
| `tblPaymentVList.PoNo` | `tblPO.PONo` | อนุมาน · N:1 |
| `tblCheque.SuppID` | `tblSupplier.SuppID` | อนุมาน · N:1 |
| `tblIExpenses.SuppID` | `tblSupplier.SuppID` | อนุมาน · N:1 |
| `tblIExpenses.ExpCode` | `tblExpData.ExpCode` | อนุมาน · N:1 |
| `tblEExpenses.ExpCode` | `tblExpData.ExpCode` | อนุมาน · N:1 |
| `tblExpSubData.ExpMainCode` | `tblExpMainData.ExpMainCode` | อนุมาน · N:1 |
| `tblExpData.ExpSubCode` | `tblExpSubData.ExpSubCode` | อนุมาน · N:1 |
| `tblSubContact.SuppID` | `tblSupplier.SuppID` | อนุมาน · N:1 |
| `tblSubContactList.SubContNo` | `tblSubContact.SubContNo` | อนุมาน · N:1 |
| `tblSubContactList.OrderNo` | `Instrument.OrderNo` | อนุมาน · N:1 |
| `tblSupplier.BankName` | `tblBankName.BankName` | อนุมาน · N:1 |

## คอลัมน์รายตาราง

สัญลักษณ์: **PK** = primary key · **NN** = ธงในแผนผัง (น่าจะเป็น NOT NULL) · **ID** = identity

### Customers & Sales · ลูกค้า ผู้ติดต่อ คำขอ และค่าคอมมิชชัน

#### `Customer`

PK: `CustomerID` · 55 คอลัมน์ · ชี้ไป: Technical · ถูกอ้างโดย: tblCustomerReq, tblCustomerRQ, tblCommission, Instrument, History, Stands, tblDelivery, tblInvoice, tblBill, tblCreditNote

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CustomerID` | NVARCHAR(15) | PK NN |
| `CustomerNo` | NVARCHAR(25) |  |
| `CustomerName` | NVARCHAR(120) |  |
| `CustomerNameEng` | NVARCHAR(120) |  |
| `Address` | NVARCHAR(255) |  |
| `AddressEng` | NVARCHAR(255) |  |
| `PhoneNo` | NVARCHAR(55) |  |
| `FaxNo` | NVARCHAR(55) |  |
| `ContactName` | NVARCHAR(80) |  |
| `ClientType` | NVARCHAR(15) |  |
| `Prefix` | NVARCHAR(10) |  |
| `Position` | NVARCHAR(60) |  |
| `Department` | NVARCHAR(100) |  |
| `Note` | NTEXT |  |
| `TaxNo` | NVARCHAR(25) |  |
| `BranchName` | NVARCHAR(150) |  |
| `Condition1` | NVARCHAR(250) |  |
| `Condition2` | NVARCHAR(250) |  |
| `ConditionFile` | NVARCHAR(250) |  |
| `CustomerType` | NVARCHAR(15) | NN |
| `CustomerStatus` | BIT | NN |
| `ListOfBill` | NVARCHAR(150) | NN |
| `ListOfCheque` | NVARCHAR(150) | NN |
| `CustomerWebsite` | NVARCHAR(80) | NN |
| `CustomerEmail` | NVARCHAR(80) | NN |
| `RequestTechData` | NVARCHAR(250) | NN |
| `AddressAccount` | NVARCHAR(255) |  |
| `PaymentQuo` | NVARCHAR(150) |  |
| `TechId` | NVARCHAR(5) | NN → Technical.TechId |
| `Map` | NVARCHAR(150) | NN |
| `DiscountP` | FLOAT | NN |
| `ConfirmOrder` | NVARCHAR(50) | NN |
| `DeliveryBy` | NVARCHAR(50) | NN |
| `CreditCash` | BIT | NN |
| `CreditCredit` | BIT | NN |
| `CreditCheque` | BIT | NN |
| `PaybyCash` | BIT | NN |
| `PaybyCheque` | BIT | NN |
| `PaybyBankTransfer` | BIT | NN |
| `Bankname` | NVARCHAR(80) | NN |
| `BankID` | NVARCHAR(20) | NN |
| `QualitySystem1` | BIT | NN |
| `QualitySystem2` | BIT | NN |
| `QualitySystem3` | BIT | NN |
| `QualitySystem4` | BIT | NN |
| `QualitySystem5` | BIT | NN |
| `QualitySystem6` | BIT | NN |
| `QualitySystem7` | BIT | NN |
| `QualitySystem8` | BIT | NN |
| `QualitySystem9` | BIT | NN |
| `QualitySystem10` | BIT | NN |
| `QualitySystem11` | BIT | NN |
| `QualitySystem12` | BIT | NN |
| `QualityRemark` | NVARCHAR(150) | NN |
| `QualityFile` | NVARCHAR(150) | NN |

#### `tblCustomerReq`

PK: `CustomerID` · 63 คอลัมน์ · ชี้ไป: Customer

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CustomerID` | NVARCHAR(15) | PK NN → Customer.CustomerID |
| `Cert00` | BIT | NN |
| `Cert01` | BIT | NN |
| `Cert02` | BIT | NN |
| `Cert03` | BIT | NN |
| `Cert04` | BIT | NN |
| `Cert05` | BIT | NN |
| `Cert06` | BIT | NN |
| `Cert07` | BIT | NN |
| `Data00` | BIT | NN |
| `Data01` | BIT | NN |
| `Data02` | BIT | NN |
| `Data03` | BIT | NN |
| `Data04` | BIT | NN |
| `Data05` | BIT | NN |
| `Data06` | BIT | NN |
| `Data07` | BIT | NN |
| `Data08` | BIT | NN |
| `Data09` | BIT | NN |
| `Data10` | BIT | NN |
| `Data11` | BIT | NN |
| `Onsite00` | BIT | NN |
| `Onsite01` | BIT | NN |
| `Onsite02` | BIT | NN |
| `Onsite03` | BIT | NN |
| `Onsite04` | BIT | NN |
| `Onsite05` | BIT | NN |
| `Sticker00` | BIT | NN |
| `Sticker01` | BIT | NN |
| `Sticker02` | BIT | NN |
| `Sticker03` | BIT | NN |
| `Sticker04` | BIT | NN |
| `Sticker05` | BIT | NN |
| `Sticker06` | BIT | NN |
| `Sticker07` | BIT | NN |
| `Special00` | BIT | NN |
| `Special01` | BIT | NN |
| `Special02` | BIT | NN |
| `Special03` | BIT | NN |
| `Special04` | BIT | NN |
| `Special05` | BIT | NN |
| `Special06` | BIT | NN |
| `Special07` | BIT | NN |
| `Special08` | BIT | NN |
| `Special09` | BIT | NN |
| `Special10` | BIT | NN |
| `Special11` | BIT | NN |
| `Package00` | BIT | NN |
| `Package01` | BIT | NN |
| `Package02` | BIT | NN |
| `Package03` | BIT | NN |
| `Package04` | BIT | NN |
| `Package05` | BIT | NN |
| `CertReq` | NVARCHAR(1500) | NN |
| `DataReq` | NVARCHAR(1500) | NN |
| `OnsiteReq` | NVARCHAR(1500) | NN |
| `StickerReq` | NVARCHAR(1500) | NN |
| `SpecialReq` | NVARCHAR(1500) | NN |
| `PackageReq` | NVARCHAR(1500) | NN |
| `AttachFile1` | NVARCHAR(500) | NN |
| `AttachFile2` | NVARCHAR(500) | NN |
| `MemberID` | NVARCHAR(20) | NN |
| `MemReg` | BIT | NN |

#### `tblCustomerRQ`

PK: `CRID` · 5 คอลัมน์ · ชี้ไป: Customer, Quotation · ถูกอ้างโดย: tblCustomerRQItem

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CRID` | NVARCHAR(15) | PK NN |
| `CRDate` | DATETIME |  |
| `CustomerID` | NVARCHAR(15) | → Customer.CustomerID |
| `CRNo` | NVARCHAR(15) |  |
| `QuotationNo` | NVARCHAR(80) | → Quotation.QuotationNo |

#### `tblCustomerRQItem`

PK: — ไม่มี · 6 คอลัมน์ · ชี้ไป: tblCustomerRQ

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CRID` | NVARCHAR(15) | → tblCustomerRQ.CRID |
| `ItemNo` | INT |  |
| `Description` | NVARCHAR(150) |  |
| `Manuf` | NVARCHAR(150) |  |
| `Model` | NVARCHAR(100) |  |
| `SerialNo` | NVARCHAR(50) |  |

#### `Contact`

PK: `ContactID` · 11 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `ContactID` | INT | PK ID |
| `IDnumber` | NVARCHAR(15) |  |
| `PrefixC` | NVARCHAR(10) |  |
| `FirstName` | NVARCHAR(150) |  |
| `LastName` | NVARCHAR(120) |  |
| `PositionC` | NVARCHAR(200) |  |
| `PhoneC` | NVARCHAR(100) |  |
| `FaxC` | NVARCHAR(100) |  |
| `PageC` | NVARCHAR(100) |  |
| `EmailC` | NVARCHAR(100) |  |
| `DefaultC` | BIT | NN |

#### `tblCommission`

PK: — ไม่มี · 16 คอลัมน์ · ชี้ไป: Customer, tblCommmissionCond · ถูกอ้างโดย: tblCommissionList

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CommNo` | NVARCHAR(15) | NN |
| `CustomerNo` | NVARCHAR(25) | NN → Customer.CustomerNo |
| `ContactName` | NVARCHAR(150) | NN |
| `ContactMobile` | NVARCHAR(80) | NN |
| `Date_Out` | DATETIME | NN |
| `CommMonth` | NVARCHAR(5) | NN |
| `CondTypeNo` | SMALLINT | NN → tblCommmissionCond.CondTypeNo |
| `CommPercent` | INT | NN |
| `CommVat` | FLOAT | NN |
| `VatPrice` | FLOAT | NN |
| `CommPrice` | FLOAT | NN |
| `TotalPrice` | FLOAT | NN |
| `GrandTotalPrice` | FLOAT | NN |
| `BankName` | NVARCHAR(100) | NN |
| `BankAddress` | NVARCHAR(20) | NN |
| `AccountName` | NVARCHAR(100) | NN |

#### `tblCommissionList`

PK: — ไม่มี · 5 คอลัมน์ · ชี้ไป: tblCommission

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CommNo` | NVARCHAR(15) | → tblCommission.CommNo |
| `ItemNo` | INT |  |
| `ListDate_Out` | DATETIME |  |
| `Description` | NVARCHAR(150) |  |
| `ListPrice` | FLOAT |  |

#### `tblCommmissionCond`

PK: — ไม่มี · 2 คอลัมน์ · ถูกอ้างโดย: tblCommission

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CondTypeNo` | SMALLINT | NN |
| `ConditionName` | NVARCHAR(100) | NN |

#### `tblAddressReport`

PK: — ไม่มี · 17 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CompanyNameThai` | NCHAR(150) |  |
| `CompanyNameEng` | NCHAR(150) |  |
| `Address1Thai` | NCHAR(100) |  |
| `Address2Thai` | NCHAR(100) |  |
| `Address3Thai` | NCHAR(100) |  |
| `Address1Eng` | NCHAR(100) |  |
| `Address2Eng` | NCHAR(100) |  |
| `Address3Eng` | NCHAR(100) |  |
| `TaxNo` | NCHAR(100) |  |
| `Address1Thai1` | NCHAR(100) |  |
| `Address2Thai1` | NCHAR(100) |  |
| `Address3Thai1` | NCHAR(100) |  |
| `Address1Eng1` | NCHAR(100) |  |
| `Address2Eng1` | NCHAR(100) |  |
| `Address3Eng1` | NCHAR(100) |  |
| `ChkDefault` | INT |  |
| `ChkDefault1` | INT |  |

### Quotations · ใบเสนอราคา รายการ ต้นทุน และการยืนยันคำสั่งซื้อ

#### `Quotation`

PK: `QuotationID` · 51 คอลัมน์ · ชี้ไป: tblCurrency, Technical · ถูกอ้างโดย: QuotationItem, QuotationRemark, OrderConfirm, QuotationCost, tblCustomerRQ, Instrument, tblDelivery

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `QuotationID` | INT | PK ID |
| `Item` | NVARCHAR(6) |  |
| `ReceiveDate` | NVARCHAR(10) |  |
| `RequestNo` | NVARCHAR(50) |  |
| `Company` | NVARCHAR(15) |  |
| `Subject` | NVARCHAR(150) |  |
| `QuotationType` | NVARCHAR(30) |  |
| `QuotationNo` | NVARCHAR(20) |  |
| `SubmitDate` | NVARCHAR(10) |  |
| `InquiryDate` | DATETIME |  |
| `Qprice` | FLOAT |  |
| `Currency` | NVARCHAR(10) | → tblCurrency.Currency |
| `EngBy` | NVARCHAR(90) |  |
| `OrderNo` | NVARCHAR(20) |  |
| `OrderReceive` | INT |  |
| `Revision` | INT |  |
| `StatusQ` | NVARCHAR(50) |  |
| `Remark` | NVARCHAR(550) | NN |
| `Project` | NVARCHAR(200) |  |
| `Payment` | NVARCHAR(150) |  |
| `DueDate` | NVARCHAR(150) |  |
| `Duration` | NVARCHAR(150) |  |
| `Scope` | NTEXT |  |
| `Document` | NTEXT |  |
| `Validity` | NTEXT |  |
| `Name` | NVARCHAR(120) |  |
| `NameCustomer` | NVARCHAR(120) |  |
| `Note` | NTEXT |  |
| `Reference` | NVARCHAR(150) |  |
| `ChkDiscount` | BIT | NN |
| `Discount` | FLOAT |  |
| `ComName` | NVARCHAR(80) |  |
| `ComTel` | NVARCHAR(50) |  |
| `ComRate` | INT |  |
| `Commission` | BIT | NN |
| `ReportName` | NVARCHAR(250) |  |
| `CommercialID` | NVARCHAR(5) |  |
| `TechnicalID` | NVARCHAR(5) | → Technical.TechId |
| `PaymentTerm` | BIT | NN |
| `AddressOffice` | INT |  |
| `PONo` | NVARCHAR(250) | NN |
| `PODate` | DATETIME |  |
| `chkRecall` | BIT | NN |
| `chkRef` | BIT | NN |
| `PriceValidity` | NVARCHAR(20) | NN |
| `DeliveryDate` | NVARCHAR(20) | NN |
| `DeliveryTo` | NVARCHAR(150) | NN |
| `ChequePost` | BIT | NN |
| `AttachPOFileName` | NVARCHAR(200) | NN |
| `AttachCNFileName` | NVARCHAR(200) | NN |
| `INVList` | NVARCHAR(200) | NN |

#### `QuotationItem`

PK: — ไม่มี · 26 คอลัมน์ · ชี้ไป: Quotation, Description

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `QuotationID` | INT | NN → Quotation.QuotationID |
| `QuotationNo` | NVARCHAR(20) | NN → Quotation.QuotationNo |
| `Item` | NVARCHAR(6) |  |
| `Description` | NVARCHAR(150) |  |
| `SerialNo` | NVARCHAR(30) |  |
| `Manuf` | NVARCHAR(150) |  |
| `Model` | NVARCHAR(100) |  |
| `Unit` | NVARCHAR(15) |  |
| `Range` | NVARCHAR(150) |  |
| `Qty` | INT |  |
| `UDiscount` | MONEY |  |
| `UPrice` | MONEY |  |
| `TPrice` | MONEY |  |
| `Check` | BIT | NN |
| `Remark` | NTEXT |  |
| `DescriptionId` | NVARCHAR(8) | → Description.DescriptionId |
| `Chk17025` | BIT | NN |
| `ChkSub` | INT | NN |
| `Chk17025_ANAB` | BIT | NN |
| `ChkCert` | BIT | NN |
| `Status` | NVARCHAR(80) | NN |
| `PONo` | NVARCHAR(50) | NN |
| `PODate` | DATETIME |  |
| `INVNo` | NVARCHAR(50) | NN |
| `INVDate` | DATETIME |  |
| `Forcast` | DATETIME |  |

#### `QuotationRemark`

PK: — ไม่มี · 6 คอลัมน์ · ชี้ไป: Quotation

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `QuotationID` | INT | → Quotation.QuotationID |
| `QuotationNo` | NVARCHAR(20) | → Quotation.QuotationNo |
| `ItemRemark` | SMALLINT |  |
| `DateRemark` | DATETIME |  |
| `ByRemark` | NVARCHAR(80) |  |
| `NoteRemark` | NTEXT |  |

#### `QuotationCost`

PK: `QuotationNo` · 29 คอลัมน์ · ชี้ไป: Quotation

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `QuotationNo` | NVARCHAR(20) | PK NN → Quotation.QuotationNo |
| `CDOnsiteDate` | DATETIME |  |
| `CDOnsiteArea` | NVARCHAR(150) | NN |
| `CDEngineerCostDay` | FLOAT | NN |
| `CDLeadCostDay` | FLOAT | NN |
| `CDOilCostKm` | FLOAT | NN |
| `CDTransCostTrip` | FLOAT | NN |
| `CDHotelCostDay` | FLOAT | NN |
| `CDEngineerStaff` | INT | NN |
| `CDLeadStaff` | INT | NN |
| `CDOilKm` | INT | NN |
| `CDTransTrip` | INT | NN |
| `CDHotelDay` | INT | NN |
| `CDEngineerCost` | FLOAT | NN |
| `CDLeadCost` | FLOAT | NN |
| `CDOilCost` | FLOAT | NN |
| `CDTransport` | NVARCHAR(150) | NN |
| `CDHotel` | NVARCHAR(150) | NN |
| `CDComm` | FLOAT | NN |
| `CDSubContract` | FLOAT | NN |
| `CDTotalCost` | FLOAT | NN |
| `CDOthers` | FLOAT | NN |
| `CDRemarks` | NVARCHAR(250) | NN |
| `PDCost` | FLOAT | NN |
| `PDComm` | FLOAT | NN |
| `PDVat` | FLOAT | NN |
| `PDOhers` | FLOAT | NN |
| `PDTotalCost` | FLOAT | NN |
| `PDRemarks` | NVARCHAR(250) | NN |

#### `OrderConfirm`

PK: — ไม่มี · 18 คอลัมน์ · ชี้ไป: Quotation

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `QuotationID` | INT | → Quotation.QuotationID |
| `QuotationNo` | NVARCHAR(20) |  |
| `Item` | NVARCHAR(6) |  |
| `Description` | NVARCHAR(150) |  |
| `Manuf` | NVARCHAR(150) |  |
| `Model` | NVARCHAR(100) |  |
| `Unit` | NVARCHAR(15) |  |
| `Range` | NVARCHAR(150) |  |
| `Qty` | INT |  |
| `UDiscount` | MONEY |  |
| `UPrice` | MONEY |  |
| `TPrice` | MONEY |  |
| `Check` | BIT | NN |
| `Remark` | NTEXT |  |
| `PoNo` | NVARCHAR(20) |  |
| `PoDate` | NVARCHAR(10) |  |
| `Invoice` | NVARCHAR(20) |  |
| `InvoiceDate` | NVARCHAR(10) |  |

#### `tblCurrency`

PK: — ไม่มี · 2 คอลัมน์ · ถูกอ้างโดย: Quotation

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CurrencyID` | NVARCHAR(1) |  |
| `Currency` | NVARCHAR(10) |  |

### Billing & Receivables · ใบส่งของ ใบแจ้งหนี้ ใบวางบิล และใบลดหนี้

#### `tblInvoice`

PK: — ไม่มี · 27 คอลัมน์ · ชี้ไป: Customer, tblBankName · ถูกอ้างโดย: tblInvoiceList, tblInvoiceItem, tblBillList

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `InvoiceNo` | NVARCHAR(15) |  |
| `Date_out` | DATETIME |  |
| `CustomerID` | NVARCHAR(15) | → Customer.CustomerID |
| `DiscountPrice` | FLOAT |  |
| `Vat` | INT |  |
| `VatPrice` | FLOAT |  |
| `TotalPrice` | FLOAT |  |
| `GrandTotalPrice` | FLOAT |  |
| `Cash` | BIT | NN |
| `Cheque` | BIT | NN |
| `Others` | BIT | NN |
| `OtherName` | NVARCHAR(50) |  |
| `ChequeNo` | NVARCHAR(20) |  |
| `ChequeDate` | DATETIME |  |
| `BankName` | NVARCHAR(50) | → tblBankName.BankName |
| `BranchName` | NVARCHAR(50) |  |
| `ChequeCost` | FLOAT |  |
| `Note` | NVARCHAR(150) |  |
| `RefNo` | NVARCHAR(150) |  |
| `Subject` | NVARCHAR(150) |  |
| `ChkDiscountUnit` | BIT | NN |
| `WHTax` | FLOAT |  |
| `WHTaxPrice` | FLOAT |  |
| `Transfers` | BIT | NN |
| `PayMoney` | BIT | NN |
| `DisableInv` | BIT | NN |
| `AccSignID` | NVARCHAR(5) | NN |

#### `tblInvoiceList`

PK: — ไม่มี · 6 คอลัมน์ · ชี้ไป: tblInvoice, Instrument

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `InvoiceNo` | NVARCHAR(15) | → tblInvoice.InvoiceNo |
| `ItemNo` | INT |  |
| `OrderNo` | NVARCHAR(20) | → Instrument.OrderNo |
| `Qty` | SMALLINT |  |
| `Price` | FLOAT |  |
| `Unit` | NVARCHAR(25) |  |

#### `tblInvoiceItem`

PK: — ไม่มี · 11 คอลัมน์ · ชี้ไป: tblInvoice

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `InvoiceNo` | NVARCHAR(15) | → tblInvoice.InvoiceNo |
| `ItemNo` | INT |  |
| `Description` | NVARCHAR(150) |  |
| `Manuf` | NVARCHAR(150) |  |
| `Model` | NVARCHAR(100) |  |
| `Unit` | NVARCHAR(15) |  |
| `Range` | NVARCHAR(150) |  |
| `Qty` | INT |  |
| `UDiscount` | MONEY |  |
| `UPrice` | MONEY |  |
| `TPrice` | MONEY |  |

#### `tblBill`

PK: — ไม่มี · 12 คอลัมน์ · ชี้ไป: Customer · ถูกอ้างโดย: tblBillList

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `BillNo` | NVARCHAR(15) |  |
| `Date_out` | DATETIME |  |
| `CustomerID` | NVARCHAR(15) | → Customer.CustomerID |
| `DiscountPrice` | FLOAT |  |
| `Vat` | INT |  |
| `VatPrice` | FLOAT |  |
| `TotalPrice` | FLOAT |  |
| `GrandTotalPrice` | FLOAT |  |
| `Note` | NTEXT |  |
| `RefNo` | NVARCHAR(150) |  |
| `BillPerson` | NVARCHAR(100) |  |
| `Date_bill` | DATETIME |  |

#### `tblBillList`

PK: — ไม่มี · 8 คอลัมน์ · ชี้ไป: tblBill, tblInvoice

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `BillNo` | NVARCHAR(15) | → tblBill.BillNo |
| `ItemNo` | INT |  |
| `InvoiceNo` | NVARCHAR(15) | → tblInvoice.InvoiceNo |
| `InvoiceDate` | DATETIME |  |
| `Description` | NVARCHAR(150) |  |
| `TotalPrice` | FLOAT |  |
| `GrandTotalPrice` | FLOAT |  |
| `WHTax` | FLOAT | NN |

#### `tblDelivery`

PK: `IssueNo` · 23 คอลัมน์ · ชี้ไป: Customer, Quotation · ถูกอ้างโดย: Instrument, CheckList, tblDeliveryItem

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `IssueNo` | NVARCHAR(15) | PK NN |
| `IssueDate` | DATETIME |  |
| `CustomerID` | NVARCHAR(15) | → Customer.CustomerID |
| `Vat` | INT |  |
| `VatPrice` | FLOAT |  |
| `TotalPrice` | FLOAT |  |
| `GrandTotalPrice` | FLOAT |  |
| `Note` | NTEXT |  |
| `QuotationNo` | NVARCHAR(80) | → Quotation.QuotationNo |
| `ReceiveNo` | NVARCHAR(80) |  |
| `RequestNo` | NVARCHAR(80) |  |
| `Payment` | NVARCHAR(150) |  |
| `DueDate` | DATETIME |  |
| `ReceiveName` | NVARCHAR(100) |  |
| `DeliveryName` | NVARCHAR(100) |  |
| `Subject` | NVARCHAR(150) |  |
| `DiscountPrice` | FLOAT |  |
| `ChkDiscountUnit` | BIT | NN |
| `PayMoney` | BIT | NN |
| `WHTax` | FLOAT | NN |
| `Comments` | NVARCHAR(150) | NN |
| `Billed` | BIT | NN |
| `BilledDate` | DATETIME |  |

#### `tblDeliveryItem`

PK: — ไม่มี · 11 คอลัมน์ · ชี้ไป: tblDelivery

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `IssueNo` | NVARCHAR(15) | → tblDelivery.IssueNo |
| `ItemNo` | INT |  |
| `Description` | NVARCHAR(150) |  |
| `Manuf` | NVARCHAR(150) |  |
| `Model` | NVARCHAR(100) |  |
| `Unit` | NVARCHAR(15) |  |
| `Range` | NVARCHAR(150) |  |
| `Qty` | INT |  |
| `UDiscount` | MONEY |  |
| `UPrice` | MONEY |  |
| `TPrice` | MONEY |  |

#### `tblCreditNote`

PK: `CreditNoteNo` · 17 คอลัมน์ · ชี้ไป: Customer · ถูกอ้างโดย: tblCreditNoteItem

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CreditNoteNo` | NVARCHAR(15) | PK NN |
| `Date_out` | DATETIME | NN |
| `CustomerID` | NVARCHAR(15) | NN → Customer.CustomerID |
| `Subject` | NVARCHAR(150) | NN |
| `Vat` | INT |  |
| `VatPrice` | FLOAT |  |
| `DiffPrice` | FLOAT |  |
| `TotalPrice` | FLOAT | NN |
| `GrandTotalPrice` | FLOAT |  |
| `ApprovBy` | NVARCHAR(5) | NN |
| `RefDocNo` | NVARCHAR(20) | NN |
| `RefDate` | DATETIME |  |
| `TotalPriceRef` | FLOAT | NN |
| `Notes` | NVARCHAR(250) |  |
| `RefDocInv` | BIT | NN |
| `RefDocBill` | BIT | NN |
| `RefDocTaxInv` | BIT | NN |

#### `tblCreditNoteItem`

PK: — ไม่มี · 11 คอลัมน์ · ชี้ไป: tblCreditNote

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CreditNoteNo` | NVARCHAR(15) | NN → tblCreditNote.CreditNoteNo |
| `ItemNo` | INT | NN |
| `Description` | NVARCHAR(150) | NN |
| `Manuf` | NVARCHAR(150) |  |
| `Model` | NVARCHAR(100) |  |
| `Unit` | NVARCHAR(15) |  |
| `Range` | NVARCHAR(150) |  |
| `Qty` | INT |  |
| `PrevUprice` | MONEY | NN |
| `UPrice` | MONEY | NN |
| `TPrice` | MONEY | NN |

#### `tblWHTax`

PK: `WHID` · 14 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `WHID` | NVARCHAR(10) | PK NN |
| `Date_wh` | DATETIME | NN |
| `DocumentNo` | NVARCHAR(50) |  |
| `RunningNo` | NVARCHAR(50) | NN |
| `ListName` | NVARCHAR(250) | NN |
| `TaxNo` | NVARCHAR(25) | NN |
| `Vat` | FLOAT | NN |
| `VatType` | NVARCHAR(100) | NN |
| `VatPrice` | FLOAT | NN |
| `TotalPrice` | FLOAT | NN |
| `GrandTotalPrice` | FLOAT | NN |
| `VatTypeNo` | INT |  |
| `PaymentType` | INT |  |
| `DocNo` | NVARCHAR(7) |  |

### People & Payroll · พนักงาน สิทธิ์ใช้งาน การฝึกอบรม และเงินเดือน

#### `Technical`

PK: `TechId` · 27 คอลัมน์ · ชี้ไป: tblPL, tblUserGroup · ถูกอ้างโดย: Quotation, Customer, Workorder, History, PassWord, tbEducation, Traning, JobDescription, tblSalary, Product_R, ProductR

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `TechId` | NVARCHAR(5) | PK NN |
| `TechName` | NVARCHAR(100) |  |
| `TechCode` | NVARCHAR(50) |  |
| `Position` | NVARCHAR(80) |  |
| `Department` | NVARCHAR(120) |  |
| `Phone` | NVARCHAR(30) |  |
| `Pager` | NVARCHAR(30) |  |
| `Picture` | NVARCHAR(4) |  |
| `Home` | NVARCHAR(250) |  |
| `City` | NVARCHAR(80) |  |
| `HomePhone` | NVARCHAR(50) |  |
| `ZipCode` | NVARCHAR(12) |  |
| `HireDate` | NVARCHAR(50) |  |
| `TerminatonDate` | NVARCHAR(50) |  |
| `Note` | NTEXT |  |
| `Assign` | NTEXT |  |
| `BirthDate` | NVARCHAR(50) |  |
| `Age` | INT |  |
| `TechStatus` | BIT | NN |
| `UserGroupName` | NVARCHAR(150) | NN → tblUserGroup.UserGroupName |
| `Nickname` | NVARCHAR(50) | NN |
| `TitleNameThai` | NVARCHAR(8) | NN |
| `NameThai` | NVARCHAR(100) | NN |
| `SurnameThai` | NVARCHAR(100) | NN |
| `PLID` | INT | NN → tblPL.PLID |
| `PersonID` | NVARCHAR(17) | NN |
| `EmailAddress` | NVARCHAR(35) | NN |

#### `PassWord`

PK: `PassID` · 5 คอลัมน์ · ชี้ไป: Technical

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `PassID` | INT | PK ID |
| `PassName` | NVARCHAR(70) |  |
| `Password` | NVARCHAR(40) |  |
| `Level` | INT |  |
| `TechID` | NVARCHAR(5) | NN → Technical.TechId |

#### `tblUserGroup`

PK: — ไม่มี · 1 คอลัมน์ · ถูกอ้างโดย: Technical

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `UserGroupName` | NVARCHAR(150) | NN |

#### `tblPL`

PK: — ไม่มี · 2 คอลัมน์ · ถูกอ้างโดย: Technical

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `PLID` | INT | NN |
| `PLName` | NVARCHAR(150) | NN |

#### `tbEducation`

PK: — ไม่มี · 7 คอลัมน์ · ชี้ไป: Technical

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `TechId` | NVARCHAR(5) | → Technical.TechId |
| `ItemEducation` | INT |  |
| `Course` | NVARCHAR(120) |  |
| `Department` | NVARCHAR(200) |  |
| `Institution` | NVARCHAR(150) |  |
| `Grade` | NVARCHAR(200) |  |
| `YearEnd` | NVARCHAR(30) |  |

#### `Traning`

PK: — ไม่มี · 11 คอลัมน์ · ชี้ไป: Technical

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `TechId` | NVARCHAR(5) | → Technical.TechId |
| `DateTran` | NVARCHAR(10) |  |
| `Course` | NVARCHAR(120) |  |
| `Instructor` | NVARCHAR(200) |  |
| `Institution` | NVARCHAR(150) |  |
| `Description` | NVARCHAR(200) |  |
| `TranHours` | INT |  |
| `CreditHours` | INT |  |
| `Cost` | MONEY |  |
| `Remark` | NTEXT |  |
| `PathDocument` | NVARCHAR(250) |  |

#### `JobDescription`

PK: — ไม่มี · 6 คอลัมน์ · ชี้ไป: Technical

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `TechId` | NVARCHAR(5) | → Technical.TechId |
| `ItemJob` | INT |  |
| `Task` | NVARCHAR(250) |  |
| `Period` | NVARCHAR(100) |  |
| `Place` | NVARCHAR(150) |  |
| `Position` | NVARCHAR(90) |  |

#### `tblSalary`

PK: — ไม่มี · 37 คอลัมน์ · ชี้ไป: Technical

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `SalaryID` | NVARCHAR(15) | NN |
| `TechId` | NVARCHAR(5) | NN → Technical.TechId |
| `SalaryDate` | DATETIME | NN |
| `SalaryMonth` | NVARCHAR(5) |  |
| `PositionType` | SMALLINT | NN |
| `Salary` | FLOAT | NN |
| `Compensation` | FLOAT | NN |
| `Gasoline` | FLOAT | NN |
| `Breakage` | FLOAT | NN |
| `Mobile` | FLOAT | NN |
| `Overtime` | FLOAT | NN |
| `Allowance` | FLOAT | NN |
| `Specials` | FLOAT | NN |
| `Bonus` | FLOAT | NN |
| `TotalSale` | FLOAT | NN |
| `DeductComm` | FLOAT | NN |
| `Deduct` | FLOAT | NN |
| `Commission` | FLOAT | NN |
| `HourWork` | FLOAT |  |
| `SocialVat` | FLOAT | NN |
| `TotalReceive` | FLOAT | NN |
| `WithHolding` | FLOAT | NN |
| `Social` | FLOAT | NN |
| `TotalExpense` | FLOAT | NN |
| `GrandTotal` | FLOAT | NN |
| `Others` | FLOAT | NN |
| `DeductPercent` | INT | NN |
| `DeductSalary` | FLOAT | NN |
| `FullMonth` | BIT | NN |
| `DateOfWork` | FLOAT | NN |
| `SalaryForOT` | FLOAT | NN |
| `SalaryFix` | FLOAT | NN |
| `StudentLoan` | FLOAT | NN |
| `EmployeeFund` | FLOAT | NN |
| `EmployeeFundPercent` | FLOAT | NN |
| `SalaryBase` | FLOAT | NN |
| `WH3Perc` | BIT | NN |

#### `Product_R`

PK: — ไม่มี · 20 คอลัมน์ · ชี้ไป: Technical, JobNumber

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `TechId` | NVARCHAR(5) | → Technical.TechId |
| `TechName` | NVARCHAR(150) |  |
| `CustomerName` | NVARCHAR(120) |  |
| `Description` | NVARCHAR(150) |  |
| `FinishDate` | DATETIME |  |
| `AssetNo` | NVARCHAR(30) |  |
| `Workorder` | NVARCHAR(15) |  |
| `JobNo` | NVARCHAR(150) | → JobNumber.JobNo |
| `CalH` | FLOAT |  |
| `RepairH` | FLOAT |  |
| `AdjH` | FLOAT |  |
| `MantH` | FLOAT |  |
| `RH` | FLOAT |  |
| `ProcH` | FLOAT |  |
| `IdleHrs` | FLOAT |  |
| `TranHrs` | FLOAT |  |
| `ProcHrs` | FLOAT |  |
| `NoteHrs` | NTEXT |  |
| `NoteTran` | NTEXT |  |
| `NoteProc` | NTEXT |  |

#### `ProductR`

PK: — ไม่มี · 20 คอลัมน์ · ชี้ไป: Technical, JobNumber

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `TechId` | NVARCHAR(5) | → Technical.TechId |
| `TechName` | NVARCHAR(150) |  |
| `CustomerName` | NVARCHAR(120) |  |
| `Description` | NVARCHAR(150) |  |
| `FinishDate` | NVARCHAR(10) |  |
| `AssetNo` | NVARCHAR(30) |  |
| `Workorder` | NVARCHAR(15) |  |
| `JobNo` | NVARCHAR(150) | → JobNumber.JobNo |
| `CalH` | FLOAT |  |
| `RepairH` | FLOAT |  |
| `AdjH` | FLOAT |  |
| `MantH` | FLOAT |  |
| `RH` | FLOAT |  |
| `ProcH` | FLOAT |  |
| `IdleHrs` | FLOAT |  |
| `TranHrs` | FLOAT |  |
| `ProcHrs` | FLOAT |  |
| `NoteHrs` | NTEXT |  |
| `NoteTran` | NTEXT |  |
| `NoteProc` | NTEXT |  |

#### `JobNumber`

PK: — ไม่มี · 2 คอลัมน์ · ถูกอ้างโดย: Product_R, ProductR

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `JobNo` | NVARCHAR(20) |  |
| `JobName` | NVARCHAR(120) |  |

#### `tblBonus`

PK: — ไม่มี · 2 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `NetIncome` | NVARCHAR(150) | NN |
| `BonusCondition` | NVARCHAR(150) | NN |

#### `tblCalendar`

PK: — ไม่มี · 2 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `WorkDate` | DATETIME | NN |
| `NameDate` | NVARCHAR(50) | NN |

### Calibration Workflow · รับเครื่องมือ สั่งงาน ติดตามสถานะ และออกใบรับรอง

#### `Instrument`

PK: `OrderNo` · 65 คอลัมน์ · ชี้ไป: Customer, Quotation, tblDelivery, History, tblLabName, Report, Procedure, Manufac, tblUnit, tblTermPayment · ถูกอ้างโดย: Workorder, tblTracking, History, tblInvoiceList, tblSubContactList

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `OrderNo` | NVARCHAR(15) | PK NN |
| `ReceiveNo` | NVARCHAR(15) |  |
| `IssueNo` | NVARCHAR(15) | → tblDelivery.IssueNo |
| `SerialNo` | NVARCHAR(100) |  |
| `AssetNo` | NVARCHAR(100) |  |
| `DescriptionName` | NVARCHAR(9) |  |
| `Manuf` | NVARCHAR(100) | → Manufac.Manuf |
| `Accessorie` | NVARCHAR(150) |  |
| `Access` | BIT | NN |
| `Model` | NVARCHAR(100) |  |
| `Rang` | NVARCHAR(220) |  |
| `Servicetype` | NVARCHAR(100) |  |
| `Type` | NVARCHAR(80) |  |
| `Uncertainly` | NVARCHAR(200) |  |
| `CalLab` | NVARCHAR(15) |  |
| `CustomerID` | NVARCHAR(15) | → Customer.CustomerID |
| `Compleate` | BIT | NN |
| `FinishDate` | NVARCHAR(10) |  |
| `NextDate` | NVARCHAR(10) |  |
| `ReceiveDate` | NVARCHAR(10) |  |
| `IssueDate` | NVARCHAR(10) |  |
| `InactiveDate` | NVARCHAR(10) |  |
| `ReceiveTime` | DATETIME |  |
| `ReceiveBy` | NVARCHAR(80) |  |
| `IssueBy` | NVARCHAR(80) |  |
| `ComebackBy` | NVARCHAR(80) |  |
| `SendbackBy` | NVARCHAR(80) |  |
| `Testpoint` | NVARCHAR(200) |  |
| `CustomerRef` | NVARCHAR(400) |  |
| `SparePart` | MONEY |  |
| `CalValue` | INT |  |
| `CalCost1` | MONEY |  |
| `CalCost` | MONEY |  |
| `CalHrs` | INT |  |
| `CalInterval` | INT |  |
| `CertNo` | NVARCHAR(15) | → History.CertNo |
| `ProcedureNo` | NVARCHAR(150) | → Procedure.ProcedureID |
| `Status` | NVARCHAR(20) |  |
| `Status1` | NVARCHAR(30) |  |
| `Remark` | NVARCHAR(150) |  |
| `Note` | NVARCHAR(150) |  |
| `MainDate` | NVARCHAR(10) |  |
| `NextMain` | NVARCHAR(10) |  |
| `Expect` | NVARCHAR(10) |  |
| `QuotationNo` | NVARCHAR(20) | → Quotation.QuotationNo |
| `PoNo` | NVARCHAR(30) |  |
| `PoDate` | NVARCHAR(10) |  |
| `Invoice` | NVARCHAR(30) |  |
| `InvoiceDate` | NVARCHAR(10) |  |
| `LabNo` | NVARCHAR(2) | NN → tblLabName.LabNo |
| `ReportNo` | NVARCHAR(15) | → Report.ReportNo |
| `ReportPath` | NVARCHAR(255) |  |
| `Unit` | NVARCHAR(50) | → tblUnit.Unit |
| `TermPayment` | NVARCHAR(120) | → tblTermPayment.TermPayment |
| `DueDate` | DATETIME |  |
| `AddressOffice` | INT |  |
| `AccType` | NVARCHAR(10) |  |
| `CertLocation` | NVARCHAR(150) | NN |
| `CustomerIDCert` | NVARCHAR(15) |  |
| `UrgentCase` | BIT | NN |
| `ReturnCert` | BIT | NN |
| `Chk17025` | BIT | NN |
| `Chk17025_ANAB` | BIT | NN |
| `QuotationNoNew` | NVARCHAR(20) | NN |
| `Status_DT` | DATETIME |  |

#### `History`

PK: `CertNo` · 29 คอลัมน์ · ชี้ไป: Instrument, Customer, Technical, Report, Procedure · ถูกอ้างโดย: Instrument, HistoryStand

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CertNo` | NVARCHAR(15) | PK NN |
| `History_No` | NVARCHAR(10) |  |
| `CustomerID` | NVARCHAR(15) | → Customer.CustomerID |
| `TechID` | NVARCHAR(15) | → Technical.TechId |
| `AdminID` | NVARCHAR(15) |  |
| `Location` | NVARCHAR(125) |  |
| `Method` | NVARCHAR(90) |  |
| `Temp` | NVARCHAR(25) | NN |
| `TempB` | FLOAT |  |
| `TempL` | INT |  |
| `Rh` | NVARCHAR(25) | NN |
| `RhB` | FLOAT |  |
| `RhL` | INT |  |
| `RepairCost` | MONEY |  |
| `CalCost` | MONEY |  |
| `CalDate` | NVARCHAR(10) |  |
| `NextDate` | NVARCHAR(10) |  |
| `DateIssue` | NVARCHAR(10) |  |
| `PageNum` | INT |  |
| `OrderNo` | NVARCHAR(15) | → Instrument.OrderNo |
| `Head` | NVARCHAR(100) |  |
| `ReportID` | NVARCHAR(15) | → Report.ReportNo |
| `ProcedureID` | NVARCHAR(150) | → Procedure.ProcedureID |
| `ProcedureUse` | NTEXT |  |
| `ServiceLocationType` | BIT | NN |
| `ConditionType` | BIT | NN |
| `ManualType` | BIT | NN |
| `CalResult` | NVARCHAR(150) |  |
| `LabName` | NVARCHAR(4) | NN |

#### `HistoryStand`

PK: — ไม่มี · 3 คอลัมน์ · ชี้ไป: History, Stands

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CertNo` | NVARCHAR(15) | → History.CertNo |
| `History_No` | NVARCHAR(10) |  |
| `StandID` | NVARCHAR(15) | → Stands.CalCode |

#### `Workorder`

PK: — ไม่มี · 15 คอลัมน์ · ชี้ไป: Instrument, Technical

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `ItemOrder` | NVARCHAR(2) |  |
| `OrderNo` | NVARCHAR(15) | → Instrument.OrderNo |
| `WorkOrder` | NVARCHAR(15) |  |
| `TechId` | NVARCHAR(90) | → Technical.TechId |
| `DateIssue` | NVARCHAR(10) |  |
| `StartDate` | NVARCHAR(10) |  |
| `FinishDate` | NVARCHAR(10) |  |
| `Status` | NVARCHAR(50) |  |
| `TotalH` | FLOAT |  |
| `RH` | FLOAT |  |
| `ProcH` | FLOAT |  |
| `Pass` | BIT | NN |
| `Fail` | BIT | NN |
| `Ref` | NVARCHAR(150) |  |
| `Note` | NTEXT |  |

#### `tblTracking`

PK: — ไม่มี · 42 คอลัมน์ · ชี้ไป: Instrument

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `OrderNo` | NVARCHAR(15) | NN → Instrument.OrderNo |
| `Rec_By` | NVARCHAR(5) | NN |
| `Rec_Date` | DATETIME |  |
| `Rec_Note` | NVARCHAR(150) | NN |
| `Job_By` | NVARCHAR(5) | NN |
| `Job_Date` | DATETIME |  |
| `Job_Note` | NVARCHAR(150) | NN |
| `Lab_By` | NVARCHAR(5) | NN |
| `Lab_Date` | DATETIME |  |
| `Lab_Note` | NVARCHAR(150) | NN |
| `CS_By` | NVARCHAR(5) | NN |
| `CS_Date` | DATETIME |  |
| `CS_Note` | NVARCHAR(150) | NN |
| `TM_By` | NVARCHAR(5) | NN |
| `TM_Date` | DATETIME |  |
| `TM_Note` | NVARCHAR(150) | NN |
| `QA_By` | NVARCHAR(5) | NN |
| `QA_Date` | DATETIME |  |
| `QA_Note` | NVARCHAR(150) | NN |
| `INV_By` | NVARCHAR(5) | NN |
| `INV_Date` | DATETIME |  |
| `INV_Note` | NVARCHAR(150) | NN |
| `Rec_Finish` | DATETIME |  |
| `Job_Finish` | DATETIME |  |
| `Lab_Finish` | DATETIME |  |
| `CS_Finish` | DATETIME |  |
| `TM_Finish` | DATETIME |  |
| `QA_Finish` | DATETIME |  |
| `INV_Finish` | DATETIME |  |
| `StepP01` | DATETIME |  |
| `StepP02` | DATETIME |  |
| `StepP03` | DATETIME |  |
| `StepP04` | DATETIME |  |
| `StepP05` | DATETIME |  |
| `StepP06` | DATETIME |  |
| `StepP07` | DATETIME |  |
| `StepP08` | DATETIME |  |
| `StepP09` | DATETIME |  |
| `StepP10` | DATETIME |  |
| `StepP11` | DATETIME |  |
| `StepP12` | DATETIME |  |
| `StepP` | INT | NN |

#### `Report`

PK: `ReportNo` · 6 คอลัมน์ · ถูกอ้างโดย: Instrument, History

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `ReportNo` | NVARCHAR(15) | PK NN |
| `ReportName` | NVARCHAR(120) |  |
| `Revision` | NVARCHAR(50) |  |
| `RevisionDate` | NVARCHAR(10) |  |
| `ReportPath` | NVARCHAR(120) |  |
| `Technical` | NTEXT |  |

#### `Procedure`

PK: — ไม่มี · 9 คอลัมน์ · ถูกอ้างโดย: Instrument, History, SubDescription

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `ProcedureID` | NVARCHAR(15) |  |
| `ProcedureName` | NVARCHAR(200) |  |
| `Revission` | NVARCHAR(80) |  |
| `RevissionDate` | NVARCHAR(10) |  |
| `Approved` | NVARCHAR(80) |  |
| `Design` | NVARCHAR(80) |  |
| `DocumentPath` | NVARCHAR(150) |  |
| `ProcedureType` | BIT | NN |
| `Note` | NTEXT |  |

#### `tblLabName`

PK: — ไม่มี · 2 คอลัมน์ · ถูกอ้างโดย: Instrument, SubDescription

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `LabNo` | NVARCHAR(2) | NN |
| `LabName` | NVARCHAR(80) | NN |

#### `tblHistoryEnv`

PK: — ไม่มี · 6 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `LabID` | INT | NN |
| `LabName` | NVARCHAR(4) | NN |
| `TempA` | INT | NN |
| `TempB` | INT | NN |
| `RhA` | INT | NN |
| `RhB` | INT | NN |

#### `tblResult`

PK: `ResultID` · 3 คอลัมน์ · ชี้ไป: tblResultType

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `ResultID` | INT | PK ID |
| `ResultName` | NVARCHAR(80) |  |
| `ResultTypeID` | INT | → tblResultType.ResultTypeID |

#### `tblResultType`

PK: `ResultTypeID` · 2 คอลัมน์ · ถูกอ้างโดย: tblResult

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `ResultTypeID` | INT | PK ID |
| `ResultType` | NVARCHAR(50) |  |

#### `tblStatus`

PK: — ไม่มี · 2 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `StatusNo` | INT | NN |
| `StatusName` | NVARCHAR(30) | NN |

### Standards & Equipment · เครื่องมือมาตรฐาน การสอบกลับ และการบำรุงรักษา

#### `Stands`

PK: — ไม่มี · 34 คอลัมน์ · ชี้ไป: Description, Customer, Manufac · ถูกอ้างโดย: HistoryStand, tblStandTrace, Acces, Accessories, Visuals, CheckList, Mantan, ScheduleStandard, TblRecall

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CalCode` | NVARCHAR(15) |  |
| `InvenNo` | NVARCHAR(20) |  |
| `Traceble` | NVARCHAR(150) |  |
| `TracebleRef` | NVARCHAR(150) |  |
| `ServiceDate` | NVARCHAR(10) |  |
| `EndService` | NVARCHAR(10) |  |
| `CertNo` | NVARCHAR(55) |  |
| `SerialNo` | NVARCHAR(30) |  |
| `DescriptionId` | NVARCHAR(8) | → Description.DescriptionId |
| `Manuf` | NVARCHAR(100) | → Manufac.Manuf |
| `Model` | NVARCHAR(100) |  |
| `Range` | NVARCHAR(150) |  |
| `Type` | NVARCHAR(80) |  |
| `Access` | BIT | NN |
| `DateDue` | NVARCHAR(10) |  |
| `NextCal` | NVARCHAR(10) |  |
| `Note` | NTEXT |  |
| `CalDate` | NVARCHAR(10) |  |
| `Interval` | NVARCHAR(15) |  |
| `IntervalM` | NVARCHAR(15) |  |
| `DelNo` | NVARCHAR(15) |  |
| `Status` | NVARCHAR(15) |  |
| `SendBy` | NVARCHAR(50) |  |
| `Remark` | NTEXT |  |
| `SendDate` | NVARCHAR(10) |  |
| `CustomerId` | NVARCHAR(15) | → Customer.CustomerID |
| `IntervalAlarm` | INT |  |
| `StandStatus` | BIT | NN |
| `StatusRepair` | BIT | NN |
| `StatusSendCal` | BIT | NN |
| `StatusCalFinish` | BIT | NN |
| `ANAB_17025` | BIT | NN |
| `TISI_17025` | BIT | NN |
| `ServiceType` | NVARCHAR(2) | NN |

#### `tblStandTrace`

PK: — ไม่มี · 2 คอลัมน์ · ชี้ไป: Stands, tblTrace

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `StandID` | NVARCHAR(15) | → Stands.CalCode |
| `Trace` | NVARCHAR(50) | → tblTrace.Trace |

#### `tblTrace`

PK: — ไม่มี · 2 คอลัมน์ · ถูกอ้างโดย: tblStandTrace

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `Trace` | NVARCHAR(50) |  |
| `TraceDetail` | NVARCHAR(150) |  |

#### `Acces`

PK: — ไม่มี · 9 คอลัมน์ · ชี้ไป: Stands

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CalCode` | NVARCHAR(15) | → Stands.CalCode |
| `AssetNo` | NVARCHAR(50) |  |
| `Descrip` | NVARCHAR(150) |  |
| `Manu` | NVARCHAR(150) |  |
| `Mode` | NVARCHAR(80) |  |
| `SerialCode` | NVARCHAR(15) |  |
| `Qty` | INT |  |
| `Man` | BIT | NN |
| `Acc` | BIT | NN |

#### `Accessories`

PK: — ไม่มี · 6 คอลัมน์ · ชี้ไป: Stands

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CalCode` | NVARCHAR(15) | → Stands.CalCode |
| `Scope` | NVARCHAR(50) |  |
| `Found` | BIT | NN |
| `Left` | BIT | NN |
| `Na` | BIT | NN |
| `Remarks` | NTEXT |  |

#### `Visuals`

PK: — ไม่มี · 8 คอลัมน์ · ชี้ไป: Stands

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CalCode` | NVARCHAR(15) | → Stands.CalCode |
| `Item` | INT |  |
| `Scope` | NVARCHAR(50) |  |
| `Found` | BIT | NN |
| `Left` | BIT | NN |
| `Na` | BIT | NN |
| `Remarks` | NTEXT |  |
| `Group` | NVARCHAR(1) |  |

#### `CheckList`

PK: — ไม่มี · 10 คอลัมน์ · ชี้ไป: Stands, tblDelivery

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CalCode` | NVARCHAR(15) | → Stands.CalCode |
| `Suitable` | BIT | NN |
| `CheckName` | NVARCHAR(50) |  |
| `CheckDate` | DATETIME |  |
| `DispatchName` | NVARCHAR(50) |  |
| `DispatchDate` | DATETIME |  |
| `Note` | NTEXT |  |
| `Note1` | NTEXT |  |
| `Remarks` | NTEXT |  |
| `IssueNo` | NVARCHAR(1) | → tblDelivery.IssueNo |

#### `Mantan`

PK: — ไม่มี · 9 คอลัมน์ · ชี้ไป: Stands, tblSupplier

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `Item` | NVARCHAR(3) |  |
| `CalCode` | NVARCHAR(15) | → Stands.CalCode |
| `MDate` | NVARCHAR(10) |  |
| `NMDate` | NVARCHAR(10) |  |
| `Scope` | NTEXT |  |
| `Result` | NTEXT |  |
| `Remark` | NTEXT |  |
| `SuppID` | NVARCHAR(15) | NN → tblSupplier.SuppID |
| `MCost` | FLOAT | NN |

#### `ScheduleStandard`

PK: — ไม่มี · 16 คอลัมน์ · ชี้ไป: Stands

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `Item` | NVARCHAR(5) |  |
| `CalCode` | NVARCHAR(15) | → Stands.CalCode |
| `ExpectedDate` | NVARCHAR(10) |  |
| `Corrospond` | NVARCHAR(100) |  |
| `Replacement` | NVARCHAR(100) |  |
| `Ship` | NVARCHAR(100) |  |
| `Authority` | NVARCHAR(100) |  |
| `ContactName` | NVARCHAR(60) |  |
| `ContactPhone` | NVARCHAR(50) |  |
| `Purchase` | NVARCHAR(20) |  |
| `National` | NVARCHAR(10) |  |
| `Note` | NTEXT |  |
| `NoteAuthority` | NTEXT |  |
| `NoteCorrospond` | NTEXT |  |
| `NoteReplacement` | NTEXT |  |
| `NoteExpectedDate` | NTEXT |  |

#### `TblRecall`

PK: — ไม่มี · 1 คอลัมน์ · ชี้ไป: Stands

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CalCode` | NVARCHAR(15) | → Stands.CalCode |

#### `tblTMSetting`

PK: — ไม่มี · 2 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `TM_Loc` | NVARCHAR(20) | NN |
| `DueDay` | INT | NN |

### System & Settings · การตั้งค่าระบบ เลขเอกสาร และข้อมูลบริษัท

#### `tblCompany`

PK: — ไม่มี · 13 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CompanyName` | NVARCHAR(120) |  |
| `Address` | NVARCHAR(255) |  |
| `Province` | NVARCHAR(80) |  |
| `PostalNo` | NVARCHAR(10) |  |
| `PhoneNo` | NVARCHAR(35) |  |
| `FaxNo` | NVARCHAR(35) |  |
| `ContactName` | NVARCHAR(80) |  |
| `QuoContact` | NVARCHAR(250) |  |
| `WebsiteName` | NVARCHAR(250) |  |
| `EmailName` | NVARCHAR(250) |  |
| `ProcedureUse` | NTEXT |  |
| `ProcedureNotAcc` | NTEXT |  |
| `ProcedureManual` | NTEXT |  |

#### `tblFormNo`

PK: — ไม่มี · 18 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `FormPONo` | NCHAR(30) |  |
| `FormPRNo` | NCHAR(30) |  |
| `FormRCNo` | NCHAR(30) |  |
| `FormQNNo` | NCHAR(30) |  |
| `FormDRNo` | NCHAR(30) |  |
| `FormNo1` | NCHAR(30) |  |
| `FormTINo` | NCHAR(30) |  |
| `FormDONo` | NCHAR(30) |  |
| `FormBILLNo` | NCHAR(30) |  |
| `FormCRNo` | NCHAR(30) |  |
| `FormNo2` | NCHAR(30) |  |
| `FormNo3` | NCHAR(30) |  |
| `FormNo4` | NCHAR(30) |  |
| `FormNo5` | NCHAR(30) |  |
| `FormNo6` | NCHAR(30) |  |
| `FormNo7` | NCHAR(30) |  |
| `FormNo8` | NCHAR(30) |  |
| `FormNo9` | NCHAR(30) |  |

#### `tblControlNo`

PK: `ControlID` · 8 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `ControlID` | NVARCHAR(10) | PK NN |
| `ControlNo` | NVARCHAR(30) | NN |
| `Date_exp` | DATETIME | NN |
| `Description` | NVARCHAR(150) | NN |
| `MasterForm1` | NVARCHAR(200) | NN |
| `MasterForm2` | NVARCHAR(200) | NN |
| `MasterForm3` | NVARCHAR(200) | NN |
| `MasterForm4` | NVARCHAR(200) | NN |

#### `tblFunction`

PK: `FunctionName` · 1 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `FunctionName` | NVARCHAR(65) | PK NN |

#### `FunctionName`

PK: — ไม่มี · 1 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `FunctionName` | NVARCHAR(50) |  |

#### `Pass`

PK: — ไม่มี · 1 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `Password` | NVARCHAR(50) |  |

#### `Groups`

PK: — ไม่มี · 3 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `Headgroup` | NVARCHAR(3) |  |
| `Nameheadgroup` | NVARCHAR(80) |  |
| `Chacks` | NVARCHAR(1) |  |

#### `Paste Errors`

PK: — ไม่มี · 29 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `Field0` | NTEXT |  |
| `Field1` | NTEXT |  |
| `Field2` | NTEXT |  |
| `Field3` | NTEXT |  |
| `Field4` | NTEXT |  |
| `Field5` | NTEXT |  |
| `Field6` | NTEXT |  |
| `Field7` | NTEXT |  |
| `Field8` | NTEXT |  |
| `Field9` | NTEXT |  |
| `Field10` | NTEXT |  |
| `Field11` | NTEXT |  |
| `Field12` | NTEXT |  |
| `Field13` | NTEXT |  |
| `Field14` | NTEXT |  |
| `Field15` | NTEXT |  |
| `Field16` | NTEXT |  |
| `Field17` | NTEXT |  |
| `Field18` | NTEXT |  |
| `Field19` | NTEXT |  |
| `Field20` | NTEXT |  |
| `Field21` | NTEXT |  |
| `Field22` | NTEXT |  |
| `Field23` | NTEXT |  |
| `Field24` | NTEXT |  |
| `Field25` | NTEXT |  |
| `Field26` | NTEXT |  |
| `Field27` | NTEXT |  |
| `Field28` | NTEXT |  |

### Catalog & Master Data · รายการบริการ ราคา ผู้ผลิต และหน่วย

#### `Description`

PK: `DescriptionId` · 4 คอลัมน์ · ถูกอ้างโดย: QuotationItem, Stands, SubDescription

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `DescriptionId` | NVARCHAR(9) | PK NN |
| `DescriptionName` | NVARCHAR(255) |  |
| `Price` | MONEY |  |
| `DescriptionStatus` | BIT | NN |

#### `SubDescription`

PK: — ไม่มี · 15 คอลัมน์ · ชี้ไป: Description, tblLabName, Procedure

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `DescriptionId` | NVARCHAR(8) | → Description.DescriptionId |
| `Manufecturer` | NVARCHAR(80) |  |
| `Model` | NVARCHAR(70) |  |
| `Range` | NVARCHAR(120) |  |
| `TestPoint` | NVARCHAR(120) |  |
| `Prices` | MONEY |  |
| `PartGroup` | NCHAR(10) |  |
| `Cert_Normal` | BIT |  |
| `Cert_17025` | BIT |  |
| `Accreditation_LAB` | BIT |  |
| `Accreditation_ONSITE` | BIT |  |
| `Sub_Contractor` | BIT |  |
| `ProcedureNo` | NVARCHAR(150) | → Procedure.ProcedureID |
| `Cert_17025_ANAB` | BIT | NN |
| `LabNo` | NVARCHAR(2) | NN → tblLabName.LabNo |

#### `Manufac`

PK: — ไม่มี · 1 คอลัมน์ · ถูกอ้างโดย: Instrument, Stands

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `Manuf` | NVARCHAR(150) |  |

#### `tblUnit`

PK: — ไม่มี · 1 คอลัมน์ · ถูกอ้างโดย: Instrument

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `Unit` | NVARCHAR(50) |  |

#### `AccessDescription`

PK: — ไม่มี · 1 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `Description` | NVARCHAR(150) |  |

#### `tblTermPayment`

PK: — ไม่มี · 1 คอลัมน์ · ถูกอ้างโดย: Instrument

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `TermPayment` | NVARCHAR(120) |  |

#### `tblBankName`

PK: — ไม่มี · 1 คอลัมน์ · ถูกอ้างโดย: tblInvoice, tblSupplier

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `BankName` | NVARCHAR(100) | NN |

#### `Description_BK`

PK: — ไม่มี · 3 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `DescriptionId` | NVARCHAR(9) | NN |
| `DescriptionName` | NVARCHAR(255) |  |
| `Price` | MONEY |  |

#### `SubDescription_BK`

PK: — ไม่มี · 13 คอลัมน์

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `DescriptionId` | NVARCHAR(8) |  |
| `Manufecturer` | NVARCHAR(80) |  |
| `Model` | NVARCHAR(70) |  |
| `Range` | NVARCHAR(120) |  |
| `TestPoint` | NVARCHAR(120) |  |
| `Prices` | MONEY |  |
| `PartGroup` | NCHAR(10) |  |
| `Cert_Normal` | BIT |  |
| `Cert_17025` | BIT |  |
| `Accreditation_LAB` | BIT |  |
| `Accreditation_ONSITE` | BIT |  |
| `Sub_Contractor` | BIT |  |
| `ProcedureNo` | NVARCHAR(150) |  |

### Procurement & Payables · ผู้ขาย PR/PO ค่าใช้จ่าย การจ่ายเงิน และงานส่งช่วง

#### `tblSupplier`

PK: — ไม่มี · 24 คอลัมน์ · ชี้ไป: tblBankName · ถูกอ้างโดย: Mantan, tblPR, tblPO, tblPayable, tblPaymentV, tblCheque, tblIExpenses, tblSubContact

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `SuppID` | NVARCHAR(15) |  |
| `SuppName` | NVARCHAR(120) |  |
| `Address` | NVARCHAR(255) |  |
| `PhoneNo` | NVARCHAR(35) |  |
| `FaxNo` | NVARCHAR(35) |  |
| `ContactName` | NVARCHAR(150) |  |
| `TaxNo` | NVARCHAR(25) |  |
| `EmailNo` | NVARCHAR(150) |  |
| `Cash` | BIT | NN |
| `Cheque` | BIT | NN |
| `Transfers` | BIT | NN |
| `Others` | BIT | NN |
| `OtherName` | NVARCHAR(50) | NN |
| `ChequeNo` | NVARCHAR(50) | NN |
| `BankName` | NVARCHAR(50) | NN → tblBankName.BankName |
| `BranchName` | NVARCHAR(50) | NN |
| `PaymentTerm` | NVARCHAR(90) | NN |
| `ChequeDate` | DATETIME |  |
| `ChequeCost` | FLOAT | NN |
| `EmailNoAcc` | NVARCHAR(150) |  |
| `SuppBranch` | NVARCHAR(100) | NN |
| `ContactAcc` | NVARCHAR(150) | NN |
| `AttachFile` | NVARCHAR(150) | NN |
| `Remarks` | NVARCHAR(250) |  |

#### `tblPR`

PK: — ไม่มี · 33 คอลัมน์ · ชี้ไป: tblSupplier, tblExpData · ถูกอ้างโดย: tblPRList, tblPO

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `PRNo` | NVARCHAR(10) |  |
| `Date_out` | DATETIME |  |
| `SuppID` | NVARCHAR(15) | → tblSupplier.SuppID |
| `Vat` | INT |  |
| `VatPrice` | FLOAT |  |
| `TotalPrice` | FLOAT |  |
| `GrandTotalPrice` | FLOAT |  |
| `Discount` | FLOAT |  |
| `FixAsset` | BIT | NN |
| `Expense` | BIT | NN |
| `Others` | BIT | NN |
| `OtherName` | NVARCHAR(50) |  |
| `QuantationNo` | NVARCHAR(30) |  |
| `PRTo` | NVARCHAR(150) |  |
| `PRFrom` | NVARCHAR(150) |  |
| `Department` | NVARCHAR(150) |  |
| `ExpCode` | NVARCHAR(15) | NN → tblExpData.ExpCode |
| `RequestID` | NVARCHAR(5) | NN |
| `AttachFileName` | NVARCHAR(200) | NN |
| `PONo` | NVARCHAR(10) | NN |
| `DepartmentAppvID` | NVARCHAR(5) | NN |
| `Date_TMAppv` | DATETIME |  |
| `DepartmentAppv` | BIT |  |
| `LabAppvID` | NVARCHAR(5) | NN |
| `Date_LMAppv` | DATETIME |  |
| `LabAppv` | BIT |  |
| `PurchaseAppvID` | NVARCHAR(5) | NN |
| `Date_PMAppv` | DATETIME |  |
| `PurchaseAppv` | BIT |  |
| `MDGM_Sign` | BIT |  |
| `MDAppvID` | NVARCHAR(5) | NN |
| `Date_MDAppv` | DATETIME |  |
| `MDAppv` | BIT |  |

#### `tblPRList`

PK: — ไม่มี · 10 คอลัมน์ · ชี้ไป: tblPR

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `PRNo` | NVARCHAR(10) | → tblPR.PRNo |
| `ItemNo` | SMALLINT |  |
| `Description` | NVARCHAR(400) |  |
| `Qty` | INT |  |
| `Price` | FLOAT |  |
| `Unit` | NVARCHAR(25) |  |
| `Discount` | FLOAT |  |
| `TotalPrice` | FLOAT |  |
| `ExpCode` | NVARCHAR(15) | NN |
| `Manuf` | NVARCHAR(150) | NN |

#### `tblPO`

PK: `PONo` · 15 คอลัมน์ · ชี้ไป: tblSupplier, tblPR · ถูกอ้างโดย: tblPOList, tblPayable, tblPaymentVList

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `PONo` | NVARCHAR(10) | PK NN |
| `Date_out` | DATETIME |  |
| `SuppID` | NVARCHAR(15) | → tblSupplier.SuppID |
| `Vat` | INT |  |
| `VatPrice` | FLOAT |  |
| `TotalPrice` | FLOAT |  |
| `GrandTotalPrice` | FLOAT |  |
| `PRNo` | NVARCHAR(40) | → tblPR.PRNo |
| `QuantationNo` | NVARCHAR(30) |  |
| `Discount` | FLOAT |  |
| `PaymentCash` | BIT | NN |
| `PaymentCredit` | BIT | NN |
| `PaymentTerm` | NVARCHAR(90) |  |
| `ManagementID` | NVARCHAR(5) | NN |
| `Date_Management` | DATETIME |  |

#### `tblPOList`

PK: — ไม่มี · 8 คอลัมน์ · ชี้ไป: tblPO

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `PONo` | NVARCHAR(10) | → tblPO.PONo |
| `ItemNo` | SMALLINT |  |
| `Description` | NVARCHAR(400) |  |
| `Qty` | INT |  |
| `Price` | FLOAT |  |
| `Unit` | NVARCHAR(25) |  |
| `ExpCode` | NVARCHAR(15) | NN |
| `Manuf` | NVARCHAR(150) | NN |

#### `tblPayable`

PK: `PayableID` · 15 คอลัมน์ · ชี้ไป: tblSupplier, tblPO, tblExpData

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `PayableID` | NVARCHAR(15) | PK NN |
| `Date_out` | DATETIME | NN |
| `TaxInvNo` | NVARCHAR(30) | NN |
| `SuppID` | NVARCHAR(15) | NN → tblSupplier.SuppID |
| `ExpCode` | NVARCHAR(15) | NN → tblExpData.ExpCode |
| `Vat` | INT | NN |
| `VatPrice` | FLOAT | NN |
| `TotalPrice` | FLOAT | NN |
| `DiscountPrice` | FLOAT | NN |
| `GrandTotalPrice` | FLOAT | NN |
| `DueDate` | DATETIME | NN |
| `Remarks` | NVARCHAR(250) |  |
| `PoNo` | NVARCHAR(15) | NN → tblPO.PONo |
| `WHTax` | FLOAT | NN |
| `WHPrice` | FLOAT | NN |

#### `tblPaymentV`

PK: `PaymentNo` · 16 คอลัมน์ · ชี้ไป: tblSupplier · ถูกอ้างโดย: tblPaymentVList

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `PaymentNo` | NVARCHAR(15) | PK NN |
| `Date_out` | DATETIME | NN |
| `Subject` | NVARCHAR(150) | NN |
| `SuppID` | NVARCHAR(15) | NN → tblSupplier.SuppID |
| `TotalPrice` | FLOAT | NN |
| `GrandTotalPrice` | FLOAT | NN |
| `Cash` | BIT | NN |
| `Cheque` | BIT | NN |
| `Transfers` | BIT | NN |
| `Others` | BIT | NN |
| `OtherName` | NVARCHAR(50) | NN |
| `ChequeNo` | NVARCHAR(20) | NN |
| `ChequeDate` | DATETIME |  |
| `BankName` | NVARCHAR(50) | NN |
| `BranchName` | NVARCHAR(50) | NN |
| `PaymentTerm` | NVARCHAR(90) | NN |

#### `tblPaymentVList`

PK: — ไม่มี · 12 คอลัมน์ · ชี้ไป: tblPaymentV, tblPO

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `PaymentNo` | NVARCHAR(15) | NN → tblPaymentV.PaymentNo |
| `ItemNo` | INT |  |
| `PoNo` | NVARCHAR(15) | NN → tblPO.PONo |
| `InvNo` | NVARCHAR(15) | NN |
| `InvDate` | DATETIME |  |
| `Description` | NVARCHAR(150) | NN |
| `Vat` | FLOAT | NN |
| `WHTax` | FLOAT | NN |
| `VatPrice` | FLOAT | NN |
| `WHPrice` | FLOAT | NN |
| `TotalPrice` | FLOAT | NN |
| `GrandTotalPrice` | FLOAT | NN |

#### `tblCheque`

PK: `CQNo` · 5 คอลัมน์ · ชี้ไป: tblSupplier

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `CQNo` | NVARCHAR(10) | PK NN |
| `Date_out` | DATETIME |  |
| `SuppID` | NVARCHAR(15) | → tblSupplier.SuppID |
| `TotalPrice` | FLOAT |  |
| `ChequeNo` | NVARCHAR(10) |  |

#### `tblIExpenses`

PK: — ไม่มี · 11 คอลัมน์ · ชี้ไป: tblSupplier, tblExpData

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `IExpID` | NVARCHAR(10) | NN |
| `Date_exp` | DATETIME |  |
| `DocumentNo` | NVARCHAR(50) |  |
| `SuppID` | NVARCHAR(10) | NN → tblSupplier.SuppID |
| `ListName` | NVARCHAR(250) | NN |
| `Vat` | INT | NN |
| `VatPrice` | FLOAT | NN |
| `TotalPrice` | FLOAT | NN |
| `GrandTotalPrice` | FLOAT | NN |
| `Remarks` | NVARCHAR(250) |  |
| `ExpCode` | NVARCHAR(15) | NN → tblExpData.ExpCode |

#### `tblEExpenses`

PK: `EExpID` · 9 คอลัมน์ · ชี้ไป: tblExpData

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `EExpID` | NVARCHAR(10) | PK NN |
| `Date_exp` | DATETIME | NN |
| `DocumentNo` | NVARCHAR(50) |  |
| `Company` | NVARCHAR(150) |  |
| `ListName` | NVARCHAR(250) | NN |
| `Prices` | FLOAT | NN |
| `ByName` | NVARCHAR(50) |  |
| `Remarks` | NVARCHAR(250) |  |
| `ExpCode` | NVARCHAR(15) | NN → tblExpData.ExpCode |

#### `tblExpMainData`

PK: — ไม่มี · 2 คอลัมน์ · ถูกอ้างโดย: tblExpSubData

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `ExpMainCode` | NVARCHAR(2) | NN |
| `ExpMainName` | NVARCHAR(150) | NN |

#### `tblExpSubData`

PK: — ไม่มี · 3 คอลัมน์ · ชี้ไป: tblExpMainData · ถูกอ้างโดย: tblExpData

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `ExpMainCode` | NVARCHAR(2) | NN → tblExpMainData.ExpMainCode |
| `ExpSubCode` | NVARCHAR(3) | NN |
| `ExpSubName` | NVARCHAR(150) | NN |

#### `tblExpData`

PK: — ไม่มี · 3 คอลัมน์ · ชี้ไป: tblExpSubData · ถูกอ้างโดย: tblPR, tblPayable, tblIExpenses, tblEExpenses

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `ExpSubCode` | NVARCHAR(3) | NN → tblExpSubData.ExpSubCode |
| `ExpCode` | NVARCHAR(6) | NN |
| `ExpName` | NVARCHAR(250) | NN |

#### `tblSubContact`

PK: `SubContNo` · 16 คอลัมน์ · ชี้ไป: tblSupplier · ถูกอ้างโดย: tblSubContactList

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `SubContNo` | NVARCHAR(15) | PK NN |
| `ReceiveNo` | NVARCHAR(15) | NN |
| `SuppID` | NVARCHAR(15) | NN → tblSupplier.SuppID |
| `Date_out` | DATETIME | NN |
| `Date_expreceive` | DATETIME | NN |
| `Date_receive` | DATETIME |  |
| `ContactName` | NVARCHAR(100) |  |
| `DeliveryName` | NVARCHAR(100) | NN |
| `Status` | NVARCHAR(50) | NN |
| `TypeSub` | BIT | NN |
| `TypeCert` | BIT | NN |
| `TypeRepair` | BIT | NN |
| `CertType` | NVARCHAR(50) | NN |
| `IssueOwner` | BIT | NN |
| `Remarks` | NVARCHAR(1000) |  |
| `StdType` | BIT | NN |

#### `tblSubContactList`

PK: — ไม่มี · 3 คอลัมน์ · ชี้ไป: tblSubContact, Instrument

| คอลัมน์ | ชนิด | ธง |
|---|---|---|
| `SubContNo` | NVARCHAR(15) | NN → tblSubContact.SubContNo |
| `ItemNo` | SMALLINT |  |
| `OrderNo` | NVARCHAR(15) | NN → Instrument.OrderNo |
