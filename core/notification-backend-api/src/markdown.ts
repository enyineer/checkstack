/**
 * Markdown conversion utilities for notification strategies.
 *
 * These utilities allow strategies to convert markdown content to their
 * native format (HTML for email, plain text for SMS, etc.).
 *
 * @module
 */

import { Marked } from "marked";
import sanitizeHtml from "sanitize-html";

/** Formatting that may stay in the HTML of a mail. */
const FORMATTING_TAGS = [
  "p",
  "br",
  "hr",
  "blockquote",
  "pre",
  "code",
  "span",
  "div",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "del",
  "ins",
  "sub",
  "sup",
  "mark",
  "ul",
  "ol",
  "li",
  "a",
  "img",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "caption",
];

/**
 * Other HTML that is removed from a message. Left out on purpose: names people
 * also write as a placeholder (`<address>`, `<input>`, `<source>`). Those stay
 * in the message as text, like every name that is no HTML at all.
 */
const REMOVED_TAGS = [
  "script",
  "style",
  "iframe",
  "frame",
  "frameset",
  "noscript",
  "template",
  "embed",
  "applet",
  "svg",
  "g",
  "path",
  "math",
  "html",
  "head",
  "body",
  "meta",
  "textarea",
  "canvas",
  "audio",
  "video",
  "picture",
  "small",
  "big",
  "font",
  "center",
  "wbr",
  "kbd",
  "samp",
  "abbr",
  "cite",
  "dfn",
  "dl",
  "dt",
  "dd",
  "colgroup",
  "col",
  "figure",
  "figcaption",
  "article",
  "aside",
  "nav",
  "details",
];

const MARKUP_TAGS: ReadonlySet<string> = new Set([
  ...FORMATTING_TAGS,
  ...REMOVED_TAGS,
]);

/**
 * `<timeout>`, `<nil>` or `<service-a>` looks like a tag to a markdown parser,
 * but it is what the message says. Escaped it stays; the sanitizer would drop it.
 */
const keepPlaceholders = (html: string): string =>
  html.replaceAll(/<\/?([a-z][^\s/<>]*)(?:[\s/][^<>]*)?>/gi, (tag, name: string) =>
    MARKUP_TAGS.has(name.toLowerCase())
      ? tag
      : tag.replace("<", "&lt;").replace(">", "&gt;"),
  );

// GitHub Flavored Markdown, with \n as <br>.
const markdownParser = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html: ({ text }) => keepPlaceholders(text),
  },
});

/**
 * Email-safe HTML sanitizer options.
 *
 * `marked` does NOT sanitize: a notification body can carry operator- or
 * user-influenced markdown (incident titles/descriptions, integration
 * payloads), so the rendered HTML could otherwise contain `<script>`,
 * `onerror=`, or `javascript:`/`data:` URLs that some email clients render as
 * active content. This allow-list mirrors the intent the frontend already
 * enforces with `rehype-sanitize`: keep ordinary formatting (emphasis, lists,
 * tables, links, code, headings) and strip everything that can execute.
 *
 * - Only `http`, `https`, and `mailto` schemes survive on `href` (and only
 *   `http`/`https` on image `src`), so `javascript:` / `data:` URLs are dropped.
 * - No `<script>`/`<style>`/`<iframe>` tags and no `on*` event-handler
 *   attributes are in the allow-list, so they are removed.
 */
const EMAIL_SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: FORMATTING_TAGS,
  allowedAttributes: {
    a: ["href", "name", "title", "target", "rel"],
    img: ["src", "alt", "title", "width", "height"],
    td: ["align"],
    th: ["align"],
  },
  // Only safe URL schemes; this is what drops javascript:/data: URLs.
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesByTag: { img: ["http", "https"] },
  // Force-disable protocol-relative URLs from being treated as same-origin.
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
};

/**
 * Strip active/unsafe HTML from a rendered fragment, keeping email-safe
 * formatting. Exported for reuse by HTML-producing notification helpers.
 *
 * @public A channel that sends HTML cleans what it renders with it.
 */
export function sanitizeEmailHtml({ html }: { html: string }): string {
  return sanitizeHtml(html, EMAIL_SANITIZE_OPTIONS);
}

/**
 * Convert markdown to HTML (safe for email rendering).
 *
 * Uses GitHub Flavored Markdown with line break support.
 *
 * @example
 * ```typescript
 * const html = markdownToHtml({ markdown: "**Bold** and *italic*" });
 * // Returns: "<p><strong>Bold</strong> and <em>italic</em></p>"
 * ```
 */
export function markdownToHtml({ markdown }: { markdown: string }): string {
  // parse can return string | Promise<string>, but with sync config it's
  // always string. `marked` does NOT sanitize, so the rendered HTML is passed
  // through an email-safe sanitizer before it can reach an email body: any
  // `<script>`, `on*=` handler, or `javascript:`/`data:` URL is removed.
  const rawHtml = markdownParser.parse(markdown) as string;
  return sanitizeEmailHtml({ html: rawHtml });
}

/**
 * Strip markdown to plain text.
 *
 * Removes all formatting while preserving the content.
 * Useful for strategies that don't support rich formatting (SMS, push).
 *
 * @example
 * ```typescript
 * const text = markdownToPlainText({ markdown: "**Bold** and [link](https://example.com)" });
 * // Returns: "Bold and link"
 * ```
 */
export function markdownToPlainText({
  markdown,
}: {
  markdown: string;
}): string {
  // Tags go first, by a real HTML parser; entities are decoded LAST, so a
  // written "<" (`&lt;` in the HTML) is text and never starts a tag. `&amp;` is
  // decoded at the very end, or `&amp;lt;` would turn into "<".
  const text = sanitizeHtml(markdownToHtml({ markdown }), {
    allowedTags: [],
    allowedAttributes: {},
  })
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&");

  // Collapse multiple whitespace/newlines
  return text.replaceAll(/\n\s*\n/g, "\n").trim();
}
