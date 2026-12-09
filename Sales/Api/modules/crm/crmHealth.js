/* ดัชนีสุขภาพลูกค้า : ใช้ทั้งรายการลูกค้าและหน้าแรก crm
   คะแนนลดเมื่อมีหนี้เกินกำหนด หนี้เกินวงเงิน เครื่องเลยกำหนด หรือใบเปิดค้างมาก */
function scoreOf(x) {
  let score = 100;
  if (x.overAr > 0) score -= 30;
  if (x.limit != null && x.openAr > x.limit) score -= 25;
  if (x.late > 0) score -= Math.min(20, x.late);
  if (x.quotes > 5) score -= 10;
  score = Math.max(0, score);
  const segment = x.quotes === 0 && x.openAr === 0 && x.late === 0 ? 'ยังเงียบ'
    : score < 60 ? 'ต้องดูแล' : x.quotes > 0 ? 'มีงานเปิด' : 'ใช้งาน';
  return { score, segment };
}

module.exports = { scoreOf };
