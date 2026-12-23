import { store } from "./images.js";
import { asTag, posts } from "./tegalog.js";

async function bring(url) {
  const response = await fetch(`/admin/fetch?url=${encodeURIComponent(url)}`);
  if (!response.ok) throw new Error((await response.json()).error);
  return response.blob();
}

async function run(form, say, bar) {
  const base = new URL(form.elements.url.value.trim());
  base.search = base.hash = "";
  const known = new Map((await (await fetch("/admin/imported")).json()).map((r) => [r.source, r.id]));

  const found = new Map();
  for (let n = 1; n <= 1000; n++) {
    say(`読み込み中… ${found.size}件`);
    const before = found.size;
    const html = await (await bring(`${base}?page=${n}`)).text();
    for (const post of posts(html, base)) if (!found.has(post.source)) found.set(post.source, post);
    if (found.size === before) break; // past the end, or the same page again
  }
  if (!found.size) throw new Error("投稿が見つかりませんでした。てがろぐの公開ページのURLか確認してください。");

  const all = [...found.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.number - b.number));
  const wanted = all.filter((p) => !known.has(p.source));
  bar.max = wanted.length || 1;
  bar.hidden = false;
  let done = 0, missing = 0;
  for (const post of wanted) {
    say(`取り込み中… ${done} / ${wanted.length}件。この画面を開いたままにしてください。`);
    for (const picture of post.pictures) {
      try {
        picture.attrs.src = await store(await bring(picture.attrs.src));
      } catch {
        missing++; // keeps pointing at the original
      }
    }
    let body = post.markdown();
    // Links between the old posts become links between the new ones.
    for (const [source, id] of known) body = body.replaceAll(`](${source})`, `](/${id})`);
    if (form.elements.category.checked) {
      const tags = post.categories.map(asTag).filter((t) => !new RegExp(`${t}(?![\\p{L}\\p{N}_ー])`, "iu").test(body));
      if (tags.length) body += (/(^|\s)#\S+$/.test(body) ? " " : "\n") + tags.join(" ");
    }
    const data = new FormData();
    data.set("source", post.source);
    data.set("at", post.at);
    data.set("body", body);
    const response = await fetch("/admin/import", { method: "POST", body: data });
    const result = await response.json();
    if (!response.ok) throw new Error(`No.${post.number}：${result.error}`);
    known.set(post.source, result.id);
    bar.value = ++done;
  }
  const skipped = all.length - wanted.length;
  say(`${done}件を取り込みました。${skipped ? `${skipped}件は取り込み済みです。` : ""}${missing ? `画像${missing}枚は写せなかったので、元の場所の画像を表示します。` : ""}`);
}

const form = document.querySelector("form.import");
form?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = form.querySelector("button");
  const status = form.querySelector(".status");
  const bar = form.querySelector("progress");
  const stay = (event) => event.preventDefault();
  addEventListener("beforeunload", stay);
  button.disabled = true;
  const lock = await navigator.wakeLock?.request("screen").catch(() => null);
  try {
    await run(form, (s) => (status.textContent = s), bar);
  } catch (error) {
    status.textContent = `${error instanceof TypeError ? "通信が切れました。" : error.message} もう一度押すと、続きから取り込みます。`;
  }
  lock?.release();
  removeEventListener("beforeunload", stay);
  button.disabled = false;
});
