import { esc, excerpt, firstImage, images, render } from "./markdown.js";
import { pathOf } from "./db.js";
import { icon, named } from "./icons.js";

const zone = (env) => env.TIMEZONE || "Asia/Tokyo";

function when(ms, env) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zone(env), year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(ms).map((p) => [p.type, p.value]),
  );
  return `${parts.year}.${parts.month}.${parts.day} ${parts.hour}:${parts.minute}`;
}

const time = (ms, env) => `<time datetime="${new Date(ms).toISOString()}">${when(ms, env)}</time>`;

function socialLinks(text) {
  return text.split("\n").map((l) => l.trim().match(/^(.+?)\s+(https?:\/\/\S+)$/)).filter(Boolean)
    .map((m) => `<a href="${esc(m[2])}" rel="me noopener">${esc(m[1])}</a>`).join("");
}

export function page(ctx, { title, body, description, image, type = "website", noindex = false }) {
  const { settings, url, admin } = ctx;
  const full = title ? `${title} - ${settings.title}` : settings.title;
  const about = description ?? settings.description;
  const nav = [["/", "すべて", "all"], ["/posts", "記事", "post"], ["/notes", "つぶやき", "note"], ["/images", "画像", "gallery"]]
    .map(([href, label, mark]) => `<a href="${href}" ${named(label)}${url.pathname === href ? ' aria-current="page"' : ""}>${icon(mark)}</a>`).join("");
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(full)}</title>
<meta name="description" content="${esc(about)}">
<meta property="og:title" content="${esc(title || settings.title)}">
<meta property="og:description" content="${esc(about)}">
<meta property="og:type" content="${type}">
<meta property="og:url" content="${esc(url.origin + url.pathname)}">
<meta property="og:site_name" content="${esc(settings.title)}">
${image ? `<meta property="og:image" content="${esc(new URL(image, url.origin).href)}">\n<meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">'}
${noindex ? '<meta name="robots" content="noindex">' : ""}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="alternate" type="application/rss+xml" title="${esc(settings.title)}" href="/feed.xml">
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header class="site">
<form class="search" action="/search" role="search">${icon("search")}<input type="search" name="q" ${named("検索")} placeholder=" " enterkeyhint="search" autocomplete="off" value="${esc(url.pathname === "/search" ? url.searchParams.get("q") : "")}"></form>
<a class="name" href="/">${esc(settings.title)}</a>
${settings.description ? `<p>${esc(settings.description)}</p>` : ""}
<nav>${nav}${admin ? `<a class="admin" href="/admin" ${named("設定")}${url.pathname === "/admin" ? ' aria-current="page"' : ""}>${icon("admin")}</a>` : ""}</nav>
</header>
<main>
${body}
</main>
<footer>
<div class="links">${socialLinks(settings.links)}<a href="/feed.xml" ${named("RSS")}>${icon("feed")}</a></div>
</footer>
${admin ? '<script src="/app.js" defer></script>' : ""}
</body>
</html>`;
}

function meta(ctx, post) {
  const edit = ctx.admin ? ` <a class="edit" href="/admin/edit/${post.id}" ${named("編集")}>${icon("edit")}</a>` : "";
  const date = post.published_at ?? post.created_at;
  return `<p class="meta"><a href="${pathOf(post)}">${time(date, ctx.env)}</a>${post.status === "draft" ? " <span>下書き</span>" : ""}${edit}</p>`;
}

function item(ctx, post) {
  if (!post.title) return `<article class="note"><div class="body">${render(post.body).html}</div>${meta(ctx, post)}</article>`;
  const image = firstImage(post.body);
  return `<article class="post">
<h2><a href="${pathOf(post)}">${esc(post.title)}</a></h2>
${image ? `<a href="${pathOf(post)}" tabindex="-1" aria-hidden="true"><img class="cover" src="${esc(image)}" alt="" loading="lazy"></a>` : ""}
<p>${esc(excerpt(post.body))}</p>${meta(ctx, post)}</article>`;
}

/** Links to the pages before and after this one. */
function pagerFor(ctx, n, more) {
  const to = (p) => {
    const u = new URL(ctx.url);
    p === 1 ? u.searchParams.delete("page") : u.searchParams.set("page", p);
    return esc(u.pathname + u.search);
  };
  if (n === 1 && !more) return "";
  return `<nav class="pager">${n > 1 ? `<a rel="prev" href="${to(n - 1)}" ${named("新しい投稿")}>${icon("newer")}</a>` : "<span></span>"}${more ? `<a rel="next" href="${to(n + 1)}" ${named("古い投稿")}>${icon("older")}</a>` : ""}</nav>`;
}

/** Every picture as a square; each one opens the post it belongs to. */
export function gallery(ctx, { posts, more, page: n }) {
  const cells = posts.flatMap((post) =>
    images(post.body).map(({ src, alt }) => {
      const small = src.startsWith("/media/") ? `${src}?thumb` : src;
      return `<a href="${pathOf(post)}"><img src="${esc(small)}" alt="${esc(alt || post.title || excerpt(post.body, 40) || "画像")}" loading="lazy"></a>`;
    }));
  return `<h1 class="unseen">画像</h1>${cells.length ? `<div class="gallery">${cells.join("")}</div>` : '<p class="empty">まだ画像がありません。</p>'}${pagerFor(ctx, n, more)}`;
}

export function timeline(ctx, { posts, more, page: n, heading, empty = "まだ投稿がありません。" }) {
  return `${heading ? `<h1 class="heading">${esc(heading)}</h1>` : ""}${posts.map((p) => item(ctx, p)).join("\n") || `<p class="empty">${esc(empty)}</p>`}${pagerFor(ctx, n, more)}`;
}

export function single(ctx, post) {
  const image = firstImage(post.body);
  return page(ctx, {
    title: post.title || excerpt(post.body, 30) || String(post.id),
    description: excerpt(post.body),
    image,
    type: "article",
    noindex: post.status === "draft",
    body: `<article class="single ${post.title ? "post" : "note"}">${post.title ? `<h1>${esc(post.title)}</h1>` : ""}<div class="body">${render(post.body).html}</div>${meta(ctx, post)}</article>`,
  });
}

/** One form for both kinds: with a title it is a post, without one it is a note. */
export function editor({ post = {}, error, quick = false } = {}) {
  const draft = post.status === "draft" || !post.id;
  return `<form class="editor" method="post" action="/admin/save">
${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
${post.id ? `<input type="hidden" name="id" value="${Number(post.id)}">` : ""}
<div class="paper">
<input class="title" name="title" value="${esc(post.title)}" maxlength="200" aria-label="タイトル" placeholder="タイトル" enterkeyhint="next" autocomplete="off">
<textarea name="body" rows="${quick ? 4 : 14}" aria-label="本文" required>${esc(post.body)}</textarea>
</div>
<label class="slug">URL<input name="slug" value="${esc(post.slug)}" maxlength="80" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off"></label>
<div class="actions">
<label class="file" title="画像">${icon("image")}<input type="file" aria-label="画像" accept="image/jpeg,image/png,image/webp,image/gif" multiple></label>
<span class="status" role="status"></span>
<button name="status" value="draft" class="plain" ${named(draft ? "下書き保存" : "下書きに戻す")}>${icon(draft ? "save" : "hide")}</button>
<button name="status" value="published" class="publish"${draft ? " data-kind" : ""} ${named(draft ? "投稿" : "更新")}>${icon(draft ? "send" : "check")}</button>
</div>
</form>`;
}

export const loginForm = (ctx, { error, setup }) =>
  page(ctx, {
    title: "ログイン", noindex: true,
    body: setup
      ? `<h1 class="heading">あと少しで使えます</h1><p>${esc(setup)}</p>`
      : `<h1 class="heading">ログイン</h1><form class="login" method="post" action="/admin/login">${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}<label>パスワード<input type="password" name="password" autocomplete="current-password" required autofocus></label><button ${named("ログイン")}>${icon("enter")}</button></form>`,
  });

export const adminHome = (ctx, { drafts, saved }) =>
  page(ctx, {
    title: "設定", noindex: true,
    body: `<h1 class="unseen">設定</h1>
${drafts.length ? `<h2 class="heading">下書き</h2><ul class="drafts">${drafts.map((d) => `<li><a href="/admin/edit/${d.id}">${esc(d.title || excerpt(d.body, 40) || "（本文なし）")}</a> ${time(d.updated_at, ctx.env)}</li>`).join("")}</ul>` : ""}
<form class="settings" method="post" action="/admin/settings">
${saved ? '<p class="ok" role="status">保存しました。</p>' : ""}
<label>サイト名<input name="title" value="${esc(ctx.settings.title)}" maxlength="100" required></label>
<label>説明<input name="description" value="${esc(ctx.settings.description)}" maxlength="200"></label>
<label>リンク（1行に1つ、名前とURL）<textarea name="links" rows="3">${esc(ctx.settings.links)}</textarea></label>
<button ${named("保存")}>${icon("check")}</button>
</form>
<form method="post" action="/admin/logout"><button class="plain" ${named("ログアウト")}>${icon("leave")}</button></form>`,
  });

export const editPage = (ctx, { post, error }) =>
  page(ctx, {
    title: "編集", noindex: true,
    body: `<h1 class="unseen">編集</h1>${editor({ post, error })}
${post.id ? `<form class="delete" method="post" action="/admin/delete" data-confirm="この投稿を削除しますか？元に戻せません。"><input type="hidden" name="id" value="${Number(post.id)}"><button class="plain danger" ${named("削除")}>${icon("trash")}</button></form>` : ""}`,
  });

export const message = (ctx, title, text) => page(ctx, { title, noindex: true, body: `<h1 class="heading">${esc(title)}</h1><p>${esc(text)}</p>` });

export function feed(ctx, posts) {
  const { settings, url } = ctx;
  // Control characters are not allowed in XML even when escaped.
  const x = (s) => esc(String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""));
  const absolute = (html) => html.replace(/(src|href)="\//g, `$1="${url.origin}/`);
  const items = posts.map((p) => {
    const at = url.origin + pathOf(p);
    return `<item><title>${x(p.title || excerpt(p.body, 40) || p.id)}</title><link>${x(at)}</link><guid isPermaLink="false">${x(url.host)}/${p.id}</guid><pubDate>${new Date(p.published_at).toUTCString()}</pubDate><description>${x(absolute(render(p.body).html))}</description></item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>${x(settings.title)}</title><link>${x(url.origin)}/</link><description>${x(settings.description)}</description>
${items.join("\n")}
</channel></rss>`;
}
