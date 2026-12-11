/* การเชื่อมต่อฐานข้อมูล
   - ไม่ตั้ง DB_USER : Windows Authentication ผ่าน ODBC (msnodesqlv8) ใช้สิทธิ์ของบัญชีที่รัน API
   - ตั้ง DB_USER + DB_PASSWORD : SQL Login ผ่าน TCP (tedious)                                    */
const DB_SERVER = process.env.DB_SERVER || '.\\SQLEXPRESS';
const DB_NAME   = process.env.DB_NAME   || 'CalLAB_Test';
const DB_DRIVER = process.env.DB_ODBC_DRIVER || 'ODBC Driver 18 for SQL Server';

let sql, config;
if (process.env.DB_USER) {
  sql = require('mssql');
  const [host, instance] = DB_SERVER.replace(/^\.(?=\\|$)/, 'localhost').split('\\');
  config = {
    server: host, database: DB_NAME,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD,
    options: { instanceName: instance, encrypt: process.env.DB_ENCRYPT === '1', trustServerCertificate: true },
    pool: { max: 10 },
  };
} else {
  sql = require('mssql/msnodesqlv8');
  config = {
    connectionString: `Driver={${DB_DRIVER}};Server=${DB_SERVER};Database=${DB_NAME};` +
                      'Trusted_Connection=yes;TrustServerCertificate=yes;',
    pool: { max: 10 },
  };
}

let poolPromise;
function pool() {
  if (!poolPromise) {
    poolPromise = new sql.ConnectionPool(config).connect().catch(e => { poolPromise = null; throw e; });
  }
  return poolPromise;
}

module.exports = { sql, pool, DB_SERVER, DB_NAME };
