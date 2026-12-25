# ลำดับติดตั้ง SQL ระบบขาย (ทั้งหมด)

ทุกไฟล์รันซ้ำได้ (`IF OBJECT_ID ... IS NULL` / `CREATE OR ALTER`) · SQL Server 2016 SP1 ขึ้นไป · รันบนฐานทดสอบก่อนเสมอ

| ลำดับ | ไฟล์ | สร้าง | ต้องมีก่อน |
|---:|---|---|---|
| ก่อนเริ่ม | `Database/PreInstall_Check.sql` | **ไม่สร้างอะไร** อ่านฐานจริงอย่างเดียว ตอบคำถามค้าง (เวอร์ชัน, Subject, Cal. ID, เซลล์จริง, AgentNo) | – |
| 0 | `Database/CalLAB_Create.sql` | ตารางเดิมของ CalLAB (ว่าง) **เฉพาะฐานทดสอบ** ฐานจริงมีอยู่แล้ว ห้ามรัน | – |
| 1 | `Recall/Recall_System.sql` | `Rc_*` Recall, แจ้งเตือน, `fn_Rc_KPI` | – |
| 2 | `Quatation List/Quotation_List.sql` | `Qt_*` ใบเสนอราคา, ติดตาม, `Sys_UserRole` | 1 |
| 3 | `Quotation Calibration/Quotation_Calibration.sql` | Revision, Cost Details (`v_Qt_MarginPct`), Forecast (`v_Qt_Forecast`), `Qt_SaleProfile` | 1, 2 |
| 4 | `Customer/Customer_Design.sql` | `Cus_*` ลูกค้า, ผู้ดูแล, การโอนลูกค้า | 1 |
| 5 | `Status/Status_Checking.sql` | `St_*` สถานะงาน | 1 |
| 6 | `Product/Product_Stock.sql` | `Pd_*` สินค้า, สต็อก, `Pd_SaleLine` | – |
| 7 | `Training/Training_Management.sql` | `Tr_*` อบรม | – |
| 8 | `Database/CalLAB_Bridge.sql` | View `v_CL_*` อ่านตาราง CalLAB, `CL_SalesSubject`, sync Recall/QN/Status | 0–5 |
| 9 | `Database/CalLAB_Bridge_Part2.sql` | sync ลูกค้า/สินค้า/อบรม, `sp_CL_SyncAll` (เรียก `sp_Kpi_Nightly` ถ้ามี) | 4, 6, 7, 8 |
| 10 | `Sales KPI/Sales_KPI.sql` | KPI เซลล์ 2 กลุ่ม, ทะเบียนเซลล์, Pipeline, งานปิดเดือน, แทน `sp_Tr_TargetProgress` | 1–9 |
| 11 | `Database/SQL_Agent_Jobs.sql` | Job ทุกคืน / Recall 07:30 / ปิดผล KPI วันที่ 1 | 1–10 |
| 12 | `Database/CrmAccount_Rules.sql` | กฎ CRM และบัญชีที่หน้าจอ `Sales/Api` ใช้ | 1–10 |
| 13 | `Database/SalesFlow_Rules.sql` | อนุมัติหลายระดับ ไฟล์ PO ไม่ตรงกับสัญญา ไปป์ไลน์ ส่งใบรับรอง | 12 |
| 14 | `Database/Auth_Customer.sql` | ผู้ใช้ รหัสผ่าน session บทบาท (`Sys_User`, `Sys_Session`, `Sys_Role`) และทะเบียนลูกค้า (`sp_Cus_SaveParty`, ผู้ติดต่อ ที่อยู่ รวมลูกค้า `sp_Cus_Merge`, คิวตรวจข้อมูลก่อนย้าย `v_Cus_ReviewQueue` / `sp_Cus_ReviewSave`) | 13 |
| 15 | `Database/Finance_Collect.sql` | ใบแจ้งหนี้ค้างชำระแหล่งเดียว `v_Ac_OpenInvoice` (เกินกำหนด = วันที่ใบ + เครดิตเทอมของลูกค้า ทุกหน้าใช้นิยามนี้ · ใบสินค้า PRD ที่เลขเดียวกับใบใน `St_ItemTrack` นับที่ CAL ไม่นับซ้ำ) และบันทึกการทวงหนี้ `Ac_CollectLog` / `sp_Ac_SaveCollectLog` · ข้อมูลวางบิลอบรม (คอลัมน์ใหม่ใน `Tr_Registration`, `sp_Tr_SetBilling`) ใบอบรมที่วางบิลเข้าวิวเป็น Biz TRN (ต้องติดตั้งระบบอบรมก่อน) | 14 |
| 16 | `Database/Repair_Workflow.sql` | ขั้นงานซ่อมใหม่ (ตรวจเช็ค รออนุมัติ กำลังซ่อม) และกติกา `sp_Qt_SetRepairStage` · วิว `v_Qt_RepairJob` (ค้างกี่วัน เกินเกณฑ์ เวลาซ่อม ต้นทุนจริง ซ่อมซ้ำ) · `Qt_RepairPart`, `Qt_RepairSetting` · ค่าซ่อมผู้รับเหมา | 3, 15 |
| 17 | `Database/Procurement_Workflow.sql` | ใบสั่งซื้อ ร่าง → อนุมัติตามวงเงิน (`Pd_PurchaseSetting` 50,000 / 200,000) → ส่ง → รับ / ยกเลิก · รับของตรวจวันที่ เลขเอกสารไม่ซ้ำ รับเกินไม่ได้ (`Pd_PoReceiptLine`) · เจ้าหนี้ผู้ขาย `v_Pd_Payable` · ผลงานผู้ขายรวมผู้รับเหมาซ่อม `v_Pd_SupplierScore` · ลูกค้ารอของ `v_Pd_SalesDemand` · ทะเบียนผู้ขายเต็ม (เครดิต `PaymentDays`) · ทับ `sp_Pd_SyncSalesFromCalLAB` ให้ Invoice สินค้าจาก CalLAB ตัดสต็อกด้วย (เฉพาะใบตั้งแต่ `Pd_PurchaseSetting.StockFrom` = วันที่ติดตั้ง ใบเก่ากว่านั้นบันทึกขายอย่างเดียว) | Product_Stock.sql, CalLAB_Bridge_Part2.sql, 16 |
| 18 | `Database/Quotation_Guard.sql` | เหตุผลไม่ได้งาน `EXPIRED` (หมดอายุยืนราคา ใช้กับปุ่มปิดใบหมดอายุ) · ทับ `sp_Cus_AssertCredit` ให้หนี้คงค้างมาจาก `v_Ac_OpenInvoice` และบอกว่าทำอะไรไม่ได้ (`@Action`) · รหัสที่เปลี่ยนเป็นนิติบุคคลใหม่แล้วเปิดใบใหม่ไม่ได้ วงเงินรหัสใหม่นับหนี้ที่คงไว้ที่รหัสเดิม | 12, 15 |
| 19 | `Database/Customer_Change.sql` | ลูกค้าเปลี่ยนชื่อ ที่อยู่ นิติบุคคล : ประวัติ `Cus_PartyHist` (trigger บน `Cus_Party` / `Cus_Address` เก็บชื่อ ชื่อบนใบรับรอง เลขผู้เสียภาษี สาขา ที่อยู่เดิม + เหตุผล ทั้งที่แก้ในระบบขายและที่ sync จาก CalLAB · ใบเสนอราคาร่างเปลี่ยนชื่อตาม) · เปลี่ยนนิติบุคคล `sp_Cus_Succeed` (ย้ายงานที่ยังเปิด ปิดรหัสเดิม หนี้คงไว้ / โอน ตาม `Cus_Succession` ซึ่งสร้างในข้อ 15) | 14, 15, 18 |
| 20 | `Database/Account_Kpi.sql` | บันทึกใบที่ออกผิด `Ac_DocError` และการยืนยันเดือนของ KPI บัญชี `Ac_KpiClose` | 15 |
| 21 | `Database/Ops_Monitor.sql` | ผลตรวจโมดูลสำหรับหน้าเฝ้าระบบ | 15 |
| 22 | `Database/Audit_Log.sql` | `Sys_AuditLog` บันทึกการกระทำ | 14 |
| 23 | `Database/Notify.sql` | `Sys_Notify` และ `sp_Sys_RefreshNotify` | 13, 15, 18 |
| 24 | `Database/Backup_Plan.sql` | `Sys_BackupSetting` และ `sp_Sys_BackupDatabase` | – |
| 25 | `Database/Quote_Send.sql` | `Qt_QuoteMail` บันทึกว่าส่งใบเสนอราคาถึงใคร เมื่อไร | 2 |
| 26 | `Database/Crm_Activity.sql` | `Crm_Activity` บันทึกการติดต่อลูกค้ากลาง (โทร เยี่ยม อีเมล LINE ประชุม) + วันนัดติดตาม · นับใน KPI ACTIVITY (`sp_Kpi_Actual` อ่านด้วย dynamic SQL เมื่อมีตาราง) | – |
| 27 | `Database/Finance_Books.sql` | รับเงินจริง `Ac_CashIn` (สินค้า รับบางส่วน หัก ณ ที่จ่าย) · วิวรายได้ `v_Ac_Receipt` · ทับ `v_Ac_OpenInvoice` ให้หักเงินที่รับแล้วและไม่นับใบที่อนุมัติตัดหนี้ · ล็อกเดือนที่ปิด · เพิ่มวงเงินต้องเป็นผู้จัดการ และเก็บ `Cus_CreditHist` | 15, 20 |
| 28 | `Database/Training_Ops.sql` | แก้ เลื่อน ยกเลิกรุ่นและย้ายผู้เรียน · ล็อกราคา อนุมัติส่วนลด ตรวจวงเงิน · ใบประกาศหลังจบอบรม · เข้าเรียนรายวัน · ลิงก์ประเมินและตรวจใบประกาศ | 7, 15, 26 |
| 29 | `Database/Repair_Counter.sql` | เดินขั้นซ่อมทีละขั้น วางบิลเมื่อมี Invoice · ใบรับเครื่อง · ซ่อมซ้ำต้องเลือกฟรีหรือคิดเงิน · ล็อกอะไหล่หลังวางบิล · ตัดสต็อก · ใบสั่งผู้รับเหมา · ชั่วโมงช่าง | 16, 17, 26 |
| 30 | `Database/Procurement_Rules.sql` | ราคาเกินเกณฑ์ค้างรออนุมัติ · จ่ายต้องมีใบแจ้งหนี้และห้ามซ้ำ · ยกเลิกจ่ายต้องมีเหตุผล · ปิดยอดค้างแทนยกเลิกใบที่รับบางส่วน · ยกเลิกใบรับและคืนผู้ขาย · บรรทัดบริการไม่เข้าสต็อก · ราคาหลายผู้ขาย · ใบขอซื้อ · ภาษีและเจ้าหนี้คนละราย · ประวัติอนุมัติ | 17, 29 |
| 31 | `Database/Kpi_Rules.sql` | เดือนที่ปิดแล้วห้ามเขียนทับ · เปิดใหม่ต้องมีเหตุผลและเก็บผลเดิม · นับกิจกรรมที่ผูกคนหรือใบ · ผู้แนะนำต้องอยู่ในทะเบียน · น้ำหนักรวม 100 · เก็บบุคคลที่แก้เป้า | 10, 20, 26 |
| 32 | `Database/Account_SalesDocs.sql` | เอกสารบัญชีที่ระบบนี้บันทึกเอง (ตารางเท่านั้น) : ใบแจ้งหนี้ `Ac_Inv`, วางบิล `Ac_Bill`, ใบกำกับ/ใบเสร็จ `Ac_Rv`, ลดหนี้ `Ac_Ct`, ตั้งหนี้ `Ac_Ap`, ใบสำคัญจ่าย `Ac_Pm` เลขชุดใหม่ IVN BLN RVN CTN APN PMN ไม่ชนกับโปรแกรมเดิม (ร่าง D → ออก O → ยกเลิก V) · บันทึกผ่าน `/api/account/book` เมื่อผู้จัดการตั้งให้ระบบนี้ออกชนิดนั้นแล้ว (ข้อ 34) | 27 |
| 33 | `Database/Account_Bridge.sql` | เอกสารบัญชีของ CalLAB อ่านอย่างเดียว (`v_CL_Invoice` IV, `v_CL_TaxInvoice` RV, `v_CL_Bill`, `v_CL_CreditNote`, `v_CL_Payable` AP, `v_CL_PaymentVoucher` PM, `v_CL_Expense` EI/EE, `v_CL_WHTax`, `v_CL_ExpCode`) · สรุป `v_Ac_VatMonth` (ภ.พ.30), `v_Ac_WhtMonth`, `v_Ac_PayableAll`, `v_Ac_CashOut` · **ทับ** `v_Ac_OpenInvoice` และ `sp_Ac_ArAsOf` ให้ยอดสอบเทียบมาจากหัว IV จริง หักใบลดหนี้ และครบกำหนดจาก Due Date ในใบ · ดู [Account_Mapping.md](Account_Mapping.md) | 27, 30, 32 |
| 34 | `Database/Account_Issue.sql` | ขั้น D ออกเอกสารบัญชีจากระบบนี้ทีละชนิด : ผู้ออกแต่ละชนิด `Ac_DocSeries` (เริ่ม = โปรแกรมเดิมทุกชนิด ย้ายได้เฉพาะ EI / EE / WH โดยผู้จัดการ ห้ามถ้าโปรแกรมเดิมยังออกหลังวันเริ่ม) · เลขต่อจากเลขสูงสุดของปีในโปรแกรมเดิม `sp_Ac_NextDocNo` · เลข EI / EE บน `Ac_Expense` · 50 ทวิ `Ac_WHCert` + `v_Ac_WHTaxAll` · **ทับ** `v_Ac_WhtMonth` ของข้อ 33 ให้นับทั้งสองแหล่ง · สวิตช์ผู้ออกคุมเอกสารของข้อ 32 ด้วย | 27, 32, 33 |
| 35 | `Database/Procurement_Bridge.sql` | ใบขอซื้อ / ใบสั่งซื้อของโปรแกรมเดิม อ่านอย่างเดียว (`v_CL_PurchaseRequest`, `v_CL_PurchaseOrder` + บรรทัด) PO ผูกตั้งหนี้ `v_CL_Payable` แสดงที่หน้า procurement/legacy.html | 33 |
| 36 | `Database/Quotation_Lock.sql` | กติกาแก้ใบเสนอราคา : ล็อกหัวใบ / ราคา / ต้นทุนตามสถานะและใบจากโปรแกรมเดิม (`fn_Qt_EditLock`, `sp_Qt_AssertEdit`) · ลำดับสถานะ ย้อนหลังต้องผู้จัดการ + เหตุผล ออก Invoice แล้วเปลี่ยนไม่ได้ (`sp_Qt_AssertTransition`) · แก้ / ยกเลิกบันทึกการติดตาม (`Qt_FollowUpLogHist`) · เอาไฟล์แนบออก (`Qt_QuotationFileRemoved`) · ถอนคำขออนุมัติ | 3, 13, 31 |
| 37 | `Database/Crm_Edit.sql` | แก้ / ยกเลิกข้อมูล CRM ที่ลงผิด : บันทึกการติดต่อ (`Crm_ActivityHist`) · ความพึงพอใจ (`Kpi_CsatSurveyHist`) · แก้สัญญาบริการ · เปิดดีลที่ปิด / ยกเลิกดีลที่สร้างผิด (`Crm_OppVoid`) · แก้ค่าคอมที่รออนุมัติ / ความสัมพันธ์นายหน้า · บันทึกติดต่อ Recall (`Rc_ContactLogHist`) · เดือนที่ปิด KPI แก้ไม่ได้ (`fn_Kpi_MonthClosed`) | 1, 4, 10, 12, 13, 26 |
| 38 | `Database/Account_Edit.sql` | แก้ / ยกเลิกรายการบัญชีที่ลงผิด (ค่าเดิมเก็บใน `Ac_EditHist`) : รับเงิน (ล็อกรายใบกันรับเกินยอด) · รายจ่าย (แก้แล้วยอดถึงเกณฑ์กลับไปรออนุมัติ, ยกเลิกรายการที่อนุมัติ / ออกเลขแล้วต้องผู้จัดการ, อนุมัติตรวจเดือนปิด) · เดินบัญชี (แก้, ยกเลิกต้องมีเหตุผล, จับคู่ตรวจเดือนปิด) · ตัดหนี้ (ยกเลิกต้องมีเหตุผล, ถอนการอนุมัติต้องผู้จัดการ, เสนอตัดใบอบรมได้) · บันทึกทวงหนี้ · ประวัติงบประมาณ | 5, 15, 20, 27, 34 |
| 39 | `Database/Training_Edit.sql` | แก้ / ยกเลิกงานอบรมไม่ให้ยอดหลุดจากบัญชี (ค่าเดิมเก็บใน `Tr_EditHist`) : ยอดลงทะเบียนล็อกเมื่อวางบิล (ส่วนลด ย้ายรุ่น ถอนตัว เพิ่มคน ยกเลิกใบ ต้องล้างการวางบิลก่อน) · ล้างการวางบิลต้องมีเหตุผล ถอยจากรับเงินต้องผู้จัดการ ตรวจเดือนปิด · ยกเลิกรุ่นไม่ได้ถ้ามีใบวางบิลค้าง · ยกเลิกใบประกาศไม่เปิดรุ่น · แก้การลงทะเบียน · ปฏิเสธ / ถอนคำขอส่วนลด · รับเงินบางส่วนของอบรมเข้ารายรับ (`v_Ac_Receipt`) · วิทยากรสอนซ้อนวันไม่ได้ | 7, 15, 27, 28, 37, 38 |
| 40 | `Database/Repair_Edit.sql` | แก้ / ยกเลิกงานซ่อมไม่ให้ราคา สต็อก ต้นทุนหลุด (ค่าเดิมเก็บใน `Qt_RepairEditHist`) : ลบใบร่างซ่อมที่มีอะไหล่ / งานส่งผู้รับเหมาไม่ได้ · ผลตรวจเช็คแก้ราคาผ่านกติกา Revision · ซ่อมฟรีตั้งราคา 0 เฉพาะใบที่ยังแก้ได้ · ค่าฝากเครื่องไม่คิดซ้ำและเป็นยอดเรียกเก็บ (`StorageCharge`) · ยกเลิกงานส่งผู้รับเหมา (ใบสั่งร่างยกเลิกด้วย) · ค่าซ่อมผู้รับเหมาล็อกหลังวางบิล · ประวัติข้อมูลเครื่อง รับเครื่อง ชั่วโมง รูป · ตั้งค่างานซ่อม (`sp_Qt_SaveRepairSetting`) | 3, 16, 29, 30, 36 |
| 41 | `Database/Procurement_Edit.sql` | แก้ / ยกเลิกงานจัดซื้อไม่ให้เจ้าหนี้ เงินออก ภาษีซื้อ สต็อกหลุด (ค่าเดิมเก็บใน `Pd_EditHist`) : จ่ายบางส่วนมีวันที่จริง ยกเลิกการจ่ายบางส่วนได้ บันทึกเงินออกใน `Pd_PoPayLog` (`CashAmt` `CashDate`) แล้ว `v_Ac_CashOut` อ่านจากที่นี่ · ใบรับที่จ่ายแล้วแม้บางส่วนยกเลิก / คืนผู้ขายไม่ได้ · เดือนที่ปิดบัญชี (รับของ อนุมัติราคา ยกเลิกใบรับ คืนผู้ขาย จ่าย / ยกเลิกจ่าย แก้หัวใบรับ) · คืนผู้ขายลดภาษีซื้อ (`v_Ac_VatMonth` POCN) · ค่าขนส่ง / อากรของใบที่ยกเลิกไม่นับเงินออก · แก้หัวใบรับ `sp_Pd_EditReceipt` · ถอนคำขออนุมัติ / ถอยใบอนุมัติแล้วเป็นร่าง / ลบใบร่าง / ลบบรรทัดบริการ · ผู้ขายแยกสร้าง / แก้ ปิดใช้งานที่มีใบค้างต้องยืนยัน · ลบราคาผู้ขาย · ใบเกินวงเงินขอราคาต้องมีราคา 3 รายทุกบรรทัด · เปิดใบสั่งจากใบขอซื้อล็อก · ตั้งค่าจัดซื้อครบทุกช่อง · ต้องรันหลัง `Account_Bridge.sql` | 17, 27, 30, 33, 40 |
| 42 | `Database/Kpi_SalesCal.sql` | KPI เซลล์สอบเทียบตามแบบประเมิน (KPI SALES 2027.xlsx 9 หัวข้อ เต็ม 70) : รายได้สอบเทียบจากใบแจ้งหนี้หักใบลดหนี้เทียบเดือนเดียวกันปีก่อนของพอร์ต ลูกค้าใหม่ สูญเสียลูกค้าเก่า % Cert. Error / % Complaint รายเดือนและ % ทั้งปี (Average %) ที่ใช้ตัดเกรด กับ Questionnaire รายเดือน ตามรายงาน QA (`Kpi_QaMonth` `Kpi_QaYear` `sp_Kpi_SaveQaMonth` ช่องว่าง = ยังไม่มีข้อมูล ไม่ใช่ 0) เช็กลิสต์ On-site (`Kpi_OnSiteJob`) Road Map QA (`Kpi_RoadMap`) ติดตาม Recall · Part D/E หยุดงานและวินัย (`Kpi_HrMonth` `Kpi_HrYear` ตัวคูณ `Kpi_HrFactor`) รวมเต็ม 100 · ข้อมูลกลาง `sp_Kpi_SalesCalData` รายงานทั้งปี `sp_Kpi_SalesCal` (หน้า /ops/) · ต่อ `sp_Kpi_Actual` ให้สกอร์การ์ดมีรหัส `SC_*` น้ำหนัก 0 ในกลุ่ม 1 · ค่าเดิมก่อนแก้อยู่ใน `Kpi_SalesCalHist` · ถ้ารัน Sales_KPI.sql หรือ Kpi_Rules.sql ซ้ำ ให้รันไฟล์นี้ตาม | 10, 13, 31, 32, 33 |
| 43 | `Database/Quotation_Portal.sql` | ใบเสนอราคา Phase 1–5 และพอร์ทัลลูกค้า (เดิมอยู่ที่ `Api/deploy/quotation-*.sql` ติดตั้งแยกด้วย `npm run db:quotation-*` ตอนนี้รวมเป็นขั้นเดียว) : คอลัมน์คู่บริการ / เวอร์ชันใบ `Qt_EditorDraft` · จองสต็อก `sp_Pd_SyncReserved` · เหตุการณ์ workflow `Sys_WorkflowEvent` · ลิงก์พอร์ทัล `Cust_PortalLink` (QUOTE TRACK CSAT HUB) · ลูกค้ายอมรับใบ `Qt_CustomerAccept` · OTP อีเมล `Cust_PortalOtp` | 3, 17 |
| 44 | `Database/Status_DeptTrack.sql` | เวลาเข้า / ออกแต่ละแผนกจาก `tblTracking` (อ่านอย่างเดียว) `v_CL_DeptTrack` (Rec Job Lab CS TM QA INV) ต่อเข้ารอบเครื่องที่ `v_St_DeptTrack` แสดงในหน้าสถานะ · StepP ยังไม่ใช้ | 1 |
| 45 | `Database/Legacy_Commission.sql` | ค่าคอมผู้ติดต่อฝั่งลูกค้าของ CalLAB อ่านอย่างเดียว `v_CL_Commission` + `v_CL_CommissionLine` (โครงไม่ตรงกับ `Cus_Commission` จึงไม่ย้าย แสดงแยกที่หน้าค่าคอม) | 1 |
| 46 | `Database/Account_Readiness.sql` | ความพร้อมย้ายเอกสารบัญชีแต่ละชนิด `v_Ac_DocReadiness` : ใบสุดท้ายในโปรแกรมเดิม จำนวน 30 / 365 วันล่าสุด (หน้า ผู้ออกเอกสารบัญชี) | 1 |
| 47 | `Database/Portal_Booking.sql` | ลูกค้าขอนัดรอบสอบเทียบจากพอร์ทัล `Cust_PortalBooking` + รายการเครื่อง แจ้ง Sale / ผู้จัดการทันที เจ้าหน้าที่ยืนยัน / ปิด / ยกเลิก ที่ Recall > ลูกค้าขอนัด | 1 |
| 48 | `Database/Assistant_Log.sql` | บันทึกการใช้ผู้ช่วยร่างอีเมล `Sys_AssistantLog` (ไม่เก็บเนื้อความ) ดูที่ ผู้ดูแลระบบ > ผู้ช่วย LLM | 1 |
| 50 | `Database/Portal_SelfService.sql` | ลูกค้าทำเองในพอร์ทัล : ตอบราคาซ่อม (อนุมัติ / ไม่อนุมัติ) `Cust_PortalRepairDecision` และสมัครอบรมรุ่นสาธารณะ `Cust_PortalTrainReg` แจ้ง Sale และเจ้าหน้าที่ทันที | 1 |
| 51 | `Database/Stock_Count.sql` | นับสต็อกเป็นรอบ `Pd_Count` จำยอดในบัญชีตอนเปิดรอบ กรอกยอดนับ ผู้จัดการคนอื่นลงยอด ส่วนต่างปรับผ่าน `sp_Pd_Adjust` | 1 |
| 52 | `Database/Procurement_Match.sql` | รายงานจับคู่สามทาง ใบสั่ง ↔ ใบรับ ↔ ใบแจ้งหนี้ผู้ขาย `v_Pd_ThreeWay` | 1 |
| 53 | `Database/Bank_AutoMatch.sql` | กระทบยอดเดินบัญชีอัตโนมัติ `sp_Ac_AutoMatchBank` จับคู่ 1:1 ที่ยอดเท่าและวันที่ใกล้กัน (เงินเข้า → `v_Ac_Receipt`, เงินออก → `v_Ac_CashOut`) · มี `@PreviewOnly` ดูคู่ก่อนไม่บันทึก | 27, 33 |
| 54 | `Database/Commission_Bridge.sql` | ปิด gap ค่าคอม: `sp_Cus_SyncAgentProfileFromCalLAB` (เติม Profile ตัวแทน BROKER/FREELANCE, WHT เริ่ม 3% Freelance) · `v_Cus_CommissionGap` / `v_Cus_CommissionGapMonth` (ใบที่ออกบิลแล้วยังไม่ผูกตัวแทน) | 45 |
| 55 | `Database/Credit_Control.sql` | ควบคุมวงเงินเครดิตอัตโนมัติ: คอลัมน์ `Cus_Party.CreditHold` / `CreditHoldReason` · `sp_Cus_RefreshCreditHold` ประเมินทุกคืน (หนี้เกินวงเงิน / เกินกำหนด → ระงับ, แจ้งผ่าน outbox) · `v_Cus_CreditHold` · **ทับ** `sp_Cus_AssertCredit` เพิ่มตรวจระงับวงเงินก่อนเปิดใบ (คง `@Action` / กติกาเปลี่ยนนิติบุคคลเดิม) | 18, 19, 27 |
| 56 | `Database/Report_Subscription.sql` | สมัครรับรายงานตามบทบาท: `Sys_ReportSubscription` (รายงาน WEEKLY / COMMISSION / CALQUALITY → บทบาทที่ได้รับ, เริ่ม = ผู้บริหาร) · `sp_Sys_SaveReportSubscription` · tools/recipients.js อ่านผู้รับจากตารางนี้ · หน้า ผู้ดูแลระบบ > รายงานตามบทบาท | 14 |
| 57 | `Database/TwoFactor_Auth.sql` | ยืนยันตัวตน 2 ขั้นตอน (TOTP: Google Authenticator / Authy / Bitwarden): คอลัมน์ `Sys_User.TotpSecret` / `TotpEnabled` · ตาราง `Sys_TotpChallenge` (โทเคนชั่วคราวระหว่างรหัสผ่านถูก → ยืนยัน OTP) · `sp_Sys_SetTotp` / `sp_Sys_ClearTotp` · ตั้งค่าเองที่หน้า /login.html ด้านความปลอดภัย · ผู้ดูแลรีเซ็ตที่ /admin/users | 14 |
| 58 | `Database/CalLAB_Readiness.sql` | รายงานความพร้อมย้ายข้อมูลจาก CalLAB: วิว `v_CL_DataQuality` ชุดตรวจคุณภาพข้อมูลหลัง sync (ลูกค้า / Sale / Subject / รายการ / CalID) แสดงคู่กับ `v_Ac_DocReadiness` ที่หน้า ผู้บริหาร > ความพร้อมย้าย CalLAB | 8, 46 |
| 59 | `Database/Repair_Warranty.sql` | ติดตามประกันงานซ่อม: วิว `v_Qt_RepairWarranty` วันหมดประกันซ่อมซ้ำ (วันส่งคืน + `Qt_RepairSetting.WarrantyDays`) สถานะ ACTIVE / EXPIRING (≤30 วัน) / EXPIRED ใช้หน้า งานซ่อม > ประกัน และแจ้งเตือนก่อนหมด | 16, 29, 40 |
| 60 | `Database/CalLAB_Decommission.sql` | รายงานปิดระบบ CalLAB: วิว `v_CL_Decommission` รวม 5 gate ความพร้อมหยุด sync (ช่องว่างคุณภาพข้อมูล · เลขชนเอกสารบัญชี · เอกสารที่โปรแกรมเดิมยังออก · ใบที่ CalLAB เขียนใน 7 วัน · วันที่เขียนล่าสุด) ใช้หน้า ผู้บริหาร > ปิดระบบ CalLAB เพื่อปิดงาน sync และเลิกใช้โปรแกรมเดิม | 58, 46 |
| 61 | `Database/Sales_Growth.sql` | เครื่องมือเพิ่มยอดขาย: `v_Qt_FollowState` สถานะติดตามใบรอ PO ที่เดียว (ขั้น 3 / 7 / 14 / 30 วัน นับทั้งบันทึกติดตามและบันทึกการติดต่อที่อ้าง QN) · `Crm_SuggestDismiss` งานแนะนำที่ข้ามไว้ · `Qt_Kit` ชุดรายการสำเร็จรูป · `Cus_AccountPlan` + `v_Cus_AccountPlan` เป้ายอดลูกค้าหลักเทียบยอดจริง · พิกัดเช็กอินใน `Crm_Activity` และพิกัดลูกค้าใน `Cus_Party` · `Qt_QuoteOpen` ลูกค้าเปิดดูใบทางพอร์ทัล | 13, 25, 26, 43 |
| 62 | `Database/Outbox.sql` | คิวส่งออก `Sys_Outbox` + `sp_Sys_OutboxEnqueue` (transactional outbox) ที่ส่งใบเสนอราคาทางอีเมล (`POST /api/quotation/send`) ระงับวงเงิน และสรุปค่าคอมใช้ · ตัวส่ง `node tools/outbox-worker.js` ตั้งเป็นงาน `Sales - Outbox` ทุก 5 นาทีใน `Register-SalesJobs.ps1` (ต้องตั้ง SMTP_HOST / NOTIFY_WEBHOOK / LINE_TOKEN) · เดิมไม่อยู่ในลำดับติดตั้ง ฐานที่ติดตั้งด้วยตัวติดตั้งจึงส่งอีเมลใบไม่ได้ | – |
| 63 | `Database/Account_Tools.sql` | เครื่องมือบัญชีรอบห้า : `Ac_Setting` (พร้อมเพย์ / อีเมล e-Tax / ส่งใบแจ้งยอดอัตโนมัติ ปิดไว้ก่อน) · `fn_Ac_TaxIdOk` ตรวจเลขผู้เสียภาษี 13 หลัก · `Ac_PartyInfo` ทะเบียนผู้ขาย (เลขภาษี สาขา บัญชีธนาคาร) · `v_Ac_VatLine` / `v_Ac_VatIssue` รายงานภาษีซื้อขายรายใบและตรวจภาษีซื้อ · `Ac_PayRun` รอบจ่ายผู้ขาย · `Ac_StatementMail/Log` ใบแจ้งยอดลูกค้า · `Ac_EtaxMail` · `Ac_Asset` + `v_Ac_AssetDep` สินทรัพย์และค่าเสื่อม · `Ac_PettyVoucher/Replenish` เงินสดย่อย · `Ac_GLAccount/GLMap/GLExpMap` + `v_Ac_Journal` สมุดรายวันที่สร้างจากเอกสาร | 27, 33, 34, 51, 52, 55, 62 |
| 67 | `Database/Account_Usability.sql` | งานบัญชีใช้ง่ายขึ้น : `Ac_BankProfile` / `Ac_BankImport` นำเข้าไฟล์ statement ธนาคารแบบจับคอลัมน์เอง · `Ac_Attach` รูปใบเสร็จของรายจ่าย เงินสดย่อย ตั้งหนี้ · `Ac_Setting.AttachRequiredOver` (0 = ไม่บังคับแนบ) และ `TaxEFiling` · `sp_Ac_NotifyAdd` แจ้งเตือนรอบจ่ายรออนุมัติ / ถึงวันจ่าย และกำหนดยื่น ภ.ง.ด.3/53 ภ.พ.30 (Notify.sql เรียกให้ ต้องรัน Notify.sql ใหม่ในฐานที่ลงไว้ก่อน) | 23, 63 |
| 68 | `Database/Usability_Common.sql` | ใช้งานง่ายขึ้นทุกโมดูล : `Sys_SavedView` ตัวกรองที่บันทึกไว้ของผู้ใช้ · `Sys_UserPref` ค่าที่ผู้ใช้ตั้งเอง (รับสรุปเช้าทางอีเมล ค่าเริ่มไม่รับ) · `Tr_SelfCheckIn` ผู้เรียนเช็กชื่อเองจาก QR · `sp_Qt_NotifyAdd` แจ้งเซลล์เมื่อลูกค้าเปิดดูใบแล้วยังไม่คุยต่อ และครบรอบใบที่ได้งานปีก่อน (Notify.sql เรียกให้ ต้องรัน Notify.sql ใหม่ในฐานที่ลงไว้ก่อน) | 23, 61 |
| 71 | `Database/Kpi_SalesCal_2027.sql` | หน้า KPI sales กลุ่ม 1 ใช้ 9 หัวข้อตามแบบประเมินตั้งแต่ ม.ค. 2027 : `Kpi_GroupKpiYear` ชุดน้ำหนักตามปี (ปี 2026 ใช้ชุดเดิม) `fn_Kpi_GroupKpiAt` / `fn_Kpi_FormLevel` และต่อ `sp_Kpi_Scorecard` ให้หัวข้อ SC_* คิดตามระดับ A-E | 10, 31, 42 |
| 72 | `Database/Kpi_G1Only.sql` | KPI เหลือเฉพาะ Sales กลุ่ม 1 : **ลบถาวร** น้ำหนัก ผลที่ปิดแล้ว ประวัติ และหัวข้อของ Sales กลุ่ม 2 / Admin และข้อมูล KPI บัญชี **สำรองฐานก่อนรัน** · บันทึกน้ำหนักรับเฉพาะกลุ่ม 1 · ไม่แตะการปิดงวดบัญชี `Ac_KpiClose` ทะเบียนเซลล์ และเป้ายอดขาย | 10, 20, 31, 71 |
| ท้าย | `Database/Grant_App.sql` | (ไม่มีเลขขั้น ตัวติดตั้งรันหลังทุกขั้นก่อน Verify เสมอ) บทบาท `SalesApp` สิทธิ์ขั้นต่ำของบัญชี API : อ่านและเรียก proc ทั้ง dbo · เขียนเฉพาะตารางของระบบนี้ (Qt_ Kpi_ Ac_ Cus_ Cust_ Pd_ Tr_ Rc_ Sys_ Crm_ St_ CL_) ไม่เขียนตาราง CalLAB เดิม ไม่มี DDL · ครั้งแรกเพิ่มบัญชี API ด้วย `ALTER ROLE SalesApp ADD MEMBER ...` (ดูหัวไฟล์) | ทุกขั้น |

**วิธีติดตั้งที่รองรับ** : `Database/Install-Sales.ps1` รันไฟล์ตามลำดับนี้ทุกครั้ง บันทึกลง `Sys_SchemaVersion` แล้วจบด้วย `Verify_Schema.sql`

```powershell
cd Sales\Database
.\Install-Sales.ps1 -Database CalLAB_Test
.\Install-Sales.ps1 -Server .\SQLEXPRESS -Database CalLAB -Production
```

ฐานทดสอบทั้งชุด (สร้างฐาน + ข้อมูลตัวอย่าง + ลำดับนี้ + sync) ยังใช้ `Database/TestKit/Install_TestDB.ps1` ซึ่งเรียกตัวติดตั้งนี้ให้ ดู [TestKit/README.md](TestKit/README.md)

**ข้อควรระวัง**
- รันด้วย `sqlcmd` ต้องใส่ `-I` (และ `-f 65001` สำหรับภาษาไทย) เช่น `sqlcmd -S .\SQLEXPRESS -E -d CalLAB_Test -b -I -f 65001 -i Auth_Customer.sql`
  ถ้าไม่ใส่ `-I` procedure จะถูกสร้างด้วย `QUOTED_IDENTIFIER OFF` แล้วบันทึกลงตารางที่มี filtered index ไม่ได้ (SSMS และ TestKit เปิดให้อยู่แล้ว)
- อย่ารันไฟล์เดี่ยวแล้วย้อนลำดับ ไฟล์ต้นทางบางไฟล์ทับ procedure ของไฟล์ที่มาทีหลัง ตัวติดตั้งรันครบแล้วตรวจให้:
  - `sp_Cus_AssertCredit` ต้องรับ `@Action` (ไม่งั้นตรวจวงเงินตอนได้ PO จะ error)
  - `sp_Pd_SyncSalesFromCalLAB` ต้องอ้าง `StockFrom` (ไม่งั้น Invoice ไม่ตัดสต็อก)
  - `sp_Qt_SetRepairStage` ต้องรับ `@SetDevice` (ไม่งั้นขั้นงานซ่อมกลับเป็นแบบเก่า)
  - `sp_Tr_TargetProgress` ต้องอ้าง `v_Kpi_TrainingTarget` (ไม่งั้นเป้าอบรมกลับเป็นของไฟล์อบรม)
  - `v_Ac_OpenInvoice` ต้องอ้าง `v_CL_Invoice` (ไม่งั้นลูกหนี้กลับไปใช้ผลรวมราคาเครื่อง : รัน `Account_Bridge.sql` หลัง `Finance_Books.sql` / `Finance_Collect.sql` เสมอ)
  - `v_Ac_WhtMonth` ต้องอ้าง `v_Ac_WHTaxAll` (ไม่งั้น ภ.ง.ด.3 / 53 ไม่นับ 50 ทวิ ที่ระบบนี้ออก : รัน `Account_Issue.sql` หลัง `Account_Bridge.sql` เสมอ)
- ไฟล์ที่แก้พร้อมข้อ 19 (ฐานที่ติดตั้งไว้แล้วต้องรันซ้ำ) : `CalLAB_Bridge_Part2.sql` (sync ที่อยู่ที่ CalLAB แก้) แล้ว `Procurement_Workflow.sql` ตาม · `Auth_Customer.sql` (รวมลูกค้าย้ายใบขายสินค้า บันทึกการทวงหนี้ เครื่องมือ Recall และประวัติ · ตรวจเลขผู้เสียภาษีเฉพาะที่ใส่ / แก้) · `Finance_Collect.sql` · `Quotation_Guard.sql` · แล้ว `Customer_Change.sql`
- `Sales_KPI.sql` แก้ `CalLAB_Bridge_Part2.sql` ไม่ได้ ถ้าใช้ `sp_CL_SyncAll` จาก `CalLAB_Bridge.sql` (ส่วนที่ 1) อย่างเดียว ทะเบียนเซลล์จะไม่อัปเดตเอง ให้รันส่วนที่ 2 ด้วย

## หลังติดตั้งครั้งแรก

```sql
-- ก่อน sync ครั้งแรกบนฐานจริง : รัน Check_CostComm.sql (อ่านอย่างเดียว) ต้องได้ Verdict = PERCENT หรือ NO DATA
--   ถ้าได้ AMOUNT / FRACTION ห้าม sync ต้นทุน ต้องแก้การแปลง CDComm / PDComm ใน CalLAB_Bridge.sql ก่อน
EXEC dbo.sp_CL_SyncAll;                 -- ดึงข้อมูลจาก CalLAB ครั้งแรก (รวมทะเบียนเซลล์)
-- แก้ sales A / sales B เป็นชื่อจริง และเพิ่ม Kpi_SaleAlias ตามที่ sp_Kpi_DataCheck แจ้ง
EXEC dbo.sp_Kpi_DataCheck;              -- แก้จนไม่มีรายการ HIGH
EXEC dbo.sp_Kpi_GenerateSalesTarget @Year = 2027;
-- เพิ่มบัญชี SQL Agent ใน Sys_UserRole (SALES_MGR) แล้วรัน
-- Database/SQL_Agent_Jobs.sql
```

หลังรันลำดับ 14 : สร้างผู้ดูแลระบบคนแรก แล้วเพิ่มผู้ใช้คนอื่นที่หน้า `/admin/users.html`

```powershell
cd Sales\Api
node tools/user-add.js admin "ชื่อผู้ดูแล" ADMIN     # พิมพ์รหัสผ่านชั่วคราว ใช้ครั้งแรกแล้วต้องตั้งใหม่
```

## ตรวจหลังติดตั้ง

```sql
SELECT TOP 20 * FROM dbo.Kpi_JobLog ORDER BY LogID DESC;
EXEC dbo.sp_Kpi_Scorecard @From = '2027-01-01', @To = '2027-01-31';
EXEC dbo.sp_Kpi_Pipeline;
SELECT * FROM dbo.fn_Rc_KPI(CAST(GETDATE() AS DATE), 90) ORDER BY SaleName, DueMonth;
```
