/* KPI เซลล์สอบเทียบ(Sales กลุ่ม 1) ตามแบบประเมิน KPI SALES 2027.xlsx : GET /api/kpi/salescal?year=  (ที่อยู่เดิม /api/ops/salescal ยังใช้ได้)
   แสดงในแท็บ KPI เซลล์สอบเทียบของ /ops/  ข้อมูลที่กรอกเองมาจาก salescalInput.js
   ข้อมูลรายเดือนจาก dbo.sp_Kpi_SalesCal (Database/Kpi_SalesCal.sql) แล้วคิดเกรด A-E ตามเกณฑ์ในแบบประเมิน
   ข้อ 2.1 2.2 ตัดเกรดจาก % ทั้งปี (Average %) ที่ QA สรุป (Kpi_QaYear)  % รายเดือนไว้ดูประกอบและตรวจความสอดคล้อง
   ข้อ 2.4 ใช้ผล Questionnaire รายเดือน (Kpi_QaMonth)  ช่องว่าง = ยังไม่มีข้อมูล ไม่ใช่ 0
   หน้าที่ (JD) มาจาก Jobs Description SA.xlsx  ข้อความในไฟล์นี้ใช้ร่วมกันทุกหน้า : แก้ที่นี่ที่เดียวเมื่อ Excel เปลี่ยน
   คะแนน KPI = ผลรวม (ระดับ × น้ำหนัก) ÷ ผลรวม (5 × น้ำหนัก) ของหัวข้อที่มีผล × 70  (เต็ม 70 ถ้าได้ A ครบ)
   Part D/E (หยุดงาน วินัย เต็ม 30) จาก Kpi_HrMonth ที่ผู้จัดการกรอก  รวม = KPI 70 + Part D/E 30 (มีผลเมื่อมีทั้งสองส่วน) */
const express = require('express');
const { sql, pool } = require('../../db');
const { wrap, num, bad } = require('../../routes/util');

const router = express.Router();
const n = v => (v == null ? 0 : Number(v));

/* หัวแบบประเมิน */
const FORM = { form: 'FORM 491', authority: 'Laboratory Manager', effective: 'February 01, 2024', reportTo: 'Mr. Songpol Nakanurak', department: 'Sales & Marketing', section: 'Sales Calibration', jobTitle: 'Sales Executive (External Sales)' };

/* แถวรายเดือนของแบบประเมิน (รหัสข้อมูลจาก sp_Kpi_SalesCalData)  how = วิธีรวม  avg = ช่องรวมปีเป็นค่าเฉลี่ย */
const ROWS = [
  { code: 'REV', t: '1.1', label: 'รายได้ที่รับรู้ ก่อน VAT', unit: 'บาท', how: 'รวมเดือน' },
  { code: 'BASE', t: '1.1', label: 'ฐานรายได้ปีก่อน ก่อน VAT ของพอร์ตที่ดูแลปีนี้ (เดือนเดียวกัน)', unit: 'บาท', how: 'รวมเดือน' },
  { code: 'NEW', t: '1.2', label: 'จำนวนลูกค้าสอบเทียบใหม่ที่ปิดการขายได้ในเดือน', unit: 'ราย', how: 'รวมเดือน' },
  { code: 'QA_ERR', t: '2.1', label: '% Cert. Error รายเดือน ตามรายงาน QA', unit: '%', how: 'ช่องรวมปี = เฉลี่ยไว้ดูประกอบ', manual: true, avg: true },
  { code: 'QA_CMP', t: '2.2', label: '% Complaint รายเดือน ตามรายงาน QA', unit: '%', how: 'ช่องรวมปี = เฉลี่ยไว้ดูประกอบ', manual: true, avg: true },
  { code: 'OS_OK', t: '2.3', label: 'Jobs On-site ที่เตรียมครบทุกข้อ (ยืนยันวัน ปักหมุด อบรม List รายการ อื่นๆ)', unit: 'งาน', how: 'รวมเดือน' },
  { code: 'OS_ALL', t: '2.3', label: 'Jobs On-site ทั้งหมด', unit: 'งาน', how: 'รวมเดือน' },
  { code: 'SV_N', t: '2.4', label: 'จำนวนลูกค้าที่ตอบแบบสอบถาม', unit: 'ราย', how: 'รวมเดือน', manual: true },
  { code: 'SV_SUM', t: '2.4', label: 'ผลรวมคะแนนทั้ง 4 หัวข้อ (แจ้งเตือน / ใบเสนอราคาถูกต้อง / ตอบเร็ว / ประสานงาน)', unit: 'คะแนน', how: 'รวมเดือน', manual: true },
  { code: 'SV_ANS', t: '2.4', label: 'จำนวนคำตอบของ 4 หัวข้อ (ไม่นับช่องว่าง)', unit: 'คำตอบ', how: 'รวมเดือน', manual: true },
  { code: 'RM_DONE', t: '3.1', label: 'หัวข้อที่อบรมครบ', unit: 'หัวข้อ', how: 'รวมเดือน' },
  { code: 'RM_DUE', t: '3.1', label: 'หัวข้อที่ Road Map ถึงกำหนด', unit: 'หัวข้อ', how: 'รวมเดือน' },
  { code: 'RC_FOL', t: '4.1', label: 'รายการถึงกำหนดที่ติดตามลูกค้าแล้ว', unit: 'รายการ', how: 'รวมเดือน' },
  { code: 'RC_DUE', t: '4.1', label: 'รายการถึงกำหนดสอบเทียบในช่วงนั้น', unit: 'รายการ', how: 'รวมเดือน' },
];

/* หน้าที่ตาม Job Description (Sales Executive, Sales Calibration กลุ่ม 1) และข้อ KPI ที่เกี่ยวข้อง  ว่าง = ไม่ผูกกับ KPI */
const JD = [
  ['3.1 การสร้างรายได้และปิดการขาย', [
    [1, 'ทำรายได้ค่าบริการสอบเทียบ (Calibration Fee) ของพอร์ตที่ดูแลให้ได้ตามเป้าหมายประจำปี', '1.1'],
    [2, 'กำหนดขอบเขตงานและราคาในใบเสนอราคาให้ถูกต้อง ตอบกลับลูกค้าโดยเร็ว และติดตามผลจนได้รับ PO หรือทราบเหตุผลที่ไม่ได้งาน', '1.1 2.4'],
    [3, 'เจรจาต่อรองภายในอำนาจอนุมัติที่ได้รับ ปิดการขาย และส่งเอกสารการขายให้ Sales Admin ครบถ้วน', '1.1'],
    [4, 'วางแผนการขายและคาดการณ์ยอดขายของตนเองเป็นรายเดือนให้สอดคล้องกับเป้าหมายของบริษัท', '1.1']]],
  ['3.2 การหาลูกค้าใหม่', [
    [5, 'ค้นหาลูกค้าเป้าหมายในอุตสาหกรรมที่ใช้งานสอบเทียบ และติดต่อทางโทรศัพท์ ไลน์ อีเมล งานแสดงสินค้า หรือกิจกรรมที่เกี่ยวข้อง', '1.2'],
    [6, 'เข้าพบลูกค้าใหม่เพื่อทำความเข้าใจความต้องการ และนำเสนอบริการที่ตรงกับความต้องการ', '1.2']]],
  ['3.3 การรักษาลูกค้าปัจจุบันและติดตาม recall', [
    [7, 'แจ้งเตือนลูกค้าก่อนเครื่องมือครบกำหนดสอบเทียบ ติดตามให้ครบทุกรายการในแต่ละเดือน และบันทึกผลการติดตาม', '4.1 1.3 2.4'],
    [8, 'เข้าพบหรือติดต่อลูกค้าปัจจุบันตามแผนรายเดือน เพื่อรับฟังข้อเสนอแนะ แจ้งข้อมูลบริการ และรักษาการใช้บริการต่อเนื่อง', '1.3'],
    [9, 'เป็นผู้ติดต่อหลักของลูกค้า ตอบคำถามและคำขอที่เข้ามาทุกช่องทางด้วยข้อมูลที่ถูกต้อง', '1.3 2.4']]],
  ['3.4 การทบทวนงานก่อนรับและการส่งมอบ', [
    [10, 'ตรวจและยืนยันข้อมูลกับลูกค้าก่อนส่งใบรับงาน: ชื่อและที่อยู่ที่จะแสดงบนใบ Cert. รายละเอียดเครื่องมือ (Description ผู้ผลิต รุ่น Serial No. ID) ฟังก์ชัน จุดสอบเทียบ วันที่รับเครื่อง วันที่และสถานที่สอบเทียบ Customer Control และ Special Request', '2.1'],
    [11, 'ตกลงเงื่อนไขทางเทคนิคกับลูกค้าก่อนรับงาน: วิธีสอบเทียบ ค่าความไม่แน่นอน การระบุผลผ่าน/ไม่ผ่าน และเกณฑ์ตัดสิน แล้วยืนยันขอบข่ายกับหัวหน้าห้องปฏิบัติการ  กรณี Sub-Contract ให้ประสานผ่าน JC และจัดทำคำขอหรือใบสั่งซื้อเพื่อขออนุมัติ', '2.1 2.2'],
    [12, 'เตรียมงาน On-site ให้ครบทุกข้อ: ยืนยันวันกับลูกค้า ปักหมุดสถานที่ การอบรม List รายการ และเรื่องอื่นที่เกี่ยวข้อง', '2.3'],
    [13, 'ติดตามสถานะงานกับ Sales Admin และแผนกที่เกี่ยวข้อง และแจ้งลูกค้าเมื่อกำหนดส่งมอบเปลี่ยน  หากเครื่องเสีย ต้องปรับแต่ง ทำบางจุดไม่ได้ หรือต้องส่ง Sub-Contract ให้ขออนุมัติลูกค้าก่อนดำเนินการ และเก็บหลักฐานคำตอบ', '2.2 2.4']]],
  ['3.5 การจัดการปัญหาและข้อร้องเรียน', [
    [14, 'รับเรื่องร้องเรียน แก้ไขปัญหาเฉพาะหน้า และแจ้งผลการดำเนินการให้ลูกค้าทราบ', '2.2'],
    [15, 'ร่วมกับฝ่ายเทคนิคหาสาเหตุและวิธีแก้ไข และป้องกันไม่ให้เกิดซ้ำในส่วนของฝ่ายขาย', '2.2']]],
  ['3.6 การรายงานและข้อมูลตลาด', [
    [16, 'ส่งรายงานการขาย การเข้าพบลูกค้า และคาดการณ์ยอดขายให้ผู้บังคับบัญชาตามกำหนด', ''],
    [17, 'รวบรวมข้อมูลตลาด คู่แข่ง และความต้องการของลูกค้า พร้อมเสนอแนวทางพัฒนาการขาย', '']]],
  ['3.7 มาตรฐานการทำงานและการพัฒนา', [
    [18, 'ปฏิบัติตามนโยบายบริษัท คู่มือคุณภาพ ISO/IEC 17025 และคำสั่งผู้บังคับบัญชา และรักษาความลับของข้อมูลลูกค้า', ''],
    [19, 'อบรมขอบข่ายงานสอบเทียบให้ครบตาม Road Map ของ QA', '3.1'],
    [20, 'แบ่งปันข้อมูลและช่วยเหลือทีม รวมทั้งเสนอวิธีปรับปรุงงานของตนเองให้มีประสิทธิภาพขึ้น', '']]],
].flatMap(([sec, xs]) => xs.map(([no, text, kpi]) => ({ no, sec, text, kpi: kpi ? kpi.split(' ') : [] })));

/* ภาพรวมงานและขอบเขตอำนาจจาก Jobs Description SA.xlsx */
const JD_INFO = {
  position: 'Sales Executive (External Sales)',
  section: 'Sales Calibration (กลุ่ม 1)',
  overview: 'สร้างรายได้ค่าบริการสอบเทียบ (Calibration Fee) ตามเป้าหมายที่ได้รับ โดยหาลูกค้าใหม่ รักษาลูกค้าปัจจุบัน ติดตามงานที่ถึงกำหนดสอบเทียบ (recall) เสนอราคา เจรจา และปิดการขาย พร้อมทั้งส่งข้อมูลงานให้ห้องปฏิบัติการอย่างถูกต้องครบถ้วน และดูแลลูกค้าจนงานเสร็จสมบูรณ์',
  authority: [
    ['อำนาจลดราคา', 'ลดได้ไม่เกิน ........ % หรือ ........ บาทต่อใบเสนอราคา เกินกว่านี้ให้ผู้บังคับบัญชาอนุมัติ'],
    ['ใบเสนอราคา', 'Sales รับผิดชอบความถูกต้องของขอบเขตและราคา และติดตามผล Sales Admin จัดทำเอกสารและตรวจรูปแบบเอกสาร'],
    ['หนังสือนัดหมาย On-site', 'Sales ยืนยันวันและรายการกับลูกค้า Sales Admin ออกหนังสือนัดหมายหรือยืนยันงาน'],
    ['รายงานยอดขาย', 'Sales รายงานผลและคาดการณ์ของตนเอง Sales Admin รวบรวมรายงานยอดขาย'],
    ['งานของ Sales กลุ่ม 2', 'เมื่อลูกค้าสนใจสินค้า งานซ่อม หรืองานอบรม ให้ส่งต่อ Sales กลุ่ม 2 (Product Sale, Repair Fee, Training Fee) งานส่วนนี้ไม่นับใน KPI 1.1, 1.2 และ 1.3'],
    ['แผนเข้าพบลูกค้า', 'เข้าพบลูกค้าอย่างน้อย ........ รายต่อเดือน'],
  ],
  draftNote: 'ช่อง ........ คือค่าที่ไฟล์ Jobs Description SA.xlsx (ฉบับร่าง) ยังไม่ได้กำหนด',
  scoreNote: 'น้ำหนักรวม 14 = 70 คะแนน  อีก 30 คะแนนมาจากสถิติหยุดงาน (Part D) และระเบียบวินัย (Part E) รวมเต็ม 100 คะแนน  วิธีวัดและเกณฑ์เกรดดูที่ KPI SALES 2027.xlsx  เป้าหมายเปลี่ยนรายปีตามไฟล์นั้น',
};

/* กลุ่มหัวข้อ (ช่องความรับผิดชอบของแบบประเมิน) = เลขตัวแรกของข้อ */
const GROUPS = { 1: 'เชิงปริมาณ', 2: 'เชิงคุณภาพ', 3: 'การเรียนรู้และพัฒนา', 4: 'การติดตามลูกค้า' };

/* เกณฑ์ระดับ 5..1 : dir hi = ยิ่งมากยิ่งดี (cut = ค่าต่ำสุดของระดับ 5,4,3,2)  lo = ยิ่งน้อยยิ่งดี (cut = ค่าสูงสุดของระดับ 5,4,3,2)
   ต้องตรงกับ fn_Kpi_FormLevel (Database/Kpi_SalesCal_2027.sql)  code = รหัสในสกอร์การ์ด */
const GROW = ['>= 20%', '<20-15%', '<15-10%', '<10-5%', '<5%'];
const FULL = ['>= 100%', '<100-90%', '<90-80%', '<80-70%', '<70%'];
const TOPICS = [
  { t: '1.1', code: 'SC_REV', name: 'รายได้บริการสอบเทียบที่รับรู้', w: 5.2, kind: 'pct', target: 'โต >= 20%', dir: 'hi', cut: [0.2, 0.15, 0.1, 0.05], bands: GROW,
    detail: 'ใบแจ้งหนี้บริการสอบเทียบในงวด หักใบลดหนี้ ก่อน VAT  เป้าโตอย่างน้อย 20%  เทียบเฉพาะเดือนเดียวกับที่มีผล  ฐาน = รายได้ปีก่อนของลูกค้าที่คนนี้ดูแลในปีนี้  ระบบนับเฉพาะเดือนที่จบแล้ว' },
  { t: '1.2', code: 'SC_NEW', name: 'จำนวนลูกค้าใหม่', w: 2, kind: 'pct', target: '>= 20%', dir: 'hi', cut: [0.2, 0.15, 0.1, 0.05], bands: GROW,
    detail: 'นับเฉพาะ Calibration Fee  ลูกค้าที่ไม่มีงานสอบเทียบในปีฐาน และมีงานสอบเทียบที่ปิดการขายในปีนี้  อัตราคือจำนวนใหม่ ÷ ฐานลูกค้าสอบเทียบปีก่อน  ลูกค้าที่รับโอนมา หรือซื้อเฉพาะสินค้า งานซ่อม หรืองานอบรม (กลุ่ม 2) ไม่นับเป็นลูกค้าใหม่' },
  { t: '1.3', code: 'SC_LOST', name: 'อัตราการสูญเสียลูกค้าเก่า', w: 2, kind: 'pct', target: '<= 5%', dir: 'lo', cut: [0.05, 0.1, 0.15, 0.2], bands: ['<= 5%', '>5-10%', '>10-15%', '>15-20%', '>20%'],
    detail: 'นับเฉพาะ Calibration Fee  ลูกค้าที่มีงานสอบเทียบในปีฐานและไม่มีงานสอบเทียบที่ปิดการขายในปีนี้จนเลยกำหนดต่อรอบ ÷ จำนวนลูกค้าที่มีงานสอบเทียบในปีฐาน  ฐานนับตามพอร์ตที่ดูแลในปีนี้  ลูกค้าที่โอนออกไม่นับเป็นสูญเสีย  ระบบนับว่าเลยกำหนดต่อรอบเมื่อเลย 12 เดือน + 30 วัน' },
  { t: '2.1', code: 'SC_CERT', name: 'ความผิดพลาดภายใน', w: 0.8, kind: 'pct', target: '<= 0.25%', dir: 'lo', cut: [0.0025, 0.005, 0.01, 0.02], bands: ['<= 0.25%', '>0.25-0.5%', '>0.5-1%', '>1-2%', '>2%'],
    detail: 'จำนวน Cert. ที่ผิดจากฝ่ายขาย ÷ จำนวน Cert. ทั้งหมดของคนนี้ นับเป็นฉบับ  ตามรายงาน KPI: Cert. Error (INT) - Sales ที่ QA จัดทำ  ตัดเกรดจาก % ทั้งปี (Average %) ที่ QA สรุป  นับทุกฉบับที่ QA สรุปว่าเป็นความผิดพลาดภายในจากฝ่ายขาย เช่น ชื่อหรือที่อยู่ลูกค้า รายละเอียดเครื่องมือ (Description ผู้ผลิต รุ่น Serial No. ID) ฟังก์ชั่น จุดและวิธีสอบเทียบ ค่าความไม่แน่นอน เกณฑ์ตัดสิน Sub-Contract วันที่สอบเทียบ วันที่รับเครื่อง สถานที่สอบเทียบ Customer Control และไม่ทำตาม Special Request (QA จะคิดมาให้เป็น % ของแต่ละเดือน)' },
  { t: '2.2', code: 'SC_CMP', name: 'Complaint ฝ่ายขาย', w: 0.8, kind: 'pct', target: '<= 0.10%', dir: 'lo', cut: [0.001, 0.002, 0.004, 0.008], bands: ['<= 0.10%', '>0.10-0.20%', '>0.20-0.40%', '>0.40-0.80%', '>0.80%'],
    detail: 'จำนวน Complaint ที่มีสาเหตุจากฝ่ายขาย ÷ จำนวน Cert. ทั้งหมดของคนนี้ (ชุดเดียวกับข้อ 2.1) นับเป็นฉบับ  ตามรายงาน KPI: Customer Complaint - Sales ที่ QA จัดทำ  ตัดเกรดจาก % ทั้งปี (Average %) ที่ QA สรุป  เรื่องของแล็บไม่นับ  งานนอกขอบข่ายนับเฉพาะกรณีที่ฝ่ายขายรับงานโดยไม่ได้ยืนยันขอบข่ายกับห้องปฏิบัติการก่อน (QA จะคิดมาให้เป็น % ของแต่ละเดือน)' },
  { t: '2.3', code: 'SC_ONSITE', name: 'การยืนยันงาน On-site', w: 0.8, kind: 'count', target: '<= 1 งาน/ปี', dir: 'lo', cut: [1, 2, 3, 4], bands: ['<= 1', '2', '3', '4', '> 4'],
    detail: 'จำนวน Jobs On-site ที่ฝ่ายขายเตรียมไม่ครบทุกข้อ ได้แก่ (1) การยืนยันวันกับลูกค้า (2) การปักหมุดสถานที่ลูกค้า (3) การอบรม (4) List รายการ (ยกเว้นมีการเปลี่ยนแปลงหน้างาน) (5) อื่นๆ ที่เกี่ยวกับ On-site ขาดข้อใดข้อหนึ่งนับเป็น 1 งาน  เป้า: ไม่เกิน 1 งานต่อคนต่อปี ยังได้คะแนนเต็ม' },
  { t: '2.4', code: 'SC_CSAT', name: 'ความพึงพอใจของลูกค้า (Questionnaire)', w: 0.8, kind: 'pct', target: '>= 90%', dir: 'hi', cut: [0.9, 0.85, 0.8, 0.7], bands: ['>= 90%', '<90-85%', '<85-80%', '<80-70%', '<70%'],
    detail: 'คะแนนเฉลี่ย 4 หัวข้อจาก Questionnaire: 1) การแจ้งเตือนเครื่องมือก่อนครบกำหนดสอบเทียบ  2) ความถูกต้องของใบเสนอราคา  3) ความรวดเร็วในการตอบกลับใบเสนอราคา  4) การติดต่อประสานงานกับฝ่ายขายและการตลาด  เฉพาะลูกค้าของคนนี้ คิดเป็น % ของคะแนนเต็ม 5  รวมทุกคำตอบแล้วจึงหาร ไม่นับช่องว่าง  นับ 1 บริษัทเป็น 1 ราย ถ้าตอบหลายคนให้เฉลี่ยก่อน  QA เป็นผู้ส่งแบบสอบถามถึงลูกค้าทุกรายในฐานและติดตามคำตอบ  ตัดเกรดเมื่อผู้ตอบไม่น้อยกว่า 20% ของฐานลูกค้าปีก่อนและไม่น้อยกว่า 10 ราย  ถ้าไม่ถึง ข้อนี้ไม่นับในคะแนนเต็มและไม่เสียคะแนน' },
  { t: '3.1', code: 'SC_ROAD', name: 'การอบรมขอบข่ายตาม Road Map QA', w: 0.8, kind: 'pct', target: '100%', dir: 'hi', cut: [1, 0.9, 0.8, 0.7], bands: FULL,
    detail: 'หัวข้อตาม Road Map ของ QA ที่คนนี้อบรมครบ ÷ หัวข้อที่ถึงกำหนดสำหรับคนนี้' },
  { t: '4.1', code: 'SC_RCFOL', name: 'การติดตาม recall', w: 0.8, kind: 'pct', target: '100%', dir: 'hi', cut: [1, 0.9, 0.8, 0.7], bands: FULL,
    detail: 'รายการถึงกำหนดสอบเทียบที่ฝ่ายขายติดตามกลับลูกค้าแล้ว ÷ รายการที่ถึงกำหนดในช่วงนั้น' },
].map(d => ({ ...d, group: GROUPS[d.t[0]],
  tier: v => { const i = d.cut.findIndex(c => (d.dir === 'hi' ? v >= c : v <= c)); return i < 0 ? 1 : 5 - i; } }));
const GRADE = { 5: 'A', 4: 'B', 3: 'C', 2: 'D', 1: 'E' };
/* ส่งให้หน้าเว็บ (public/shared/kpiform.js วาดตารางเกณฑ์จากชุดนี้) */
const criteria = () => ({ form: FORM, topics: TOPICS.map(({ tier: _tier, ...d }) => d), jd: JD, jdInfo: JD_INFO });
/* ระดับจากตัวตั้ง / ตัวหารของสกอร์การ์ด (เหมือน fn_Kpi_FormLevel) */
function levelOf(code, numv, den) {
  const d = TOPICS.find(x => x.code === code);
  if (!d || numv == null || den == null || !(den > 0)) return null;
  return d.tier(Math.round((d.kind === 'count' ? numv : code === 'SC_REV' ? (numv - den) / den : numv / den) * 1e10) / 1e10);
}

/* จำนวนผู้ตอบแบบสอบถามขั้นต่ำ : 20% ของฐานลูกค้าปีก่อน และไม่น้อยกว่า 10 ราย (ยังไม่มีฐาน = null) */
const minSurvey = bcust => (bcust > 0 ? Math.max(10, Math.ceil(bcust / 5)) : null);

/* คิดหัวข้อของคนหนึ่ง  m[code] = ค่า 12 เดือน (null = ไม่มีข้อมูล)  y = ค่า ณ สิ้นช่วง  done = เดือนที่จบแล้ว */
function evaluate(m, y, done) {
  const sum = (c, upto = 12) => m[c].slice(0, upto).reduce((a, v) => a + n(v), 0);
  const any = c => m[c].some(v => v != null);
  const div = (a, b) => (b > 0 ? a / b : null);
  const bcust = n(y.BCUST);
  /* 1.1 เทียบเฉพาะเดือนที่จบแล้ว (เดือนที่ยังไม่จบเทียบกับฐานทั้งเดือนจะต่ำเกินจริง) */
  const revD = sum('REV', done), baseD = sum('BASE', done);
  /* 2.1 2.2 : ตัดเกรดจาก % ทั้งปีของ QA  ไม่มี % ทั้งปี หรือ % ทั้งปีอยู่นอกช่วงของรายเดือน = ยังไม่มีผล */
  const qaPct = (c, name) => {
    const ms = m[c].filter(v => v != null), yr = y[c + '_Y'] == null ? null : Number(y[c + '_Y']);
    const off = yr != null && ms.length > 0 && (yr < Math.min(...ms) - 0.0051 || yr > Math.max(...ms) + 0.0051);
    return { base: null, result: null, rate: yr == null || off ? null : yr / 100,
      note: yr == null ? (ms.length ? `ยังไม่ได้กรอก % ${name} ทั้งปีของ QA` : 'ยังไม่ได้กรอก % จากรายงาน QA')
        : off ? '% ทั้งปีไม่สอดคล้องกับรายเดือน' : ms.length ? '' : 'ยังไม่ได้กรอก % รายเดือน' };
  };
  /* 2.4 : ผู้ตอบไม่ถึงขั้นต่ำ = ไม่ตัดเกรด ไม่นับในคะแนนเต็ม และไม่นับเป็นหัวข้อที่ยังขาด */
  const people = sum('SV_N'), min = minSurvey(bcust), svRate = div(sum('SV_SUM'), sum('SV_ANS') * 5);
  const few = svRate != null && min != null && people < min;
  const res = {
    '1.1': { base: baseD, result: revD, rate: done > 0 ? div(revD - baseD, baseD) : null },
    '1.2': { base: bcust, result: sum('NEW'), rate: div(sum('NEW'), bcust) },
    '1.3': { base: bcust, result: n(y.LOST), rate: div(n(y.LOST), bcust) },
    '2.1': qaPct('QA_ERR', 'Cert. Error'),
    '2.2': qaPct('QA_CMP', 'Complaint'),
    /* 2.3 งานทั้งหมด − งานครบ  ยังไม่มีการบันทึกงาน On-site = ยังไม่มีผล */
    '2.3': any('OS_ALL') ? { base: sum('OS_ALL'), result: sum('OS_ALL') - sum('OS_OK'), rate: null }
      : { base: null, result: null, rate: null, note: 'ยังไม่มีการบันทึกงาน On-site ปีนี้' },
    '2.4': { base: min, result: any('SV_N') ? people : null, rate: svRate, ungraded: few,
      note: !any('SV_N') ? 'ยังไม่ได้กรอกผล Questionnaire' : min == null ? 'ยังไม่มีฐานลูกค้าปีก่อน' : few ? `ไม่ตัดเกรด : ผู้ตอบ ${people} จากขั้นต่ำ ${min} ราย` : '' },
    '3.1': { base: sum('RM_DUE'), result: sum('RM_DONE'), rate: div(sum('RM_DONE'), sum('RM_DUE')) },
    '4.1': { base: sum('RC_DUE'), result: sum('RC_FOL'), rate: div(sum('RC_FOL'), sum('RC_DUE')) },
  };
  let got = 0, full = 0, have = 0;   /* got / full = ช่อง Total ของแถว Summary */
  const topics = TOPICS.map(d => {
    const r = res[d.t];
    const v = d.kind === 'count' ? r.result : r.rate;
    const noGrade = v == null || r.ungraded || (d.t === '2.4' && min == null);
    const level = noGrade ? null : d.tier(Math.round(v * 1e10) / 1e10);
    if (level != null) { got += level * d.w; full += 5 * d.w; have++; }
    return { t: d.t, name: d.name, group: d.group, weight: d.w, full: Math.round(d.w * 500) / 100, target: d.target, bands: d.bands, kind: d.kind,
      base: r.base, result: r.result, rate: r.rate, level, grade: level ? GRADE[level] : null,
      ungraded: !!r.ungraded, note: r.note || '', score: level == null ? null : Math.round(level * d.w * 100) / 100 };
  });
  return { topics, kpi70: full > 0 ? Math.round(got / full * 70 * 10) / 10 : null, kpi70Raw: full > 0 ? got / full * 70 : null,
    got: Math.round(got * 100) / 100, full: Math.round(full * 100) / 100, have, of: TOPICS.length - (few ? 1 : 0) };
}

/* Part D/E (หยุดงาน วินัย เต็ม 30) ตามแบบประเมิน
   ตัดคะแนน = จำนวนทั้งปี × ตัวคูณ  รวม D + E แล้วเทียบขั้นละ 2.5 : ไม่เกิน 2.5 = ระดับ 10 ... ไม่เกิน 25 = ระดับ 1 เกิน 25 = 0
   คะแนน = ระดับ × 3  ยังไม่มีการบันทึกของปีนี้ = ยังไม่มีผล */
const HR = ['Late', 'SickCert', 'SickNoCert', 'BizAdv', 'BizNoAdv', 'UnpaidAdv', 'UnpaidNoAdv', 'OtherLeave', 'Vacation', 'Ordain', 'WarnVerbal', 'WarnWritten', 'Suspend'];
const STEPS = [2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5, 25];
function partDE(hr, factors, vacRight) {
  if (!hr) return null;
  const tot = c => Math.round(hr[c].reduce((a, v) => a + n(v), 0) * 100) / 100;
  const lines = factors.map(f => ({ code: f.code, part: f.part, label: f.label, unit: f.unit, factor: f.factor, qty: tot(f.code), cut: Math.round(tot(f.code) * f.factor * 100) / 100 }));
  const sumCut = p => Math.round(lines.filter(x => x.part === p).reduce((a, x) => a + x.cut, 0) * 100) / 100;
  const dCut = sumCut('D'), eCut = sumCut('E'), cut = Math.round((dCut + eCut) * 100) / 100;
  const level = cut > 25 ? 0 : 10 - STEPS.filter(x => x < cut).length;
  const right = vacRight == null ? 10 : vacRight, vac = tot('Vacation');
  return { lines, vacation: vac, vacRight: right, vacLeft: right - vac, ordain: tot('Ordain'), dCut, eCut, cut, level, score30: level * 3 };
}

/* คอลัมน์ เตือน ของชีต รวม */
function warnOf(e, de) {
  const w = e.topics.filter(x => x.note && (x.t === '2.1' || x.t === '2.2' || x.t === '2.4')).map(x => x.t + ' ' + x.note);
  if (e.have < e.of) w.push('KPI ยังไม่ครบทุกหัวข้อ');
  if (de && de.vacLeft < 0) w.push('ลาพักร้อนเกินสิทธิ์');
  return w;
}

async function report(year) {
  const r = await (await pool()).request().input('Year', sql.SmallInt, year).execute('dbo.sp_Kpi_SalesCal');
  const asOf = r.recordsets[2][0].AsOf;
  const [ay, am, ad] = asOf.split('-').map(Number);
  const lastDay = new Date(Date.UTC(ay, am, 0)).getUTCDate();
  const done = ay > year ? 12 : (ad === lastDay ? am : am - 1);
  const people = new Map();
  const get = name => {
    if (!people.has(name)) {
      const m = {}; for (const x of ROWS) m[x.code] = Array(12).fill(null);
      people.set(name, { name, position: '', m, y: {} });
    }
    return people.get(name);
  };
  for (const x of r.recordsets[1]) get(x.SaleName).position = x.Position || '';
  for (const x of r.recordsets[0]) {
    const p = get(x.SaleName);
    if (x.M === 0) p.y[x.Code] = n(x.Val);
    else if (p.m[x.Code]) p.m[x.Code][x.M - 1] = n(x.Val);
  }
  /* Part D/E */
  const factors = r.recordsets[5].map(x => ({ code: x.Code, part: x.Part, label: x.Label, unit: x.Unit, factor: n(x.Factor) }));
  const vac = new Map(r.recordsets[4].map(x => [x.SaleName, n(x.VacationRight)]));
  for (const x of r.recordsets[3]) {
    const p = get(x.SaleName);
    if (!p.hr) { p.hr = {}; for (const c of HR) p.hr[c] = Array(12).fill(null); }
    for (const c of HR) p.hr[c][x.KpiMonth - 1] = n(x[c]);
  }
  /* ให้คะแนนเฉพาะ Sales กลุ่ม 1 เหมือนหน้า KPI sales (ชุด 7 = คนที่อยู่กลุ่มอื่น)  งานสอบเทียบของคนอื่นหรือที่ไม่รู้ผู้ดูแลแจ้งไว้เป็นยอด ไม่ตัดเกรด */
  const other = new Set(r.recordsets[6].map(x => x.SaleName).concat('(ไม่ระบุ)'));
  const outside = [...people.values()].filter(p => other.has(p.name))
    .map(p => ({ name: p.name, rev: p.m.REV.reduce((s, v) => s + (v || 0), 0) })).filter(x => x.rev !== 0).sort((a, b) => b.rev - a.rev);
  const sales = [...people.values()].filter(p => !other.has(p.name)).map(p => {
    const e = evaluate(p.m, p.y, done), de = partDE(p.hr, factors, vac.get(p.name));
    const total = e.kpi70Raw != null && de ? Math.round((e.kpi70Raw + de.score30) * 10) / 10 : null;
    return { ...p, hr: p.hr || null, ...e, de, total, warn: warnOf(e, de) };
  }).sort((a, b) => (n(b.total) - n(a.total)) || (n(b.kpi70) - n(a.kpi70)) || a.name.localeCompare(b.name));
  return { year, asOf, doneMonths: done, rows: ROWS, ...criteria(), factors, hrCodes: HR, sales, outside };
}

router.get('/salescal', wrap(async (req, res) => {
  const now = new Date().getFullYear();
  const year = req.query.year ? num(req.query.year, 'ปี', 2000, now) : now;
  if (year == null) bad('ปีไม่ถูกต้อง');
  res.json(await report(year));
}));

module.exports = router;
module.exports.evaluate = evaluate;
module.exports.TOPICS = TOPICS;
module.exports.criteria = criteria;
module.exports.levelOf = levelOf;
module.exports.JD = JD;
module.exports.ROWS = ROWS;
module.exports.partDE = partDE;
module.exports.minSurvey = minSurvey;
