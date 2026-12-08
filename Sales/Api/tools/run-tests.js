/* เปิด server ถ้ายังไม่ขึ้น รัน npm test แล้วปิดเฉพาะ server ที่สคริปต์นี้เปิดเอง */
const { spawn } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..');
const port = String(process.env.PORT || 3000);
const base = process.env.BASE_URL || `http://127.0.0.1:${port}`;

function healthy() {
  return fetch(base + '/api/health').then(r => r.ok).catch(() => false);
}
function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

async function main() {
  let child = null;
  if (await healthy()) {
    console.log('ใช้ server ที่มีอยู่แล้วที่ ' + base);
  } else {
    child = spawn(process.execPath, ['server.js'], {
      cwd: root,
      env: { ...process.env, PORT: port, HOST: '127.0.0.1' },
      stdio: 'inherit',
    });
    for (let i = 0; i < 40 && !(await healthy()); i++) await wait(250);
    if (!(await healthy())) {
      if (child) child.kill();
      console.error('server ไม่ขึ้น');
      process.exit(1);
    }
  }
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const test = spawn(npm, ['test'], { cwd: root, env: { ...process.env, BASE_URL: base }, stdio: 'inherit', shell: true });
  const code = await new Promise(resolve => test.on('exit', resolve));
  if (child) child.kill();
  process.exit(code || 0);
}

main().catch(e => { console.error(e); process.exit(1); });
