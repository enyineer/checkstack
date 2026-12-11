import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { HoverFlyout } from "./HoverFlyout";

afterEach(() => cleanup());

function renderFlyout() {
  const view = render(
    <HoverFlyout label="Systems" heading="Systems" trigger={<a href="/systems">Systems</a>}>
      <a href="/systems/groups" role="menuitem">
        Groups
      </a>
    </HoverFlyout>,
  );
  const menu = view.getByRole("menu", { hidden: true });
  const root = menu.parentElement;
  if (!root) throw new Error("no root");
  return { ...view, menu, root };
}

describe("HoverFlyout", () => {
  it("opens on hover or focus while ready", () => {
    const { menu } = renderFlyout();
    expect(menu.className).toContain("group-hover:flex");
    expect(menu.className).toContain("group-focus-within:flex");
  });

  it("closes when a menu item is clicked, although the pointer still hovers it", () => {
    const { menu, root, getByRole } = renderFlyout();
    const link = getByRole("menuitem", { hidden: true });
    link.focus();
    fireEvent.click(link);
    expect(root.getAttribute("data-flyout")).toBe("dismissed");
    expect(menu.className).not.toContain("group-hover:flex");
    expect(document.activeElement).not.toBe(link);
  });

  it("closes on Escape and opens again once the pointer has left", () => {
    const { menu, root } = renderFlyout();
    fireEvent.keyDown(root, { key: "Escape" });
    expect(menu.className).not.toContain("group-hover:flex");
    fireEvent.pointerLeave(root);
    expect(menu.className).toContain("group-hover:flex");
  });

  it("stays open for an inline action that is not a link", () => {
    const { getByRole } = render(
      <HoverFlyout label="Starred" trigger={<button type="button">Starred</button>}>
        <button type="button">Remove</button>
      </HoverFlyout>,
    );
    fireEvent.click(getByRole("button", { name: "Remove", hidden: true }));
    expect(getByRole("menu", { hidden: true }).className).toContain("group-hover:flex");
  });

  it("renders only the trigger without children", () => {
    const { queryByRole } = render(<HoverFlyout label="Home" trigger={<a href="/">Home</a>} />);
    expect(queryByRole("menu", { hidden: true })).toBeNull();
  });
});
