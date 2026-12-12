import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { act, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import * as realUi from "@checkstack/ui";

const realUiModule = { ...realUi };
let lowPower = false;
mock.module("@checkstack/ui", () => ({
  ...realUiModule,
  usePerformance: () => ({ isLowPower: lowPower }),
}));
afterAll(() => {
  mock.module("@checkstack/ui", () => realUiModule);
});

const { TourHighlight } = await import("./TourHighlight");

function addAnchor({ anchor }: { anchor: string }): HTMLElement {
  const element = document.createElement("a");
  element.dataset.tour = anchor;
  element.scrollIntoView = () => {};
  // happy-dom has no layout: give the element a box.
  element.getClientRects = () => [new DOMRect(10, 20, 100, 30)] as unknown as DOMRectList;
  element.getBoundingClientRect = () => new DOMRect(10, 20, 100, 30);
  document.body.append(element);
  return element;
}

const ring = () => document.querySelector("[data-testid=tour-highlight]");

describe("TourHighlight", () => {
  beforeEach(() => {
    lowPower = false;
    for (const el of document.querySelectorAll("[data-tour]")) el.remove();
  });

  it("rings the anchored element, with a gentle pulse by default", async () => {
    addAnchor({ anchor: "nav:node:incidents" });
    await act(async () => {
      render(
        <MemoryRouter>
          <TourHighlight anchor="nav:node:incidents" />
        </MemoryRouter>,
      );
    });
    expect(ring()).not.toBeNull();
    expect(ring()?.className).toContain("animate-pulse");
    expect((ring() as HTMLElement).style.width).toBe("108px");
  });

  it("is a static ring under low power or reduced motion", async () => {
    lowPower = true;
    addAnchor({ anchor: "nav:node:incidents" });
    await act(async () => {
      render(
        <MemoryRouter>
          <TourHighlight anchor="nav:node:incidents" />
        </MemoryRouter>,
      );
    });
    expect(ring()).not.toBeNull();
    expect(ring()?.className).not.toContain("animate-pulse");
  });

  it("draws nothing when the element is not on the page or no anchor is given", async () => {
    await act(async () => {
      render(
        <MemoryRouter>
          <TourHighlight anchor="nav:node:missing" />
          <TourHighlight anchor={undefined} />
        </MemoryRouter>,
      );
    });
    expect(ring()).toBeNull();
  });

  it("never blocks the page it rings", async () => {
    addAnchor({ anchor: "nav:node:incidents" });
    await act(async () => {
      render(
        <MemoryRouter>
          <TourHighlight anchor="nav:node:incidents" />
        </MemoryRouter>,
      );
    });
    expect(ring()?.className).toContain("pointer-events-none");
    expect(ring()?.getAttribute("aria-hidden")).toBe("true");
  });
});
