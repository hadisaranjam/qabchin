// عکس از حالت‌های اصلی رابط نسخهٔ ۳۰ برای بازبینی چشمی. اجرا: node tools/screens.cjs <پوشهٔ‌تست> <پوشهٔ‌خروجی> [URL]
const { chromium } = require('playwright');
// PW_CHROMIUM: a browser already on this machine, when the installed Playwright expects another build.
const LAUNCH = process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {};
const fs = require('fs'), path = require('path');
const S = process.argv[2], OUT = process.argv[3], URL = process.argv[4] || 'http://127.0.0.1:8123/index.html';
const IMG = i => `${S}/e2e/fx/p${i}.jpg`; fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch(LAUNCH);
  for (const scheme of ['light', 'dark']) for (const vp of [{ n: 'd', width: 1440, height: 900 }, { n: 'm', width: 390, height: 844 }]) {
    const ctx = await b.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: scheme, deviceScaleFactor: 1, hasTouch: vp.n === 'm', isMobile: vp.n === 'm' });
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message));
    const shot = async name => { await pg.waitForTimeout(300); await pg.screenshot({ path: path.join(OUT, `${vp.n}-${scheme}-${name}.png`) }); };
    const click = sel => pg.evaluate(sel => document.querySelector(sel)?.click(), sel);
    const tab = t => click(`[data-editor-tab="${t}"]`);
    await pg.goto(URL); await pg.waitForTimeout(800); await shot('01-welcome');
    await pg.fill('#welcomeName', 'هادی'); await click('#welcomeLocal'); await pg.waitForTimeout(600); await shot('02-library-empty');
    await click('#libNewBtn'); await pg.waitForTimeout(200); await shot('03-purpose');
    await click('[data-purpose="comic"]'); await pg.fill('#newBookName', 'ماجرای کوچه'); await click('#newBookCreate'); await pg.waitForTimeout(900); await shot('04-tour');
    await click('#tourSkip'); await pg.waitForTimeout(200); await shot('05-empty-book');
    await tab('layout'); await click('[data-count="9"]'); await pg.waitForTimeout(300); await shot('06-nine-frames');
    await tab('image'); await pg.setInputFiles('#batchImageInput', [1, 2, 3, 4, 5, 6].map(IMG)); await pg.waitForTimeout(1600); await shot('07-images');
    await tab('layers'); for (const st of ['speech', 'thought', 'shout', 'caption']) await click(`[data-add-balloon="${st}"]`); await click('#addTextLayerBtn'); await pg.waitForTimeout(300); await shot('08-layers');
    await click('#notesBtn'); await click('#addNoteBtn'); await pg.keyboard.type('اینجا چهرهٔ نزدیک‌تر'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(200); await shot('09-note');
    await tab('image'); await pg.evaluate(() => document.querySelectorAll('.tab-panel.active details').forEach(d => (d.open = true))); await pg.evaluate(() => { const s = document.querySelector('#lookFx'); if (s) { s.value = 'halftone'; s.dispatchEvent(new Event('change', { bubbles: true })); } }); await pg.waitForTimeout(1500); await shot('10-halftone');
    await click('#exportBtn'); await shot('11-export'); await pg.keyboard.press('Escape');
    await click('#versionsBtn'); await pg.waitForTimeout(400); await shot('12-versions'); await pg.keyboard.press('Escape');
    await click('#libraryBtn'); await pg.waitForTimeout(900); await shot('13-library'); await click('#accountChip'); await pg.waitForTimeout(200); await shot('14-account'); await pg.keyboard.press('Escape'); await pg.keyboard.press('Escape');
    await pg.evaluate(() => typeof openDropbox === 'function' ? openDropbox() : document.querySelector('#dropboxDialog').showModal()); await pg.waitForTimeout(200); await shot('15-dropbox');
    if (errs.length) console.log(vp.n, scheme, 'ERR', errs);
    await ctx.close();
  }
  await b.close(); console.log('screens ->', OUT);
})();
