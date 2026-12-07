// کتاب یکدست: تنظیمات زمینه و مرز برای همهٔ صفحه‌ها، رنگ پس‌زمینهٔ قاب، و رنگ‌های همین کتاب در هر انتخابگر رنگ
const PAGE_LOOK_KEYS = ["paper", "gap", "gutterStyle", "gutterColor", "gutterAccent", "gutterDetail", "pageBorder"];
function frameFill(pn) {
  return HEX.test(pn?.fill || "") ? pn.fill : null;
}
function pageLookToAll() {
  const src = page(),
    others = state.pages.filter(q => q !== src && PAGE_LOOK_KEYS.some(k => (q[k] ?? null) !== (src[k] ?? null)));
  if (!others.length) return showToast("همهٔ صفحه‌ها همین زمینه و مرز را دارند.");
  remember();
  for (const q of others) for (const k of PAGE_LOOK_KEYS) q[k] = src[k];
  renderAll();
  showToast(`زمینه و مرز ${fa(others.length)} صفحهٔ دیگر مثل این صفحه شد.`, { undo: true });
}
function setFrameFill(v) {
  const pn = panel();
  if (!pn) return;
  if (v) pn.fill = v;
  else delete pn.fill;
  renderAll();
}
// Every colour already used in the book, most used first: picking the same blue twice should not need a hex code.
function bookColors() {
  const count = new Map(),
    add = c => {
      if (!HEX.test(c || "")) return;
      const k = String(c).toLowerCase();
      count.set(k, (count.get(k) || 0) + 1);
    };
  for (const p of state.pages) {
    add(p.paper);
    if (p.gutterStyle !== "simpleWhite" && p.gutterStyle !== "simpleBlack") add(p.gutterColor);
    add(p.gutterAccent);
    for (const pn of p.panels) {
      add(pn.fill);
      add(pn.floatBorderColor);
    }
    for (const l of p.layers || []) {
      if (isFrameRef(l)) continue;
      add(l.color);
      add(l.fill);
      add(l.stroke);
      add(l.outline);
    }
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 16).map(e => e[0]);
}
let lastBookColors = "";
function renderBookColors() {
  const list = bookColors(),
    sig = list.join();
  if (sig === lastBookColors) return;
  lastBookColors = sig;
  const dl = $("#bookColors");
  dl.replaceChildren(...list.map(c => Object.assign(document.createElement("option"), { value: c })));
}
function bindBook() {
  $("#pageLookAllBtn").addEventListener("click", pageLookToAll);
  tracked($("#frameFill"), e => setFrameFill(e.target.value));
  $("#frameFillReset").addEventListener("click", () => {
    if (!frameFill(panel())) return;
    remember();
    setFrameFill(null);
  });
  $$('input[type="color"]').forEach(i => i.setAttribute("list", "bookColors"));
  // refresh the list just before a picker opens, so it always holds the latest colours
  document.addEventListener("pointerdown", e => e.target.matches?.('input[type="color"]') && renderBookColors(), true);
  document.addEventListener("focusin", e => e.target.matches?.('input[type="color"]') && renderBookColors());
  renderBookColors();
}
