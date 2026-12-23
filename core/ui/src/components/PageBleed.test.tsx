import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { PageBleed } from "./PageBleed";

describe("PageBleed", () => {
  it("takes back exactly the gutter it pads with, so it is never wider than the page", () => {
    const { container } = render(<PageBleed>bar</PageBleed>);
    const { className } = container.firstElementChild as HTMLElement;
    expect(className).toContain("-mx-[var(--page-gutter,0px)]");
    expect(className).toContain("px-[var(--page-gutter,0px)]");
  });

  it("sits in the column from md with phoneOnly", () => {
    const { container } = render(<PageBleed phoneOnly>bar</PageBleed>);
    const { className } = container.firstElementChild as HTMLElement;
    expect(className).toContain("md:mx-0");
  });
});
