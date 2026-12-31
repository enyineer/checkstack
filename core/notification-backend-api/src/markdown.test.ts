import { describe, expect, it } from "bun:test";
import { markdownToHtml, markdownToPlainText } from "./markdown";

describe("markdownToHtml", () => {
  it("converts bold text", () => {
    const result = markdownToHtml({ markdown: "**bold**" });
    expect(result).toContain("<strong>bold</strong>");
  });

  it("converts italic text", () => {
    const result = markdownToHtml({ markdown: "*italic*" });
    expect(result).toContain("<em>italic</em>");
  });

  it("converts links", () => {
    const result = markdownToHtml({ markdown: "[link](https://example.com)" });
    expect(result).toContain('<a href="https://example.com">link</a>');
  });

  it("converts headers", () => {
    const result = markdownToHtml({ markdown: "# Header" });
    expect(result).toContain("<h1");
    expect(result).toContain("Header");
  });

  it("converts unordered lists", () => {
    const result = markdownToHtml({ markdown: "- item 1\n- item 2" });
    expect(result).toContain("<ul>");
    expect(result).toContain("<li>item 1</li>");
    expect(result).toContain("<li>item 2</li>");
  });

  it("converts code blocks", () => {
    const result = markdownToHtml({ markdown: "```\ncode\n```" });
    expect(result).toContain("<code>");
  });

  it("converts inline code", () => {
    const result = markdownToHtml({ markdown: "use `code` here" });
    expect(result).toContain("<code>code</code>");
  });

  // --- XSS / sanitization regression guards (Finding 3) -------------------

  it("strips raw <script> tags from rendered HTML", () => {
    const result = markdownToHtml({
      markdown: "hello\n\n<script>alert(document.cookie)</script>",
    });
    expect(result).not.toContain("<script");
    expect(result).not.toContain("alert(document.cookie)");
    expect(result).toContain("hello");
  });

  it("keeps a placeholder in angle brackets as text", () => {
    expect(markdownToHtml({ markdown: "connect to <timeout onclick=x>" })).toBe(
      "<p>connect to &lt;timeout onclick=x&gt;</p>\n",
    );
  });

  it("strips event-handler attributes like onerror=", () => {
    const result = markdownToHtml({
      markdown: '<img src="x" onerror="alert(1)">',
    });
    expect(result.toLowerCase()).not.toContain("onerror");
    expect(result).not.toContain("alert(1)");
  });

  it("drops javascript: URLs on links", () => {
    // marked renders this as an anchor with a javascript: href; the sanitizer
    // must strip the unsafe scheme so the href cannot execute.
    const result = markdownToHtml({ markdown: "[click](javascript:alert(1))" });
    expect(result.toLowerCase()).not.toContain("javascript:");
    expect(result).not.toContain("alert(1)");
  });

  it("drops data: URLs on images", () => {
    const result = markdownToHtml({
      markdown: '<img src="data:text/html;base64,PHNjcmlwdD4=">',
    });
    expect(result.toLowerCase()).not.toContain("data:");
  });

  it("preserves safe http/https links", () => {
    const result = markdownToHtml({ markdown: "[link](https://example.com)" });
    expect(result).toContain('href="https://example.com"');
    expect(result).toContain("link");
  });
});

describe("markdownToPlainText", () => {
  it("strips bold formatting", () => {
    const result = markdownToPlainText({ markdown: "**bold** text" });
    expect(result).toBe("bold text");
  });

  it("strips italic formatting", () => {
    const result = markdownToPlainText({ markdown: "*italic* text" });
    expect(result).toBe("italic text");
  });

  it("strips links but keeps text", () => {
    const result = markdownToPlainText({
      markdown: "[link](https://example.com)",
    });
    expect(result).toBe("link");
  });

  it("strips headers", () => {
    const result = markdownToPlainText({ markdown: "# Header" });
    expect(result).toBe("Header");
  });

  it("preserves line breaks between paragraphs", () => {
    const result = markdownToPlainText({
      markdown: "First paragraph.\n\nSecond paragraph.",
    });
    expect(result).toContain("First paragraph.");
    expect(result).toContain("Second paragraph.");
  });

  it("decodes HTML entities", () => {
    const result = markdownToPlainText({ markdown: "A &amp; B" });
    expect(result).toBe("A & B");
  });

  it("does not double-unescape &amp;lt; back into a tag delimiter", () => {
    // Without ordering the &amp; decode last, `&amp;lt;` would become `<`
    // after entity decoding, reintroducing a control character.
    const result = markdownToPlainText({ markdown: "A &amp;lt; B" });
    expect(result).toBe("A &lt; B");
  });

  it("keeps text in angle brackets", () => {
    expect(
      markdownToPlainText({ markdown: "`<timeout>` was 1 < 2 and `a > b`, `x: <nil>`" }),
    ).toBe("<timeout> was 1 < 2 and a > b, x: <nil>");
  });

  it.each([
    ["connect to <timeout>", "connect to <timeout>"],
    ["dial tcp: <nil>", "dial tcp: <nil>"],
    ["<service-a> is down", "<service-a> is down"],
    ["<nil>", "<nil>"],
    ["open <path>: no such file", "open <path>: no such file"],
    ["<body> is empty, see <details>", "<body> is empty, see <details>"],
    ["no <template> for <g>", "no <template> for <g>"],
    ["jq: error (at <stdin>:3)", "jq: error (at <stdin>:3)"],
    ["got <no value>, wanted <Address>", "got <no value>, wanted <Address>"],
    ["**<a.b.Handler>** failed", "<a.b.Handler> failed"],
    ["a <b>bold</b> word<br>and <!-- hidden --> text", "a bold wordand  text"],
  ])("keeps what only looks like a tag: %s", (markdown, expected) => {
    expect(markdownToPlainText({ markdown })).toBe(expected);
  });

  it("strips nested tag attempts in raw HTML", () => {
    // marked passes raw HTML through; the tag stripper must loop until
    // stable so nested constructs cannot leak through.
    const result = markdownToPlainText({
      markdown: "<<script>script>alert(1)</script>",
    });
    expect(result).not.toContain("<script");
    expect(result).not.toContain("</script");
  });
});
