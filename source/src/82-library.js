// کتابخانه: حساب‌ها، کتاب‌های جدا، ذخیرهٔ خودکار هر کتاب، نسخه‌ها، سطل بازیافت و انتقال کارهای نسخهٔ ۲۶
// One IndexedDB database holds every account ("profile") on this browser. Each book has its own document,
// its own images and its own version history, so books and accounts can never mix.
const MODE_KEYS = ["comic", "story", "carousel", "collage"];
const MODE_INFO = {
  comic: { title: "کتاب کمیک", short: "کمیک", preset: "vaziri", desc: "صفحه‌های چاپی، قاب‌بندی، بالن و شمارهٔ قاب" },
  story: { title: "استوری و ریلز", short: "استوری", preset: "webtoon", desc: "۹:۱۶ با محدودهٔ امن متن و خروجی ۱۰۸۰ پیکسل" },
  carousel: { title: "پست و کاروسل", short: "کاروسل", preset: "post45", desc: "۴:۵ یا مربع؛ هر صفحه یک اسلاید با نام مرتب" },
  collage: { title: "کلاژ آزاد", short: "کلاژ", preset: "post11", desc: "قاب‌های شناور، پس‌زمینه و لایه‌های آزاد" }
};
state.book = null;
state.profile = null;
// Every picture object of a page: frames, image layers and the background.
function imagesOf(pages) {
  const out = [];
  for (const p of pages) {
    for (const pn of p.panels || []) if (pn.image) out.push(pn.image);
    for (const l of p.layers || []) if (l.kind === "image" && l.image) out.push(l.image);
    if (p.background) out.push(p.background);
  }
  return out;
}
// Same, on raw parsed JSON (before cleaning).
function rawImagesOf(pages) {
  const out = [],
    ok = v => v && typeof v === "object";
  for (const p of Array.isArray(pages) ? pages : []) {
    if (!ok(p)) continue;
    for (const pn of Array.isArray(p.panels) ? p.panels : []) if (ok(pn?.image)) out.push(pn.image);
    for (const l of Array.isArray(p.layers) ? p.layers : []) if (ok(l?.image)) out.push(l.image);
    if (ok(p.background)) out.push(p.background);
  }
  return out;
}
const stripImages = pages => JSON.parse(JSON.stringify(pages, (k, v) => (k === "dataUrl" ? undefined : v)));
const Lib = {
  ok: true,
  db: null,
  saved: new Set(),
  open() {
    return (
      this.db ||
      (this.db = new Promise((res, rej) => {
        try {
          const r = indexedDB.open("comic-studio-library", 1);
          r.onupgradeneeded = () => {
            const d = r.result;
            d.createObjectStore("profiles", { keyPath: "id" });
            d.createObjectStore("books", { keyPath: "id" }).createIndex("profileId", "profileId");
            d.createObjectStore("docs");
            d.createObjectStore("assets");
            d.createObjectStore("versions", { keyPath: "id", autoIncrement: true }).createIndex("bookId", "bookId");
            d.createObjectStore("kv");
          };
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
          r.onblocked = () => rej(new Error("blocked"));
        } catch (e) {
          rej(e);
        }
      }).catch(e => {
        this.ok = false;
        throw e;
      }))
    );
  },
  async run(stores, mode, fn) {
    const d = await this.open();
    return new Promise((res, rej) => {
      const t = d.transaction(stores, mode),
        r = fn(t);
      t.oncomplete = () => res(r && "result" in r ? r.result : r);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error("abort"));
    });
  },
  get(store, key) {
    return this.run(store, "readonly", t => t.objectStore(store).get(key));
  },
  put(store, val, key) {
    return this.run(store, "readwrite", t => (key === undefined ? t.objectStore(store).put(val) : t.objectStore(store).put(val, key)));
  },
  del(store, key) {
    return this.run(store, "readwrite", t => t.objectStore(store).delete(key));
  },
  all(store) {
    return this.run(store, "readonly", t => t.objectStore(store).getAll());
  },
  byIndex(store, index, key) {
    return this.run(store, "readonly", t => t.objectStore(store).index(index).getAll(key));
  },
  kv(key, val) {
    return val === undefined ? this.get("kv", key) : this.put("kv", val, key);
  },
  // ───── profiles (accounts) ─────
  async profiles() {
    return (await this.all("profiles")).sort((a, b) => (a.created < b.created ? -1 : 1));
  },
  async createProfile({ name, kind = "local", dropbox = null }) {
    const p = { id: uid(), name: String(name || "من").slice(0, 40), kind, dropbox, created: new Date().toISOString() };
    await this.put("profiles", p);
    return p;
  },
  // ───── books ─────
  async books(profileId) {
    return (await this.byIndex("books", "profileId", profileId)).sort((a, b) => (a.updated < b.updated ? 1 : -1));
  },
  async createBook({ name, mode = "comic", pages = null, activeIndex = 0, preset = null, id = null }) {
    const now = new Date().toISOString(),
      info = MODE_INFO[mode] || MODE_INFO.comic;
    if (!pages) {
      const first = newPage(1);
      applyModeToPage(first, mode, preset || info.preset);
      pages = [first];
    }
    const book = {
      id: id || uid(),
      profileId: state.profile.id,
      name: String(name || "کتاب بی‌نام").slice(0, 60),
      mode: MODE_KEYS.includes(mode) ? mode : "comic",
      created: now,
      updated: now,
      pages: pages.length,
      frames: pages.reduce((n, p) => n + p.panels.length, 0),
      thumb: "",
      trashed: null,
      settings: defaultBookSettings(mode),
      sync: { rev: null, remoteUpdated: null, lastSync: null, dirty: true }
    };
    await this.writeDoc(book, pages, activeIndex);
    return book;
  },
  async writeDoc(book, pages, activeIndex) {
    for (const im of imagesOf(pages)) {
      if (!im.assetId) im.assetId = hashString(im.dataUrl);
      const key = `${book.id}|${im.assetId}`;
      if (this.saved.has(key)) continue;
      await this.put("assets", im.dataUrl, key);
      this.saved.add(key);
    }
    await this.run(["docs", "books"], "readwrite", t => {
      t.objectStore("docs").put({ format: FORMAT_VERSION, appVersion: APP_VERSION, activeIndex, pages: stripImages(pages) }, book.id);
      t.objectStore("books").put(book);
    });
  },
  // Loads a book with every picture put back. Missing pictures are reported, never silently invented.
  async readDoc(bookId) {
    const doc = await this.get("docs", bookId);
    if (!doc) return null;
    let missing = 0;
    for (const im of rawImagesOf(doc.pages)) {
      if (typeof im.assetId !== "string") continue;
      const url = await this.get("assets", `${bookId}|${im.assetId}`);
      if (url) {
        im.dataUrl = url;
        this.saved.add(`${bookId}|${im.assetId}`);
      } else missing++;
    }
    const rep = newRep(doc),
      pages = doc.pages.map(x => cleanPage(x, rep));
    rep.missing = missing;
    return { pages: pages.length ? pages : [newPage(1)], activeIndex: Math.round(num(doc.activeIndex, 0, 0, Math.max(0, pages.length - 1))), rep };
  },
  // ───── versions ─────
  async snapshot(book, label = "خودکار") {
    const doc = await this.get("docs", book.id);
    if (!doc) return;
    await this.put("versions", { bookId: book.id, at: new Date().toISOString(), label, doc });
    const list = (await this.byIndex("versions", "bookId", book.id)).sort((a, b) => (a.at < b.at ? -1 : 1));
    for (const v of list.slice(0, Math.max(0, list.length - 40))) await this.del("versions", v.id);
    book.lastVersion = new Date().toISOString();
  },
  async versions(bookId) {
    return (await this.byIndex("versions", "bookId", bookId)).sort((a, b) => (a.at < b.at ? 1 : -1));
  },
  // Removes pictures no longer used by the book or by any of its versions.
  async prune(bookId) {
    // pictures saved while pruning runs (a new image added meanwhile) are never touched
    const known = new Set(this.saved),
      used = new Set(),
      doc = await this.get("docs", bookId);
    for (const im of rawImagesOf(doc?.pages)) used.add(im.assetId);
    for (const v of await this.versions(bookId)) for (const im of rawImagesOf(v.doc?.pages)) used.add(im.assetId);
    const keys = await this.run("assets", "readonly", t => t.objectStore("assets").getAllKeys(IDBKeyRange.bound(`${bookId}|`, `${bookId}|￿`)));
    for (const k of keys || [])
      if (!used.has(k.slice(bookId.length + 1)) && (known.has(k) || !this.saved.has(k))) {
        await this.del("assets", k);
        this.saved.delete(k);
      }
  },
  async deleteForever(bookId) {
    for (const v of await this.versions(bookId)) await this.del("versions", v.id);
    const keys = await this.run("assets", "readonly", t => t.objectStore("assets").getAllKeys(IDBKeyRange.bound(`${bookId}|`, `${bookId}|￿`)));
    for (const k of keys || []) await this.del("assets", k);
    await this.del("docs", bookId);
    await this.del("books", bookId);
  }
};
function defaultBookSettings(mode) {
  const screen = mode !== "comic";
  return { showNumbers: mode === "comic", exportNumbers: "ask", exportSize: screen ? "web" : "print", pdfMode: "jpeg" };
}
function applyModeToPage(p, mode, preset) {
  p.preset = PAGE_PRESETS[preset] ? preset : (MODE_INFO[mode] || MODE_INFO.comic).preset;
  if (mode === "collage") {
    p.magnet = false;
    p.gap = 4;
    p.layoutStyle = "hand";
    p.paper = "#ffffff";
  }
  if (mode === "story" || mode === "carousel") {
    p.paper = "#ffffff";
    p.gap = 2;
  }
}
// ───── autosave of the open book ─────
let autosaveEnabled = false,
  autosaveTimer = 0,
  autosaveBusy = false,
  autosaveAgain = false,
  thumbTimer = 0;
const hasContent = () => state.pages.length > 1 || state.pages.some(p => p.panels.length || p.layers?.length || p.background);
function needsUnloadWarning() {
  return autosaveEnabled && hasContent() && (!Lib.ok || !!autosaveTimer || autosaveBusy || Cloud.pending());
}
function setSaveChip(kind, when) {
  const chip = $("#saveChip");
  if (!chip) return;
  chip.dataset.state = kind;
  const time = new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit" }).format(when || new Date());
  const [text, tip] = {
    saved: [`ذخیره شد، ${time}`, "این کتاب خودکار روی همین دستگاه ذخیره شد."],
    synced: [`در دراپ‌باکس، ${time}`, "این کتاب روی دستگاه و در دراپ‌باکس شما ذخیره است."],
    uploading: ["ارسال به دراپ‌باکس…", "نسخهٔ تازه در حال ارسال به دراپ‌باکس است."],
    offline: ["روی دستگاه ذخیره شد، بعداً ارسال می‌شود", "اتصال به دراپ‌باکس برقرار نیست؛ همه‌چیز روی دستگاه امن است و بعداً ارسال می‌شود."],
    saving: ["در حال ذخیره…", "ذخیرهٔ خودکار در جریان است."],
    error: ["ذخیرهٔ خودکار متوقف شد", "ذخیرهٔ خودکار ناموفق بود؛ از منوی پرونده «ذخیره در فایل» را بزنید."],
    off: ["ذخیرهٔ خودکار خاموش", "این مرورگر اجازهٔ ذخیره نمی‌دهد (مثلاً حالت خصوصی)؛ با «ذخیره در فایل» نسخه بگیرید."],
    idle: ["ذخیرهٔ خودکار روشن", "هر تغییر خودکار ذخیره می‌شود."]
  }[kind] || ["", ""];
  chip.textContent = text;
  chip.title = tip;
}
// ───── rescue copy: IndexedDB writes started while the tab closes may be cut off, so the last
// unsaved state is also written synchronously to localStorage and restored on the next open.
const RESCUE_KEY = "comic-rescue";
function rescueWrite() {
  if (!autosaveEnabled || !Lib.ok || !state.book) return;
  const idx = Math.max(0, state.pages.findIndex(p => p.id === state.activePageId));
  if (JSON.stringify(stripImages(state.pages)) + idx === Lib.lastJson) return;
  const id = state.book.id,
    keepNew = (k, v) => (k === "dataUrl" && typeof v === "string" && Lib.saved.has(`${id}|${hashString(v)}`) ? undefined : v),
    pack = replacer => JSON.stringify({ bookId: id, at: new Date().toISOString(), activeIndex: idx, pages: state.pages }, replacer);
  try {
    localStorage.setItem(RESCUE_KEY, pack(keepNew));
  } catch {
    try {
      localStorage.setItem(RESCUE_KEY, pack((k, v) => (k === "dataUrl" ? undefined : v)));
    } catch {}
  }
}
function rescueClear(id) {
  try {
    const r = JSON.parse(localStorage.getItem(RESCUE_KEY) || "null");
    if (r && (!id || r.bookId === id)) localStorage.removeItem(RESCUE_KEY);
  } catch {}
}
async function rescueRead(book) {
  let r = null;
  try {
    r = JSON.parse(localStorage.getItem(RESCUE_KEY) || "null");
  } catch {}
  if (!r || r.bookId !== book.id || !Array.isArray(r.pages) || !(String(r.at) > String(book.updated || ""))) return null;
  for (const im of rawImagesOf(r.pages)) {
    if (typeof im.dataUrl === "string" || typeof im.assetId !== "string") continue;
    const url = await Lib.get("assets", `${book.id}|${im.assetId}`);
    if (url) im.dataUrl = url;
  }
  const rep = newRep({}),
    pages = r.pages.map(x => cleanPage(x, rep));
  if (!pages.length) return null;
  return { pages, activeIndex: Math.round(num(r.activeIndex, 0, 0, pages.length - 1)), rep };
}
function scheduleAutosave() {
  if (!autosaveEnabled || !Lib.ok || !state.book) return;
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    autosaveTimer = 0;
    autosaveNow();
  }, 1000);
}
async function autosaveNow() {
  if (!autosaveEnabled || !Lib.ok || !state.book) return;
  if (autosaveBusy) {
    autosaveAgain = true;
    return;
  }
  autosaveBusy = true;
  const book = state.book;
  try {
    setSaveChip("saving");
    const idx = Math.max(0, state.pages.findIndex(p => p.id === state.activePageId)),
      json = JSON.stringify(stripImages(state.pages)) + idx;
    if (json !== Lib.lastJson) {
      book.name = state.projectName || book.name;
      book.updated = new Date().toISOString();
      book.pages = state.pages.length;
      book.frames = state.pages.reduce((n, p) => n + p.panels.length, 0);
      book.sync = { ...(book.sync || {}), dirty: true };
      await Lib.writeDoc(book, state.pages, idx);
      Lib.lastJson = json;
      rescueClear(book.id);
      // an automatic version every 15 minutes of work, besides the one taken when the book is opened
      if (!book.lastVersion || Date.now() - new Date(book.lastVersion).getTime() > 15 * 60000) await Lib.snapshot(book, "خودکار");
      clearTimeout(thumbTimer);
      thumbTimer = setTimeout(() => updateThumb(book), 4000);
      Cloud.schedulePush(book);
    }
    setSaveChip(Cloud.signedIn() ? (book.sync?.dirty ? "uploading" : "synced") : "saved", new Date());
    checkStorageSoon();
  } catch (e) {
    console.warn(e);
    setSaveChip("error");
    showToast(
      e?.name === "QuotaExceededError"
        ? "فضای ذخیرهٔ مرورگر پر است و ذخیرهٔ خودکار متوقف شد. «ذخیره در فایل» را بزنید و کتاب‌های قدیمی را از سطل بازیافت پاک کنید."
        : "ذخیرهٔ خودکار ممکن نشد. «ذخیره در فایل» را بزنید تا نسخه‌ای در دست داشته باشید.",
      { sticky: true }
    );
  } finally {
    autosaveBusy = false;
    if (autosaveAgain) {
      autosaveAgain = false;
      scheduleAutosave();
    }
  }
}
async function updateThumb(book) {
  try {
    const p = state.pages[0];
    if (!p || state.book?.id !== book.id) return;
    const c = await drawPage(p, 220);
    book.thumb = c.toDataURL("image/jpeg", 0.72);
    c.width = c.height = 0;
    await Lib.put("books", book);
  } catch {}
}
// ───── opening and closing books ─────
let bookLock = null;
async function lockBook(id) {
  if (bookLock?.id === id) return true; // this tab already holds it (re-opening the same book, e.g. to get a newer version)
  if (bookLock) bookLock.release();
  bookLock = null;
  if (!navigator.locks?.request) return true;
  return new Promise(res => {
    navigator.locks
      .request(`comic-book:${id}`, { ifAvailable: true }, lock => {
        if (!lock) return res(false);
        return new Promise(release => {
          bookLock = { id, release };
          res(true);
        });
      })
      .catch(() => res(true));
  });
}
async function openBook(id, { skipLock = false } = {}) {
  await flushSave();
  const book = await Lib.get("books", id);
  if (!book) return showToast("این کتاب پیدا نشد.");
  if (!skipLock && !(await lockBook(id))) {
    const copy = await ask("این کتاب همین حالا در زبانهٔ دیگری باز است. ویرایش هم‌زمان ممکن است تغییری را گم کند. اینجا یک نسخهٔ کپی باز شود؟", {
      ok: "بازکردن کپی",
      title: "کتاب در زبانهٔ دیگر باز است"
    });
    if (copy) {
      const dup = await duplicateBook(id);
      if (dup) return openBook(dup.id);
    }
    return showLibrary();
  }
  if (book.sync?.remoteOnly || book.sync?.remoteNewer) {
    const ok = await Cloud.pullBook(book);
    if (!ok && book.sync?.remoteOnly) return showLibrary();
  }
  let data = await Lib.readDoc(id);
  const rescued = await rescueRead(book).catch(() => null);
  if (rescued) data = rescued;
  if (!data) return showToast("محتوای این کتاب روی این دستگاه نیست.");
  autosaveEnabled = false;
  state.book = book;
  state.pages = data.pages;
  state.activePageId = data.pages[data.activeIndex].id;
  state.selectedPanelId = null;
  state.selectedLayerId = null;
  state.selectedVertex = null;
  state.multi = [];
  state.past = [];
  state.future = [];
  state.preview = null;
  state.projectName = book.name;
  state.showNumbers = book.settings?.showNumbers !== false;
  Lib.lastJson = JSON.stringify(stripImages(state.pages)) + data.activeIndex;
  await Lib.kv(`lastBook:${state.profile.id}`, id);
  syncHistory();
  closeLibrary();
  $("#projectName").value = book.name;
  renderAll();
  fitZoom?.();
  autosaveEnabled = true;
  setSaveChip(Cloud.signedIn() ? (book.sync?.dirty ? "uploading" : "synced") : "idle");
  const bits = loadReport(data.rep);
  if (data.rep.missing) bits.push(`${fa(data.rep.missing)} تصویر روی این دستگاه پیدا نشد`);
  showToast(bits.length ? `کتاب «${book.name}» باز شد. ${bits.join("؛ ")}.` : `کتاب «${book.name}» باز شد.`);
  if (rescued) {
    Lib.lastJson = "";
    await autosaveNow();
    showToast(`کتاب «${book.name}» باز شد. آخرین تغییرهای پیش از بستن صفحه هم برگردانده شد.`);
  }
  // a restore point every time a book is opened (at most one per half hour), and tidy unused pictures
  if (!book.lastVersion || Date.now() - new Date(book.lastVersion).getTime() > 30 * 60000) Lib.snapshot(book, "هنگام بازکردن").then(() => Lib.put("books", book)).catch(() => {});
  Lib.prune(id).catch(() => {});
}
async function flushSave() {
  flushPending();
  if (autosaveTimer) {
    clearTimeout(autosaveTimer);
    autosaveTimer = 0;
    await autosaveNow();
  }
  while (autosaveBusy) await new Promise(r => setTimeout(r, 50));
}
async function duplicateBook(id) {
  const src = await Lib.get("books", id),
    data = await Lib.readDoc(id);
  if (!src || !data) return null;
  return Lib.createBook({ name: `${src.name} (کپی)`.slice(0, 60), mode: src.mode, pages: data.pages, activeIndex: data.activeIndex });
}
// v26 kept a single project in the database "comic-page-studio". It is imported once as a book and the old
// database is left untouched, so nothing from before can be lost.
async function migrateV26() {
  if (await Lib.kv("migratedV26")) return null;
  const old = await new Promise(res => {
    try {
      const r = indexedDB.open("comic-page-studio", 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore("meta");
        r.result.createObjectStore("assets");
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch {
      res(null);
    }
  });
  if (!old) return null;
  const get = (store, key) =>
    new Promise(res => {
      try {
        const q = old.transaction(store).objectStore(store).get(key);
        q.onsuccess = () => res(q.result);
        q.onerror = () => res(null);
      } catch {
        res(null);
      }
    });
  const meta = await get("meta", "project");
  let book = null;
  if (meta && Array.isArray(meta.pages) && meta.pages.some(p => p?.panels?.length)) {
    for (const im of rawImagesOf(meta.pages)) {
      const url = typeof im.assetId === "string" ? await get("assets", im.assetId) : null;
      if (url) im.dataUrl = url;
    }
    const rep = newRep(meta),
      pages = meta.pages.map(x => cleanPage(x, rep));
    book = await Lib.createBook({ name: "کار پیشین (از نسخهٔ ۲۶)", mode: "comic", pages, activeIndex: Math.round(num(meta.activeIndex, 0, 0, pages.length - 1)) });
    await Lib.snapshot(book, "انتقال از نسخهٔ ۲۶");
    await Lib.put("books", book);
  }
  old.close();
  await Lib.kv("migratedV26", new Date().toISOString());
  return book;
}
