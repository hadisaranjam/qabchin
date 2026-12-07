// چیدن دقیق: راهنمای هوشمند هنگام کشیدن لایه، تراز لایه با حاشیهٔ امن، و بالن هم‌اندازهٔ متن
// Guide lines a moving box can stick to, on one axis (0 = x, 1 = y), in page percent.
function guideLines(p, axis, skipId) {
  const s = safeInsets(p),
    out = [0, 50, 100, axis === 0 ? s.l : s.t, axis === 0 ? 100 - s.r : 100 - s.b];
  const add = (a, len) => out.push(a, a + len / 2, a + len);
  for (const l of p.layers || []) {
    if (isFrameRef(l) || l.hidden || l.id === skipId) continue;
    add(axis === 0 ? l.x : l.y, axis === 0 ? l.w : l.h);
  }
  for (const q of p.panels) {
    if (q.hidden || q.id === skipId) continue;
    add(axis === 0 ? q.x : q.y, axis === 0 ? q.w : q.h);
  }
  return out;
}
// Moves a box (x, y, w, h) by (dx, dy) and lets its edges or centre stick to the nearest guide within 8 screen
// pixels. Records the guides it used in state.snapLines so the stage draws them.
function smartSnap(p, box, dx, dy, skipId) {
  const res = [dx, dy];
  for (const axis of [0, 1]) {
    const start = (axis === 0 ? box.x : box.y) + res[axis],
      len = axis === 0 ? box.w : box.h,
      px = axis === 0 ? state.pageSize.width : state.pageSize.height,
      limit = (8 / Math.max(1, px)) * 100;
    let best = null;
    for (const g of guideLines(p, axis, skipId))
      for (const k of [0, 0.5, 1]) {
        const d = g - (start + len * k);
        if (Math.abs(d) < limit && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, g };
      }
    if (best) {
      res[axis] += best.d;
      state.snapLines.push({ axis, value: best.g });
    }
  }
  return res;
}
// Layers line up with the safe area (not the trim): text stays readable after the printer cuts the page.
function alignLayer(where) {
  const p = page(),
    l = selectedLayer();
  if (!l || l.locked) return;
  const s = safeInsets(p),
    old = { x: l.x, y: l.y };
  remember();
  if (where === "right") l.x = 100 - s.r - l.w;
  if (where === "left") l.x = s.l;
  if (where === "center") l.x = (100 - l.w) / 2;
  if (where === "top") l.y = s.t;
  if (where === "bottom") l.y = 100 - s.b - l.h;
  if (where === "middle") l.y = (100 - l.h) / 2;
  if (l.tail) l.tail = { x: l.tail.x + l.x - old.x, y: l.tail.y + l.y - old.y };
  renderAll();
}
// The balloon takes the size its text needs at the chosen font size: one line gets a short wide balloon, a long
// text a taller one. The centre stays put; the tail keeps pointing at the same spot.
function fitBalloonToText() {
  const p = page(),
    l = selectedLayer();
  if (!l || l.kind === "image" || l.locked) return;
  if (!String(l.text || "").trim()) return showToast("بالن هنوز متنی ندارد.");
  const pr = PAGE_PRESETS[p.preset] || PAGE_PRESETS.vaziri,
    aspect = pr.height / pr.width,
    box = textBox(l),
    kw = box.w / l.w,
    kh = box.h / l.h,
    gap = l.lineH || LINE_GAP,
    REF = 1000,
    px = (l.fontSize / 100) * REF;
  // try text widths from narrow to wide and keep the one whose balloon is closest to a pleasant 1.6 : 1 shape
  const widest = Math.max(...String(l.text).split("\n").map(s => measureText(s, px, l.weight, l.font))) / REF * 100;
  let best = null;
  for (let tw = Math.max(l.fontSize * 3, 8); tw <= Math.min(80, widest * 1.05 + 0.5); tw += 1) {
    const lay = layoutText(l.text, { fontSize: l.fontSize, weight: l.weight, boxW: tw, boxH: 1000, shrink: false, font: l.font, aspect, gap }),
      lineW = Math.max(...lay.lines.map(s => measureText(s, px, l.weight, l.font))) / REF * 100,
      w = (lineW * 1.06 + l.fontSize * 0.4) / kw,
      h = (lay.lines.length * lay.lineH) / aspect / kh + l.fontSize * 0.6 / aspect,
      shape = Math.abs(Math.log((w / (h * aspect)) / 1.6));
    if (!best || shape < best.shape - 1e-6) best = { w, h, shape };
  }
  if (!best) return;
  remember();
  const cx = l.x + l.w / 2,
    cy = l.y + l.h / 2;
  l.w = clamp(best.w, 6, 96);
  l.h = clamp(best.h, 3, 96);
  l.x = cx - l.w / 2;
  l.y = cy - l.h / 2;
  renderAll();
  showToast("بالن هم‌اندازهٔ متنش شد.", { undo: true });
}
