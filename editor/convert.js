// Markdown <-> editor document (plain ProseMirror JSON, so this file needs no libraries).
// One line of Markdown is one paragraph in the editor; a blank line is an empty paragraph.
import { BARE_URL, parse, parseInline } from "../src/markdown.js";

function inlineToDoc(text) {
  const out = [];
  const walk = (list, marks) => {
    for (const n of list) {
      if (n.type === "image") out.push({ type: "image", attrs: { src: n.src, alt: n.alt } });
      else if (n.type === "strong") walk(n.children, [...marks, { type: "strong" }]);
      else if (n.type === "link") walk(n.children, [...marks, { type: "link", attrs: { href: n.href } }]);
      else {
        const t = n.type === "tag" ? `#${n.text}` : n.text;
        const own = n.type === "code" ? [{ type: "code" }] : marks;
        if (t) out.push({ type: "text", text: t, ...(own.length && { marks: own }) });
      }
    }
  };
  walk(parseInline(text), []);
  return out;
}

const withContent = (node, content) => (content.length ? { ...node, content } : node);
const paragraph = (text) => withContent({ type: "paragraph" }, inlineToDoc(text));

export function toDoc(source) {
  const content = parse(source).map((b) => {
    if (b.type === "blank") return { type: "paragraph" };
    if (b.type === "line") return paragraph(b.text);
    if (b.type === "rule") return { type: "horizontal_rule" };
    if (b.type === "code") return withContent({ type: "code_block" }, b.text ? [{ type: "text", text: b.text }] : []);
    if (b.type === "heading") return withContent({ type: "heading", attrs: { level: b.level } }, inlineToDoc(b.text));
    if (b.type === "quote") return { type: "blockquote", content: b.lines.map(paragraph) };
    const items = b.items.map((t) => ({ type: "list_item", content: [paragraph(t)] }));
    return b.start === undefined ? { type: "bullet_list", content: items } : { type: "ordered_list", attrs: { start: b.start }, content: items };
  });
  return { type: "doc", content };
}

const url = (u) => u.replace(/[()\s]/g, (c) => ({ "(": "%28", ")": "%29" })[c] ?? encodeURIComponent(c));

function escapeText(text, inLink) {
  const plain = (s) =>
    s
      .replace(/\\(?=[\\`*[\]#>.-]|$)/g, "\\\\")
      .replace(/[`*]/g, "\\$&")
      .replace(inLink ? /[[\]]/g : /\[(?=[^\n]*\]\()/g, "\\$&");
  // Addresses keep their own characters; only the words around them are escaped.
  return text.split(new RegExp(`(${BARE_URL})`)).map((s, i) => (i % 2 && !inLink && !/[`*]/.test(s) ? s : plain(s))).join("");
}

function inlineToMarkdown(nodes = []) {
  const mark = (n, type) => n.marks?.find((m) => m.type === type);
  // Neighbours that share a mark are written inside one pair of symbols.
  const group = (list, key, wrap, next) => {
    let out = "";
    for (let i = 0; i < list.length; ) {
      const k = key(list[i]);
      let j = i + 1;
      while (j < list.length && key(list[j]) === k) j++;
      const inner = next(list.slice(i, j), k);
      out += k === null ? inner : wrap(inner, k);
      i = j;
    }
    return out;
  };
  const leaf = (list, href) =>
    list.map((n) => {
      if (n.type === "image") return `![${escapeText(n.attrs.alt ?? "", true)}](${url(n.attrs.src)})`;
      const t = n.text.replace(/\n/g, " ");
      return mark(n, "code") && !t.includes("`") ? `\`${t}\`` : escapeText(t, href !== null);
    }).join("");
  const isText = (n) => n.type !== "image";
  const strong = (list, href) => group(list, (n) => (isText(n) && mark(n, "strong") ? "b" : null), (s) => `**${s}**`, (l) => leaf(l, href));
  // Links go outside bold, so a partly bold link stays one link.
  return group(nodes, (n) => (isText(n) ? (mark(n, "link")?.attrs.href ?? null) : null), (s, href) => `[${s}](${url(href)})`, strong);
}

/** Keeps a plain line that happens to look like a heading, list, quote or rule from becoming one. */
const guard = (line) =>
  line.replace(/^(#{1,4}(?= )|>|-(?= )|-(?=-{2,}\s*$))/, "\\$1").replace(/^(\d+)\.(?= )/, "$1\\.");

export function toMarkdown(doc) {
  const line = (p) => inlineToMarkdown(p.content);
  const out = (doc.content ?? []).map((b) => {
    if (b.type === "horizontal_rule") return "---";
    if (b.type === "heading") return `${"#".repeat(b.attrs.level)} ${line(b)}`;
    if (b.type === "code_block") {
      const text = (b.content ?? []).map((n) => n.text).join("");
      const fence = "`".repeat(Math.max(3, ...[...text.matchAll(/^`+/gm)].map((m) => m[0].length + 1)));
      return `${fence}\n${text}\n${fence}`;
    }
    if (b.type === "blockquote") return b.content.map((p) => `> ${line(p)}`.trimEnd()).join("\n");
    if (b.type === "bullet_list") return b.content.map((li) => `- ${line(li.content[0])}`).join("\n");
    if (b.type === "ordered_list") return b.content.map((li, i) => `${(b.attrs?.start ?? 1) + i}. ${line(li.content[0])}`).join("\n");
    return guard(line(b));
  });
  return out.join("\n").replace(/\s+$/, "");
}
