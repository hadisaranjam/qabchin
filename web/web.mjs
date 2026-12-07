// قاب‌چین وب: فقط در نسخهٔ منتشرشده روی وب بار می‌شود (GitHub Pages).
// ۱) ابزار همگام‌سازی GitHub را در اختیار برنامه می‌گذارد؛ منطق کتابخانه داخل خود برنامه است (source/src/86-github.js).
// ۲) نصب برنامه و کار آفلاین (service worker) و اعلام نسخهٔ تازه.
import { GitHubSync, DEFAULT_REPO, SyncError } from './sync.mjs';
import { lockCredential, unlockCredential } from './vault.mjs';

window.QabchinGitHub = Object.freeze({ GitHubSync, DEFAULT_REPO, SyncError, lockCredential, unlockCredential });
window.dispatchEvent(new Event('qabchin:github'));

const $ = s => document.querySelector(s);
const toast = msg => window.dispatchEvent(new CustomEvent('qabchin:toast', { detail: msg }));
let installPrompt = null, waitingWorker = null;
const install = $('#installAppBtn'), update = $('#updateAppBtn');
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
if (install && !standalone()) install.hidden = false;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; if (install) install.hidden = false; });
window.addEventListener('appinstalled', () => { if (install) install.hidden = true; toast('قاب‌چین نصب شد.'); });
install?.addEventListener('click', async () => {
  if (installPrompt) { await installPrompt.prompt(); installPrompt = null; return; }
  toast('در آیفون: Share ← Add to Home Screen. در اندروید یا رایانه: از منوی مرورگر «نصب برنامه» را بزنید.');
});
// An update never interrupts work: it waits until the user saves and accepts it.
update?.addEventListener('click', async () => {
  await window.QabchinApp?.flush?.();
  waitingWorker?.postMessage('APPLY_UPDATE');
});
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloading || !waitingWorker) return; reloading = true; location.reload(); });
  navigator.serviceWorker.register('./sw.js').then(reg => {
    const found = () => { if (reg.waiting && navigator.serviceWorker.controller) { waitingWorker = reg.waiting; if (update) update.hidden = false; toast('نسخهٔ تازهٔ قاب‌چین آماده است؛ از پایین کتابخانه «نسخهٔ تازه» را بزنید.'); } };
    found();
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', found));
  }).catch(() => toast('آماده‌سازی کار آفلاین کامل نشد؛ یک‌بار دیگر در حالت آنلاین برنامه را باز کنید.'));
}
