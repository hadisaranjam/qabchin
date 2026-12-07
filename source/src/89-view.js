// نمای کار: پیش‌نمایش تمام‌صفحه (مثل ورق‌زدن کتاب)، جمع‌کردن ستون تنظیمات و نوار صفحه‌ها
// The editor keeps everything around the canvas; this file gives the canvas the room back when it is needed.
const VIEW_KEYS = { pages: "comic-pages-collapsed", spread: "comic-preview-spread" };
const readFlag = k => {
  try {
    return localStorage.getItem(k) === "1";
  } catch {
    return false;
  }
};
const writeFlag = (k, on) => {
  try {
    localStorage.setItem(k, on ? "1" : "0");
  } catch {}
};
const wideScreen = () => matchMedia("(min-width: 861px) and (min-height: 600px)").matches;
// ───── side sheet: the button in its header folds it away, any step brings it back ─────
function setInspectorCollapsed(on) {
  const shell = $(".app-shell");
  if (!shell || shell.classList.contains("inspector-collapsed") === on) return;
  shell.classList.toggle("inspector-collapsed", on);
  $$("[data-editor-tab]").forEach(b => b.setAttribute("aria-expanded", String(!on)));
  renderPage();
}
// ───── pages strip: folds to one slim line with the page counter ─────
function setPagesCollapsed(on, save = true) {
  const shell = $(".app-shell"),
    btn = $("#pagesToggle");
  shell?.classList.toggle("pages-collapsed", on);
  if (btn) {
    btn.setAttribute("aria-expanded", String(!on));
    btn.setAttribute("aria-label", on ? "باز کردن نوار صفحه‌ها" : "جمع‌کردن نوار صفحه‌ها");
    btn.title = on ? "نمایش همهٔ صفحه‌ها" : "جمع‌کردن نوار صفحه‌ها";
  }
  if (save) writeFlag(VIEW_KEYS.pages, on);
  renderPagesMini();
  renderPage();
}
function renderPagesMini() {
  const el = $("#pagesMini");
  if (!el) return;
  const i = state.pages.findIndex(x => x.id === state.activePageId);
  el.textContent = `صفحهٔ ${fa(i + 1)} از ${fa(state.pages.length)}`;
}
// ───── preview: clean pages, nothing of the editor, one page or a book spread ─────
const reading = { open: false, index: 0, spread: false, grid: false, job: 0, cache: new Map() };
function pagesShown() {
  const n = state.pages.length;
  if (!reading.spread || n < 2) return [reading.index];
  // Persian books read right to left: the spread is (odd, even) with page 1 alone on the left side
  const first = reading.index === 0 ? 0 : reading.index % 2 ? reading.index : reading.index - 1;
  return first === 0 ? [0] : [first, first + 1].filter(i => i < n);
}
function pageKey(p) {
  // a cheap fingerprint: anything that changes what the page looks like changes this string
  return JSON.stringify(p, (k, v) => (k === "dataUrl" ? (v || "").length + (v || "").slice(-24) : k === "fitBasePoly" ? undefined : v));
}
async function renderedPage(p, width) {
  const key = `${p.id}|${width}`,
    sig = pageKey(p),
    hit = reading.cache.get(key);
  if (hit && hit.sig === sig) return hit.url;
  const c = await drawPage(p, width),
    url = c.toDataURL("image/jpeg", 0.92);
  c.width = c.height = 0;
  reading.cache.set(key, { sig, url });
  if (reading.cache.size > 24) reading.cache.delete(reading.cache.keys().next().value);
  return url;
}
// All pages side by side, in reading order (right to left): a quick look at the rhythm of the whole book.
async function paintGrid() {
  const job = ++reading.job,
    host = $("#pmStage"),
    n = state.pages.length,
    dpr = Math.min(2, window.devicePixelRatio || 1),
    w = innerWidth < 600 ? 120 : 168;
  $("#pmCount").textContent = `${fa(n)} صفحه`;
  $("#pmPrev").disabled = $("#pmNext").disabled = true;
  $("#pmGrid").setAttribute("aria-pressed", "true");
  $("#pmSpread").disabled = true;
  host.classList.add("pm-grid");
  host.setAttribute("aria-busy", "true");
  const figs = state.pages.map((p, i) => {
    const pr = PAGE_PRESETS[p.preset] || PAGE_PRESETS.vaziri,
      fig = document.createElement("button");
    fig.type = "button";
    fig.className = `pm-thumb${i === reading.index ? " current" : ""}`;
    fig.dataset.index = i;
    fig.setAttribute("aria-label", `صفحهٔ ${fa(i + 1)}`);
    fig.innerHTML = `<span class="pm-thumb-page" style="width:${w}px;aspect-ratio:${pr.width} / ${pr.height};background:${p.paper}"></span><small>${fa(i + 1)}</small>`;
    return { fig, p };
  });
  host.replaceChildren(...figs.map(f => f.fig));
  figs.find(f => f.fig.classList.contains("current"))?.fig.focus({ preventScroll: false });
  for (const f of figs) {
    try {
      const url = await renderedPage(f.p, Math.round(w * dpr));
      if (job !== reading.job) return;
      const img = document.createElement("img");
      img.alt = "";
      img.src = url;
      f.fig.firstChild.append(img);
    } catch {
      /* the empty sheet stays; the single-page view explains */
    }
  }
  if (job === reading.job) host.removeAttribute("aria-busy");
}
async function paintReading() {
  if (reading.grid) return paintGrid();
  $("#pmStage").classList.remove("pm-grid");
  $("#pmGrid").setAttribute("aria-pressed", "false");
  $("#pmSpread").disabled = false;
  const job = ++reading.job,
    host = $("#pmStage"),
    list = pagesShown(),
    box = host.getBoundingClientRect(),
    dpr = Math.min(2, window.devicePixelRatio || 1);
  $("#pmCount").textContent = list.length > 1 ? `صفحهٔ ${fa(list[0] + 1)} و ${fa(list[1] + 1)} از ${fa(state.pages.length)}` : `صفحهٔ ${fa(list[0] + 1)} از ${fa(state.pages.length)}`;
  $("#pmPrev").disabled = list[0] <= 0;
  $("#pmNext").disabled = list.at(-1) >= state.pages.length - 1;
  $("#pmSpread").setAttribute("aria-pressed", String(reading.spread));
  host.setAttribute("aria-busy", "true");
  const figs = list.map(i => {
    const p = state.pages[i],
      pr = PAGE_PRESETS[p.preset] || PAGE_PRESETS.vaziri,
      ratio = pr.width / pr.height,
      maxW = (box.width - 24 * (list.length + 1)) / list.length,
      maxH = box.height - 32,
      w = Math.max(40, Math.min(maxW, maxH * ratio)),
      fig = document.createElement("figure");
    fig.className = "pm-page";
    fig.style.width = `${Math.round(w)}px`;
    fig.style.aspectRatio = `${pr.width} / ${pr.height}`;
    fig.style.background = p.paper;
    fig.dataset.index = i;
    return { fig, p, w };
  });
  host.replaceChildren(...figs.map(f => f.fig));
  for (const f of figs) {
    try {
      const url = await renderedPage(f.p, Math.min(2400, Math.round(f.w * dpr)));
      if (job !== reading.job) return;
      const img = document.createElement("img");
      img.alt = `صفحهٔ ${fa(Number(f.fig.dataset.index) + 1)}`;
      img.src = url;
      f.fig.replaceChildren(img);
    } catch {
      f.fig.textContent = "این صفحه ساخته نشد.";
    }
  }
  if (job === reading.job) host.removeAttribute("aria-busy");
}
function openReading() {
  if (reading.open) return;
  reading.open = true;
  reading.index = Math.max(0, state.pages.findIndex(x => x.id === state.activePageId));
  reading.spread = readFlag(VIEW_KEYS.spread);
  reading.grid = false;
  const el = $("#previewMode");
  el.hidden = false;
  document.body.classList.add("reading");
  $("#pmClose").focus({ preventScroll: true });
  paintReading();
}
function closeReading() {
  if (!reading.open) return;
  reading.open = false;
  reading.job++;
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  $("#previewMode").hidden = true;
  document.body.classList.remove("reading");
  // the editor lands on the page that was being read
  const p = state.pages[reading.index];
  if (p && p.id !== state.activePageId) {
    state.activePageId = p.id;
    state.selectedPanelId = null;
    state.selectedLayerId = null;
    renderAll();
  }
  $("#previewModeBtn")?.focus({ preventScroll: true });
}
function stepReading(d) {
  const list = pagesShown(),
    n = state.pages.length,
    next = d > 0 ? list.at(-1) + 1 : list[0] - 1;
  if (next < 0 || next >= n) return;
  reading.index = next;
  paintReading();
}
function toggleGrid(on = !reading.grid) {
  reading.grid = on;
  paintReading();
}
function toggleFullscreen() {
  const el = $("#previewMode");
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  else el.requestFullscreen?.().catch(() => showToast("مرورگر اجازهٔ تمام‌صفحه نداد."));
}
function bindView() {
  // the side sheet
  $$("[data-editor-tab]").forEach(b =>
    b.addEventListener(
      "click",
      e => {
        const shell = $(".app-shell");
        if (!wideScreen()) return;
        // any step brings the side sheet back; folding it is the explicit button in its header
        if (shell.classList.contains("inspector-collapsed")) setInspectorCollapsed(false);
      },
      true
    )
  );
  $("#inspectorFold")?.addEventListener("click", () => setInspectorCollapsed(true));
  // the pages strip
  $("#pagesToggle")?.addEventListener("click", () => setPagesCollapsed(!$(".app-shell").classList.contains("pages-collapsed")));
  if (readFlag(VIEW_KEYS.pages)) setPagesCollapsed(true, false);
  // preview
  $("#previewModeBtn").addEventListener("click", openReading);
  $("#pmClose").addEventListener("click", closeReading);
  $("#pmPrev").addEventListener("click", () => stepReading(-1));
  $("#pmNext").addEventListener("click", () => stepReading(1));
  $("#pmSpread").addEventListener("click", () => {
    reading.spread = !reading.spread;
    writeFlag(VIEW_KEYS.spread, reading.spread);
    paintReading();
  });
  $("#pmGrid").addEventListener("click", () => toggleGrid());
  $("#pmFull").addEventListener("click", toggleFullscreen);
  document.addEventListener("fullscreenchange", () => {
    $("#pmFull").setAttribute("aria-label", document.fullscreenElement ? "خروج از تمام‌صفحه" : "تمام‌صفحه");
    if (reading.open) setTimeout(paintReading, 60);
  });
  $("#pmStage").addEventListener("click", e => {
    if (reading.grid) {
      const t = e.target.closest(".pm-thumb");
      if (!t) return;
      reading.index = Number(t.dataset.index);
      return toggleGrid(false);
    }
    // tap the left half for the next page, the right half for the previous one (right-to-left book)
    const r = $("#pmStage").getBoundingClientRect();
    stepReading(e.clientX < r.left + r.width / 2 ? 1 : -1);
  });
  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    if (!reading.open) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(paintReading, 150);
  });
  document.addEventListener(
    "keydown",
    e => {
      if (reading.open) {
        // in the grid the thumbnails are ordinary buttons: arrows move between them, Enter opens one
        if (reading.grid && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
          const list = [...$$(".pm-thumb")],
            i = Math.max(0, list.indexOf(document.activeElement)),
            cols = Math.max(1, Math.round($("#pmStage").clientWidth / ((list[0]?.offsetWidth || 1) + 16))),
            d = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
          e.preventDefault();
          e.stopImmediatePropagation();
          list[clamp(i + d, 0, list.length - 1)]?.focus();
          return;
        }
        if (reading.grid && e.key === "Escape") {
          e.preventDefault();
          e.stopImmediatePropagation();
          return toggleGrid(false);
        }
        const low = e.key.toLowerCase();
        if (!e.ctrlKey && !e.metaKey && (low === "g" || e.key === "ل")) {
          e.preventDefault();
          e.stopImmediatePropagation();
          return toggleGrid();
        }
        if (!e.ctrlKey && !e.metaKey && (low === "f" || e.key === "ب")) {
          e.preventDefault();
          e.stopImmediatePropagation();
          return toggleFullscreen();
        }
        if (reading.grid && (e.key === "Enter" || e.key === " ")) {
          e.stopImmediatePropagation();
          return;
        }
        const keys = { Escape: closeReading, ArrowLeft: () => stepReading(1), ArrowRight: () => stepReading(-1), PageDown: () => stepReading(1), PageUp: () => stepReading(-1), " ": () => stepReading(1), Home: () => ((reading.index = 0), paintReading()), End: () => ((reading.index = state.pages.length - 1), paintReading()) };
        if (keys[e.key]) {
          e.preventDefault();
          e.stopImmediatePropagation();
          keys[e.key]();
        } else if (e.key !== "Tab") e.stopImmediatePropagation();
        return;
      }
      const ae = document.activeElement,
        typing = /INPUT|SELECT|TEXTAREA/.test(ae?.tagName || "") || ae?.isContentEditable;
      if (typing || e.ctrlKey || e.metaKey || e.altKey || [...document.querySelectorAll("dialog")].some(d => d.open)) return;
      if (e.key.toLowerCase() === "p" || e.key === "ح") {
        e.preventDefault();
        e.stopImmediatePropagation();
        openReading();
      }
    },
    true
  );
}
