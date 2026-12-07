// رابط لایه‌ها روی بوم: نمایش، انتخاب، جابه‌جایی، تغییر اندازه، چرخش، دُم بالن؛ شماره‌های قاب و یادداشت‌ها
state.selectedLayerId = null;
state.layerDrag = null;
state.showNotes = true;
state.multi = [];
const layerImages = new Map();
function layers(p = page()) {
  if (!Array.isArray(p.layers)) p.layers = [];
  return p.layers;
}
function selectedLayer() {
  return layers().find(l => l.id === state.selectedLayerId && !isFrameRef(l)) || null;
}
// Page pixel units (the real export size) keep rotation maths undistorted on non-square pages.
function pageUnits(p = page()) {
  const pr = PAGE_PRESETS[p.preset] || PAGE_PRESETS.vaziri;
  return { W: pr.width, H: pr.height };
}
function rotatePt(x, y, cx, cy, deg) {
  const a = (deg * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
}
// page percent ↔ page pixels
const toPx = (p, v) => {
  const u = pageUnits(p);
  return [(v[0] / 100) * u.W, (v[1] / 100) * u.H];
};
const toPct = (p, v) => {
  const u = pageUnits(p);
  return [(v[0] / u.W) * 100, (v[1] / u.H) * 100];
};
function layerCorners(p, l) {
  const c = toPx(p, [l.x + l.w / 2, l.y + l.h / 2]),
    tl = toPx(p, [l.x, l.y]),
    br = toPx(p, [l.x + l.w, l.y + l.h]);
  return [
    [tl[0], tl[1]],
    [br[0], tl[1]],
    [br[0], br[1]],
    [tl[0], br[1]]
  ].map(v => toPct(p, rotatePt(v[0], v[1], c[0], c[1], l.rot)));
}
function insideLayer(p, l, x, y) {
  const c = toPx(p, [l.x + l.w / 2, l.y + l.h / 2]),
    q = toPx(p, [x, y]),
    loc = toPct(p, rotatePt(q[0], q[1], c[0], c[1], -l.rot));
  return loc[0] >= l.x && loc[0] <= l.x + l.w && loc[1] >= l.y && loc[1] <= l.y + l.h;
}
// What is on top at a page point, following the one stack: {frame} or {layer}, or null.
function stackHitAt(p, x, y) {
  const byId = new Map(p.panels.map(q => [q.id, q])),
    list = layers(p),
    side = below => {
      for (const l of [...list].reverse()) {
        if (!!l.below !== below) continue;
        if (isFrameRef(l)) {
          const pn = byId.get(l.id);
          if (pn && isFloat(pn) && !pn.hidden && pointInPolygon([x, y], globalPolygon(pn))) return { frame: pn };
        } else if (!l.hidden && insideLayer(p, l, x, y)) return { layer: l };
      }
      return null;
    };
  const top = side(false);
  if (top) return top;
  const solid = [...drawOrder(p)].reverse().find(pn => !isFloat(pn) && pointInPolygon([x, y], globalPolygon(pn)));
  if (solid) return { frame: solid };
  return side(true);
}
function layerAt(p, x, y) {
  return stackHitAt(p, x, y)?.layer || null;
}
function eventPct(e) {
  const r = els.comicPage.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100];
}
// ───── preview rendering ─────
function layerImg(l) {
  let img = layerImages.get(l.id);
  if (!img || img._src !== l.image.dataUrl) {
    img = document.createElement("img");
    img.decoding = "async";
    img.draggable = false;
    img.src = l.image.dataUrl;
    img._src = l.image.dataUrl;
    layerImages.set(l.id, img);
  }
  return img;
}
function vectorSvg(l, W, H) {
  const svg = svgEl("svg", { class: "layer-svg", viewBox: `0 0 ${W} ${H}`, width: W, height: H, "aria-hidden": "true" }),
    cx = ((l.x + l.w / 2) / 100) * W,
    cy = ((l.y + l.h / 2) / 100) * H,
    g = svgEl("g", { transform: `rotate(${l.rot} ${cx} ${cy})`, opacity: l.opacity / 100 });
  if (l.kind === "balloon") {
    const sw = (l.strokeW / 100) * W,
      path = svgEl("path", { d: balloonPath(l, W, H), fill: l.fill, stroke: l.strokeW > 0 ? l.stroke : "none", "stroke-width": sw, "stroke-linejoin": "round" });
    if (l.style === "whisper") path.setAttribute("stroke-dasharray", `${sw * 3} ${sw * 2.2}`);
    g.append(path);
  }
  const { box, lay } = layerLayout(l, W, H),
    px = (lay.size / 100) * W,
    lh = (lay.lineH / 100) * W,
    top = (box.y / 100) * H + ((box.h / 100) * H - lay.lines.length * lh) / 2,
    anchor = textAnchor(l, box, W),
    tx = anchor.x;
  lay.lines.forEach((s, i) => {
    const t = svgEl("text", {
      x: tx,
      y: top + lh * (i + 0.5),
      "font-size": px,
      "font-weight": l.weight,
      fill: l.color,
      "text-anchor": anchor.svg,
      "dominant-baseline": "central",
      direction: "rtl",
      class: "layer-text",
      "font-family": fontStack(l.font)
    });
    if (l.kind === "text" && l.outlineW > 0) {
      t.setAttribute("stroke", l.outline);
      t.setAttribute("stroke-width", (l.outlineW / 100) * W);
      t.setAttribute("paint-order", "stroke");
      t.setAttribute("stroke-linejoin", "round");
    }
    t.textContent = s;
    g.append(t);
  });
  svg.append(g);
  return svg;
}
function renderLayers(size) {
  const p = page(),
    W = size.width,
    H = size.height,
    below = $("#layersBelow"),
    above = $("#layersAbove"),
    bg = $("#bgLayer");
  if (!below || !above) return;
  const live = new Set(),
    make = l => {
      if (l.kind === "image") {
        live.add(l.id);
        const img = layerImg(l);
        img.className = "layer-img";
        img.alt = l.name;
        img.style.cssText = `left:${(l.x / 100) * W}px;top:${(l.y / 100) * H}px;width:${(l.w / 100) * W}px;height:${(l.h / 100) * H}px;opacity:${l.opacity / 100};transform:rotate(${l.rot}deg)${l.image.flipX ? " scaleX(-1)" : ""}`;
        return img;
      }
      return vectorSvg(l, W, H);
    };
  // One stack, bottom to top: floating frames, balloons and text in the order of page.layers. Entries marked
  // `below` sit under the layout frames; the rest go over the layout and its gutters.
  const build = side =>
    layers(p)
      .filter(l => !!l.below === side)
      .map(l => (isFrameRef(l) ? floatShells.get(l.id) : l.hidden ? null : make(l)))
      .filter(Boolean)
      .map((el, i) => {
        el.style.setProperty("z-index", String(i + 1), "important");
        return el;
      });
  below.replaceChildren(...build(true));
  els.floatLayer.replaceChildren(...build(false));
  above.replaceChildren();
  for (const id of layerImages.keys()) if (!live.has(id)) layerImages.delete(id);
  if (p.background?.dataUrl) {
    const r = backgroundRect(p.background, W, H);
    let img = bg.firstElementChild;
    if (!img || img._src !== p.background.dataUrl) {
      img = document.createElement("img");
      img.alt = "";
      img.draggable = false;
      img.src = img._src = p.background.dataUrl;
      bg.replaceChildren(img);
    }
    img.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;opacity:${(p.background.opacity ?? 100) / 100}`;
  } else bg.replaceChildren();
  els.comicPage.classList.toggle("editing-layers", state.editorTab === "layers");
  renderNumbers(size);
  renderNotes(size);
}
// Selection box, resize corners, rotate knob and the tail knob, drawn into the overlay above the page.
function layerOverlay(size, nodes, svg) {
  const l = selectedLayer();
  if (!l || state.editorTab !== "layers") return;
  const p = page(),
    W = size.width,
    H = size.height,
    px = v => [(v[0] / 100) * W, (v[1] / 100) * H],
    corners = layerCorners(p, l).map(px);
  svg.append(svgEl("polygon", { points: corners.map(v => v.join(",")).join(" "), class: "layer-outline" }));
  if (l.locked) return;
  const knob = (cls, at, mode, extra = {}) => {
    const h = document.createElement("span");
    h.className = `handle layer-handle ${cls}`;
    h.style.cssText = `left:${at[0]}px;top:${at[1]}px`;
    Object.assign(h.dataset, extra);
    h.addEventListener("pointerdown", e => beginLayerDrag(e, l, mode, extra));
    nodes.push(h);
  };
  corners.forEach((v, i) => knob("corner", v, "resize", { corner: String(i) }));
  const topMid = [(corners[0][0] + corners[1][0]) / 2, (corners[0][1] + corners[1][1]) / 2],
    c = px([l.x + l.w / 2, l.y + l.h / 2]),
    len = Math.hypot(topMid[0] - c[0], topMid[1] - c[1]) || 1,
    rotAt = [topMid[0] + ((topMid[0] - c[0]) / len) * 26, topMid[1] + ((topMid[1] - c[1]) / len) * 26];
  svg.append(svgEl("line", { x1: topMid[0], y1: topMid[1], x2: rotAt[0], y2: rotAt[1], class: "layer-outline" }));
  knob("rotate", rotAt, "rotate");
  if (l.kind === "balloon" && l.tail && l.style !== "caption") {
    const cP = toPx(p, [l.x + l.w / 2, l.y + l.h / 2]),
      t = toPx(p, [l.tail.x, l.tail.y]),
      w = toPct(p, rotatePt(t[0], t[1], cP[0], cP[1], l.rot));
    knob("tail", px(w), "tail");
  }
  nodes.push(layerToolbar(l, corners, W, H));
}
function layerToolbar(l, corners, W, H) {
  const bar = document.createElement("div"),
    ys = corners.map(v => v[1]),
    xs = corners.map(v => v[0]),
    items = [
      l.kind !== "image" && ["text", "ویرایش متن", () => $("#layerText")?.focus()],
      ["up", "یک لایه بالاتر", () => moveLayer(l.id, 1)],
      ["down", "یک لایه پایین‌تر", () => moveLayer(l.id, -1)],
      [l.below ? "front" : "back", l.below ? "بردن روی قاب‌ها" : "بردن زیر قاب‌ها", () => toggleBelow(l.id)],
      ["copy", "تکثیر لایه", () => duplicateLayer(l.id)],
      [l.locked ? "lock" : "unlock", l.locked ? "بازکردن قفل" : "قفل لایه", () => updateLayer(l.id, { locked: !l.locked })],
      ["trash", "حذف لایه", () => deleteLayer(l.id), "danger"]
    ].filter(Boolean);
  bar.className = "frame-toolbar layer-toolbar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", `ابزار لایهٔ ${l.name}`);
  bar.addEventListener("pointerdown", e => e.stopPropagation());
  for (const it of items) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `icon-btn sm${it[3] ? " " + it[3] : ""}`;
    b.title = it[1];
    b.setAttribute("aria-label", it[1]);
    b.innerHTML = ICONS[it[0]] || ICONS.copy;
    b.addEventListener("click", it[2]);
    bar.append(b);
  }
  const top = Math.min(...ys),
    bottom = Math.max(...ys),
    mid = (Math.min(...xs) + Math.max(...xs)) / 2,
    long = items.length * 40 + 8;
  bar.style.cssText = `left:${clamp(mid - long / 2, -20, W - long + 20)}px;top:${top - 58 >= -40 ? top - 58 : bottom + 14}px`;
  return bar;
}
// ───── frame numbers: on top of everything, draggable, optional in print ─────
function renderNumbers(size) {
  const host = $("#numbersLayer");
  if (!host) return;
  const p = page(),
    picked = state.orderMode?.picked || null,
    show = state.showNumbers !== false || picked;
  host.replaceChildren();
  if (!show) return;
  numberedOrder(p).forEach((pn, i) => {
    const s = numberSpot(p, pn),
      b = document.createElement("span");
    b.className = "panel-number";
    b.dataset.panelId = pn.id;
    b.textContent = picked ? (picked.includes(pn.id) ? fa(picked.indexOf(pn.id) + 1) : "؟") : fa(i + 1);
    if (picked?.includes(pn.id)) b.classList.add("picked");
    const dpi = effectiveDpi(p, pn);
    if (dpi !== null && dpi < 220 && !isScreenPreset(p.preset)) {
      b.classList.add(dpi < 150 ? "low" : "mid");
      b.title = `کیفیت چاپ این تصویر حدود ${fa(Math.round(dpi))}dpi است؛ برای چاپ خوب تصویر بزرگ‌تری بیاورید یا بزرگ‌نمایی را کم کنید.`;
    } else b.title = "شمارهٔ قاب — برای جابه‌جایی بکشید؛ دوبار بزنید تا سر جای خودش برگردد.";
    b.style.left = `${(s.x / 100) * size.width}px`;
    b.style.top = `${(s.y / 100) * size.height}px`;
    b.addEventListener("pointerdown", e => beginNumberDrag(e, pn));
    b.addEventListener("dblclick", () => {
      if (!p.numberSpots?.[pn.id]) return;
      remember();
      delete p.numberSpots[pn.id];
      renderPage();
    });
    host.append(b);
  });
}
function beginNumberDrag(e, pn) {
  if (state.orderMode || (e.button !== undefined && e.button !== 0)) return;
  e.stopPropagation();
  e.preventDefault();
  const p = page(),
    start = eventPct(e),
    base = { ...numberSpot(p, pn) };
  let moved = false;
  const move = ev => {
      const now = eventPct(ev);
      if (!moved && Math.hypot(now[0] - start[0], now[1] - start[1]) < 0.4) return;
      if (!moved) remember();
      moved = true;
      p.numberSpots = p.numberSpots || {};
      p.numberSpots[pn.id] = { x: clamp(base.x + now[0] - start[0], 1, 99), y: clamp(base.y + now[1] - start[1], 1, 99) };
      renderNumbers(state.pageSize);
    },
    up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (!moved) {
        state.selectedPanelId = pn.id;
        renderAll();
      } else scheduleAutosave();
    };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}
// ───── sticky notes (never printed) ─────
const NOTE_COLORS = ["#ffe58a", "#bfe8ff", "#ffc9d4", "#c9f2c7"];
function notes(p = page()) {
  if (!Array.isArray(p.notes)) p.notes = [];
  return p.notes;
}
function renderNotes(size) {
  const host = $("#notesLayer");
  if (!host) return;
  host.replaceChildren();
  host.hidden = !state.showNotes;
  const btn = $("#notesBtn");
  const total = state.pages.reduce((n, q) => n + notes(q).filter(x => !x.done).length, 0);
  if (btn) {
    btn.setAttribute("aria-pressed", String(state.showNotes));
    btn.querySelector("b").textContent = total ? fa(total) : "";
  }
  if (!state.showNotes) return;
  notes().forEach((n, i) => {
    const pin = document.createElement("div");
    pin.className = `note-pin${n.done ? " done" : ""}${state.openNote === n.id ? " open" : ""}`;
    pin.style.cssText = `left:${(n.x / 100) * size.width}px;top:${(n.y / 100) * size.height}px;--note:${n.color}`;
    const head = document.createElement("button");
    head.type = "button";
    head.className = "note-head";
    head.textContent = fa(i + 1);
    head.title = n.text ? n.text.slice(0, 80) : "یادداشت";
    head.setAttribute("aria-label", `یادداشت ${fa(i + 1)}: ${n.text || "خالی"}`);
    head.addEventListener("pointerdown", e => beginNoteDrag(e, n));
    pin.append(head);
    if (state.openNote === n.id) {
      const card = document.createElement("div");
      card.className = "note-card-float";
      card.addEventListener("pointerdown", e => e.stopPropagation());
      const ta = document.createElement("textarea");
      ta.value = n.text;
      ta.rows = 4;
      ta.placeholder = "یادداشت، نظر یا کار مانده…";
      ta.setAttribute("aria-label", "متن یادداشت");
      let snap = null;
      ta.addEventListener("input", () => {
        if (!snap) snap = snapshot();
        n.text = ta.value.slice(0, 1000);
        n.at = new Date().toISOString();
      });
      ta.addEventListener("blur", () => {
        if (snap) pushHistory(snap);
        snap = null;
        renderPageList();
      });
      const row = document.createElement("div");
      row.className = "note-actions";
      NOTE_COLORS.forEach(c => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `note-color${c === n.color ? " on" : ""}`;
        b.style.background = c;
        b.setAttribute("aria-label", "رنگ یادداشت");
        b.addEventListener("click", () => {
          remember();
          n.color = c;
          renderPage();
        });
        row.append(b);
      });
      const when = document.createElement("small");
      when.textContent = n.at ? jalaliDateTime(n.at) : "";
      const done = document.createElement("button");
      done.type = "button";
      done.className = "btn btn-soft sm";
      done.textContent = n.done ? "باز شود" : "انجام شد";
      done.addEventListener("click", () => {
        remember();
        n.done = !n.done;
        renderAll();
      });
      const del = document.createElement("button");
      del.type = "button";
      del.className = "icon-btn sm danger";
      del.innerHTML = ICONS.trash;
      del.setAttribute("aria-label", "حذف یادداشت");
      del.addEventListener("click", () => {
        remember();
        page().notes = notes().filter(x => x.id !== n.id);
        state.openNote = null;
        renderAll();
      });
      row.append(when, done, del);
      card.append(ta, row);
      pin.append(card);
      setTimeout(() => n.text || ta.focus({ preventScroll: true }), 0);
    }
    host.append(pin);
  });
}
function addNote(x = 50, y = 50) {
  remember();
  const n = { id: uid(), x, y, text: "", color: NOTE_COLORS[0], done: false, at: new Date().toISOString() };
  notes().push(n);
  state.showNotes = true;
  state.openNote = n.id;
  renderAll();
  showToast("یادداشت اضافه شد؛ در خروجی چاپ نمی‌شود.");
}
function beginNoteDrag(e, n) {
  e.stopPropagation();
  e.preventDefault();
  const start = eventPct(e),
    base = { x: n.x, y: n.y };
  let moved = false;
  const move = ev => {
      const now = eventPct(ev);
      if (!moved && Math.hypot(now[0] - start[0], now[1] - start[1]) < 0.5) return;
      if (!moved) remember();
      moved = true;
      n.x = clamp(base.x + now[0] - start[0], 0, 100);
      n.y = clamp(base.y + now[1] - start[1], 0, 100);
      renderNotes(state.pageSize);
    },
    up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (!moved) {
        state.openNote = state.openNote === n.id ? null : n.id;
        renderNotes(state.pageSize);
      } else scheduleAutosave();
    };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}
function jalaliDateTime(iso) {
  try {
    return new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  } catch {
    return "";
  }
}
// ───── layer editing ─────
function addLayer(kind, extra = {}) {
  const p = page();
  remember();
  const l = newLayer(kind, extra);
  if (kind === "balloon") {
    // Persian reading order: try spots from the top right, take the one that covers other layers least.
    const others = layers(p).filter(x => !isFrameRef(x) && !x.hidden && !x.below),
      cover = (x, y) => others.reduce((s, o) => s + Math.max(0, Math.min(x + l.w, o.x + o.w) - Math.max(x, o.x)) * Math.max(0, Math.min(y + l.h, o.y + o.h) - Math.max(y, o.y)), 0);
    let best = { x: 100 - l.w - 6, y: 5, c: Infinity };
    for (let row = 0; row < 5; row++)
      for (let col = 0; col < 3; col++) {
        const x = clamp(100 - l.w - 6 - col * ((100 - l.w - 12) / 2), 2, 98 - l.w),
          y = 5 + row * 18,
          c = cover(x, y);
        if (c < best.c - 0.01) best = { x, y, c };
      }
    l.x = best.x;
    l.y = best.y;
    l.tail = { x: l.x + l.w * 0.3, y: l.y + l.h + 9 <= 97 ? l.y + l.h + 9 : l.y - 9 };
    if (extra.style === "caption") {
      l.tail = null;
      l.h = 9;
      l.fill = "#fff6d8";
      l.text = "روایت";
    }
    if (extra.style === "shout") {
      l.weight = 900;
      l.text = "آهای!";
    }
    if (extra.style === "thought") l.text = "فکرش را هم نکن…";
    if (extra.style === "whisper") l.text = "آرام…";
  }
  layers(p).push(l);
  state.selectedLayerId = l.id;
  state.selectedPanelId = null;
  if (state.editorTab !== "layers") setEditorTab("layers");
  renderAll();
  return l;
}
// «تصویر شناور» is a floating frame the shape of the picture, with no border and no shadow, on top of the stack.
async function addFloatImages(files, { name = "" } = {}) {
  const list = [...(files || [])].filter(isImageFile);
  if (!list.length) return showToast("فایل تصویری انتخاب نشد.");
  const p = page(),
    u = pageUnits(p);
  remember();
  let last = null,
    n = 0;
  for (const f of list) {
    if (p.panels.length >= MAX_PANELS) {
      showToast("صفحه به سقف فنی ۶۰ قاب رسیده است.");
      break;
    }
    try {
      const im = await imageRecord(f),
        r = im.width / im.height,
        w = clamp(36, 4, 100),
        h = clamp(((w / 100) * u.W) / r / u.H * 100, 4, 90),
        x = clamp(32 + n * 3, 0, 100 - w),
        y = clamp(50 - h / 2 + n * 3, 0, 100 - h);
      last = newPanel(x, y, w, h, "rect", im);
      Object.assign(last, { float: true, floatBorder: 0, floatShadow: 0, unnumbered: true, name: (name || f.name.replace(/\.[^.]+$/, "")).slice(0, 60) });
      p.panels.forEach(q => delete q.order);
      p.panels.push(last);
      syncFrameRefs(p);
      n++;
    } catch (e) {
      showToast(imageError(e, f.name));
    }
  }
  if (last) {
    p.targetCount = p.panels.length;
    state.selectedPanelId = last.id;
    state.selectedLayerId = null;
    if (state.editorTab !== "layers") setEditorTab("layers");
    renderAll();
    showToast(n > 1 ? `${fa(n)} تصویر شناور اضافه شد؛ هر کدام یک قاب شناور بی‌حاشیه است.` : "تصویر شناور اضافه شد: یک قاب شناور بی‌حاشیه. بکشید یا با گوشه‌ها اندازه‌اش را عوض کنید.");
  }
}
// Up / down one step in the stack for the picked frame. A layout frame going up becomes floating (on top).
function frameStackStep(dir) {
  const pn = panel();
  if (!pn) return;
  if (isFloat(pn)) return moveLayer(pn.id, dir);
  if (dir > 0) return setFloat(true, pn.id);
  showToast("قاب‌های چیدمان کنار هم‌اند و چیزی زیرشان نیست جز لایه‌هایی که «زیر قاب‌ها» برده‌اید.");
}
async function setBackground(file) {
  if (!file || !isImageFile(file)) return;
  try {
    const im = await imageRecord(file);
    remember();
    page().background = Object.assign(im, { cover: true, opacity: 100 });
    renderAll();
    showToast("پس‌زمینه گذاشته شد؛ زیر همهٔ قاب‌ها و لایه‌هاست.");
  } catch (e) {
    showToast(imageError(e, file.name));
  }
}
function updateLayer(id, patch, { history = true } = {}) {
  const l = layers().find(x => x.id === id);
  if (!l) return;
  if (history) remember();
  Object.assign(l, patch);
  renderAll();
}
function moveLayer(id, dir) {
  const list = layers(),
    i = list.findIndex(x => x.id === id);
  if (i < 0) return;
  const l = list[i],
    group = list.filter(x => !!x.below === !!l.below),
    gi = group.indexOf(l);
  remember();
  if (dir > 0 && gi === group.length - 1 && l.below) {
    l.below = false;
    list.splice(i, 1);
    const firstAbove = list.findIndex(x => !x.below);
    list.splice(firstAbove < 0 ? list.length : firstAbove, 0, l);
    showToast(isFrameRef(l) ? "قاب رفت روی قاب‌های چیدمان." : "لایه رفت روی قاب‌ها.");
  } else if (dir < 0 && gi === 0 && !l.below) {
    l.below = true;
    list.splice(i, 1);
    const lastBelow = list.map(x => !!x.below).lastIndexOf(true);
    list.splice(lastBelow + 1, 0, l);
    showToast(isFrameRef(l) ? "قاب رفت زیر قاب‌های چیدمان؛ فقط در فاصلهٔ مرزها یا جاهای خالی پیداست." : "لایه رفت زیر قاب‌ها.");
  } else {
    const other = group[gi + (dir > 0 ? 1 : -1)];
    if (!other) return renderAll();
    const j = list.indexOf(other);
    [list[i], list[j]] = [list[j], list[i]];
  }
  renderAll();
}
function toggleBelow(id) {
  const list = layers(),
    l = list.find(x => x.id === id);
  if (!l) return;
  remember();
  list.splice(list.indexOf(l), 1);
  l.below = !l.below;
  if (l.below) list.splice(list.map(x => !!x.below).lastIndexOf(true) + 1, 0, l);
  else list.push(l);
  renderAll();
}
function duplicateLayer(id) {
  const list = layers(),
    l = list.find(x => x.id === id);
  if (!l) return;
  if (isFrameRef(l)) {
    state.selectedPanelId = id;
    return duplicatePanel();
  }
  remember();
  const c = historyClone(l);
  c.id = uid();
  c.x = clamp(c.x + 3, -20, 110);
  c.y = clamp(c.y + 3, -20, 110);
  if (c.tail) c.tail = { x: c.tail.x + 3, y: c.tail.y + 3 };
  list.splice(list.indexOf(l) + 1, 0, c);
  state.selectedLayerId = c.id;
  renderAll();
}
function deleteLayer(id) {
  const p = page(),
    l = layers(p).find(x => x.id === id);
  if (!l) return;
  if (isFrameRef(l)) {
    state.selectedPanelId = id;
    return deletePanel();
  }
  const snap = snapshot();
  p.layers = layers(p).filter(x => x.id !== id);
  state.selectedLayerId = null;
  pushHistory(snap);
  renderAll();
  showToast(`لایهٔ «${l.name}» حذف شد.`, { undo: true });
}
// ───── pointer interaction in the layers step ─────
function beginLayerDrag(e, l, mode, extra = {}) {
  if (e.button !== undefined && e.button !== 0) return;
  e.stopPropagation();
  e.preventDefault();
  const p = page(),
    start = eventPct(e);
  state.selectedLayerId = l.id;
  if (l.locked && mode !== "select") mode = "select";
  const base = clone(l);
  let moved = false;
  state.layerDrag = { id: l.id, mode };
  const move = ev => {
      const now = eventPct(ev);
      if (!moved && Math.hypot(now[0] - start[0], now[1] - start[1]) < 0.3) return;
      if (mode === "select") return;
      if (!moved) remember();
      moved = true;
      state.snapLines = [];
      if (mode === "move") {
        let dx = now[0] - start[0],
          dy = now[1] - start[1];
        // smart guides: page centre and edges, the safe area, and the edges and centres of other layers and frames
        if (state.snap && !ev.altKey) [dx, dy] = smartSnap(p, base, dx, dy, l.id);
        if (ev.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
        l.x = base.x + dx;
        l.y = base.y + dy;
        if (base.tail) l.tail = { x: base.tail.x + dx, y: base.tail.y + dy };
      } else if (mode === "resize") {
        const i = Number(extra.corner),
          sx = i === 1 || i === 2 ? 1 : -1,
          sy = i >= 2 ? 1 : -1,
          C = toPx(p, [base.x + base.w / 2, base.y + base.h / 2]),
          w0 = toPx(p, [base.w, base.h]),
          O = rotatePt(C[0] - (sx * w0[0]) / 2, C[1] - (sy * w0[1]) / 2, C[0], C[1], base.rot),
          P = toPx(p, now),
          loc = rotatePt(P[0], P[1], O[0], O[1], -base.rot),
          min = pageUnits(p).W * 0.02;
        let w = Math.max(min, sx * (loc[0] - O[0])),
          h = Math.max(min, sy * (loc[1] - O[1]));
        const keep = l.kind === "image" ? !ev.shiftKey : ev.shiftKey;
        if (keep) {
          const k = Math.max(w / w0[0], h / w0[1]);
          w = w0[0] * k;
          h = w0[1] * k;
        }
        const c2 = rotatePt(O[0] + (sx * w) / 2, O[1] + (sy * h) / 2, O[0], O[1], base.rot),
          cp = toPct(p, c2),
          sz = toPct(p, [w, h]);
        l.w = sz[0];
        l.h = sz[1];
        l.x = cp[0] - sz[0] / 2;
        l.y = cp[1] - sz[1] / 2;
      } else if (mode === "rotate") {
        const C = toPx(p, [base.x + base.w / 2, base.y + base.h / 2]),
          P = toPx(p, now);
        let a = (Math.atan2(P[1] - C[1], P[0] - C[0]) * 180) / Math.PI + 90;
        a = ((a + 540) % 360) - 180;
        if (ev.shiftKey) a = Math.round(a / 15) * 15;
        else if (Math.abs(a) < 3) a = 0;
        l.rot = +a.toFixed(1);
      } else if (mode === "tail") {
        const C = toPx(p, [base.x + base.w / 2, base.y + base.h / 2]),
          P = toPx(p, now),
          loc = toPct(p, rotatePt(P[0], P[1], C[0], C[1], -base.rot));
        l.tail = { x: clamp(loc[0], -20, 120), y: clamp(loc[1], -20, 120) };
      }
      renderPage();
    },
    up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      state.layerDrag = null;
      state.snapLines = [];
      renderAll();
      if (moved) scheduleAutosave();
    };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  renderAll();
}
function stagePointerLayers(e) {
  if (state.editorTab !== "layers" || e.target.closest(".handle, .frame-toolbar, .note-pin, .panel-number")) return false;
  const pt = eventPct(e),
    hit = stackHitAt(page(), pt[0], pt[1]);
  if (hit?.layer) {
    beginLayerDrag(e, hit.layer, "move");
    return true;
  }
  // a frame on top: its own shell takes the press (select, move) like in the frames step
  if (hit?.frame) {
    if (state.selectedLayerId) state.selectedLayerId = null;
    return false;
  }
  if (state.selectedLayerId || state.selectedPanelId) {
    state.selectedLayerId = null;
    state.selectedPanelId = null;
    renderAll();
  }
  return true;
}
function nudgeLayer(dx, dy) {
  const l = selectedLayer();
  if (!l || l.locked) return;
  remember();
  l.x += dx;
  l.y += dy;
  if (l.tail) l.tail = { x: l.tail.x + dx, y: l.tail.y + dy };
  renderAll();
}
