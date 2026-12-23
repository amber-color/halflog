import test from "node:test";
import assert from "node:assert/strict";
import { moment } from "../src/dates.js";
import { imageType, withoutDetails } from "../src/media.js";
import { finish, posts } from "../src/tegalog.js";

const box = (body, cat = "") => `<div class="onelogbox"><p><a href="?postid=7" class="datelink">2026/3/8(Sun) 6:05</a></p>\n<div class="comment">${body}</div><!-- 本文 --><p>${cat && `<a href="?cat=d" class="categorylink cat-d"><span>${cat}</span></a>`} <a href="?mode=edit&amp;postid=7">x</a></p></div>`;
const one = (body, cat) => posts(box(body, cat), "https://a.example/blog/")[0];
const md = (body) => one(body).open().markdown();

test("finds number, date and category", () => {
  const p = one("a", "家 づくり");
  assert.deepEqual([p.number, p.at, p.source, p.categories], [7, "2026-03-08 06:05", "https://a.example/blog/?postid=7", ["家 づくり"]]);
});
test("keeps lines, links, tags, lists and quotes; drops scripts and buttons", () => {
  assert.equal(md('一<br>\n<br>\n二 &lt;b&gt; &amp; *x*'), "一\n\n二 <b> & \\*x\\*");
  assert.equal(md('<a href="https://b.example/?a=1&amp;b=2">リンク</a> 後<a class="taglink" href="?tag=x">#旅</a>'), "[リンク](https://b.example/?a=1&b=2) 後 #旅");
  assert.equal(md('<em>強</em><b>太</b><q>引用</q><ul class="x"><li>あ</li><li>い</li></ul><ruby>字<rp>(</rp><rt>じ</rt><rp>)</rp></ruby>'), "強**太**\n> 引用\n- あ\n- い\n字（じ）");
  assert.equal(md('<span><a class="readmorebutton" href="#">続き</a><span>隠し<a class="readmorebutton">畳む</a></span><script>if(a<b)"</div>"</script></span>後'), "隠し後");
  assert.equal(md('<iframe src="https://www.youtube.com/embed/ab-1"></iframe><br>見て'), "https://www.youtube.com/watch?v=ab-1\n\n見て");
  assert.equal(md('<a href="javascript:alert(1)">x</a>'), "x");
});
test("pictures use the full size and can be readdressed", () => {
  const c = one('<a class="imagelink " href="images/1.png"><img src="images/s.png"></a><a class="imagelink" href="images/2.png"><img src="s"></a>').open();
  assert.deepEqual(c.pictures.map((p) => p.attrs.src), ["https://a.example/blog/images/1.png", "https://a.example/blog/images/2.png"]);
  c.pictures[0].attrs.src = "/media/x.png";
  assert.equal(c.markdown(), "![](/media/x.png)![](https://a.example/blog/images/2.png)");
});
test("finishing touches", () => {
  assert.equal(finish("[前](https://a.example/?postid=1) #旅", new Map([["https://a.example/?postid=1", 9]]), ["日記", "旅"]), "[前](/9) #旅 #日記");
  assert.equal(finish("#旅行", new Map(), ["旅"]), "#旅行 #旅");
});
test("times", () => {
  assert.equal(new Date(moment("2026-12-23 00:30", "Asia/Tokyo")).toISOString(), "2026-12-22T15:30:00.000Z");
  for (const s of ["2026-02-30 10:00", "2026-13-01", "x", "2026-12-23 24:00"]) assert.equal(moment(s, "Asia/Tokyo"), null);
});
test("photo details are removed but not which way up it goes", () => {
  const exif = [69, 120, 105, 102, 0, 0, 73, 73, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0, ...Buffer.from("GPS secret")];
  const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xe1, 0, exif.length + 2, ...exif, 0xff, 0xda, 0, 2, 9, 9, 0xff, 0xd9]);
  const out = withoutDetails(jpg.buffer);
  assert.ok(!Buffer.from(out).includes("GPS secret"));
  assert.equal(imageType(out.buffer)[0], "jpg");
  assert.equal(out[2 + 2 + 2 + 6 + 8 + 2 + 9], 6);
  assert.deepEqual([...out.slice(-6)], [9, 9, 0xff, 0xd9].length === 4 ? [0, 2, 9, 9, 0xff, 0xd9] : []);
  assert.deepEqual([...withoutDetails(out.buffer)], [...out]);
});
