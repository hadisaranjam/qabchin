// ابزار متن کتاب: ویرایش روی بوم، کپی و اعمال سبک، جست‌وجو و جایگزینی، یکدست‌سازی فارسی، خروجی متن دیالوگ‌ها
// ───── Persian text clean-up ─────
// Arabic yeh and kaf typed or pasted from Word look the same but break search, sorting and some fonts.
const fixLetters = s => String(s).replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/ۀ/g, "هٔ");
function normalizePersian(s, { digits = true, spaces = true } = {}) {
  let t = fixLetters(s);
  if (digits) t = t.replace(/[0-9]/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]).replace(/[٠-٩]/g, d => "۰۱۲۳۴۵۶۷۸۹"["٠١٢٣٤٥٦٧٨٩".indexOf(d)]);
  if (spaces)
    t = t
      .replace(/[ \t]{2,}/g, " ")
      .replace(/ +([،؛؟!.:»)])/g, "$1")
      .replace(/([«(]) +/g, "$1")
      .replace(/([،؛؟!:])(?=[^\s\d۰-۹»)!؟.،؛:\n])/g, "$1 ")
      .replace(/ ?‌ ?/g, "‌")
      .replace(/^ +| +$/gm, "");
  return t;
}
// Every text layer of the book, in page order, with the frame it belongs to (by its tail, else its centre).
function bookTexts(pages = state.pages) {
  const out = [];
  pages.forEach(p => {
    const n = state.pages.indexOf(p) + 1,
      order = numberedOrder(p),
      frameOf = l => {
        const pt = l.tail || { x: l.x + l.w / 2, y: l.y + l.h / 2 },
          hit = [...order].reverse().find(q => pointInPoly([pt.x, pt.y], globalPolygon(q)));
        return hit ? order.indexOf(hit) + 1 : 0;
      };
    const list = (p.layers || []).filter(l => !isFrameRef(l) && l.kind !== "image" && String(l.text || "").trim());
    list
      .map(l => ({ l, f: frameOf(l) }))
      // reading order inside a frame: top to bottom, then right to left
      .sort((a, b) => (a.f || 99) - (b.f || 99) || a.l.y - b.l.y || b.l.x + b.l.w - (a.l.x + a.l.w))
      .forEach(({ l, f }) => out.push({ page: p, n, frame: f, layer: l }));
  });
  return out;
}
function pointInPoly([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i],
      [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// ───── dialogue script: one plain text file for proofreading, translation or the voice actors ─────
function dialogueScript() {
  const kind = l => (l.kind === "text" ? "متن" : l.style === "caption" ? "روایت" : BALLOON_STYLES[l.style] || "بالن");
  const lines = [`${state.projectName || state.book?.name || "کتاب"} — متن‌های کتاب`, `${fa(state.pages.length)} صفحه · ${jalaliStamp().replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d])}`, ""];
  let last = 0;
  for (const t of bookTexts()) {
    if (t.n !== last) {
      lines.push("", `صفحهٔ ${fa(t.n)}`, "—".repeat(12));
      last = t.n;
    }
    lines.push(`${t.frame ? `قاب ${fa(t.frame)}` : "بیرون از قاب"} · ${kind(t.layer)}: ${String(t.layer.text).replace(/\s*\n\s*/g, " / ")}`);
  }
  if (last === 0) lines.push("هنوز هیچ بالن یا متنی در کتاب نیست.");
  return lines.join("\n") + "\n";
}
function downloadScript() {
  const blob = new Blob(["﻿" + dialogueScript()], { type: "text/plain;charset=utf-8" });
  downloadBlob(blob, `${fileBase() || "comic"}-dialogues.txt`);
  showToast("متن دیالوگ‌ها به‌شکل فایل متنی دانلود شد.");
}
// ───── find and replace ─────
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function findMatches(q, scope) {
  if (!q) return [];
  const re = new RegExp(escRe(fixLetters(q)), "g"),
    pages = scope === "page" ? [page()] : state.pages;
  return bookTexts(pages).filter(t => (fixLetters(t.layer.text).match(re) || []).length);
}
function renderFind() {
  const q = $("#findText").value,
    scope = $("#findScope").value,
    list = findMatches(q, scope),
    root = $("#findResults"),
    count = list.reduce((s, t) => s + fixLetters(t.layer.text).split(fixLetters(q)).length - 1, 0);
  root.replaceChildren();
  $("#findCount").textContent = !q ? "" : count ? `${fa(count)} مورد در ${fa(list.length)} لایه` : "پیدا نشد.";
  $("#replaceAllBtn").disabled = !count;
  for (const t of list.slice(0, 40)) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "find-hit";
    const where = document.createElement("small");
    where.textContent = `صفحهٔ ${fa(t.n)}${t.frame ? `، قاب ${fa(t.frame)}` : ""}`;
    const txt = document.createElement("span");
    txt.textContent = String(t.layer.text).replace(/\s+/g, " ").slice(0, 90);
    b.append(where, txt);
    b.addEventListener("click", () => {
      $("#textsDialog").close();
      state.activePageId = t.page.id;
      setEditorTab("layers");
      state.selectedLayerId = t.layer.id;
      renderAll();
    });
    root.append(b);
  }
}
function replaceAll() {
  const q = $("#findText").value,
    r = $("#replaceText").value,
    list = findMatches(q, $("#findScope").value);
  if (!q || !list.length) return;
  remember();
  let n = 0;
  const re = new RegExp(escRe(fixLetters(q)), "g");
  for (const t of list)
    t.layer.text = fixLetters(t.layer.text).replace(re, () => {
      n++;
      return r;
    });
  renderAll();
  renderFind();
  showToast(`${fa(n)} مورد جایگزین شد.`, { undo: true });
}
function normalizeBook() {
  const opts = { digits: $("#normDigits").checked, spaces: $("#normSpaces").checked },
    pages = $("#findScope").value === "page" ? [page()] : state.pages;
  let changed = 0;
  const snap = snapshot();
  for (const t of bookTexts(pages)) {
    const v = normalizePersian(t.layer.text, opts);
    if (v !== t.layer.text) {
      t.layer.text = v;
      changed++;
    }
  }
  if (!changed) return showToast("همهٔ متن‌ها یکدست بودند؛ چیزی تغییر نکرد.");
  pushHistory(snap);
  renderAll();
  renderFind();
  showToast(`متن ${fa(changed)} لایه یکدست شد.`, { undo: true });
}
function openTexts() {
  const d = $("#textsDialog");
  if (d.open) return;
  const l = state.editorTab === "layers" ? selectedLayer() : null;
  const sel = String(getSelection?.() || "").trim();
  if (sel && sel.length < 60) $("#findText").value = sel;
  d.showModal();
  $("#findText").focus();
  $("#findText").select();
  renderFind();
  void l;
}
// ───── text styles: copy one balloon's look onto others, or onto every balloon of its kind in the book ─────
const STYLE_KEYS = ["font", "fontSize", "weight", "color", "fill", "stroke", "strokeW", "outline", "outlineW", "align", "lineH"];
let copiedStyle = null;
function styleOf(l) {
  const s = {};
  for (const k of STYLE_KEYS) if (k in l) s[k] = l[k];
  return { kind: l.kind, style: l.style, s };
}
function copyStyle() {
  const l = selectedLayer();
  if (!l || l.kind === "image") return;
  copiedStyle = styleOf(l);
  renderLayerPanel();
  showToast("سبک این لایه کپی شد؛ لایهٔ دیگری را بزنید و «چسباندن سبک».");
}
function applyStyle(l, st) {
  for (const k of STYLE_KEYS) {
    if (!(k in st.s)) {
      if (k === "font" || k === "align" || k === "lineH") delete l[k];
      continue;
    }
    if (l.kind === "text" && ["fill", "stroke", "strokeW"].includes(k)) continue;
    if (l.kind === "balloon" && ["outline", "outlineW"].includes(k)) continue;
    l[k] = st.s[k];
  }
}
function pasteStyle() {
  const l = selectedLayer();
  if (!l || l.kind === "image" || !copiedStyle) return;
  remember();
  applyStyle(l, copiedStyle);
  renderAll();
  showToast("سبک روی این لایه نشست.", { undo: true });
}
async function styleToAll() {
  const l = selectedLayer();
  if (!l || l.kind === "image") return;
  const st = styleOf(l),
    same = x => x !== l && !isFrameRef(x) && x.kind === l.kind && (l.kind !== "balloon" || x.style === l.style),
    targets = state.pages.flatMap(p => (p.layers || []).filter(same)),
    what = l.kind === "balloon" ? `بالن‌های «${BALLOON_STYLES[l.style]}»` : "متن‌های آزاد";
  if (!targets.length) return showToast(`در کتاب ${what} دیگری نیست.`);
  if (!(await ask(`قلم، اندازه، رنگ‌ها و تراز این لایه روی ${fa(targets.length)} لایهٔ دیگر (همهٔ ${what} کتاب) بنشیند؟ با «واگرد» برمی‌گردد.`, { ok: "یکدست کن", title: "یکدست‌کردن سبک" }))) return;
  remember();
  targets.forEach(x => applyStyle(x, st));
  renderAll();
  showToast(`سبک ${fa(targets.length)} لایه یکدست شد.`, { undo: true });
}
// ───── typing straight on the canvas ─────
function editOnCanvas(l) {
  if (!l || l.kind === "image" || l.locked) return false;
  closeCanvasEditor();
  const p = page(),
    box = textBox(l),
    r = els.comicPage.getBoundingClientRect(),
    W = r.width,
    { lay } = layerLayout(l, W, r.height),
    ta = document.createElement("textarea");
  ta.id = "canvasEditor";
  ta.className = "canvas-editor";
  ta.dir = "rtl";
  ta.spellcheck = true;
  ta.value = l.text;
  ta.setAttribute("aria-label", "متن لایه");
  const anchor = textAnchor(l, box, W);
  Object.assign(ta.style, {
    left: `${box.x}%`,
    top: `${box.y}%`,
    width: `${box.w}%`,
    height: `${box.h}%`,
    fontSize: `${(lay.size / 100) * W}px`,
    lineHeight: `${(lay.lineH / 100) * W}px`,
    fontWeight: l.weight,
    fontFamily: fontStack(l.font),
    color: l.color,
    textAlign: anchor.a,
    transform: l.rot ? `rotate(${l.rot}deg)` : ""
  });
  els.comicPage.append(ta);
  const before = l.text;
  let remembered = false;
  ta.addEventListener("input", () => {
    if (!remembered) {
      remember();
      remembered = true;
    }
    l.text = fixLetters(ta.value).slice(0, 2000);
    if (ta.value !== l.text && ta.value.length <= 2000) {
      const at = ta.selectionStart;
      ta.value = l.text;
      ta.setSelectionRange(at, at);
    }
    renderPage();
  });
  ta.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Escape") {
      if (remembered && e.shiftKey) l.text = before;
      closeCanvasEditor();
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) closeCanvasEditor();
  });
  ta.addEventListener("blur", () => setTimeout(closeCanvasEditor, 0));
  ta.focus();
  ta.select();
  void p;
  return true;
}
function closeCanvasEditor() {
  const ta = document.getElementById("canvasEditor");
  if (!ta) return;
  ta.remove();
  renderAll();
  scheduleAutosave();
}
function bindTexts() {
  // the stage cancels pointerdown for dragging, so focus never leaves the editor by itself: close it on any outside press
  document.addEventListener(
    "pointerdown",
    e => {
      const ta = document.getElementById("canvasEditor");
      if (ta && e.target !== ta) closeCanvasEditor();
    },
    true
  );
  $("#textsBtn")?.addEventListener("click", openTexts);
  $("#findText").addEventListener("input", renderFind);
  $("#findScope").addEventListener("change", renderFind);
  $("#replaceAllBtn").addEventListener("click", replaceAll);
  $("#normalizeBtn").addEventListener("click", normalizeBook);
  $("#scriptBtn").addEventListener("click", downloadScript);
  $("#copyStyleBtn").addEventListener("click", copyStyle);
  $("#pasteStyleBtn").addEventListener("click", pasteStyle);
  $("#styleAllBtn").addEventListener("click", styleToAll);
  document.addEventListener(
    "keydown",
    e => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || reading.open) return;
      const k = e.key.toLowerCase();
      if ((k === "f" || k === "ب" || k === "h" || k === "ا") && !e.altKey && !e.shiftKey) {
        if ([...document.querySelectorAll("dialog")].some(d => d.open && d.id !== "textsDialog")) return;
        e.preventDefault();
        e.stopPropagation();
        openTexts();
      } else if (e.altKey && (k === "c" || k === "ز") && state.editorTab === "layers" && selectedLayer()) {
        e.preventDefault();
        copyStyle();
      } else if (e.altKey && (k === "v" || k === "ر") && state.editorTab === "layers" && selectedLayer()) {
        e.preventDefault();
        pasteStyle();
      }
    },
    true
  );
  // Arabic ي and ك become Persian as soon as they are typed in the side panel too
  $("#layerText").addEventListener("input", e => {
    const v = fixLetters(e.target.value);
    if (v === e.target.value) return;
    const at = e.target.selectionStart;
    e.target.value = v;
    e.target.setSelectionRange(at, at);
  }, true);
}
