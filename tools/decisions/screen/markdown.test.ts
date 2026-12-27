import { expect, test } from "bun:test";
import { markdownText, renderMarkdown } from "./markdown.js";

test("plain text keeps its line breaks and prose stays as written", () => {
  expect(renderMarkdown("First line\nSecond line")).toBe("<p>First line<br>Second line</p>");
  expect(renderMarkdown("snake_case and 2 * 3 = 6")).toBe("<p>snake_case and 2 * 3 = 6</p>");
  expect(renderMarkdown("")).toBe("");
});

test("renders the Markdown users write in decisions", () => {
  expect(renderMarkdown("**Strong** and *em* and `code`")).toBe("<p><strong>Strong</strong> and <em>em</em> and <code>code</code></p>");
  expect(renderMarkdown("# Title\n\n- one\n- two\n\n1. first\n2. second")).toBe("<h1>Title</h1><ul><li>one</li><li>two</li></ul><ol><li>first</li><li>second</li></ol>");
  expect(renderMarkdown("> quoted\n\n---")).toBe("<blockquote><p>quoted</p></blockquote><hr>");
  expect(renderMarkdown("```js\nconst x = 1 < 2;\n```")).toBe("<pre><code class=\"language-js\">const x = 1 &lt; 2;\n</code></pre>");
  expect(renderMarkdown("| a | b |\n|---|---|\n| 1 | 2 |")).toContain("<table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>");
  expect(renderMarkdown("See [the plan](https://example.com/plan \"Plan\")")).toBe("<p>See <a href=\"https://example.com/plan\" title=\"Plan\" target=\"_blank\" rel=\"noreferrer noopener\">the plan</a></p>");
  expect(renderMarkdown("**Bold** label", { inline: true })).toBe("<strong>Bold</strong> label");
});

test("raw HTML never becomes markup and unsafe links stay text", () => {
  const html = renderMarkdown("<script>alert(1)</script>\n\n<img src=x onerror=alert(1)> **safe**");
  expect(html).not.toContain("<script");
  expect(html).not.toContain("<img");
  expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(html).toContain("<strong>safe</strong>");
  for (const href of ["javascript:alert(1)", "data:text/html,x", "vbscript:x", "file:///etc/passwd"]) {
    const rendered = renderMarkdown(`[click ${href}](${href})`);
    expect(rendered).not.toContain("<a");
    expect(rendered).not.toContain(href.slice(0, 8) + "\"");
  }
  const quoted = renderMarkdown("[x](https://example.com/\" onmouseover=\"alert(1))");
  expect(quoted).not.toMatch(/<a[^>]*\sonmouseover=/);
  expect(quoted).toMatch(/<a href="https:\/\/example\.com\/" target="_blank"/);
  expect(renderMarkdown("![alt](https://example.com/a.png)")).toBe("<p><span class=\"md-image\">alt</span></p>");
});

test("markdownText gives a rough plain one-line label", () => {
  expect(markdownText("**Yes** [docs](https://example.com) `x`")).toBe("Yes docs x");
});
