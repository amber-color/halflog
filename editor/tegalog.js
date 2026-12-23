// Reads the public pages of てがろぐ (https://www.nishishi.com/cgi/tegalog/) into halflog posts.
import { safeUrl } from "../src/markdown.js";
import { toMarkdown } from "./convert.js";

/** Turns one post's HTML into Markdown. Pictures are listed so their addresses can be replaced before calling markdown(). */
export function read(box, base) {
  const at = (u) => new URL(u, base).href;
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
  const inside = (el, marks) => el.childNodes.forEach((n) => walk(n, marks));
  const alone = (el, marks) => {
    // Collects an element's content on lines of its own.
    const [outer, held] = [line, blocks.length];
    line = null;
    inside(el, marks);
    flush();
    line = outer;
    const lines = blocks.splice(held);
    return lines.length ? lines : [{ type: "paragraph" }];
  };

  function walk(n, marks) {
    if (n.nodeType === 3) return text(n.data, marks);
    if (n.nodeType !== 1) return;
    const tag = n.localName;
    if (["script", "style", "rp"].includes(tag) || n.matches(".readmorebutton")) return;
    if (tag === "br") {
      line ??= [];
      flush();
    } else if (n.matches("a.imagelink, img")) {
      const src = at(tag === "a" ? n.getAttribute("href") : n.getAttribute("src"));
      const node = { type: "image", attrs: { src, alt: "" } };
      pictures.push(node);
      put(node);
    } else if (n.matches("a.taglink")) {
      const before = line?.at(-1)?.text;
      text((before && /[\p{L}\p{N}_&/]$/u.test(before) ? " " : "") + n.textContent.trim(), []);
    } else if (tag === "a") {
      const href = n.hasAttribute("href") ? at(n.getAttribute("href")) : "";
      if (n.textContent.trim() === href) text(href, []);
      else inside(n, safeUrl(href) ? [...marks, { type: "link", attrs: { href } }] : marks);
    } else if (tag === "iframe" || tag === "video" || tag === "audio") {
      const src = n.getAttribute("src") ?? n.querySelector("source")?.getAttribute("src");
      if (!src) return;
      const id = at(src).match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]+)/)?.[1];
      flush();
      text(id ? `https://www.youtube.com/watch?v=${id}` : at(src), []);
      flush();
    } else if (tag === "ul" || tag === "ol") {
      flush();
      const items = [...n.children].map((li) => ({ type: "list_item", content: [{ type: "paragraph", content: alone(li, marks).flatMap((p) => p.content ?? []) }] }));
      if (items.length) blocks.push(tag === "ul" ? { type: "bullet_list", content: items } : { type: "ordered_list", attrs: { start: Number(n.getAttribute("start")) || 1 }, content: items });
    } else if (tag === "q" || tag === "blockquote") {
      flush();
      blocks.push({ type: "blockquote", content: alone(n, marks) });
    } else if (tag === "rt") {
      text(`（${n.textContent}）`, marks);
    } else if (tag === "b" || tag === "strong") {
      inside(n, marks.some((m) => m.type === "strong") ? marks : [...marks, { type: "strong" }]);
    } else {
      const own = ["div", "p"].includes(tag);
      if (own) flush();
      inside(n, marks);
      if (own) flush();
    }
  }
  inside(box, []);
  flush();
  return { pictures, markdown: () => toMarkdown({ type: "doc", content: blocks }) };
}

/** Finds the posts on one page. */
export function posts(html, base) {
  const page = new DOMParser().parseFromString(html, "text/html");
  return [...page.querySelectorAll('a[href*="postid="]')].flatMap((a) => {
    const when = a.textContent.match(/(\d{4})[/.年-](\d{1,2})[/.月-](\d{1,2})\D+(\d{1,2}):(\d{2})/);
    const number = a.getAttribute("href").match(/^[^&]*\?postid=(\d+)$/)?.[1];
    const box = a.closest(".onelogbox, .onelog, article") ?? a.parentElement?.parentElement;
    const body = box?.querySelector(".comment, .onelogcomment");
    if (!when || !number || !body) return [];
    const two = (s) => s.padStart(2, "0");
    const [, y, m, d, hh, mm] = when;
    return [{
      number: Number(number),
      source: new URL(`?postid=${number}`, base).href,
      at: `${y}-${two(m)}-${two(d)} ${two(hh)}:${mm}`,
      categories: [...box.querySelectorAll("a.categorylink")].map((c) => c.textContent.trim()).filter(Boolean),
      ...read(body, base),
    }];
  });
}

export const asTag = (name) => "#" + name.replace(/[^\p{L}\p{N}_ー]+/gu, "_");
