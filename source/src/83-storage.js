// ایمنی داده: درخواست ذخیرهٔ ماندگار از مرورگر، نمایش فضای مصرفی و هشدار پیش از پرشدن
// Without "persistent" storage a browser may clear the site's data when the disk runs low; with it, only the user can.
const storageGuard = { asked: false, warned: false };
async function askPersist() {
  if (storageGuard.asked || !navigator.storage?.persist) return;
  storageGuard.asked = true;
  try {
    if (!(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {}
}
const mb = b => (b >= 1073741824 ? `${fa((b / 1073741824).toFixed(1))} گیگابایت` : `${fa(Math.max(1, Math.round(b / 1048576)))} مگابایت`);
async function storageReport() {
  try {
    const est = await navigator.storage?.estimate?.();
    if (!est?.usage) return null;
    const persisted = (await navigator.storage.persisted?.()) || false,
      share = est.quota ? est.usage / est.quota : 0;
    return { usage: est.usage, quota: est.quota || 0, share, persisted };
  } catch {
    return null;
  }
}
async function renderStorageInfo() {
  const r = await storageReport(),
    el = $("#storageInfo");
  if (!r || !el) return;
  el.textContent = `${mb(r.usage)}${r.quota ? ` از ${mb(r.quota)}` : ""} · ${r.persisted ? "ذخیرهٔ ماندگار" : "پشتیبان فایلی هم بگیرید"}`;
  el.title = r.persisted
    ? "مرورگر این کتاب‌ها را حتی وقتی دیسک پر شود پاک نمی‌کند؛ فقط خودتان می‌توانید."
    : "مرورگر هنوز ذخیرهٔ ماندگار را نپذیرفته و اگر دیسک پر شود ممکن است داده‌های سایت را پاک کند. گاهی «ذخیره در فایل» بزنید یا با دراپ‌باکس وارد شوید.";
  el.classList.toggle("warn", r.share > 0.8);
}
// checked after saves, at most once a minute: the warning comes while there is still room to act
let storageCheckAt = 0;
async function checkStorageSoon() {
  askPersist();
  if (Date.now() - storageCheckAt < 60000) return;
  storageCheckAt = Date.now();
  const r = await storageReport();
  if (r && r.share > 0.8 && !storageGuard.warned) {
    storageGuard.warned = true;
    showToast(`فضای ذخیرهٔ این مرورگر ${fa(Math.round(r.share * 100))}٪ پر شده است. کتاب‌های کهنه را از سطل بازیافت پاک کنید یا از آن‌ها فایل بگیرید.`, { sticky: true });
  }
}
