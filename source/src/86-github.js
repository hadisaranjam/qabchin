// همگام‌سازی با مخزن خصوصی GitHub: حسابی از نوع «github» کنار حساب‌های دستگاه و دراپ‌باکس.
// Transport and the encrypted key vault are web modules (web/sync.mjs, web/vault.mjs) that the web build loads
// and exposes as window.QabchinGitHub; without them (the single-file copy) this account type is simply not offered.
// Data format (shared with version 27): projects/<id>.json = {schema:1, id, name, updatedAt, revision, doc};
// pictures live once, content-addressed, at assets/<sha256>.<ext>. The key itself is never written in plain text.
const GH_LEGACY_VAULT = "qabchin-sync-vault";
const GitHubCloud = {
  client: null,
  available() {
    return !!window.QabchinGitHub;
  },
  ready() {
    return state.profile?.kind === "github" && !!this.client && this.client.profileId === state.profile.id;
  },
  repo() {
    return state.profile?.github?.repo || window.QabchinGitHub?.DEFAULT_REPO || "hadisaranjam/qabchin-private-data";
  },
  // A key kept by version 27 of the web app can be opened with its old password.
  legacyVault() {
    try {
      const v = JSON.parse(localStorage.getItem(GH_LEGACY_VAULT) || "null");
      return v && v.version === 1 && typeof v.cipher === "string" ? v : null;
    } catch {
      return null;
    }
  },
  error(e) {
    if (e instanceof CloudError) return e;
    const kind = { network: "offline", auth: "auth", privacy: "auth", permission: "auth", size: "full" }[e?.code] || "http";
    if (e?.code === "auth" || e?.code === "permission" || e?.code === "privacy") this.client = null;
    return new CloudError(kind, e?.message || "ارتباط با GitHub برقرار نشد.", 0, e?.message || "");
  },
  // Opens (or creates) the GitHub account for a verified key. Throws with a Persian message on any problem.
  async connect({ token = "", password = "", remember = false, profile = null } = {}) {
    const G = window.QabchinGitHub;
    if (!G) throw new CloudError("http", "همگام‌سازی GitHub فقط در نسخهٔ وب قاب‌چین هست.");
    let creds;
    const vault = profile?.github?.vault || (!profile ? this.legacyVault() : null);
    if (!token && vault) creds = await G.unlockCredential(vault, password);
    else {
      token = String(token || "").trim();
      if (!token.startsWith("github_pat_")) throw new CloudError("auth", "از کلید محدود (fine-grained) با پیشوند github_pat_ استفاده کنید.");
      creds = { token, repo: profile?.github?.repo || G.DEFAULT_REPO };
    }
    const client = new G.GitHubSync({ ...creds, progress: () => {} });
    await client.verify();
    let prof = profile || (await Lib.profiles()).find(p => p.kind === "github" && p.github?.repo === client.repo);
    const kept = token ? (remember ? await G.lockCredential(creds, password) : null) : vault;
    if (prof) prof.github = { ...(prof.github || {}), repo: client.repo, vault: kept };
    else prof = { id: uid(), kind: "github", name: "GitHub", github: { repo: client.repo, vault: kept }, created: new Date().toISOString() };
    await Lib.put("profiles", prof);
    if (vault && !profile) {
      try {
        localStorage.removeItem(GH_LEGACY_VAULT);
      } catch {}
    }
    client.profileId = prof.id;
    this.client = client;
    return prof;
  },
  async forget(profile) {
    if (state.profile?.id === profile.id) this.client = null;
    profile.github = { ...(profile.github || {}), vault: null };
    await Lib.put("profiles", profile);
  },
  // The book as one portable document: pages without pictures plus each picture once, by assetId.
  async documentOf(book) {
    const doc = await Lib.get("docs", book.id);
    if (!doc) return null;
    const pages = JSON.parse(JSON.stringify(doc.pages || [])),
      assets = {};
    for (const p of pages) {
      const keep = async im => {
        if (!im || typeof im.assetId !== "string") return false;
        if (assets[im.assetId]) return true;
        const url = await Lib.get("assets", `${book.id}|${im.assetId}`);
        if (url) assets[im.assetId] = url;
        return !!url;
      };
      // a picture missing on this device is left out of the copy instead of blocking every later sync
      for (const pn of p.panels || []) if (pn.image && !(await keep(pn.image))) delete pn.image;
      for (const l of p.layers || []) if (l.image && !(await keep(l.image))) delete l.image;
      if (p.background && !(await keep(p.background))) delete p.background;
    }
    return { app: "comic-page-studio", version: FORMAT_VERSION, appVersion: APP_VERSION, name: book.name, mode: book.mode, created: book.created, updated: book.updated, settings: book.settings, activeIndex: doc.activeIndex || 0, pages, assets };
  },
  // Pages ready for the library from a downloaded (or imported) document.
  pagesOf(doc) {
    const pages = JSON.parse(JSON.stringify(doc.pages || []));
    for (const im of rawImagesOf(pages)) if (typeof im.dataUrl !== "string" && typeof im.assetId === "string" && typeof doc.assets?.[im.assetId] === "string") im.dataUrl = doc.assets[im.assetId];
    const rep = newRep(doc),
      clean = pages.map(x => cleanPage(x, rep));
    return clean.length ? clean : [newPage(1)];
  },
  async pushBook(book) {
    if (!this.ready()) return;
    const body = await this.documentOf(book);
    if (!body) return;
    const startedAt = book.updated;
    if (state.book?.id === book.id) setSaveChip("uploading");
    let res;
    try {
      try {
        res = await this.client.push({ id: book.id, doc: body, revision: book.updated, remoteSha: book.sync?.sha || null });
      } catch (e) {
        if (e?.code !== "conflict") throw e;
        // another device saved this book since the last sync: its version is kept as a separate book first
        const remote = await this.client.getMeta(book.id);
        if (remote) await this.keepRemoteCopy(book, remote);
        res = await this.client.push({ id: book.id, doc: body, revision: book.updated, remoteSha: remote?.sha || null });
      }
    } catch (e) {
      throw this.error(e);
    }
    book.sync = { ...(book.sync || {}), sha: res.sha, rev: res.sha, remoteUpdated: res.updatedAt, lastSync: new Date().toISOString(), dirty: book.updated !== startedAt, remoteOnly: false, remoteNewer: false };
    await Lib.put("books", book);
    if (state.book?.id === book.id) setSaveChip(book.sync.dirty ? "uploading" : "synced", new Date());
    if (book.sync.dirty) Cloud.schedulePush(book);
  },
  async keepRemoteCopy(book, remote) {
    const doc = await this.client.pull(remote),
      copy = await Lib.createBook({ name: `${remote.name || book.name} — نسخهٔ دستگاه دیگر`.slice(0, 60), mode: MODE_KEYS.includes(doc.mode) ? doc.mode : book.mode, pages: this.pagesOf(doc), activeIndex: 0 });
    Cloud.schedulePush(copy);
    showToast(`این کتاب هم‌زمان روی دستگاه دیگری هم تغییر کرده بود. هر دو نسخه نگه داشته شد: نسخهٔ دیگر با نام «${copy.name}» در کتابخانه است.`, { sticky: true });
  },
  async pullBook(book) {
    try {
      showToast("در حال دریافت کتاب از GitHub…", { sticky: true });
      const meta = await this.client.getMeta(book.id);
      if (!meta) throw new CloudError("path", "این کتاب دیگر در GitHub نیست.");
      if (book.sync?.dirty && !book.sync?.remoteOnly) {
        const mine = await duplicateBook(book.id);
        if (mine) {
          mine.name = `${book.name} — نسخهٔ این دستگاه`.slice(0, 60);
          await Lib.put("books", mine);
        }
      }
      const doc = await this.client.pull(meta),
        pages = this.pagesOf(doc);
      Object.assign(book, {
        name: String(meta.name || doc.name || book.name).slice(0, 60),
        mode: MODE_KEYS.includes(doc.mode) ? doc.mode : book.mode || "comic",
        updated: doc.updated || meta.updatedAt || book.updated,
        settings: { ...defaultBookSettings(doc.mode), ...(doc.settings && typeof doc.settings === "object" ? doc.settings : {}) },
        pages: pages.length,
        frames: pages.reduce((n, p) => n + p.panels.length, 0)
      });
      book.sync = { ...(book.sync || {}), sha: meta.sha, rev: meta.sha, remoteUpdated: meta.updatedAt, dirty: false, remoteOnly: false, remoteNewer: false, lastSync: new Date().toISOString() };
      await Lib.writeDoc(book, pages, Math.round(num(doc.activeIndex ?? doc.activePage, 0, 0, Math.max(0, pages.length - 1))));
      showToast("کتاب از GitHub رسید.");
      return true;
    } catch (e) {
      Cloud.report(this.error(e));
      if (book.sync?.remoteOnly) showToast("این کتاب فقط در GitHub است و الان دریافت نشد؛ اتصال را بررسی کنید و دوباره بزنید.", { sticky: true });
      return false;
    }
  },
  async refreshLibrary() {
    try {
      const entries = await this.client.list(),
        local = new Map((await Lib.books(state.profile.id)).map(b => [b.id, b]));
      for (const e of entries) {
        const have = local.get(e.id);
        if (have) {
          if (have.sync?.sha !== e.sha && !have.trashed && !have.sync?.remoteOnly) {
            have.sync = { ...(have.sync || {}), remoteNewer: true };
            await Lib.put("books", have);
          }
          continue;
        }
        if (await Lib.get("books", e.id)) continue; // the same id belongs to another account on this device
        const pages = Array.isArray(e.doc?.pages) ? e.doc.pages : [];
        await Lib.put("books", {
          id: e.id,
          profileId: state.profile.id,
          name: String(e.name || "کتاب GitHub").slice(0, 60),
          mode: MODE_KEYS.includes(e.doc?.mode) ? e.doc.mode : "comic",
          created: e.doc?.created || e.updatedAt,
          updated: e.updatedAt || e.doc?.updated || new Date().toISOString(),
          pages: pages.length,
          frames: pages.reduce((n, p) => n + (Array.isArray(p?.panels) ? p.panels.length : 0), 0),
          thumb: "",
          trashed: null,
          settings: defaultBookSettings(e.doc?.mode),
          sync: { rev: null, sha: null, remoteOnly: true, dirty: false }
        });
      }
      for (const b of local.values()) if (!b.trashed && (b.sync?.dirty || !b.sync?.sha) && !b.sync?.remoteOnly) Cloud.schedulePush(b);
      return true;
    } catch (e) {
      Cloud.report(this.error(e));
      return false;
    }
  },
  // Removes the book from the repository; Git history keeps every earlier version of it.
  async trash(book) {
    if (!this.ready() || !book.sync?.sha) return;
    try {
      await this.client.remove(book.id, book.sync.sha);
    } catch (e) {
      if (e?.code !== "conflict" && e?.code !== "permission") Cloud.report(this.error(e));
      return;
    }
    book.sync = { ...book.sync, sha: null, rev: null, dirty: true };
    await Lib.put("books", book);
  }
};
// Books kept by version 27 of the web app (database "qabchin-library") move into the active account once.
// The old database is left untouched, so going back is always possible.
async function migrateQabchin27() {
  if (await Lib.kv("migratedQabchin27")) return 0;
  const old = await new Promise(res => {
    try {
      const r = indexedDB.open("qabchin-library");
      // the database never existed: create nothing
      r.onupgradeneeded = () => r.transaction.abort();
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch {
      res(null);
    }
  });
  if (!old) {
    await Lib.kv("migratedQabchin27", new Date().toISOString());
    return 0;
  }
  let records = [];
  try {
    records = await new Promise((res, rej) => {
      const q = old.transaction("books").objectStore("books").getAll();
      q.onsuccess = () => res(q.result || []);
      q.onerror = () => rej(q.error);
    });
  } catch {
    records = [];
  }
  old.close();
  let n = 0;
  for (const r of records) {
    const doc = r?.doc;
    if (!doc || !Array.isArray(doc.pages) || (await Lib.get("books", r.id))) continue;
    if (!doc.name && !doc.pages.some(p => p?.panels?.length)) continue; // an untouched empty book
    const pages = GitHubCloud.pagesOf(doc),
      book = await Lib.createBook({ id: typeof r.id === "string" && /^[a-zA-Z0-9-]{8,80}$/.test(r.id) ? r.id : null, name: doc.name || r.name || "کتاب نسخهٔ ۲۷", mode: "comic", pages, activeIndex: 0 });
    // the GitHub copy of this book (if any) is recognised by its id; the first sync then compares them safely
    book.sync = { rev: null, sha: null, dirty: true };
    await Lib.snapshot(book, "انتقال از قاب‌چین وب ۲۷");
    await Lib.put("books", book);
    n++;
  }
  await Lib.kv("migratedQabchin27", new Date().toISOString());
  return n;
}
// ───── the GitHub dialog ─────
function githubStatus(text, kind = "") {
  const el = $("#githubStatus");
  el.textContent = text;
  el.dataset.kind = kind;
  el.hidden = !text;
}
// profile: the GitHub account to open (null = connect a new one)
let githubTarget = null;
function openGitHub(profile = null) {
  $("#accountMenu").hidden = true;
  if (!GitHubCloud.available()) return showToast("همگام‌سازی GitHub فقط در نسخهٔ وب قاب‌چین هست.");
  githubTarget = profile;
  const vault = profile ? profile.github?.vault : GitHubCloud.legacyVault();
  $("#githubRepo").textContent = profile?.github?.repo || GitHubCloud.repo();
  $("#githubNew").hidden = !!vault;
  $("#githubToken").value = "";
  $("#githubPass").value = "";
  $("#githubRemember").checked = false;
  $("#githubPassRow").hidden = !vault;
  $("#githubPassLabel").textContent = vault ? "رمز نگه‌داری کلید" : "رمز نگه‌داری کلید (دست‌کم ۸ حرف)";
  $("#githubForgetBtn").hidden = !vault;
  $("#githubConnectBtn").textContent = vault ? "بازکردن اتصال" : "اتصال";
  githubStatus("");
  $("#githubDialog").showModal();
  (vault ? $("#githubPass") : $("#githubToken")).focus();
}
function bindGitHub() {
  const url = new URL("https://github.com/settings/personal-access-tokens/new");
  url.search = new URLSearchParams({ name: "Qabchin personal sync", description: "Private comic projects only — select qabchin-private-data", target_name: "hadisaranjam", expires_in: "90", contents: "write" }).toString();
  $("#githubTokenLink").href = url.href;
  const show = () => ($("#welcomeGitHub").hidden = $("#welcomeGitHubNote").hidden = !GitHubCloud.available());
  show();
  window.addEventListener("qabchin:github", show);
  window.addEventListener("qabchin:toast", e => typeof e.detail === "string" && showToast(e.detail));
  $("#welcomeGitHub").addEventListener("click", () => openGitHub(null));
  $("#githubRemember").addEventListener("change", e => ($("#githubPassRow").hidden = !e.target.checked));
  // Enter in a field connects (the form's first button would otherwise close the dialog)
  for (const id of ["#githubToken", "#githubPass"])
    $(id).addEventListener("keydown", e => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      $("#githubConnectBtn").click();
    });
  $("#githubForgetBtn").addEventListener("click", async () => {
    if (githubTarget) await GitHubCloud.forget(githubTarget);
    else
      try {
        localStorage.removeItem(GH_LEGACY_VAULT);
      } catch {}
    showToast("کلید نگه‌داشته‌شده از این دستگاه پاک شد؛ کتاب‌ها سر جایشان هستند.");
    openGitHub(githubTarget);
  });
  $("#githubConnectBtn").addEventListener("click", async () => {
    const btn = $("#githubConnectBtn"),
      locked = $("#githubNew").hidden,
      remember = $("#githubRemember").checked,
      password = $("#githubPass").value;
    if (!locked && !$("#githubToken").value.trim()) return githubStatus("کلید را وارد کنید.", "error");
    if ((locked || remember) && password.length < 8) return githubStatus("رمز دست‌کم ۸ حرف باشد.", "error");
    btn.disabled = true;
    githubStatus("در حال بررسی کلید و مخزن…", "busy");
    try {
      const prof = await GitHubCloud.connect({ token: locked ? "" : $("#githubToken").value, password, remember, profile: githubTarget });
      $("#githubToken").value = "";
      $("#githubPass").value = "";
      $("#githubDialog").close();
      $("#welcomeDialog").open && $("#welcomeDialog").close();
      if (state.profile?.id !== prof.id) {
        await flushSave();
        state.profile = prof;
        await Lib.kv("activeProfile", prof.id);
        state.book = null;
        if (bookLock) bookLock.release();
        bookLock = null;
        showToast("به مخزن خصوصی GitHub وصل شدید.");
        await afterProfileReady();
      } else {
        state.profile = prof;
        showToast("اتصال GitHub باز شد.");
        if ($("#libraryDialog").open) await showLibrary();
        if (state.book) Cloud.schedulePush(state.book);
      }
    } catch (e) {
      githubStatus(e?.message || "اتصال ممکن نشد.", "error");
    } finally {
      btn.disabled = false;
    }
  });
}
