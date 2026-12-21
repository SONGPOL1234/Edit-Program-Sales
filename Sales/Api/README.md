# Sales API : หน้าจอ CRM และบัญชีใช้ข้อมูลจริง

Web server เล็ก ๆ (Node.js + Express) ที่ให้หน้าจอของระบบขายใหม่อ่านและบันทึกข้อมูลในฐานโดยตรง แทนข้อมูลที่ฝังในไฟล์ HTML และการบันทึกในเบราว์เซอร์ (localStorage) ของต้นแบบ

| หน้าจอ | URL | ต้นแบบ (เปิดได้โดยไม่ต้องมีฐาน) |
|---|---|---|
| Calibration Recall | `/recall/` | [Recall/Calibration_Recall.html](../Recall/Calibration_Recall.html) |
| Quotation List | `/quotation/` (หน้าแรก `/`) | [Quatation List/Quotation_List.html](../Quatation%20List/Quotation_List.html) |
| Quotation Calibration | `/quotation-calibration/#qn=QN12701/26` · ใบใหม่ `#new` | [Quotation Calibration/Quotation_Calibration.html](../Quotation%20Calibration/Quotation_Calibration.html) |
| Status Checking | `/status/` · `#calid=` `#rn=` `#qn=` | [Status/Status_Checking.html](../Status/Status_Checking.html) |
| Account (ลูกหนี้) | `/account/` · `#inv=` | อ่านใบแจ้งหนี้ที่ซิงก์แล้ว |
| การเงิน | `/finance/` | งานบัญชีวันนี้ รายรับจากวิวเดียวกันทั้งรายได้ งบ และธนาคาร หนี้สูญที่อนุมัติหลุดจากลูกหนี้ |
| รับเงินและเครดิต | `/finance/collect.html` | รับชำระ ใบกำกับ เครดิต พยากรณ์ |
| เมนูทั้งระบบ | `/home/` | ทางเข้าเก้าโมดูล sales, crm, account (โฟลเดอร์ `finance`), training, repair, procurement, product, kpi, ops และหน้าจอมือถือ เปิด `/` แล้ว Sale ไปงานของฉัน บัญชีไปการเงิน ผู้จัดการและผู้ดูแลไปเฝ้าระบบ เจ้าหน้าที่อยู่ที่เมนูโดยมีคิวซ่อมกับอบรมอยู่แถบบน |
| เฝ้าระบบ | `/ops/` | สรุปผู้บริหาร แท็บภาพรวม · สุขภาพระบบ · สรุปรายสัปดาห์ · ประวัติการตรวจ เลือกเดือนนี้ ปีนี้ หรือกำหนดช่วงเอง ภาพรวมมีเงิน (ลูกหนี้เทียบวันเดียวกันของช่วงก่อน การ์ดบอกว่าเป็นยอด ณ วันนี้หรือทั้งปี) ขาย (ตารางยอดได้ PO ตามค่าบริการ) และคะแนนทีม ด้านขวาเป็นเรื่องที่ต้องทำ แบ่งด่วน / ต้องดู กรองตามฝ่ายได้ แหล่งข้อมูลที่โหลดไม่ได้ขึ้นแจ้งพร้อมปุ่มลองใหม่ ปิดเดือนผ่านหน้าต่างที่บอกเดือนและหัวข้อที่ยังขาด กดนำเสนอเพื่อเต็มจอ แสดงเฉพาะเรื่องด่วนและอัปเดตเองทุก 5 นาที |
| kpi | `/kpi/menu.html` | ทางเข้าแดชบอร์ดขาย สกอร์การ์ด บันทึกเหตุการณ์ และข้อมูล KPI เซลล์สอบเทียบ แบ่งเป็นกลุ่ม "ดูคะแนน" กับ "กรอกและตั้งค่า" |
| งานรอ PO | `/pipeline/waitpo.html` | ใบเสนอราคาที่ส่งแล้วยังไม่ได้ PO ของโมดูล crm ที่อยู่เดิม `/kpi/` เปิดหน้านี้ |
| ความพึงพอใจและข้อร้องเรียน | `/customers/quality.html` | บันทึกหลังส่งงานของโมดูล crm ที่อยู่เดิม `/kpi/quality.html` เปิดหน้านี้ |
| แดชบอร์ดขาย | `/kpi/dashboard.html` | แถบเทียบห้าค่าบริการ แล้วเลือกดูรวม หรือแยก Sales กลุ่ม 1, Sales กลุ่ม 2 และ Rental ช่วงวันที่เดียวกับหน้าสรุปเมื่อกดจากการ์ด ที่อยู่เดิม `/ops/dashboard.html` เปิดหน้านี้ |
| KPI sales | `/kpi/dashboard.html?v=kpi` | สกอร์การ์ดรายแผนกและรายคน แบ่งกลุ่ม 1 กลุ่ม 2 และ Admin ของทั้งสองกลุ่ม ผู้จัดการย้ายชื่อระหว่างกลุ่มได้จากหน้านี้ |
| KPI account | `/kpi/dashboard.html?v=acc` | สกอร์การ์ดลูกหนี้รายแผนกและรายคน คิดจากระบบ หัวข้อที่เพิ่มเองบันทึกได้ หนี้สูญนับเฉพาะคำขอที่อนุมัติแล้ว รายการใบค้างเปิดจากเฝ้าระบบไปหน้าลูกหนี้และทวงหนี้ |
| บันทึกเหตุการณ์ KPI | `/kpi/events.html` | Walk-in ประชุม ส่งข้อมูล อุปกรณ์ On-site การอบรม และคืนสินค้า คะแนนคิดเมื่อมีรายการ ที่อยู่เดิม `/ops/events.html` เปิดหน้านี้ |
| กระทบยอดธนาคาร | `/finance/bank.html` | นำเข้า statement เป็น CSV แล้วจับคู่ทีละรายการกับ RV รายจ่าย หรือการจ่ายเจ้าหนี้ |
| product | `/product/menu.html` | งานวันนี้ สต็อก ส่งของตัดสต็อก จับคู่ชื่อ อนุมัติ GP และรอบซื้อซ้ำ |
| สต็อกสินค้า | `/product/` | ยอดคงเหลือ ความเคลื่อนไหว และตัดขาย [Product/Product_Stock.html](../Product/Product_Stock.html) |
| งานสินค้าวันนี้ | `/product/today.html` | ใกล้ ROP ค้างขอ GP ของเข้าพอส่ง ยอดผิดปกติ |
| ส่งของตัดสต็อก | `/product/ship.html` | ใบ Product ได้ PO แล้วของพอ → ตัดสต็อกและใส่เลข Invoice |
| จับคู่ชื่อสินค้า | `/product/alias.html` | จัดการ `Pd_ProductAlias` ให้ชื่อในใบเสนอราคาชี้ไป SKU |
| ใบสั่งซื้อและรับของ | `/procurement/purchase.html` | ควรสั่งซื้อ ใบสั่ง ผู้ขาย ลูกค้ารอของ ที่อยู่เดิม `/product/purchase.html` เปิดหน้านี้ |
| ทบทวนสัญญา + ใบไม่ตรงกับสัญญา | `/quotation/review.html?no=` | ทะเบียนความไม่ตรงกันระหว่างใบเสนอราคากับ PO / สัญญา |
| อนุมัติก่อนส่งใบ | `/quotation/approve.html` | หลายระดับตามยอดใบ |
| Job Card | `/quotation/jobcard.html#qn=` | ใบงานสำหรับช่าง ไม่มีราคา พิมพ์ได้ |
| ไปป์ไลน์การขาย | `/pipeline/` · `#cid=` | ผู้สนใจ โอกาสขาย ยอดคาดการณ์ |

- อ่านจาก view (`v_Rc_RecallList`, `v_Qt_QuotationList`, `v_Qt_PriceHistory`, `v_Qt_DescriptionCatalog`, `v_St_Status`) และตาราง `Rc_` / `Qt_` / `Cus_` / `St_` / `Pd_`
- ทุกการบันทึกเรียก stored procedure ใน [Recall_System.sql](../Recall/Recall_System.sql), [Quotation_List.sql](../Quatation%20List/Quotation_List.sql), [Quotation_Calibration.sql](../Quotation%20Calibration/Quotation_Calibration.sql), [Status_Checking.sql](../Status/Status_Checking.sql), [Product_Stock.sql](../Product/Product_Stock.sql) ยกเว้น 2 อย่างที่ทำตรง ๆ : ล้างเลข QN ใหม่ของงาน Recall (`sp_Rc_UpdateTask` ล้างค่าไม่ได้) และชุดเลข RN ของใบในหน้า List (`Qt_QuotationRN`)
- หน้า Account แสดงใบค้างเป็นค่าเริ่มต้น เปิดใบแล้วค่อยโหลดบรรทัด สอบเทียบปิดเมื่อมีเลข RV สินค้ารับเงินในระบบได้ รวมส่วนลด หัก ณ ที่จ่าย และเลข 50 ทวิ
- เมนู `/home/` แยกเก้าโมดูล: `sales` (ใบเสนอราคา), `crm` (ลูกค้า งานของฉัน ไปป์ไลน์ งานรอ PO ความพึงพอใจ Recall และสถานะ), `account` ที่โค้ดอยู่ใน `modules/finance/` (ลูกหนี้ รับเงิน เครดิต ภาษี ค่าใช้จ่าย งบประมาณ กระทบยอดธนาคาร), `training` (หลักสูตร รุ่น ประเมิน ค้างชำระ ใบประกาศ ต้นทุน วิทยากร), `repair` (รับเรื่อง บอร์ดสถานะ ประวัติ คิวช่าง ส่งผู้รับเหมา), `procurement` (ผู้ขาย ควรสั่งซื้อ ใบสั่ง สถานะ รับของ ประวัติ ต้นทุนนำเข้า), `product` (สต็อก อนุมัติกำไร รอบซื้อซ้ำ ตัดขาย), `kpi` (แดชบอร์ดขาย KPI sales KPI account บันทึกเหตุการณ์ และ KPI เซลล์สอบเทียบ ผู้จัดการและผู้ดูแลระบบ) และ `ops` (สรุปผู้บริหาร คิวงานของขาย บัญชี ซ่อม จัดซื้อ อบรม เจ้าหนี้ กับผลซิงก์และปิดเดือน ผู้จัดการและผู้ดูแลระบบ) เปิด `/` แล้ว Sale ไปงานของฉัน บัญชีไปการเงิน ผู้จัดการและผู้ดูแลไปเฝ้าระบบ เจ้าหน้าที่อยู่ที่เมนูพร้อมคิวซ่อมและอบรม ที่อยู่หน้าจอเดิมยังใช้ได้
- โค้ดอยู่ที่ `modules/sales/`, `modules/crm/`, `modules/finance/`, `modules/training/`, `modules/repair/`, `modules/procurement/`, `modules/product/`, `modules/kpi/`, `modules/ops/` API ยังเป็น `/api/quotation`, `/api/sales-quotation`, `/api/crm`, `/api/recall`, `/api/status`, `/api/product`, `/api/training`, `/api/account`, `/api/finance`, `/api/scheduling/repair`, `/api/procurement`, `/api/kpi` และ `/api/ops`
- ใบสอบเทียบส่งลูกค้าได้เมื่อทบทวนสัญญาครั้งล่าสุดผ่าน และถ้ามีต้นทุนแล้วกำไรต่ำกว่า 30% ต้องมีคำขอที่อนุมัติแล้ว วงเงินที่กำหนดไว้กันการเปิดใบใหม่เมื่อหนี้คงค้างบวกยอดใบเกินวงเงิน
- กฎที่นำมาจาก E-R-P Master ([SalesFlow_Rules.sql](../Database/SalesFlow_Rules.sql)) :
  - **อนุมัติหลายระดับ** ตามยอดใบใน `Qt_ApprovalLevel` (L1 ผู้จัดการฝ่ายขาย ตั้งแต่ 0 · L2 ผู้อำนวยการ ตั้งแต่ 500,000 · L3 กรรมการผู้จัดการ ตั้งแต่ 1,000,000) ตัดสินทีละระดับ แต่ละระดับต้องเป็นคนละคน ถ้ายอดใบเปลี่ยนหรือกำไรลดลงหลังขออนุมัติ คำขอเดิมใช้ไม่ได้ (`STALE`) ต้องขอใหม่ เกณฑ์ "ยอดถึงต้องอนุมัติ" คือ MinAmount ของระดับ 2
  - **ได้ PO ต้องแนบไฟล์ PO จริง** (PDF / PNG / JPG ไม่เกิน 10 MB) พิมพ์แค่ชื่อไฟล์ไม่พอ ไฟล์เก็บใน `FILES_DIR` ประวัติใน `Qt_QuotationFile`
  - **ใบเสนอราคาไม่ตรงกับสัญญา / PO** ที่ยังเปิดอยู่ทำให้รับงาน (JOB) ไม่ได้ ปิดเป็น "ตกลงแล้ว" ต้องมีช่องทาง วันที่ และข้อตกลงกับลูกค้า (ISO/IEC 17025 ข้อ 7.1)
  - **ส่งใบรับรอง** บันทึกได้เมื่อออกใบรับรองแล้ว ส่งหลายเครื่องใน RN เดียวกันพร้อมกันได้ ยกเลิกรายการที่ผิดต้องมีเหตุผล
  - **ไปป์ไลน์** : ออกใบแล้ว / ต่อรอง ต้องผูกใบเสนอราคา · ได้งานเมื่อใบได้ PO แล้ว · ไม่ได้งานต้องมีเหตุผล · ดีลที่ปิดแล้วแก้ไม่ได้
- ไม่แตะตาราง CalLAB เดิม
- **เข้าระบบก่อนใช้ทุกหน้า** ([Auth_Customer.sql](../Database/Auth_Customer.sql), `routes/auth.js`) : ชื่อผู้แก้ไข / ผู้อนุมัติมาจากผู้ใช้ที่เข้าระบบ ไม่ใช่ชื่อที่เลือกในหน้าจอ สิทธิ์ตามบทบาท ดูตารางที่ `/admin/users.html`
  - บทบาท : Sale, ผู้จัดการฝ่ายขาย, GM, MD, บัญชี, เจ้าหน้าที่, ผู้ดูแลระบบ
  - อนุมัติใบเสนอราคา : ระดับ 1 ผู้จัดการฝ่ายขาย · ระดับ 2 GM · ระดับ 3 MD (บทบาทสูงกว่าอนุมัติระดับต่ำกว่าได้) ผู้ดูแลระบบอนุมัติงานขายไม่ได้
  - โอนลูกค้า แบบฟอร์มใบเสนอราคา อนุมัติ GP สินค้า รวมลูกค้า : ผู้จัดการฝ่ายขาย / GM / MD · บันทึกงานบัญชี (`/api/account`) : บัญชี และผู้จัดการ · เงื่อนไขเครดิตลูกค้า : บัญชี และผู้จัดการ
  - Sale เห็น "งานของฉัน" และรายการใบเสนอราคาของตัวเองเป็นค่าเริ่มต้น
  - โมดูล crm (ขอบเขตกลาง `routes/scope.js` ใช้ร่วมทุกโมดูล) : Sale เห็นเฉพาะ "ลูกค้าของฉัน" = เป็นผู้ดูแลกลุ่ม 1 / กลุ่ม 2 หรือเป็น Control By / ผู้แนะนำในใบเสนอราคา หรือเจ้าของโอกาสขาย ทั้งลูกค้า 360 ไทม์ไลน์ คำขอลูกค้า สัญญา ความพึงพอใจ ข้อร้องเรียน นายหน้า KPI และไปป์ไลน์ (ดีลของตัวเอง) เปิดลูกค้าของคนอื่นได้ 403 · ผู้จัดการ บัญชี ผู้ดูแลระบบ และบทบาทอื่นที่ไม่ใช่ Sale เห็นทั้งหมด
  - ค่าคอมตัวแทน (`/api/crm/commission`) : บัญชี และผู้จัดการ · เส้นทางอ่านเพิ่มของ crm (`modules/crm/paths.js` เช่น `/api/crm/activities`, `/leads`, `/tasks`) ปิดแล้ว 20 ธ.ค. 2026 เพราะไม่มีหน้าจอเรียก
  - การเงิน (`/api/account`, `/api/finance`) ทั้งอ่านและบันทึก : บัญชี ผู้จัดการ และผู้ดูแลระบบ ลิงก์ไป finance ซ่อนจากบทบาทอื่น (`data-roles` ใน `public/shared/auth.js`)
- **หนี้เกินกำหนดนิยามเดียว** (`v_Ac_OpenInvoice` ถูกเขียนทับใน [Finance_Books.sql](../Database/Finance_Books.sql)) : วันครบกำหนด = วันที่ใบแจ้งหนี้ + เครดิตเทอมของลูกค้า (ไม่มีเทอมใช้ `St_Setting.PayFollowDays`) ใบที่อนุมัติตัดหนี้หรือรับเงินครบแล้วหลุดจากวิว จึงไม่กันวงเงิน ไม่ขึ้นงานของฉัน และไม่อยู่แดชบอร์ด ops รายรับเงินสดอ่านจาก `v_Ac_Receipt` หน้าเดียว ทั้งรายงานรายได้ งบประมาณ และเงินเข้าธนาคาร แดชบอร์ดการเงินยังเป็นยอดได้งานตอนได้ PO
- **Sale เห็นเฉพาะของตัวเองที่ server** : รายการใบเสนอราคา (`/api/quotation/data`, เปิดใบ `/doc` ของลูกค้าคนอื่นได้ 403) Recall และสถานะงาน กรองด้วยลูกค้าของฉันหรือชื่อตัวเองใน Control By / ผู้ดูแล
- **ใบเสนอราคา** ([Quotation_Guard.sql](../Database/Quotation_Guard.sql), `modules/sales/quotation.js`)
  - บันทึก (save status followup doc lines revision copy delete file approve-request expire) ได้เฉพาะ Sale และผู้จัดการ · ทบทวนสัญญา / ใบไม่ตรงสัญญา ให้เจ้าหน้าที่ด้วย · ตัดสินอนุมัติ = ผู้จัดการ
  - Sale แก้ / เปิด (ประวัติ ไฟล์ Job Card) ได้เฉพาะใบของลูกค้าตัวเอง ออกใบใหม่ได้กับลูกค้าตัวเองหรือลูกค้าที่ยังไม่มีผู้ดูแล · Control By ของ Sale เป็นชื่อตัวเองเสมอ (โอนลูกค้าต้องให้ผู้จัดการ)
  - รายการเลข QN ทบทวนสัญญา คำขออนุมัติ ใบไม่ตรงสัญญา ร่างจาก Recall กรองตามขอบเขตเดียวกัน · `/api/sales/*` (อ่านเพิ่ม คืนทุกใบ) เฉพาะผู้ที่เห็นทั้งหมด
  - ผู้ขออนุมัติตัดสินคำขอของตัวเองไม่ได้ · ทำงานก่อน PO ได้เมื่อเป็นลูกค้าประจำและใส่เหตุผล (Sale กดเองได้ ชื่อในประวัติ = ผู้กด ไม่รับชื่อที่พิมพ์เอง)
  - วงเงินเครดิต (หนี้คงค้างจาก `v_Ac_OpenInvoice`) ตรวจตอนเปิดใบใหม่ แก้ยอดขึ้น ได้รับ PO และรับงานที่ยังไม่มี PO · การเพิ่มวงเงินต้องให้ผู้จัดการอนุมัติ และเก็บประวัติใน `Cus_CreditHist`
  - ปุ่ม "ปิดใบหมดอายุ" ในรายการใบเสนอราคา : ใบรอ PO ที่หมดอายุยืนราคาเป็นไม่ได้งาน เหตุผล `EXPIRED` · ยอด "รอ PO" ในหน้าแรกโมดูลไม่นับใบหมดอายุ · หน้าแรกมีสรุปตามประเภทงาน และเหตุผลไม่ได้งานราย Sale
- **สต็อก** : เพิ่ม / แก้สินค้า รับเข้า ตัดขาย ปรับยอด = เจ้าหน้าที่และผู้จัดการ · หมวดสินค้า = ผู้จัดการ · รับเข้าตรงโดยไม่มีใบสั่งซื้อต้องใส่เหตุผล
  - Invoice สินค้าจาก CalLAB (`sp_Pd_SyncSalesFromCalLAB`) ตัดสต็อกเอง ตัดขายด้วยมือซ้ำเลข Invoice + สินค้าเดียวกันไม่ได้
  - งานวันนี้ / จับคู่ชื่อ (`Pd_ProductAlias`) / ส่งของตัดสต็อก = หน้า `/product/today.html` · `alias.html` · `ship.html` · บันทึก alias และส่งของ = เจ้าหน้าที่และผู้จัดการ
- **อบรมในการเงิน** : รับเงินค่าอบรมเข้ารายงานรายได้ เงินเข้ารายเดือน และรายการรับชำระ (Biz TRN) · กำไรอบรมในแดชบอร์ดหักต้นทุนรุ่นจริง (`v_Tr_ClassFinance`) ไม่นับรุ่นที่ยกเลิก
- **บันทึกการทวงหนี้** (`/api/collect`, หน้าต่าง `public/shared/collectlog.js`) : ช่องทาง ผลการติดต่อ วันนัดจ่าย เปิดจากแท็บ "อายุหนี้" ของ finance หรือใบแจ้งหนี้ใน "งานของฉัน"
  - ลูกค้านัดจ่ายแล้ว ใบหายจาก "งานของฉัน" จนถึงวันนัด และพยากรณ์รับเงินใช้วันนัดแทนวันครบกำหนด · ขึ้นในไทม์ไลน์ลูกค้า 360
  - Sale ดูและบันทึกได้เฉพาะใบของลูกค้าตัวเอง บัญชีและผู้จัดการได้ทุกใบ
- **สิทธิ์โมดูลอบรม** (`modules/training/training.js`) : หลักสูตร รุ่น วิทยากร ผลอบรม ต้นทุนรุ่น ใบประกาศ แบบประเมิน = เจ้าหน้าที่และผู้จัดการ · ลงทะเบียนและติดตามลูกค้าเป้าหมาย = Sale ด้วย (เฉพาะลูกค้าตัวเอง) · วางบิล / รับเงิน = บัญชีและผู้จัดการ · เป้าทีม = ผู้จัดการ (ADMIN ผ่านทุกข้อ)
  - Sale เห็นการลงทะเบียน ผู้เรียน ค้างชำระ และลูกค้าเป้าหมายเฉพาะลูกค้าของตัวเอง (หรือที่ตัวเองส่งต่อ) และไม่เห็นต้นทุน กำไร จุดคุ้มทุน ค่าวิทยากร (แท็บต้นทุนรุ่นและเป้าทีมไม่แสดง) · เส้นทางอ่านเพิ่ม (`modules/training/paths.js`) เฉพาะผู้ที่เห็นทั้งหมด
- **งานซ่อม** ([Repair_Workflow.sql](../Database/Repair_Workflow.sql), `modules/repair/`) : ขั้นงาน รับเครื่อง → ตรวจเช็ค → รอลูกค้าอนุมัติ → กำลังซ่อม / รออะไหล่ → ซ่อมเสร็จ → ส่งคืน → วางบิล อ่านจากวิว `v_Qt_RepairJob`
  - ใบที่ไม่เคยบันทึกขั้นงานแต่ออก Invoice ครบ = วางบิล · แพ้งาน / ยกเลิก = ไม่นับเป็นงานเปิด และบันทึกได้เฉพาะ "ส่งคืน"
  - กำลังซ่อม รออะไหล่ ซ่อมเสร็จ วางบิล ต้องได้ PO / รับงานแล้ว · ถอยขั้นต้องใส่เหตุผล · รับเครื่องถึงซ่อมเสร็จต้องมีชื่อช่าง
  - ค้างในขั้นเกินเกณฑ์ (ตาราง `Qt_RepairSetting`) ขึ้นแท็บ "ค้างเกินเกณฑ์" · รออนุมัติราคา / ซ่อมเสร็จยังไม่ส่งคืนเกินเกณฑ์ ขึ้น "งานของฉัน" ของ Sale · แท็บรายงานเวลาซ่อมรายเดือนและรายช่าง
  - ส่งผู้รับเหมาได้เมื่ออนุมัติแล้วและอยู่ขั้นกำลังซ่อม / รออะไหล่ (ขั้นงานเปลี่ยนเป็นรออะไหล่ รับคืนแล้วกลับเป็นกำลังซ่อม) · ต้นทุนจริง = ค่าผู้รับเหมา + อะไหล่ (`Qt_RepairPart`) ใช้คิดกำไรจริงและการ์ด "กำไรงานซ่อม" ในหน้าการเงิน
  - ข้อมูลเครื่อง (รุ่น S/N Cal. ID) และวันนัดส่งคืน · เครื่องเดิมของลูกค้าเดิมกลับมาภายในระยะรับประกัน = ซ่อมซ้ำ แสดงในหน้างานซ่อมและลูกค้า 360
  - สิทธิ์ : บันทึกขั้นงาน ผู้รับเหมา อะไหล่ = เจ้าหน้าที่และผู้จัดการ · Sale เห็นเฉพาะใบของลูกค้าตัวเอง (เปิดเรื่องซ่อมใหม่ได้)
- **จัดซื้อ** ([Procurement_Workflow.sql](../Database/Procurement_Workflow.sql), `modules/procurement/`) : ใบสั่ง ร่าง → ส่งอนุมัติ → อนุมัติ → ส่งผู้ขาย → รับบางส่วน / รับครบ หรือยกเลิก (ต้องมีเหตุผล)
  - ยอดไม่เกิน 50,000 บาท อนุมัติอัตโนมัติ · เกินต้องผู้จัดการ · เกิน 200,000 ต้อง GM / MD (ผู้จัดการอนุมัติขั้นแรกได้) · ผู้สร้างอนุมัติใบตัวเองไม่ได้ · ตีกลับต้องมีเหตุผล วงเงินอยู่ใน `Pd_PurchaseSetting`
  - รับของได้เฉพาะใบที่ส่งผู้ขายแล้ว · ใส่วันที่รับได้ (ไม่เป็นวันอนาคต ไม่ก่อนวันสั่ง) · เลขเอกสารรับต้องมีและไม่ซ้ำในผู้ขายเดียวกัน · รับเกินยอดค้างแจ้งข้อผิดพลาด · ราคาตอนสั่ง (`OrderCost`) เก็บแยกจากราคารับจริง
  - ใบเลยวันนัดส่งขึ้นแท็บ "เลยกำหนดส่ง" · แท็บผลงานผู้ขาย : ตรงเวลา % ใช้เวลาจริงเทียบระยะส่ง ราคาเบี่ยง และงานส่งซ่อมผู้รับเหมา (`Qt_RepairSend`)
  - รับของแต่ละครั้ง = เจ้าหนี้ 1 ใบ ครบกำหนด = วันรับ + เครดิตผู้ขาย · หน้า finance "เจ้าหนี้ผู้ขาย" บันทึกเลขใบแจ้งหนี้และการจ่าย ยอดที่จ่ายเป็นเงินออกในกระแสเงินสด
  - ใบเสนอราคาสินค้าที่ได้ PO แล้วยังไม่ออก Invoice (จับคู่ชื่อสินค้าผ่าน `Pd_ProductAlias`) = ลูกค้ารอของ หักออกจากยอดพร้อมขายก่อนแนะนำสั่ง ของไม่พอ = ด่วน · ของเข้าแล้วพอส่ง ขึ้น "งานของฉัน" ของ Sale
  - พิมพ์ใบสั่ง A4 (`/procurement/po-print.html?no=` ที่อยู่เดิม `/product/po-print.html`) ใช้หัวบริษัทจากแบบฟอร์มใบเสนอราคา
  - สิทธิ์ : ผู้ขายและใบสั่ง = เจ้าหน้าที่และผู้จัดการ · อนุมัติ = ผู้จัดการ (ADMIN ไม่ผ่านอัตโนมัติ) · รับของ = เจ้าหน้าที่ บัญชี ผู้จัดการ · เจ้าหนี้ = บัญชีและผู้จัดการ · Sale ดูอย่างเดียว
  - สัญญาผู้ขาย (`Pd_SupplierContract`) และไฟล์แนบใบสั่ง (`Pd_PoFile` PDF/PNG/JPG ไม่เกิน 10 MB ใน `FILES_DIR`) อยู่ที่หน้าสั่งซื้อแท็บสัญญาและในหน้าต่างใบสั่ง · ติดตั้งด้วย [Procurement_Docs.sql](../Database/Procurement_Docs.sql)
- **อบรมเข้าลูกหนี้** (`sp_Tr_SetBilling` ใน Finance_Collect.sql) : วางบิลต้องใส่เลขและวันที่ใบแจ้งหนี้ รับเงินต้องใส่วันรับเงิน (เลขใบเสร็จไม่บังคับ) ใบที่วางบิลแล้วเข้า `v_Ac_OpenInvoice` เป็น Biz `TRN` จึงนับเครดิตเทอม ขึ้นหน้าทวงหนี้ / เครดิตลูกค้า / งานของฉัน และทวงได้จากแท็บ "ค้างชำระ" ของหน้าอบรม · หน้าใบแจ้งหนี้ของ finance แสดงใบอบรมด้วย (รายการที่รับเงินก่อนมีระบบวางบิลและไม่มีวันที่ใบไม่นับ)
- **ทะเบียนลูกค้า** (`/customers/master.html`, `/api/customer`) : ลูกค้าที่มาจาก CalLAB แก้ชื่อ ที่อยู่ เบอร์ อีเมล ในโปรแกรม CalLAB (ซิงก์ทับทุกคืน) ที่นี่แก้ได้ ประเภท เลขผู้เสียภาษี เครดิต หมายเหตุ ผู้ติดต่อที่เพิ่มเอง และที่อยู่จัดส่ง
  - ลูกค้าใหม่สร้างในระบบขายได้ทันที รหัส N / B / F + 5 หลัก (ผู้ใช้ / นายหน้า / ฟรีแลนซ์) ตรวจเลขผู้เสียภาษีและเตือนชื่อ / เลขผู้เสียภาษี / อีเมลซ้ำ
  - สร้างจากโอกาสขายในไปป์ไลน์ได้ (ปุ่ม "สร้างเป็นลูกค้า") ดีลจะผูกกับรหัสใหม่
  - เมื่อ CalLAB สร้างลูกค้ารายเดียวกันแล้ว ใช้ "รวมลูกค้า" ย้ายใบเสนอราคา ดีล ผู้ติดต่อ สัญญา ฯลฯ ไปรหัส CalLAB แล้วปิดรหัสเดิม (ย้อนกลับไม่ได้ บันทึกใน `Cus_MergeLog`) รวมถึงใบขายสินค้า บันทึกการทวงหนี้ เครื่องมือ Recall และประวัติ
  - **เปลี่ยนชื่อ / ย้ายที่อยู่** (นิติบุคคลเดิม เลขผู้เสียภาษีเดิม) : แก้ที่รหัสเดิม ไม่ต้องโอนยอด ระบบเก็บค่าเดิมใน `Cus_PartyHist` พร้อมเหตุผลที่กรอก (ลูกค้า CalLAB บันทึกตอน sync ผู้แก้ = CalLAB) แสดงในแท็บประวัติของทะเบียนและไทม์ไลน์ลูกค้า 360 ค้นด้วยชื่อเดิมได้ ใบเสนอราคาร่างเปลี่ยนชื่อตาม ใบที่ออกไปแล้วคงชื่อเดิม
  - **เปลี่ยนนิติบุคคล** (เลขผู้เสียภาษีใหม่ เช่น หจก. เป็นบริษัท ควบรวม ขายกิจการ `POST /api/customer/succeed` บัญชีและผู้จัดการ) : สร้างรหัสใหม่ก่อน (ลูกค้า CalLAB สร้างใน CalLAB) แล้วย้ายงานที่ยังเปิดอยู่ (ใบร่าง / รอ PO ดีล สัญญาที่ยังมีผล ผู้ติดต่อ นายหน้า คำขอ ผู้ดูแล เครื่องมือที่ระบบขายดูแล) ไปรหัสใหม่และปิดรหัสเดิม ใบกำกับและงานเดิมอยู่ที่รหัสเดิมตามกฎหมาย
    - หนี้ค้าง **คงไว้** (ค่าเริ่มต้น) : ทวงที่รหัสเดิม แต่ลูกค้า 360 ของรหัสใหม่แสดงยอดและนับรวมวงเงิน · **โอน** (มีหนังสือรับภาระหนี้) : `v_Ac_OpenInvoice` ให้ลูกหนี้เป็นรหัสใหม่ (`OrigCustomerID` = รหัสบนใบ)
    - รหัสเดิมเปิดใบเสนอราคาใหม่ไม่ได้ · วงเงินเครดิตของรหัสใหม่ไม่คัดลอก ต้องอนุมัติใหม่ · เครื่องมือของลูกค้า CalLAB ต้องย้ายใน CalLAB (ระบบบอกจำนวนที่เหลือ)
- หน้าจอทุกหน้าใช้ธีม Precision จาก `public/shared/sales.css` ดูกติกาที่ [THEME.md](THEME.md) และตัวอย่างชิ้นส่วนที่ `/shared/theme.html`

หน้าจอ, ตัวกรอง, มุมมอง, ใบพิมพ์ และ Export เหมือนต้นแบบ

| ไฟล์ | ใช้ทำอะไร |
|---|---|
| `server.js` | ตัว server : เสิร์ฟหน้าเว็บ + `/api/...` |
| `db.js` | การเชื่อมต่อฐาน (อ่านค่าจาก environment variable) |
| `routes/util.js` | ตัวช่วยที่ทุกโมดูลใช้ : ตรวจข้อมูล, ชื่อผู้ใช้ที่เข้าระบบ, transaction |
| `routes/auth.js` | เข้าระบบ session รหัสผ่าน สิทธิ์ตามบทบาท และ `/api/auth` |
| `routes/scope.js` | ขอบเขตข้อมูลของ Sale ("ลูกค้าของฉัน") ที่ทุกโมดูลใช้ร่วมกัน |
| `public/shared/nav.js` | แถบนำทางกลาง : เติม "เมนู · โมดูล" ให้ทุกหน้า ตารางโมดูลกับโฟลเดอร์หน้าจออยู่ที่ `MODS` ในไฟล์นี้ (กติกาใน [THEME.md](THEME.md) ข้อ 6) |
| `tools/user-add.js` | สร้างผู้ใช้จากบรรทัดคำสั่ง (ผู้ดูแลระบบคนแรก) |
| `modules/sales/` | API และหน้าใบเสนอราคา เส้นทางอ่าน `/api/sales` ไม่มีหน้าจอเรียก และจะเลิกใช้ 30 มิ.ย. 2027 |
| `modules/crm/` | API และหน้าลูกค้า งานของฉัน ไปป์ไลน์ งานรอ PO ความพึงพอใจ Recall สถานะ เส้นทางอ่านตาม `/api/crm` |
| `modules/training/` | API และหน้าอบรม เส้นทางอ่านตาม `/api/training` ของระบบอบรม |
| `modules/repair/` | API และหน้างานซ่อม ภาพรวม บอร์ดสถานะ ประวัติ คิวช่าง ส่งผู้รับเหมา เส้นทางตาม `/api/scheduling/repair` |
| `modules/procurement/` | API และหน้าจัดซื้อ ภาพรวม ผู้ขาย สถานะใบสั่ง ประวัติ ต้นทุน เส้นทางตาม `/api/procurement` · หน้าสั่งซื้อ `/procurement/purchase.html` · เส้นทางเดิมใต้ `/api/product` (supplier/po/receive-po/purchase) ยังชี้มาที่ legacy |
| `modules/product/` | API และหน้างานวันนี้ สต็อก ส่งของ จับคู่ชื่อ อนุมัติ GP รอบซื้อซ้ำ เส้นทาง `/api/product`, `/product/menu.html`, `/product/` |
| `modules/finance/` | API และหน้าการเงิน ลูกหนี้ รับเงิน ภาษี ค่าใช้จ่าย งบประมาณ กระทบยอดธนาคาร เส้นทางอ่านตาม `/api/finance` |
| `modules/kpi/` | API และหน้าแดชบอร์ดขาย สกอร์การ์ด บันทึกเหตุการณ์ เส้นทาง `/api/kpi`, `/kpi/menu.html`, `/kpi/dashboard.html`, `/kpi/events.html` · KPI เซลล์สอบเทียบ: รายงาน `salescal.js` (`/api/kpi/salescal` และที่อยู่เดิม `/api/ops/salescal`) หน้ากรอก `/kpi/salescal.html` และ API กรอก `salescalInput.js` ที่ต่อไว้ใต้ `/api/crm` เพราะ Sale เป็นผู้กรอก |
| `modules/ops/` | API และหน้าเฝ้าสำหรับผู้จัดการฝ่ายขาย เส้นทาง `/api/ops`, `/ops/` ที่อยู่สกอร์การ์ดเดิมใต้ `/ops/` และ `/api/ops` ยังเปิดได้ |
| `public/shared/pcal.js` | ใบเสนอราคาสำหรับพิมพ์ / PDF และแบบฟอร์ม (ใช้ร่วมทั้ง 2 หน้า Quotation) |
| `test/recall_api_test.js`, `test/quotation_api_test.js`, `test/status_api_test.js`, `test/account_api_test.js`, `test/product_api_test.js` | ทดสอบ API กับฐานทดสอบ แล้วคืนข้อมูลเดิม |

## ต้องมี

- Node.js 20 ขึ้นไป (`package.json` engines)
- ฐานที่ติดตั้งสคริปต์ระบบขายแล้ว (`Recall_System.sql`, `Quotation_List.sql`, `Quotation_Calibration.sql`, `Status_Checking.sql`, `Product_Stock.sql` รวม `sp_Pd_SaveProduct`) เช่นฐานทดสอบจาก [TestKit](../Database/TestKit/README.md)
  แล้วจึง [CrmAccount_Rules.sql](../Database/CrmAccount_Rules.sql) และ [SalesFlow_Rules.sql](../Database/SalesFlow_Rules.sql) และ [Auth_Customer.sql](../Database/Auth_Customer.sql) ตามลำดับ (รันซ้ำได้)
  `sqlcmd -S .\SQLEXPRESS -d CalLAB_Test -E -C -I -f 65001 -i Auth_Customer.sql`
- ผู้ดูแลระบบคนแรก : `node tools/user-add.js admin "ชื่อผู้ดูแล" ADMIN` (พิมพ์รหัสผ่านชั่วคราว) แล้วเพิ่มผู้ใช้อื่นที่ `/admin/users.html`
- Windows Authentication : ต้องมี **ODBC Driver 17 หรือ 18 for SQL Server** (มักติดมากับ SQL Server / SSMS)
- งานตามเวลา : SQL Server ตัวเต็มใช้ [SQL_Agent_Jobs.sql](../Database/SQL_Agent_Jobs.sql) · SQL Express ไม่มี Agent ให้รัน [Register-SalesJobs.ps1](../Database/Register-SalesJobs.ps1) (ซิงก์คืน 02:00, Recall 07:30, ปิดเดือน KPI วันที่ 1 เวลา 03:00) งานเดินเมื่อบัญชีที่ลงทะเบียนเข้าสู่ระบบอยู่ บัญชีนั้นต้องเป็น SALES_MGR / GM / MD ใน `Sys_UserRole`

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
| `DB_USER`, `DB_PASSWORD` | ไม่ตั้ง | ไม่ตั้ง = Windows Authentication ของบัญชีที่รัน API (ไดรเวอร์ msnodesqlv8 ใช้ได้บน Windows เท่านั้น) · ตั้ง = SQL Login ผ่าน TCP (tedious ใช้ได้ทุกระบบ ต้องเปิด Mixed Mode และ TCP ที่ SQL Server แล้วให้ login นั้นอยู่ใน role `SalesApp` ของ `Grant_App.sql`) · ทางนี้ยังไม่ได้ทดสอบกับเครื่องจริง เพราะฐานทดสอบปิด Mixed Mode · msnodesqlv8 ติดตั้งบน Linux / Docker ไม่ได้ ถ้าจะรันที่นั่นต้องย้ายเป็น optionalDependencies ก่อน (ยังไม่ได้ทำ) |
| `DB_ODBC_DRIVER` | `ODBC Driver 18 for SQL Server` | เปลี่ยนเป็น 17 ถ้าเครื่องมีแค่ 17 |
| `PORT` | `3000` | |
| `HOST` | `127.0.0.1` | ฟังเฉพาะเครื่องนี้  TLS อยู่ที่ reverse proxy |
| `TRUST_PROXY` | ไม่ตั้ง | ตั้ง `1` เมื่อมี IIS หรือ Caddy อยู่หน้า server เพื่อให้ cookie ใส่ `Secure` |
| `FILES_DIR` | `Api/storage` | โฟลเดอร์เก็บไฟล์แนบ (PO / ใบขอลูกค้า) ควรเป็นไดรฟ์ที่สำรองข้อมูล ไม่อยู่ใน git |

```powershell
$env:DB_SERVER = 'SQLSRV01'; $env:DB_NAME = 'CalLAB'; npm start
```

## ก่อนใช้งานจริง

- ติดตั้ง SQL ด้วย [Install-Sales.ps1](../Database/Install-Sales.ps1) อย่ารันไฟล์ทีละไฟล์แล้วย้อนลำดับ สคริปต์นี้รันตามลำดับแล้วตรวจ procedure สำคัญท้ายสุด
- ใบเสนอราคา Phase 1–5 และพอร์ทัลลูกค้าอยู่ในขั้น 43 [Quotation_Portal.sql](../Database/Quotation_Portal.sql) ของ Install-Sales.ps1 แล้ว (เดิมติดตั้งแยกด้วย `npm run db:quotation-*`) ตอนพัฒนารันไฟล์เดียวกับฐาน TestKit ได้ด้วย `npm run db:apply -- Quotation_Portal.sql`
  - Phase 1 : คู่บริการ เวอร์ชันใบ ร่างบนเซิร์ฟเวอร์ การตรวจยอดก่อนพิมพ์
  - Phase 2 : [ติดตามงาน 360°](modules/crm/public/track/) ที่ `/track/` · ค้นหาทั้งระบบด้วย Ctrl+K · งานของฉันเรียงตามความเร่งด่วน · เปรียบเทียบ Revision และนำเข้า CSV
  - Phase 3 : จองสต็อกจาก PO · ศูนย์เอกสาร `/docs/` · กำไรประมาณการเทียบจริง `/finance/profit.html` · workflow เมื่อเปลี่ยนสถานะใบ
  - Phase 4 : พอร์ทัลลูกค้าแบบ magic-link `/portal/` · อนุมัติใบออนไลน์ · แนบ PO · ติดตามงานด้วย QR · แบบประเมิน CSAT
  - ศูนย์ลูกค้า `/portal/home.html` : ขอนัดรอบสอบเทียบ (ขั้น 47) · ตอบราคาใบซ่อมที่รอลูกค้าอนุมัติ และสมัครอบรมรุ่นสาธารณะเอง (ขั้น 50 [Portal_SelfService.sql](../Database/Portal_SelfService.sql)) แจ้ง Sale และเจ้าหน้าที่ทันที
  - Phase 5 : [ช่วยตัดสินใจ](modules/crm/public/insights/) ที่ `/insights/` · ผู้ช่วยขายจากกฎ · พยากรณ์ขาย · สุขภาพลูกค้า · Predictive Recall
  - หลัง Phase 5 : พอร์ทัลพิมพ์/PDF · ใบรับรอง · ประวัติสอบเทียบ · HUB หลายใบ · OTP อีเมลลูกค้า · ส่งลิงก์พอร์ทัลอัตโนมัติ · Insights ปุ่มทำต่อและร่างอีเมล · พยากรณ์เทียบเป้า · กำไรสรุปตามลูกค้า/ประเภท/Sale · `/m/` ออกพบลูกค้า
- ร่างอีเมลผู้ช่วยขายใช้กฎในระบบเป็นค่าเริ่มต้น ถ้าตั้ง `ASSISTANT_LLM_URL` (และ optional `ASSISTANT_LLM_KEY`) จะลองปรับข้อความผ่าน LLM แล้วค่อย fallback เป็นกฎ รอได้ `ASSISTANT_LLM_TIMEOUT_MS` (ค่าเริ่ม 8000) ทุกครั้งที่ร่างถูกบันทึกใน `Sys_AssistantLog` (ไม่เก็บเนื้อความ) ดูสถานะและการใช้ที่ `/admin/assistant.html` · ข้อความที่ส่งออกมีชื่อลูกค้า / ผู้ติดต่อ / เลขใบ ตกลงเรื่องข้อมูลกับผู้ให้บริการก่อนเปิด
- วาง TLS ไว้หน้า server ตามตัวอย่างใน `deploy/Caddyfile` หรือ `deploy/web.config` แล้วตั้ง `TRUST_PROXY=1` อย่าเปิด `HOST=0.0.0.0` ให้เครื่องอื่นเข้าตรงที่พอร์ตของ Node
- ให้โปรเซสขึ้นเองหลังรีบูต: `tools/install-service.ps1` (NSSM, pm2 หรือ Task Scheduler) log อยู่ที่ `logs/server.log`
- สำรองฐานและโฟลเดอร์ไฟล์แนบคู่กัน: `tools/backup-sales.ps1 -Register` งาน SQL Agent `Sales - Nightly Backup` สำรองเฉพาะฐาน
- ทดสอบกู้คืนทุกสัปดาห์: `tools/restore-test.ps1 -Database CalLAB -Register` (อาทิตย์ 03:00) ตรวจไฟล์ .bak ล่าสุด กู้เป็น `CalLAB_RestoreTest` แล้ว DBCC CHECKDB เทียบจำนวนแถวตารางหลัก เตือนถ้าไฟล์เก่ากว่า 48 ชั่วโมง แล้วลบฐานทดสอบ ผลอยู่ที่ `logs/restore-test_*.txt` ไม่ผ่าน = exit 1
- ข้อผิดพลาด 500 ส่งข้อความกลางพร้อมรหัสอ้างอิง รายละเอียด SQL อยู่ใน `logs/server.log`
- บันทึกการกระทำอยู่ที่ `/admin/audit.html` (ผู้จัดการ) หลังรัน `Audit_Log.sql`
- แจ้งเตือนในระบบขึ้นที่หน้าแรก เมื่องาน `Sales - Notify` รันแล้ว (รวมงานซ่อมเกินเกณฑ์ `REPAIR_LATE` และยอดขายกลางเดือนตามไม่ทันเป้า `KPI_PACE` ตั้งแต่วันที่ 15) การส่งอีเมลใช้ `SMTP_HOST` หรือ `NOTIFY_WEBHOOK` การส่ง LINE ใช้ `LINE_TOKEN` กับ `LINE_TO`
- เรื่องรออนุมัติ (ใบเสนอราคา ใบสั่งซื้อ รายจ่าย ตัดหนี้ ส่วนลดอบรม) ส่งทุก 15 นาที 07:00-20:00 ด้วยงาน `Sales - Notify Approvals` (`node tools/notify-send.js --urgent`) ตั้ง `APP_URL` (เช่น `https://sales.บริษัท.co.th`) ข้อความจึงมีลิงก์ไปที่เอกสารนั้น กดแล้วต้องเข้าระบบก่อน แล้วหน้าเปิดเอกสารให้ (ไม่มีลิงก์ที่อนุมัติได้โดยไม่เข้าระบบ)
- สรุปรายสัปดาห์อยู่ที่แท็บ "สรุปรายสัปดาห์" ของ `/ops/#week` (ที่อยู่เดิม `/ops/weekly.html` พาไปที่แท็บนี้) ส่งเช้าวันจันทร์ด้วยงาน `Sales - Weekly Report`
- ส่งใบเสนอราคาทางอีเมล (ปุ่ม "ส่งอีเมล" ในหน้าใบ) เข้าคิว `Sys_Outbox` (ขั้น 62) แล้วงาน `Sales - Outbox` (`node tools/outbox-worker.js` ทุก 5 นาที) ส่งจริงผ่าน SMTP ที่ตั้งใน `SMTP_HOST` · อีเมลมีลิงก์พอร์ทัล เมื่อลูกค้าเปิดดูใบจากลิงก์ ระบบบันทึกไว้ (`Qt_QuoteOpen`) และขึ้นในรายการใบ รายงานติดตาม และงานแนะนำของ Sale
- เครื่องมือบัญชี (ขั้น 63 `Account_Tools.sql`) : ปิดงวด `/finance/close.html` · ตรวจภาษีซื้อและไฟล์ยื่น `/finance/tax.html#issues` · รอบจ่ายผู้ขาย `/finance/payrun.html` · ใบแจ้งยอดลูกค้า `/finance/statement.html` · สมุดรายวัน / งบทดลอง `/finance/journal.html` · สินทรัพย์ `/finance/assets.html` · เงินสดย่อย `/finance/petty.html` · ค่าตั้ง `/finance/settings.html` (ผู้จัดการ) · สิ่งที่ส่งออกนอกบริษัท (QR พร้อมเพย์ ใบแจ้งยอดอัตโนมัติ e-Tax ทางอีเมล) ปิดไว้จนผู้จัดการเปิด · ใบแจ้งยอดอัตโนมัติใช้งาน `Sales - Statement` (`node tools/statement-mail.js` ทุกวัน 08:30 ส่งเฉพาะวันที่ตั้ง) และงาน `Sales - Outbox` ส่งจริง
- งานบัญชีใช้ง่ายขึ้น (ขั้น 67 `Account_Usability.sql` · `modules/finance/assist.js`) : แดชบอร์ดบัญชีแสดงรอบจ่ายรออนุมัติ / ถึงวันจ่าย ภาษีซื้อที่ต้องตรวจ เงินสดย่อย กำหนดยื่นภาษี และหัวข้อปิดงวดเดือนก่อนที่ค้าง · ลิงก์ตรวจก่อนปิดเปิดหน้าปลายทางที่กรองเดือนไว้แล้ว (ทุกหน้ารายการรับ `?q= &from= &to= &chip= &quick=`) · แจ้งเตือน `PAYRUN_APPROVAL` (อีเมลด่วนทุก 15 นาที) `PAYRUN_DUE` `TAX_DUE` · ช่องผู้ขายค้นจากทะเบียนพร้อมเลขภาษี (`party-pick.js`) · ส่งใบแจ้งยอดหลายราย · นำเข้าไฟล์ statement ธนาคารแบบจับคอลัมน์และบันทึกรูปแบบ (`bankfile.js` อ่าน พ.ศ. / Windows-874) · รูปใบเสร็จจากมือถือ (`attach.js` เก็บใน `FILES_DIR/account/`) บังคับแนบเมื่อผู้จัดการตั้งยอดที่ค่าตั้ง (เริ่ม 0 = ไม่บังคับ) · ฐานที่ลงไว้ก่อนต้องรัน `Notify.sql` ใหม่หลังขั้น 67
- ใช้งานง่ายขึ้นทุกโมดูล (ขั้น 68 `Usability_Common.sql`) : ทุกหน้ารายการบันทึกตัวกรองของตัวเองได้ (☆ · `/api/me/views`) · หน้าต่างฟอร์ม Ctrl+S = บันทึก และถามกู้คืนค่าที่แก้ค้าง · เลือกหลายแถวแล้วทำพร้อมกัน (ส่งใบประกาศ ขอซื้อของต่ำกว่าจุดสั่ง) · สแกนบาร์โค้ดด้วยกล้องที่สต็อก / นับสต็อก / ส่งของ (`shared/scan.js`) · ผู้เรียนเช็กชื่อเองด้วย QR (`/training/checkin.html`) · แจ้งเตือนเซลล์ `QUOTE_OPENED` `QUOTE_RENEW` · สรุปเช้าทางอีเมลเฉพาะคนที่เลือกรับที่หน้ามือถือ (งาน `Sales - Morning Brief` · `node tools/morning-brief.js --dry-run` ดูตัวอย่าง) · ปุ่มพูดแทนพิมพ์ในหน้ามือถือ (เสียงไปแปลงที่บริการของเบราว์เซอร์ เริ่มเมื่อกดเท่านั้น) · ฐานที่ลงไว้ก่อนต้องรัน `Notify.sql` ใหม่หลังขั้น 68
- ที่อยู่เดิม `/api/sales`, `/api/sales-quotation`, `/sales-quotation/`, `/ops/dashboard.html`, `/ops/events.html`, `/kpi/` (งานรอ PO), `/kpi/quality.html`, `/product/purchase.html`, `/product/po-print.html` และเส้นทาง legacy ของซ่อมกับจัดซื้อจะเลิกใช้วันที่ 30 มิถุนายน 2027 เส้นทางที่ไม่มีหน้าจอเรียกไม่ทำหน้าใหม่ หน้า crm ที่ใช้งานอยู่ยังเรียก `/api/crm/overview`, `/my-work`, `/customers`, `/customer`, `/board`, `/kpi` เหมือนเดิม

## แยกไฟล์ของโมดูลที่ใหญ่

ใบเสนอราคาแยกอนุมัติ ไฟล์แนบ และ revision ไว้ที่ `modules/sales/quoteApprove.js`, `quoteFile.js`, `quoteRev.js`  crm แยกสัญญาไว้ที่ `modules/crm/crmContract.js` และไทม์ไลน์กับคุณภาพไว้ที่ `crmQuality.js`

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
| `POST expire` | `{nos?}` ปิดใบรอ PO ที่หมดอายุยืนราคาเป็นไม่ได้งาน (`EXPIRED`) ไม่ส่ง `nos` = ทุกใบในขอบเขต คืน `closed`, `skipped` | `sp_Qt_SetStatus` |
| `GET customer?cid=` | ที่อยู่ / โทร / ผู้ติดต่อ / Sale ล่าสุดของลูกค้า | `Cus_` + ใบเดิม |
| `GET catalog` · `GET price-history` | รายการ Description มาตรฐาน · ประวัติราคาตามรุ่น | `v_Qt_DescriptionCatalog`, `v_Qt_PriceHistory` |
| `GET form` · `POST form` | แบบฟอร์มใบเสนอราคา (โลโก้, ข้อความ, VAT, เบอร์ Sale) | `sp_Qt_SaveFormSetting` |
| `GET approvals` | ระดับการอนุมัติ, คำขอ 200 รายการล่าสุด พร้อมผู้ตัดสินแต่ละระดับ และ `state` (`STALE` = ยอดเปลี่ยน ต้องขอใหม่) | `Qt_ApprovalLevel`, `v_Qt_ApprovalState` |
| `POST approve-request` | `{no, reason}` ขออนุมัติ คืน `required` = จำนวนระดับที่ต้องผ่าน | `sp_Qt_RequestQuoteApproval` |
| `POST approve` | `{no, decision: APPROVED/REJECTED, note}` ตัดสินระดับปัจจุบัน ต้องมีชื่อผู้ใช้ | `sp_Qt_DecideQuoteApproval` |
| `POST file?no=&kind=PO\|CN&name=` | body = ตัวไฟล์ (`application/octet-stream`) ตรวจชนิดจากเนื้อไฟล์ ชื่อบนดิสก์สร้างใหม่ | `sp_Qt_AddFile` |
| `GET files?no=` · `GET file?id=` หรือ `?no=&kind=` | รายการไฟล์ของใบ · เปิดไฟล์ (ล่าสุดของชนิดนั้น) | `Qt_QuotationFile` |
| `GET jobcard?no=` | ใบงานสำหรับช่าง : รายการเครื่อง, ทบทวนสัญญา, คำขอลูกค้า, เรื่องที่ยังไม่ตรงกับสัญญา **ไม่ส่งราคา** | |
| `GET discrepancies?no=&open=1` · `POST discrepancy` · `POST discrepancy-close` | ทะเบียนใบไม่ตรงกับสัญญา / PO : เพิ่ม แก้ ปิด (`RESOLVED` / `CANCELLED`) | `sp_Qt_SaveDiscrepancy`, `sp_Qt_CloseDiscrepancy` |

### Status (`/api/status/...`)

| | | เรียก |
|---|---|---|
| `GET data` | ทุกรอบของเครื่อง : สถานะที่คำนวณแล้ว, เหตุผลพักงาน, เป้า TAT และเกณฑ์ติดตามชำระ | `v_St_Status`, `St_HoldReason`, `St_Setting` |
| `POST hold` | `{calid, rn, hold, remark}` พักงาน / หมายเหตุ (`hold` ว่าง = ไม่พักงาน) เครื่องที่ส่งคืนแล้วตั้งพักงานไม่ได้ | `sp_St_SetHold` |
| `GET cert-delivery?calid=&rn=` หรือ `?cid=` | ประวัติการส่งใบรับรอง (`data` มีฟิลด์ `CertSent` = วันที่ส่งล่าสุด) | `St_CertDelivery` |
| `POST cert-delivery` | `{items:[{calid, rn}], date, ch, to, track, note}` บันทึกส่งใบรับรอง | `sp_St_AddCertDelivery` |
| `POST cert-delivery-void` | `{id, reason}` ยกเลิกรายการที่บันทึกผิด | |

### CRM ไทม์ไลน์ และไปป์ไลน์

| | | เรียก |
|---|---|---|
| `GET /api/crm/timeline?cid=&kind=&top=` | เหตุการณ์ของลูกค้ารวมเส้นเดียว ใหม่ไปเก่า : ติดตามใบ, สถานะใบ, ทบทวนสัญญา, อนุมัติ, ไม่ตรงกับสัญญา, Recall, ส่งใบรับรอง, ความพึงพอใจ, ข้อร้องเรียน, โอกาสขาย, ทวงหนี้, ชื่อ / ที่อยู่, บันทึกการติดต่อ | อ่านตารางเดิม |
| `GET /api/crm/activity?cid=` | บันทึกการติดต่อของลูกค้า (ใหม่ไปเก่า) + ผู้ติดต่อ + ใบที่ยังเปิด สำหรับหน้าต่างบันทึก | `Crm_Activity` |
| `POST /api/crm/activity` | `{cid, kind (CALL VISIT EMAIL LINE MEET NOTE), date, contactId หรือ contact, subject, detail, qn, next, nextAction, closeId}` บันทึกการติดต่อ ชื่อผู้บันทึก / Sale มาจากการเข้าระบบ · `closeId` = ปิดนัดเดิมที่ติดตามครั้งนี้ · นัดที่ถึงกำหนดขึ้น "วันนี้ต้องทำ" ของงานของฉัน · นับใน KPI ACTIVITY | `Crm_Activity` |
| `POST /api/crm/activity/done` · `/void` | `{id}` ปิดนัดโดยไม่บันทึกใหม่ · `{id, reason}` ยกเลิกรายการ (ผู้บันทึกเองหรือผู้จัดการ ไม่ลบแถว) | `Crm_Activity` |
| `GET /api/pipeline/data?all=1` | ขั้น, เหตุผล, Sale, ดีล (ปิดแล้วเฉพาะ 180 วัน ถ้าไม่ใส่ `all`) และยอดคาดการณ์ตามเดือน / Sale | `v_Crm_Pipeline` |
| `POST /api/pipeline/save` | `{id, title, cid หรือ prospect, contact, tel, source, service, value, prob, close, owner, qn, note}` | `sp_Crm_SaveOpportunity` |
| `POST /api/pipeline/stage` | `{id, stage, qn, reason, note}` ย้ายขั้น | `sp_Crm_SetOppStage` |
| `GET /api/pipeline/hist?id=` | ประวัติการย้ายขั้น | `Crm_OppHist` |

### Account (`/api/account/...`)

| | | เรียก |
|---|---|---|
| `GET data` | ใบแจ้งหนี้สอบเทียบจาก `St_ItemTrack` รวมกับบรรทัดขายสินค้า `Pd_SaleLine` สถานะ `OPEN` / `PARTIAL` / `PAID` จากเลข RV | อ่านอย่างเดียว |

### Product (`/api/product/...`)

| | | เรียก |
|---|---|---|
| `GET data` | หมวด, ผู้ขาย, สินค้า (รวมที่ปิดใช้งาน), ความเคลื่อนไหวและบรรทัดขายล่าสุด 400 รายการ | `Pd_Category`, `Pd_Product`, `Pd_StockMove`, `Pd_SaleLine` |
| `GET today` | ใกล้ ROP, ค้างขอ GP, ของเข้าพอส่ง, ยอดติดลบ, ปรับยอด 14 วัน | `v_Pd_Stock`, `Pd_GpApproval`, `v_Pd_SalesDemand` |
| `GET alias` / `POST alias` / `POST alias/delete` | รายการจับคู่ + ชื่อที่ยังไม่จับคู่ · บันทึก/ลบ | `Pd_ProductAlias`, `v_CL_ProductUnmapped` |
| `GET ship` / `POST ship` | บรรทัดพร้อมส่ง · ตัดสต็อก (`sp_Pd_Issue`) และใส่ `InvoiceNo` ในใบเสนอราคา | `v_Pd_SalesDemand`, `Qt_QuotationItem` |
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

### เข้าระบบ (`/api/auth/...`)

| | | เรียก |
|---|---|---|
| `POST /api/auth/login` | `{login, password}` ได้ cookie `sid` (HttpOnly, SameSite=Strict) ผิด 5 ครั้งล็อก 15 นาที | `sp_Sys_LoginAttempt` |
| `GET /api/auth/me` | ผู้ใช้ปัจจุบัน `{login, name, saleName, roles, mustChange, canSeeAll}` | `Sys_Session` |
| `POST /api/auth/logout` | ออกจากระบบ | |
| `POST /api/auth/password` | `{current, password}` อย่างน้อย 8 ตัว มีทั้งตัวอักษรและตัวเลข | `sp_Sys_SetPassword` |
| `GET /api/auth/users` | ผู้ใช้ บทบาท ชื่อ Sale ประวัติเข้าระบบ 100 รายการ (ผู้ดูแลระบบ) | |
| `POST /api/auth/users` | `{isNew, login, name, saleName, email, roles[], active, reset}` ได้ `tempPassword` เมื่อสร้างหรือรีเซ็ต | `sp_Sys_SaveUser` |
| `POST /api/auth/users/revoke` | `{login}` ออกจากระบบทุกเครื่อง | |

### ทะเบียนลูกค้า (`/api/customer/...`)

| | | เรียก |
|---|---|---|
| `GET /api/customer/lookups` | ประเภท Sale การชำระ ประเภทที่อยู่ และสิทธิ์ `canCredit` / `canMerge` | |
| `GET /api/customer/list?inactive=1` | ทะเบียนลูกค้า | `v_Cus_Master` |
| `GET /api/customer/get?cid=` | ลูกค้า ช่องที่ล็อก (มาจาก CalLAB) ที่อยู่ ผู้ติดต่อ ประวัติรวม ดีล | |
| `GET /api/customer/dup?name=&tax=&email=&exclude=` | ลูกค้าที่อาจซ้ำ | `fn_Cus_NormName` |
| `POST /api/customer/save` | `{cid (ว่าง = ใหม่), ...ช่องที่ส่ง, contact, fromOpp, confirmDup}` ช่องที่ไม่ส่งคงค่าเดิม อาจซ้ำได้ 409 `{dup}` | `sp_Cus_SaveParty` |
| `POST /api/customer/contact` | ผู้ติดต่อ (ของ CalLAB แก้ได้แค่ Recall / ใช้งาน) | `sp_Cus_SaveContact` |
| `POST /api/customer/address` | ที่อยู่ทีละประเภท (ของ CalLAB แก้ได้แค่ที่อยู่จัดส่ง) | `sp_Cus_SaveAddress` |
| `POST /api/customer/merge` | `{from, into}` (ผู้จัดการ) | `sp_Cus_Merge` |

## ทดสอบ

```powershell
npm start                  # หน้าต่างหนึ่ง
npm test                   # อีกหน้าต่าง : ตรวจธีมหน้าจอ แล้วทดสอบ API ทั้ง 54 สคริปต์ (BASE_URL=... ชี้เซิร์ฟเวอร์อื่นได้)
npm run lint:ui            # ตรวจว่าทุกหน้าใช้ธีมกลาง ไม่มีรหัสสีเขียนเอง (ไม่ต้องเปิดเซิร์ฟเวอร์)
npm run test:nav           # แถบนำทางกลาง : ตารางโมดูลตรงกับโฟลเดอร์ ลิงก์ระหว่างหน้าเปิดได้ทุกลิงก์ ที่อยู่เดิมของหน้าที่ย้าย (อ่านอย่างเดียว)
npm run test:recall        # เฉพาะ Recall
npm run test:quotation     # เฉพาะ Quotation
npm run test:quotation-phase1 # ใบเสนอราคา Phase 1 : คู่บริการ เวอร์ชัน ร่างบนเซิร์ฟเวอร์ ยอดพิมพ์ แล้วลบใบทดสอบ
npm run db:apply -- Quotation_Portal.sql # รันไฟล์ SQL หนึ่งไฟล์ใน Database กับฐาน TestKit (ฐานอื่นต้องใส่ชื่อฐานต่อท้าย)
npm run test:phase2        # Phase 2 : ติดตามงาน 360° ค้นหาข้ามโมดูล และคะแนนความสำคัญในงานของฉัน
npm run test:phase3        # Phase 3 : ศูนย์เอกสาร จองสต็อก กำไรประมาณการเทียบจริง และ workflow
npm run test:phase4        # Phase 4 : พอร์ทัลลูกค้า อนุมัติออนไลน์ แนบ PO ติดตามงาน QR และ CSAT
npm run test:phase5        # Phase 5 : ช่วยตัดสินใจ ผู้ช่วยขาย พยากรณ์ สุขภาพลูกค้า Predictive Recall
npm run test:upgrade       # อัปเกรดหลัง Phase 5 : portal PDF/HUB/OTP · insights draft · profit groups
npm run test:legacy        # มุมมองโปรแกรมเดิม : ค่าคอมผู้ติดต่อ ใบเสนอราคาอบรม
npm run test:booking       # ลูกค้าขอนัดสอบเทียบจากพอร์ทัล แล้วคืนสถานะ Recall เดิม
npm run test:portal-self   # พอร์ทัล : ลูกค้าตอบราคาซ่อม และสมัครอบรมเอง แล้วคืนค่าเดิม
npm run test:stock-count   # นับสต็อกเป็นรอบ : เปิด กรอก ลงยอด (ผู้ลงไม่ใช่ผู้เปิด) ยกเลิก แล้วลบข้อมูลทดสอบ
npm run docs:check         # openapi.yaml มีทุกเส้นทางที่หน้าจอเรียก (-- --write เพิ่มรายการขั้นต่ำให้ แล้วเติม schema เอง)
npm run test:status        # เฉพาะ Status
npm run test:account       # เฉพาะ Account (อ่านอย่างเดียว)
npm run test:product       # เฉพาะสินค้า แล้วลบรายการทดสอบ
npm run test:plan          # ภาพรวม ซ่อม อบรม จัดซื้อ การเงิน แล้วลบข้อมูลทดสอบ
npm run test:collect       # รับชำระ เครดิต พยากรณ์ และคะแนน KPI (อ่านอย่างเดียว)
npm run test:shop          # สถานะงานซ่อมและวงเงินเครดิต แล้วคืนค่าเดิม
npm run test:close         # สัญญารายปีและคำขอตัดหนี้ แล้วลบข้อมูลทดสอบ
npm run test:income        # รายงานรายได้ และโอนผู้ดูแลกลุ่ม 2 แล้วคืนค่าเดิม
npm run test:books         # สมุดรายจ่าย งบประมาณ สถานะลูกค้า และโอนกลุ่ม 1 แล้วคืนค่าเดิม
npm run test:rules         # ทบทวนสัญญา อนุมัติกำไร คำขอลูกค้า ค่าคอม วงเงิน คุณภาพ
npm run test:flow          # อนุมัติหลายระดับ ไฟล์ PO Job Card ไม่ตรงกับสัญญา ไปป์ไลน์ ส่งใบรับรอง ไทม์ไลน์ แล้วลบข้อมูลและไฟล์ทดสอบ
npm run test:auth          # เข้าระบบ รหัสผ่าน ล็อก สิทธิ์ตามบทบาท ออกจากระบบ แล้วลบผู้ใช้ทดสอบ
npm run test:crm-scope     # ขอบเขตข้อมูลของ Sale ในโมดูล crm และหน้าแรก crm (อ่านอย่างเดียว)
npm run test:crm-activity  # บันทึกการติดต่อกลาง : ขอบเขต ตรวจข้อมูล นัดใน My Work ไทม์ไลน์ ยกเลิก KPI แล้วลบบันทึกทดสอบ
npm run test:finance-collect # สิทธิ์อ่านการเงิน หนี้เกินกำหนดนิยามเดียว บันทึกการทวง แล้วลบบันทึกทดสอบ
npm run test:training-access # สิทธิ์โมดูลอบรม ขอบเขต Sale วางบิล / รับเงินอบรมเข้าลูกหนี้ แล้วคืนค่าเดิม
npm run test:repair        # งานซ่อม : สิทธิ์ ขอบเขต Sale กติกาขั้นงาน ผู้รับเหมา ต้นทุนจริง ซ่อมซ้ำ รายงาน แล้วลบใบทดสอบ
npm run test:procurement   # จัดซื้อ : สิทธิ์ อนุมัติตามวงเงิน รับของ เลยกำหนด ผลงานผู้ขาย เจ้าหนี้ ลูกค้ารอของ แล้วลบข้อมูลทดสอบ
npm run test:quotation-guard # ใบเสนอราคา : สิทธิ์บันทึก ขอบเขต Sale Control By อนุมัติเอง วงเงิน ทำงานก่อน PO ปิดใบหมดอายุ แล้วลบใบทดสอบ
npm run test:consistency   # ความสอดคล้องข้ามโมดูล : สิทธิ์สต็อก ตัดสต็อกจาก CalLAB เกินกำหนดนิยามเดียว ขอบเขต Sale อบรมในการเงิน แล้วคืนค่าเดิม
npm run test:customer-change # เปลี่ยนชื่อ ที่อยู่ นิติบุคคล (คงหนี้ / โอนหนี้) ประวัติ สิทธิ์ รวมลูกค้าย้ายใบขาย sync ที่อยู่จาก CalLAB (ในทรานแซกชันแล้วย้อนกลับ) แล้วลบข้อมูลทดสอบ
npm run test:customer      # ทะเบียนลูกค้า เลขผู้เสียภาษี ซ้ำ เครดิต ช่องที่ล็อก ผู้ติดต่อ ที่อยู่ สร้างจากดีล รวมลูกค้า แล้วลบ / คืนค่าเดิม
npm run test:dashboard     # แดชบอร์ดใบเสนอราคาและวันยืนราคาในงานของฉัน (อ่านอย่างเดียว)
npm run test:ops           # เฝ้าผู้จัดการฝ่ายขาย : สิทธิ์ ผลตรวจโมดูล บัญชี และงานตามเวลา แล้วลบแถวทดสอบ
```

ชุดทดสอบเข้าระบบเองด้วยผู้ใช้ทดสอบ `zz_t_*` (`test/_auth.js` สร้างได้เฉพาะฐาน TestKit) ชื่อใน header `X-User` ของไฟล์ทดสอบ = ผู้ใช้ทดสอบคนละคน ส่วน server ไม่อ่าน `X-User` แล้ว

ทดสอบทุก endpoint กับข้อมูลจริงในฐานทดสอบ แล้วคืนข้อมูลเดิมตอนจบ ทำงานเฉพาะฐานที่สร้างจาก TestKit (มี `dbo.zz_TestKit`)

- Recall : เปลี่ยนสถานะ, QN, ใบร่าง, บันทึกการติดตาม, ผู้ติดต่อ, ยกเลิก, ข้อมูลผิดรูปแบบ
- Quotation : สร้าง / แก้ / ลบบรรทัด, ต้นทุน, ผูกและคืนงาน Recall, ส่งลูกค้า, สถานะรายบรรทัดและทั้งใบ, ติดตาม, Revision, Copy, ลบใบร่าง, สร้างและนำเข้าจาก Recall, บันทึกหัวใบจากหน้า List, แบบฟอร์ม, ข้อมูลผิดรูปแบบ (ลบ QN ที่สร้างระหว่างทดสอบ และคืน `Rc_RecallTask` / แบบฟอร์ม / เบอร์ Sale จากตาราง `zz_QtTest_*` ที่สำรองไว้)
- Status : อ่านรายการ, ตั้งและล้างพักงาน, บันทึกหมายเหตุ, เครื่องที่ส่งคืนแล้วพักงานไม่ได้, ข้อมูลผิดรูปแบบ (คืน `HoldCode` / `Remarks` / `UpdatedBy` / `UpdatedAt` ของแถวที่แตะ)
- Account : มีใบแจ้งหนี้, มีทั้งรับแล้วและค้าง, ใบที่รับแล้วมีเลข RV, ยอดใบเท่ากับผลรวมรายการ (ไม่เขียนข้อมูล)
- Product : สร้างสินค้า, รับเข้า, ขาย, ปรับยอด, ตรวจ GP, ข้อมูลผิดรูปแบบ แล้วลบ `Pd_SaleLine` / `Pd_StockMove` / `Pd_Product` ของ SKU ทดสอบ

ผลล่าสุด 5 ธ.ค. 2026 · `CalLAB_Test` บน `.\SQLEXPRESS` : ทั้ง 15 ชุดผ่าน · Recall 28/28 · Quotation 68/68 · Status 17/17 · Account 6/6 · Product 14/14 · Rules 24/24 · Flow 66/66 · Auth 38/38 · Customer 41/41

## ความปลอดภัย (ก่อนเปิดให้ใช้จริง)

- **เข้าระบบ** : รหัสผ่านเก็บแบบ scrypt ในฐานเก็บแค่ SHA-256 ของ token · session หมดเมื่อไม่ใช้ 9 ชั่วโมง และไม่เกิน 7 วัน · ปิดผู้ใช้หรือรีเซ็ตรหัสแล้วออกจากระบบทุกเครื่องทันที · POST จาก Origin อื่นถูกปฏิเสธ · server ไม่อ่าน header `X-User` แล้ว
- เปิดในวงแลน : ใช้ HTTPS (reverse proxy เช่น IIS / nginx) เพราะรหัสผ่านและ cookie ส่งผ่านเครือข่าย ถ้ามี proxy ให้ตั้ง `trust proxy` ให้ตรง ไม่งั้น IP ในประวัติเข้าระบบจะเป็นของ proxy
- รายการใบเสนอราคาและลูกค้าใน lookups กรองที่ server (`QT_MINE` / `MY_CUST`) — Sale เรียก `/api/quotation/data` หรือ `/lookups` แล้วไม่เห็นใบ/ลูกค้าคนอื่น · `/api/sales*` คืนทุกใบเฉพาะผู้ที่เห็นทั้งหมด
- โฟลเดอร์ `FILES_DIR` ให้บัญชีที่รัน API เขียนได้ ผู้ใช้อื่นไม่ต้องเข้าถึง ไฟล์เปิดผ่าน `/api/quotation/file` เท่านั้น
- บัญชีที่ API ใช้ต่อฐานไม่ควรเป็น db_owner : [Grant_App.sql](../Database/Grant_App.sql) (Install-Sales.ps1 รันท้ายทุกครั้ง) สร้างบทบาท `SalesApp` (อ่านและเรียก proc ทั้ง dbo เขียนเฉพาะตารางของระบบนี้ ไม่เขียนตาราง CalLAB เดิม ไม่มี DDL) แล้วเพิ่มบัญชีเข้าบทบาทครั้งเดียว `ALTER ROLE SalesApp ADD MEMBER [DOMAIN\svc-sales]` · สำรองข้อมูลรันด้วยบัญชีของงานตามเวลา ไม่ใช่บัญชี API
