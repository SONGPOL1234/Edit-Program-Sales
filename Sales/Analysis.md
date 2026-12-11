# วิเคราะห์โปรเจกต์ระบบขาย (Sales)

สถานะ ณ 11 ธ.ค. 2026 · branch `callab-bridge` (commit ล่าสุด `3ba7caa`) · ตรวจกับโค้ด ฐานทดสอบ `CalLAB_Test` และผลทดสอบจริง

## 1) ภาพรวม

ระบบขายใหม่ทำงาน **บนฐานเดียวกับโปรแกรมเดิม CalLAB** (SQL Server) อ่านตารางเดิมผ่าน View `v_CL_*` / sync และเก็บข้อมูลที่ฐานเดิมไม่มีในตารางของตัวเอง ไม่เขียนลงตารางเดิม เพราะโปรแกรมเดิมยังใช้งานอยู่

| ส่วน | ที่อยู่ | ขนาดโดยประมาณ |
|---|---|---|
| API + หน้าจอ | `Api/` Node.js ≥ 20, Express 5, mssql + msnodesqlv8 (Windows Authentication) | 8 โมดูล ~470 route ~11,000 บรรทัดฝั่ง server · 64 หน้า HTML |
| SQL | `Database/` และโฟลเดอร์ต้นแบบ (`Recall/`, `Quatation List/` ฯลฯ) | 36 ขั้นติดตั้ง (0–35) ~18,000 บรรทัด ไม่รวมข้อมูลตัวอย่าง |
| ทดสอบ | `Api/test/` (33 ชุด + smoke), `Database/TestKit/`, `Api/e2e/` (Playwright) | ~1,000 ข้อตรวจ |
| เอกสาร | `Api/README.md`, `THEME.md`, `openapi.yaml`, `Database/Install_Order.md`, `CalLAB_Mapping.md`, `Account_Mapping.md`, `CalLAB_Schema.md` / Atlas | |
| ต้นแบบเดิม | `Customer/`, `Product/`, `Quatation List/`, `Quotation Calibration/`, `Recall/`, `Sales KPI/`, `Status/`, `Training/`, `dashboard/` | HTML ต้นแบบ ภาพหน้าจอเดิม Excel และ SQL ขั้น 1–7, 10 |

## 2) สถาปัตยกรรม

- **server.js** : ทุกคำขอผ่าน `auth.authenticate` (cookie session) → `audit.capture` (บันทึก POST) → ตรวจสิทธิ์ตามบทบาทระดับเส้นทาง → router ของโมดูล → ตัวจัดการ error กลาง (THROW 50000–59999 / `BadRequest` = 400, อื่น ๆ = 500 พร้อมรหัสอ้างอิงใน `logs/server.log`)
- **กติกาธุรกิจอยู่ใน SQL** (stored procedure `sp_*` + View) ส่วน JS ตรวจรูปแบบข้อมูล สิทธิ์ และขอบเขต ทำให้กติกาเดียวกันใช้ได้ทั้งหน้าจอ งานตามเวลา และ sync
- **หน้าจอ** : HTML + JS ธรรมดา ไม่มี build ใช้ธีมกลาง `public/shared/sales.css` (Precision) และชิ้นส่วนกลาง `listview.js` (รายการ ค้นหา ชิป KPI CSV) `api.js` `notify.js` ตรวจด้วย `npm run lint:ui`
- **บทบาท** : `SALE`, `SALES_MGR`, `GM`, `MD`, `ACCOUNT`, `STAFF`, `TECH`, `ADMIN` · ผู้จัดการ = SALES_MGR / GM / MD · Sale เห็นเฉพาะลูกค้าของตัวเอง (`modules/crm/scope.js` : `scopeOf`, `MY_CUST`, `assertMine`)
- **งานตามเวลา** : SQL Agent (`SQL_Agent_Jobs.sql`) หรือ Task Scheduler บน SQL Express (`Register-SalesJobs.ps1`) · sync คืน 02:00, Recall 07:30, ปิด KPI วันที่ 1 · เครื่องมือใน `tools/` (outbox อีเมล/LINE, เตือนติดตาม, ค่าคอม, สรุปรายสัปดาห์, สำรองข้อมูล)
- **ติดตั้งใช้จริง** : `HOST=127.0.0.1` หลัง reverse proxy ที่มี TLS (`deploy/Caddyfile`, `web.config`) + `TRUST_PROXY=1` · บริการด้วย `tools/install-service.ps1`

## 3) โมดูล

| โมดูล | ทำอะไร | ข้อมูลเดิมที่อ่าน | ตารางของระบบนี้ |
|---|---|---|---|
| **sales** | ใบเสนอราคา รายการ / ใบสอบเทียบ / Revision / อนุมัติหลายระดับ / ไฟล์ PO / ส่งลูกค้า / แดชบอร์ด | `Quotation`, `QuotationItem`, `QuotationCost`, `QuotationRemark` | `Qt_*` |
| **crm** | ลูกค้า (ทะเบียน รวม เปลี่ยนนิติบุคคล) Recall สถานะงาน กิจกรรม ไปป์ไลน์ สินค้า/สต็อก สัญญา สุขภาพลูกค้า บอร์ด | `Customer`, `Contact`, `Instrument`, `History`, `Workorder`, `tblDelivery`, `tblInvoice` | `Cus_*`, `Rc_*`, `St_*`, `Crm_*`, `Pd_*` |
| **finance** | ลูกหนี้ รับเงิน ทวงหนี้ เครดิต สมุดรายจ่าย งบ ภาษี เอกสารบัญชีเดิม และออกเอกสารเอง (IVN BLN RVN CTN APN PMN) | `tblInvoice`, `tblBill`, `tblCreditNote`, `tblWHTax`, `tblPayable`, `tblPaymentV`, `tblIExpenses`, `tblEExpenses` | `Ac_*` |
| **training** | ขายหลักสูตรให้ลูกค้า รุ่น ลงทะเบียน ผู้เรียน ใบประกาศ แบบประเมิน วิทยากร | `Technical` + `Traning` / `tbEducation` (หลักฐานวิทยากรภายใน) | `Tr_*` |
| **repair** | งานซ่อม ขั้นงาน ใบรับเครื่อง อะไหล่ ผู้รับเหมา ชั่วโมงช่าง | ใบเสนอราคางานซ่อม (Subject) | `Qt_Repair*` |
| **procurement** | ใบขอซื้อ ใบสั่งซื้อ อนุมัติตามวงเงิน รับของ เจ้าหนี้ ผลงานผู้ขาย · ใบ PR/PO เดิมอ่านอย่างเดียว | `tblSupplier`, `tblPR`, `tblPO` (+ บรรทัด), `tblPayable` | `Pd_Purchase*`, `Pd_Supplier` |
| **kpi** | สกอร์การ์ดเซลล์ 2 กลุ่ม เป้า บันทึกเหตุการณ์ KPI บัญชี แดชบอร์ด | ยอดเสนอ / บิลผ่านตารางของ sales, crm | `Kpi_*` |
| **ops** | เฝ้าระบบของผู้บริหาร สุขภาพโมดูล สรุปรายสัปดาห์ ลูกหนี้ ณ วันที่ | – | `Sys_ModuleCheck` |
| ส่วนกลาง | เข้าระบบ ผู้ใช้ audit แจ้งเตือน outbox log สำรองข้อมูล | – | `Sys_*` |

ขนาด (server JS / route) : crm ~3,000 / ~147 · finance ~2,200 / ~88 · sales ~1,600 / ~61 · kpi ~1,600 / ~36 · training ~1,000 / ~45 · procurement ~900 / ~52 · repair ~600 / ~36 · ops ~150 / ~7

## 4) ฐานข้อมูลและการเชื่อมกับโปรแกรมเดิม

- **หลัก** : ฐานเดิมมีข้อมูล → อ่านผ่าน View / sync · ฐานเดิมไม่มี → สร้างตารางใหม่ โดยใช้คีย์เดิมเป็นตัวเชื่อม (QuotationNo, OrderNo, CustomerID, TechId) รายละเอียดราย module อยู่ใน `Database/CalLAB_Mapping.md` หัวข้อ 0
- **ไม่มีสมุดเดิม (สร้างใหม่ทั้งหมด)** : ขายหลักสูตร (`Tr_*`), ไปป์ไลน์ (`Crm_Opp*`), สินค้า/สต็อก (`Pd_*`), เฝ้าระบบ (`Sys_ModuleCheck`)
- **ลักษณะฐานเดิมที่ต้องระวัง** : มี FK จริงแค่ 2 คู่ · 67 ตารางไม่มี PK · วันที่ 35 คอลัมน์เก็บเป็นข้อความ (ปน พ.ศ. / ค.ศ. ใช้ `fn_CL_Date`) · คีย์ join 26 คู่ยาวไม่เท่ากัน ต้อง TRIM
- **ลำดับติดตั้ง** (`Install_Order.md`, `Install-Sales.ps1`, `Verify_Schema.sql`) : หลายไฟล์ **ทับ** object ของไฟล์ก่อนหน้า (เช่น `v_Ac_OpenInvoice` ถูกนิยามใหม่ 3 ครั้ง : 15 → 27 → 33) รันไฟล์เดี่ยวซ้ำจะย้อนของที่ไฟล์หลังทับไว้ ต้องรันต่อจนจบสาย แล้ว `sp_refreshview` + Verify · Verify มีจุดตรวจสำหรับ object ที่ถูกทับแล้ว

## 5) คุณภาพและการทดสอบ (ผลรันจริง 10–11 ธ.ค. 2026)

| ตรวจ | ผล |
|---|---|
| `npm test` (33 ชุด API + smoke กับเซิร์ฟเวอร์ทดสอบ) | ผ่านทั้งหมด **ยกเว้น 2 ข้อที่ค้างมาก่อน** (ด้านล่าง) |
| `Verify_Schema.sql` | OK |
| `npm run lint:ui` (135 ไฟล์) | ผ่าน ไม่มีรหัสสีเขียนเอง |
| `eslint .` | 0 error, 20 warning (ตัวแปรไม่ได้ใช้ ส่วนใหญ่ในไฟล์ทดสอบ) |
| `unit_pure_test` | ผ่าน |

ชุดทดสอบเขียนข้อมูลจริงในฐาน TestKit แล้วคืนค่าเดิม ทำงานเฉพาะฐานที่มี `dbo.zz_TestKit` · ผู้ใช้ทดสอบ `zz_t_*` สร้างเอง

**ข้อที่ไม่ผ่านอยู่ก่อนแล้ว**
1. `shop_api_test` : บันทึกรับเครื่องถูกปฏิเสธ "ต้องมี S/N หรือ Cal. ID อย่างน้อยหนึ่งช่อง" กติกาใหม่ของ `Repair_Counter.sql` แต่ข้อมูลในเทสต์ยังไม่ใส่ S/N → เทสต์ล้าสมัย (ข้อถัดไปที่ดูสถานะงานซ่อมล้มตาม)
2. `crm_activity_test` : "นับเฉพาะบันทึกที่ไม่ถูกยกเลิก (+1)" ยอด KPI ACTIVITY ไม่ขยับ (before 0 / after 0) สัมพันธ์กับการตั้งน้ำหนัก / เป้า ACTIVITY ในฐานทดสอบ ต้องดูว่าเป็นที่ข้อมูลตั้งค่าหรือที่ `sp_Kpi_Actual`

## 6) ข้อค้นพบ (เรียงตามความสำคัญ)

### ต้องแก้หรือตัดสินใจ
1. **`Database/Sales_New.sql` (ไม่อยู่ใน git)** สร้างฐานแยก `Sales_New` เก็บ training / pipeline / product / ops ซึ่ง **ซ้ำกับตาราง `Tr_*` `Crm_Opp*` `Pd_*` `Sys_ModuleCheck` ที่มีอยู่แล้วในฐานหลัก** และขัดกับหลัก "ฐานเดียวกับ CalLAB อ้างด้วยคีย์เดิม" ถ้าใช้จะเกิดข้อมูลสองที่ ควรลบหรือระบุชัดว่าไม่ใช้
2. **เทสต์ 2 ข้อที่ไม่ผ่าน** (ข้อ 5) ทำให้ `npm test` ล้มทุกครั้ง (คำสั่งต่อกันด้วย `&&` ชุดหลัง `shop_api_test` จึงไม่ได้รันเมื่อรันแบบปกติ) ควรแก้ให้เขียว
3. **เรื่องข้อมูลที่ยังไม่ได้ตัดสิน** :
   - `tblTracking` (เวลาเข้า/ออกแต่ละแผนก) ยังไม่รู้ความหมาย TM / StepP
   - ขั้นวางบิล `tblBill` ยังไม่อยู่ในหน้าสถานะงาน
   - `tblCommission` (ค่าคอมผู้ติดต่อฝั่งลูกค้า) โครงไม่ตรงกับ `Cus_Commission`
   - `QuotationCost.CDComm` / `PDComm` ตอนนี้ถือเป็น % **ต้องยืนยันกับข้อมูลจริง**
4. **เส้นทางเดิมจะเลิกใช้ 30 มิ.ย. 2027** (`/api/sales`, `/api/sales-quotation`, `/sales-quotation/`, `/ops/dashboard.html`, legacy ของซ่อม / จัดซื้อ) ต้องตรวจว่าไม่มีระบบภายนอกเรียกก่อนลบ

### เอกสารล้าสมัย
5. `Api/README.md` :
   - บอกว่า "กรองเฉพาะของ Sale ทำที่หน้าจอ ยังไม่ได้ปิดที่ API" → **ไม่จริงแล้ว** API กรองด้วย `QT_MINE` / `assertQuote` / `ownerFor` และมีเทสต์ `quotation_guard_test`, `crm_scope_test`
   - ต้องการ "Node.js 18" แต่ `package.json` กำหนด `>=20`
   - "ทดสอบ API ทั้ง 26 สคริปต์" และผลล่าสุด 5 ธ.ค. → ตอนนี้ 33 ชุด
6. `openapi.yaml` มี ~124 path เทียบกับ ~470 route จริง ไม่ครอบคลุม finance books/docs, procurement legacy, training staff ฯลฯ

### ความเสี่ยงการใช้งาน
7. **ลำดับติดตั้งเปราะ** : object ถูกทับข้ามไฟล์หลายชั้น การแก้ด่วนบนฐานจริงด้วยไฟล์เดี่ยวเสี่ยงย้อนกติกา ควรใช้ `Install-Sales.ps1` เท่านั้น และเพิ่มจุดตรวจใน Verify ทุกครั้งที่ไฟล์ใหม่ทับ object เดิม
8. **SQL Express ไม่มี Agent** : งานคืนผ่าน Task Scheduler ทำงานเมื่อบัญชีที่ลงทะเบียน login อยู่ ถ้าเครื่องรีบูตโดยไม่มีคน login sync / Recall / ปิด KPI จะไม่เดิน (หน้า ops ตรวจงานตามเวลาให้ แต่ควรตั้งเป็น "Run whether user is logged on or not")
9. **ผูกกับ Windows** : msnodesqlv8 + Windows Authentication ต้องมี ODBC Driver 17/18 ย้ายไปเครื่องอื่นได้ด้วย `DB_USER` / `DB_PASSWORD` (TCP) แต่ต้องทดสอบ
10. **สิทธิ์บัญชีฐาน** : README แนะนำสิทธิ์ขั้นต่ำ แต่รายการตารางในคำแนะนำยังไม่รวม `Ac_*`, `Tr_*`, `Kpi_*`, `Crm_*`, `Sys_*` ใหม่ ควรทำสคริปต์ GRANT จริงแทนการเขียนในเอกสาร
11. ไฟล์ไบนารี (ภาพหน้าจอ Excel) อยู่ใน git 12 ไฟล์ ไม่ใหญ่ แต่ `Account/` (ภาพหน้าจอบัญชี) และ `แก้โปรแกรม.rar` (~46 MB) อยู่นอก repo ไม่ได้สำรองผ่าน git

### เล็กน้อย
12. ESLint 20 warning (ตัวแปรไม่ใช้) · `v_CL_TrainingQuotation` (ใบเสนอราคา Training Fee เดิม) มีวิวแต่ไม่มีหน้าใช้ · โฟลเดอร์ `_backup/` (4 ธ.ค.) ไม่ชัดว่ายังต้องเก็บ

## 7) จุดแข็ง

- ไม่แตะตารางเดิม โปรแกรมเดิมกับระบบใหม่ทำงานคู่กันได้ และย้ายทีละชนิดเอกสารได้ (`Ac_DocSeries` ให้ผู้จัดการสลับผู้ออก เลขต่อจากโปรแกรมเดิม ไม่ชนกัน)
- กติกาอยู่ที่ฐาน (proc + view) ตรวจซ้ำได้ด้วย `Verify_Schema.sql`
- สิทธิ์ตรวจสองชั้น : เส้นทาง (server.js) + ขอบเขตข้อมูลของ Sale ในโมดูล มีเทสต์สิทธิ์แทบทุกโมดูล
- ความปลอดภัยพื้นฐานครบ : scrypt, token เก็บเป็น hash, session หมดอายุ, ตรวจ Origin, header ความปลอดภัย, rate limit, audit log, error ไม่หลุดรายละเอียด SQL
- หน้าจอใช้ธีมและ ListView เดียวกัน มี lint บังคับ
- TestKit สร้างฐานทดสอบพร้อมข้อมูลตัวอย่างได้ในคำสั่งเดียว เทสต์คืนข้อมูลเดิมเอง

## 8) ข้อเสนอ (ลำดับที่ควรทำ)

1. ตัดสินเรื่อง `Sales_New.sql` (แนะนำ : ลบ เพราะซ้ำกับฐานหลัก)
2. แก้เทสต์ `shop_api_test` ให้ส่ง S/N และหาสาเหตุ `crm_activity_test` จน `npm test` เขียว
3. ยืนยัน `CDComm` / `PDComm` กับข้อมูลจริงก่อนเปิด sync ต้นทุนบนฐานจริง
4. ปรับ README (ขอบเขต Sale, Node 20, จำนวนเทสต์) และเติม `openapi.yaml` อย่างน้อยเส้นทางที่หน้าจอเรียก
5. ทำสคริปต์ GRANT สิทธิ์ขั้นต่ำของบัญชี API ให้ครบทุกกลุ่มตาราง
6. ตั้งงานตามเวลาบน SQL Express ให้ทำงานโดยไม่ต้อง login แล้วตรวจที่หน้า ops
7. ตัดสิน `tblTracking`, ขั้นวางบิลในสถานะงาน, `tblCommission`
8. ก่อน 30 มิ.ย. 2027 ตรวจ log ว่าเส้นทาง deprecated ยังถูกเรียกหรือไม่ แล้วลบ
