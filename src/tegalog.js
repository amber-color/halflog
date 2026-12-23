// Reads the public pages of てがろぐ (https://www.nishishi.com/cgi/tegalog/) into halflog posts.
// Works on plain text without a DOM, so the server and the browser share it.
import { toMarkdown } from "../editor/convert.js";
import { safeUrl } from "./markdown.js";

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
const decode = (s) =>
  s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
    if (name) return NAMED[name.toLowerCase()] ?? all;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

const VOID = new Set(["br", "img", "hr", "input", "source", "wbr", "meta", "link", "embed"]);
const TOKEN = /<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>|<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>|[^<]+|</gi;

/** Builds a light tree of { tag, attrs, kids } and strings. Stops when the first element closes. */
function tree(html) {
  const root = { tag: "", attrs: {}, kids: [] };
  const open = [root];
  for (const m of html.matchAll(TOKEN)) {
    const top = open.at(-1);
    if (m[0].startsWith("<!--") || m[1]) continue;
    if (!m[3]) {
      top.kids.push(decode(m[0]));
      continue;
    }
    const tag = m[3].toLowerCase();
    if (m[2]) {
      const i = open.findLastIndex((n) => n.tag === tag);
      if (i > 0) open.length = i;
      if (open.length === 1) break;
      continue;
    }
    const attrs = {};
    for (const a of m[4].matchAll(/([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g)) attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? "");
    const node = { tag, attrs, kids: [] };
    top.kids.push(node);
    if (!VOID.has(tag)) open.push(node);
    else if (open.length === 1) break;
  }
  return root.kids[0] ?? root;
}

const has = (n, name) => ` ${n.attrs.class ?? ""} `.includes(` ${name} `);
const textOf = (n) => (typeof n === "string" ? n : n.kids.map(textOf).join(""));

/** One post's body. Pictures are listed so their addresses can be replaced before calling markdown(). */
function read(box, base) {
  const at = (u) => {
    try {
      return new URL(u, base).href;
    } catch {
      return "";
    }
  };
  const blocks = [];
  const pictures = [];
  let line = null;
  const flush = () => {
    if (line) blocks.push({ type: "paragraph", content: line });
    line = null;
  };
  const put = (node) => (line ??= []).push(node);
  const text = (s, marks) => {
    s = s.replace(/[ \t]*[\r\n]+[ \t]*/g, "");
    if (s) put({ type: "text", text: s, ...(marks.length && { marks }) });
  };
  const inside = (n, marks) => n.kids.forEach((k) => walk(k, marks));
  /** Collects an element's content on lines of its own. */
  const alone = (n, marks) => {
    const [outer, held] = [line, blocks.length];
    line = null;
    inside(n, marks);
    flush();
    line = outer;
    const lines = blocks.splice(held).filter((b) => b.type === "paragraph");
    return lines.length ? lines : [{ type: "paragraph" }];
  };

  function walk(n, marks) {
    if (typeof n === "string") return text(n, marks);
    const { tag, attrs } = n;
    if (tag === "rp" || has(n, "readmorebutton")) return;
    if (tag === "br") {
      line ??= [];
      flush();
    } else if (tag === "img" || (tag === "a" && has(n, "imagelink"))) {
      const node = { type: "image", attrs: { src: at(tag === "a" ? attrs.href : attrs.src), alt: "" } };
      pictures.push(node);
      put(node);
    } else if (tag === "a" && has(n, "taglink")) {
      const before = line?.at(-1)?.text;
      text((before && /[\p{L}\p{N}_&/]$/u.test(before) ? " " : "") + textOf(n).trim(), []);
    } else if (tag === "a") {
      const href = attrs.href ? at(attrs.href) : "";
      if (textOf(n).trim() === href) text(href, []);
      else inside(n, href && safeUrl(href) ? [...marks, { type: "link", attrs: { href } }] : marks);
    } else if (["iframe", "video", "audio"].includes(tag)) {
      const src = attrs.src ?? n.kids.find((k) => k.tag === "source")?.attrs.src;
      if (!src) return;
      const id = at(src).match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]+)/)?.[1];
      flush();
      text(id ? `https://www.youtube.com/watch?v=${id}` : at(src), []);
      flush();
    } else if (tag === "ul" || tag === "ol") {
      flush();
      const items = n.kids.filter((k) => k.tag === "li").map((li) => ({ type: "list_item", content: [{ type: "paragraph", content: alone(li, marks).flatMap((p) => p.content ?? []) }] }));
      if (items.length) blocks.push(tag === "ul" ? { type: "bullet_list", content: items } : { type: "ordered_list", attrs: { start: Number(attrs.start) || 1 }, content: items });
    } else if (tag === "q" || tag === "blockquote") {
      flush();
      blocks.push({ type: "blockquote", content: alone(n, marks) });
    } else if (tag === "rt") text(`（${textOf(n)}）`, marks);
    else if (tag === "b" || tag === "strong") inside(n, marks.some((m) => m.type === "strong") ? marks : [...marks, { type: "strong" }]);
    else {
      const own = tag === "div" || tag === "p";
      if (own) flush();
      inside(n, marks);
      if (own) flush();
    }
  }
  inside(box, []);
  flush();
  return { pictures, markdown: () => toMarkdown({ type: "doc", content: blocks }) };
}

/** Finds the posts on one page. Bodies are only worked out when open() is called. */
export function posts(html, base) {
  const out = [];
  const links = [...html.matchAll(/<a\b[^>]*href="[^"&]*\?postid=(\d+)"[^>]*>([^<]*)<\/a>/g)]
    .map((m) => ({ m, when: m[2].match(/(\d{4})[/.年-](\d{1,2})[/.月-](\d{1,2})\D+(\d{1,2}):(\d{2})/) }))
    .filter((l) => l.when);
  links.forEach(({ m, when }, i) => {
    const part = html.slice(m.index, links[i + 1]?.m.index);
    const body = part.search(/<(?:div|p)\b[^>]*class="(?:comment|onelogcomment)[ "]/);
    if (body < 0) return;
    const two = (s) => s.padStart(2, "0");
    out.push({
      number: Number(m[1]),
      source: new URL(`?postid=${m[1]}`, base).href,
      at: `${when[1]}-${two(when[2])}-${two(when[3])} ${two(when[4])}:${when[5]}`,
      categories: [...part.matchAll(/<a\b[^>]*class="categorylink\b[^>]*>([\s\S]*?)<\/a>/g)].map((c) => decode(c[1].replace(/<[^>]*>/g, "")).trim()).filter(Boolean),
      open: () => read(tree(part.slice(body)), base),
    });
  });
  return out;
}

/** The address of one page of posts, oldest first, so that links always point back to posts already moved. */
export const pageUrl = (base, n) => `${base}?order=reverse&page=${n}`;

export function baseOf(url) {
  const base = new URL(url);
  if (!/^https?:$/.test(base.protocol)) throw new TypeError("not a web address");
  base.search = base.hash = "";
  return base.href;
}

const asTag = (name) => "#" + name.replace(/[^\p{L}\p{N}_ー]+/gu, "_");

/** Points links at the moved posts and adds the categories as hashtags. */
export function finish(body, known, categories) {
  for (const [source, id] of known) body = body.replaceAll(`](${source})`, `](/${id})`);
  const tags = categories.map(asTag).filter((t) => !new RegExp(`${t}(?![\\p{L}\\p{N}_ー])`, "iu").test(body));
  return tags.length ? body + (/(^|\s)#\S+$/.test(body) ? " " : "\n") + tags.join(" ") : body;
}
