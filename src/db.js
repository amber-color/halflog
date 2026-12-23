import { excerpt, render } from "./markdown.js";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL DEFAULT '',
    slug TEXT UNIQUE,
    body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'published',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    published_at INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS posts_by_date ON posts (status, published_at DESC, id DESC)`,
  `CREATE TABLE IF NOT EXISTS tags (
    post_id INTEGER NOT NULL, tag TEXT NOT NULL, PRIMARY KEY (tag, post_id)
  ) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS tags_by_post ON tags (post_id)`,
  `CREATE TABLE IF NOT EXISTS old_slugs (slug TEXT PRIMARY KEY, post_id INTEGER NOT NULL) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS imports (source TEXT PRIMARY KEY, post_id INTEGER NOT NULL) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT NOT NULL, at INTEGER NOT NULL)`,
];

let ready;
/** Creates the tables on first use, so setup needs no migration command. */
export function ensureSchema(db) {
  ready ??= db.batch(SCHEMA.map((s) => db.prepare(s))).catch((e) => {
    ready = undefined;
    throw e;
  });
  return ready;
}

export const PAGE_SIZE = 20;
const RESERVED = new Set(["admin", "posts", "notes", "images", "calendar", "mcp", "tag", "search", "media", "feed"]);

export function slugError(slug) {
  if (!slug) return null;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 80) return "URLは半角の英小文字、数字、ハイフンで入力してください。";
  if (/^\d+$/.test(slug)) return "数字だけのURLは、つぶやきの番号と重なるので使えません。";
  if (RESERVED.has(slug)) return `「${slug}」はhalflogが使っているURLなので、別の名前にしてください。`;
  return null;
}

export const pathOf = (post) => "/" + (post.slug || post.id);

/** Returns up to PAGE_SIZE posts plus whether another page follows. */
export async function list(db, { kind, tag, q, page = 1, status = "published" } = {}) {
  const where = ["p.status = ?"];
  const args = [status];
  if (kind === "posts") where.push("p.title <> ''");
  if (kind === "notes") where.push("p.title = ''");
  if (kind === "images") where.push("instr(p.body, '![') > 0");
  if (tag) {
    where.push("p.id IN (SELECT post_id FROM tags WHERE tag = ?)");
    args.push(tag);
  }
  // instr() rather than LIKE: D1 caps LIKE patterns at 50 bytes, about 16 Japanese characters.
  for (const word of q ? q.split(/\s+/).filter(Boolean).slice(0, 5) : []) {
    where.push("instr(lower(p.title || ' ' || p.body), ?) > 0");
    args.push(word.toLowerCase());
  }
  const { results } = await db
    .prepare(
      `SELECT p.* FROM posts p WHERE ${where.join(" AND ")}
       ORDER BY p.published_at DESC, p.id DESC LIMIT ? OFFSET ?`,
    )
    .bind(...args, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE)
    .all();
  return { posts: results.slice(0, PAGE_SIZE), more: results.length > PAGE_SIZE };
}

/** Posts published in [from, to), newest first, with the nearest post on either side. */
export async function between(db, from, to) {
  const [posts, before, after] = await db.batch([
    db.prepare("SELECT * FROM posts WHERE status = 'published' AND published_at >= ? AND published_at < ? ORDER BY published_at DESC, id DESC LIMIT 500").bind(from, to),
    db.prepare("SELECT max(published_at) AS at FROM posts WHERE status = 'published' AND published_at < ?").bind(from),
    db.prepare("SELECT min(published_at) AS at FROM posts WHERE status = 'published' AND published_at >= ?").bind(to),
  ]);
  return { posts: posts.results, before: before.results[0].at, after: after.results[0].at };
}

export const byId = (db, id) => db.prepare("SELECT * FROM posts WHERE id = ?").bind(id).first();

/** Finds a post by number, slug, or a slug it used to have. */
export async function byPath(db, name) {
  if (/^\d{1,15}$/.test(name)) return byId(db, Number(name));
  return (
    (await db.prepare("SELECT * FROM posts WHERE slug = ?").bind(name).first()) ??
    (await db.prepare("SELECT p.* FROM old_slugs o JOIN posts p ON p.id = o.post_id WHERE o.slug = ?").bind(name).first())
  );
}

/** `at` dates a new post in the past, for imports. */
export async function save(db, { id, title, slug, body, status, at }) {
  const now = Date.now();
  const before = id ? await byId(db, id) : null;
  if (id && !before) return null;
  slug = slug || null;
  // Keep the first publication date through edits and unpublishing.
  const publishedAt = before?.published_at ?? (status === "published" ? (at ?? now) : null);
  if (before) {
    await db
      .prepare("UPDATE posts SET title = ?, slug = ?, body = ?, status = ?, updated_at = ?, published_at = ? WHERE id = ?")
      .bind(title, slug, body, status, now, publishedAt, id)
      .run();
  } else {
    const row = await db
      .prepare("INSERT INTO posts (title, slug, body, status, created_at, updated_at, published_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id")
      .bind(title, slug, body, status, at ?? now, now, publishedAt)
      .first();
    id = row.id;
  }
  const work = [db.prepare("DELETE FROM tags WHERE post_id = ?").bind(id)];
  for (const tag of render(body).tags) work.push(db.prepare("INSERT OR IGNORE INTO tags (post_id, tag) VALUES (?, ?)").bind(id, tag));
  if (slug) work.push(db.prepare("DELETE FROM old_slugs WHERE slug = ?").bind(slug));
  if (before?.slug && before.slug !== slug)
    work.push(db.prepare("INSERT OR REPLACE INTO old_slugs (slug, post_id) VALUES (?, ?)").bind(before.slug, id));
  await db.batch(work);
  return byId(db, id);
}

export const imported = async (db) => (await db.prepare("SELECT source, post_id AS id FROM imports").all()).results;

/** Adds a post from elsewhere once; the same source a second time changes nothing. */
export async function importPost(db, source, { body, at }) {
  const known = await db.prepare("SELECT post_id AS id FROM imports WHERE source = ?").bind(source).first();
  if (known) return known.id;
  // Few statements on purpose: one request may only run a limited number of them.
  const { id } = await db
    .prepare("INSERT INTO posts (title, body, status, created_at, updated_at, published_at) VALUES ('', ?, 'published', ?, ?, ?) RETURNING id")
    .bind(body, at, Date.now(), at)
    .first();
  await db.batch([
    db.prepare("INSERT INTO imports (source, post_id) VALUES (?, ?)").bind(source, id),
    db.prepare("INSERT OR IGNORE INTO tags (post_id, tag) SELECT ?, value FROM json_each(?)").bind(id, JSON.stringify(render(body).tags)),
  ]);
  return id;
}

export const undoImport = (db) =>
  db.batch([
    ...["tags", "old_slugs"].map((t) => db.prepare(`DELETE FROM ${t} WHERE post_id IN (SELECT post_id FROM imports)`)),
    db.prepare("DELETE FROM posts WHERE id IN (SELECT post_id FROM imports)"),
    db.prepare("DELETE FROM imports"),
  ]);

export const allTags = async (db) =>
  (await db.prepare("SELECT t.tag, count(*) AS count FROM tags t JOIN posts p ON p.id = t.post_id WHERE p.status = 'published' GROUP BY t.tag ORDER BY count DESC, t.tag LIMIT 500").all()).results;

export const remove = (db, id) =>
  db.batch(["DELETE FROM tags WHERE post_id = ?", "DELETE FROM old_slugs WHERE post_id = ?", "DELETE FROM posts WHERE id = ?"].map((s) => db.prepare(s).bind(id)));

const GRAPH_POSTS = 300;

/** Posts and their tags as dots; links between posts, shared tags and the order of writing as lines. */
export async function graph(db, origin) {
  const [posts, tags, old] = await db.batch([
    db.prepare("SELECT id, title, slug, body FROM posts WHERE status = 'published' ORDER BY published_at DESC, id DESC LIMIT ?").bind(GRAPH_POSTS),
    db.prepare(`SELECT t.post_id, t.tag FROM tags t JOIN (SELECT id FROM posts WHERE status = 'published' ORDER BY published_at DESC, id DESC LIMIT ?) p ON p.id = t.post_id`).bind(GRAPH_POSTS),
    db.prepare("SELECT slug, post_id FROM old_slugs"),
  ]);
  const nodes = [];
  const edges = [];
  const index = new Map(); // post id, and every address it answers to, to its dot
  for (const p of posts.results) {
    index.set(p.id, nodes.length).set(String(p.id), nodes.length);
    if (p.slug) index.set(p.slug, nodes.length);
    const label = excerpt(p.title || p.body.slice(0, 200).replace(/#[\p{L}\p{N}_ー]+/gu, ""), 14) || "画像";
    nodes.push({ kind: p.title ? "post" : "note", label, url: pathOf(p) });
    if (nodes.length > 1) edges.push([nodes.length - 2, nodes.length - 1, "time"]);
  }
  for (const o of old.results) if (index.has(o.post_id) && !index.has(o.slug)) index.set(o.slug, index.get(o.post_id));

  const joined = new Set();
  const address = new RegExp(`(?:\\]\\(|${origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})/([a-z0-9-]+)(?![\\w/.-])`, "g");
  for (const p of posts.results) {
    const from = index.get(p.id);
    for (const [, name] of p.body.matchAll(address)) {
      const to = index.get(name);
      const key = [Math.min(from, to), Math.max(from, to)].join();
      if (to === undefined || to === from || joined.has(key)) continue;
      joined.add(key);
      edges.push([from, to, "link"]);
    }
  }
  const hubs = new Map();
  for (const { post_id, tag } of tags.results) {
    if (!hubs.has(tag)) {
      hubs.set(tag, nodes.length);
      nodes.push({ kind: "tag", label: `#${tag}`, url: `/tag/${encodeURIComponent(tag)}` });
    }
    edges.push([index.get(post_id), hubs.get(tag), "tag"]);
  }
  return { nodes, edges };
}

export const DEFAULT_SETTINGS = { title: "halflog", description: "", links: "", graph: "on" };

export async function getSettings(db) {
  const { results } = await db.prepare("SELECT key, value FROM settings WHERE key NOT LIKE 'secret_%'").all();
  return { ...DEFAULT_SETTINGS, ...Object.fromEntries(results.map((r) => [r.key, r.value])) };
}

export const setSettings = (db, values) =>
  db.batch(Object.entries(values).map(([k, v]) => db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").bind(k, v)));
