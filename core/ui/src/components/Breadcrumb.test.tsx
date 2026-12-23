import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { Breadcrumb, type BreadcrumbItem } from "./Breadcrumb";

afterEach(() => cleanup());

const view = (items: BreadcrumbItem[]) =>
  render(
    <MemoryRouter>
      <Breadcrumb items={items} />
    </MemoryRouter>,
  );

const FOUR: BreadcrumbItem[] = [
  { label: "Settings", to: "/settings" },
  { label: "Organization" },
  { label: "Secrets", to: "/settings/secrets" },
  { label: "API_TOKEN" },
];

describe("Breadcrumb", () => {
  it("draws nothing for a single crumb: the title already says it", () => {
    expect(view([{ label: "Systems", to: "/systems" }]).container.innerHTML).toBe("");
  });

  it("is one back link to the page above on a phone, the whole trail from md", () => {
    const { container } = view(FOUR);
    const back = container.querySelector("nav > a");
    expect(back?.className).toContain("md:hidden");
    expect(back?.textContent).toBe("Secrets");
    expect(back?.getAttribute("href")).toBe("/settings/secrets");
    const trail = container.querySelector("ol") as HTMLElement;
    expect(trail.className).toContain("max-md:hidden");
    expect(within(trail).getAllByRole("listitem")).toHaveLength(4);
  });

  it("never links the current page", () => {
    const { container } = view([
      { label: "Systems", to: "/systems" },
      { label: "checkout", to: "/systems/1" },
    ]);
    const current = container.querySelector("[aria-current=page]");
    expect(current?.tagName).toBe("SPAN");
    expect(current?.textContent).toBe("checkout");
  });
});
