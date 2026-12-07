// خروجی PNG با ۳۰۰dpi، ZIP و PDF
// Safari before 18 ignores ctx.filter, which silently dropped colour looks from exports.
// Feature-detect it; the pixel path below follows the CSS filter formulas (sRGB, clamped after each step).
function canvasFilterWorks(ctx) {
  if (document.documentElement.dataset.testPixelLook === "1") return false;
  if (!("filter" in ctx)) return false;
  const old = ctx.filter;
  ctx.filter = "brightness(50%)";
  const ok = ctx.filter === "brightness(50%)";
  ctx.filter = old;
  return ok;
}
function lookMatrix(look) {
  const x = normalizeLook(look),
    mul = (a, b) => a.map((row, i) => [0, 1, 2].map(j => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j])),
    s = x.saturation / 100,
    th = (x.hue * Math.PI) / 180,
    c = Math.cos(th),
    n = Math.sin(th),
    g = 1 - x.mono / 100;
  const sat = [
      [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s],
      [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s],
      [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s]
    ],
    hue = [
      [0.213 + c * 0.787 - n * 0.213, 0.715 - c * 0.715 - n * 0.715, 0.072 - c * 0.072 + n * 0.928],
      [0.213 - c * 0.213 + n * 0.143, 0.715 + c * 0.285 + n * 0.14, 0.072 - c * 0.072 - n * 0.283],
      [0.213 - c * 0.213 - n * 0.787, 0.715 - c * 0.715 + n * 0.715, 0.072 + c * 0.928 + n * 0.072]
    ],
    gray = [
      [0.2126 + 0.7874 * g, 0.7152 - 0.7152 * g, 0.0722 - 0.0722 * g],
      [0.2126 - 0.2126 * g, 0.7152 + 0.2848 * g, 0.0722 - 0.0722 * g],
      [0.2126 - 0.2126 * g, 0.7152 - 0.7152 * g, 0.0722 + 0.9278 * g]
    ];
  return { b: x.brightness / 100, k: x.contrast / 100, sat, hue, gray, mul };
}
function lookedImage(im, look) {
  const w = im.naturalWidth || im.width,
    h = im.naturalHeight || im.height,
    c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(im, 0, 0);
  const m = lookMatrix(look),
    identity = m.b === 1 && m.k === 1 && m.sat[0][0] === 1 && m.hue[0][0] === 1 && m.gray[0][0] === 1;
  if (identity) return c;
  const data = ctx.getImageData(0, 0, w, h),
    d = data.data,
    kb = 0.5 - 0.5 * m.k,
    cl = v => (v < 0 ? 0 : v > 1 ? 1 : v),
    apply = (M, r, g, b) => [cl(M[0][0] * r + M[0][1] * g + M[0][2] * b), cl(M[1][0] * r + M[1][1] * g + M[1][2] * b), cl(M[2][0] * r + M[2][1] * g + M[2][2] * b)];
  for (let i = 0; i < d.length; i += 4) {
    let r = cl((d[i] / 255) * m.b),
      g = cl((d[i + 1] / 255) * m.b),
      b = cl((d[i + 2] / 255) * m.b);
    r = cl(r * m.k + kb);
    g = cl(g * m.k + kb);
    b = cl(b * m.k + kb);
    [r, g, b] = apply(m.sat, r, g, b);
    [r, g, b] = apply(m.hue, r, g, b);
    [r, g, b] = apply(m.gray, r, g, b);
    d[i] = Math.round(r * 255);
    d[i + 1] = Math.round(g * 255);
    d[i + 2] = Math.round(b * 255);
  }
  ctx.putImageData(data, 0, 0);
  return c;
}
// Effects are computed at the size the picture is actually printed (never above its own pixels).
function fxSource(im, look, pl) {
  const nw = im.naturalWidth || im.width,
    nh = im.naturalHeight || im.height,
    s = Math.min(1, Math.max(pl.drawW / nw, pl.drawH / nh)),
    c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(nw * s));
  c.height = Math.max(1, Math.round(nh * s));
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(im, 0, 0, c.width, c.height);
  const out = lookedImage(c, look);
  if (out !== c) c.width = c.height = 0;
  return applyFx(out, look);
}
async function drawPage(p, outW = null, { numbers = false } = {}) {
  const pr = PAGE_PRESETS[p.preset] || PAGE_PRESETS.a4,
    w = outW || pr.width,
    h = Math.round((w * pr.height) / pr.width),
    c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  let ctx = c.getContext("2d");
  syncFrameRefs(p);
  ctx.fillStyle = p.paper;
  ctx.fillRect(0, 0, w, h);
  await loadPageFonts(p);
  if (p.background?.dataUrl) {
    const im = await loadImage(p.background.dataUrl),
      r = backgroundRect(p.background, w, h);
    ctx.save();
    ctx.globalAlpha = (p.background.opacity ?? 100) / 100;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(im, r.x, r.y, r.w, r.h);
    ctx.restore();
  }
  const k = w / pageBase(pr),
    order = drawOrder(p),
    tracePath = (pn, poly) => {
      const x = (pn.x / 100) * w,
        y = (pn.y / 100) * h,
        pw = (pn.w / 100) * w,
        ph = (pn.h / 100) * h;
      ctx.beginPath();
      poly.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * pw, y + py * ph) : ctx.moveTo(x + px * pw, y + py * ph)));
      ctx.closePath();
    };
  const drawContent = async pn => {
    const x = (pn.x / 100) * w,
      y = (pn.y / 100) * h,
      pw = (pn.w / 100) * w,
      ph = (pn.h / 100) * h,
      poly = shapePolygon(pn);
    ctx.save();
    tracePath(pn, poly);
    ctx.clip();
    // Under a photo a layout frame shows the paper colour (transparent PNG/WebP), exactly like the preview.
    // A floating frame with a picture stays see-through, so a transparent balloon or cut-out keeps its shape.
    const fill = frameFill(pn);
    if (fill || !(pn.image && isFloat(pn))) {
      ctx.fillStyle = fill || (pn.image || state.exportEmpty !== "dark" ? p.paper : "#121820");
      ctx.fillRect(x, y, pw, ph);
    }
    if (pn.image) {
      const im = await loadImage(pn.image.dataUrl),
        pl = mediaPlacement(pn.image, pw, ph),
        look = effectiveLook(p, pn),
        source = hasFx(look) ? fxSource(im, look, pl) : canvasFilterWorks(ctx) ? im : lookedImage(im, look);
      ctx.save();
      if (source === im) ctx.filter = lookFilter(look);
      ctx.translate(x + pl.x + pl.drawW / 2, y + pl.y + pl.drawH / 2);
      ctx.rotate((pl.rotation * Math.PI) / 180);
      ctx.scale(pn.image.flipX ? -1 : 1, pn.image.flipY ? -1 : 1);
      ctx.drawImage(source, -pl.drawW / 2, -pl.drawH / 2, pl.drawW, pl.drawH);
      ctx.restore();
      if (source !== im) source.width = source.height = 0;
    }
    ctx.restore();
  };
  // A floating frame: its shadow, picture and own border, at its own opacity (drawn apart, then blended once).
  const drawFloat = async pn => {
    const fs = floatStyle(p, pn),
      poly = shapePolygon(pn),
      alpha = frameOpacity(pn) / 100,
      main = ctx;
    let tmp = null;
    if (alpha < 1) {
      tmp = document.createElement("canvas");
      tmp.width = w;
      tmp.height = h;
      ctx = tmp.getContext("2d");
    }
    if (fs.shadow > 0) {
      const v = floatShadowParts(fs.shadow, k);
      ctx.save();
      ctx.shadowColor = `rgba(0,0,0,${v.alpha})`;
      ctx.shadowBlur = v.blur;
      ctx.shadowOffsetY = v.y;
      tracePath(pn, poly);
      ctx.fillStyle = fs.border > 0 ? fs.color : p.paper;
      ctx.fill();
      if (fs.border > 0) {
        ctx.lineWidth = fs.border * k;
        ctx.lineJoin = "miter";
        ctx.miterLimit = 6;
        ctx.strokeStyle = fs.color;
        ctx.stroke();
      }
      ctx.restore();
    }
    await drawContent(pn);
    if (fs.border > 0) {
      ctx.save();
      tracePath(pn, poly);
      ctx.lineWidth = fs.border * k;
      ctx.lineJoin = "miter";
      ctx.miterLimit = 6;
      ctx.strokeStyle = fs.color;
      ctx.stroke();
      ctx.restore();
    }
    if (tmp) {
      ctx = main;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(tmp, 0, 0);
      ctx.restore();
      tmp.width = tmp.height = 0;
    }
  };
  // One stack for floating frames, balloons and text: page.layers, bottom to top. `below` entries go under the layout.
  const byId = new Map(p.panels.map(q => [q.id, q]));
  const drawStack = async below => {
    for (const l of p.layers || []) {
      if (!!l.below !== below) continue;
      if (isFrameRef(l)) {
        const pn = byId.get(l.id);
        if (pn && isFloat(pn) && !pn.hidden) await drawFloat(pn);
      } else if (l.hidden) continue;
      else if (l.kind === "image") drawImageLayerOn(ctx, l, await loadImage(l.image.dataUrl), w, h);
      else drawVectorLayer(ctx, l, w, h);
    }
  };
  await drawStack(true);
  for (const pn of order) if (!isFloat(pn)) await drawContent(pn);
  paintGutters(ctx, gutterPrims(p, w, h, k));
  await drawStack(false);
  if (numbers && p.panels.length) drawFrameNumbers(ctx, p, w, h);
  return c;
}
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
// Writes a pHYs chunk so print software reads the real resolution instead of assuming 72 dpi.
function pngWithDpi(bytes, dpi) {
  const ok =
    bytes.length > 33 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (!ok) return bytes;
  const ppm = Math.round(dpi / 0.0254),
    chunk = new Uint8Array(21),
    dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4);
  dv.setUint32(8, ppm);
  dv.setUint32(12, ppm);
  chunk[16] = 1;
  dv.setUint32(17, crc32(chunk.subarray(4, 17)));
  const out = new Uint8Array(bytes.length + 21);
  out.set(bytes.subarray(0, 33));
  out.set(chunk, 33);
  out.set(bytes.subarray(33), 54);
  return out;
}
async function canvasBlob(c, p, web = false, dpiOverride = 0) {
  const raw = await new Promise(r => c.toBlob(r, "image/png", 1));
  if (!raw) return null;
  const dpi = dpiOverride || (web || isScreenPreset(p?.preset) ? 96 : 300);
  return new Blob([pngWithDpi(new Uint8Array(await raw.arrayBuffer()), dpi)], { type: "image/png" });
}
function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function pagesForExport() {
  const v = $("#exportScope").value;
  if (v === "book") return state.pages;
  if (v === "range") {
    const [a, b] = exportRange();
    return state.pages.slice(a - 1, b);
  }
  return [page()];
}
function zipPngs(files) {
  const parts = [],
    central = [],
    enc = new TextEncoder();
  let offset = 0;
  const u16 = n => [n & 255, (n >>> 8) & 255],
    u32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  for (const f of files) {
    const name = enc.encode(f.name),
      bytes = f.bytes;
    const crc = crc32(bytes);
    const local = new Uint8Array([
      ...u32(0x04034b50),
      ...u16(20),
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      ...u32(crc),
      ...u32(bytes.length),
      ...u32(bytes.length),
      ...u16(name.length),
      0,
      0
    ]);
    parts.push(local, name, bytes);
    central.push(
      new Uint8Array([
        ...u32(0x02014b50),
        ...u16(20),
        ...u16(20),
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        ...u32(crc),
        ...u32(bytes.length),
        ...u32(bytes.length),
        ...u16(name.length),
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        ...u32(offset)
      ]),
      name
    );
    offset += local.length + name.length + bytes.length;
  }
  const centralSize = central.reduce((n, x) => n + x.length, 0),
    end = new Uint8Array([
      ...u32(0x06054b50),
      0,
      0,
      0,
      0,
      ...u16(files.length),
      ...u16(files.length),
      ...u32(centralSize),
      ...u32(offset),
      0,
      0
    ]);
  return new Blob([...parts, ...central, end], { type: "application/zip" });
}
function pdfFromImages(items) {
  const enc = new TextEncoder(),
    chunks = [],
    offsets = [0];
  let length = 0;
  const put = v => {
      const bytes = typeof v === "string" ? enc.encode(v) : v;
      chunks.push(bytes);
      length += bytes.length;
    },
    obj = (id, body, stream = null) => {
      offsets[id] = length;
      put(`${id} 0 obj\n${body}`);
      if (stream) {
        put("\nstream\n");
        put(stream);
        put("\nendstream");
      }
      put("\nendobj\n");
    };
  put("%PDF-1.4\n");
  const kids = items.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${items.length} >>`);
  items.forEach(({ width, height, jpeg, flate, page: p, full, trim, bleed }, i) => {
    const id = 3 + i * 3,
      // a reduced (web-size) or doubled (600 dpi) image still fills the real page size; with bleed the trim
      // (not the whole sheet) is what has the real page size
      scale = (isScreenPreset(p.preset) ? 72 / 96 : 72 / 300) * (full ? full / (trim ? trim.w : width) : 1),
      f = v => +(v * scale).toFixed(3),
      w = f(width),
      h = f(height),
      box = r => `[${f(r.x)} ${f(height - r.y - r.h)} ${f(r.x + r.w)} ${f(height - r.y)}]`,
      boxes = trim ? ` /TrimBox ${box(trim)} /BleedBox ${box(bleed)}` : "",
      draw = enc.encode(`q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q\n`);
    obj(
      id,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}]${boxes} /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`
    );
    obj(id + 1, `<< /Length ${draw.length} >>`, draw);
    obj(
      id + 2,
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /${flate ? "FlateDecode" : "DCTDecode"} /Length ${(flate || jpeg).length} >>`,
      flate || jpeg
    );
  });
  const at = length;
  put(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let i = 1; i < offsets.length; i++) put(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  put(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF`);
  return new Blob(chunks, { type: "application/pdf" });
}
function exportStatus(text, kind = "") {
  const el = $("#exportStatus");
  if (!el) return text && showToast(text);
  el.textContent = text;
  el.dataset.kind = kind;
  el.hidden = !text;
}
// What the printed result would get wrong: frames without a picture and pictures too small for their frame.
function preflight(pages) {
  const out = [];
  for (const p of pages) {
    const n = state.pages.indexOf(p) + 1;
    out.push(...textChecks(p, n));
    if (!p.panels.length) {
      if (!p.layers?.length && !p.background) out.push({ pageId: p.id, text: `صفحهٔ ${fa(n)} خالی است.` });
      continue;
    }
    for (const pn of readingOrder(p)) {
      const k = frameLabel(p, pn);
      if (!pn.image) out.push({ pageId: p.id, panelId: pn.id, text: `صفحهٔ ${fa(n)}، ${k}: بدون تصویر` });
      else if (!isScreenPreset(p.preset)) {
        const dpi = effectiveDpi(p, pn);
        if (dpi < 200) out.push({ pageId: p.id, panelId: pn.id, text: `صفحهٔ ${fa(n)}، ${k}: کیفیت چاپ کم (حدود ${fa(Math.round(dpi))}dpi)` });
      }
    }
  }
  return out;
}
function renderPreflight() {
  const root = $("#preflight");
  if (!root) return;
  const list = preflight(pagesForExport());
  root.hidden = !list.length;
  root.replaceChildren();
  if (!list.length) return;
  const head = document.createElement("b");
  head.textContent = `پیش از خروجی: ${fa(list.length)} مورد`;
  root.append(head);
  for (const w of list.slice(0, 8)) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = w.text;
    b.addEventListener("click", () => {
      els.exportDialog.close();
      state.activePageId = w.pageId;
      state.selectedPanelId = w.panelId || null;
      state.selectedLayerId = w.layerId || null;
      setEditorTab(w.layerId ? "layers" : w.panelId ? "image" : "layout");
      renderAll();
    });
    root.append(b);
  }
  if (list.length > 8) {
    const more = document.createElement("small");
    more.textContent = `و ${fa(list.length - 8)} مورد دیگر`;
    root.append(more);
  }
}
// Lossless PDF pages: raw RGB rows compressed with zlib (FlateDecode), no JPEG artefacts at all.
async function flateRgb(canvas) {
  const { width: w, height: h } = canvas,
    src = canvas.getContext("2d").getImageData(0, 0, w, h).data,
    rgb = new Uint8Array(w * h * 3);
  for (let i = 0, j = 0; i < src.length; i += 4, j += 3) {
    rgb[j] = src[i];
    rgb[j + 1] = src[i + 1];
    rgb[j + 2] = src[i + 2];
  }
  const stream = new Blob([rgb]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function exportArtwork(type) {
  const pages = pagesForExport();
  if (!pages.some(p => p.panels.length || p.layers?.length || p.background)) return exportStatus("صفحه هنوز خالی است؛ اول قاب یا لایه بسازید.", "error");
  const buttons = [$("#downloadPngBtn"), $("#printBookBtn")],
    size = $("#exportSize")?.value || "print",
    web = size === "web",
    hi = size === "print600",
    numbers = $("#exportNumbers")?.value === "yes",
    folio = $("#exportFolio")?.value || "none",
    folioStart = Math.round(parseNumber($("#exportFolioStart")?.value)) || 1,
    bleed = web ? "none" : $("#exportBleed")?.value || "none",
    jpg = $("#exportFormat")?.value === "jpg",
    ext = jpg ? "jpg" : "png",
    lossless = $("#exportPdfMode")?.value === "lossless" && typeof CompressionStream === "function",
    base = fileBase() || "comic",
    no = p => String(state.pages.indexOf(p) + 1).padStart(2, "0"),
    widthOf = p => (PAGE_PRESETS[p.preset] || PAGE_PRESETS.a4).width,
    render = async p => finishPage(await drawPage(p, web ? Math.min(1080, widthOf(p)) : hi && !isScreenPreset(p.preset) ? widthOf(p) * 2 : null, { numbers }), p, { folio, folioStart, bleed }),
    imageBlob = async (r, p) => (jpg ? await new Promise(res => r.canvas.toBlob(res, "image/jpeg", 0.92)) : await canvasBlob(r.canvas, p, web, dpiOf(p))),
    dpiOf = p => (web || isScreenPreset(p.preset) ? 96 : hi ? 600 : 300);
  rememberExportChoice({ size, numbers, lossless: $("#exportPdfMode")?.value === "lossless", folio, folioStart, bleed: $("#exportBleed")?.value || "none", format: ext });
  buttons.forEach(x => (x.disabled = true));
  exportStatus(pages.length > 1 ? `در حال ساخت ${fa(pages.length)} صفحه…` : "در حال ساخت فایل…", "busy");
  try {
    if (type === "pdf") {
      const items = [];
      for (const p of pages) {
        const r = await render(p),
          canvas = r.canvas,
          item = { page: p, width: canvas.width, height: canvas.height, full: widthOf(p), trim: r.trim, bleed: r.bleed };
        if (lossless) item.flate = await flateRgb(canvas);
        else {
          const blob = await new Promise(r => canvas.toBlob(r, "image/jpeg", 0.95));
          if (!blob) throw Error("canvas");
          item.jpeg = new Uint8Array(await blob.arrayBuffer());
        }
        items.push(item);
        canvas.width = 0;
        canvas.height = 0;
      }
      downloadBlob(pdfFromImages(items), pages.length === 1 ? `${base}-page-${no(pages[0])}.pdf` : `${base}-book.pdf`);
    } else if (pages.length === 1) {
      const r = await render(pages[0]),
        blob = await imageBlob(r, pages[0]);
      r.canvas.width = 0;
      r.canvas.height = 0;
      if (!blob) throw Error("canvas");
      downloadBlob(blob, `${base}-page-${no(pages[0])}.${ext}`);
    } else {
      const files = [];
      for (const p of pages) {
        const r = await render(p),
          blob = await imageBlob(r, p);
        r.canvas.width = 0;
        r.canvas.height = 0;
        if (!blob) throw Error("canvas");
        files.push({ name: `${base}-page-${no(p)}.${ext}`, bytes: new Uint8Array(await blob.arrayBuffer()) });
      }
      downloadBlob(zipPngs(files), `${base}-pages.zip`);
    }
    exportStatus("");
    els.exportDialog.close();
    showToast("خروجی آماده شد و دانلود شروع شد.");
  } catch (e) {
    console.error(e);
    exportStatus("ساخت فایل ممکن نشد؛ حافظهٔ مرورگر کم است یا یکی از تصویرها خراب است.", "error");
  } finally {
    buttons.forEach(x => (x.disabled = false));
  }
}
function downloadPng() {
  return exportArtwork("png");
}
function printBook() {
  return exportArtwork("pdf");
}
function jalaliStamp(d = new Date()) {
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      })
        .formatToParts(d)
        .map(x => [x.type, x.value])
    );
    return `${parts.year}-${parts.month}-${parts.day}`;
  } catch {
    return d.toISOString().slice(0, 10);
  }
}
