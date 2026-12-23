// Temporary: copies the owner's articles from note.
import { decodeEntities } from "./markdown.js";
import { copy, copyFile, thumbKey } from "./media.js";

const SLUGS = { na695d6473cd2: "journal-auto-diary", n8db9d63df56f: "sharepoint-tree-bookmarklets", n5eca9a138fa8: "kanjioh", n906987c9cb8d: "tegalog-fileupload-plugin" };
const attr = (s, name) => { const m = s.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`)); return m ? decodeEntities(m[1]) : null; };
const words = (s) => decodeEntities(s).replace(/&hellip;/g, "…").replace(/[ \t\r\n]+/g, " ").replace(/[\\`*]/g, "\\$&").replace(/https?:\/\/\S+|#(?=[\p{L}\p{N}_])/gu, (m) => (m === "#" ? "\\#" : m));

function sizes(tag) {
  const plain = attr(tag, "src").replace(/\?.*$/, "");
  return { src: `${plain}?fit=bounds&quality=90&width=2000`, small: `${plain}?fit=bounds&format=jpeg&quality=80&width=480` };
}

/** HTML to this site's Markdown. Pictures and files come out as numbered marks to be filled in. */
export function convert(html) {
  html = html
    .replace(/<figure[^>]*embedded-service="attachment"[\s\S]*?href="([^"]+)"[\s\S]*?<strong[^>]*>([^<]+)<[\s\S]*?<\/figure>/g, (_, href, name) => `<p><a href="${href}" data-file="${name.trim()}">${name.trim()}</a></p>`)
    .replace(/<figure[^>]*data-src="([^"]+)"[^>]*embedded-service="[^"]*"[\s\S]*?<\/figure>|<figure[^>]*embedded-service="[^"]*"[^>]*data-src="([^"]+)"[\s\S]*?<\/figure>/g, (_, a, b) => `<p>\u0003${a ?? b}\u0003</p>`)
    .replace(/<table-of-contents[\s\S]*?<\/table-of-contents>/g, "");
  const codes = [], bold = [];
  const files = [], unknown = new Set(), lists = [];
  let out = "", skip = null, link = null, code = false, pre = false, quote = null;
  const block = () => { out = out.replace(/[ \t]+$/, ""); if (out && !out.endsWith("\n\n")) out += out.endsWith("\n") ? "\n" : "\n\n"; };
  const mark = (f) => `\u0001${files.push(f) - 1}\u0001`;
  for (const m of html.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<(\/?)([a-z][a-z0-9-]*)((?:"[^"]*"|[^>"])*)>|([^<]+)/gi)) {
    const [, end, name = "", rest = "", text] = m;
    const tag = name.toLowerCase();
    if (skip) { if (end && tag === skip) skip = null; continue; }
    if (text !== undefined) {
      if (pre) codes[codes.length - 1] += decodeEntities(text);
      else if (code) out += decodeEntities(text);
      else {
        const t = words(text);
        out += /(^|\n)$/.test(out) ? t.trimStart().replace(/^(>|-(?= )|\d+\.(?= ))/, (x) => (/\d/.test(x) ? x.replace(".", "\\.") : "\\" + x)) : t;
      }
      continue;
    }
    if (["script", "style", "object", "noscript", "svg", "button"].includes(tag)) { if (!end && !rest.endsWith("/")) skip = tag; }
    else if (tag === "iframe") {
      if (end) continue;
      const src = attr(rest, "src") ?? "";
      const id = src.match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})/)?.[1];
      block(); out += id ? `https://www.youtube.com/watch?v=${id}` : src; block();
      if (!id) unknown.add("iframe " + src);
    } else if (["p", "div", "figure", "section", "article"].includes(tag)) { if (!lists.length) block(); }
    else if (tag === "figcaption") { if (!end) out = out.trimEnd() + "\n"; else block(); }
    else if (tag === "br") pre ? (codes[codes.length - 1] += "\n") : (out += "\n");
    else if (tag === "hr") { block(); out += "---"; block(); }
    else if (/^h[1-6]$/.test(tag)) { block(); if (!end) out += "#".repeat(Math.min(Math.max(Number(tag[1]) - 1, 1), 4)) + " "; }
    else if (tag === "ul" || tag === "ol") { if (end) lists.pop(); else lists.push({ n: tag === "ol" ? 1 : 0 }); if (!lists.length || (lists.length === 1 && !end)) block(); }
    else if (tag === "li") { if (!end) { out = out.replace(/[ \n]+$/, (s) => (lists.at(-1)?.on ? "\n" : s)); const l = lists.at(-1); l.on = true; out += l.n ? `${l.n++}. ` : "- "; } else out = out.trimEnd() + "\n"; }
    else if (tag === "blockquote") {
      if (!end) { block(); quote = out.length; }
      else { const inner = out.slice(quote).trim(); out = out.slice(0, quote) + inner.replace(/\n{2,}/g, "\n").replace(/^/gm, "> "); quote = null; block(); }
    } else if (tag === "strong" || tag === "b") {
      if (!end) bold.push(out.length);
      else { const at = bold.pop() ?? out.length; out = out.slice(0, at) + out.slice(at).replace(/^(\s*)(\S.*?)(\s*)$/gm, "$1**$2**$3"); }
    }
    else if (tag === "pre") { block(); if (!end) codes.push(""), (out += `\u0002${codes.length - 1}\u0002`); pre = !end; if (end) block(); }
    else if (tag === "code" && !pre) { out += "`"; code = !end; }
    else if (tag === "code") continue;
    else if (tag === "img") out += `![${words(attr(rest, "alt") ?? "").replace(/[[\]]/g, "\\$&")}](${mark(sizes(rest))})`;
    else if (tag === "a") {
      if (!end) link = { at: out.length, href: attr(rest, "href") ?? "", file: attr(rest, "data-file") };
      else if (link) {
        const inner = out.slice(link.at);
        out = out.slice(0, link.at);
        const { href } = link;
        {
          if (/^!\[/.test(inner.trim()) && /\.(jpe?g|png|gif|webp)(\?|$)/i.test(href)) out += inner;
          else {
            const own = SLUGS[href.match(/^https:\/\/note\.com\/ame16\/n\/(\w+)/)?.[1]];
            const to = link.file ? mark({ pdf: href, name: link.file }) : own ? `/${own}` : href.replace(/[()\s]/g, (c) => "%" + c.charCodeAt(0).toString(16));
            out += /^!\[/.test(inner.trim()) ? `${inner}\n[${to}](${to})` : inner.trim() === href ? href : inner.trim() ? `[${inner.trim().replace(/(?<!\\)[[\]]/g, "\\$&")}](${to})` : "";
          }
        }
        link = null;
      }
    } else if (!["em", "i", "span", "small", "u", "mark", "sup", "sub", "time", "cite"].includes(tag)) unknown.add(tag);
  }
  const body = out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim()
    .replace(/\u0003([^\u0003]*)\u0003/g, (_, u) => decodeEntities(u))
    .replace(/\u0002(\d+)\u0002/g, (_, n) => "```\n" + codes[n].replace(/\n+$/, "") + "\n```");
  return { body, files, unknown: [...unknown] };
}

/** Copies up to 12 pictures at a time; call again until `remaining` is 0. */
export async function importPost(env, id, dry, existing) {
  const response = await fetch(`https://note.com/api/v3/notes/${id}`, { headers: { "user-agent": "Mozilla/5.0 (compatible; halflog)", accept: "application/json" } });
  if (!response.ok) throw new Error(`読み込めませんでした（${response.status}）。`);
  const p = (await response.json()).data;
  if (p.user?.urlname !== "ame16" || p.price || !SLUGS[id]) throw new Error("この記事は対象外です。");
  let { body, files, unknown } = convert(p.body);
  if (p.eyecatch) {
    files.push(sizes(`src="${p.eyecatch}"`));
    body = `![](\u0001${files.length - 1}\u0001)\n\n${body}`;
  }
  const names = p.hashtag_notes.map((h) => h.hashtag.name.replace(/^#/, "")).filter((n) => n !== "ハッシュタグを追加する");
  if (names.length) body += "\n\n" + names.map((n) => "#" + n.replace(/[\s・]+/g, "_")).join(" ");
  body = body.replace(/\u0001(\d+)\u0001/g, (_, n) => files[n].pdf ?? files[n].src);
  const slug = SLUGS[id];
  const old = await existing(slug);
  if (old) body = old.body;
  const failed = [];
  let done = 0, remaining = 0;
  for (const f of files) {
    const from = f.pdf ?? f.src;
    if (dry || !body.includes(`(${from})`)) continue;
    if (done >= 12) { remaining++; continue; }
    done++;
    const to = f.pdf ? await copyFile(env, f.pdf, f.name) : await copy(env, f.src).catch(() => null);
    if (!to) { failed.push(from); continue; }
    body = body.replaceAll(`(${from})`, `(${to})`);
    if (f.pdf) continue;
    const small = await fetch(f.small).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
    if (small && small.byteLength < 500000) await env.MEDIA.put(thumbKey(to.slice(7)), small, { httpMetadata: { contentType: "image/jpeg" } });
  }
  return {
    post: { title: p.name, slug, id: old?.id, date: p.publish_at.replace("T", " ").slice(0, 16), body },
    report: { files: files.length, copied: done, remaining, failed, unknown, left: body.match(/&\w+;/g) ?? [], link: p.note_url },
  };
}
