// A small, safe Markdown subset. Every piece of user text is escaped; raw HTML is never passed through.

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const TAG = "[\\p{L}\\p{N}_ー]*\\p{L}[\\p{L}\\p{N}_ー]*";
const INLINE = new RegExp(
  [
    "`([^`\\n]+)`", // 1 code
    "!\\[([^\\]\\n]*)\\]\\(([^)\\s]+)\\)", // 2 alt, 3 src
    "\\[([^\\]\\n]+)\\]\\(([^)\\s]+)\\)", // 4 text, 5 href
    "\\*\\*([^*\\n]+)\\*\\*", // 6 bold
    "(https?:\\/\\/[^\\s<>\"'`、。」』）】]+)", // 7 bare URL
    `(?<![\\p{L}\\p{N}_&/])#(${TAG})`, // 8 hashtag
  ].join("|"),
  "gu",
);

const safeUrl = (u) => (/^(https?:\/\/|mailto:)/i.test(u) || /^[/#](?![/\\])/.test(u) || u === "/" ? u : null);

function link(href, html) {
  const outside = /^https?:/i.test(href);
  return `<a href="${esc(href)}"${outside ? ' rel="noopener"' : ""}>${html}</a>`;
}

function inline(text, tags, inLink = false) {
  let out = "";
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    out += esc(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1] !== undefined) out += `<code>${esc(m[1])}</code>`;
    else if (m[3] !== undefined) {
      const src = safeUrl(m[3]);
      out += src ? `<img src="${esc(src)}" alt="${esc(m[2])}" loading="lazy">` : esc(m[0]);
    } else if (m[5] !== undefined) {
      const href = safeUrl(m[5]);
      out += href && !inLink ? link(href, inline(m[4], tags, true)) : esc(m[0]);
    } else if (m[6] !== undefined) out += `<strong>${inline(m[6], tags, inLink)}</strong>`;
    else if (inLink) out += esc(m[0]);
    else if (m[7] !== undefined) {
      const tail = m[7].match(/[.,!?:;)]+$/)?.[0] ?? "";
      const url = m[7].slice(0, m[7].length - tail.length);
      out += link(url, esc(url)) + esc(tail);
    } else {
      const tag = m[8].toLowerCase();
      tags.add(tag);
      out += `<a class="tag" href="/tag/${encodeURIComponent(tag)}">#${esc(m[8])}</a>`;
    }
  }
  return out + esc(text.slice(last));
}

const BLOCK_START = /^(```|#{1,4} |> ?|[-*] |\d+\. |(-{3,}|\*{3,})\s*$)/;

export function render(source) {
  const tags = new Set();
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
    if (!line.trim()) i++;
    else if (line.startsWith("```")) {
      const code = [];
      for (i++; i < lines.length && !lines[i].startsWith("```"); i++) code.push(lines[i]);
      i++;
      out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`);
    } else if (/^(-{3,}|\*{3,})\s*$/.test(line)) {
      out.push("<hr>");
      i++;
    } else if ((m = line.match(/^(#{1,4}) (.*)$/))) {
      // The page title is h1, so body headings start at h2.
      const level = m[1].length + 1;
      out.push(`<h${level}>${inline(m[2], tags)}</h${level}>`);
      i++;
    } else if (/^> ?/.test(line)) {
      out.push(`<blockquote><p>${takeWhile(/^> ?/).map((l) => inline(l, tags)).join("<br>")}</p></blockquote>`);
    } else if (/^[-*] /.test(line)) {
      out.push(`<ul>${takeWhile(/^[-*] /).map((l) => `<li>${inline(l, tags)}</li>`).join("")}</ul>`);
    } else if ((m = line.match(/^(\d+)\. /))) {
      const start = m[1] === "1" ? "" : ` start="${Number(m[1])}"`;
      out.push(`<ol${start}>${takeWhile(/^\d+\. /).map((l) => `<li>${inline(l, tags)}</li>`).join("")}</ol>`);
    } else {
      const para = [lines[i++]];
      while (i < lines.length && lines[i].trim() && !BLOCK_START.test(lines[i])) para.push(lines[i++]);
      out.push(`<p>${para.map((l) => inline(l, tags)).join("<br>")}</p>`);
    }
  }
  return { html: out.join("\n"), tags: [...tags] };
}

export function excerpt(source, max = 120) {
  const text = String(source ?? "")
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^(#{1,4} |> ?|[-*] |\d+\. )/gm, "")
    .replace(/\*\*|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const chars = [...text];
  return chars.length > max ? chars.slice(0, max).join("") + "…" : text;
}

export const firstImage = (source) => safeUrl(String(source ?? "").match(/!\[[^\]]*\]\(([^)\s]+)\)/)?.[1] ?? "");
