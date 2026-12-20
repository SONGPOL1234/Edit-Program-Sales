/* รายงานปิดระบบ CalLAB (decommission) : GET /api/ops/decommission
   อ่าน v_CL_Decommission (5 gate) ตัดสิน verdict แล้วคืนเช็กลิสต์หยุด sync เป็นลำดับ
   ใช้หน้า ผู้บริหาร > ปิดระบบ CalLAB  ก่อนเลิกใช้โปรแกรมเดิม */
const express = require('express');
const { pool } = require('../../db');
const { wrap } = require('../../routes/util');

const router = express.Router();
const n = v => (v == null ? 0 : Number(v));

/* ลำดับหยุดงานเป็นขั้น — ฝั่งจ่าย/การเงินก่อน (มีเอกสารบัญชีหลายชนิด) แล้วขาย/สอบเทียบทีหลัง
   แต่ละขั้นมี gate อ้าง (ถ้ามี) ให้ดูเลขในหน้าสรุป  gate = 0 หมายถึงขั้นนั้นจบแล้ว */
const STEPS = [
  { seq: 1,  phase: '1', title: 'ย้ายผู้ออกเอกสารจ่ายมาที่ระบบนี้', gate: 'DOC_LEGACY',
    detail: 'ตั้ง «ระบบนี้ออก» ในหน้า การเงิน > ผู้ออกเอกสาร สำหรับ EI/EE/WH/PM/AP จนไม่มีชนิดที่โปรแกรมเดิมยังออก (โปรแกรมเดิมยังออกเลขไม่ชน เพราะออกคู่กันได้จนถึงวันเริ่ม)' },
  { seq: 2,  phase: '1', title: 'โปรแกรมเดิมหยุดออกเลขชุดที่ระบบนี้ออกแล้ว', gate: 'DOC_CLASH',
    detail: 'ชนิดที่ตั้งระบบนี้ออกแล้ว โปรแกรมเดิมต้องไม่ออกเลขหลังวันเริ่มอีก ไม่งั้นเลขชน' },
  { seq: 3,  phase: '1', title: 'ปิดหน้าจอออกเอกสาร (จ่าย / 50 ทวิ) ในโปรแกรมเดิม', gate: null,
    detail: 'ประกาศให้แผนกที่ออกเอกสารใช้ระบบนี้ทั้งหมด ตรวจบัญชี / ภ.ง.ด. สุดท้ายในโปรแกรมเดิมจนครบ' },
  { seq: 4,  phase: '2', title: 'ปิดช่องว่างคุณภาพข้อมูลหลัง sync', gate: 'QUALITY_GAP',
    detail: 'ดูหน้า ความพร้อมย้าย CalLAB แก้ใบที่ลูกค้า / Sale / Subject / รายการ / CalID ยังไม่ครบจนผ่านหมด' },
  { seq: 5,  phase: '2', title: 'หยุดงาน sync ทุกคืน', gate: 'SYNC_RECENT',
    detail: 'ลบ/ปิดงาน SQL Agent «Sales - Nightly Sync» หรืองานใน Windows Task Scheduler ที่รัน EXEC dbo.sp_CL_SyncAll' },
  { seq: 6,  phase: '2', title: 'ย้ายงานสอบเทียบ/รับงาน/ใบเสนอราคาใหม่มาที่ระบบนี้', gate: null,
    detail: 'หยุดรับใบสอบเทียบใหม่ในโปรแกรมเดิม งานใหม่ทั้งหมดเข้า Recall / ใบเสนอราคา / สถานะงานของระบบนี้' },
  { seq: 7,  phase: '3', title: 'ยืนยัน sync หยุดนิ่งจริง', gate: 'SYNC_LAST',
    detail: 'วันที่ CalLAB เขียนล่าสุดค้างไว้ ใบที่เขียนใน 7 วัน = 0 และไม่มีบันทึกใหม่ไหลเข้ามาอีก' },
  { seq: 8,  phase: '3', title: 'ล็อกฐานโปรแกรมเดิม read-only + เก็บสำรอง', gate: null,
    detail: 'ตั้งสิทธิ์อ่านอย่างเดียวให้ฐาน CalLAB เดิม เก็บสำรองฐาน + ไฟล์แนบ แล้วเก็บหลักฐาน (ตรวจสอบ / audit)' },
  { seq: 9,  phase: '3', title: 'ประกาศปิดระบบเดิมให้ทีมและลูกค้า', gate: null,
    detail: 'แจ้งช่องทางติดต่อใหม่สำหรับลูกค้า สอบเทียบ/ซ่อม/ใบเสนอราคา ชี้มาที่พอร์ทัลลูกค้าของระบบนี้' },
];

router.get('/decommission', wrap(async (req, res) => {
  const q = await (await pool()).request().query(`
    SET NOCOUNT ON;
    SELECT Code, Area, Title, N, Detail FROM dbo.v_CL_Decommission ORDER BY Code;`);

  const gates = q.recordset.map(r => ({ code: r.Code, area: r.Area, title: r.Title, n: n(r.N), detail: r.Detail }));
  const by = code => { const g = gates.find(x => x.code === code); return g ? g.n : 0; };

  const summary = {
    qualityGap: by('QUALITY_GAP'),
    docClash: by('DOC_CLASH'),
    docLegacy: by('DOC_LEGACY'),
    syncRecent: by('SYNC_RECENT'),
    syncLastDays: by('SYNC_LAST'),
  };
  /* ปิดระบบได้สนิทก็ต่อเมื่อไม่มี gap / เลขชน / เอกสารค้าง และ sync หยุดแล้ว */
  const blockers = ['QUALITY_GAP', 'DOC_CLASH', 'DOC_LEGACY', 'SYNC_RECENT'].filter(c => by(c) > 0);
  const verdict = blockers.length ? 'GAP' : 'READY';

  res.json({ ok: true, at: new Date().toISOString(), verdict, blockers, gates, summary, steps: STEPS });
}));

module.exports = router;