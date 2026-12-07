// لایه‌ها: بالن گفت‌وگو، متن، پس‌زمینه، و جای قاب‌های شناور در پشته؛ هندسهٔ مشترک پیش‌نمایش و خروجی
// Every layer lives in page.layers (bottom → top). `below: true` puts it under the frame block (seen in the
// gutters and through transparent pictures), otherwise it sits above frames and gutters like a balloon should.
// Coordinates are page percent like frames; font sizes are percent of the page width so print and preview match.
const LAYER_KINDS = ["image", "balloon", "text"];
const BALLOON_STYLES = {
  speech: "گفت‌وگو",
  thought: "فکر",
  shout: "فریاد",
  whisper: "نجوا",
  caption: "کادر روایت"
};
const FONT_STACK = '"Khamenei.ir", Vazirmatn, Tahoma, sans-serif';
const FONT_DEFAULT = "Khamenei.ir";
// The name shown for the bundled font; tools/build.cjs writes it into index.html for the font actually shipped.
const BUNDLED_FONT_NAME = document.querySelector('meta[name="app-font"]')?.content || "خامنه‌ای";
const FONT_NAME_RE = /^[\p{L}\p{N} ._-]{1,60}$/u;
// The family a text layer asks for, with the app font behind it for any glyph the chosen font lacks.
function fontStack(font) {
  return font && font !== FONT_DEFAULT && FONT_NAME_RE.test(font) ? `"${font}", ${FONT_STACK}` : FONT_STACK;
}
function newLayer(kind, extra = {}) {
  const base = {
    id: uid(),
    kind,
    name: kind === "image" ? "تصویر شناور" : kind === "balloon" ? "بالن" : "متن",
    x: 30,
    y: 30,
    w: 40,
    h: 18,
    rot: 0,
    opacity: 100,
    hidden: false,
    locked: false,
    below: false
  };
  if (kind === "balloon")
    Object.assign(base, {
      style: "speech",
      text: "متن گفت‌وگو",
      fontSize: 3.2,
      weight: 700,
      color: "#111111",
      fill: "#ffffff",
      stroke: "#111111",
      strokeW: 0.32,
      tail: { x: 38, y: 58 }
    });
  if (kind === "text")
    Object.assign(base, { text: "متن", fontSize: 4.2, weight: 900, color: "#111111", outline: "#ffffff", outlineW: 0, align: "center", h: 10 });
  return Object.assign(base, extra);
}
// Sanitises a layer coming from a file, the library or the cloud. Unknown fields are dropped.
function cleanLayer(raw, rep) {
  if (raw && typeof raw === "object" && raw.kind === "frame" && typeof raw.id === "string" && raw.id)
    return { kind: "frame", id: raw.id.slice(0, 64), below: !!raw.below };
  if (!raw || typeof raw !== "object" || !LAYER_KINDS.includes(raw.kind)) return null;
  const l = newLayer(raw.kind);
  l.id = typeof raw.id === "string" && raw.id ? raw.id.slice(0, 64) : uid();
  l.name = String(raw.name || l.name).slice(0, 60);
  l.x = num(raw.x, l.x, -50, 150);
  l.y = num(raw.y, l.y, -50, 150);
  l.w = num(raw.w, l.w, 1, 200);
  l.h = num(raw.h, l.h, 1, 200);
  l.rot = num(raw.rot, 0, -180, 180);
  l.opacity = num(raw.opacity, 100, 5, 100);
  l.hidden = !!raw.hidden;
  l.locked = !!raw.locked;
  l.below = !!raw.below;
  if (l.kind === "image") {
    const im = cleanImage(raw.image, rep);
    if (!im) return null;
    l.image = im;
  } else {
    l.text = String(raw.text ?? "").slice(0, 2000);
    l.fontSize = num(raw.fontSize, l.fontSize, 0.6, 30);
    l.weight = [400, 700, 900].includes(Number(raw.weight)) ? Number(raw.weight) : l.weight;
    l.color = HEX.test(raw.color) ? raw.color : l.color;
    if (typeof raw.font === "string" && raw.font !== FONT_DEFAULT && FONT_NAME_RE.test(raw.font)) l.font = raw.font;
  }
  if (l.kind === "balloon") {
    l.style = BALLOON_STYLES[raw.style] ? raw.style : "speech";
    l.fill = HEX.test(raw.fill) ? raw.fill : l.fill;
    l.stroke = HEX.test(raw.stroke) ? raw.stroke : l.stroke;
    l.strokeW = num(raw.strokeW, l.strokeW, 0, 3);
    l.tail = raw.tail && typeof raw.tail === "object" ? { x: num(raw.tail.x, l.x, -50, 150), y: num(raw.tail.y, l.y, -50, 150) } : null;
  }
  if (l.kind === "text") {
    l.outline = HEX.test(raw.outline) ? raw.outline : l.outline;
    l.outlineW = num(raw.outlineW, 0, 0, 3);
  }
  if (l.kind !== "image") {
    if (raw.align === "right" || raw.align === "left") l.align = raw.align;
    else delete l.align;
    if (Number.isFinite(Number(raw.lineH)) && raw.lineH !== null && Math.abs(Number(raw.lineH) - LINE_GAP) > 0.001) l.lineH = num(raw.lineH, LINE_GAP, 1, 2.4);
  }
  return l;
}
function cleanBackground(raw, rep) {
  if (!raw || typeof raw !== "object") return null;
  const im = cleanImage(raw, rep);
  if (!im) return null;
  return Object.assign(im, { cover: raw.cover !== false, opacity: num(raw.opacity, 100, 5, 100) });
}
// ───── text layout, shared by preview (SVG) and export (canvas) ─────
let measureCtx = null;
function measureText(s, px, weight, font) {
  if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
  measureCtx.font = `${weight} ${px}px ${fontStack(font)}`;
  measureCtx.direction = "rtl";
  return measureCtx.measureText(s).width;
}
// Breaks text into lines inside maxW (all values at a fixed reference width of 1000 px, scaled afterwards, so the
// preview and a 600 dpi export wrap at exactly the same words). Shrinks the font when the text does not fit.
// `aspect` is page height / page width: box heights are page-height percent, font sizes page-width percent.
// `gap` is the line height as a multiple of the font size.
const LINE_GAP = 1.45;
const TEXT_ALIGNS = ["right", "center", "left"];
// Text of a layer laid out for a W×H page (both renderers and the checks use this one call).
function layerLayout(l, W, H) {
  const box = textBox(l);
  return { box, lay: layoutText(l.text, { fontSize: l.fontSize, weight: l.weight, boxW: box.w, boxH: box.h, font: l.font, aspect: H / W, gap: l.lineH || LINE_GAP }) };
}
// x of a line for the alignment, and the anchor each renderer needs (canvas: absolute; SVG in RTL: start = right)
function textAnchor(l, box, W) {
  const a = TEXT_ALIGNS.includes(l.align) ? l.align : "center";
  return { a, x: (a === "right" ? box.x + box.w : a === "left" ? box.x : box.x + box.w / 2) / 100 * W, canvas: a, svg: a === "right" ? "start" : a === "left" ? "end" : "middle" };
}
function layoutText(text, { fontSize, weight, boxW, boxH, shrink = true, font = "", aspect = 1, gap = LINE_GAP }) {
  const REF = 1000;
  let px = (fontSize / 100) * REF;
  const maxW = (boxW / 100) * REF,
    maxH = (boxH / 100) * REF * aspect;
  const wrap = size => {
    const lines = [];
    for (const para of String(text || "").split("\n")) {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) {
        lines.push("");
        continue;
      }
      let cur = words[0];
      for (const w of words.slice(1)) {
        const next = cur + " " + w;
        if (measureText(next, size, weight, font) <= maxW) cur = next;
        else {
          lines.push(cur);
          cur = w;
        }
      }
      lines.push(cur);
    }
    return lines;
  };
  let lines = wrap(px);
  const fits = (ls, size) => ls.length * size * gap <= maxH && ls.every(s => measureText(s, size, weight, font) <= maxW * 1.02);
  if (shrink) for (let i = 0; i < 30 && !fits(lines, px) && px > (fontSize / 100) * REF * 0.35; i++) lines = wrap((px *= 0.93));
  return { lines, size: (px / REF) * 100, lineH: ((px * gap) / REF) * 100 };
}
// Box where the text of a balloon goes (page percent, unrotated).
function textBox(l) {
  if (l.kind === "text") return { x: l.x, y: l.y, w: l.w, h: l.h };
  const k = l.style === "caption" ? 0.88 : l.style === "shout" ? 0.62 : l.style === "thought" ? 0.66 : 0.72;
  return { x: l.x + (l.w * (1 - k)) / 2, y: l.y + (l.h * (1 - k * 0.92)) / 2, w: l.w * k, h: l.h * k * 0.92 };
}
// ───── balloon outline as an SVG path in pixel space (W×H page). Path2D reads the same string for export. ─────
function balloonPath(l, W, H) {
  const sx = W / 100,
    sy = H / 100,
    cx = (l.x + l.w / 2) * sx,
    cy = (l.y + l.h / 2) * sy,
    rx = (l.w / 2) * sx,
    ry = (l.h / 2) * sy,
    f = n => +n.toFixed(2),
    P = (a, k = 1) => [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k];
  if (l.style === "caption") {
    const x = l.x * sx,
      y = l.y * sy,
      w = l.w * sx,
      h = l.h * sy,
      r = Math.min(w, h) * 0.06;
    return `M${f(x + r)} ${f(y)}H${f(x + w - r)}Q${f(x + w)} ${f(y)} ${f(x + w)} ${f(y + r)}V${f(y + h - r)}Q${f(x + w)} ${f(y + h)} ${f(x + w - r)} ${f(y + h)}H${f(x + r)}Q${f(x)} ${f(y + h)} ${f(x)} ${f(y + h - r)}V${f(y + r)}Q${f(x)} ${f(y)} ${f(x + r)} ${f(y)}Z`;
  }
  // the tail is aimed at the tail point but leaves the outline in the direction of that point, in local
  // (rotation-free) coordinates; the whole group is rotated together by the caller.
  const tail = l.tail && l.style !== "caption" ? [l.tail.x * sx, l.tail.y * sy] : null,
    ta = tail ? Math.atan2((tail[1] - cy) / ry, (tail[0] - cx) / rx) : 0,
    inside = tail ? ((tail[0] - cx) / rx) ** 2 + ((tail[1] - cy) / ry) ** 2 < 1.05 : true,
    half = 0.2,
    N = 160,
    norm = a => Math.atan2(Math.sin(a), Math.cos(a)),
    inWedge = a => tail && !inside && Math.abs(norm(a - ta)) < half;
  if (l.style === "thought") {
    const bumps = Math.max(9, Math.round((rx + ry) / Math.max(6, Math.min(rx, ry) * 0.33))),
      parts = [];
    for (let i = 0; i <= bumps; i++) {
      const a = (i / bumps) * Math.PI * 2,
        p = P(a, 0.9);
      if (!i) parts.push(`M${f(p[0])} ${f(p[1])}`);
      else {
        const m = (a + ((i - 1) / bumps) * Math.PI * 2) / 2,
          c = P(m, 1.13);
        parts.push(`Q${f(c[0])} ${f(c[1])} ${f(p[0])} ${f(p[1])}`);
      }
    }
    parts.push("Z");
    if (tail && !inside) {
      const start = P(ta, 1.02);
      for (let k = 1; k <= 3; k++) {
        const t = k / 3.4,
          x = start[0] + (tail[0] - start[0]) * t,
          y = start[1] + (tail[1] - start[1]) * t,
          r = Math.max(2, Math.min(rx, ry) * (0.16 - k * 0.035));
        parts.push(`M${f(x + r)} ${f(y)}A${f(r)} ${f(r)} 0 1 0 ${f(x - r)} ${f(y)}A${f(r)} ${f(r)} 0 1 0 ${f(x + r)} ${f(y)}Z`);
      }
    }
    return parts.join("");
  }
  const pts = [];
  let tipAt = -1;
  for (let i = 0; i < N; i++) {
    const a = ta + half + (i / N) * (Math.PI * 2 - 2 * half);
    if (l.style === "shout") {
      const spike = i % 8 < 4 ? 1.08 : 0.86;
      pts.push(P(a, i % 4 === 0 ? spike : (spike + 0.97) / 2));
    } else pts.push(P(a));
  }
  if (tail && !inside) {
    tipAt = pts.length;
    pts.push(tail);
  } else {
    // no tail: close the ellipse over the wedge too
    for (let i = 0; i <= 10; i++) pts.push(P(ta - half + (i / 10) * 2 * half));
  }
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) {
    if (i === tipAt && l.style !== "shout") {
      // curved tail: both sides bend slightly, which reads as a hand-drawn comic tail
      const a = pts[i - 1],
        b = pts[0],
        t = pts[i],
        c1 = [(a[0] + t[0]) / 2 + (cx - (a[0] + t[0]) / 2) * 0.12, (a[1] + t[1]) / 2 + (cy - (a[1] + t[1]) / 2) * 0.12],
        c2 = [(b[0] + t[0]) / 2 + (cx - (b[0] + t[0]) / 2) * 0.05, (b[1] + t[1]) / 2 + (cy - (b[1] + t[1]) / 2) * 0.05];
      d += `Q${f(c1[0])} ${f(c1[1])} ${f(t[0])} ${f(t[1])}Q${f(c2[0])} ${f(c2[1])} ${f(b[0])} ${f(b[1])}`;
      continue;
    }
    d += `L${f(pts[i][0])} ${f(pts[i][1])}`;
  }
  return d + "Z";
}
// Draws one vector layer (balloon or text) on a 2D canvas the size of the page.
function drawVectorLayer(ctx, l, W, H) {
  const sx = W / 100,
    cx = (l.x + l.w / 2) * sx,
    cy = (l.y + l.h / 2) * (H / 100);
  ctx.save();
  ctx.globalAlpha = l.opacity / 100;
  ctx.translate(cx, cy);
  ctx.rotate((l.rot * Math.PI) / 180);
  ctx.translate(-cx, -cy);
  if (l.kind === "balloon") {
    const path = new Path2D(balloonPath(l, W, H));
    ctx.fillStyle = l.fill;
    ctx.fill(path, "nonzero");
    if (l.strokeW > 0) {
      ctx.lineWidth = (l.strokeW / 100) * W;
      ctx.lineJoin = "round";
      ctx.strokeStyle = l.stroke;
      if (l.style === "whisper") ctx.setLineDash([ctx.lineWidth * 3, ctx.lineWidth * 2.2]);
      ctx.stroke(path);
      ctx.setLineDash([]);
    }
  }
  const { box, lay } = layerLayout(l, W, H),
    px = (lay.size / 100) * W,
    lh = (lay.lineH / 100) * W,
    top = (box.y / 100) * H + ((box.h / 100) * H - lay.lines.length * lh) / 2,
    anchor = textAnchor(l, box, W);
  ctx.font = `${l.weight} ${px}px ${fontStack(l.font)}`;
  ctx.direction = "rtl";
  ctx.textBaseline = "middle";
  ctx.textAlign = anchor.canvas;
  const tx = anchor.x;
  lay.lines.forEach((s, i) => {
    const ty = top + lh * (i + 0.5);
    if (l.kind === "text" && l.outlineW > 0) {
      ctx.lineWidth = (l.outlineW / 100) * W;
      ctx.lineJoin = "round";
      ctx.strokeStyle = l.outline;
      ctx.strokeText(s, tx, ty);
    }
    ctx.fillStyle = l.color;
    ctx.fillText(s, tx, ty);
  });
  ctx.restore();
}
// Image layers: the picture fills its box (no crop), rotated around the centre.
function drawImageLayerOn(ctx, l, im, W, H) {
  const x = (l.x / 100) * W,
    y = (l.y / 100) * H,
    w = (l.w / 100) * W,
    h = (l.h / 100) * H;
  ctx.save();
  ctx.globalAlpha = l.opacity / 100;
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate((l.rot * Math.PI) / 180);
  ctx.scale(l.image.flipX ? -1 : 1, 1);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(im, -w / 2, -h / 2, w, h);
  ctx.restore();
}
// Background picture: covers (or fits inside) the whole page, under everything.
function backgroundRect(bg, W, H) {
  const r = bg.width / bg.height,
    pr = W / H,
    cover = bg.cover !== false,
    wide = r > pr;
  const w = cover === wide ? H * r : W,
    h = cover === wide ? H : W / r;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}
// Default position of a frame's number (page percent); the user can drag it and the offset is kept per frame.
function numberSpot(p, pn) {
  const own = p.numberSpots?.[pn.id];
  if (own && Number.isFinite(own.x) && Number.isFinite(own.y)) return own;
  const poly = shapePolygon(pn),
    v = lockBadgePosition(poly);
  return { x: pn.x + v[0] * pn.w, y: pn.y + v[1] * pn.h };
}
function drawFrameNumbers(ctx, p, W, H) {
  const r = Math.max(10, W * 0.016);
  ctx.save();
  ctx.font = `900 ${r * 1.15}px ${FONT_STACK}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.direction = "rtl";
  numberedOrder(p).forEach((pn, i) => {
    const s = numberSpot(p, pn),
      x = (s.x / 100) * W,
      y = (s.y / 100) * H;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = "#111827";
    ctx.fill();
    ctx.lineWidth = r * 0.16;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(fa(i + 1), x, y + r * 0.06);
  });
  ctx.restore();
}

// ───── fonts: the app font, fonts installed on this computer, and font files added to the book ─────
// A font file added by the user travels with the page that uses it (page.fonts), so saving, the library, the
// cloud and page copies keep it without a separate store. All pages' files are registered once per session.
const FONT_PREFIX = /^data:(font\/(ttf|otf|woff2?|sfnt)|application\/(font-woff2?|x-font-(ttf|otf|woff)|font-sfnt|vnd\.ms-opentype|octet-stream));base64,/;
const registeredFonts = new Map();
function cleanFonts(raw) {
  return (Array.isArray(raw) ? raw.slice(0, 20) : [])
    .filter(f => f && typeof f.family === "string" && FONT_NAME_RE.test(f.family) && f.family !== FONT_DEFAULT && typeof f.src === "string" && FONT_PREFIX.test(f.src) && f.src.length < 12e6)
    .map(f => ({ family: f.family, src: f.src }));
}
function registerFont(f) {
  if (registeredFonts.has(f.family)) return registeredFonts.get(f.family);
  let face = null;
  try {
    face = new FontFace(f.family, `url(${f.src})`);
    document.fonts.add(face);
    face.load().catch(() => null);
  } catch {
    face = null;
  }
  registeredFonts.set(f.family, face);
  return face;
}
function bookFonts() {
  const out = new Map();
  for (const p of state.pages) for (const f of p.fonts || []) if (!out.has(f.family)) out.set(f.family, f);
  return out;
}
function registerBookFonts() {
  for (const f of bookFonts().values()) registerFont(f);
}
// A page that uses a book font carries its file.
function ensurePageFont(p, family) {
  if (!family || family === FONT_DEFAULT) return;
  const f = bookFonts().get(family);
  if (!f) return;
  if (!Array.isArray(p.fonts)) p.fonts = [];
  if (!p.fonts.some(x => x.family === family)) p.fonts.push({ family: f.family, src: f.src });
}
function prunePageFonts(p) {
  if (!p.fonts?.length) return;
  const used = new Set((p.layers || []).map(l => l.font).filter(Boolean));
  p.fonts = p.fonts.filter(f => used.has(f.family));
}
// Fonts installed on this computer, found by measuring: a family that is really there changes the width of a
// Persian sample against two different fallbacks. Names only; nothing is read from the disk.
const SYSTEM_FONT_CANDIDATES = ["Vazirmatn", "Vazir", "Sahel", "Samim", "Shabnam", "Tanha", "Parastoo", "Gandom", "Lalezar", "Estedad", "Dana", "Yekan Bakh", "IRANSansX", "IRANSans", "IRANYekan", "IRANSansWeb", "B Nazanin", "B Titr", "B Yekan", "B Lotus", "B Mitra", "B Zar", "B Koodak", "B Homa", "B Traffic", "B Roya", "B Compset", "B Jadid", "B Elham", "B Fantezy", "IranNastaliq", "IranNastaliq-Web", "Nazanin", "Lotus", "Mitra", "Titr", "Zar", "Noto Naskh Arabic", "Noto Sans Arabic", "Noto Kufi Arabic", "Amiri", "Scheherazade New", "Markazi Text", "Lateef", "Harmattan", "Segoe UI", "Tahoma", "Arial", "Times New Roman", "Calibri", "Microsoft Sans Serif", "Traditional Arabic", "Simplified Arabic", "Arabic Typesetting", "Sakkal Majalla", "Geeza Pro", "Al Nile", "Baghdad", "Damascus", "Nadeem", "Farah", "Waseem"];
let systemFontCache = null;
function systemFonts() {
  if (systemFontCache) return systemFontCache;
  const c = document.createElement("canvas").getContext("2d"),
    sample = "قاب‌چین کمیک فارسی ۱۲۳ گچپژ",
    width = f => {
      c.font = `40px ${f}`;
      return c.measureText(sample).width;
    },
    base = ["monospace", "serif", "sans-serif"].map(width);
  systemFontCache = SYSTEM_FONT_CANDIDATES.filter(name => !registeredFonts.has(name) && ["monospace", "serif", "sans-serif"].some((b, i) => Math.abs(width(`"${name}", ${b}`) - base[i]) > 0.5));
  return systemFontCache;
}
// Waits for every face this page's text needs, so the first export is not drawn with a fallback.
async function loadPageFonts(p) {
  if (!document.fonts?.load) return;
  registerBookFonts();
  const fams = new Set([FONT_DEFAULT, ...(p.layers || []).map(l => l.font).filter(Boolean)]);
  const jobs = [];
  for (const fam of fams) for (const wt of [400, 700, 900]) jobs.push(document.fonts.load(`${wt} 20px "${fam}"`, "قاب").catch(() => null));
  await Promise.all(jobs);
}
