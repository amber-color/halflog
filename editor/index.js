// Loaded only for the signed-in author. Without it the plain Markdown box still works.
import { safeUrl } from "../src/markdown.js";
import { createRich } from "./rich.js";

const MAX_SIDE = 2000;
const MODE = "halflog-editor";

const svg = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const TOOLS = [
  ["heading", "見出し", '<b class="big">H</b>'],
  ["subheading", "小見出し", '<b class="small">H</b>'],
  ["bold", "太字", "<b>B</b>", true],
  ["bullets", "箇条書き", svg('<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>'), true],
  ["numbers", "番号付きリスト", svg('<path d="M10 6h10M10 12h10M10 18h10M4 4.5 5.5 4v4M4 14.5c0-2 2.5-1.700 2.500 0 0 1-2.500 2.500-2.500 3.500h2.500"/>')],
  ["quote", "引用", svg('<path d="M5 5v14M10 8h10M10 12h10M10 16h6"/>')],
  ["link", "リンク", svg('<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700L12 7M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700L12 17"/>'), true],
  ["code", "コード", svg('<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>')],
  ["rule", "区切り線", svg('<path d="M4 12h16"/>')],
  ["undo", "元に戻す", svg('<path d="M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3"/>'), true],
  ["redo", "やり直す", svg('<path d="m16 5 4 4-4 4M20 9H10a5 5 0 0 0 0 10h3"/>')],
];

/** Redraws photos before upload: smaller, and without the location that phones store inside them. */
async function prepare(file) {
  if (file.type === "image/gif") return file; // redrawing would drop the animation
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const type = file.type === "image/png" ? "image/png" : "image/jpeg";
  const blob = await new Promise((done) => canvas.toBlob(done, type, 0.85));
  if (!blob) throw new Error("画像を読み込めませんでした。");
  return blob;
}

function remember(mode) {
  try {
    if (mode) localStorage.setItem(MODE, mode);
    return localStorage.getItem(MODE);
  } catch {
    return null;
  }
}

function setup(form) {
  const area = form.elements.body;
  const input = form.querySelector("input[type=file]");
  const status = form.querySelector(".status");
  const saves = form.querySelectorAll(".actions button");
  const quick = area.rows < 6;
  const title = form.elements.title;
  const slug = form.querySelector(".slug");
  const publish = form.querySelector("[data-kind]");
  let changed = false;
  let isRich = false;

  const bar = document.createElement("div");
  bar.className = "tools";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "書式");
  const buttons = new Map();
  for (const [name, label, icon, short] of TOOLS) {
    if (quick && !short) continue;
    const b = document.createElement("button");
    b.type = "button";
    b.title = label;
    b.setAttribute("aria-label", label);
    b.innerHTML = icon;
    b.addEventListener("mousedown", (e) => e.preventDefault()); // keep the cursor, and the phone keyboard
    b.addEventListener("click", () => (name === "link" ? openLink() : rich.run(name)));
    buttons.set(name, b);
    bar.append(b);
  }
  const swap = document.createElement("button");
  swap.type = "button";
  swap.className = "swap";
  swap.addEventListener("click", () => {
    show(!isRich);
    remember(isRich ? "rich" : "markdown");
    isRich ? rich.focus() : area.focus();
  });
  bar.append(swap);

  const linkRow = document.createElement("div");
  linkRow.className = "link-row";
  linkRow.hidden = true;
  linkRow.innerHTML = '<input type="text" inputmode="url" autocapitalize="none" autocorrect="off" spellcheck="false" aria-label="リンク先のURL"><button type="button">決定</button><button type="button" class="plain">外す</button>';
  const [address, apply, clear] = linkRow.children;

  const place = document.createElement("div");
  place.className = "rich";
  if (quick) place.classList.add("quick");
  area.before(bar, linkRow, place);

  const rich = createRich(place, {
    markdown: area.value,
    label: "本文",
    onChange: () => (changed = true),
    onUpdate: () => queueMicrotask(refresh),
    onFiles: add,
  });

  function refresh() {
    const quiet = new Set(["undo", "redo"]);
    for (const [name, b] of buttons) {
      b.hidden = !isRich;
      b.disabled = !rich.can(name);
      if (!quiet.has(name)) b.setAttribute("aria-pressed", String(isRich && rich.active(name)));
    }
  }

  function show(on) {
    if (on !== isRich) on ? (rich.markdown = area.value) : (area.value = rich.markdown);
    isRich = on;
    place.hidden = !on;
    area.hidden = on;
    area.required = !on; // a hidden required box would silently block saving
    linkRow.hidden = true;
    swap.textContent = on ? "Markdown" : "書式ボタン";
    swap.title = on ? "Markdownで書く" : "書式ボタンを使って書く";
    refresh();
  }

  /** The title alone decides the kind, so the button always says what is about to be posted. */
  function kind() {
    const post = title.value.trim() !== "";
    slug.hidden = !post;
    if (publish) publish.textContent = post ? "記事を投稿" : "つぶやく";
  }
  title.addEventListener("input", kind);
  kind();
  // Enter in a one-line box would press the first button, which saves a draft.
  for (const box of [title, form.elements.slug])
    box.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      if (box === title) isRich ? rich.focus() : area.focus();
    });

  function openLink() {
    linkRow.hidden = !linkRow.hidden;
    if (linkRow.hidden) return rich.focus();
    address.value = rich.linkAt();
    clear.hidden = !address.value;
    address.focus();
  }
  function applyLink() {
    let href = address.value.trim();
    if (href && !safeUrl(href) && /^[^\s:/]+\.[^\s:]+$/.test(href)) href = `https://${href}`;
    if (!href || !safeUrl(href) || /\s/.test(href)) {
      status.textContent = "リンク先は https:// から始まるURLにしてください。";
      return;
    }
    status.textContent = "";
    linkRow.hidden = true;
    rich.setLink(href);
  }
  apply.addEventListener("click", applyLink);
  clear.addEventListener("click", () => {
    linkRow.hidden = true;
    rich.setLink(null);
  });
  address.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) e.preventDefault(), applyLink();
    if (e.key === "Escape") (linkRow.hidden = true), rich.focus();
  });

  function insertImage(src) {
    if (isRich) return rich.insertImage(src);
    const before = area.value.slice(0, area.selectionStart);
    const gap = before && !before.endsWith("\n") ? "\n" : "";
    area.setRangeText(`${gap}![](${src})\n`, area.selectionStart, area.selectionEnd, "end");
  }

  async function add(files) {
    saves.forEach((b) => (b.disabled = true));
    status.textContent = "画像を送っています…";
    try {
      for (const file of files) {
        const data = new FormData();
        data.append("file", await prepare(file), "image");
        const response = await fetch("/admin/upload", { method: "POST", body: data });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        insertImage(result.url);
        changed = true;
      }
      status.textContent = "画像を入れました。";
    } catch (e) {
      status.textContent = e instanceof TypeError ? "画像を送れませんでした。通信を確認してください。" : e.message || "画像を読み込めませんでした。";
    }
    saves.forEach((b) => (b.disabled = false));
    input.value = "";
  }

  input.addEventListener("change", () => input.files.length && add([...input.files]));
  area.addEventListener("paste", (e) => {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (files.length) e.preventDefault(), add(files);
  });
  form.addEventListener("input", (e) => e.target !== address && (changed = true));
  form.addEventListener("submit", (e) => {
    if (isRich) area.value = rich.markdown;
    if (!area.value.trim()) {
      e.preventDefault();
      status.textContent = "本文を書いてください。";
      isRich ? rich.focus() : area.focus();
      return;
    }
    changed = false;
  });
  addEventListener("beforeunload", (e) => changed && e.preventDefault());
  show(remember() !== "markdown");
}

for (const form of document.querySelectorAll(".editor")) setup(form);

for (const form of document.querySelectorAll("form[data-confirm]"))
  form.addEventListener("submit", (e) => confirm(form.dataset.confirm) || e.preventDefault());
