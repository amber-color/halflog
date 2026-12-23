// Temporary: copies the articles of the old WordPress site.
import { decodeEntities } from "./markdown.js";
import { copy, copyPdf, thumbKey } from "./media.js";

const SITE = "https://ame.holy.jp";
const slugOf = (s) => decodeURIComponent(s).toLowerCase().replace(/_/g, "-");
const attr = (s, name) => { const m = s.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`)); return m ? decodeEntities(m[1]) : null; };
const words = (s) => decodeEntities(s).replace(/&hellip;/g, "…").replace(/\s+/g, " ").replace(/[\\`*]/g, "\\$&").replace(/#(?=[\p{L}\p{N}_])/gu, "\\#");

function sizes(tag) {
  const all = (attr(tag, "srcset") ?? "").split(",").map((s) => s.trim().match(/^(\S+) (\d+)w$/)).filter(Boolean).map((m) => ({ url: m[1], w: Number(m[2]) })).sort((a, b) => a.w - b.w);
  const src = attr(tag, "src");
  return { src: all.at(-1)?.url ?? src, small: all.find((s) => s.w >= 480)?.url ?? src };
}

/** HTML to this site's Markdown. Pictures and files come out as numbered marks to be filled in. */
export function convert(html) {
  const files = [], unknown = new Set(), lists = [];
  let out = "", skip = null, link = null, code = false, pre = false, quote = null;
  const block = () => { out = out.replace(/[ \t]+$/, ""); if (out && !out.endsWith("\n\n")) out += out.endsWith("\n") ? "\n" : "\n\n"; };
  const mark = (f) => `\u0001${files.push(f) - 1}\u0001`;
  for (const m of html.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<(\/?)([a-z][a-z0-9-]*)((?:"[^"]*"|[^>"])*)>|([^<]+)/gi)) {
    const [, end, name = "", rest = "", text] = m;
    const tag = name.toLowerCase();
    if (skip) { if (end && tag === skip) skip = null; continue; }
    if (text !== undefined) {
      if (pre) out += decodeEntities(text);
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
    else if (tag === "br") out += "\n";
    else if (tag === "hr") { block(); out += "---"; block(); }
    else if (/^h[1-6]$/.test(tag)) { block(); if (!end) out += "#".repeat(Math.min(Math.max(Number(tag[1]) - 1, 1), 4)) + " "; }
    else if (tag === "ul" || tag === "ol") { if (end) lists.pop(); else lists.push({ n: tag === "ol" ? 1 : 0 }); if (!lists.length || (lists.length === 1 && !end)) block(); }
    else if (tag === "li") { if (!end) { out = out.replace(/[ \n]+$/, (s) => (lists.at(-1)?.on ? "\n" : s)); const l = lists.at(-1); l.on = true; out += l.n ? `${l.n++}. ` : "- "; } else out = out.trimEnd() + "\n"; }
    else if (tag === "blockquote") {
      if (!end) { block(); quote = out.length; }
      else { const inner = out.slice(quote).trim(); out = out.slice(0, quote) + inner.replace(/\n{2,}/g, "\n").replace(/^/gm, "> "); quote = null; block(); }
    } else if (tag === "strong" || tag === "b") { if (end && out.endsWith("**")) out = out.slice(0, -2); else out += "**"; }
    else if (tag === "pre") { block(); out += end ? "" : "```\n"; if (end) out = out.trimEnd() + "\n```"; pre = !end; block(); }
    else if (tag === "code" && !pre) { out += "`"; code = !end; }
    else if (tag === "code") continue;
    else if (tag === "img") out += `![${words(attr(rest, "alt") ?? "").replace(/[[\]]/g, "\\$&")}](${mark(sizes(rest))})`;
    else if (tag === "a") {
      if (!end) link = { at: out.length, href: attr(rest, "href") ?? "", drop: /wp-block-file__button/.test(rest) };
      else if (link) {
        const inner = out.slice(link.at);
        out = out.slice(0, link.at);
        const { href } = link;
        if (!link.drop) {
          if (/^!\[/.test(inner.trim()) && /\.(jpe?g|png|gif|webp)$/i.test(href)) out += inner;
          else {
            const own = href.match(/^(?:https?:\/\/ame\.holy\.jp)?\/([\w%-]+)\/?$/);
            const to = /\.pdf$/i.test(href) ? mark({ pdf: href }) : own ? `/${slugOf(own[1])}` : href.replace(/[()\s]/g, (c) => "%" + c.charCodeAt(0).toString(16));
            out += /^!\[/.test(inner.trim()) ? `${inner}\n[${to}](${to})` : inner.trim() ? `[${inner.trim().replace(/(?<!\\)[[\]]/g, "\\$&")}](${to})` : "";
          }
        }
        link = null;
      }
    } else if (!["em", "i", "span", "small", "u", "mark", "sup", "sub", "time", "cite"].includes(tag)) unknown.add(tag);
  }
  return { body: out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(), files, unknown: [...unknown] };
}

/** Copies up to 12 pictures at a time; call again until `remaining` is 0. */
export async function importPost(env, id, dry, existing) {
  const response = await fetch(`${SITE}/wp-json/wp/v2/posts/${id}?_embed=wp:featuredmedia,wp:term`, { headers: { "user-agent": "halflog" } });
  if (!response.ok) throw new Error(`読み込めませんでした（${response.status}）。`);
  const p = await response.json();
  let { body, files, unknown } = convert(p.content.rendered);
  const cover = p._embedded?.["wp:featuredmedia"]?.[0];
  const stem = (u) => u?.replace(/-\d+x\d+(?=\.\w+$)/, "").replace(/-scaled(?=\.\w+$)/, "");
  if (cover?.source_url && !files.some((f) => stem(f.src) === stem(cover.source_url))) {
    const all = Object.values(cover.media_details?.sizes ?? {}).sort((a, b) => a.width - b.width);
    files.push({ src: cover.source_url, small: all.find((s) => s.width >= 480 && !/thumb/.test(s.mime_type))?.source_url ?? cover.source_url });
    body = `![${(cover.alt_text ?? "").replace(/[[\]\n]/g, "")}](\u0001${files.length - 1}\u0001)\n\n${body}`;
  }
  const names = [...new Set((p._embedded?.["wp:term"] ?? []).flat().map((t) => decodeEntities(t.name)).filter((n) => n && n !== "未分類"))];
  if (names.length) body += "\n\n" + names.map((n) => "#" + n.replace(/[\s・]+/g, "_")).join(" ");
  body = body.replace(/\u0001(\d+)\u0001/g, (_, n) => encodeURI(decodeURI(files[n].pdf ?? files[n].src)));
  const slug = slugOf(p.slug);
  const old = await existing(slug);
  if (old) body = old.body;
  const failed = [];
  let done = 0, remaining = 0;
  for (const f of files) {
    const from = encodeURI(decodeURI(f.pdf ?? f.src));
    if (dry || !body.includes(`(${from})`)) continue;
    if (done >= 12) { remaining++; continue; }
    done++;
    const to = f.pdf ? await copyPdf(env, f.pdf) : await copy(env, f.src).catch(() => null);
    if (!to) { failed.push(from); continue; }
    body = body.replaceAll(`(${from})`, `(${to})`);
    if (f.pdf || !/\.jpe?g$/i.test(f.small)) continue;
    const small = await fetch(f.small).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
    if (small && small.byteLength < 500000) await env.MEDIA.put(thumbKey(to.slice(7)), small, { httpMetadata: { contentType: "image/jpeg" } });
  }
  return {
    post: { title: decodeEntities(p.title.rendered), slug, id: old?.id, date: p.date.replace("T", " ").slice(0, 16), body },
    report: { files: files.length, copied: done, remaining, failed, unknown, left: body.match(/&\w+;/g) ?? [], link: p.link },
  };
}
