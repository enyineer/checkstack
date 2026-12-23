import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { InstanceScopeBanner } from "./InstanceScopeBanner";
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

describe("InstanceScopeBanner", () => {
  it("speaks about one server, and only when that is known", () => {
    const { container, rerender } = render(
      <InstanceScopeBanner scope={undefined} subject="queue" />,
    );
    expect(container.textContent).toBe("");
    rerender(<InstanceScopeBanner scope="cluster" subject="queue" />);
    expect(container.textContent).toBe("");
    rerender(<InstanceScopeBanner scope="instance" subject="queue" />);
    expect(container.textContent).toContain("These numbers are from one server");
    expect(container.textContent).toContain("so all of them share one queue");
  });
});
