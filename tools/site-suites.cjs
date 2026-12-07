'use strict';
// همهٔ آزمون‌های مرورگرِ خود برنامه (e2e، دراپ‌باکس ساختگی، گوشی و تبلت) روی همان سایتی که منتشر می‌شود (site/ با CSP).
// اجرا پس از npm run build:  node tools/site-suites.cjs     (PW_CHROMIUM اختیاری: مسیر مرورگر موجود)
const { spawn, spawnSync } = require('node:child_process'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const root = path.resolve(__dirname, '..'), PORT = process.env.SUITE_PORT || '8124', URL = `http://127.0.0.1:${PORT}/index.html`;
if (!fs.existsSync(path.join(root, 'site/index.html'))) { console.error('site/ نیست؛ اول npm run build'); process.exit(1); }
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'qabchin-suites-'));
const server = spawn(process.execPath, [path.join(__dirname, 'serve.cjs')], { env: { ...process.env, PORT }, stdio: 'ignore' });
let failed = 0;
(async () => {
  await new Promise(r => setTimeout(r, 800));
  for (const [name, args] of [['e2e', [work, URL]], ['cloud', [URL]], ['devices', [work, URL]]]) {
    console.log(`\n── ${name}`);
    const r = spawnSync(process.execPath, [path.join(__dirname, name + '.cjs'), ...args], { stdio: 'inherit', cwd: root });
    if (r.status !== 0) { failed++; console.log(`✗ ${name} failed`); }
  }
  server.kill();
  fs.rmSync(work, { recursive: true, force: true });
  console.log(failed ? `\n${failed} suite(s) failed` : '\nall suites passed');
  process.exitCode = failed ? 1 : 0;
})();
