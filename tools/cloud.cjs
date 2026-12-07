'use strict';
// قاب‌چین کمیک — آزمون همگام‌سازی دراپ‌باکس با یک دراپ‌باکس ساختگی (بدون اینترنت و بدون حساب واقعی).
// اجرا:  node tools/cloud.cjs [URL]   (پیش‌فرض: نسخهٔ تک‌فایلی روی file://)
// دو «دستگاه» (دو پروفایل جدای مرورگر) به یک دراپ‌باکس ساختگی وصل می‌شوند:
//  ۱. ورود با کد (PKCE)  ۲. ارسال خودکار کتاب و تصویرها  ۳. دیدن و دریافت کتاب روی دستگاه دوم
//  ۴. ویرایش هم‌زمان روی دو دستگاه → هر دو نسخه نگه داشته می‌شود  ۵. قطع اینترنت → کار روی دستگاه امن می‌ماند
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium } = require('playwright');
// PW_CHROMIUM: a browser already on this machine, when the installed Playwright expects another build.
const LAUNCH = process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {};
const path = require('path'), fs = require('fs'), os = require('os');
const URL = process.argv[2] || 'file://' + path.join(__dirname, '..', 'single-file/comic-page-studio.html');
const results = [], errs = [];
async function step(name, fn) {
  try { const d = await fn(); results.push({ name, ok: true, d }); console.log('PASS', name, d !== undefined ? JSON.stringify(d) : ''); }
  catch (e) { results.push({ name, ok: false, d: e.message }); console.log('FAIL', name, '→', e.message.split('\n').slice(0, 3).join(' ')); }
}
const ok = (v, m) => { if (!v) throw new Error(m || 'assertion failed'); };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || 'not equal'}: got ${JSON.stringify(a)} want ${JSON.stringify(b)}`); };

// ───── the fake Dropbox (one store shared by both devices)
const store = new Map(); let revN = 1, offline = false; const calls = [];
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Expose-Headers': '*' };
const json = (route, status, body) => route.fulfill({ status, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const err409 = (route, summary) => json(route, 409, { error_summary: summary, error: {} });
async function dropbox(route) {
  const req = route.request(), u = new globalThis.URL(req.url());
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors, body: '' });
  if (offline) return route.abort('internetdisconnected');
  const ep = u.host + u.pathname; calls.push(ep);
  if (ep === 'api.dropboxapi.com/oauth2/token') {
    const f = new URLSearchParams(req.postData() || '');
    if (f.get('grant_type') === 'authorization_code' && (f.get('code') !== 'GOOD-CODE' || !f.get('code_verifier'))) return json(route, 400, { error: 'invalid_grant' });
    return json(route, 200, { access_token: 'AT-' + Date.now(), expires_in: 14400, refresh_token: 'RT-1', account_id: 'dbid:acc1', token_type: 'bearer' });
  }
  if (!/^Bearer AT-/.test(req.headers()['authorization'] || '')) return json(route, 401, { error_summary: 'invalid_access_token/' });
  const arg = () => JSON.parse(req.headers()['dropbox-api-arg'] || '{}'), body = () => JSON.parse(req.postData() || '{}');
  const meta = (k, v) => ({ '.tag': 'file', name: v.display.split('/').pop(), path_lower: k, path_display: v.display, rev: v.rev, size: v.data.length, server_modified: v.time });
  switch (ep) {
    case 'api.dropboxapi.com/2/users/get_current_account': return json(route, 200, { account_id: 'dbid:acc1', email: 'tester@example.invalid', name: { display_name: 'آزمونگر دراپ‌باکس' } });
    case 'content.dropboxapi.com/2/files/upload': {
      const a = arg(), k = a.path.toLowerCase(), have = store.get(k), mode = a.mode;
      if (mode === 'add' && have) return err409(route, 'path/conflict/file/..');
      if (mode && mode['.tag'] === 'update' && (!have || have.rev !== mode.update)) { if (have) return err409(route, 'path/conflict/file/..'); }
      const v = { display: a.path, data: req.postDataBuffer() || Buffer.alloc(0), rev: 'r' + (revN++).toString(16).padStart(9, '0'), time: new Date().toISOString() };
      store.set(k, v); return json(route, 200, meta(k, v));
    }
    case 'content.dropboxapi.com/2/files/download': {
      const k = arg().path.toLowerCase(), v = store.get(k); if (!v) return err409(route, 'path/not_found/..');
      return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'application/octet-stream', 'Dropbox-API-Result': JSON.stringify(meta(k, v)).replace(/[\u007f-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) }, body: v.data });
    }
    case 'api.dropboxapi.com/2/files/list_folder': {
      const p = body().path.toLowerCase(), list = [...store.entries()].filter(([k]) => k.startsWith(p + '/'));
      if (!list.length) return err409(route, 'path/not_found/..');
      return json(route, 200, { entries: list.map(([k, v]) => meta(k, v)), cursor: 'c', has_more: false });
    }
    case 'api.dropboxapi.com/2/files/get_metadata': { const k = body().path.toLowerCase(), v = store.get(k); return v ? json(route, 200, meta(k, v)) : err409(route, 'path/not_found/'); }
    case 'api.dropboxapi.com/2/files/move_v2': {
      const b = body(), from = b.from_path.toLowerCase();
      for (const [k, v] of [...store.entries()]) if (k.startsWith(from + '/')) { store.delete(k); const nk = b.to_path.toLowerCase() + k.slice(from.length); store.set(nk, { ...v, display: b.to_path + v.display.slice(b.from_path.length) }); }
      return json(route, 200, { metadata: { path_display: b.to_path } });
    }
  }
  return json(route, 400, { error_summary: 'unknown endpoint ' + ep });
}

(async () => {
  const browser = await chromium.launch(LAUNCH);
  const device = async tag => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'comic-cloud-'));
    const ctx = await chromium.launchPersistentContext(dir, { ...LAUNCH,  viewport: { width: 1360, height: 860 } });
    await ctx.addInitScript(() => { window.open = () => null; try { localStorage.setItem('comic-tour-v27', '1'); } catch {} });
    await ctx.route(/https:\/\/(api|content)\.dropboxapi\.com\/.*/, dropbox);
    const pg = ctx.pages()[0] || await ctx.newPage(); pg.setDefaultTimeout(10000);
    pg.on('pageerror', e => errs.push(`${tag} PAGEERR ${e.message}`)); pg.on('console', m => { if (/warn|error/.test(m.type())) console.log('  [' + tag + ' ' + m.type() + ']', m.text().slice(0, 200)); });
    pg.on('request', r => { const u = r.url(); if (!/^(data|blob|file):/.test(u) && !/dropboxapi\.com|127\.0\.0\.1/.test(u)) errs.push(`${tag} NET ${u}`); });
    await pg.goto(URL); await pg.waitForTimeout(700); return { ctx, pg, dir };
  };
  const signIn = async (pg, code = 'GOOD-CODE') => {
    await pg.waitForSelector('#welcomeDialog[open]'); await pg.click('#welcomeDropbox'); await pg.waitForSelector('#dropboxDialog[open]');
    await pg.fill('#dbxKey', 'test-app-key'); await pg.click('#dbxAuthBtn'); await pg.fill('#dbxCode', code); await pg.click('#dbxConnectBtn'); await pg.waitForTimeout(1200);
  };
  const frames = pg => pg.$$eval('.frame-shell', e => e.length), pics = pg => pg.$$eval('.frame-shell img', e => e.length);
  const waitSynced = (pg, ms = 20000) => pg.waitForFunction(() => document.querySelector('#saveChip')?.dataset.state === 'synced', null, { timeout: ms });
  const IMG = path.join(os.tmpdir(), 'comic-cloud-img.png');
  const A = await device('A');
  fs.writeFileSync(IMG, Buffer.from(await A.pg.evaluate(async () => { const c = document.createElement('canvas'); c.width = 900; c.height = 600; const g = c.getContext('2d'); g.fillStyle = '#2a7'; g.fillRect(0, 0, 900, 600); g.fillStyle = '#f80'; g.fillRect(100, 100, 300, 300); return c.toDataURL('image/png').split(',')[1]; }), 'base64'));

  await step('sign-in: a wrong code is refused with a clear message; nothing is stored', async () => {
    await signIn(A.pg, 'BAD-CODE'); const t = await A.pg.textContent('#dbxStatus'); ok(/پذیرفته نشد/.test(t), t); ok(await A.pg.evaluate(() => document.querySelector('#dropboxDialog').open), 'dialog stays open');
    await A.pg.keyboard.press('Escape'); await A.pg.waitForTimeout(200); return t;
  });
  await step('sign-in with the right code makes a Dropbox account; the app key is kept, no secret is asked', async () => {
    await A.pg.reload(); await A.pg.waitForTimeout(700); await signIn(A.pg);
    const s = await A.pg.evaluate(() => ({ kind: document.querySelector('#accountKind')?.textContent, lib: document.querySelector('#libraryDialog').open, secretField: !!document.querySelector('#dropboxDialog input[type=password]') }));
    ok(/دراپ‌باکس/.test(s.kind || '') || s.lib, JSON.stringify(s)); eq(s.secretField, false, 'no secret field'); return s;
  });
  let bookId;
  await step('device A: a new book with frames and a picture is sent to Dropbox automatically (book, meta, assets, daily version)', async () => {
    const pg = A.pg; if (!(await pg.evaluate(() => document.querySelector('#libraryDialog').open))) await pg.click('#libraryBtn');
    await pg.click('#libNewBtn'); await pg.click('[data-purpose="comic"]'); await pg.fill('#newBookName', 'کتاب ابری'); await pg.click('#newBookCreate'); await pg.waitForTimeout(600);
    await pg.click('[data-quick="grid"]'); await pg.click('[data-editor-tab="image"]'); await pg.setInputFiles('#batchImageInput', [IMG]); await pg.waitForTimeout(800);
    await waitSynced(pg); const keys = [...store.keys()]; bookId = keys.find(k => /\/book\.json$/.test(k)).split('/')[2];
    ok(keys.some(k => /\/meta\.json$/.test(k)), 'meta'); ok(keys.some(k => /\/assets\//.test(k)), 'asset'); ok(keys.some(k => /\/versions\/14\d\d-\d\d-\d\d\.json$/.test(k)), 'version');
    const body = JSON.parse(store.get(`/books/${bookId}/book.json`).data.toString()); eq(body.name, 'کتاب ابری'); ok(!JSON.stringify(body).includes('data:image'), 'pictures are separate files'); return keys.length;
  });
  const B = await device('B');
  await step('device B: after sign-in the book shows as "only in Dropbox"; opening it brings frames and picture', async () => {
    await signIn(B.pg); const pg = B.pg; if (!(await pg.evaluate(() => document.querySelector('#libraryDialog').open))) await pg.click('#libraryBtn');
    await pg.waitForFunction(() => [...document.querySelectorAll('#bookGrid .book-card b')].some(b => b.textContent === 'کتاب ابری'), null, { timeout: 10000 });
    const badge = await pg.$eval(`#bookGrid .book-card[data-book-id="${bookId}"] .sync-badge`, e => e.textContent); ok(/فقط در دراپ‌باکس/.test(badge), badge);
    await pg.click(`#bookGrid .book-card[data-book-id="${bookId}"] .book-open`); await pg.waitForTimeout(1500);
    eq(await frames(pg), 4, 'frames'); eq(await pics(pg), 1, 'picture'); return badge;
  });
  await step('edits on both devices at once: nothing is lost — the other version is kept as its own book', async () => {
    await B.pg.click('[data-editor-tab="layout"]'); await B.pg.click('[data-count="6"]'); if (await B.pg.evaluate(() => document.querySelector('#confirmDialog').open)) await B.pg.click('#confirmOk'); await waitSynced(B.pg);
    await A.pg.click('[data-editor-tab="layout"]'); await A.pg.click('[data-count="2"]'); if (await A.pg.evaluate(() => document.querySelector('#confirmDialog').open)) await A.pg.click('#confirmOk');
    await A.pg.waitForFunction(() => /دستگاه دیگر/.test(document.querySelector('#toastText')?.textContent || ''), null, { timeout: 20000 }); await waitSynced(A.pg);
    eq(await frames(A.pg), 2, 'A keeps its own edit');
    await A.pg.click('#libraryBtn'); await A.pg.waitForTimeout(1500); const names = await A.pg.$$eval('#bookGrid .book-card b', e => e.map(x => x.textContent)); ok(names.some(n => /نسخهٔ دستگاه دیگر/.test(n)), JSON.stringify(names));
    await A.pg.click('#bookGrid .book-card:not(.current) .book-open >> nth=0'); await A.pg.waitForTimeout(1200); const n = await frames(A.pg); await A.pg.click('#libraryBtn'); await A.pg.waitForTimeout(600); await A.pg.click(`#bookGrid .book-card[data-book-id="${bookId}"] .book-open`).catch(() => {}); await A.pg.waitForTimeout(800); return { names, otherCopyFrames: n };
  });
  await step('device B sees the newer version and gets it (its own unsent edits would be kept as a copy)', async () => {
    await B.pg.click('#libraryBtn'); await B.pg.waitForTimeout(1500); const badge = await B.pg.$eval(`#bookGrid .book-card[data-book-id="${bookId}"] .sync-badge`, e => e.textContent); ok(/تازه‌تر/.test(badge), badge);
    await B.pg.click(`#bookGrid .book-card[data-book-id="${bookId}"] .book-open`); await B.pg.waitForTimeout(1500); eq(await frames(B.pg), 2, 'B now has A’s version'); return badge;
  });
  await step('offline: editing keeps working, chip says offline, work is sent when the connection is back', async () => {
    offline = true; await B.pg.click('[data-editor-tab="layout"]'); await B.pg.click('[data-count="3"]'); if (await B.pg.evaluate(() => document.querySelector('#confirmDialog').open)) await B.pg.click('#confirmOk');
    await B.pg.waitForFunction(() => document.querySelector('#saveChip')?.dataset.state === 'offline', null, { timeout: 20000 }); eq(await frames(B.pg), 3);
    offline = false; await B.pg.evaluate(() => window.dispatchEvent(new Event('online'))); await waitSynced(B.pg, 25000);
    const body = JSON.parse(store.get(`/books/${bookId}/book.json`).data.toString()); eq(body.pages[0].panels.length, 3, 'sent after reconnect'); return 'ok';
  });
  await step('moving a book to the bin also moves it to /trash in Dropbox (recoverable); the open book cannot be binned', async () => {
    const pg = B.pg; await pg.click('#libraryBtn'); await pg.waitForTimeout(800);
    pg.once('dialog', d => d.accept());
    await pg.waitForFunction(() => document.querySelectorAll('#bookGrid .book-card:not(.current)').length > 0, null, { timeout: 15000 }).catch(() => {}); console.log('  store books:', [...new Set([...store.keys()].filter(k => k.startsWith('/books/')).map(k => k.split('/')[2]))]);
    const otherId = await pg.$eval('#bookGrid .book-card:not(.current)', e => e.dataset.bookId); ok(otherId && otherId !== bookId, 'another book');
    const card = `#bookGrid .book-card[data-book-id="${otherId}"]`; const btns = await pg.$$eval(`${card} .book-actions button`, e => e.map(x => x.textContent)); const i = btns.findIndex(t => /سطل|حذف/.test(t)); ok(i >= 0, JSON.stringify(btns));
    await pg.click(`${card} .book-actions button >> nth=${i}`); if (await pg.evaluate(() => document.querySelector('#confirmDialog').open)) await pg.click('#confirmOk'); await pg.waitForTimeout(1500);
    ok([...store.keys()].some(k => k.startsWith('/trash/') && k.includes(otherId.toLowerCase())), 'in /trash'); ok(![...store.keys()].some(k => k.startsWith(`/books/${otherId.toLowerCase()}/`)), 'gone from /books'); ok([...store.keys()].some(k => k.startsWith(`/books/${bookId}/`)), 'open book untouched'); return btns[i];
  });

  console.log('\nerrors:', errs.length ? '\n' + errs.join('\n') : 'none');
  const passed = results.filter(r => r.ok).length; console.log(`\n${passed}/${results.length} passed · Dropbox calls: ${calls.length}`);
  fs.writeFileSync(path.join(__dirname, '..', 'docs', 'CLOUD_RESULTS.json'), JSON.stringify({ when: new Date().toISOString(), passed, total: results.length, results, errs, calls: calls.length }, null, 1));
  await A.ctx.close(); await B.ctx.close(); await browser.close();
  process.exitCode = passed === results.length && !errs.length ? 0 : 1;
})();
