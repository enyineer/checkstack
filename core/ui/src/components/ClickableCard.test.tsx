import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { ClickableCard } from "./ClickableCard";

afterEach(() => cleanup());

describe("ClickableCard", () => {
  it("is a focusable button that opens on click, Enter and Space", () => {
    const onActivate = mock(() => {});
    const view = render(
      <ClickableCard onActivate={onActivate} ariaLabel="Open thing">
        <span>Thing</span>
      </ClickableCard>,
    );
    const card = view.getByRole("group", { name: "Open thing" });
    expect(card.tabIndex).toBe(0);
    fireEvent.click(card);
    fireEvent.keyDown(card, { key: "Enter" });
    fireEvent.keyDown(card, { key: " " });
    expect(onActivate).toHaveBeenCalledTimes(3);
  });

  it("leaves a nested control its own meaning", () => {
    const onActivate = mock(() => {});
    const onInner = mock(() => {});
    const view = render(
      <ClickableCard onActivate={onActivate} ariaLabel="Open thing">
        <a href="/x">link</a>
        <button type="button" onClick={onInner}>
          inner
        </button>
      </ClickableCard>,
    );
    fireEvent.click(view.getByText("inner"));
    fireEvent.keyDown(view.getByText("inner"), { key: "Enter" });
    fireEvent.click(view.getByText("link"));
    expect(onInner).toHaveBeenCalledTimes(1);
    expect(onActivate).not.toHaveBeenCalled();
  });
});
