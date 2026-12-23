import { esc, excerpt, firstImage, images, render } from "./markdown.js";
import { youtube } from "./cards.js";
import { pathOf } from "./db.js";
import { daysIn, local, monthKey, pad, weekday, zone } from "./dates.js";
import { icon, named } from "./icons.js";

function when(ms, env) {
  const l = local(ms, zone(env));
  return `${l.year}.${pad(l.month)}.${pad(l.day)} ${pad(l.hour)}:${pad(l.minute)}`;
}

const time = (ms, env) => `<time datetime="${new Date(ms).toISOString()}">${when(ms, env)}</time>`;

function socialLinks(text) {
  return text.split("\n").map((l) => l.trim().match(/^(.+?)\s+(https?:\/\/\S+)$/)).filter(Boolean)
    .map((m) => `<a href="${esc(m[2])}" rel="me noopener">${esc(m[1])}</a>`).join("");
}

/** The same few buttons in the same corner of every page. */
function dock({ settings, admin, url }) {
  const items = [
    settings.graph === "on" ? ["/", "トップ", "map"] : ["/", "すべて", "all"],
    ["/posts", "記事", "post"], ["/notes", "つぶやき", "note"], ["/images", "画像", "gallery"], ["/calendar", "カレンダー", "calendar"],
    ...(admin ? [["/admin", "設定", "admin"], ["/new", "書く", "edit"]] : []),
  ];
  return `<nav class="dock">${items.map(([href, label, mark]) => `<a${href === "/new" ? ' class="write"' : ""} href="${href}" ${named(label)}${url.pathname === href ? ' aria-current="page"' : ""}>${icon(mark)}</a>`).join("")}</nav>`;
}

const host = (url) => new URL(url).hostname.replace(/^www\./, "");

/** How a link presents itself, or nothing while (or because) nothing is known about it. */
function cardFor(ctx) {
  return (url) => {
    const known = ctx.cards.get(url);
    const video = youtube(url);
    if (video) {
      const name = known?.title || "YouTubeの動画";
      return `<a class="card video" href="${esc(url)}" rel="noopener" data-video="${video.id}" data-start="${video.start}" aria-label="${esc(name)}"><span class="screen"><img src="https://i.ytimg.com/vi/${video.id}/hqdefault.jpg" alt="" loading="lazy" referrerpolicy="no-referrer"><span class="play">${icon("play")}</span></span><span class="about"><strong>${esc(name)}</strong><small>${esc(known?.about || "YouTube")}</small></span></a>`;
    }
    if (!known) return null;
    return `<a class="card" href="${esc(url)}" rel="noopener"><span class="about"><strong>${esc(known.title)}</strong>${known.about ? `<span>${esc(known.about)}</span>` : ""}<small>${esc(known.site || host(url))}</small></span>${known.image ? `<img src="${esc(known.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}</a>`;
  };
}

/** The addresses in a post that would like a card. */
export function linksIn(post) {
  const urls = [];
  render(post.body, { note: !post.title, card: (url) => void (URL.canParse(url) && urls.push(url)) });
  return urls;
}

// A block of code gets its buttons from code.js; until that runs they stay hidden.
const codeTools = `<span class="code-tools" hidden><button type="button" data-do="wrap" aria-pressed="false" ${named("折り返す")}>${icon("wrap")}</button><button type="button" data-do="copy" ${named("コピー")}>${icon("copy")}${icon("check")}</button></span>`;
const bodyOf = (ctx, post) => render(post.body, { note: !post.title, card: cardFor(ctx) }).html
  .replace(/<pre>[^]*?<\/pre>/g, (pre) => `<div class="code">${pre}${codeTools}</div>`);

// Searching from a list looks through that list; from anywhere else, through everything.
const isList = (path) => /^\/(posts|notes|images|all|tag\/.+)$/.test(path);

export function page(ctx, { title, body, description, image, type = "website", noindex = false, stage = false }) {
  const { settings, url, admin } = ctx;
  const full = title ? `${title} - ${settings.title}` : settings.title;
  const about = description ?? settings.description;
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
${image ? `<meta property="og:image" content="${esc(new URL(image, url.origin).href)}">\n<meta name="twitter:card" content="summary_large_image">` : `${settings.touch ? `<meta property="og:image" content="${esc(url.origin + settings.touch)}">\n` : ""}<meta name="twitter:card" content="summary">`}
${noindex ? '<meta name="robots" content="noindex">' : ""}
${settings.icon ? `<link rel="icon" href="${esc(settings.icon)}" type="image/png">\n<link rel="apple-touch-icon" href="${esc(settings.touch)}">` : '<link rel="icon" href="/favicon.svg" type="image/svg+xml">'}
<link rel="alternate" type="application/rss+xml" title="${esc(settings.title)}" href="/feed.xml">
<link rel="stylesheet" href="/style.css">
${/<article class="(note|post)"|<img /.test(body) ? '<script src="/rise.js"></script>\n' : ""}</head>
<body${stage ? ' class="stage"' : ""}>
<header class="site">
<form class="search" action="${isList(url.pathname) ? esc(url.pathname) : "/search"}" role="search"><span class="lens"><i></i></span><input type="search" name="q" ${named("検索")} placeholder=" " enterkeyhint="search" autocomplete="off" value="${esc(url.pathname === "/search" || isList(url.pathname) ? url.searchParams.get("q") ?? "" : "")}"></form>
<a class="name" href="/">${settings.icon && settings.icon_by_name === "on" ? `<img src="${esc(settings.icon)}" alt="">` : ""}${esc(settings.title)}</a>
${settings.description ? `<p>${esc(settings.description)}</p>` : ""}
</header>
<main>
${body}
</main>
${settings.links.trim() ? `<footer class="links">${socialLinks(settings.links)}</footer>
` : ""}${dock(ctx)}
${/class="card/.test(body) ? '<script src="/embed.js" defer></script>\n' : ""}${/class="code"/.test(body) ? '<script src="/code.js" defer></script>\n' : ""}${/class="gallery"/.test(body) ? '<script src="/more.js" defer></script>\n' : ""}${admin ? '<script src="/app.js" defer></script>' : ""}
</body>
</html>`;
}

function meta(ctx, post) {
  const edit = ctx.admin ? ` <a class="edit" href="/admin/edit/${post.id}" ${named("編集")}>${icon("edit")}</a>` : "";
  const date = post.published_at ?? post.created_at;
  return `<p class="meta"><a href="${pathOf(post)}">${time(date, ctx.env)}</a>${post.status === "draft" ? " <span>下書き</span>" : ""}${edit}</p>`;
}

function item(ctx, post) {
  if (!post.title) return `<article class="note"><div class="body">${bodyOf(ctx, post)}</div>${meta(ctx, post)}</article>`;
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
export function gallery(ctx, { posts, more, page: n, empty = "まだ画像がありません。" }) {
  const cells = posts.flatMap((post) =>
    images(post.body).map(({ src, alt }) => {
      return `<a href="${pathOf(post)}"><img src="${esc(thumb(src))}" alt="${esc(alt || post.title || excerpt(post.body, 40) || "画像")}" loading="lazy"></a>`;
    }));
  return `<h1 class="heading">画像</h1>${cells.length ? `<div class="gallery">${cells.join("")}</div>` : `<p class="empty">${esc(empty)}</p>`}${pagerFor(ctx, n, more)}`;
}

/** The front page: the map fills the screen. */
export const home = (ctx, q = "") =>
  page(ctx, {
    stage: true,
    title: q && `「${q}」の検索結果`,
    body: `<h1 class="unseen">${esc(ctx.settings.title)}</h1>
<div class="graph"><canvas aria-hidden="true"></canvas></div>
<div class="found" hidden><a><strong></strong><span></span></a><a class="count" ${named("一覧で見る")}></a></div>
<noscript><p><a href="/all${q && `?q=${encodeURIComponent(q)}`}">すべての投稿</a></p></noscript>
<script src="/graph.js" defer></script>`,
  });

const thumb = (src) => (src.startsWith("/media/") ? `${src}?thumb` : src);

/** A month of squares: a photo where there is one, a dot where there are only words. The posts are listed below. */
export function calendar(ctx, { year, month, day, posts, newer, older }) {
  const tz = zone(ctx.env);
  const here = `/calendar?m=${monthKey({ year, month })}`;
  const now = local(Date.now(), tz);
  const days = new Map();
  for (const post of posts) {
    const at = local(post.published_at, tz);
    const found = days.get(at.day) ?? { posts: [], photo: null };
    found.photo ??= firstImage(post.body);
    found.posts.push({ post, at });
    days.set(at.day, found);
  }
  const cells = Array.from({ length: weekday(year, month, 1) }, () => "<span></span>");
  for (let d = 1; d <= daysIn(year, month); d++) {
    const found = days.get(d);
    const today = now.year === year && now.month === month && now.day === d ? ' class="today"' : "";
    const number = `<b${today}>${d}</b>`;
    if (!found) cells.push(`<span>${number}</span>`);
    else {
      const on = d === day;
      cells.push(`<a href="${on ? here : `${here}&amp;d=${d}`}" aria-label="${month}月${d}日 ${found.posts.length}件"${on ? ' aria-current="date"' : ""}${found.photo ? ' class="photo"' : ""}>${found.photo ? `<img src="${esc(thumb(found.photo))}" alt="" loading="lazy">` : ""}${number}${found.photo ? "" : "<i></i>"}</a>`);
    }
  }
  const arrow = (to, label, mark, rel) => (to ? `<a rel="${rel}" href="/calendar?m=${to}" ${named(label)}>${icon(mark)}</a>` : "<span></span>");
  const rows = [...days].filter(([d]) => !day || d === day).flatMap(([, found]) => found.posts).map(({ post, at }) => {
    const text = esc(post.title || excerpt(post.body.slice(0, 400), 60) || "画像");
    return `<li><a href="${pathOf(post)}"><time datetime="${new Date(post.published_at).toISOString()}">${month}.${pad(at.day)}</time> ${post.title ? `<strong>${text}</strong>` : `<span>${text}</span>`}</a></li>`;
  });
  return `<div class="month">${arrow(older, "前の月", "newer", "prev")}<h1>${year}.${pad(month)}</h1>${arrow(newer, "次の月", "older", "next")}</div>
<div class="calendar">${[..."日月火水木金土"].map((w) => `<small>${w}</small>`).join("")}${cells.join("")}</div>
${rows.length ? `<ul class="list">${rows.join("")}</ul>` : '<p class="empty">この月の投稿はありません。</p>'}`;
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
    body: `<article class="single ${post.title ? "post" : "note"}">${post.title ? `<h1>${esc(post.title)}</h1>` : ""}<div class="body">${bodyOf(ctx, post)}</div>${meta(ctx, post)}</article>`,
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

export const adminHome = (ctx, { drafts, connector, saved }) =>
  page(ctx, {
    title: "設定", noindex: true,
    body: `<h1 class="unseen">設定</h1>
${drafts.length ? `<h2 class="heading">下書き</h2><ul class="drafts">${drafts.map((d) => `<li><a href="/admin/edit/${d.id}">${esc(d.title || excerpt(d.body, 40) || "（本文なし）")}</a> ${time(d.updated_at, ctx.env)}</li>`).join("")}</ul>` : ""}
<div class="settings site-icon"><img src="${esc(ctx.settings.icon || "/favicon.svg")}" alt=""><label class="file" title="アイコンを選ぶ">${icon("image")}<input type="file" aria-label="アイコンを選ぶ" accept="image/png,image/jpeg,image/webp,image/svg+xml"></label><button class="plain danger" type="button"${ctx.settings.icon ? "" : " hidden"} ${named("アイコンを外す")}>${icon("trash")}</button><span class="status" role="status"></span></div>
<form class="settings" method="post" action="/admin/settings">
${saved ? '<p class="ok" role="status">保存しました。</p>' : ""}
<label>サイト名<input name="title" value="${esc(ctx.settings.title)}" maxlength="100" required></label>
<label>説明<input name="description" value="${esc(ctx.settings.description)}" maxlength="200"></label>
<label>リンク（1行に1つ、名前とURL）<textarea name="links" rows="3">${esc(ctx.settings.links)}</textarea></label>
<label class="check"><input type="checkbox" name="graph"${ctx.settings.graph === "on" ? " checked" : ""}>トップにつながりの図を出す</label>
<label class="check"><input type="checkbox" name="icon_by_name"${ctx.settings.icon_by_name === "on" ? " checked" : ""}>サイト名の左にアイコンを出す</label>
<button ${named("保存")}>${icon("check")}</button>
</form>
<form class="settings" method="post" action="/admin/mcp"${connector ? ' data-confirm="接続用URLを作り直しますか？今のURLは使えなくなります。"' : ""}>
<label>Claudeとつなぐ${connector ? `（接続用URL。知っている人は誰でも投稿できます）<input readonly value="${esc(connector)}">` : ""}</label>
<div class="row"><button${connector ? ' class="plain" type="button" data-copy' : ""} ${named(connector ? "URLをコピー" : "接続用URLを作る")}>${icon(connector ? "copy" : "plug")}</button>${connector ? `<button class="plain" ${named("URLを作り直す")}>${icon("renew")}</button><button class="plain danger" name="off" value="1" ${named("つなぐのをやめる")}>${icon("unplug")}</button>` : ""}<span class="status" role="status"></span></div>
</form>
<form class="row" method="post" action="/admin/logout"><a class="plain" href="/feed.xml" ${named("RSS")}>${icon("feed")}</a><button class="plain" ${named("ログアウト")}>${icon("leave")}</button></form>`,
  });

export const newPage = (ctx) => page(ctx, { title: "書く", noindex: true, body: `<h1 class="unseen">書く</h1>${editor({ quick: true })}` });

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
