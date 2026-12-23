// Previews for links: the title, summary and picture a page offers about itself, kept in the database.
import { decodeEntities } from "./markdown.js";

const DAY = 86400000;
const MOST = 6; // new addresses looked up for one request

export function youtube(url) {
  const m = url.match(/^https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{11})(?![\w-])/i);
  if (!m) return null;
  const at = url.match(/[?&#](?:t|start)=(?:(\d+)h)?(?:(\d+)m)?(\d+)?s?/);
  return { id: m[1], start: at ? Number(at[1] ?? 0) * 3600 + Number(at[2] ?? 0) * 60 + Number(at[3] ?? 0) : 0 };
}

/** What is known about these addresses, and which ones still have to be looked up. */
export async function known(db, urls) {
  if (!urls.length) return { cards: new Map(), missing: [] };
  const { results } = await db.prepare("SELECT * FROM cards WHERE url IN (SELECT value FROM json_each(?))").bind(JSON.stringify(urls)).all();
  const now = Date.now();
  const rows = new Map(results.map((r) => [r.url, r]));
  const missing = urls.filter((u) => {
    const r = rows.get(u);
    return !r || r.checked_at < now - (r.title ? 60 : 3) * DAY;
  });
  return { cards: new Map(results.filter((r) => r.title).map((r) => [r.url, r])), missing: missing.slice(0, MOST) };
}

/** Looks the addresses up and remembers the answer, also when there is nothing to show. */
export async function lookUp(db, urls) {
  const found = await Promise.all(urls.map((u) => ask(u).catch(() => null)));
  if (!found.length) return;
  await db.batch(
    found.map((c, i) =>
      db
        .prepare(
          // A failed refresh keeps what was there before.
          `INSERT INTO cards (url, title, about, image, site, checked_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
           ON CONFLICT (url) DO UPDATE SET checked_at = ?6${c ? ", title = ?2, about = ?3, image = ?4, site = ?5" : ""}`,
        )
        .bind(urls[i], c?.title ?? "", c?.about ?? "", c?.image ?? "", c?.site ?? "", Date.now()),
    ),
  );
}

const cut = (s, n) => {
  const chars = [...(s ?? "").replace(/\s+/g, " ").trim()];
  return chars.length > n ? chars.slice(0, n).join("") + "…" : chars.join("");
};
const HEADERS = { "user-agent": "Mozilla/5.0 (compatible; halflog link preview)", accept: "text/html,application/xhtml+xml", "accept-language": "ja,en;q=0.8" };

async function ask(url) {
  const signal = AbortSignal.timeout(5000);
  if (youtube(url)) {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, { signal });
    if (!r.ok) return null;
    const { title, author_name } = await r.json();
    return { title: cut(title, 120), about: cut(author_name, 80), image: "", site: "YouTube" };
  }
  const response = await fetch(url, { headers: HEADERS, signal });
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || !/html/i.test(type)) {
    await response.body?.cancel();
    return null;
  }
  return describe(decode(await start(response), type), response.url || url);
}

/** Only the beginning of a page is needed, and only that much is read. */
async function start(response, most = 300000) {
  const reader = response.body.getReader();
  const parts = [];
  let size = 0;
  while (size < most) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.length;
  }
  reader.cancel().catch(() => {});
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) all.set(p, at), (at += p.length);
  return all;
}

export function decode(bytes, type) {
  const name = type.match(/charset=["']?([\w-]+)/i)?.[1] ?? new TextDecoder("latin1").decode(bytes.subarray(0, 2048)).match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(name).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

export function describe(html, base) {
  const end = html.search(/<\/head>|<body[\s>]/i);
  const head = (end > 0 ? html.slice(0, end) : html.slice(0, 200000)).replace(/<!--[\s\S]*?-->|<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, "");
  const meta = {};
  for (const [tag] of head.matchAll(/<meta\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
    const at = {};
    for (const a of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) at[a[1].toLowerCase()] = decodeEntities(a[2] ?? a[3] ?? a[4] ?? "");
    const key = (at.property ?? at.name ?? "").toLowerCase();
    if (key && at.content) meta[key] ??= at.content;
  }
  const title = cut(meta["og:title"] ?? meta["twitter:title"] ?? decodeEntities(head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ""), 120);
  if (!title) return null;
  let image = "";
  try {
    const u = new URL(meta["og:image:secure_url"] ?? meta["og:image"] ?? meta["twitter:image"] ?? "", base);
    if ((meta["og:image"] ?? meta["twitter:image"] ?? meta["og:image:secure_url"]) && /^https?:$/.test(u.protocol)) image = u.href.replace(/^http:/, "https:");
  } catch {
    // a broken address just means no picture
  }
  return { title, about: cut(meta["og:description"] ?? meta["twitter:description"] ?? meta.description, 160), image: image.length < 2000 ? image : "", site: cut(meta["og:site_name"], 60) };
}
