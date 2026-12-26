import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { NoValue } from "./NoValue";
import { OnOffBadge } from "./OnOffBadge";

describe("OnOffBadge", () => {
  it("says On or Off and is never green", () => {
    for (const on of [true, false]) {
      const { container, unmount } = render(<OnOffBadge on={on} />);
      expect(container.textContent).toBe(on ? "On" : "Off");
      expect(container.innerHTML).not.toMatch(/status-up|success|green/);
      unmount();
    }
  });
});

describe("NoValue", () => {
  it("shows the word it is given", () => {
    expect(render(<NoValue word="Never" />).container.textContent).toBe("Never");
  });

  it("shows a hyphen that a screen reader reads as a word", () => {
    const { container } = render(<NoValue />);
    expect(container.querySelector("[aria-hidden]")?.textContent).toBe("-");
    expect(container.querySelector(".sr-only")?.textContent).toBe("None");
  });
});
