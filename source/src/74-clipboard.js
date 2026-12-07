// کپی، برش و چسباندن قاب و لایه (بین صفحه‌ها هم)، چسباندن تصویر از کلیپ‌بورد، و منوی راست‌کلیک روی بوم
// The internal clipboard holds a deep copy; the system clipboard only gets a token, so copying something else in
// another program (a picture, a line of text) takes over, as people expect.
const clip = { data: null, token: "", pastes: 0 };
const isTyping = () => {
  const ae = document.activeElement;
  return /INPUT|SELECT|TEXTAREA/.test(ae?.tagName || "") || !!ae?.isContentEditable;
};
const dialogOpen = () => [...document.querySelectorAll("dialog")].some(d => d.open);
// What is selected right now, in the terms of the step the user is in.
function currentSelection() {
  const p = page();
  if (state.editorTab === "layers") {
    const l = selectedLayer();
    if (l) return { kind: "layer", item: l };
  }
  const pn = panel();
  if (pn && p.panels.includes(pn)) return { kind: "frame", item: pn };
  return null;
}
function copySelection() {
  const sel = currentSelection();
  if (!sel) return false;
  const item = sel.kind === "frame" ? { ...clonePanel(sel.item), image: sel.item.image ? { ...sel.item.image } : null } : JSON.parse(JSON.stringify(sel.item));
  clip.data = { kind: sel.kind, item, pageId: state.activePageId };
  clip.token = `qabchin:${uid()}`;
  clip.pastes = 0;
  navigator.clipboard?.writeText?.(clip.token).catch(() => {});
  showToast(sel.kind === "frame" ? `${frameLabel(page(), sel.item)} کپی شد؛ در هر صفحه‌ای Ctrl+V بزنید.` : `لایهٔ «${sel.item.name}» کپی شد؛ در هر صفحه‌ای Ctrl+V بزنید.`);
  return true;
}
function cutSelection() {
  const sel = currentSelection();
  if (!sel || !copySelection()) return false;
  if (sel.kind === "layer") deleteLayer(sel.item.id);
  else deletePanel();
  return true;
}
// The copy lands where it was; on the page it came from it steps down and left so both stay visible.
function pasteClip() {
  if (!clip.data) return showToast("چیزی برای چسباندن نیست؛ اول قاب یا لایه‌ای را کپی کنید (Ctrl+C).");
  const p = page(),
    same = clip.data.pageId === p.id,
    d = same ? 3 * ++clip.pastes : 0;
  if (clip.data.kind === "layer") {
    const l = JSON.parse(JSON.stringify(clip.data.item));
    l.id = uid();
    l.x = clamp(l.x - d, -20, 110);
    l.y = clamp(l.y + d, -20, 110);
    if (l.tail) l.tail = { x: l.tail.x - d, y: l.tail.y + d };
    remember();
    layers(p).push(l);
    state.selectedLayerId = l.id;
    state.selectedPanelId = null;
    if (state.editorTab !== "layers") setEditorTab("layers");
    renderAll();
    return showToast(`لایهٔ «${l.name}» چسبانده شد.`, { undo: true });
  }
  if (p.panels.length >= MAX_PANELS) return showToast("صفحه به سقف فنی ۶۰ قاب رسیده است.");
  const src = clip.data.item,
    c = { ...clonePanel(src), id: uid(), locked: false, image: src.image ? { ...src.image } : null };
  delete c.order;
  // A pasted frame never pushes the layout around: it arrives floating, on top, and can be docked afterwards.
  if (!c.float) {
    c.float = true;
    if (!Number.isFinite(c.floatShadow)) c.floatShadow = 0;
  }
  c.x = clamp(c.x - d, 0, 100 - Math.min(c.w, 100));
  c.y = clamp(c.y + d, 0, 100 - Math.min(c.h, 100));
  remember();
  c.layer = topLayer(p);
  p.panels.push(c);
  syncFrameRefs(p);
  state.selectedPanelId = c.id;
  state.selectedLayerId = null;
  renderAll();
  showToast(src.float ? "قاب چسبانده شد." : "قاب به‌شکل شناور چسبانده شد تا چیدمان به‌هم نخورد؛ با «چسباندن به چیدمان» جا می‌افتد.", { undo: true });
}
async function pasteFiles(files) {
  const pics = files.filter(isImageFile);
  if (!pics.length) return false;
  const pn = state.editorTab !== "layers" ? panel() : null;
  if (pn && pics.length === 1) await assignSelectedImage(pics[0]);
  else await addFloatImages(pics, { name: "تصویر چسبانده" });
  return true;
}
function bindClipboard() {
  document.addEventListener("copy", e => {
    if (isTyping() || dialogOpen() || reading.open) return;
    if (!copySelection()) return;
    e.preventDefault();
    e.clipboardData?.setData("text/plain", clip.token);
  });
  document.addEventListener("cut", e => {
    if (isTyping() || dialogOpen() || reading.open) return;
    const token = () => e.clipboardData?.setData("text/plain", clip.token);
    if (!currentSelection()) return;
    e.preventDefault();
    cutSelection();
    token();
  });
  document.addEventListener("paste", async e => {
    if (isTyping() || dialogOpen() || reading.open) return;
    const dt = e.clipboardData,
      files = [...(dt?.files || [])];
    if (files.length) {
      e.preventDefault();
      if (!(await pasteFiles(files))) showToast("فقط تصویر JPG، PNG یا WebP را می‌شود چسباند.");
      return;
    }
    const text = dt?.getData("text/plain") || "";
    // any token of ours means "the app's own clipboard" (the menu cannot always write the system clipboard)
    if (clip.data && (text.startsWith("qabchin:") || !text)) {
      e.preventDefault();
      pasteClip();
    }
  });
  bindContextMenu();
}
// ───── right click (or long press) on the canvas ─────
function closeContextMenu() {
  document.getElementById("ctxMenu")?.remove();
}
function openContextMenu(x, y, items) {
  closeContextMenu();
  const m = document.createElement("div");
  m.id = "ctxMenu";
  m.className = "ctx-menu";
  m.setAttribute("role", "menu");
  for (const it of items) {
    if (it === "-") {
      const hr = document.createElement("div");
      hr.className = "ctx-sep";
      hr.setAttribute("role", "separator");
      m.append(hr);
      continue;
    }
    const b = document.createElement("button");
    b.type = "button";
    b.className = `menu-item${it.danger ? " danger" : ""}`;
    b.setAttribute("role", "menuitem");
    b.disabled = !!it.disabled;
    b.innerHTML = `<span></span>${it.key ? `<kbd>${it.key}</kbd>` : ""}`;
    b.firstChild.textContent = it.label;
    b.addEventListener("click", () => {
      closeContextMenu();
      it.run();
    });
    m.append(b);
  }
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = `${clamp(x - r.width, 8, innerWidth - r.width - 8)}px`;
  m.style.top = `${clamp(y, 8, innerHeight - r.height - 8)}px`;
  m.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
  m.addEventListener("keydown", e => {
    const list = [...m.querySelectorAll("button:not(:disabled)")],
      i = list.indexOf(document.activeElement);
    if (e.key === "Escape") {
      e.stopPropagation();
      closeContextMenu();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      list[(i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
    }
  });
}
function contextItems(e) {
  const p = page(),
    [x, y] = eventPct(e);
  let target = null;
  if (state.editorTab === "layers") {
    const hit = stackHitAt(p, x, y);
    if (hit?.layer) {
      state.selectedLayerId = hit.layer.id;
      state.selectedPanelId = null;
      target = { kind: "layer", item: hit.layer };
    } else if (hit?.frame) {
      state.selectedPanelId = hit.frame.id;
      state.selectedLayerId = null;
      target = { kind: "frame", item: hit.frame };
    }
  } else {
    const shell = e.target.closest?.(".frame-shell"),
      pn = shell && p.panels.find(q => q.id === shell.dataset.panelId);
    if (pn) {
      state.selectedPanelId = pn.id;
      target = { kind: "frame", item: pn };
    }
  }
  renderAll();
  const paste = { label: "چسباندن", key: "Ctrl+V", run: pasteClip, disabled: !clip.data };
  if (!target)
    return [
      paste,
      "-",
      { label: "بالن گفت‌وگو", run: () => (setEditorTab("layers"), addLayer("balloon", { style: "speech" })) },
      { label: "متن آزاد", run: () => (setEditorTab("layers"), addLayer("text")) },
      { label: "پیش‌نمایش صفحه", key: "P", run: openReading }
    ];
  const copyCut = [
    { label: "کپی", key: "Ctrl+C", run: copySelection },
    { label: "برش", key: "Ctrl+X", run: cutSelection },
    paste
  ];
  if (target.kind === "layer") {
    const l = target.item;
    return [
      ...copyCut,
      { label: "تکثیر", key: "Ctrl+D", run: () => duplicateLayer(l.id) },
      "-",
      { label: "یک لایه بالاتر", key: "Ctrl+]", run: () => moveLayer(l.id, 1) },
      { label: "یک لایه پایین‌تر", key: "Ctrl+[", run: () => moveLayer(l.id, -1) },
      { label: l.locked ? "بازکردن قفل" : "قفل", run: () => updateLayer(l.id, { locked: !l.locked }) },
      "-",
      { label: "حذف", key: "Delete", danger: true, run: () => deleteLayer(l.id) }
    ];
  }
  const pn = target.item;
  return [
    ...copyCut,
    { label: "تکثیر", key: "Ctrl+D", run: duplicatePanel },
    "-",
    { label: isFloat(pn) ? "چسباندن به چیدمان" : "شناور کن (آزاد، روی بقیه)", run: () => setFloat(!isFloat(pn)) },
    isFloat(pn) && { label: "یک لایه بالاتر", run: () => frameStackStep(1) },
    isFloat(pn) && { label: "یک لایه پایین‌تر", run: () => frameStackStep(-1) },
    { label: pn.image ? "عوض‌کردن تصویر…" : "گذاشتن تصویر…", run: () => (setEditorTab("image"), els.selectedImageInput.click()) },
    { label: pn.locked ? "بازکردن قفل" : "قفل", key: "L", run: () => togglePanelLock() },
    "-",
    { label: "حذف قاب", key: "Delete", danger: true, run: deletePanel }
  ].filter(Boolean);
}
function bindContextMenu() {
  $("#canvasScroller").addEventListener("contextmenu", e => {
    if (reading.open || state.preview) return;
    e.preventDefault();
    openContextMenu(e.clientX, e.clientY, contextItems(e));
  });
  document.addEventListener("pointerdown", e => {
    if (!e.target.closest?.("#ctxMenu")) closeContextMenu();
  });
  window.addEventListener("blur", closeContextMenu);
  window.addEventListener("resize", closeContextMenu);
}
