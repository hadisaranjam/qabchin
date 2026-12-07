// جلوه‌های طراحی: خط کمیک، هافتون، نقاشی و برعکس (نرم‌کردن)
// They run on pixels after the colour look. The same function draws the preview (on a reduced copy) and the
// export (full size), scaled by the picture width so a preview looks like the print.
function boxBlur(src, w, h, r) {
  if (r < 1) return src;
  const tmp = new Float32Array(src.length),
    out = new Float32Array(src.length),
    win = r * 2 + 1;
  for (let y = 0; y < h; y++) {
    for (let c = 0; c < 3; c++) {
      let acc = 0;
      for (let x = -r; x <= r; x++) acc += src[(y * w + clamp(x, 0, w - 1)) * 4 + c];
      for (let x = 0; x < w; x++) {
        tmp[(y * w + x) * 4 + c] = acc / win;
        acc += src[(y * w + Math.min(w - 1, x + r + 1)) * 4 + c] - src[(y * w + Math.max(0, x - r)) * 4 + c];
      }
    }
  }
  for (let x = 0; x < w; x++) {
    for (let c = 0; c < 3; c++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += tmp[(clamp(y, 0, h - 1) * w + x) * 4 + c];
      for (let y = 0; y < h; y++) {
        out[(y * w + x) * 4 + c] = acc / win;
        acc += tmp[(Math.min(h - 1, y + r + 1) * w + x) * 4 + c] - tmp[(Math.max(0, y - r) * w + x) * 4 + c];
      }
    }
  }
  for (let i = 3; i < src.length; i += 4) out[i] = src[i];
  return out;
}
function lumaOf(d, w, h) {
  const L = new Float32Array(w * h);
  for (let i = 0, j = 0; j < L.length; i += 4, j++) L[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return L;
}
function sobel(L, w, h) {
  const E = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x,
        gx = -L[i - w - 1] - 2 * L[i - 1] - L[i + w - 1] + L[i - w + 1] + 2 * L[i + 1] + L[i + w + 1],
        gy = -L[i - w - 1] - 2 * L[i - w] - L[i - w + 1] + L[i + w - 1] + 2 * L[i + w] + L[i + w + 1];
      E[i] = Math.sqrt(gx * gx + gy * gy);
    }
  return E;
}
// Applies look.fx to a canvas in place. amount 0..100; the scale keeps dot and line sizes proportional to the
// picture, so a 1000 px preview and a 4000 px export look the same.
function applyFx(canvas, look) {
  const fx = look?.fx || "none",
    t = clamp((look?.fxAmount || 0) / 100, 0, 1);
  if (fx === "none" || t <= 0) return canvas;
  const w = canvas.width,
    h = canvas.height,
    ctx = canvas.getContext("2d", { willReadFrequently: true }),
    k = Math.max(0.5, w / 1000);
  if (fx === "halftone") {
    const src = ctx.getImageData(0, 0, w, h).data,
      cell = Math.max(3, Math.round((5 + 11 * t) * k)),
      ink = document.createElement("canvas");
    ink.width = w;
    ink.height = h;
    const ic = ink.getContext("2d");
    ic.fillStyle = "#fbf8f1";
    ic.fillRect(0, 0, w, h);
    for (let y = 0, row = 0; y < h + cell; y += cell * 0.866, row++)
      for (let x = row % 2 ? cell / 2 : 0; x < w + cell; x += cell) {
        const px = clamp(Math.round(x), 0, w - 1),
          py = clamp(Math.round(y), 0, h - 1),
          i = (py * w + px) * 4,
          r = src[i],
          g = src[i + 1],
          b = src[i + 2],
          dark = 1 - (0.299 * r + 0.587 * g + 0.114 * b) / 255,
          rad = (cell / 2) * 1.18 * Math.sqrt(clamp(dark * 1.08 + 0.04, 0, 1));
        if (rad < 0.35) continue;
        // dots take the local colour, a little deeper, like a printed pop-art screen
        ic.fillStyle = `rgb(${Math.round(r * 0.82)},${Math.round(g * 0.82)},${Math.round(b * 0.82)})`;
        ic.beginPath();
        ic.arc(x, y, rad, 0, Math.PI * 2);
        ic.fill();
      }
    ctx.save();
    ctx.globalAlpha = 0.35 + 0.65 * t;
    ctx.drawImage(ink, 0, 0);
    ctx.restore();
    ink.width = ink.height = 0;
    return canvas;
  }
  const data = ctx.getImageData(0, 0, w, h),
    d = data.data;
  if (fx === "soft") {
    // the reverse of comic: removes harsh lines and noise, lowers micro-contrast
    const r = Math.max(1, Math.round((1 + 3 * t) * k)),
      blur = boxBlur(d, w, h, r),
      L = lumaOf(d, w, h),
      E = sobel(L, w, h);
    for (let j = 0, i = 0; j < L.length; j++, i += 4) {
      const edge = clamp(E[j] / 320, 0, 1),
        m = t * (0.85 - 0.5 * edge);
      for (let c = 0; c < 3; c++) d[i + c] = d[i + c] * (1 - m) + blur[i + c] * m;
    }
    ctx.putImageData(data, 0, 0);
    return canvas;
  }
  const smooth = boxBlur(d, w, h, Math.max(1, Math.round((fx === "paint" ? 1 + 3 * t : 1) * k)));
  if (fx === "paint") {
    const levels = Math.round(14 - 8 * t),
      q = v => Math.round((v / 255) * (levels - 1)) * (255 / (levels - 1));
    for (let i = 0; i < d.length; i += 4) {
      const r = q(smooth[i]),
        g = q(smooth[i + 1]),
        b = q(smooth[i + 2]),
        avg = (r + g + b) / 3,
        sat = 1 + 0.35 * t;
      d[i] = d[i] * (1 - t) + clamp(avg + (r - avg) * sat, 0, 255) * t;
      d[i + 1] = d[i + 1] * (1 - t) + clamp(avg + (g - avg) * sat, 0, 255) * t;
      d[i + 2] = d[i + 2] * (1 - t) + clamp(avg + (b - avg) * sat, 0, 255) * t;
    }
    ctx.putImageData(data, 0, 0);
    return canvas;
  }
  // ink: flat colour areas plus dark contour lines, the look of an inked comic panel
  const levels = Math.round(9 - 5 * t),
    q = v => Math.round((v / 255) * (levels - 1)) * (255 / (levels - 1)),
    L = new Float32Array(w * h);
  for (let j = 0, i = 0; j < L.length; j++, i += 4) L[j] = 0.299 * smooth[i] + 0.587 * smooth[i + 1] + 0.114 * smooth[i + 2];
  const E = sobel(L, w, h),
    lo = 60 - 25 * t,
    hi = 170 - 60 * t;
  for (let j = 0, i = 0; j < L.length; j++, i += 4) {
    const line = clamp((E[j] - lo) / (hi - lo), 0, 1) * (0.55 + 0.45 * t);
    for (let c = 0; c < 3; c++) {
      const flat = q(smooth[i + c]),
        mixed = d[i + c] * (1 - t) + flat * t;
      d[i + c] = mixed * (1 - line);
    }
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}
const hasFx = look => !!look && look.fx && look.fx !== "none" && look.fxAmount > 0;
// Preview cache: a reduced copy with colour and effect baked in. Keyed by picture + look, computed off the
// pointer path and swapped in when ready.
const fxCache = new Map(),
  fxPending = new Set();
function fxKey(im, look) {
  return `${im.assetId || hashString(im.dataUrl.slice(0, 2000))}|${JSON.stringify(normalizeLook(look))}`;
}
function fxPreviewUrl(im, look) {
  const key = fxKey(im, look);
  if (fxCache.has(key)) return fxCache.get(key);
  if (!fxPending.has(key)) {
    fxPending.add(key);
    setTimeout(async () => {
      try {
        const img = await loadImage(im.dataUrl),
          s = Math.min(1, 1100 / Math.max(img.naturalWidth, img.naturalHeight)),
          c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.naturalWidth * s));
        c.height = Math.max(1, Math.round(img.naturalHeight * s));
        const ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const colored = lookedImage(c, look);
        applyFx(colored, look);
        const blob = await new Promise(r => colored.toBlob(r, "image/jpeg", 0.9));
        if (fxCache.size > 40) {
          const [k0, u0] = fxCache.entries().next().value;
          URL.revokeObjectURL(u0);
          fxCache.delete(k0);
        }
        fxCache.set(key, URL.createObjectURL(blob));
        renderPage();
      } catch (e) {
        console.warn("fx preview", e);
      } finally {
        fxPending.delete(key);
      }
    }, 30);
  }
  return null;
}
