/* ESLint : จับบั๊กจริง (ตัวแปรไม่ได้ประกาศ, ใช้ตัวแปรไม่ครบ) ไม่บังคับ style
   โค้ดฝั่ง server เป็น CommonJS ใช้ globals ของ Node · โค้ดใน public เป็น script ในเบราว์เซอร์
   ใช้ : npm run lint                                                                    */
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/**', 'public/shared/pcal.js'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
  },
  {
    /* ไฟล์ฝั่งเบราว์เซอร์อ้างตัวแปร global ข้ามไฟล์ (shared/api.js, auth.js) จึงปิด no-undef / no-unused-vars
       เพื่อไม่ให้ false positive จากการประกาศ global ที่ HTML หรือไฟล์อื่นใช้ */
    files: ['public/**/*.js', 'modules/*/public/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { ...globals.browser },
    },
    rules: {
      'no-undef': 'off',
      'no-unused-vars': 'off',
    },
  },
  {
    rules: {
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-constant-condition': ['error', { checkLoops: false }],
      /* กติกาใหม่ของ ESLint 10 ที่ไม่ตรงกับลายมือโค้ดเดิม : เก็บตัวที่จับบั๊กจริงเป็น error
         ส่วน "แนะนำ/สไตล์" ลดเป็น warn หรือปิด เพื่อให้ lint ผ่านโดยไม่ต้องเขียนโค้ดใหม่ */
      'no-useless-assignment': 'warn',
      'no-empty': ['warn', { allowEmptyCatch: true }],
      'preserve-caught-error': 'off',
      'no-useless-escape': 'off',
      'no-control-regex': 'off',
    },
  },
];