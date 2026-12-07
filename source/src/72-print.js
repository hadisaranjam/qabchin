// چاپ: برش اضافه (bleed)، علامت برش، شمارهٔ صفحه، حاشیهٔ امن و بررسی‌های پیش از خروجی
// Everything here works on the finished page canvas, so preview, PNG and PDF agree.
const MM = 300 / 25.4; // pixels per millimetre on a 300 dpi page
const BLEED_MM = 3,
  SLUG_MM = 7,
  SAFE_MM = 5;
// Safe area insets in page percent: what a printer may trim, or what a phone's buttons cover on a story.
function safeInsets(p) {
  const pr = PAGE_PRESETS[p.preset] || PAGE_PRESETS.vaziri;
  if (p.preset === "webtoon") return { l: 6, r: 6, t: 13, b: 18, kind: "story" };
  if (isScreenPreset(p.preset)) return { l: 4, r: 4, t: 4, b: 4, kind: "screen" };
  const x = ((SAFE_MM * MM) / pr.width) * 100,
    y = ((SAFE_MM * MM) / pr.height) * 100;
  return { l: x, r: x, t: y, b: y, kind: "print" };
}
function renderSafeGuide() {
  const el = $("#safeGuide");
  if (!el) return;
  const s = safeInsets(page());
  Object.assign(el.style, { left: `${s.l}%`, right: `${s.r}%`, top: `${s.t}%`, bottom: `${s.b}%` });
  el.title = s.kind === "story" ? "ناحیهٔ امن استوری: بالا و پایین زیر دکمه‌های گوشی می‌رود" : s.kind === "print" ? "حاشیهٔ امن ۵ میلی‌متری: متن بیرون از آن ممکن است در برش برود" : "حاشیهٔ امن";
}
// ───── page numbers (folio) ─────
// Persian books open from the right: page 1 is a left-hand page, so odd numbers sit on the left.
function drawFolio(ctx, p, w, h, n, where) {
  if (!where || where === "none") return;
  const pr = PAGE_PRESETS[p.preset] || PAGE_PRESETS.vaziri,
    screen = isScreenPreset(p.preset),
    px = w * (screen ? 0.028 : (9 / 72) * (300 / pr.width)),
    s = safeInsets(p),
    y = h * (1 - Math.max(1.6, s.b * 0.42) / 100),
    side = n % 2 ? "left" : "right",
    x = where === "outer" ? (side === "left" ? (w * s.l) / 100 + px : w - (w * s.r) / 100 - px) : w / 2,
    dark = luminance(p.paper) < 0.45;
  ctx.save();
  ctx.font = `400 ${px}px ${fontStack()}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.direction = "rtl";
  ctx.lineJoin = "round";
  ctx.lineWidth = px * 0.28;
  ctx.strokeStyle = p.paper;
  ctx.strokeText(fa(n), x, y);
  ctx.fillStyle = dark ? "#f4f1ea" : "#1d1f24";
  ctx.fillText(fa(n), x, y);
  ctx.restore();
}
function luminance(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return 1;
  const v = parseInt(m[1], 16),
    ch = s => {
      const c = s / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
  return 0.2126 * ch((v >> 16) & 255) + 0.7152 * ch((v >> 8) & 255) + 0.0722 * ch(v & 255);
}
// ───── bleed and crop marks ─────
// The page is extended by mirroring a 3 mm band of its own edge, which continues pictures that run off the page
// without stretching them. Crop marks sit outside the bleed, in a white slug, as a printer expects.
function withBleed(src, p, marks) {
  const pr = PAGE_PRESETS[p.preset] || PAGE_PRESETS.vaziri,
    w = src.width,
    h = src.height,
    k = w / pr.width,
    b = Math.max(1, Math.round(BLEED_MM * MM * k)),
    m = marks ? Math.round(SLUG_MM * MM * k) : 0,
    o = b + m,
    c = document.createElement("canvas");
  c.width = w + 2 * o;
  c.height = h + 2 * o;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  // copy a band of the edge and flip it across the trim line; (dx, dy) puts its edge row on the line
  const band = (sx, sy, sw, sh, tx, ty, fx, fy, dx, dy) => {
    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(fx, fy);
    ctx.drawImage(src, sx, sy, sw, sh, dx, dy, sw, sh);
    ctx.restore();
  };
  band(0, 0, w, b, o, o, 1, -1, 0, 0);
  band(0, h - b, w, b, o, o + h, 1, -1, 0, -b);
  band(0, 0, b, h, o, o, -1, 1, 0, 0);
  band(w - b, 0, b, h, o + w, o, -1, 1, -b, 0);
  band(0, 0, b, b, o, o, -1, -1, 0, 0);
  band(w - b, 0, b, b, o + w, o, -1, -1, -b, 0);
  band(0, h - b, b, b, o, o + h, -1, -1, 0, -b);
  band(w - b, h - b, b, b, o + w, o + h, -1, -1, -b, -b);
  ctx.drawImage(src, o, o);
  if (marks) {
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = Math.max(1, Math.round(0.25 * (300 / 72) * k));
    const len = m - Math.round(1.5 * MM * k),
      xs = [o, o + w],
      ys = [o, o + h];
    ctx.beginPath();
    for (const x of xs)
      for (const y of ys) {
        const dx = x === o ? -1 : 1,
          dy = y === o ? -1 : 1;
        // horizontal mark on the trim line, outside the bleed
        ctx.moveTo(x + dx * b, y);
        ctx.lineTo(x + dx * (b + len), y);
        // vertical mark
        ctx.moveTo(x, y + dy * b);
        ctx.lineTo(x, y + dy * (b + len));
      }
    ctx.stroke();
  }
  return { canvas: c, trim: { x: o, y: o, w, h }, bleed: { x: m, y: m, w: w + 2 * b, h: h + 2 * b } };
}
// The finished sheet for one page: folio, then bleed and marks. `opts.bleed`: "none" | "bleed" | "marks".
function finishPage(canvas, p, opts = {}) {
  const n = state.pages.indexOf(p) + (Number(opts.folioStart) || 1);
  if (opts.folio && opts.folio !== "none") drawFolio(canvas.getContext("2d"), p, canvas.width, canvas.height, n, opts.folio);
  if (!opts.bleed || opts.bleed === "none" || isScreenPreset(p.preset)) return { canvas, trim: null };
  const out = withBleed(canvas, p, opts.bleed === "marks");
  canvas.width = canvas.height = 0;
  return out;
}
// ───── checks before export (added to the frame and picture checks in 70-export) ─────
function fontAvailable(p, f) {
  if (!f || f === FONT_DEFAULT) return true;
  if (registeredFonts.has(f) || (p.fonts || []).some(x => x.family === f)) return true;
  return systemFonts().includes(f);
}
function layerLabel(l) {
  const t = String(l.text || "").replace(/\s+/g, " ").trim();
  return t ? `«${t.length > 18 ? t.slice(0, 18) + "…" : t}»` : l.name || "متن";
}
function textChecks(p, n) {
  const out = [],
    s = safeInsets(p),
    u = fontUnit(p);
  for (const l of p.layers || []) {
    if (isFrameRef(l) || l.hidden || l.kind === "image") continue;
    const where = `صفحهٔ ${fa(n)}، ${layerLabel(l)}`;
    if (String(l.text || "").trim()) {
      const pr = PAGE_PRESETS[p.preset] || PAGE_PRESETS.vaziri,
        { lay } = layerLayout(l, pr.width, pr.height),
        size = lay.size * u.per,
        min = SCREEN_PRESETS.has(p.preset) ? 22 : 6;
      if (size < min - 0.05) out.push({ pageId: p.id, layerId: l.id, text: `${where}: متن برای کادرش زیاد است و تا ${fmtSize(size)} ${u.label} ریز شد` });
    }
    // rotation is ignored here on purpose: a few degrees never decide whether a line reaches the trim
    if (s.kind !== "screen" && (l.x < s.l - 0.01 || l.y < s.t - 0.01 || l.x + l.w > 100 - s.r + 0.01 || l.y + l.h > 100 - s.b + 0.01))
      out.push({ pageId: p.id, layerId: l.id, text: `${where}: بیرون از ${s.kind === "story" ? "ناحیهٔ امن استوری" : "حاشیهٔ امن ۵ میلی‌متری"}` });
    if (!fontAvailable(p, l.font)) out.push({ pageId: p.id, layerId: l.id, text: `${where}: فونت «${l.font}» روی این دستگاه نیست؛ با خامنه‌ای.ir چاپ می‌شود` });
  }
  return out;
}
// ───── page range: "۳ تا ۸" in the export dialog ─────
function exportRange() {
  const n = state.pages.length,
    a = Math.round(parseNumber($("#exportFrom")?.value)),
    b = Math.round(parseNumber($("#exportTo")?.value));
  const from = clamp(Number.isFinite(a) ? a : 1, 1, n),
    to = clamp(Number.isFinite(b) ? b : n, 1, n);
  return [Math.min(from, to), Math.max(from, to)];
}
