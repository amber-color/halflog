import test from "node:test";
import assert from "node:assert/strict";
import { excerpt, firstImage, images, render } from "../src/markdown.js";
import { slugError } from "../src/db.js";

const html = (s) => render(s).html;

test("raw HTML and unsafe URLs never get through", () => {
  assert.equal(html("<script>alert(1)</script>"), "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
  for (const u of ["javascript:alert(1)", "//evil.example", "/\\evil.example", "data:text/html,x"]) assert.doesNotMatch(html(`[a](${u}) ![b](${u})`), /href|src/);
  assert.doesNotMatch(html('![x" onerror="y](/a.png)'), /" onerror="/);
});
test("blocks", () => {
  assert.equal(html("a\nb\n\nc"), "<p>a<br>b</p>\n<p>c</p>");
  assert.equal(html("# 見出し"), "<h2>見出し</h2>");
  assert.equal(html("- a\n- **b**"), "<ul><li>a</li><li><strong>b</strong></li></ul>");
  assert.equal(html("3. a"), '<ol start="3"><li>a</li></ol>');
  assert.equal(html("```\n#x <b>\n```"), "<pre><code>#x &lt;b&gt;</code></pre>");
});
test("hashtags", () => {
  assert.deepEqual(render("#日記 今日 #MyTag、#1 と `#code` https://a.example/#frag").tags, ["日記", "mytag"]);
});
test("bare URLs leave punctuation outside", () => {
  assert.match(html("見て https://a.example/b。すごい"), /href="https:\/\/a.example\/b"/);
  assert.match(html("(https://a.example/b)."), /href="https:\/\/a.example\/b"/);
});
test("excerpt and first image", () => {
  assert.equal(excerpt("## 見出し\n![x](/media/a.jpg)\n[リンク](https://a.example) **太字**"), "見出し リンク 太字");
  assert.equal(firstImage("a ![x](/media/a.jpg)"), "/media/a.jpg");
  assert.equal(firstImage("なし"), null);
  assert.deepEqual(images("![a](/1.png)\n- **![b](/2.png)**\n```\n![c](/3.png)\n```\n`![d](/4.png)`").map((i) => i.src), ["/1.png", "/2.png"]);
});
test("slugs", () => {
  assert.equal(slugError("my-first-post"), null);
  for (const s of ["123", "admin", "a/b", "日記", "-a", "a--b"]) assert.ok(slugError(s), s);
});
