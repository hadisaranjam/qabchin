// ستون «لایه و متن»: فهرست لایه‌ها مثل فتوشاپ، ویژگی‌های لایهٔ انتخاب‌شده و پس‌زمینه
const KIND_LABEL = { image: "تصویر", balloon: "بالن", text: "متن", frame: "قاب شناور" };
const iconBtn = (icon, label, onClick, extra = "") => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = `icon-btn sm${extra ? " " + extra : ""}`;
  b.innerHTML = icon;
  b.title = label;
  b.setAttribute("aria-label", label);
  b.addEventListener("click", onClick);
  return b;
};
// One row for a floating frame in the stack. It moves with up/down exactly like a balloon or a text.
function frameRow(p, ref, pn) {
  const li = document.createElement("li"),
    sel = pn.id === state.selectedPanelId && !state.selectedLayerId,
    label = frameLabel(p, pn);
  li.className = `layer-row frame-ref${sel ? " selected" : ""}${pn.hidden ? " is-hidden" : ""}`;
  li.dataset.panelId = pn.id;
  const eye = iconBtn(pn.hidden ? ICONS.eyeOff : ICONS.eye, pn.hidden ? `نمایش ${label}` : `پنهان‌کردن ${label}`, () => {
    remember();
    pn.hidden = !pn.hidden;
    if (!pn.hidden) delete pn.hidden;
    renderAll();
  });
  eye.setAttribute("aria-pressed", String(!pn.hidden));
  const name = document.createElement("button");
  name.type = "button";
  name.className = "layer-name";
  const thumb = document.createElement("span");
  thumb.className = "layer-thumb frame";
  if (pn.image) thumb.style.backgroundImage = `url("${pn.image.dataUrl}")`;
  else thumb.innerHTML = ICONS.float;
  const text = document.createElement("span");
  text.textContent = label;
  const kind = document.createElement("small");
  kind.textContent = ref.below ? "قاب شناور، زیر چیدمان" : "قاب شناور";
  name.append(thumb, text, kind);
  name.setAttribute("aria-pressed", String(sel));
  name.addEventListener("click", () => selectFrameInStack(pn.id));
  name.addEventListener("dblclick", () => {
    const v = prompt("نام قاب", label);
    if (v && v.trim()) {
      remember();
      pn.name = v.trim().slice(0, 60);
      renderAll();
    }
  });
  const lock = iconBtn(pn.locked ? ICONS.lock : ICONS.unlock, pn.locked ? "بازکردن قفل قاب" : "قفل قاب", () => togglePanelLock(pn.id), pn.locked ? "on" : "");
  li.append(eye, name, lock, iconBtn(ICONS.up, "یک لایه بالاتر", () => moveLayer(pn.id, 1)), iconBtn(ICONS.down, "یک لایه پایین‌تر", () => moveLayer(pn.id, -1)));
  return li;
}
function selectFrameInStack(id) {
  state.selectedPanelId = id;
  state.selectedLayerId = null;
  state.selectedVertex = null;
  renderAll();
}
// The layout frames sit together in one slot of the stack; each one can be picked or made floating from here.
function layoutBlockRow(p) {
  const li = document.createElement("li"),
    solid = readingOrder(p).filter(q => !isFloat(q));
  li.className = "layer-row layout-block";
  const head = document.createElement("div");
  head.className = "layout-block-head";
  head.innerHTML = `<span class="layer-thumb frames">${ICONS.splitV}</span><span>قاب‌های چیدمان</span><small>${solid.length ? `${fa(solid.length)} قاب، کنار هم` : "بدون قاب"}</small>`;
  li.append(head);
  if (solid.length) {
    const ul = document.createElement("ul");
    ul.className = "layout-block-list";
    for (const pn of solid) {
      const row = document.createElement("li"),
        sel = pn.id === state.selectedPanelId && !state.selectedLayerId,
        n = fa(panelNumber(pn.id, p));
      row.className = `layout-sub${sel ? " selected" : ""}`;
      row.dataset.panelId = pn.id;
      const pick = document.createElement("button");
      pick.type = "button";
      pick.className = "layer-name";
      pick.setAttribute("aria-pressed", String(sel));
      const thumb = document.createElement("span");
      thumb.className = "layer-thumb frame";
      if (pn.image) thumb.style.backgroundImage = `url("${pn.image.dataUrl}")`;
      const t = document.createElement("span");
      t.textContent = `قاب ${n}`;
      pick.append(thumb, t);
      pick.addEventListener("click", () => selectFrameInStack(pn.id));
      row.append(pick, iconBtn(ICONS.float, `شناور کن: قاب ${n} می‌رود بالای فهرست و روی بقیه`, () => {
        state.selectedPanelId = pn.id;
        setFloat(true, pn.id);
      }));
      ul.append(row);
    }
    li.append(ul);
  }
  return li;
}
function layerRow(l, onSelect) {
  const li = document.createElement("li"),
    sel = l.id === state.selectedLayerId;
  li.className = `layer-row${sel ? " selected" : ""}${l.hidden ? " is-hidden" : ""}`;
  li.dataset.layerId = l.id;
  const eye = document.createElement("button");
  eye.type = "button";
  eye.className = "icon-btn sm";
  eye.innerHTML = l.hidden ? ICONS.eyeOff : ICONS.eye;
  eye.setAttribute("aria-label", l.hidden ? `نمایش ${l.name}` : `پنهان‌کردن ${l.name}`);
  eye.setAttribute("aria-pressed", String(!l.hidden));
  eye.addEventListener("click", () => updateLayer(l.id, { hidden: !l.hidden }));
  const name = document.createElement("button");
  name.type = "button";
  name.className = "layer-name";
  const thumb = document.createElement("span");
  thumb.className = `layer-thumb ${l.kind}`;
  if (l.kind === "image") thumb.style.backgroundImage = `url("${l.image.dataUrl}")`;
  else thumb.textContent = l.kind === "text" ? "م" : "";
  const label = document.createElement("span");
  label.textContent = l.kind === "image" ? l.name : (l.text || l.name).split("\n")[0].slice(0, 28) || l.name;
  const kind = document.createElement("small");
  kind.textContent = l.kind === "balloon" ? BALLOON_STYLES[l.style] : KIND_LABEL[l.kind];
  name.append(thumb, label, kind);
  name.setAttribute("aria-pressed", String(sel));
  name.addEventListener("click", onSelect);
  name.addEventListener("dblclick", () => {
    const v = prompt("نام لایه", l.name);
    if (v && v.trim()) updateLayer(l.id, { name: v.trim().slice(0, 60) });
  });
  const lock = document.createElement("button");
  lock.type = "button";
  lock.className = `icon-btn sm${l.locked ? " on" : ""}`;
  lock.innerHTML = l.locked ? ICONS.lock : ICONS.unlock;
  lock.setAttribute("aria-label", l.locked ? "بازکردن قفل لایه" : "قفل لایه");
  lock.addEventListener("click", () => updateLayer(l.id, { locked: !l.locked }));
  const up = document.createElement("button");
  up.type = "button";
  up.className = "icon-btn sm";
  up.innerHTML = ICONS.up;
  up.setAttribute("aria-label", "یک لایه بالاتر");
  up.addEventListener("click", () => moveLayer(l.id, 1));
  const down = document.createElement("button");
  down.type = "button";
  down.className = "icon-btn sm";
  down.innerHTML = ICONS.down;
  down.setAttribute("aria-label", "یک لایه پایین‌تر");
  down.addEventListener("click", () => moveLayer(l.id, -1));
  li.append(eye, name, lock, up, down);
  return li;
}
function renderLayerPanel() {
  const list = $("#layerList");
  if (!list) return;
  const p = page(),
    all = layers(p),
    byId = new Map(p.panels.map(q => [q.id, q])),
    row = l => {
      if (!isFrameRef(l)) return layerRow(l, pick(l));
      const pn = byId.get(l.id);
      return pn ? frameRow(p, l, pn) : null;
    },
    above = all.filter(l => !l.below).reverse(),
    below = all.filter(l => l.below).reverse(),
    pick = l => () => {
      state.selectedLayerId = l.id;
      state.selectedPanelId = null;
      if (state.editorTab !== "layers") setEditorTab("layers");
      renderAll();
    };
  list.replaceChildren(...above.map(row).filter(Boolean), layoutBlockRow(p), ...below.map(row).filter(Boolean));
  if (p.background) {
    const bg = document.createElement("li");
    bg.className = "layer-row fixed";
    bg.innerHTML = `<span class="layer-thumb image"></span><span>پس‌زمینه</span><small>زیر همه</small>`;
    bg.querySelector(".layer-thumb").style.backgroundImage = `url("${p.background.dataUrl}")`;
    list.append(bg);
  }
  renderFrameInLayers(p);
  const count = all.length + solidPanels(p).length;
  $("#layerCountPill").textContent = count ? `${fa(count)} لایه` : "بدون لایه";
  // properties of the selected layer
  const l = selectedLayer(),
    props = $("#layerProps");
  props.hidden = !l;
  if (l) {
    $("#layerPropsName").textContent = l.name;
    $("#layerPropsKind").textContent = l.kind === "balloon" ? `بالن ${BALLOON_STYLES[l.style]}` : KIND_LABEL[l.kind];
    $$("[data-for]", props).forEach(el => {
      const f = el.dataset.for;
      el.hidden = !(f === l.kind || (f === "text" && l.kind !== "image") || (f === "textonly" && l.kind === "text"));
    });
    const ae = document.activeElement;
    if (l.kind !== "image") {
      if (ae !== $("#layerText")) $("#layerText").value = l.text;
      const u = fontUnit(p);
      if (ae !== $("#layerFontSize")) $("#layerFontSize").value = fmtSize(l.fontSize * u.per);
      $("#layerFontUnit").textContent = u.label;
      fillFontSelect(l.font || FONT_DEFAULT);
      $$("[data-layer-weight]").forEach(b => b.classList.toggle("active", Number(b.dataset.layerWeight) === l.weight));
      $("#layerColor").value = l.color;
      const al = TEXT_ALIGNS.includes(l.align) ? l.align : "center";
      $$("[data-text-align]").forEach(b => b.classList.toggle("active", b.dataset.textAlign === al));
      $("#layerLineH").value = Math.round((l.lineH || LINE_GAP) * 100);
      $("#pasteStyleBtn").disabled = !copiedStyle;
      $("#layerLineHValue").textContent = `${fa(Math.round((l.lineH || LINE_GAP) * 100))}٪`;
    }
    if (l.kind === "balloon") {
      $("#layerStyle").value = l.style;
      $("#layerFill").value = l.fill;
      $("#layerStroke").value = l.stroke;
      $("#layerStrokeW").value = l.strokeW;
      $("#layerStrokeWValue").textContent = fa2(l.strokeW);
      $("#layerTailBtn").textContent = l.tail ? "برداشتن دُم بالن" : "افزودن دُم بالن";
      $("#layerTailBtn").disabled = l.style === "caption";
    }
    if (l.kind === "text") {
      $("#layerOutline").value = l.outline;
      $("#layerOutlineW").value = l.outlineW;
      $("#layerOutlineWValue").textContent = fa2(l.outlineW);
    }
    $("#layerOpacity").value = l.opacity;
    $("#layerOpacityValue").textContent = `${fa(l.opacity)}٪`;
    $("#layerRot").value = l.rot;
    $("#layerRotValue").textContent = `${fa(Math.round(l.rot))}°`;
    $("#layerBelowBtn").textContent = l.below ? "بردن روی قاب‌ها" : "بردن زیر قاب‌ها";
  }
  const bgc = !!p.background;
  $("#bgRemoveBtn").hidden = !bgc;
  $("#bgControls").hidden = !bgc;
  $("#bgPickBtn").textContent = bgc ? "تعویض پس‌زمینه" : "انتخاب تصویر پس‌زمینه";
  if (bgc) {
    $("#bgFit").value = p.background.cover === false ? "contain" : "cover";
    $("#bgOpacity").value = p.background.opacity ?? 100;
    $("#bgOpacityValue").textContent = `${fa(p.background.opacity ?? 100)}٪`;
  }
}
// A frame picked in this step shows its stack controls here; the float style controls are the same element as in
// the frames step (moved, not copied), so there is one set of controls for one kind of frame.
function renderFrameInLayers(p) {
  const box = $("#layerFrameProps"),
    pn = state.editorTab === "layers" && !state.selectedLayerId ? panel() : null,
    floatBox = $("#floatBox");
  box.hidden = !pn;
  const home = pn ? $("#layerFrameFloatHost") : $("#floatBoxHome");
  if (floatBox && home && floatBox.parentElement !== home) home.append(floatBox);
  if (!pn) return;
  const fl = isFloat(pn),
    ref = fl ? frameRef(p, pn.id) : null;
  $("#layerFrameName").textContent = frameLabel(p, pn);
  $("#layerFrameKind").textContent = fl ? (ref?.below ? "شناور، زیر قاب‌های چیدمان" : "شناور") : "در چیدمان";
  $("#layerFrameBelowBtn").hidden = !fl;
  $("#layerFrameBelowBtn").textContent = ref?.below ? "بردن روی قاب‌های چیدمان" : "بردن زیر قاب‌های چیدمان";
}
// ───── fonts and sizes in the text panel ─────
const SCREEN_PRESETS = new Set(["webtoon", "post45", "post11", "wide169"]);
// Text size is stored as percent of the page width; people read it in print points (300 dpi pages) or pixels.
function fontUnit(p) {
  const pr = PAGE_PRESETS[p.preset] || PAGE_PRESETS.vaziri,
    screen = SCREEN_PRESETS.has(p.preset);
  return { per: screen ? pr.width / 100 : (pr.width / 100 / 300) * 72, label: screen ? "پیکسل" : "پوینت" };
}
const fmtSize = v => fa(Math.round(v * 10) / 10);
function parseNumber(s) {
  const t = String(s ?? "")
    .replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
    .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/[٫,]/g, ".")
    .trim();
  return t ? Number(t) : NaN;
}
let fontSelectKey = "";
function fillFontSelect(current) {
  const sel = $("#layerFont"),
    book = [...bookFonts().keys()],
    sys = systemFonts().filter(f => !book.includes(f)),
    key = [current, ...book, "|", ...sys].join(",");
  if (key !== fontSelectKey) {
    fontSelectKey = key;
    const opt = (v, label, family = v) => {
        const o = document.createElement("option");
        o.value = v;
        o.textContent = label;
        o.style.fontFamily = fontStack(family);
        return o;
      },
      group = (label, items) => {
        const g = document.createElement("optgroup");
        g.label = label;
        g.append(...items);
        return g;
      },
      parts = [group("همراه برنامه", [opt(FONT_DEFAULT, `${BUNDLED_FONT_NAME} (پیش‌فرض)`)])];
    if (book.length) parts.push(group("فونت‌های این کتاب", book.map(f => opt(f, f))));
    if (sys.length) parts.push(group("نصب‌شده روی این دستگاه", sys.map(f => opt(f, f))));
    if (current !== FONT_DEFAULT && !book.includes(current) && !sys.includes(current)) parts.push(group("در فایل هست، روی این دستگاه نه", [opt(current, `${current} (جایگزین: ${BUNDLED_FONT_NAME})`)]));
    parts.push(opt("__add", "افزودن فونت از فایل…", FONT_DEFAULT));
    sel.replaceChildren(...parts);
  }
  sel.value = current;
}
async function addFontFile(file) {
  if (file.size > 8 * 1024 * 1024) return showToast("فایل فونت بیش از ۸ مگابایت است.");
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (!["ttf", "otf", "woff", "woff2"].includes(ext)) return showToast("فونت باید TTF، OTF، WOFF یا WOFF2 باشد.");
  const family =
    file.name
      .replace(/\.[^.]+$/, "")
      .replace(/[^\p{L}\p{N} ._-]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60) || "فونت";
  if (family === FONT_DEFAULT) return showToast("این فونت همراه برنامه هست.");
  let src;
  try {
    src = await new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).replace(/^data:[^;,]*/, `data:font/${ext}`));
      r.onerror = no;
      r.readAsDataURL(file);
    });
    const face = new FontFace(family, `url(${src})`);
    await face.load();
    document.fonts.add(face);
    registeredFonts.set(family, face);
  } catch {
    return showToast("این فایل فونت خوانده نشد؛ شاید آسیب دیده باشد.");
  }
  const p = page(),
    l = selectedLayer();
  remember();
  if (!Array.isArray(p.fonts)) p.fonts = [];
  p.fonts = p.fonts.filter(f => f.family !== family);
  p.fonts.push({ family, src });
  if (l && l.kind !== "image") l.font = family;
  prunePageFonts(p);
  fontSelectKey = "";
  renderAll();
  showToast(`فونت «${family}» به کتاب اضافه شد و همراه پروژه ذخیره می‌شود.`);
}
// Applies an edit to the selected layer as one undo step per gesture (tracked() commits on release).
function liveLayer(field, conv = v => v) {
  return e => {
    const l = selectedLayer();
    if (!l) return;
    l[field] = conv(e.target.value);
    renderPage();
    renderLayerPanel();
  };
}
function bindLayers() {
  $$("[data-add-balloon]").forEach(b => b.addEventListener("click", () => addLayer("balloon", { style: b.dataset.addBalloon })));
  $("#addTextLayerBtn").addEventListener("click", () => addLayer("text", { x: 20, y: 44, w: 60, h: 12, text: "متن" }));
  let readyBalloon = false;
  $("#addImageLayerBtn").addEventListener("click", () => {
    readyBalloon = false;
    $("#layerImageInput").click();
  });
  $("#addReadyBalloonBtn").addEventListener("click", () => {
    readyBalloon = true;
    $("#layerImageInput").click();
  });
  $("#layerImageInput").addEventListener("change", async e => {
    await addFloatImages(e.target.files, { name: readyBalloon ? "بالن آماده" : "" });
    e.target.value = "";
  });
  // the picked frame, from inside this step
  $("#layerFrameBelowBtn").addEventListener("click", () => state.selectedPanelId && toggleBelow(state.selectedPanelId));
  $("#layerFrameEditBtn").addEventListener("click", () => setEditorTab("layout"));
  $("#layerFrameImageBtn").addEventListener("click", () => setEditorTab("image"));
  $("#layerFrameUpBtn").addEventListener("click", () => frameStackStep(1));
  $("#layerFrameDownBtn").addEventListener("click", () => frameStackStep(-1));
  tracked($("#frameOpacity"), e => {
    const pn = panel();
    if (!pn || !isFloat(pn)) return;
    const v = Number(e.target.value);
    if (v >= 100) delete pn.opacity;
    else pn.opacity = v;
    renderPage();
    renderLayerPanel();
  });
  tracked($("#layerText"), liveLayer("text", v => v.slice(0, 2000)));
  // text size: a number in print points (or pixels on screen pages) with − and + steps
  const setSize = v => {
    const l = selectedLayer();
    if (!l || l.kind === "image") return;
    const u = fontUnit(page()),
      pct = clamp(v / u.per, 0.6, 30);
    if (Math.abs(pct - l.fontSize) < 1e-6) return renderLayerPanel();
    updateLayer(l.id, { fontSize: +pct.toFixed(4) });
  };
  const stepSize = (dir, big) => {
    const l = selectedLayer();
    if (!l) return;
    const u = fontUnit(page());
    setSize(Math.max(1, Math.round(l.fontSize * u.per) + dir * (big ? 5 : 1)));
  };
  $("#layerFontSize").addEventListener("change", e => {
    const v = parseNumber(e.target.value);
    if (Number.isFinite(v) && v > 0) setSize(v);
    else renderLayerPanel();
  });
  $("#layerFontSize").addEventListener("keydown", e => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    e.stopPropagation();
    stepSize(e.key === "ArrowUp" ? 1 : -1, e.shiftKey);
  });
  $$("[data-font-step]").forEach(b => b.addEventListener("click", e => stepSize(Number(b.dataset.fontStep), e.shiftKey)));
  // typeface: the app font, fonts on this computer, and font files added to the book
  $("#layerFont").addEventListener("change", e => {
    const l = selectedLayer();
    if (!l) return;
    if (e.target.value === "__add") {
      e.target.value = l.font || FONT_DEFAULT;
      return $("#fontInput").click();
    }
    const font = e.target.value === FONT_DEFAULT ? null : e.target.value;
    remember();
    if (font) {
      ensurePageFont(page(), font);
      l.font = font;
    } else delete l.font;
    prunePageFonts(page());
    renderAll();
    loadPageFonts(page()).then(() => renderPage());
  });
  $("#addFontBtn").addEventListener("click", () => $("#fontInput").click());
  $("#fontInput").addEventListener("change", async e => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) await addFontFile(file);
  });
  tracked($("#layerColor"), liveLayer("color"));
  tracked($("#layerFill"), liveLayer("fill"));
  tracked($("#layerStroke"), liveLayer("stroke"));
  tracked($("#layerStrokeW"), liveLayer("strokeW", Number));
  tracked($("#layerOutline"), liveLayer("outline"));
  tracked($("#layerOutlineW"), liveLayer("outlineW", Number));
  tracked($("#layerOpacity"), liveLayer("opacity", Number));
  tracked($("#layerRot"), liveLayer("rot", Number));
  tracked($("#layerLineH"), liveLayer("lineH", v => Number(v) / 100));
  $$("[data-text-align]").forEach(b =>
    b.addEventListener("click", () => {
      const l = selectedLayer();
      if (l) updateLayer(l.id, { align: b.dataset.textAlign });
    })
  );
  $$("[data-layer-align]").forEach(b => b.addEventListener("click", () => alignLayer(b.dataset.layerAlign)));
  $("#fitBalloonBtn").addEventListener("click", fitBalloonToText);
  $("#layerStyle").addEventListener("change", e => {
    const l = selectedLayer();
    if (!l) return;
    const patch = { style: e.target.value };
    if (e.target.value === "caption") patch.tail = null;
    else if (!l.tail) patch.tail = { x: l.x + l.w * 0.3, y: l.y + l.h + 9 };
    updateLayer(l.id, patch);
  });
  $$("[data-layer-weight]").forEach(b =>
    b.addEventListener("click", () => {
      const l = selectedLayer();
      if (l) updateLayer(l.id, { weight: Number(b.dataset.layerWeight) });
    })
  );
  $("#layerTailBtn").addEventListener("click", () => {
    const l = selectedLayer();
    if (l) updateLayer(l.id, { tail: l.tail ? null : { x: l.x + l.w * 0.3, y: l.y + l.h + 9 } });
  });
  $("#layerBelowBtn").addEventListener("click", () => state.selectedLayerId && toggleBelow(state.selectedLayerId));
  $("#layerFlipBtn").addEventListener("click", () => {
    const l = selectedLayer();
    if (l?.image) {
      remember();
      l.image.flipX = !l.image.flipX;
      renderAll();
    }
  });
  $("#layerDupBtn").addEventListener("click", () => state.selectedLayerId && duplicateLayer(state.selectedLayerId));
  $("#layerDeleteBtn").addEventListener("click", () => state.selectedLayerId && deleteLayer(state.selectedLayerId));
  $("#bgPickBtn").addEventListener("click", () => $("#bgInput").click());
  $("#bgInput").addEventListener("change", async e => {
    await setBackground(e.target.files[0]);
    e.target.value = "";
  });
  $("#bgRemoveBtn").addEventListener("click", () => {
    remember();
    page().background = null;
    renderAll();
    showToast("پس‌زمینه برداشته شد.", { undo: true });
  });
  $("#bgFit").addEventListener("change", e => {
    remember();
    page().background.cover = e.target.value === "cover";
    renderAll();
  });
  tracked($("#bgOpacity"), e => {
    page().background.opacity = Number(e.target.value);
    renderPage();
    renderLayerPanel();
  });
  // notes
  $("#notesBtn").addEventListener("click", () => {
    state.showNotes = !state.showNotes;
    renderPage();
  });
  $("#addNoteBtn").addEventListener("click", () => addNote(clamp(40 + notes().length * 4, 5, 90), clamp(30 + notes().length * 4, 5, 90)));
  // effects
  $("#lookFx").addEventListener("change", e => {
    remember();
    const target = lookTarget();
    target.fx = e.target.value;
    if (target.fx !== "none" && !target.fxAmount) target.fxAmount = 60;
    target.preset = "custom";
    renderPage();
    renderPageList();
    renderLookControls();
  });
  // custom frame count
  $("#countCustomBtn").addEventListener("click", () => {
    const n = Math.round(num($("#countCustom").value, 12, 1, MAX_PANELS));
    $("#countCustom").value = n;
    applyTemplate(page().lastTemplate || "grid", n);
  });
  // page navigation
  $("#pagePrevBtn").addEventListener("click", () => goPage(-1));
  $("#pageNextBtn").addEventListener("click", () => goPage(1));
  $("#exportFromTabBtn").addEventListener("click", () => setEditorTab("layers"));
  $("#exportFromLayersBtn").addEventListener("click", () => $("#exportBtn").click());
  // stage clicks in the layers step select / drag layers
  $("#canvasScroller").addEventListener(
    "pointerdown",
    e => {
      if (state.editorTab !== "layers") return;
      if (e.target.closest(".frame-toolbar, .handle, .note-pin, .panel-number, .page-nav, .canvas-editor")) return;
      // the drag code swaps the elements under the pointer, so the browser's own dblclick never arrives: count it here
      const now = performance.now(),
        prev = lastStageDown;
      lastStageDown = { t: now, x: e.clientX, y: e.clientY };
      if (prev && now - prev.t < 450 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 8 && e.button === 0) {
        lastStageDown = null;
        if (stageDoubleClick(e)) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }
      if (stagePointerLayers(e)) e.stopPropagation();
    },
    true
  );
  document.addEventListener("keydown", layerKeys, true);
}
let lastStageDown = null;
function stageDoubleClick(e) {
  {
    const pt = eventPct(e),
      l = layerAt(page(), pt[0], pt[1]);
    if (l && l.kind !== "image") {
      state.selectedLayerId = l.id;
      renderAll();
      // type straight on the balloon; the side panel's box stays in sync
      if (!editOnCanvas(l)) {
        const ta = $("#layerText");
        ta.focus();
        ta.select();
      }
      return true;
    }
  }
  return false;
}
function goPage(d) {
  const i = state.pages.findIndex(x => x.id === state.activePageId),
    j = clamp(i + d, 0, state.pages.length - 1);
  if (j === i) return showToast(d < 0 ? "این صفحهٔ اول است." : "این صفحهٔ آخر است.");
  state.activePageId = state.pages[j].id;
  state.selectedPanelId = null;
  state.selectedLayerId = null;
  state.multi = [];
  state.mergePick = null;
  state.openNote = null;
  renderAll();
  $(`.page-card[data-page-id="${state.activePageId}"]`)?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}
function layerKeys(e) {
  if ([...document.querySelectorAll("dialog")].some(d => d.open)) return;
  const ae = document.activeElement,
    typing = /INPUT|SELECT|TEXTAREA/.test(ae?.tagName || "") || ae?.isContentEditable,
    mod = e.ctrlKey || e.metaKey;
  if (typing) return;
  if (e.key === "Escape" && (state.mergePick || state.multi.length)) {
    state.mergePick = null;
    state.multi = [];
    renderAll();
    showToast("انتخاب لغو شد.");
    e.stopPropagation();
    return;
  }
  if (!mod && !e.altKey && (e.key === "4" || e.key === "۴")) {
    e.stopPropagation();
    return setEditorTab("layers");
  }
  if (!mod && !e.altKey && (e.key.toLowerCase() === "n" || e.key === "د")) {
    state.showNotes = !state.showNotes;
    renderPage();
    return;
  }
  const l = state.editorTab === "layers" ? selectedLayer() : null;
  if (l) {
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (arrows) {
      e.preventDefault();
      e.stopPropagation();
      const k = e.shiftKey ? 0.2 : mod ? 5 : 1;
      return nudgeLayer(arrows[0] * k, arrows[1] * k);
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      e.stopPropagation();
      return deleteLayer(l.id);
    }
    if (mod && e.key.toLowerCase() === "d") {
      e.preventDefault();
      e.stopPropagation();
      return duplicateLayer(l.id);
    }
    if (mod && (e.key === "]" || e.key === "[")) {
      e.preventDefault();
      return moveLayer(l.id, e.key === "]" ? 1 : -1);
    }
    if (e.key === "Escape") {
      state.selectedLayerId = null;
      renderAll();
      return;
    }
  }
  // page navigation: PageUp/PageDown always; arrow keys when nothing is selected (RTL: ← next, → previous)
  const nothing = !state.selectedPanelId && !state.selectedLayerId && !state.preview && !ae?.closest?.(".pages-rail");
  if (e.key === "PageDown" || (nothing && e.key === "ArrowLeft" && !mod)) {
    e.preventDefault();
    e.stopPropagation();
    return goPage(1);
  }
  if (e.key === "PageUp" || (nothing && e.key === "ArrowRight" && !mod)) {
    e.preventDefault();
    e.stopPropagation();
    return goPage(-1);
  }
}
