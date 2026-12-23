import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { linkClass } from "../utils";
import { Button } from "./Button";
import { Markdown, MarkdownBlock } from "./Markdown";

afterEach(cleanup);

/** Blue AND underlined without a pointer: color alone, or a hover underline, is no sign. */
function looksLikeALink(element: Element | null): boolean {
  const tokens = element?.className.split(/\s+/) ?? [];
  return tokens.includes("text-link") && tokens.includes("underline");
}

describe("a link looks like one without hovering", () => {
  it("linkClass, Button link and both Markdown renderers", () => {
    expect(linkClass.split(" ")).toContain("underline");
    const button = render(<Button variant="link">Open</Button>);
    expect(looksLikeALink(button.getByRole("button"))).toBe(true);
    const text = "See [the docs](https://example.com/docs) and [this page](/checks).";
    const inline = render(<Markdown>{text}</Markdown>);
    const block = render(<MarkdownBlock>{text}</MarkdownBlock>);
    const links = [...inline.container.querySelectorAll("a"), ...block.container.querySelectorAll("a")];
    expect(links).toHaveLength(4);
    for (const link of links) expect(looksLikeALink(link)).toBe(true);
  });
});
