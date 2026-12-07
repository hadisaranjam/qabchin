// همگام‌سازی با دراپ‌باکس: ورود با حساب دراپ‌باکس، هر کتاب یک پوشه، نسخهٔ روزانه، بدون گم‌شدن در تعارض
// Sign-in uses OAuth 2 PKCE with the "code" shown by Dropbox (works from a file on disk and from any website,
// no secret and no redirect address needed). Only the App key is required. Files live in the app's own folder:
//   /books/<bookId>/book.json · meta.json · assets/<assetId>.<ext> · versions/<jalali date>.json
// The local copy is always written first; the cloud is a second copy and never the only one.
const DROPBOX_APP_KEY = "";
const DBX_AUTH = "https://www.dropbox.com/oauth2/authorize",
  DBX_TOKEN = "https://api.dropboxapi.com/oauth2/token",
  DBX_API = "https://api.dropboxapi.com/2/",
  DBX_CONTENT = "https://content.dropboxapi.com/2/";
const MIME_EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg" };
const headerJson = o => JSON.stringify(o).replace(/[\u007f-￿]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
const mimeOf = dataUrl => (/^data:([^;,]+)/.exec(dataUrl) || [])[1] || "image/png";
function dataUrlToBlob(url) {
  const [head, b64] = url.split(","),
    bin = atob(b64),
    bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: (/^data:([^;,]+)/.exec(head) || [])[1] || "application/octet-stream" });
}
const blobToDataUrl = blob =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
class CloudError extends Error {
  constructor(kind, msg, status = 0, summary = "") {
    super(msg);
    this.kind = kind;
    this.status = status;
    this.summary = summary;
  }
}
const Cloud = {
  pushTimer: 0,
  pushing: false,
  queue: new Set(),
  online: true,
  appKey() {
    try {
      return (localStorage.getItem("comic-dbx-key") || DROPBOX_APP_KEY || "").trim();
    } catch {
      return DROPBOX_APP_KEY;
    }
  },
  setAppKey(k) {
    try {
      localStorage.setItem("comic-dbx-key", String(k || "").trim());
    } catch {}
  },
  signedIn() {
    return (state.profile?.kind === "dropbox" && !!state.profile.dropbox?.refresh) || GitHubCloud.ready();
  },
  github() {
    return state.profile?.kind === "github";
  },
  // The service name shown to the user for the active account.
  label() {
    return this.github() ? "GitHub" : "دراپ‌باکس";
  },
  pending() {
    return !!this.pushTimer || this.pushing;
  },
  // ───── sign-in ─────
  async authUrl() {
    const key = this.appKey();
    if (!key) throw new CloudError("nokey", "کلید برنامهٔ دراپ‌باکس وارد نشده است.");
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
    let challenge = verifier,
      method = "plain";
    try {
      challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
      method = "S256";
    } catch {}
    sessionStorage.setItem("comic-dbx-verifier", verifier);
    const q = new URLSearchParams({ client_id: key, response_type: "code", code_challenge: challenge, code_challenge_method: method, token_access_type: "offline" });
    return `${DBX_AUTH}?${q}`;
  },
  async finishAuth(code) {
    const verifier = sessionStorage.getItem("comic-dbx-verifier");
    if (!verifier) throw new CloudError("auth", "اول دکمهٔ «اجازه در دراپ‌باکس» را بزنید.");
    const r = await fetch(DBX_TOKEN, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code: code.trim(), grant_type: "authorization_code", code_verifier: verifier, client_id: this.appKey() })
    }).catch(() => null);
    if (!r) throw new CloudError("offline", "اتصال به دراپ‌باکس برقرار نشد.");
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new CloudError("auth", "کد پذیرفته نشد؛ دوباره «اجازه در دراپ‌باکس» را بزنید و کد تازه را بچسبانید.");
    sessionStorage.removeItem("comic-dbx-verifier");
    const tok = { access: j.access_token, exp: Date.now() + (j.expires_in || 14000) * 1000 - 60000, refresh: j.refresh_token || null, accountId: j.account_id };
    const acc = await this.rpc("users/get_current_account", null, tok.access);
    const list = await Lib.profiles();
    let prof = list.find(p => p.kind === "dropbox" && p.dropbox?.accountId === acc.account_id);
    const dbx = { accountId: acc.account_id, email: acc.email || "", refresh: tok.refresh, access: tok.access, exp: tok.exp };
    if (prof) prof.dropbox = dbx;
    else prof = { id: uid(), kind: "dropbox", name: (acc.name?.display_name || "دراپ‌باکس").slice(0, 40), dropbox: dbx, created: new Date().toISOString() };
    await Lib.put("profiles", prof);
    return prof;
  },
  async token() {
    const d = state.profile?.dropbox;
    if (!d) throw new CloudError("auth", "به دراپ‌باکس وصل نیستید.");
    if (d.access && d.exp > Date.now()) return d.access;
    if (!d.refresh) throw new CloudError("auth", "اجازهٔ دراپ‌باکس تمام شده؛ دوباره وارد شوید.");
    const r = await fetch(DBX_TOKEN, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: d.refresh, client_id: this.appKey() })
    }).catch(() => null);
    if (!r) throw new CloudError("offline", "اتصال به دراپ‌باکس برقرار نشد.");
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new CloudError("auth", "اجازهٔ دراپ‌باکس باطل شده؛ دوباره وارد شوید.", r.status);
    d.access = j.access_token;
    d.exp = Date.now() + (j.expires_in || 14000) * 1000 - 60000;
    await Lib.put("profiles", state.profile);
    return d.access;
  },
  async call(url, init, tokenOverride, tries = 0) {
    const tok = tokenOverride || (await this.token());
    const r = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${tok}` } }).catch(() => null);
    if (!r) {
      this.online = false;
      throw new CloudError("offline", "اتصال به دراپ‌باکس برقرار نشد.");
    }
    this.online = true;
    if (r.status === 401 && !tokenOverride && tries < 1) {
      state.profile.dropbox.exp = 0;
      return this.call(url, init, null, tries + 1);
    }
    if ((r.status === 429 || r.status >= 500) && tries < 4) {
      const wait = Number(r.headers.get("Retry-After")) * 1000 || 800 * 2 ** tries;
      await new Promise(res => setTimeout(res, wait));
      return this.call(url, init, tokenOverride, tries + 1);
    }
    if (!r.ok) {
      const text = await r.text().catch(() => ""),
        summary = (() => {
          try {
            return JSON.parse(text).error_summary || text;
          } catch {
            return text;
          }
        })();
      throw new CloudError(r.status === 409 ? "path" : r.status === 401 ? "auth" : r.status === 507 ? "full" : "http", summary || `HTTP ${r.status}`, r.status, summary);
    }
    return r;
  },
  async rpc(route, body, tokenOverride) {
    const init = body === null ? { method: "POST" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
    return (await this.call(DBX_API + route, init, tokenOverride)).json();
  },
  async upload(path, blob, mode = "overwrite") {
    const r = await this.call(DBX_CONTENT + "files/upload", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream", "Dropbox-API-Arg": headerJson({ path, mode, autorename: false, mute: true }) },
      body: blob
    });
    return r.json();
  },
  async download(path) {
    const r = await this.call(DBX_CONTENT + "files/download", { method: "POST", headers: { "Dropbox-API-Arg": headerJson({ path }) } });
    return r.blob();
  },
  async downloadJson(path) {
    return JSON.parse(await (await this.download(path)).text());
  },
  async listAll(path, recursive = false) {
    let res;
    try {
      res = await this.rpc("files/list_folder", { path, recursive, include_deleted: false });
    } catch (e) {
      if (e.kind === "path" && /not_found/.test(e.summary)) return [];
      throw e;
    }
    const out = [...res.entries];
    while (res.has_more) {
      res = await this.rpc("files/list_folder/continue", { cursor: res.cursor });
      out.push(...res.entries);
    }
    return out;
  },
  // ───── books ─────
  schedulePush(book) {
    if (!this.signedIn()) return;
    this.queue.add(book.id);
    clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => {
      this.pushTimer = 0;
      this.flush();
    }, 5000);
  },
  async flush() {
    if (this.pushing || !this.signedIn()) return;
    this.pushing = true;
    let current = null;
    try {
      for (const id of [...this.queue]) {
        current = id;
        this.queue.delete(id);
        const book = state.book?.id === id ? state.book : await Lib.get("books", id);
        if (book && !book.trashed) await this.pushBook(book);
      }
      current = null;
      this.retries = 0;
    } catch (e) {
      this.report(e);
      // nothing is dropped: the book stays queued and is tried again (sooner when the connection comes back)
      if (current) this.queue.add(current);
      this.retries = (this.retries || 0) + 1;
      clearTimeout(this.retryTimer);
      if (e?.kind !== "auth" && e?.kind !== "full") this.retryTimer = setTimeout(() => this.flush(), Math.min(120000, 10000 * 2 ** Math.min(4, this.retries - 1)));
    } finally {
      this.pushing = false;
      if (!current && this.queue.size) this.schedulePush({ id: [...this.queue][0] });
    }
  },
  report(e) {
    console.warn("cloud", e);
    if (this.github()) {
      // GitHub errors already carry a clear Persian message
      setSaveChip("offline");
      if (e?.kind === "offline") return;
      return showToast(`${e?.message || "همگام‌سازی با GitHub کامل نشد."} کار روی همین دستگاه ذخیره است.`, { sticky: e?.kind === "auth" || e?.kind === "full" });
    }
    if (e?.kind === "offline") setSaveChip("offline");
    else if (e?.kind === "auth") {
      setSaveChip("offline");
      showToast("اجازهٔ دراپ‌باکس تمام شده؛ کار روی دستگاه امن است. از کتابخانه دوباره وارد دراپ‌باکس شوید.", { sticky: true });
    } else if (e?.kind === "full") showToast("فضای دراپ‌باکس پر است؛ کار روی دستگاه ذخیره است ولی ارسال نشد.", { sticky: true });
    else {
      setSaveChip("offline");
      showToast("ارسال به دراپ‌باکس ناموفق بود؛ کار روی دستگاه ذخیره است و دوباره تلاش می‌شود.");
    }
  },
  remoteBody(book, doc) {
    const types = {};
    return { types, body: { app: "comic-page-studio", format: FORMAT_VERSION, appVersion: APP_VERSION, id: book.id, name: book.name, mode: book.mode, created: book.created, updated: book.updated, settings: book.settings, activeIndex: doc.activeIndex, pages: doc.pages, assetTypes: types } };
  },
  async pushBook(book) {
    if (this.github()) return GitHubCloud.pushBook(book);
    const doc = await Lib.get("docs", book.id);
    if (!doc) return;
    const base = `/books/${book.id}`,
      startedAt = book.updated,
      { types, body } = this.remoteBody(book, doc),
      uploaded = new Set(book.sync?.uploaded || []);
    if (state.book?.id === book.id) setSaveChip("uploading");
    for (const im of rawImagesOf(doc.pages)) {
      const id = im.assetId;
      if (!id || types[id]) continue;
      const url = await Lib.get("assets", `${book.id}|${id}`);
      if (!url) continue;
      types[id] = mimeOf(url);
      if (uploaded.has(id)) continue;
      await this.upload(`${base}/assets/${id}.${MIME_EXT[types[id]] || "bin"}`, dataUrlToBlob(url));
      uploaded.add(id);
    }
    const json = new Blob([JSON.stringify(body)], { type: "application/json" });
    let meta;
    try {
      meta = await this.upload(`${base}/book.json`, json, book.sync?.rev ? { ".tag": "update", update: book.sync.rev } : "add");
    } catch (e) {
      if (e.kind !== "path" || !/conflict/.test(e.summary)) throw e;
      // someone else (another device) saved this book since our last sync: keep their version as its own book
      await this.keepRemoteCopy(book);
      meta = await this.upload(`${base}/book.json`, json, "overwrite");
    }
    const sync = book.sync || {};
    sync.rev = meta.rev;
    sync.remoteUpdated = body.updated;
    sync.lastSync = new Date().toISOString();
    sync.uploaded = [...uploaded];
    sync.dirty = book.updated !== startedAt;
    sync.remoteOnly = false;
    sync.remoteNewer = false;
    book.sync = sync;
    await this.upload(`${base}/meta.json`, new Blob([JSON.stringify({ id: book.id, name: book.name, mode: book.mode, created: book.created, updated: book.updated, pages: book.pages, frames: book.frames, thumb: book.thumb || "" })]));
    const day = jalaliStamp();
    if (sync.remoteVersionDay !== day) {
      await this.upload(`${base}/versions/${day}.json`, json);
      sync.remoteVersionDay = day;
    }
    await Lib.put("books", book);
    if (state.book?.id === book.id) setSaveChip(sync.dirty ? "uploading" : "synced", new Date());
    if (sync.dirty) this.schedulePush(book);
  },
  async keepRemoteCopy(book) {
    const remote = await this.downloadJson(`/books/${book.id}/book.json`);
    const pages = await this.hydrate(book.id, remote, book.id);
    const rep = newRep(remote),
      clean = pages.map(x => cleanPage(x, rep));
    const copy = await Lib.createBook({ name: `${remote.name || book.name} — نسخهٔ دستگاه دیگر`.slice(0, 60), mode: remote.mode || book.mode, pages: clean, activeIndex: 0 });
    this.schedulePush(copy);
    showToast(`این کتاب هم‌زمان روی دستگاه دیگری هم تغییر کرده بود. هر دو نسخه نگه داشته شد: نسخهٔ دیگر با نام «${copy.name}» در کتابخانه است.`, { sticky: true });
  },
  // Downloads the pictures a remote book needs and puts them into its raw pages (as data URLs).
  async hydrate(remoteId, remote, localId) {
    const pages = remote.pages || [];
    for (const im of rawImagesOf(pages)) {
      const id = im.assetId;
      if (!id) continue;
      let url = await Lib.get("assets", `${localId}|${id}`);
      if (!url) {
        const type = remote.assetTypes?.[id] || "image/png";
        try {
          const blob = await this.download(`/books/${remoteId}/assets/${id}.${MIME_EXT[type] || "bin"}`);
          url = await blobToDataUrl(new Blob([blob], { type }));
        } catch (e) {
          if (e.kind !== "path") throw e;
        }
      }
      if (url) im.dataUrl = url;
    }
    return pages;
  },
  // Brings the Dropbox version of a book onto this device. Local unsent changes are kept as a separate copy.
  async pullBook(book) {
    if (this.github()) return GitHubCloud.pullBook(book);
    try {
      showToast("در حال دریافت کتاب از دراپ‌باکس…", { sticky: true });
      if (book.sync?.dirty && !book.sync?.remoteOnly) {
        const mine = await duplicateBook(book.id);
        if (mine) {
          mine.name = `${book.name} — نسخهٔ این دستگاه`.slice(0, 60);
          await Lib.put("books", mine);
        }
      }
      const remote = await this.downloadJson(`/books/${book.id}/book.json`),
        pages = await this.hydrate(book.id, remote, book.id),
        rep = newRep(remote),
        clean = pages.map(x => cleanPage(x, rep));
      Object.assign(book, {
        name: remote.name || book.name,
        mode: MODE_KEYS.includes(remote.mode) ? remote.mode : book.mode,
        updated: remote.updated || book.updated,
        settings: { ...defaultBookSettings(remote.mode), ...(remote.settings || {}) },
        pages: clean.length,
        frames: clean.reduce((n, p) => n + p.panels.length, 0)
      });
      const meta = await this.rpc("files/get_metadata", { path: `/books/${book.id}/book.json` });
      book.sync = { ...(book.sync || {}), rev: meta.rev, remoteUpdated: remote.updated, dirty: false, remoteOnly: false, remoteNewer: false, lastSync: new Date().toISOString(), uploaded: Object.keys(remote.assetTypes || {}) };
      await Lib.writeDoc(book, clean.length ? clean : [newPage(1)], Math.round(num(remote.activeIndex, 0, 0, Math.max(0, clean.length - 1))));
      showToast("کتاب از دراپ‌باکس رسید.");
      return true;
    } catch (e) {
      this.report(e);
      if (book.sync?.remoteOnly) showToast("این کتاب فقط در دراپ‌باکس است و الان دریافت نشد؛ اتصال را بررسی کنید و دوباره بزنید.", { sticky: true });
      return false;
    }
  },
  // Compares Dropbox with this device: new books appear as "in Dropbox", newer ones are marked for download.
  async refreshLibrary() {
    if (!this.signedIn()) return false;
    if (this.github()) return GitHubCloud.refreshLibrary();
    try {
      const entries = await this.listAll("/books", true),
        local = new Map((await Lib.books(state.profile.id)).map(b => [b.id, b]));
      for (const e of entries) {
        const m = /^\/books\/([^/]+)\/book\.json$/.exec(e.path_lower || "");
        if (!m || e[".tag"] !== "file") continue;
        const id = (e.path_display || "").split("/")[2] || m[1],
          have = local.get(id);
        if (have) {
          if (have.sync?.rev !== e.rev && !have.trashed) {
            have.sync = { ...(have.sync || {}), remoteNewer: true };
            await Lib.put("books", have);
          }
          continue;
        }
        let meta = null;
        try {
          meta = await this.downloadJson(`/books/${id}/meta.json`);
        } catch {}
        await Lib.put("books", {
          id,
          profileId: state.profile.id,
          name: meta?.name || "کتاب دراپ‌باکس",
          mode: MODE_KEYS.includes(meta?.mode) ? meta.mode : "comic",
          created: meta?.created || e.server_modified,
          updated: meta?.updated || e.server_modified,
          pages: meta?.pages || 0,
          frames: meta?.frames || 0,
          thumb: typeof meta?.thumb === "string" && meta.thumb.startsWith("data:image/") ? meta.thumb : "",
          trashed: null,
          settings: defaultBookSettings(meta?.mode),
          sync: { rev: null, remoteOnly: true, dirty: false }
        });
      }
      // local books never sent (e.g. made offline) go up now
      for (const b of local.values()) if (!b.trashed && (b.sync?.dirty || !b.sync?.rev) && !b.sync?.remoteOnly) this.schedulePush(b);
      return true;
    } catch (e) {
      this.report(e);
      return false;
    }
  },
  async trash(book) {
    if (this.github()) return GitHubCloud.trash(book);
    if (!this.signedIn() || (!book.sync?.rev && !book.sync?.remoteOnly)) return;
    try {
      await this.rpc("files/move_v2", { from_path: `/books/${book.id}`, to_path: `/trash/${book.id}-${Date.now()}`, autorename: true });
    } catch (e) {
      if (!(e.kind === "path" && /not_found/.test(e.summary))) this.report(e);
    }
  }
};
