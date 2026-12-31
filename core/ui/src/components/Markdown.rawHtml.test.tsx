import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { render, waitFor } from "@testing-library/react";
import { Markdown, MarkdownBlock } from "./Markdown";

/**
 * `rehype-raw` (parse5) loads lazily, only for markdown that embeds HTML. Until
 * it arrives the HTML nodes must be left out, NEVER shown as literal text
 * ("<details>" on screen is a visible glitch). This file runs in its own
 * module graph, so the plugin is not yet cached when the first test renders:
 * keep the loading-state test first.
 */
const SOURCE = [
  "Before",
  "",
  "<details>",
  "<summary>Fold</summary>",
  "",
  "Inside the fold",
  "",
  "</details>",
].join("\n");

describe("Markdown with embedded HTML while the plugin loads", () => {
  it("never shows the HTML tags as text before the plugin is ready", async () => {
    const view = render(<MarkdownBlock>{SOURCE}</MarkdownBlock>);
    // Synchronous first paint: the plugin is not loaded yet.
    const first = view.container.textContent ?? "";
    expect(first).not.toContain("<details>");
    expect(first).not.toContain("<summary>");
    expect(first).not.toContain("</details>");
    expect(first).toContain("Before");
    // Then the HTML is parsed: a real disclosure widget, still no tag text.
    await waitFor(() => {
      expect(view.container.querySelector("details")).not.toBeNull();
    });
    expect(view.container.textContent ?? "").not.toContain("<details>");
    expect(view.container.querySelector("summary")?.textContent).toBe("Fold");
  });

  it("renders inline HTML without literal tags once cached, and plain markdown at once", () => {
    const html = render(<Markdown>{"a <b>bold</b> word"}</Markdown>);
    expect(html.container.textContent ?? "").not.toContain("<b>");
    expect(html.container.querySelector("b")?.textContent).toBe("bold");
    const plain = render(<Markdown>{"just **markdown**"}</Markdown>);
    expect(plain.container.querySelector("strong")?.textContent).toBe("markdown");
  });
});
