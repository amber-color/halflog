// A small, safe Markdown subset. parse() feeds both the HTML below and the editor.
// Every piece of user text is escaped; raw HTML is never passed through.

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const ESCAPABLE = "[\\\\`*\\[\\]#>.\\-]";
const TAG = "[\\p{L}\\p{N}_ー]*\\p{L}[\\p{L}\\p{N}_ー]*";
export const BARE_URL = "https?:\\/\\/[^\\s<>\"'`、。」』）】]+";
const INLINE = new RegExp(
  [
    `\\\\(${ESCAPABLE})`, // 1 escaped character
    "`([^`\\n]+)`", // 2 code
    "!\\[((?:\\\\.|[^\\]\\\\\\n])*)\\]\\(([^)\\s]+)\\)", // 3 alt, 4 src
    "\\[((?:\\\\.|[^\\]\\\\\\n])+)\\]\\(([^)\\s]+)\\)", // 5 text, 6 href
    "\\*\\*((?:\\\\.|[^*\\\\\\n])+)\\*\\*", // 7 bold
    `(${BARE_URL})`, // 8 bare URL
    `(?<![\\p{L}\\p{N}_&/])#(${TAG})`, // 9 hashtag
  ].join("|"),
  "gu",
);
const unescape = (s) => s.replace(new RegExp(`\\\\(${ESCAPABLE})`, "g"), "$1");

export const safeUrl = (u) => (/^(https?:\/\/|mailto:)/i.test(u) || /^[/#](?![/\\])/.test(u) || u === "/" ? u : null);

/** Splits a line into text, code, image, link, strong, url and tag nodes. */
export function parseInline(text, inLink = false) {
  const out = [];
  const add = (s) => {
    if (!s) return;
    if (out.at(-1)?.type === "text") out.at(-1).text += s;
    else out.push({ type: "text", text: s });
  };
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    add(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1] !== undefined) add(m[1]);
    else if (m[2] !== undefined) out.push({ type: "code", text: m[2] });
    else if (m[4] !== undefined) safeUrl(m[4]) ? out.push({ type: "image", alt: unescape(m[3]), src: m[4] }) : add(m[0]);
    else if (m[6] !== undefined) safeUrl(m[6]) && !inLink ? out.push({ type: "link", href: m[6], children: parseInline(m[5], true) }) : add(m[0]);
    else if (m[7] !== undefined) out.push({ type: "strong", children: parseInline(m[7], inLink) });
    else if (inLink) add(m[0]);
    else if (m[8] !== undefined) {
      const tail = m[8].match(/[.,!?:;)]+$/)?.[0] ?? "";
      out.push({ type: "url", text: m[8].slice(0, m[8].length - tail.length) });
      add(tail);
    } else out.push({ type: "tag", text: m[9] });
  }
  add(text.slice(last));
  return out;
}

/** Splits the source into blocks. Ordinary lines and blank lines stay separate so the editor can round-trip them. */
export function parse(source) {
  const lines = String(source ?? "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let i = 0;
  const takeWhile = (re) => {
    const got = [];
    while (i < lines.length && re.test(lines[i])) got.push(lines[i++].replace(re, ""));
    return got;
  };
  while (i < lines.length) {
    const line = lines[i];
    let m;
    if (!line.trim()) out.push({ type: "blank" }), i++;
    else if ((m = line.match(/^`{3,}/))) {
      const code = [];
      for (i++; i < lines.length && !lines[i].startsWith(m[0]); i++) code.push(lines[i]);
      i++;
      out.push({ type: "code", text: code.join("\n") });
    } else if (/^(-{3,}|\*{3,})\s*$/.test(line)) out.push({ type: "rule" }), i++;
    else if ((m = line.match(/^(#{1,4}) (.*)$/))) out.push({ type: "heading", level: m[1].length, text: m[2] }), i++;
    else if (/^> ?/.test(line)) out.push({ type: "quote", lines: takeWhile(/^> ?/) });
    else if (/^[-*] /.test(line)) out.push({ type: "list", items: takeWhile(/^[-*] /) });
    else if ((m = line.match(/^(\d+)\. /))) out.push({ type: "list", start: Number(m[1]), items: takeWhile(/^\d+\. /) });
    else out.push({ type: "line", text: line }), i++;
  }
  return out;
}

function link(href, html) {
  return `<a href="${esc(href)}"${/^https?:/i.test(href) ? ' rel="noopener"' : ""}>${html}</a>`;
}

export function render(source) {
  const tags = new Set();
  const nodes = (list) => list.map((n) => {
    if (n.type === "code") return `<code>${esc(n.text)}</code>`;
    if (n.type === "image") return `<img src="${esc(n.src)}" alt="${esc(n.alt)}" loading="lazy">`;
    if (n.type === "link") return link(n.href, nodes(n.children));
    if (n.type === "strong") return `<strong>${nodes(n.children)}</strong>`;
    if (n.type === "url") return link(n.text, esc(n.text));
    if (n.type === "tag") {
      const tag = n.text.toLowerCase();
      tags.add(tag);
      return `<a class="tag" href="/tag/${encodeURIComponent(tag)}">#${esc(n.text)}</a>`;
    }
    return esc(n.text);
  }).join("");
  const inline = (text) => nodes(parseInline(text));
  const out = [];
  let para = [];
  const flush = () => {
    if (para.length) out.push(`<p>${para.join("<br>")}</p>`);
    para = [];
  };
  for (const b of parse(source)) {
    if (b.type === "line") {
      para.push(inline(b.text));
      continue;
    }
    flush();
    if (b.type === "code") out.push(`<pre><code>${esc(b.text)}</code></pre>`);
    else if (b.type === "rule") out.push("<hr>");
    // The page title is h1, so body headings start at h2.
    else if (b.type === "heading") out.push(`<h${b.level + 1}>${inline(b.text)}</h${b.level + 1}>`);
    else if (b.type === "quote") out.push(`<blockquote><p>${b.lines.map(inline).join("<br>")}</p></blockquote>`);
    else if (b.type === "list") {
      const tag = b.start === undefined ? "ul" : "ol";
      const start = b.start === undefined || b.start === 1 ? "" : ` start="${b.start}"`;
      out.push(`<${tag}${start}>${b.items.map((t) => `<li>${inline(t)}</li>`).join("")}</${tag}>`);
    }
  }
  flush();
  return { html: out.join("\n"), tags: [...tags] };
}

export function excerpt(source, max = 120) {
  const plain = (list) => list.map((n) => (n.type === "image" ? " " : n.type === "tag" ? `#${n.text}` : n.children ? plain(n.children) : n.text)).join("");
  const text = parse(source)
    .flatMap((b) => (b.type === "code" ? [] : b.lines ?? b.items ?? [b.text ?? ""]))
    .map((line) => plain(parseInline(line)))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  const chars = [...text];
  return chars.length > max ? chars.slice(0, max).join("") + "…" : text;
}

export function firstImage(source) {
  const find = (list) => {
    for (const n of list) {
      if (n.type === "image") return n.src;
      const inner = n.children && find(n.children);
      if (inner) return inner;
    }
    return null;
  };
  for (const b of parse(source)) {
    if (b.type === "code") continue;
    for (const line of b.lines ?? b.items ?? [b.text ?? ""]) {
      const src = find(parseInline(line));
      if (src) return src;
    }
  }
  return null;
}
