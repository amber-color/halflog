import test from "node:test";
import assert from "node:assert/strict";
import { toDoc, toMarkdown } from "../editor/convert.js";
import { render } from "../src/markdown.js";

const trip = (s) => toMarkdown(toDoc(s));
const typed = (text, ...marks) => toMarkdown({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text, ...(marks.length && { marks }) }] }] });

test("opening and saving leaves a post unchanged", () => {
  for (const s of [
    "一行目\n二行目\n\n\n次の段落 #日記 https://a.example/x_(y",
    "# 大\n## 小\n本文",
    "- a\n- **b** と `c`\n\n3. x\n4. y",
    "> 引用\n>\n> 続き\n本文",
    "```\n#x **y**\n\n  z\n```\n後",
    "![写真](/media/a.jpg)\n[リンク **太字**](https://a.example/?q=1)",
    "---\n終わり",
    "C:\\Users\\me",
  ]) assert.equal(trip(s), s);
});
test("a link inside bold looks the same after saving", () => {
  const plain = (s) => render(s).html.replace(/<\/strong>(<a [^>]*>)<strong>/, "$1").replace("</strong></a>", "</a></strong>");
  assert.equal(plain(trip("**太字と[リンク](/1)**")), render("**太字と[リンク](/1)**").html);
});
test("text typed in the editor shows exactly as typed", () => {
  for (const s of ["**a**", "`a`", "[a](https://b.example)", "![a](/b)", "# a", "> a", ">a", "- a", "* a", "1. a", "---", "***", "```", "\\*", "a\\", "[x] [a](b)", "2 * 3 * 4"]) {
    const { html } = render(typed(s));
    const text = html.replace(/<[^>]+>/g, "").replaceAll("&gt;", ">").replaceAll("&#39;", "'");
    assert.equal(text, s);
    assert.doesNotMatch(html, /<(strong|code|h\d|ul|ol|li|img|hr|pre|blockquote)/, s);
  }
});
test("marks survive awkward characters", () => {
  const link = { type: "link", attrs: { href: "https://a.example/x_(y)" } };
  assert.match(render(typed("a]b[c", link)).html, /<a href="https:\/\/a.example\/x_%28y%29"[^>]*>a\]b\[c<\/a>/);
  assert.match(render(typed("2*3", { type: "strong" })).html, /<strong>2\*3<\/strong>/);
});
test("a code block may contain a fence", () => {
  const doc = { type: "doc", content: [{ type: "code_block", content: [{ type: "text", text: "```\na\n```" }] }] };
  assert.deepEqual(toDoc(toMarkdown(doc)), doc);
});
