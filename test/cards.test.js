import test from "node:test";
import assert from "node:assert/strict";
import { decode, describe, youtube } from "../src/cards.js";
import { render } from "../src/markdown.js";

const card = (u) => `<card ${u}>`;
const html = (s, o = {}) => render(s, { card, ...o }).html;

test("which links get a card", () => {
  assert.equal(html("前\nhttps://a.example/x\n後"), "<p>前</p>\n<card https://a.example/x>\n<p>後</p>");
  assert.match(html("[使ってみる](https://a.example/) #道具"), /^<p><a href="https:\/\/a.example\/"[^>]*>使ってみる<\/a> <a class="tag".*<\/p>\n<card https:\/\/a.example\/>$/);
  assert.match(html("https://a.example/x #道具"), /^<p><a class="tag"[^>]*>#道具<\/a><\/p>\n<card https:\/\/a.example\/x>$/);
  assert.doesNotMatch(html("見て https://a.example/ と [b](https://b.example/)"), /<card/);
  assert.match(html("見て https://a.example/ と [b](https://b.example/)", { note: true }), /<\/p>\n<card https:\/\/a.example\/>$/);
  assert.equal(html("[次](/12)", { note: true }), '<p><a href="/12">次</a></p>');
  assert.doesNotMatch(html("- https://a.example/\n\n```\nhttps://a.example/\n```"), /<card/);
});
test("an unknown link stays a link, and feeds have no cards", () => {
  assert.match(render("https://a.example/x", { card: () => null, note: true }).html, /^<p><a href="https:\/\/a.example\/x"/);
  assert.match(render("https://a.example/x").html, /^<p><a href/);
});
test("youtube addresses", () => {
  for (const u of ["https://www.youtube.com/watch?v=tf3IUmCR9u4", "https://youtu.be/tf3IUmCR9u4?si=x", "https://m.youtube.com/watch?app=m&v=tf3IUmCR9u4", "https://www.youtube.com/shorts/tf3IUmCR9u4"]) assert.equal(youtube(u)?.id, "tf3IUmCR9u4", u);
  assert.equal(youtube("https://youtu.be/tf3IUmCR9u4?t=1m30s").start, 90);
  for (const u of ["https://www.youtube.com/@name", "https://evil.example/?u=youtube.com/watch?v=tf3IUmCR9u4"]) assert.equal(youtube(u), null);
});
test("reading a page's own description", () => {
  const c = describe(`<head><title>T</title><!-- <meta property="og:title" content="no"> --><meta content='A &amp; "B" > C' property='og:title'><meta property="og:image" content="/i.png"><meta name=description content="説明"><script>"<meta property='og:title' content='x'>"</script></head><body><meta property="og:site_name" content="no">`, "http://a.example/p/");
  assert.deepEqual(c, { title: 'A & "B" > C', about: "説明", image: "https://a.example/i.png", site: "" });
  assert.equal(describe("<title> 名前\n だけ </title>", "https://a.example/").title, "名前 だけ");
  assert.equal(describe("<p>x", "https://a.example/"), null);
  const sjis = Uint8Array.from([...Buffer.from('<meta charset="Shift_JIS"><title>'), 0x93, 0xfa, 0x8b, 0x4c, ...Buffer.from("</title>")]);
  assert.equal(describe(decode(sjis, "text/html"), "https://a.example/").title, "日記");
});

test("search snippets are plain words, even cut from the middle of a link", async () => {
  const { snippet } = await import("../src/db.js");
  assert.equal(snippet("/media/a.jpg) 夜は **ラーメン** を\n- [店](https://a.b/c) で ![](/media/b.jp", true), "… 夜は ラーメン を 店 で".replace("… ", "…"));
  assert.equal(snippet("## 見出し\n(かっこ) 文"), "見出し (かっこ) 文");
});
