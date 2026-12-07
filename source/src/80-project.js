function fileBase() {
  return state.projectName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}
// Format 10: every image is stored once in `assets` and frames refer to it by assetId.
function saveProject() {
  const idx = Math.max(
      0,
      state.pages.findIndex(p => p.id === state.activePageId)
    ),
    assets = {};
  for (const im of imagesOf(state.pages)) {
    if (!im.assetId) im.assetId = uid();
    assets[im.assetId] = im.dataUrl;
  }
  downloadBlob(
    new Blob(
      [
        JSON.stringify(
          {
            app: "comic-page-studio",
            version: FORMAT_VERSION,
            appVersion: APP_VERSION,
            name: state.projectName,
            mode: state.book?.mode || "comic",
            savedAt: new Date().toISOString(),
            activePage: idx,
            pages: state.pages,
            assets
          },
          (k, v) => (k === "dataUrl" || k === "fitBasePoly" ? undefined : v)
        )
      ],
      { type: "application/json" }
    ),
    `${fileBase() || "comic-project"}-${jalaliStamp()}.json`
  );
  showToast("پروژه ذخیره شد؛ این فایل همهٔ صفحه‌ها و تصویرها را دارد.");
}
function cleanImage(im, rep) {
  if (!im || typeof im !== "object") return null;
  if (typeof im.dataUrl !== "string" || !IMG_PREFIX.test(im.dataUrl)) {
    rep.droppedImages++;
    return null;
  }
  const out = {
    name: String(im.name || "image").slice(0, 120),
    dataUrl: im.dataUrl,
    width: Math.round(num(im.width, 1000, 1, 100000)),
    height: Math.round(num(im.height, 1000, 1, 100000)),
    focusX: num(im.focusX, 50, 0, 100),
    focusY: num(im.focusY, 45, 0, 100),
    panX: num(im.panX, 50, 0, 100),
    panY: num(im.panY, 50, 0, 100),
    panMode: im.panMode === "manual" ? "manual" : "auto",
    zoom: num(im.zoom, 100, 50, 400),
    fit: ["smart", "cover", "stretch", "contain"].includes(im.fit) ? im.fit : "smart",
    flipX: !!im.flipX,
    flipY: !!im.flipY,
    rotation: num(im.rotation, 0, -180, 180),
    assetId: typeof im.assetId === "string" && im.assetId ? im.assetId.slice(0, 64) : uid()
  };
  if (im.lookOverride && typeof im.lookOverride === "object")
    out.lookOverride = normalizeLook(im.lookOverride);
  return out;
}
function cleanPanel(raw, rep) {
  if (!raw || typeof raw !== "object") {
    rep.droppedPanels++;
    return null;
  }
  const pn = newPanel(
    0,
    0,
    num(raw.w, 30, 1, 100),
    num(raw.h, 30, 1, 100),
    ["rect", "diagonal", "cut"].includes(raw.shape) ? raw.shape : "rect"
  );
  pn.x = num(raw.x, 0, 0, 100 - pn.w);
  pn.y = num(raw.y, 0, 0, 100 - pn.h);
  pn.slant = num(raw.slant, 9, 0, 24);
  pn.layer = num(raw.layer, 0, -50, 50);
  pn.locked = !!raw.locked;
  if (Number.isFinite(Number(raw.order)) && raw.order !== null) pn.order = Math.round(num(raw.order, 1, 1, 99));
  if (typeof raw.id === "string" && raw.id) pn.id = raw.id.slice(0, 64);
  if (
    Array.isArray(raw.customPoly) &&
    raw.customPoly.length >= 3 &&
    raw.customPoly.length <= 24 &&
    raw.customPoly.every(
      v => Array.isArray(v) && Number.isFinite(Number(v[0])) && Number.isFinite(Number(v[1]))
    )
  )
    pn.customPoly = raw.customPoly.map(v => [clamp(Number(v[0]), 0, 1), clamp(Number(v[1]), 0, 1)]);
  if (!polygonIsValid(globalPolygon(pn))) {
    if (pn.customPoly) {
      pn.customPoly = null;
      rep.resetShapes++;
    }
    if (!polygonIsValid(globalPolygon(pn))) {
      rep.droppedPanels++;
      return null;
    }
  }
  pn.image = cleanImage(raw.image, rep);
  // v28 floating frame; `undefined` (older files) is decided by cleanPage from the overlap
  if (typeof raw.float === "boolean") pn.float = raw.float;
  else delete pn.float;
  if (raw.floatBorder !== null && raw.floatBorder !== undefined && Number.isFinite(Number(raw.floatBorder))) pn.floatBorder = num(raw.floatBorder, 3, 0, 24);
  if (HEX.test(raw.floatBorderColor || "")) pn.floatBorderColor = raw.floatBorderColor;
  if (HEX.test(raw.fill || "")) pn.fill = raw.fill;
  if (raw.floatShadow !== null && raw.floatShadow !== undefined && Number.isFinite(Number(raw.floatShadow))) pn.floatShadow = num(raw.floatShadow, 30, 0, 100);
  if (raw.hidden === true) pn.hidden = true;
  if (raw.unnumbered === true && raw.float === true) pn.unnumbered = true;
  if (typeof raw.name === "string" && raw.name.trim()) pn.name = raw.name.trim().slice(0, 60);
  if (Number.isFinite(Number(raw.opacity)) && raw.opacity !== null && Number(raw.opacity) < 100) pn.opacity = num(raw.opacity, 100, 5, 100);
  if (pn.image && raw.image?.place && typeof raw.image.place === "object") {
    const q = raw.image.place;
    pn.image.place = { cx: num(q.cx, 0.5, -5, 6), cy: num(q.cy, 0.5, -5, 6), w: num(q.w, 1, 0.01, 50), h: num(q.h, 1, 0.01, 50) };
  }
  return pn;
}
function cleanPage(old, rep) {
  const src = old && typeof old === "object" ? old : {},
    p = newPage(1),
    styleMap = {
      clean: "simpleWhite",
      bold: "simpleBlack",
      hatch: "proHatch",
      diagonal: "inkCut",
      pencil: "inkCut",
      paperTear: "inkCut",
      speedHatch: "proHatch",
      graphite: "inkCut",
      lightning: "inkCut",
      broken: "inkCut"
    };
  p.id = typeof src.id === "string" && src.id ? src.id.slice(0, 64) : uid();
  p.preset = PAGE_PRESETS[src.preset] ? src.preset : "vaziri";
  p.paper = HEX.test(src.paper) ? src.paper : p.paper;
  p.gap = num(src.gap, 3, 0, 24);
  const style = styleMap[src.gutterStyle] || src.gutterStyle;
  p.gutterStyle = GUTTER_STYLES.includes(style) ? style : "simpleWhite";
  p.gutterColor = HEX.test(src.gutterColor) ? src.gutterColor : "#ffffff";
  p.gutterAccent = HEX.test(src.gutterAccent) ? src.gutterAccent : "#0e1723";
  p.gutterDetail = num(src.gutterDetail, 50, 0, 100);
  p.look = normalizeLook(src.look);
  p.lastTemplate = TEMPLATE_KEYS.includes(src.lastTemplate) ? src.lastTemplate : "grid";
  p.targetCount = Math.round(num(src.targetCount, 3, 1, MAX_PANELS));
  p.magnet = src.magnet !== false;
  p.layoutStyle = src.layoutStyle === "hand" ? "hand" : "regular";
  p.layoutSeed = Math.round(num(src.layoutSeed, 1, 1, 1e9));
  p.templateSig = typeof src.templateSig === "string" ? src.templateSig.slice(0, 8000) : "";
  p.pageBorder = num(src.pageBorder, 0, 0, 24);
  let list = Array.isArray(src.panels) ? src.panels : null;
  if (!list) {
    const images = (Array.isArray(src.images) ? src.images : [])
      .map(x => cleanImage(x, rep))
      .filter(Boolean);
    list = buildPanels(p, "header", Math.min(MAX_PANELS, Math.max(1, images.length || 3)), images);
  }
  if (list.length > MAX_PANELS) {
    rep.trimmedPanels += list.length - MAX_PANELS;
    list = list.slice(0, MAX_PANELS);
  }
  p.panels = list.map(x => cleanPanel(x, rep)).filter(Boolean);
  markFloating(p);
  // v27 page content: layers, background, sticky notes and dragged frame-number positions
  p.layers = (Array.isArray(src.layers) ? src.layers.slice(0, 200) : []).map(x => cleanLayer(x, rep)).filter(Boolean);
  // v29: a floating picture is a floating frame without a border; old picture layers become exactly that
  p.layers = p.layers.map(l => (l.kind === "image" ? imageLayerToFrame(p, l) : l)).filter(Boolean);
  syncFrameRefs(p);
  p.fonts = cleanFonts(src.fonts);
  p.background = cleanBackground(src.background, rep);
  p.notes = (Array.isArray(src.notes) ? src.notes.slice(0, 200) : [])
    .filter(n => n && typeof n === "object")
    .map(n => ({
      id: typeof n.id === "string" && n.id ? n.id.slice(0, 64) : uid(),
      x: num(n.x, 50, 0, 100),
      y: num(n.y, 50, 0, 100),
      text: String(n.text || "").slice(0, 1000),
      color: HEX.test(n.color) ? n.color : "#ffe58a",
      done: !!n.done,
      at: typeof n.at === "string" ? n.at.slice(0, 40) : ""
    }));
  p.numberSpots = {};
  if (src.numberSpots && typeof src.numberSpots === "object")
    for (const pn of p.panels) {
      const v = src.numberSpots[pn.id];
      if (v && Number.isFinite(Number(v.x)) && Number.isFinite(Number(v.y))) p.numberSpots[pn.id] = { x: num(v.x, 50, 0, 100), y: num(v.y, 50, 0, 100) };
    }
  if (!p.panels.every(q => Number.isFinite(q.order))) p.panels.forEach(q => delete q.order);
  p.boundaries = sharedEdges(p);
  p.isTiled = coverageOkay(p);
  return p;
}
// Files from before v28 have no `float` flag. A frame that lies over frames drawn before it was meant to sit on
// top of them (it could only get there with the magnet off), so it becomes a floating frame.
function markFloating(p) {
  const solid = [];
  for (const q of drawOrder({ ...p, panels: p.panels.map(x => (typeof x.float === "boolean" ? x : { ...x, float: false })) })) {
    const pn = p.panels.find(x => x.id === q.id);
    if (typeof pn.float !== "boolean") {
      const poly = globalPolygon(pn);
      pn.float = solid.some(o => intersectionArea(poly, globalPolygon(o)) > 1);
    }
    if (!pn.float) solid.push(pn);
  }
}
// Clips a polygon (page percent) to the page, Sutherland–Hodgman against the four page edges.
function clipToPage(poly) {
  let out = poly;
  const edges = [
    [v => v[0] >= 0, (a, b) => a[0] / (a[0] - b[0])],
    [v => v[0] <= 100, (a, b) => (a[0] - 100) / (a[0] - b[0])],
    [v => v[1] >= 0, (a, b) => a[1] / (a[1] - b[1])],
    [v => v[1] <= 100, (a, b) => (a[1] - 100) / (a[1] - b[1])]
  ];
  for (const [inside, cut] of edges) {
    const src = out;
    out = [];
    src.forEach((a, i) => {
      const b = src[(i + 1) % src.length],
        ia = inside(a),
        ib = inside(b);
      if (ia) out.push(a);
      if (ia !== ib) {
        const t = cut(a, b);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    });
    if (!out.length) return out;
  }
  return out;
}
// An old picture layer becomes a floating frame in the same spot of the stack, with no border or shadow.
// The frame takes the visible part of the picture (rotated outline, clipped to the page); the picture keeps its
// exact size, place, turn and mirror through image.place, so nothing moves on screen or in print.
function imageLayerToFrame(p, l) {
  if (p.panels.length >= MAX_PANELS) return null;
  const pr = PAGE_PRESETS[p.preset] || PAGE_PRESETS.vaziri,
    W = pr.width,
    H = pr.height,
    cx = l.x + l.w / 2,
    cy = l.y + l.h / 2,
    a = (l.rot * Math.PI) / 180,
    corners = [
      [l.x, l.y],
      [l.x + l.w, l.y],
      [l.x + l.w, l.y + l.h],
      [l.x, l.y + l.h]
    ].map(([x, y]) => {
      const dx = ((x - cx) / 100) * W,
        dy = ((y - cy) / 100) * H;
      return [cx + ((dx * Math.cos(a) - dy * Math.sin(a)) / W) * 100, cy + ((dx * Math.sin(a) + dy * Math.cos(a)) / H) * 100];
    }),
    poly = clipToPage(corners);
  if (poly.length < 3) return null;
  const xs = poly.map(v => v[0]),
    ys = poly.map(v => v[1]),
    bx = Math.min(...xs),
    by = Math.min(...ys),
    bw = Math.max(...xs) - bx,
    bh = Math.max(...ys) - by;
  if (bw < 0.5 || bh < 0.5) return null;
  const pn = newPanel(bx, by, bw, bh, "rect", { ...l.image, fit: "stretch", zoom: 100, panX: 50, panY: 50, panMode: "auto", rotation: l.rot, flipX: !!l.image.flipX, flipY: !!l.image.flipY });
  const exact = !l.rot && Math.abs(bx - l.x) < 1e-6 && Math.abs(by - l.y) < 1e-6 && Math.abs(bw - l.w) < 1e-6 && Math.abs(bh - l.h) < 1e-6;
  if (!exact) {
    pn.customPoly = poly.map(([x, y]) => [clamp((x - bx) / bw, 0, 1), clamp((y - by) / bh, 0, 1)]);
    pn.image.place = { cx: (cx - bx) / bw, cy: (cy - by) / bh, w: l.w / bw, h: l.h / bh };
  }
  pn.float = true;
  pn.floatBorder = 0;
  pn.floatShadow = 0;
  pn.unnumbered = true;
  if (l.opacity < 100) pn.opacity = l.opacity;
  if (l.locked) pn.locked = true;
  if (l.hidden) pn.hidden = true;
  pn.name = l.name;
  p.panels.push(pn);
  return { kind: "frame", id: pn.id, below: !!l.below };
}
function loadReport(rep) {
  const bits = [];
  if (rep.newer) bits.push("فایل از نسخهٔ جدیدتری ساخته شده و بعضی تنظیمات نادیده ماند");
  if (rep.droppedImages) bits.push(`${fa(rep.droppedImages)} تصویر نامعتبر کنار گذاشته شد`);
  if (rep.droppedPanels) bits.push(`${fa(rep.droppedPanels)} قاب نامعتبر حذف شد`);
  if (rep.trimmedPanels) bits.push(`${fa(rep.trimmedPanels)} قاب بیش از سقف فنی ۶۰ تا کنار گذاشته شد`);
  if (rep.resetShapes) bits.push(`شکل ${fa(rep.resetShapes)} قاب نامعتبر به مستطیل برگشت`);
  return bits;
}
function newRep(v) {
  return {
    droppedImages: 0,
    droppedPanels: 0,
    trimmedPanels: 0,
    resetShapes: 0,
    newer: Number(v?.version) > FORMAT_VERSION
  };
}
const MAX_PROJECT_BYTES = 1024 * 1024 * 1024;
// Every failure path leaves the open book untouched and says why.
async function openProject(file) {
  els.projectInput.value = "";
  if (file.size > MAX_PROJECT_BYTES) return showToast("فایل پروژه بیش از ۱ گیگابایت است و باز نشد؛ چیزی تغییر نکرد.");
  let text;
  try {
    text = await file.text();
  } catch {
    return showToast("فایل خوانده نشد؛ دوباره انتخابش کنید. چیزی تغییر نکرد.");
  }
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    return showToast("فایل پروژه معتبر نیست یا آسیب دیده است؛ چیزی تغییر نکرد.");
  }
  if (v?.app !== "comic-page-studio" || !Array.isArray(v.pages))
    return showToast("این فایل پروژهٔ قاب‌چین نیست و معتبر نیست؛ چیزی تغییر نکرد.");
  if (!v.pages.length || v.pages.length > 300)
    return showToast("تعداد صفحه‌های فایل باید بین ۱ تا ۳۰۰ باشد؛ فایل معتبر نیست و چیزی تغییر نکرد.");
  try {
    // format 10 keeps each image once in `assets`
    if (v.assets && typeof v.assets === "object")
      for (const im of rawImagesOf(v.pages))
        if (typeof im.dataUrl !== "string" && typeof im.assetId === "string" && Object.hasOwn(v.assets, im.assetId)) im.dataUrl = v.assets[im.assetId];
    const rep = newRep(v),
      pages = v.pages.map(x => cleanPage(x, rep)),
      at = Math.round(num(v.activePage, 0, 0, pages.length - 1)),
      bits = loadReport(rep);
    // v27: a project file always opens as a new book in the library, so nothing already there is replaced
    if (Lib.ok && state.profile) {
      const name = (typeof v.name === "string" && v.name.trim() ? v.name.trim() : file.name.replace(/\.json$/i, "")).slice(0, 60);
      const book = await Lib.createBook({ name, mode: MODE_KEYS.includes(v.mode) ? v.mode : "comic", pages, activeIndex: at });
      await openBook(book.id);
      showToast(bits.length ? `فایل به‌صورت کتاب تازهٔ «${name}» به کتابخانه آمد. ${bits.join("؛ ")}.` : `فایل به‌صورت کتاب تازهٔ «${name}» به کتابخانه آمد.`);
      return;
    }
    if (hasContent() && !(await ask("کتاب فعلی با این فایل جایگزین شود؟ با «واگرد» برمی‌گردد.", { ok: "بازکردن فایل", title: "بازکردن پروژه" })))
      return;
    remember();
    state.pages = pages;
    state.activePageId = pages[at].id;
    state.selectedPanelId = null;
    state.selectedVertex = null;
    state.projectName = typeof v.name === "string" ? v.name.slice(0, 60) : "";
    renderAll();
    showToast(bits.length ? `پروژه باز شد. ${bits.join("؛ ")}.` : "پروژه باز شد.");
  } catch (e) {
    console.error(e);
    showToast("فایل پروژه معتبر نیست یا آسیب دیده است؛ چیزی تغییر نکرد.");
  }
}
function ask(message, { ok = "تأیید", cancel = "انصراف", danger = false, title = "" } = {}) {
  return new Promise(res => {
    const d = $("#confirmDialog");
    if (!d?.showModal) {
      res(window.confirm(message));
      return;
    }
    const okb = $("#confirmOk"),
      cb = $("#confirmCancel");
    $("#confirmMessage").textContent = message;
    const head = $("#confirmTitle");
    if (head) {
      head.textContent = title || (danger ? "حذف شود؟" : "تأیید کنید");
    }
    okb.textContent = ok;
    cb.textContent = cancel;
    okb.classList.toggle("danger", danger);
    const done = v => {
      okb.onclick = cb.onclick = d.oncancel = null;
      d.close();
      res(v);
    };
    okb.onclick = () => done(true);
    cb.onclick = () => done(false);
    d.oncancel = e => {
      e.preventDefault();
      done(false);
    };
    d.showModal();
    cb.focus();
  });
}
let toastTimer;
// Messages appear in the stage bar. Long ones stay longer; `undo` adds an undo button; `sticky` keeps the
// message until the next one.
function showToast(msg, opts = {}) {
  const o = opts === true ? { sticky: true } : opts;
  if (toastNote) {
    msg += " " + toastNote;
    toastNote = "";
  }
  clearTimeout(toastTimer);
  const text = $("#toastText"),
    undoBtn = $("#toastUndo");
  if (text) text.textContent = msg;
  else els.toast.textContent = msg;
  if (undoBtn) undoBtn.hidden = !o.undo;
  els.toast.title = msg;
  els.toast.classList.add("show");
  if (!o.sticky) toastTimer = setTimeout(() => els.toast.classList.remove("show"), clamp(2400 + msg.length * 45 + (o.undo ? 2500 : 0), 3200, 9000));
}
