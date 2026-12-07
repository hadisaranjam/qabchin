// پوستهٔ برنامه: کتابخانه، خوشامد، نوع پروژه، نسخه‌ها، دراپ‌باکس، آموزش، بخش‌های جمع‌شونده و شمارهٔ نسخه
const PURPOSE_PRESETS = {
  comic: ["vaziri", "roghi", "rahli", "kheshti", "kheshtiKids", "a4", "comic", "manga", "album", "square", "a4landscape", "bayazi", "jibi", "paltoei"],
  story: ["webtoon"],
  carousel: ["post45", "post11"],
  collage: ["post11", "post45", "webtoon", "wide169", "a4", "a4landscape", "square"]
};
// ───── header, mode features, version ─────
function renderShell() {
  const b = state.book,
    mode = b?.mode || "comic",
    info = MODE_INFO[mode];
  document.body.dataset.bookMode = mode;
  const chip = $("#purposeChip");
  if (chip) {
    chip.textContent = info.short;
    chip.title = `${info.title}: ${info.desc}`;
  }
  const sub = $("#brandSub");
  if (sub) sub.textContent = info.title;
  const p = page(),
    zone = $("#safeZone");
  // story: the top and bottom bands the platform covers with its own UI
  if (zone) zone.hidden = !(p.preset === "webtoon" && (mode === "story" || mode === "carousel"));
  const prev = $("#pagePrevBtn"),
    next = $("#pageNextBtn"),
    i = state.pages.findIndex(x => x.id === state.activePageId);
  if (prev) {
    prev.disabled = i <= 0;
    next.disabled = i >= state.pages.length - 1;
    const unit = mode === "story" ? "استوری" : mode === "carousel" ? "اسلاید" : "صفحه";
    prev.setAttribute("aria-label", `${unit} قبلی`);
    next.setAttribute("aria-label", `${unit} بعدی`);
  }
}
function rememberExportChoice({ size, numbers, lossless, folio, folioStart, bleed, format }) {
  if (!state.book) return;
  state.book.settings = { ...(state.book.settings || {}), exportSize: size, exportNumbers: numbers ? "yes" : "no", pdfMode: lossless ? "lossless" : "jpeg", folio, folioStart, bleed, format };
  Lib.ok && Lib.put("books", state.book).catch(() => {});
}
// Export dialog defaults follow the book; "frame numbers" is asked every time (the select is always shown).
function prepareExportDialog() {
  const s = state.book?.settings || defaultBookSettings(state.book?.mode);
  $("#exportSize").value = s.exportSize || "print";
  $("#exportNumbers").value = s.exportNumbers === "yes" ? "yes" : "no";
  $("#exportPdfMode").value = s.pdfMode === "lossless" ? "lossless" : "jpeg";
  $("#exportFolio").value = ["center", "outer"].includes(s.folio) ? s.folio : "none";
  $("#exportFolioStart").value = fa(Number(s.folioStart) || 1);
  $("#exportBleed").value = ["bleed", "marks"].includes(s.bleed) ? s.bleed : "none";
  $("#exportFormat").value = s.format === "jpg" ? "jpg" : "png";
  const n = state.pages.length,
    cur = state.pages.findIndex(x => x.id === state.activePageId) + 1;
  $("#exportFrom").value = fa(cur || 1);
  $("#exportTo").value = fa(n);
  syncExportFields();
  const anyFrames = state.pages.some(p => p.panels.length);
  $("#exportNumbers").closest(".field").hidden = !anyFrames;
  $("#exportNumbers").classList.toggle("needs-answer", s.exportNumbers === "ask" && anyFrames);
}
// ───── collapsible sections: every panel in the side column folds the same way, and remembers it ─────
function makeCollapsible() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem("comic-folds") || "{}");
  } catch {}
  $$(".inspector section.panel").forEach((sec, i) => {
    const title = sec.querySelector(":scope > .panel-title, :scope > .panel-head > .panel-title");
    if (!title || sec.dataset.fold) return;
    const tab = sec.closest("[data-tab-panel]")?.dataset.tabPanel || "x",
      key = `${tab}:${title.textContent.trim().slice(0, 24) || i}`;
    sec.dataset.fold = key;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "fold-toggle";
    btn.setAttribute("aria-label", `جمع یا بازکردن بخش «${title.textContent.trim()}»`);
    const set = closed => {
      sec.classList.toggle("collapsed", closed);
      btn.setAttribute("aria-expanded", String(!closed));
    };
    set(!!saved[key]);
    btn.addEventListener("click", () => {
      const closed = !sec.classList.contains("collapsed");
      set(closed);
      saved[key] = closed;
      try {
        localStorage.setItem("comic-folds", JSON.stringify(saved));
      } catch {}
    });
    (title.parentElement.classList.contains("panel-head") ? title.parentElement : title).append(btn);
    title.style.cursor = "pointer";
    title.addEventListener("click", e => {
      if (e.target === title) btn.click();
    });
  });
}
// ───── library ─────
function closeLibrary() {
  const d = $("#libraryDialog");
  if (d?.open) d.close();
}
async function showLibrary() {
  await flushSave();
  const d = $("#libraryDialog");
  if (!d.open) d.showModal();
  await renderLibrary();
  if (Cloud.signedIn()) {
    $("#libraryStatus").textContent = `در حال مقایسه با ${Cloud.label()}…`;
    const ok = await Cloud.refreshLibrary();
    $("#libraryStatus").textContent = ok ? "" : `${Cloud.label()} در دسترس نیست؛ کتاب‌های این دستگاه نمایش داده شده‌اند.`;
    await renderLibrary();
  } else if (Cloud.github()) $("#libraryStatus").textContent = "اتصال GitHub در این بار اجرا باز نشده؛ کتاب‌ها روی همین دستگاه محفوظ‌اند. برای همگام‌سازی، روی نام حساب بزنید و «بازکردن اتصال GitHub» را انتخاب کنید.";
}
const syncLabel = b =>
  b.sync?.remoteOnly
    ? ["cloud", `فقط در ${Cloud.label()}`]
    : b.sync?.remoteNewer
      ? ["newer", `نسخهٔ تازه‌تر در ${Cloud.label()}`]
      : !Cloud.signedIn()
        ? ["local", "روی این دستگاه"]
        : b.sync?.dirty || !b.sync?.rev
          ? ["pending", "در صف ارسال"]
          : ["synced", `همگام با ${Cloud.label()}`];
function bookCard(b, trash = false) {
  const card = document.createElement("article");
  card.className = `book-card${state.book?.id === b.id ? " current" : ""}`;
  card.dataset.bookId = b.id;
  const open = document.createElement("button");
  open.type = "button";
  open.className = "book-open";
  open.setAttribute("aria-label", `بازکردن ${b.name}`);
  const cover = document.createElement("span");
  cover.className = `book-cover ${b.mode}`;
  if (b.thumb) cover.style.backgroundImage = `url("${b.thumb}")`;
  else cover.innerHTML = ICONS.book;
  const title = document.createElement("b");
  title.textContent = b.name;
  const meta = document.createElement("small");
  meta.textContent = `${MODE_INFO[b.mode]?.short || "کمیک"}، ${fa(b.pages || 0)} صفحه${b.updated ? "، " + jalaliDateTime(b.updated) : ""}`;
  const [kind, label] = syncLabel(b),
    badge = document.createElement("span");
  badge.className = `sync-badge ${kind}`;
  badge.textContent = label;
  open.append(cover, title, meta, badge);
  if (!trash) open.addEventListener("click", () => openBook(b.id));
  card.append(open);
  const actions = document.createElement("div");
  actions.className = "book-actions";
  const act = (text, fn, cls = "") => {
    const x = document.createElement("button");
    x.type = "button";
    x.className = `btn btn-quiet sm ${cls}`;
    x.textContent = text;
    x.addEventListener("click", fn);
    actions.append(x);
  };
  if (trash) {
    act("بازگرداندن", async () => {
      b.trashed = null;
      b.sync = { ...(b.sync || {}), dirty: true, rev: null, uploaded: [] };
      await Lib.put("books", b);
      Cloud.schedulePush(b);
      renderLibrary();
    });
    act(
      "حذف همیشگی",
      async () => {
        if (!(await ask(`«${b.name}» و همهٔ نسخه‌هایش از این دستگاه برای همیشه پاک شود؟ (نسخهٔ دراپ‌باکس در پوشهٔ trash دراپ‌باکس می‌ماند.)`, { ok: "حذف همیشگی", danger: true, title: "حذف همیشگی" }))) return;
        await Lib.deleteForever(b.id);
        renderLibrary();
      },
      "danger"
    );
  } else {
    act("تغییر نام", async () => {
      const v = prompt("نام تازهٔ کتاب", b.name);
      if (!v || !v.trim()) return;
      b.name = v.trim().slice(0, 60);
      b.updated = new Date().toISOString();
      b.sync = { ...(b.sync || {}), dirty: true };
      if (state.book?.id === b.id) {
        state.book.name = b.name;
        state.projectName = b.name;
        $("#projectName").value = b.name;
      }
      await Lib.put("books", b);
      Cloud.schedulePush(b);
      renderLibrary();
    });
    act("تکثیر", async () => {
      if (b.sync?.remoteOnly) return showToast("اول کتاب را باز کنید تا از دراپ‌باکس بیاید.");
      const c = await duplicateBook(b.id);
      if (c) Cloud.schedulePush(c);
      renderLibrary();
    });
    act("نسخه‌ها", () => showVersions(b));
    act(
      "به سطل بازیافت",
      async () => {
        if (state.book?.id === b.id) return showToast("کتاب باز را نمی‌توان به سطل برد؛ اول کتاب دیگری باز کنید.");
        b.trashed = new Date().toISOString();
        await Lib.put("books", b);
        Cloud.trash(b);
        renderLibrary();
        showToast(`«${b.name}» به سطل بازیافت رفت؛ از همان‌جا برمی‌گردد.`);
      },
      "danger"
    );
  }
  card.append(actions);
  return card;
}
async function renderLibrary() {
  const prof = state.profile;
  if (!prof) return;
  $("#accountName").textContent = prof.name;
  $("#accountKind").textContent =
    prof.kind === "dropbox" ? `دراپ‌باکس${prof.dropbox?.email ? " · " + prof.dropbox.email : ""}` : prof.kind === "github" ? `GitHub · ${GitHubCloud.ready() ? "متصل" : "اتصال بسته"}` : "روی همین دستگاه";
  $("#libSyncBtn").textContent = `همگام‌سازی با ${Cloud.label()}`;
  $("#accountAvatar").textContent = prof.name.trim().charAt(0) || "؟";
  $("#libSyncBtn").hidden = !Cloud.signedIn();
  const all = await Lib.books(prof.id),
    q = ($("#libSearch").value || "").trim(),
    live = all.filter(b => !b.trashed && (!q || b.name.includes(q))),
    trash = all.filter(b => b.trashed);
  $("#librarySub").textContent = `${fa(live.length)} کتاب در حساب «${prof.name}»`;
  const grid = $("#bookGrid");
  grid.replaceChildren(...live.map(b => bookCard(b)));
  if (!live.length) {
    const empty = document.createElement("p");
    empty.className = "library-empty";
    empty.textContent = q ? "کتابی با این نام نیست." : "هنوز کتابی ندارید؛ «کتاب تازه» را بزنید.";
    grid.append(empty);
  }
  $("#trashGrid").replaceChildren(...trash.map(b => bookCard(b, true)));
  $("#trashCount").textContent = trash.length ? fa(trash.length) : "خالی";
  $("#trashFold").hidden = !trash.length;
  renderStorageInfo();
}
async function renderAccountMenu() {
  const menu = $("#accountMenu");
  menu.replaceChildren();
  for (const p of await Lib.profiles()) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `menu-item${p.id === state.profile?.id ? " on" : ""}`;
    b.textContent = `${p.name} — ${p.kind === "dropbox" ? "دراپ‌باکس" : p.kind === "github" ? "GitHub" : "این دستگاه"}`;
    b.addEventListener("click", () => switchProfile(p.id));
    menu.append(b);
  }
  const add = (text, fn) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "menu-item action";
    b.textContent = text;
    b.addEventListener("click", fn);
    menu.append(b);
  };
  if (!Cloud.signedIn()) add("ورود با دراپ‌باکس…", () => openDropbox());
  if (GitHubCloud.available()) {
    if (Cloud.github() && !GitHubCloud.ready()) add("بازکردن اتصال GitHub…", () => openGitHub(state.profile));
    else if (Cloud.github()) add("تنظیم کلید GitHub در این دستگاه…", () => openGitHub(state.profile));
    else add("همگام‌سازی با مخزن خصوصی GitHub…", () => openGitHub(null));
  }
  add("حساب تازه روی این دستگاه…", async () => {
    const name = prompt("نام حساب تازه");
    if (!name || !name.trim()) return;
    const p = await Lib.createProfile({ name: name.trim() });
    switchProfile(p.id);
  });
  if (state.profile?.kind === "dropbox")
    add("خروج از دراپ‌باکس در این دستگاه", async () => {
      if (!(await ask("اجازهٔ دراپ‌باکس از این دستگاه پاک می‌شود. کتاب‌ها روی دستگاه و در دراپ‌باکس می‌مانند. ادامه؟", { ok: "خروج", title: "خروج از دراپ‌باکس" }))) return;
      state.profile.dropbox = { ...state.profile.dropbox, refresh: null, access: null, exp: 0 };
      await Lib.put("profiles", state.profile);
      renderLibrary();
    });
}
async function switchProfile(id) {
  $("#accountMenu").hidden = true;
  if (id === state.profile?.id) return;
  await flushSave();
  const p = await Lib.get("profiles", id);
  if (!p) return;
  state.profile = p;
  await Lib.kv("activeProfile", id);
  state.book = null;
  if (bookLock) bookLock.release();
  bookLock = null;
  await renderLibrary();
  showLibrary();
}
// ───── new book: "what is it for?" ─────
let chosenPurpose = "comic";
function openNewBookDialog() {
  const d = $("#newBookDialog");
  chosenPurpose = "comic";
  $("#newBookName").value = "";
  pickPurpose("comic");
  d.showModal();
}
function pickPurpose(mode) {
  chosenPurpose = mode;
  $$(".purpose[data-purpose]").forEach(b => {
    b.classList.toggle("on", b.dataset.purpose === mode);
    b.setAttribute("aria-checked", String(b.dataset.purpose === mode));
  });
  const sel = $("#newBookPreset");
  sel.replaceChildren(
    ...PURPOSE_PRESETS[mode].map(k => {
      const o = document.createElement("option");
      o.value = k;
      o.textContent = PAGE_PRESETS[k].title;
      return o;
    })
  );
}
async function createBookFromDialog() {
  const name = $("#newBookName").value.trim() || `${MODE_INFO[chosenPurpose].title} تازه`;
  if (!Lib.ok || !state.profile) {
    $("#newBookDialog").close();
    return newProject();
  }
  await flushSave();
  const book = await Lib.createBook({ name, mode: chosenPurpose, preset: $("#newBookPreset").value });
  $("#newBookDialog").close();
  await openBook(book.id);
  setEditorTab("layout");
  Cloud.schedulePush(book);
}
// ───── versions ─────
async function showVersions(book = state.book) {
  if (!book) return;
  const d = $("#versionsDialog"),
    list = $("#versionList");
  $("#versionsTitle").textContent = `نسخه‌های «${book.name}»`;
  $("#versionNowBtn").hidden = state.book?.id !== book.id;
  list.replaceChildren();
  const vs = await Lib.versions(book.id);
  if (!vs.length) {
    const li = document.createElement("li");
    li.textContent = "هنوز نسخه‌ای ثبت نشده است.";
    list.append(li);
  }
  for (const v of vs) {
    const li = document.createElement("li"),
      t = document.createElement("span");
    t.innerHTML = `<b></b><small></small>`;
    t.querySelector("b").textContent = jalaliDateTime(v.at);
    t.querySelector("small").textContent = `${v.label}، ${fa(v.doc?.pages?.length || 0)} صفحه`;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-soft sm";
    b.textContent = "بازگرداندن";
    b.addEventListener("click", async () => {
      if (!(await ask("این نسخه جای وضع فعلی کتاب را می‌گیرد. وضع فعلی پیش از آن به‌صورت نسخه ثبت می‌شود. ادامه؟", { ok: "بازگرداندن", title: "بازگرداندن نسخه" }))) return;
      if (state.book?.id === book.id) await flushSave();
      await Lib.snapshot(book, "پیش از بازگرداندن");
      const doc = await Lib.get("docs", book.id);
      await Lib.put("docs", { ...doc, pages: v.doc.pages, activeIndex: v.doc.activeIndex || 0 }, book.id);
      book.updated = new Date().toISOString();
      book.sync = { ...(book.sync || {}), dirty: true };
      await Lib.put("books", book);
      d.close();
      Lib.lastJson = null;
      await openBook(book.id, { skipLock: state.book?.id === book.id });
      Cloud.schedulePush(book);
      showToast(`نسخهٔ ${jalaliDateTime(v.at)} بازگردانده شد.`);
    });
    li.append(t, b);
    list.append(li);
  }
  if (!d.open) d.showModal();
}
// ───── Dropbox sign-in dialog ─────
function openDropbox() {
  $("#accountMenu").hidden = true;
  $("#dbxKey").value = Cloud.appKey();
  $("#dbxCode").value = "";
  $("#dbxStatus").hidden = true;
  $("#dropboxDialog").showModal();
}
function dbxStatus(text, kind = "") {
  const el = $("#dbxStatus");
  el.textContent = text;
  el.dataset.kind = kind;
  el.hidden = !text;
}
// ───── welcome and the short tour ─────
const TOUR = [
  ["کتابخانه", "هر حساب کتاب‌های خودش را دارد. دکمهٔ «کتابخانه» بالای صفحه همهٔ کتاب‌ها، نسخه‌ها و سطل بازیافت را نشان می‌دهد.", "library"],
  ["قاب‌ها", "چیدمان آماده بزنید یا قاب بکشید. هر قاب یا در چیدمان است یا «شناور»: آزاد، روی یا زیر بقیه، با حاشیه و سایهٔ خودش. با Ctrl+C و Ctrl+V قاب را به صفحهٔ دیگر هم می‌برید.", "frames"],
  ["تصویر و سبک", "عکس‌ها را روی قاب رها کنید یا با Ctrl+V بچسبانید. در «رنگ، نور و سبک طراحی» عکس را به سمت کمیک، هافتون یا نقاشی ببرید.", "image"],
  ["لایه و متن", "بالن و متن بگذارید و برای نوشتن، روی خود بالن دوبار بزنید. «هم‌اندازهٔ متن» بالن را اندازهٔ نوشته می‌کند و «متن‌های کتاب» (Ctrl+F) همهٔ دیالوگ‌ها را یک‌جا دارد.", "layers"],
  ["پیش‌نمایش و صفحه‌ها", "با P صفحه را بی‌ابزار و مثل کتاب ببینید؛ G همهٔ صفحه‌ها را کنار هم نشان می‌دهد. با پیکان‌های کنار صفحه یا ← → بین صفحه‌ها بروید.", "notes"],
  ["خروجی", "PNG، JPG یا PDF با ۳۰۰ یا ۶۰۰dpi. برای چاپخانه لبهٔ اضافه، علامت برش و شمارهٔ صفحه را روشن کنید؛ بررسی پیش از خروجی ایرادهای متن را نشان می‌دهد.", "export"]
];
let tourAt = 0;
function showTour(i = 0) {
  tourAt = clamp(i, 0, TOUR.length - 1);
  const [t, text, art] = TOUR[tourAt];
  $("#tourTitle").textContent = `${fa(tourAt + 1)} از ${fa(TOUR.length)}، ${t}`;
  $("#tourText").textContent = text;
  $("#tourArt").dataset.art = art;
  $("#tourDots").replaceChildren(...TOUR.map((_, j) => Object.assign(document.createElement("i"), { className: j === tourAt ? "on" : "" })));
  $("#tourPrev").disabled = tourAt === 0;
  $("#tourNext").textContent = tourAt === TOUR.length - 1 ? "شروع کار" : "بعدی";
  const d = $("#tourDialog");
  if (!d.open) d.showModal();
}
function endTour() {
  $("#tourDialog").close();
  try {
    localStorage.setItem("comic-tour-v27", "1");
  } catch {}
}
function bindShell() {
  makeCollapsible();
  $("#versionChip").textContent = fa(APP_VERSION);
  $("#aboutVersion").textContent = fa(APP_VERSION);
  $("#libraryBtn").addEventListener("click", showLibrary);
  $("#libraryClose").addEventListener("click", () => {
    if (!state.book) return showToast("اول یک کتاب را باز کنید یا بسازید.");
    closeLibrary();
  });
  $("#libraryDialog").addEventListener("cancel", e => {
    if (!state.book) e.preventDefault();
  });
  $("#libNewBtn").addEventListener("click", openNewBookDialog);
  $("#libImportBtn").addEventListener("click", () => els.projectInput.click());
  $("#libSyncBtn").addEventListener("click", async () => {
    $("#libraryStatus").textContent = "در حال همگام‌سازی…";
    const ok = await Cloud.refreshLibrary();
    await Cloud.flush();
    $("#libraryStatus").textContent = ok ? "همگام‌سازی انجام شد." : `${Cloud.label()} در دسترس نیست.`;
    renderLibrary();
  });
  $("#libSearch").addEventListener("input", renderLibrary);
  $("#accountChip").addEventListener("click", async () => {
    const m = $("#accountMenu");
    if (m.hidden) await renderAccountMenu();
    m.hidden = !m.hidden;
  });
  $$(".purpose[data-purpose]").forEach(b => b.addEventListener("click", () => pickPurpose(b.dataset.purpose)));
  $("#newBookCreate").addEventListener("click", createBookFromDialog);
  $("#newBookCancel").addEventListener("click", () => $("#newBookDialog").close());
  $("#versionsBtn").addEventListener("click", () => showVersions());
  $("#versionNowBtn").addEventListener("click", async () => {
    await flushSave();
    await Lib.snapshot(state.book, "دستی");
    await Lib.put("books", state.book);
    showVersions();
    showToast("نسخه ثبت شد.");
  });
  $("#dbxAuthBtn").addEventListener("click", async () => {
    Cloud.setAppKey($("#dbxKey").value);
    try {
      const url = await Cloud.authUrl();
      window.open(url, "_blank", "noopener");
      dbxStatus("در صفحهٔ دراپ‌باکس «Allow» را بزنید و کد را اینجا بچسبانید.");
      $("#dbxCode").focus();
    } catch (e) {
      dbxStatus(e.message, "error");
    }
  });
  $("#dbxConnectBtn").addEventListener("click", async () => {
    Cloud.setAppKey($("#dbxKey").value);
    if (!$("#dbxCode").value.trim()) return dbxStatus("کد اجازه را بچسبانید.", "error");
    dbxStatus("در حال اتصال…", "busy");
    try {
      const prof = await Cloud.finishAuth($("#dbxCode").value);
      $("#dropboxDialog").close();
      $("#welcomeDialog").open && $("#welcomeDialog").close();
      await flushSave();
      state.profile = prof;
      await Lib.kv("activeProfile", prof.id);
      state.book = null;
      showToast(`به دراپ‌باکس «${prof.name}» وصل شدید.`);
      await afterProfileReady();
    } catch (e) {
      dbxStatus(e.message || "اتصال ممکن نشد.", "error");
    }
  });
  $("#welcomeDropbox").addEventListener("click", openDropbox);
  $("#welcomeLocal").addEventListener("click", async () => {
    const name = $("#welcomeName").value.trim() || "من";
    state.profile = await Lib.createProfile({ name });
    await Lib.kv("activeProfile", state.profile.id);
    $("#welcomeDialog").close();
    await afterProfileReady();
  });
  $("#welcomeDialog").addEventListener("cancel", e => e.preventDefault());
  $("#tourBtn").addEventListener("click", () => showTour(0));
  $("#tourNext").addEventListener("click", () => (tourAt >= TOUR.length - 1 ? endTour() : showTour(tourAt + 1)));
  $("#tourPrev").addEventListener("click", () => showTour(tourAt - 1));
  $("#tourSkip").addEventListener("click", endTour);
  $("#exportBtn").addEventListener("click", prepareExportDialog, true);
  $("#exportStepBtn").addEventListener("click", prepareExportDialog, true);
  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o" && Lib.ok && state.profile) {
      e.preventDefault();
      showLibrary();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushSave();
      if (state.book && Cloud.signedIn() && Cloud.queue.size) Cloud.flush();
    }
  });
  window.addEventListener("pagehide", () => {
    rescueWrite();
    flushSave();
  });
  window.addEventListener("online", () => {
    if (state.book) Cloud.schedulePush(state.book);
    else if (Cloud.queue.size) Cloud.flush();
  });
}
// ───── start-up ─────
async function startLibrary() {
  try {
    await Lib.open();
  } catch {
    Lib.ok = false;
  }
  if (!Lib.ok) {
    autosaveEnabled = false;
    setSaveChip("off");
    showToast("این مرورگر اجازهٔ ذخیره نمی‌دهد (مثلاً حالت خصوصی). برای نگه‌داشتن کار «ذخیره در فایل» را بزنید.", { sticky: true });
    return;
  }
  const profiles = await Lib.profiles(),
    activeId = await Lib.kv("activeProfile");
  state.profile = profiles.find(p => p.id === activeId) || profiles[0] || null;
  if (!state.profile) {
    $("#welcomeDialog").showModal();
    $("#welcomeName").focus();
    return;
  }
  await afterProfileReady();
}
async function afterProfileReady() {
  const migrated = await migrateV26().catch(() => null),
    fromWeb27 = await migrateQabchin27().catch(() => 0);
  const books = (await Lib.books(state.profile.id)).filter(b => !b.trashed),
    last = await Lib.kv(`lastBook:${state.profile.id}`),
    target = books.find(b => b.id === last && !b.sync?.remoteOnly) || (books.length === 1 && !books[0].sync?.remoteOnly ? books[0] : null);
  if (target && !migrated && !fromWeb27) await openBook(target.id);
  else await showLibrary();
  if (migrated) showToast("کار قبلی شما از نسخهٔ ۲۶ با نام «کار پیشین (از نسخهٔ ۲۶)» به کتابخانه آمد؛ نسخهٔ قبلی هم دست‌نخورده باقی است.", { sticky: true });
  if (fromWeb27) showToast(`${fa(fromWeb27)} کتاب از قاب‌چین وب نسخهٔ ۲۷ به کتابخانه آمد؛ دادهٔ قبلی هم دست‌نخورده باقی است.`, { sticky: true });
  if (Cloud.github() && !GitHubCloud.ready() && GitHubCloud.available() && state.profile.github?.vault) setTimeout(() => !document.querySelector("dialog[open]:not(#libraryDialog)") && openGitHub(state.profile), 400);
  let seen = false;
  try {
    seen = localStorage.getItem("comic-tour-v27") === "1";
  } catch {}
  if (!seen && !document.documentElement.dataset.noTour) setTimeout(() => !document.querySelector("dialog[open]") && showTour(0), 600);
}
// Fields that only mean something for some choices are hidden or disabled, not left to confuse.
function syncExportFields() {
  const scope = $("#exportScope").value,
    web = $("#exportSize").value === "web",
    pages = pagesForExport(),
    allScreen = pages.every(p => isScreenPreset(p.preset));
  $("#exportRangeRow").hidden = scope !== "range";
  $("#exportBleed").disabled = web || allScreen;
  $("#exportBleed").closest(".field").title = web || allScreen ? "برش اضافه فقط برای خروجی چاپی است." : "";
  $("#exportFolioStart").disabled = $("#exportFolio").value === "none";
}
