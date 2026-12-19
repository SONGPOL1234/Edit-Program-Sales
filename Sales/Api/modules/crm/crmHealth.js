/* ดัชนีสุขภาพลูกค้า : ใช้ทั้งรายการลูกค้า หน้าแรก crm และ Insights (Phase 5)
   คะแนนลดเมื่อมีหนี้เกินกำหนด หนี้เกินวงเงิน เครื่องเลยกำหนด หรือใบเปิดค้างมาก */
function scoreOf(x) {
  let score = 100;
  const reasons = [];
  if (x.overAr > 0) { score -= 30; reasons.push('มีหนี้เกินกำหนด'); }
  if (x.limit != null && x.openAr > x.limit) { score -= 25; reasons.push('หนี้เกินวงเงิน'); }
  if (x.late > 0) { score -= Math.min(20, x.late); reasons.push('เครื่องเลยกำหนดสอบเทียบ ' + x.late + ' รายการ'); }
  if (x.quotes > 5) { score -= 10; reasons.push('ใบเปิดค้างมากกว่า 5 ใบ'); }
  score = Math.max(0, score);
  const segment = x.quotes === 0 && x.openAr === 0 && x.late === 0 ? 'ยังเงียบ'
    : score < 60 ? 'ต้องดูแล' : x.quotes > 0 ? 'มีงานเปิด' : 'ใช้งาน';
  return { score, segment, reasons };
}

module.exports = { scoreOf };
