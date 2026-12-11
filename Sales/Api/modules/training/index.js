/* โมดูล training : หลักสูตร รุ่น ปฏิทิน ลงทะเบียน ประเมิน ใบประกาศ และวิทยากร */
const api = require('./training');
require('./paths')(api);

module.exports = { api };
