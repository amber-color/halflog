// Loaded only for the signed-in author. Without it the plain Markdown box still works.
import { safeUrl } from "../src/markdown.js";
import { icon, named } from "../src/icons.js";
import { createRich } from "./rich.js";

const MAX_SIDE = 2000;
const MODE = "halflog-editor";

const TOOLS = [
  ["heading", "見出し", icon("heading")],
  ["subheading", "小見出し", icon("subheading")],
  ["bold", "太字", icon("bold"), true],
  ["bullets", "箇条書き", icon("bullets"), true],
  ["numbers", "番号付きリスト", icon("numbers")],
  ["quote", "引用", icon("quote")],
  ["link", "リンク", icon("link"), true],
  ["code", "コード", icon("code")],
  ["rule", "区切り線", icon("rule")],
  ["undo", "元に戻す", icon("undo"), true],
  ["redo", "やり直す", icon("redo")],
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

/** A small square cut from the middle, for the picture page. */
async function thumbnail(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(side, 480);
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#fff"; // JPEG has no transparency
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  return new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.8));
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
  let small = quick;

  const bar = document.createElement("div");
  bar.className = "tools";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "書式");
  const buttons = new Map();
  for (const [name, label, mark, short] of TOOLS) {
    const b = document.createElement("button");
    b.type = "button";
    b.title = label;
    b.setAttribute("aria-label", label);
    b.innerHTML = mark;
    b.addEventListener("mousedown", (e) => e.preventDefault()); // keep the cursor, and the phone keyboard
    b.addEventListener("click", () => (name === "link" ? openLink() : rich.run(name)));
    b.dataset.short = short ? "1" : "";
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
  linkRow.innerHTML = `<input type="text" inputmode="url" autocapitalize="none" autocorrect="off" spellcheck="false" aria-label="リンク先のURL"><button type="button" ${named("決定")}>${icon("check")}</button><button type="button" class="plain" ${named("リンクを外す")}>${icon("close")}</button>`;
  const [address, apply, clear] = linkRow.children;

  const place = document.createElement("div");
  place.className = "rich";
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
      b.hidden = !isRich || (small && !b.dataset.short);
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
    swap.innerHTML = icon(on ? "markdown" : "rich");
    swap.title = on ? "Markdownで書く" : "書式ボタンを使って書く";
    swap.setAttribute("aria-label", swap.title);
    refresh();
  }

  /** The title alone decides the kind, so the address box, the full toolbar and the taller page appear only for posts. */
  function kind() {
    const post = title.value.trim() !== "";
    slug.hidden = !post;
    small = quick && !post;
    place.classList.toggle("quick", small);
    if (quick) area.rows = small ? 4 : 14;
    refresh();
    if (!publish) return;
    publish.title = post ? "記事を投稿" : "つぶやく";
    publish.setAttribute("aria-label", publish.title);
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
    status.textContent = "送信中…";
    try {
      for (const file of files) {
        const data = new FormData();
        data.append("file", await prepare(file), "image");
        const thumb = await thumbnail(file).catch(() => null); // the picture page can manage without it
        if (thumb) data.append("thumb", thumb, "thumb");
        const response = await fetch("/admin/upload", { method: "POST", body: data });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        insertImage(result.url);
        changed = true;
      }
      status.textContent = "";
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
