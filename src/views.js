import { esc, excerpt, firstImage, render } from "./markdown.js";
import { pathOf } from "./db.js";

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
  const nav = [["/", "すべて"], ["/posts", "記事"], ["/notes", "つぶやき"]]
    .map(([href, label]) => `<a href="${href}"${url.pathname === href ? ' aria-current="page"' : ""}>${label}</a>`).join("");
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
<a class="name" href="/">${esc(settings.title)}</a>
${settings.description ? `<p>${esc(settings.description)}</p>` : ""}
<nav>${nav}${admin ? '<a class="admin" href="/admin">管理</a>' : ""}</nav>
</header>
<main>
${body}
</main>
<footer>
<form class="search" action="/search" role="search"><input type="search" name="q" aria-label="検索" placeholder="検索" value="${esc(url.pathname === "/search" ? url.searchParams.get("q") : "")}"><button>検索</button></form>
<div class="links">${socialLinks(settings.links)}<a href="/feed.xml">RSS</a></div>
</footer>
${admin ? '<script src="/app.js" defer></script>' : ""}
</body>
</html>`;
}

function meta(ctx, post) {
  const edit = ctx.admin ? ` <a href="/admin/edit/${post.id}">編集</a>` : "";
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

export function timeline(ctx, { posts, more, page: n, heading, empty = "まだ投稿がありません。" }) {
  const to = (p) => {
    const u = new URL(ctx.url);
    p === 1 ? u.searchParams.delete("page") : u.searchParams.set("page", p);
    return esc(u.pathname + u.search);
  };
  const pager = n > 1 || more
    ? `<nav class="pager">${n > 1 ? `<a rel="prev" href="${to(n - 1)}">新しい投稿</a>` : "<span></span>"}${more ? `<a rel="next" href="${to(n + 1)}">古い投稿</a>` : ""}</nav>` : "";
  return `${heading ? `<h1 class="heading">${esc(heading)}</h1>` : ""}${posts.map((p) => item(ctx, p)).join("\n") || `<p class="empty">${esc(empty)}</p>`}${pager}`;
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

/** One form for both kinds. The home page shows it folded down to the text box. */
export function editor({ post = {}, error, quick = false } = {}) {
  const draft = post.status === "draft" || !post.id;
  return `<form class="editor" method="post" action="/admin/save">
${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
${post.id ? `<input type="hidden" name="id" value="${Number(post.id)}">` : ""}
<textarea name="body" rows="${quick ? 3 : 14}" aria-label="本文" placeholder="いま書きたいこと" required>${esc(post.body)}</textarea>
<details${!quick && (post.title || post.slug || !post.id) ? " open" : ""}>
<summary>タイトルを付けて記事にする</summary>
<label>タイトル<input name="title" value="${esc(post.title)}" maxlength="200"></label>
<label>URL（英数字。空なら番号）<input name="slug" value="${esc(post.slug)}" maxlength="80" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="leather-wallet"></label>
</details>
<div class="actions">
<label class="file">画像<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple></label>
<span class="status" role="status"></span>
<button name="status" value="draft" class="plain">${draft ? "下書き保存" : "下書きに戻す"}</button>
<button name="status" value="published">${draft ? "投稿" : "更新"}</button>
</div>
</form>`;
}

export const loginForm = (ctx, { error, setup }) =>
  page(ctx, {
    title: "ログイン", noindex: true,
    body: setup
      ? `<h1 class="heading">あと少しで使えます</h1><p>${esc(setup)}</p>`
      : `<h1 class="heading">ログイン</h1><form class="login" method="post" action="/admin/login">${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}<label>パスワード<input type="password" name="password" autocomplete="current-password" required autofocus></label><button>ログイン</button></form>`,
  });

export const adminHome = (ctx, { drafts, saved }) =>
  page(ctx, {
    title: "管理", noindex: true,
    body: `<h1 class="heading">新しく書く</h1>${editor()}
<h2 class="heading">下書き</h2>
${drafts.length ? `<ul class="drafts">${drafts.map((d) => `<li><a href="/admin/edit/${d.id}">${esc(d.title || excerpt(d.body, 40) || "（本文なし）")}</a> ${time(d.updated_at, ctx.env)}</li>`).join("")}</ul>` : '<p class="empty">下書きはありません。</p>'}
<h2 class="heading">サイトの設定</h2>
<form class="settings" method="post" action="/admin/settings">
${saved ? '<p class="ok" role="status">保存しました。</p>' : ""}
<label>サイト名<input name="title" value="${esc(ctx.settings.title)}" maxlength="100" required></label>
<label>説明<input name="description" value="${esc(ctx.settings.description)}" maxlength="200"></label>
<label>リンク（1行に1つ、名前とURL）<textarea name="links" rows="3" placeholder="Instagram https://www.instagram.com/...">${esc(ctx.settings.links)}</textarea></label>
<button>保存</button>
</form>
<form method="post" action="/admin/logout"><button class="plain">ログアウト</button></form>`,
  });

export const editPage = (ctx, { post, error }) =>
  page(ctx, {
    title: "編集", noindex: true,
    body: `<h1 class="heading">${post.id ? "編集" : "新しく書く"}</h1>${editor({ post, error })}
${post.id ? `<form class="delete" method="post" action="/admin/delete" data-confirm="この投稿を削除しますか？元に戻せません。"><input type="hidden" name="id" value="${Number(post.id)}"><button class="plain danger">この投稿を削除</button></form>` : ""}`,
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
