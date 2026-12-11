/* Playwright : ทดสอบ E2E แบบเปิดเบราว์เซอร์จริง ผ่านหน้า login แล้วเข้า /home/
   ต้องต่อฐาน TestKit ได้ (global-setup สร้างผู้ใช้ zz_t_e2e แล้วลบตอนจบ)
   เปิด server ให้เองถ้ายังไม่ขึ้น (reuseExistingServer) · รัน : npm run e2e
   ใช้ Chromium ที่ Playwright ดาวน์โหลดไว้ : npx playwright install chromium
   หรือใช้ Edge ที่เครื่องมีอยู่แล้ว : PLAYWRIGHT_CHANNEL=msedge npm run e2e         */
const { defineConfig } = require('@playwright/test');

const base = process.env.BASE_URL || 'http://127.0.0.1:3000';
const url = new URL(base);
const local = ['localhost', '127.0.0.1'].includes(url.hostname);
const port = url.port || (url.protocol === 'https:' ? '443' : '80');

module.exports = defineConfig({
  testDir: './e2e',
  globalSetup: require.resolve('./e2e/global-setup'),
  globalTeardown: require.resolve('./e2e/global-teardown'),
  timeout: 30000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: base,
    headless: true,
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: 'retain-on-failure',
  },
  ...(local ? {
    webServer: {
      command: 'node server.js',
      url: `${base}/api/health`,
      reuseExistingServer: true,
      timeout: 30000,
      env: { PORT: port, HOST: '127.0.0.1' },
    },
  } : {}),
});