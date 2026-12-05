# Sales API : หน้าจอ CRM และบัญชีใช้ข้อมูลจริง

Web server เล็ก ๆ (Node.js + Express) ที่ให้หน้าจอของระบบขายใหม่อ่านและบันทึกข้อมูลในฐานโดยตรง แทนข้อมูลที่ฝังในไฟล์ HTML และการบันทึกในเบราว์เซอร์ (localStorage) ของต้นแบบ

| หน้าจอ | URL | ต้นแบบ (เปิดได้โดยไม่ต้องมีฐาน) |
|---|---|---|
| Calibration Recall | `/recall/` | [Recall/Calibration_Recall.html](../Recall/Calibration_Recall.html) |
| Quotation List | `/quotation/` (หน้าแรก `/`) | [Quatation List/Quotation_List.html](../Quatation%20List/Quotation_List.html) |
| Quotation Calibration | `/quotation-calibration/#qn=QN12701/26` · ใบใหม่ `#new` | [Quotation Calibration/Quotation_Calibration.html](../Quotation%20Calibration/Quotation_Calibration.html) |
| Status Checking | `/status/` · `#calid=` `#rn=` `#qn=` | [Status/Status_Checking.html](../Status/Status_Checking.html) |
| Account (ลูกหนี้) | `/account/` · `#inv=` | อ่านใบแจ้งหนี้ที่ซิงก์แล้ว |
| การเงิน | `/finance/` | รายได้ตามธุรกิจและกำไรต่องาน |
| รับเงินและเครดิต | `/finance/collect.html` | รับชำระ ใบกำกับ เครดิต พยากรณ์ |
| เมนูทั้งระบบ | `/home/` | ทางเข้าทุกหน้าของสองโมดูล |
| Product & Stock | `/product/` | [Product/Product_Stock.html](../Product/Product_Stock.html) |

- อ่านจาก view (`v_Rc_RecallList`, `v_Qt_QuotationList`, `v_Qt_PriceHistory`, `v_Qt_DescriptionCatalog`, `v_St_Status`) และตาราง `Rc_` / `Qt_` / `Cus_` / `St_` / `Pd_`
- ทุกการบันทึกเรียก stored procedure ใน [Recall_System.sql](../Recall/Recall_System.sql), [Quotation_List.sql](../Quatation%20List/Quotation_List.sql), [Quotation_Calibration.sql](../Quotation%20Calibration/Quotation_Calibration.sql), [Status_Checking.sql](../Status/Status_Checking.sql), [Product_Stock.sql](../Product/Product_Stock.sql) ยกเว้น 2 อย่างที่ทำตรง ๆ : ล้างเลข QN ใหม่ของงาน Recall (`sp_Rc_UpdateTask` ล้างค่าไม่ได้) และชุดเลข RN ของใบในหน้า List (`Qt_QuotationRN`)
- หน้า Account อ่านอย่างเดียว การรับชำระ (RV) มาจากโปรแกรมเดิมตอนซิงก์
- เมนู `/home/` รวมภาพรวมขาย งานของฉัน ลูกค้า งานซ่อม KPI (`/kpi/` มีคะแนนรายคนเมื่อล็อกอินฐานเป็นผู้จัดการ) จัดซื้อ อนุมัติ GP รอบซื้อซ้ำ อบรม (`/training/`) แดชบอร์ดการเงิน (`/finance/`) และรับเงินเครดิต (`/finance/collect.html`)
- ไม่แตะตาราง CalLAB เดิม

หน้าจอ, ตัวกรอง, มุมมอง, ใบพิมพ์ และ Export เหมือนต้นแบบ

| ไฟล์ | ใช้ทำอะไร |
|---|---|
| `server.js` | ตัว server : เสิร์ฟหน้าเว็บ + `/api/...` |
| `db.js` | การเชื่อมต่อฐาน (อ่านค่าจาก environment variable) |
| `routes/util.js` | ตัวช่วยที่ทุก route ใช้ : ตรวจข้อมูล, ชื่อผู้ใช้จาก `X-User`, transaction |
| `routes/recall.js` | API ของหน้าจอ Recall |
| `routes/quotation.js` | API ของหน้าจอ Quotation List และ Quotation Calibration |
| `routes/status.js` | API ของหน้าจอ Status Checking |
| `routes/account.js` | API ลูกหนี้ (อ่านอย่างเดียว) |
| `routes/product.js` | API สต็อกสินค้า |
| `public/recall/` | หน้าจอ Calibration Recall (`index.html` + `app.js`) |
| `public/quotation/` | หน้าจอ Quotation List |
| `public/quotation-calibration/` | หน้าจอ Quotation Calibration |
| `public/status/` | หน้าจอ Status Checking |
| `public/account/` | หน้าจอลูกหนี้ |
| `public/product/` | หน้าจอสต็อกสินค้า |
| `public/shared/pcal.js` | ใบเสนอราคาสำหรับพิมพ์ / PDF และแบบฟอร์ม (ใช้ร่วมทั้ง 2 หน้า Quotation) |
| `test/recall_api_test.js`, `test/quotation_api_test.js`, `test/status_api_test.js`, `test/account_api_test.js`, `test/product_api_test.js` | ทดสอบ API กับฐานทดสอบ แล้วคืนข้อมูลเดิม |

## ต้องมี

- Node.js 18 ขึ้นไป
- ฐานที่ติดตั้งสคริปต์ระบบขายแล้ว (`Recall_System.sql`, `Quotation_List.sql`, `Quotation_Calibration.sql`, `Status_Checking.sql`, `Product_Stock.sql` รวม `sp_Pd_SaveProduct`) เช่นฐานทดสอบจาก [TestKit](../Database/TestKit/README.md)
- Windows Authentication : ต้องมี **ODBC Driver 17 หรือ 18 for SQL Server** (มักติดมากับ SQL Server / SSMS)

## วิธีใช้

```powershell
cd Sales\Api
npm install          # ครั้งแรก
npm start            # http://localhost:3000/  (Quotation List)
```

ค่าที่ตั้งได้ (environment variable)

| ตัวแปร | ค่าเริ่มต้น | |
|---|---|---|
| `DB_SERVER` | `.\SQLEXPRESS` | ชื่อ server\instance |
| `DB_NAME` | `CalLAB_Test` | ชื่อฐาน |
| `DB_USER`, `DB_PASSWORD` | ไม่ตั้ง | ไม่ตั้ง = Windows Authentication ของบัญชีที่รัน API · ตั้ง = SQL Login ผ่าน TCP |
| `DB_ODBC_DRIVER` | `ODBC Driver 18 for SQL Server` | เปลี่ยนเป็น 17 ถ้าเครื่องมีแค่ 17 |
| `PORT` | `3000` | |
| `HOST` | `127.0.0.1` | เปิดให้เครื่องอื่นเข้าได้ใช้ `0.0.0.0` (ดูหัวข้อความปลอดภัยก่อน) |

```powershell
$env:DB_SERVER = 'SQLSRV01'; $env:DB_NAME = 'CalLAB'; npm start
```

## API

| | | เรียก |
|---|---|---|
| `GET /api/health` | ตรวจการเชื่อมต่อ คืนชื่อฐานและ login | |
| `GET /api/recall/data?from=` | ข้อมูลทั้งหมดของหน้าจอ : งาน, ประวัติสถานะ, บันทึกการติดตาม, ใบเสนอราคาร่าง, ผู้ติดต่อ | `v_Rc_RecallList` + ตาราง `Rc_` |
| `POST /api/recall/status` | `{ids, status}` เปลี่ยนสถานะ (dropdown / เลือกหลายเครื่อง / Kanban) | `sp_Rc_UpdateTask` |
| `POST /api/recall/qn` | `{id, qn}` ใส่ / ล้างเลข QN ใหม่ | `sp_Rc_UpdateTask` |
| `POST /api/recall/logs` | บันทึกการติดตาม + เพิ่มผู้ติดต่อใหม่ | `sp_Rc_AddCustomerContact`, `sp_Rc_AddContactLog` |
| `POST /api/recall/quotes` | `{ids, mode: qn/rn/item}` ออกใบเสนอราคาร่าง | `sp_Rc_CreateQuotation` |
| `POST /api/recall/quotes/cancel` | `{no}` ยกเลิกใบร่าง | `sp_Rc_CancelQuotation` |
| `GET /api/recall/kpi?asof=&lostAfter=` | KPI Recall | `fn_Rc_KPI` |

### Quotation (`/api/quotation/...`)

| | | เรียก |
|---|---|---|
| `GET lookups` | Sale, ลูกค้า, เหตุผลไม่ได้งาน, ข้อความสำเร็จรูป, จำนวนใบร่างจาก Recall | |
| `GET data?year=` | ใบเสนอราคา + รายการเครื่อง + บันทึกการติดตาม (หน้า List) | `v_Qt_QuotationList` |
| `GET numbers` · `GET hist?no=` | เลข QN ทั้งหมด (ช่องเปิดใบ) · ประวัติสถานะของใบ | |
| `POST save` | บันทึกหัวใบจากหน้า List (+ ชุด RN, เปลี่ยนสถานะ) | `sp_Qt_Save`, `sp_Qt_SetStatus` |
| `POST status` | `{no, st, po, rn, reason}` เปลี่ยนสถานะทั้งใบ | `sp_Qt_SetStatus` |
| `POST followup` | บันทึกการติดตาม | `sp_Qt_AddFollowUp` |
| `GET recall-candidates?cid=&from=&to=` | เครื่องของลูกค้าที่รอสอบเทียบ | `v_Rc_RecallList` |
| `POST from-recall` | `{ids, mode: qn/all/rn/item}` สร้างใบจากงาน Recall | `sp_Qt_CreateFromRecall` |
| `POST import-recall-drafts` | นำเข้าใบร่างที่ออกจากหน้า Recall ทุกใบ | `sp_Qt_ImportRecallDraft` |
| `GET doc?no=` | ใบทั้งใบ (หัวใบ, รายการ, ต้นทุน, ติดตาม, ประวัติ, Revision) หน้า Calibration | |
| `POST doc` | `{no, h, lines, cost}` บันทึกใบ (ไม่มี `no` = ใบใหม่) | `sp_Qt_SaveDocument` |
| `POST lines` | `{no, lines, st, po, ...}` สถานะ / PO / Invoice รายบรรทัด | `sp_Qt_UpdateLines` |
| `POST revision` · `copy` · `delete` | ออก Revision · คัดลอกใบ · ลบใบร่าง | `sp_Qt_NewRevision`, `sp_Qt_CopyQuotation`, `sp_Qt_DeleteDraft` |
| `GET customer?cid=` | ที่อยู่ / โทร / ผู้ติดต่อ / Sale ล่าสุดของลูกค้า | `Cus_` + ใบเดิม |
| `GET catalog` · `GET price-history` | รายการ Description มาตรฐาน · ประวัติราคาตามรุ่น | `v_Qt_DescriptionCatalog`, `v_Qt_PriceHistory` |
| `GET form` · `POST form` | แบบฟอร์มใบเสนอราคา (โลโก้, ข้อความ, VAT, เบอร์ Sale) | `sp_Qt_SaveFormSetting` |

### Status (`/api/status/...`)

| | | เรียก |
|---|---|---|
| `GET data` | ทุกรอบของเครื่อง : สถานะที่คำนวณแล้ว, เหตุผลพักงาน, เป้า TAT และเกณฑ์ติดตามชำระ | `v_St_Status`, `St_HoldReason`, `St_Setting` |
| `POST hold` | `{calid, rn, hold, remark}` พักงาน / หมายเหตุ (`hold` ว่าง = ไม่พักงาน) เครื่องที่ส่งคืนแล้วตั้งพักงานไม่ได้ | `sp_St_SetHold` |

### Account (`/api/account/...`)

| | | เรียก |
|---|---|---|
| `GET data` | ใบแจ้งหนี้สอบเทียบจาก `St_ItemTrack` รวมกับบรรทัดขายสินค้า `Pd_SaleLine` สถานะ `OPEN` / `PARTIAL` / `PAID` จากเลข RV | อ่านอย่างเดียว |

### Product (`/api/product/...`)

| | | เรียก |
|---|---|---|
| `GET data` | หมวด, ผู้ขาย, สินค้า (รวมที่ปิดใช้งาน), ความเคลื่อนไหวและบรรทัดขายล่าสุด 400 รายการ | `Pd_Category`, `Pd_Product`, `Pd_StockMove`, `Pd_SaleLine` |
| `POST product` | `{sku, name, categoryId, brand, model, unit, supplier, price, rop, cycle, active}` เพิ่มหรือแก้สินค้า ไม่แตะยอดคงเหลือ | `sp_Pd_SaveProduct` |
| `POST receive` | `{id, qty, cost, doc, note}` รับเข้า ปรับทุนเฉลี่ย | `sp_Pd_Receive` |
| `POST issue` | `{id, qty, invoice, customer, price, sale, qn}` จ่ายออกและบันทึกบรรทัดขาย | `sp_Pd_Issue` |
| `POST adjust` | `{id, qty, note}` ปรับยอด ต้องมีหมายเหตุ | `sp_Pd_Adjust` |
| `POST gp` | `{id, price, qty}` ตรวจกำไรก่อนเสนอราคา | `sp_Pd_CheckGP` |

สถานะของ Status Checking คำนวณจากวันที่เอกสาร ไม่มี API เปลี่ยนสถานะ : `RECV` → `INLAB` → `CAL` → `CERT` → `RETURNED` → `INVOICED` → `PAID`

สถานะที่หน้าจอใช้ ↔ ในฐาน : `DRAFT` · `WAIT`=`WAIT_PO` (หน้า Calibration เรียก `SUBMIT`) · `PARTIAL`=`PARTIAL_PO` · `PO`=`PO_RECEIVED` · `JOB`=`JOB_RECEIVED` · `INV`=`INVOICED` · `LOST` · `CANCEL`=`CANCELLED` ผู้ใช้ตั้ง `PARTIAL` และ `INV` เองไม่ได้ ระบบคำนวณจากสถานะรายบรรทัด

ข้อผิดพลาดจากการตรวจข้อมูลและ `THROW` ใน proc ตอบ 400 พร้อมข้อความภาษาไทย หน้าจอแสดงข้อความนั้นให้ผู้ใช้

พฤติกรรมที่ควรรู้

- "ล้างสถานะ" งานที่เลยกำหนดแล้วบันทึกเป็น `OVERDUE` (ให้ตรงกับ `sp_Rc_RunDaily`)
- เปลี่ยนสถานะเป็น "ยกเลิก/เลิกใช้" จาก dropdown = `sp_Rc_UpdateTask` ตั้งเครื่องเป็นเลิกใช้ (`Rc_Equipment.IsActive = 0`) ไม่ถูก recall รอบหน้า หน้าจอจึงถามยืนยันก่อน ถ้าต้องการเก็บเหตุผล ให้ใช้ "บันทึกการติดตาม" ผล "ยกเลิก" (เครื่องเลิกใช้เฉพาะเหตุผลที่ `Rc_CancelReason.StopRecall = 1`)
- ผู้ติดต่อในช่อง "ผู้ติดต่อฝั่งลูกค้า" มาจาก `Rc_CustomerContact` (★ เคยใช้ในงาน Recall) และทะเบียนลูกค้า `Cus_Contact` เมื่อเลือกคนจากทะเบียน API คัดลอกเข้า `Rc_CustomerContact` ให้ (ตาราง `Rc_ContactLog` อ้างถึงตารางนี้)
- ใบเสนอราคาที่มาจากโปรแกรมเดิม (`CreatedBy = 'CalLAB'`) ขึ้นป้าย "จากโปรแกรมเดิม" แก้ได้ แต่ bridge รายคืนเขียนหัวใบและสถานะรายบรรทัดทับด้วยค่าจากโปรแกรมเดิม และลบไม่ได้
- เปลี่ยนสถานะทั้งใบ (`sp_Qt_SetStatus`) ปรับสถานะรายบรรทัดตาม : ได้ PO -> บรรทัดที่รอ PO เป็น PO, รับงาน -> PO/รอ PO เป็น JOB + RN, ไม่ได้งาน / ยกเลิก -> บรรทัดที่ยังไม่รับงาน, กลับเป็นร่าง / รอ PO -> บรรทัด PO / LOST / CANCEL กลับเป็นรอ PO
- บรรทัด Recall ในหน้า Calibration ผูกงาน `Rc_RecallTask.NewQNNo` ทันทีที่บันทึก (สถานะ QUOTED เมื่อส่งลูกค้าแล้ว) เอาบรรทัดออก = คืนงานเป็น OPEN / OVERDUE งานหนึ่งอยู่ได้ในใบที่ยังใช้งานใบเดียว
- นำเข้าใบร่างจากหน้า Recall แล้ว ใบร่างนั้นเป็น `SENT` และไม่แสดงในหน้า Recall อีก (หน้า Recall แสดงเฉพาะใบร่าง `DRAFT`)
- ใบที่ไม่เคยกรอกต้นทุนและบันทึกโดยไม่กรอก ไม่สร้างแถว `Qt_CostDetail` (รายงานกำไรจะได้ไม่นับเป็นกำไร 100%)
- เลข QN ใหม่ = เลขสูงสุดใน `Qt_Quotation` ของปีนั้น + 1 ถ้าโปรแกรมเดิมยังออกเลข QN เองอยู่ เลขอาจชนกัน ต้องตกลงช่วงเลขหรือให้ออกเลขที่เดียว
- `data` (Recall) โหลดทุกงานในครั้งเดียว (ฐานทดสอบ 2,792 งาน ≈ 750 KB, 0.4 วินาที) ถ้าฐานจริงมีหลายปีจนช้า ใช้ `?from=` จำกัด Due Date
- สถานะในหน้า Status Checking มาจากวันที่ใน `St_ItemTrack` (ซิงก์จากโปรแกรมเดิมด้วย `sp_St_SyncFromSources` ใน Bridge) คนแก้ได้แค่พักงานกับหมายเหตุ เครื่องที่ส่งคืนแล้วระบบล้างพักงานตอนซิงก์

## ทดสอบ

```powershell
npm start                  # หน้าต่างหนึ่ง
npm test                   # อีกหน้าต่าง : ทั้ง 9 ชุด
npm run test:recall        # เฉพาะ Recall
npm run test:quotation     # เฉพาะ Quotation
npm run test:status        # เฉพาะ Status
npm run test:account       # เฉพาะ Account (อ่านอย่างเดียว)
npm run test:product       # เฉพาะสินค้า แล้วลบรายการทดสอบ
npm run test:plan          # ภาพรวม ซ่อม อบรม จัดซื้อ การเงิน แล้วลบข้อมูลทดสอบ
npm run test:collect       # รับชำระ เครดิต พยากรณ์ และคะแนน KPI (อ่านอย่างเดียว)
npm run test:shop          # สถานะงานซ่อมและวงเงินเครดิต แล้วคืนค่าเดิม
npm run test:close         # สัญญารายปีและคำขอตัดหนี้ แล้วลบข้อมูลทดสอบ
```

ทดสอบทุก endpoint กับข้อมูลจริงในฐานทดสอบ แล้วคืนข้อมูลเดิมตอนจบ ทำงานเฉพาะฐานที่สร้างจาก TestKit (มี `dbo.zz_TestKit`)

- Recall : เปลี่ยนสถานะ, QN, ใบร่าง, บันทึกการติดตาม, ผู้ติดต่อ, ยกเลิก, ข้อมูลผิดรูปแบบ
- Quotation : สร้าง / แก้ / ลบบรรทัด, ต้นทุน, ผูกและคืนงาน Recall, ส่งลูกค้า, สถานะรายบรรทัดและทั้งใบ, ติดตาม, Revision, Copy, ลบใบร่าง, สร้างและนำเข้าจาก Recall, บันทึกหัวใบจากหน้า List, แบบฟอร์ม, ข้อมูลผิดรูปแบบ (ลบ QN ที่สร้างระหว่างทดสอบ และคืน `Rc_RecallTask` / แบบฟอร์ม / เบอร์ Sale จากตาราง `zz_QtTest_*` ที่สำรองไว้)
- Status : อ่านรายการ, ตั้งและล้างพักงาน, บันทึกหมายเหตุ, เครื่องที่ส่งคืนแล้วพักงานไม่ได้, ข้อมูลผิดรูปแบบ (คืน `HoldCode` / `Remarks` / `UpdatedBy` / `UpdatedAt` ของแถวที่แตะ)
- Account : มีใบแจ้งหนี้, มีทั้งรับแล้วและค้าง, ใบที่รับแล้วมีเลข RV, ยอดใบเท่ากับผลรวมรายการ (ไม่เขียนข้อมูล)
- Product : สร้างสินค้า, รับเข้า, ขาย, ปรับยอด, ตรวจ GP, ข้อมูลผิดรูปแบบ แล้วลบ `Pd_SaleLine` / `Pd_StockMove` / `Pd_Product` ของ SKU ทดสอบ

ผลล่าสุด 5 ธ.ค. 2026 · `CalLAB_Test` บน `.\SQLEXPRESS` : Recall ผ่าน 28/28 · Quotation ผ่าน 52/52 · Status ผ่าน 17/17 · Account ผ่าน 6/6 · Product ผ่าน 14/14

## ความปลอดภัย (ก่อนเปิดให้ใช้จริง)

- **ยังไม่มีระบบ login** ชื่อผู้แก้ไขมาจากชื่อที่เลือกในหน้าจอ (ช่อง "ผู้ติดต่อ (Sale)" ของ Recall, ผู้ใช้ของหน้า Quotation, ช่อง "ผู้บันทึก" ของ Status : header `X-User`) ยังไม่กรองข้อมูลตามสิทธิ์ใน `Sys_UserRole` เชื่อถือไม่ได้ ใช้ได้เฉพาะทดสอบในเครื่อง ค่าเริ่มต้นจึงฟังเฉพาะ `127.0.0.1`
- ก่อนเปิดในวงแลน : ใส่ Windows Authentication (IIS + iisnode หรือ reverse proxy) หรือ login ของระบบ แล้วส่งชื่อผู้ใช้จริงไปเป็น `@ChangedBy` / `@CreatedBy` และกรองงานตาม Sale ตามสิทธิ์
- บัญชีที่ API ใช้ต่อฐานควรมีสิทธิ์แค่ `SELECT` view/ตาราง `Rc_` `Qt_` `Cus_` `St_` `Pd_`, `EXECUTE` proc `sp_Rc_*` `sp_Qt_*` `sp_St_SetHold` `sp_Pd_*`, `UPDATE` คอลัมน์ `Rc_RecallTask.NewQNNo` และ `INSERT/DELETE` บน `Qt_QuotationRN` ไม่ใช่ db_owner
