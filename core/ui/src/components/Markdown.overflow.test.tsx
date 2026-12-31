import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { MarkdownBlock } from "./Markdown";

afterEach(() => cleanup());

describe("MarkdownBlock overflow", () => {
  it("wraps long words and inline code on a phone, scrolls fenced code", () => {
    const view = render(
      <MarkdownBlock>{"A `very-long-inline-code-token` and a long url."}</MarkdownBlock>,
    );
    const className = (view.container.firstElementChild as HTMLElement).className;
    expect(className).toContain("break-words");
    expect(className).toContain("[&_code]:[overflow-wrap:anywhere]");
    expect(className).toContain("min-w-0");
  });

  it("keeps fenced code blocks scrollable", () => {
    const view = render(<MarkdownBlock>{"```ts\nconst a = 1;\n```"}</MarkdownBlock>);
    expect(view.container.querySelector("pre")?.className).toContain("overflow-x-auto");
  });
});
