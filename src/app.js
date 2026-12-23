import * as auth from "./auth.js";
import { daysIn, local, monthKey, startOfDay, zone } from "./dates.js";
import { known, lookUp } from "./cards.js";
import * as db from "./db.js";
import { imageType, keep, MAX_UPLOAD, thumbKey } from "./media.js";
import { handleMcp, mcpKey } from "./mcp.js";
import * as view from "./views.js";

const HEADERS = {
  "content-security-policy": "default-src 'self'; img-src 'self' https: data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; frame-src https://www.youtube-nocookie.com",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
};
const MAX_BODY = 200000;

const send = (body, status = 200, type = "text/html; charset=utf-8", extra = {}) =>
  new Response(body, { status, headers: { ...HEADERS, "content-type": type, "cache-control": "private, no-cache", ...extra } });
const json = (data, status = 200) => send(JSON.stringify(data), status, "application/json");
const go = (to, status = 303, extra = {}) => new Response(null, { status, headers: { ...HEADERS, location: to, ...extra } });

async function media(request, env, key, small) {
  if (!env.MEDIA || !/^[0-9a-f-]{36}\.(jpg|png|gif|webp|pdf)$/.test(key)) return null;
  const options = { onlyIf: request.headers };
  // Pictures uploaded before thumbnails existed fall back to the full size.
  const thumb = small && (await env.MEDIA.get(thumbKey(key), options));
  const object = thumb || (await env.MEDIA.get(key, options));
  if (!object) return null;
  const headers = { ...HEADERS, "content-type": object.httpMetadata?.contentType ?? "application/octet-stream", etag: object.httpEtag, "cache-control": "public, max-age=31536000, immutable" };
  if (small && !thumb) Object.assign(headers, { "cache-control": "public, max-age=300", "x-no-thumb": "1" });
  return object.body ? new Response(object.body, { headers }) : new Response(null, { status: 304, headers });
}

async function keepThumb(env, key, thumb) {
  if (!thumb || typeof thumb === "string" || thumb.size > 500000) return false;
  const small = await thumb.arrayBuffer();
  if (imageType(small)?.[0] !== "jpg") return false;
  await env.MEDIA.put(thumbKey(key), small, { httpMetadata: { contentType: "image/jpeg" } });
  return true;
}

async function upload(request, env) {
  if (!env.MEDIA) return json({ error: "画像の置き場所（R2）がまだつながっていません。" }, 503);
  if (Number(request.headers.get("content-length")) > MAX_UPLOAD + 10000) return json({ error: "画像は10MBまでです。" }, 413);
  const form = await request.formData();
  const file = form.get("file");
  if (!file || typeof file === "string") return json({ error: "画像がありません。" }, 400);
  if (file.size > MAX_UPLOAD) return json({ error: "画像は10MBまでです。" }, 413);
  const key = await keep(env, await file.arrayBuffer());
  if (!key) return json({ error: "使える画像はJPEG、PNG、WebP、GIFです。" }, 415);
  await keepThumb(env, key, form.get("thumb"));
  return json({ url: `/media/${key}` });
}

/** The site's picture: `icon` for tabs and beside the name, `touch` on a solid ground for home screens. */
async function saveIcon({ env, settings }, form) {
  const values = { icon: "", touch: "" };
  if (!form.has("off")) {
    if (!env.MEDIA) return json({ error: "画像の置き場所（R2）がまだつながっていません。" }, 503);
    for (const name of Object.keys(values)) {
      const file = form.get(name);
      const data = file && typeof file !== "string" && file.size < 2000000 ? await file.arrayBuffer() : null;
      if (!data || imageType(data)?.[0] !== "png") return json({ error: "アイコンを読み込めませんでした。" }, 415);
      values[name] = `/media/${await keep(env, data)}`;
    }
  }
  await db.setSettings(env.DB, values);
  const old = [settings.icon, settings.touch].filter(Boolean).map((u) => u.slice(7));
  if (old.length) await env.MEDIA?.delete(old);
  return json(values);
}

/** Gives the view the previews its links need. New ones are fetched meanwhile, for the next visit. */
async function withCards(ctx, posts) {
  const urls = [...new Set(posts.flatMap(view.linksIn))].filter((u) => !u.startsWith(ctx.url.origin + "/")).slice(0, 200);
  const { cards, missing } = await known(ctx.env.DB, urls);
  ctx.cards = cards;
  if (missing.length) ctx.later(lookUp(ctx.env.DB, missing).catch((e) => console.error(e)));
}

/** Right after writing, waits a moment so that the preview is usually there at once. */
export async function warm(env, later, post, origin) {
  const { missing } = await known(env.DB, view.linksIn(post).filter((u) => !u.startsWith(origin + "/")));
  if (!missing.length) return;
  const work = lookUp(env.DB, missing).catch((e) => console.error(e));
  later(work);
  await Promise.race([work, new Promise((done) => setTimeout(done, 2500))]);
}

async function savePost(ctx, form) {
  const text = (name) => String(form.get(name) ?? "").trim();
  const input = {
    id: Number(form.get("id")) || undefined,
    title: text("title").slice(0, 200),
    slug: text("slug").toLowerCase(),
    body: String(form.get("body") ?? "").replace(/\r\n?/g, "\n").trimEnd(),
    status: form.get("status") === "draft" ? "draft" : "published",
  };
  // Notes go by number. A slug left over from a removed title keeps forwarding.
  if (!input.title) input.slug = "";
  // On failure the form comes back with everything the author typed.
  const retry = (error) => send(view.editPage(ctx, { post: input, error }), 400);
  if (!input.body.trim()) return retry("本文を書いてください。");
  if (input.body.length > MAX_BODY) return retry("本文が長すぎます。20万文字までにしてください。");
  const bad = db.slugError(input.slug);
  if (bad) return retry(bad);
  let post;
  try {
    post = await db.save(ctx.env.DB, input);
  } catch (e) {
    if (/UNIQUE/i.test(String(e))) return retry("そのURLは別の記事で使っています。");
    throw e;
  }
  if (!post) return retry("元の投稿が見つかりません。削除されたかもしれません。");
  await warm(ctx.env, ctx.later, post, ctx.url.origin);
  return go(post.status === "draft" ? `/admin/edit/${post.id}` : post.title ? db.pathOf(post) : ctx.settings.graph === "on" ? "/notes" : "/");
}

async function admin(ctx, request, path) {
  const { env, url } = ctx;
  if (request.method === "POST") {
    if (!auth.sameOrigin(request)) return send("Forbidden", 403, "text/plain");
    if (path === "/admin/login") {
      if (!auth.passwordReady(env)) return go("/admin");
      const result = await auth.checkLogin(request, env, String((await request.formData()).get("password") ?? ""));
      if (result === "ok") return go("/", 303, { "set-cookie": await auth.sessionCookie(request, env) });
      const locked = result === "locked";
      return send(view.loginForm(ctx, { error: locked ? "試した回数が多すぎます。15分ほど待ってください。" : "パスワードが違います。" }), locked ? 429 : 401);
    }
    if (!ctx.admin) return path === "/admin/upload" ? json({ error: "ログインし直してください。" }, 401) : go("/admin");
    if (path === "/admin/upload") return upload(request, env);
    if (path === "/admin/logout") return go("/", 303, { "set-cookie": auth.clearCookie(request) });
    const form = await request.formData();
    if (path === "/admin/thumb") {
      const key = String(form.get("key") ?? "").match(/^\/media\/([0-9a-f-]{36}\.\w+)$/)?.[1];
      return json({ ok: !!key && !!(await env.MEDIA?.head(key)) && (await keepThumb(env, key, form.get("thumb"))) });
    }
    if (path === "/admin/mcp") {
      await mcpKey.renew(env.DB, form.has("off"));
      return go("/admin");
    }
    if (path === "/admin/icon") return saveIcon(ctx, form);
    if (path === "/admin/save") return savePost(ctx, form);
    if (path === "/admin/delete") {
      await db.remove(env.DB, Number(form.get("id")));
      return go("/");
    }
    if (path === "/admin/settings") {
      const get = (k, max) => String(form.get(k) ?? "").trim().slice(0, max);
      await db.setSettings(env.DB, { title: get("title", 100) || "halflog", description: get("description", 200), links: get("links", 2000), graph: form.has("graph") ? "on" : "off" });
      return go("/admin?saved=1");
    }
    return null;
  }
  if (!ctx.admin) {
    if (path !== "/admin") return go("/admin");
    const setup = auth.passwordReady(env) ? undefined : `Cloudflareの設定で、シークレット ADMIN_PASSWORD に${auth.MIN_PASSWORD}文字以上のパスワードを入れて、もう一度デプロイしてください。`;
    return send(view.loginForm(ctx, { setup }));
  }
  if (path === "/admin") {
    const { results } = await env.DB.prepare("SELECT * FROM posts WHERE status = 'draft' ORDER BY updated_at DESC LIMIT 50").all();
    return send(view.adminHome(ctx, { drafts: results, connector: await mcpKey.address(env.DB, url.origin), saved: url.searchParams.has("saved") }));
  }
  const edit = path.match(/^\/admin\/edit\/(\d{1,15})$/);
  const post = edit && (await db.byId(env.DB, Number(edit[1])));
  return post ? send(view.editPage(ctx, { post })) : null;
}

async function showCalendar(ctx) {
  const { env, url } = ctx;
  const tz = zone(env);
  const now = local(Date.now(), tz);
  const asked = (url.searchParams.get("m") ?? "").match(/^((?:19|20|21)\d\d)-(0[1-9]|1[0-2])$/);
  const [year, month] = asked ? [Number(asked[1]), Number(asked[2])] : [now.year, now.month];
  const from = startOfDay(year, month, 1, tz);
  const to = startOfDay(year, month + 1, 1, tz);
  const { posts, before, after } = await db.between(env.DB, from, to);
  // The arrows skip months with nothing in them, but always lead back to the present.
  const older = before === null ? null : monthKey(local(before, tz));
  const newer = after !== null ? monthKey(local(after, tz)) : to <= Date.now() ? monthKey(now) : null;
  const d = Number(url.searchParams.get("d"));
  const day = Number.isInteger(d) && d >= 1 && d <= daysIn(year, month) && posts.some((p) => local(p.published_at, tz).day === d) ? d : null;
  return send(view.page(ctx, { title: `${year}.${String(month).padStart(2, "0")}`, body: view.calendar(ctx, { year, month, day, posts, newer, older }) }));
}

const asked = (url) => (url.searchParams.get("q") ?? "").trim().slice(0, 100);

async function route(ctx, request, path) {
  const { env, url } = ctx;
  if (path === "/admin" || path.startsWith("/admin/")) return admin(ctx, request, path);
  if (request.method !== "GET" && request.method !== "HEAD") return send("Method Not Allowed", 405, "text/plain", { allow: "GET, HEAD" });

  const n = Math.min(Math.max(parseInt(url.searchParams.get("page"), 10) || 1, 1), 5000);
  const show = async (options, extra = {}) => {
    const found = await db.list(env.DB, { ...options, page: n });
    const { title, ...rest } = extra;
    await withCards(ctx, found.posts.filter((p) => !p.title));
    return send(view.page(ctx, { title, body: view.timeline(ctx, { ...found, page: n, ...rest }) }));
  };
  if (path === "/" && ctx.settings.graph === "on") return send(view.home(ctx));
  if (path === "/" || (path === "/all" && !url.searchParams.get("q"))) return show({});
  if (path === "/new") return ctx.admin ? send(view.newPage(ctx)) : go("/admin");
  if (path === "/posts") return show({ kind: "posts" }, { title: "記事", heading: "記事", empty: "まだ記事がありません。" });
  if (path === "/notes") return show({ kind: "notes" }, { title: "つぶやき", heading: "つぶやき", empty: "まだつぶやきがありません。" });
  if (path === "/images") {
    const found = await db.list(env.DB, { kind: "images", page: n });
    return send(view.page(ctx, { title: "画像", body: view.gallery(ctx, { ...found, page: n }) }));
  }
  if (path === "/calendar") return showCalendar(ctx);
  if (path === "/hits.json") return json(await db.hits(env.DB, asked(url)));
  if (path === "/graph.json") return json(await db.graph(env.DB, url.origin));
  if (path === "/feed.xml") return send(view.feed(ctx, (await db.list(env.DB)).posts), 200, "application/rss+xml; charset=utf-8");
  if (path === "/search" || path === "/all") {
    const q = asked(url);
    if (!q) return go("/");
    // The map looks for the word itself; /all?q= is the same search as a list.
    if (path === "/search" && ctx.settings.graph === "on") return send(view.home(ctx, q));
    return show({ q }, { title: `「${q}」の検索結果`, heading: `「${q}」の検索結果`, empty: "見つかりませんでした。別の言葉で試してください。" });
  }
  if (path.startsWith("/tag/")) {
    const tag = path.slice(5).toLowerCase();
    return show({ tag }, { title: `#${tag}`, heading: `#${tag}`, empty: "このタグの投稿はありません。" });
  }
  const name = path.slice(1);
  if (!name || name.includes("/")) return null;
  const post = await db.byPath(env.DB, name);
  if (!post || (post.status !== "published" && !ctx.admin)) return null;
  // A note that became a post, or a renamed post, forwards to its current address.
  if (db.pathOf(post) !== path) return go(db.pathOf(post), 302);
  await withCards(ctx, [post]);
  return send(view.single(ctx, post));
}

export async function handle(request, env, later = () => {}) {
  const url = new URL(request.url);
  let path;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return send("Bad Request", 400, "text/plain");
  }
  if (path.length > 1 && path.endsWith("/")) path = path.replace(/\/+$/, "") || "/";
  try {
    if (path.startsWith("/media/")) return (await media(request, env, path.slice(7), url.searchParams.has("thumb"))) ?? send("Not Found", 404, "text/plain");
    if (!env.DB) return send("halflog: D1データベースを DB という名前でつないで、もう一度デプロイしてください。", 503, "text/plain; charset=utf-8");
    await db.ensureSchema(env.DB);
    if (path.startsWith("/mcp/")) return (await handleMcp(request, env, url, path.slice(5), (post) => warm(env, later, post, url.origin))) ?? send("Not Found", 404, "text/plain");
    const [settings, isAdmin] = await Promise.all([db.getSettings(env.DB), auth.isAdmin(request, env)]);
    const ctx = { env, url, settings, admin: isAdmin, later, cards: new Map() };
    return (await route(ctx, request, path)) ?? send(view.message(ctx, "ページが見つかりません", "削除されたか、URLが変わったのかもしれません。"), 404);
  } catch (e) {
    console.error(e);
    return send("エラーが起きました。少し待ってからもう一度試してください。", 500, "text/plain; charset=utf-8");
  }
}
