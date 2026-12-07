// قاب‌چین وب نسخهٔ ۳۰ — آزمون مرورگر روی همان سایتی که منتشر می‌شود (site/ با CSP، کار آفلاین و همگام‌سازی GitHub).
// GitHub در این آزمون ساختگی است (tests/github-fixture.mjs)؛ هیچ درخواستی به اینترنت نمی‌رود و هیچ کلید واقعی‌ای به کار نمی‌رود.
const { test, expect } = require('@playwright/test');
const fixturePath = '../github-fixture.mjs';
const IMG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==', 'base64');

// Every page: no tour, no real window.open, and any CSP violation is recorded.
async function prepare(context) {
  await context.addInitScript(() => {
    try { localStorage.setItem('comic-tour-v27', '1'); } catch {}
    window.open = () => null;
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', e => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
}
function watch(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { const u = r.url(); if (!/^(data|blob):/.test(u) && !/^http:\/\/127\.0\.0\.1:8123\//.test(u) && !/^https:\/\/api\.github\.com\//.test(u)) errors.push('NET ' + u); });
  return errors;
}
async function routeGitHub(context, cloud) {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS' };
  await context.route('https://api.github.com/**', async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors, body: '' });
    const h = req.headers();
    const res = await cloud.fetcher(req.url(), { method: req.method(), headers: { ...h, Accept: h.accept }, body: req.postData() });
    await route.fulfill({ status: res.status, headers: { ...cors, 'Content-Type': h.accept === 'application/vnd.github.raw+json' ? 'application/octet-stream' : 'application/json' }, body: Buffer.from(await res.arrayBuffer()) });
  });
}
async function localAccount(page, name = 'من') {
  await page.goto('/');
  await page.locator('#welcomeDialog[open]').waitFor();
  await page.fill('#welcomeName', name);
  await page.click('#welcomeLocal');
  await expect(page.locator('#libraryDialog')).toBeVisible();
}
async function newBook(page, name) {
  if (!(await page.locator('#libraryDialog').evaluate(d => d.open))) await page.click('#libraryBtn');
  await page.click('#libNewBtn');
  await page.click('[data-purpose="comic"]');
  await page.fill('#newBookName', name);
  await page.click('#newBookCreate');
  await expect(page.locator('#libraryDialog')).not.toBeVisible();
}
async function connectGitHub(page, { token = 'github_pat_fake_for_test_only', remember = false, password = '' } = {}) {
  await page.locator('#githubDialog[open]').waitFor();
  await page.fill('#githubToken', token);
  if (remember) { await page.check('#githubRemember'); await page.fill('#githubPass', password); }
  await page.click('#githubConnectBtn');
}
const synced = page => page.waitForFunction(() => document.querySelector('#saveChip')?.dataset.state === 'synced', null, { timeout: 20000 });
const cardNames = page => page.$$eval('#bookGrid .book-card', l => l.map(c => c.querySelector('b')?.textContent || ''));

test('library: books survive a reload; a version-27 project file comes in as a new book; no CSP problem', async ({ page, context }) => {
  await prepare(context); const errors = watch(page);
  await localAccount(page);
  await newBook(page, 'کتاب نخست');
  await page.click('[data-quick="grid"]');
  await newBook(page, 'کتاب دوم');
  await page.reload();
  await expect(page.locator('#projectName')).toHaveValue('کتاب دوم');
  const { sampleDoc } = await import(fixturePath);
  await page.click('#libraryBtn');
  await page.locator('#projectInput').setInputFiles({ name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(sampleDoc('کتاب واردشده'))) });
  await expect(page.locator('#projectName')).toHaveValue('کتاب واردشده', { timeout: 10000 });
  await expect(page.locator('.frame-shell img')).toHaveCount(1);
  await page.click('#libraryBtn');
  await expect.poll(() => cardNames(page)).toEqual(expect.arrayContaining(['کتاب نخست', 'کتاب دوم', 'کتاب واردشده']));
  expect(await page.evaluate(() => window.__csp)).toEqual([]);
  expect(errors).toEqual([]);
});

test('offline: the installed shell opens without a network and the books are still there', async ({ page, context }) => {
  await prepare(context);
  await localAccount(page);
  await newBook(page, 'کار آفلاین');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.locator('#projectName')).toHaveValue('کار آفلاین');
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#projectName')).toHaveValue('کار آفلاین');
  await page.click('[data-quick="grid"]');
  await expect(page.locator('.frame-shell')).toHaveCount(4);
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.locator('.frame-shell')).toHaveCount(4);
  await context.setOffline(false);
});

test('books kept by the version-27 web app move into the library once, untouched at the source', async ({ page, context }) => {
  await prepare(context);
  const { sampleDoc } = await import(fixturePath);
  await page.goto('/manifest.webmanifest');
  await page.evaluate(doc => new Promise((res, rej) => {
    const r = indexedDB.open('qabchin-library', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('books', { keyPath: 'id' });
    r.onsuccess = () => { const t = r.result.transaction('books', 'readwrite'); t.objectStore('books').put({ id: '7d1c2a40-old-book-one', doc, revision: 'r1', name: doc.name, updatedAt: new Date().toISOString(), remoteSha: null, syncedRevision: null }); t.oncomplete = () => { r.result.close(); res(); }; t.onerror = () => rej(t.error); };
    r.onerror = () => rej(r.error);
  }), sampleDoc('داستان نسخهٔ ۲۷'));
  await localAccount(page);
  await expect.poll(() => cardNames(page)).toContain('داستان نسخهٔ ۲۷');
  await page.click('#bookGrid .book-card[data-book-id="7d1c2a40-old-book-one"] .book-open');
  await expect(page.locator('.frame-shell img')).toHaveCount(1);
  await page.reload();
  await page.click('#libraryBtn');
  expect((await cardNames(page)).filter(n => n === 'داستان نسخهٔ ۲۷')).toHaveLength(1);
  expect(await page.evaluate(() => new Promise(res => { const r = indexedDB.open('qabchin-library'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').count(); q.onsuccess = () => res(q.result); }; }))).toBe(1);
});

test('GitHub: two devices share a book with its picture; simultaneous edits keep both versions', async ({ browser }) => {
  const { createGitHubFixture } = await import(fixturePath), cloud = createGitHubFixture();
  const device = async () => { const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } }); await prepare(ctx); await routeGitHub(ctx, cloud); const pg = await ctx.newPage(); return { ctx, pg, errors: watch(pg) }; };
  const A = await device();
  await A.pg.goto('/');
  await A.pg.locator('#welcomeDialog[open]').waitFor();
  await expect(A.pg.locator('#welcomeGitHub')).toBeVisible();
  await A.pg.click('#welcomeGitHub');
  await connectGitHub(A.pg);
  await expect(A.pg.locator('#libraryDialog')).toBeVisible();
  await expect(A.pg.locator('#accountKind')).toContainText('GitHub');
  await newBook(A.pg, 'کتاب مشترک');
  await A.pg.click('[data-quick="grid"]');
  await A.pg.click('[data-editor-tab="image"]');
  await A.pg.setInputFiles('#batchImageInput', { name: 'pic.png', mimeType: 'image/png', buffer: IMG });
  await expect(A.pg.locator('.frame-shell img')).toHaveCount(1);
  await synced(A.pg);
  const projects = [...cloud.files.keys()].filter(k => k.startsWith('projects/'));
  expect(projects).toHaveLength(1);
  expect([...cloud.files.keys()].filter(k => /^assets\/[a-f0-9]{64}\.png$/.test(k))).toHaveLength(1);
  const envelope = JSON.parse(cloud.files.get(projects[0]).bytes.toString());
  expect(envelope.schema).toBe(1); expect(envelope.name).toBe('کتاب مشترک');
  expect(JSON.stringify(envelope)).not.toContain('data:image');
  const bookId = envelope.id;

  const B = await device();
  await B.pg.goto('/');
  await B.pg.locator('#welcomeDialog[open]').waitFor();
  await B.pg.click('#welcomeGitHub');
  await connectGitHub(B.pg);
  const card = B.pg.locator(`#bookGrid .book-card[data-book-id="${bookId}"]`);
  await expect(card.locator('.sync-badge')).toContainText('فقط در GitHub');
  await card.locator('.book-open').click();
  await expect(B.pg.locator('#projectName')).toHaveValue('کتاب مشترک');
  await expect(B.pg.locator('.frame-shell')).toHaveCount(4);
  await expect(B.pg.locator('.frame-shell img')).toHaveCount(1);

  await B.pg.click('[data-editor-tab="layout"]'); await B.pg.click('[data-count="6"]');
  if (await B.pg.locator('#confirmDialog').evaluate(d => d.open)) await B.pg.click('#confirmOk');
  await synced(B.pg);
  await A.pg.click('[data-editor-tab="layout"]'); await A.pg.click('[data-count="2"]');
  if (await A.pg.locator('#confirmDialog').evaluate(d => d.open)) await A.pg.click('#confirmOk');
  await A.pg.waitForFunction(() => /دستگاه دیگر/.test(document.querySelector('#toastText')?.textContent || ''), null, { timeout: 25000 });
  await synced(A.pg);
  await expect(A.pg.locator('.frame-shell')).toHaveCount(2);
  await A.pg.click('#libraryBtn');
  await expect.poll(() => cardNames(A.pg)).toEqual(expect.arrayContaining([expect.stringMatching(/نسخهٔ دستگاه دیگر/)]));
  for (const d of [A, B]) { expect(await d.pg.evaluate(() => window.__csp)).toEqual([]); expect(d.errors).toEqual([]); }
  await A.ctx.close(); await B.ctx.close();
});

test('GitHub: a remembered key is stored only encrypted and opens again with its password', async ({ page, context }) => {
  const { createGitHubFixture } = await import(fixturePath), cloud = createGitHubFixture();
  await prepare(context); await routeGitHub(context, cloud);
  await page.goto('/');
  await page.locator('#welcomeDialog[open]').waitFor();
  await page.click('#welcomeGitHub');
  await connectGitHub(page, { token: 'github_pat_secret_value_for_test', remember: true, password: 'a-long-password' });
  await expect(page.locator('#libraryDialog')).toBeVisible();
  const stored = await page.evaluate(() => new Promise(res => { const r = indexedDB.open('comic-studio-library'); r.onsuccess = () => { const q = r.result.transaction('profiles').objectStore('profiles').getAll(); q.onsuccess = () => res(JSON.stringify(q.result)); }; }));
  expect(stored).not.toContain('github_pat_secret_value_for_test');
  expect(stored).toContain('cipher');
  expect(await page.evaluate(() => JSON.stringify(localStorage) + document.cookie + location.href)).not.toContain('github_pat_');
  await page.reload();
  await page.locator('#githubDialog[open]').waitFor();
  await expect(page.locator('#githubToken')).toBeHidden();
  await page.fill('#githubPass', 'a-wrong-password');
  await page.click('#githubConnectBtn');
  await expect(page.locator('#githubStatus')).toContainText('رمز');
  await page.fill('#githubPass', 'a-long-password');
  await page.click('#githubConnectBtn');
  await expect(page.locator('#githubDialog')).not.toBeVisible();
  await expect(page.locator('#accountKind')).toContainText('متصل');
});

test('GitHub: a broad key or a public repository is refused before anything is uploaded', async ({ page, context }) => {
  const { createGitHubFixture } = await import(fixturePath), cloud = createGitHubFixture();
  cloud.setPrivate(false);
  await prepare(context); await routeGitHub(context, cloud);
  await page.goto('/');
  await page.locator('#welcomeDialog[open]').waitFor();
  await page.click('#welcomeGitHub');
  await connectGitHub(page, { token: 'gho_too_broad' });
  await expect(page.locator('#githubStatus')).toContainText('github_pat_');
  await page.fill('#githubToken', 'github_pat_test');
  await page.click('#githubConnectBtn');
  await expect(page.locator('#githubStatus')).toContainText('خصوصی');
  expect(cloud.files.size).toBe(0);
  expect(cloud.calls.filter(c => c.method !== 'GET')).toHaveLength(0);
});

test('layout: library and GitHub dialogs fit phone, tablet and desktop; screenshots', async ({ page, context }, info) => {
  await prepare(context);
  await localAccount(page);
  for (const size of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }, { width: 768, height: 1024 }]) {
    await page.setViewportSize(size);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath(`library-${size.width}.png`) });
  }
  await page.click('#accountChip');
  await page.getByRole('button', { name: /همگام‌سازی با مخزن خصوصی GitHub/ }).click();
  for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 1000 }]) {
    await page.setViewportSize(size);
    const box = await page.locator('#githubDialog .dialog-card').boundingBox();
    expect(box.width).toBeLessThanOrEqual(size.width);
    await page.screenshot({ path: info.outputPath(`github-${size.width}.png`) });
  }
});
