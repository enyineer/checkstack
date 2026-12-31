import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { HoverFlyout } from "./HoverFlyout";

afterEach(() => cleanup());

function renderFlyout() {
  const view = render(
    <HoverFlyout ariaLabel="Systems" heading="Systems" trigger={<a href="/systems">Systems</a>}>
      <a href="/systems/groups" role="menuitem">
        Groups
      </a>
    </HoverFlyout>,
  );
  const menu = view.getByRole("menu", { hidden: true });
  const bridge = menu.parentElement;
  if (!bridge) throw new Error("no bridge");
  const root = bridge.parentElement;
  if (!root) throw new Error("no root");
  return { ...view, menu: bridge, panel: menu, root };
}

describe("HoverFlyout", () => {
  it("opens on hover or focus while ready", () => {
    const { menu } = renderFlyout();
    expect(menu.className).toContain("group-hover:block");
    expect(menu.className).toContain("group-focus-within:block");
  });

  it("closes when a menu item is clicked, although the pointer still hovers it", () => {
    const { menu, root, getByRole } = renderFlyout();
    const link = getByRole("menuitem", { hidden: true });
    link.focus();
    fireEvent.click(link);
    expect(root.getAttribute("data-flyout")).toBe("dismissed");
    expect(menu.className).not.toContain("group-hover:block");
    expect(document.activeElement).not.toBe(link);
  });

  it("closes on Escape and opens again once the pointer has left", () => {
    const { menu, root } = renderFlyout();
    fireEvent.keyDown(root, { key: "Escape" });
    expect(menu.className).not.toContain("group-hover:block");
    fireEvent.pointerLeave(root);
    expect(menu.className).toContain("group-hover:block");
  });

  it("stays open for an inline action that is not a link", () => {
    const { getByRole } = render(
      <HoverFlyout ariaLabel="Starred" trigger={<button type="button">Starred</button>}>
        <button type="button">Remove</button>
      </HoverFlyout>,
    );
    fireEvent.click(getByRole("button", { name: "Remove", hidden: true }));
    expect(getByRole("menu", { hidden: true }).parentElement?.className).toContain("group-hover:block");
  });

  it("bridges the gap to the panel with padding, not a margin, so crossing it keeps the hover", () => {
    const { menu, panel } = renderFlyout();
    expect(menu.className).toContain("left-full");
    expect(menu.className).toContain("pl-1");
    expect(`${menu.className} ${panel.className}`).not.toMatch(/\bml-\d/);
  });

  it("renders only the trigger without children", () => {
    const { queryByRole } = render(<HoverFlyout ariaLabel="Home" trigger={<a href="/">Home</a>} />);
    expect(queryByRole("menu", { hidden: true })).toBeNull();
  });
});
