import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Markdown, MarkdownBlock } from "./Markdown";

const MARKDOWN = "Here ![a chart](https://images.example/chart.png?q=1) it is";
const HTML = 'Here <img alt="a chart" src="https://images.example/chart.png"> it is';
const PICTURE =
  '<picture><source srcset="https://images.example/a.png"><img alt="a chart" src="https://images.example/b.png"></picture>';

describe("images in markdown", () => {
  afterEach(cleanup);

  it("loads images by default", () => {
    const { container } = render(<MarkdownBlock>{MARKDOWN}</MarkdownBlock>);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("https://images.example/chart.png?q=1");
  });

  for (const [name, Component] of [["Markdown", Markdown], ["MarkdownBlock", MarkdownBlock]] as const) {
    it(`${name} requests no image when they are shown as links`, async () => {
      for (const source of [MARKDOWN, HTML, PICTURE]) {
        const { container, unmount } = render(<Component images="link">{source}</Component>);
        await waitFor(() => expect(container.querySelector("a")?.textContent).toBe("Image: a chart"));
        expect(container.querySelector("img")).toBeNull();
        unmount();
      }
    });
  }

  it("keeps the outer link of a linked image", () => {
    const { container } = render(
      <MarkdownBlock images="link">
        {"[![badge](https://images.example/b.svg)](https://docs.example/)"}
      </MarkdownBlock>,
    );
    const links = [...container.querySelectorAll("a")];
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["https://docs.example/"]);
    expect(links[0]?.textContent).toBe("Image: badge");
  });
});
