import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { act, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import * as realUi from "@checkstack/ui";
import {
  ShellNavigationContext,
  type NavRevealRequest,
  type ShellNavigation,
} from "@checkstack/frontend-api";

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

  it("finds an entry that is added hidden and shown a moment later", async () => {
    // Regression: an unfolding sidebar group adds its entries before they have
    // a box. The highlight looked once, too early, and said "another page".
    await act(async () => {
      render(
        <MemoryRouter>
          <TourHighlight anchor="nav:route:catalog.groups" />
        </MemoryRouter>,
      );
    });
    let shown = false;
    await act(async () => {
      const entry = addAnchor({ anchor: "nav:route:catalog.groups" });
      entry.getClientRects = () =>
        (shown ? [new DOMRect(10, 20, 100, 30)] : []) as unknown as DOMRectList;
      await Promise.resolve();
      shown = true;
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(ring()).not.toBeNull();
  });

  it("goes away with the element it rings", async () => {
    // Regression: a removed element has an empty box at 0,0, which stayed on
    // screen as a tiny ring in the corner.
    const entry = addAnchor({ anchor: "nav:node:incidents" });
    await act(async () => {
      render(
        <MemoryRouter>
          <TourHighlight anchor="nav:node:incidents" />
        </MemoryRouter>,
      );
    });
    expect(ring()).not.toBeNull();
    await act(async () => {
      entry.remove();
      entry.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
      globalThis.dispatchEvent(new Event("resize"));
    });
    expect(ring()).toBeNull();
  });

  it("follows the element when the page moves it without a scroll or a resize", async () => {
    // Regression: a banner above the top bar went away after the ring was
    // drawn, and the ring stayed 34 px below the bell.
    lowPower = true;
    const banner = document.createElement("div");
    document.body.append(banner);
    const bell = addAnchor({ anchor: "shell:bell" });
    bell.getBoundingClientRect = () => new DOMRect(10, banner.isConnected ? 54 : 20, 100, 30);
    await act(async () => {
      render(
        <MemoryRouter>
          <TourHighlight anchor="shell:bell" />
        </MemoryRouter>,
      );
    });
    expect((ring() as HTMLElement).style.top).toBe("50px");
    await act(async () => {
      banner.remove();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect((ring() as HTMLElement).style.top).toBe("16px");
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

function shellNav({
  reveal,
  revealNavEntry = mock(),
  clearReveal = mock(),
}: {
  reveal?: NavRevealRequest;
  revealNavEntry?: ReturnType<typeof mock>;
  clearReveal?: ReturnType<typeof mock>;
}): ShellNavigation {
  return {
    mobileNavOpen: reveal !== undefined,
    reveal,
    revealNavEntry: revealNavEntry as unknown as ShellNavigation["revealNavEntry"],
    clearReveal: clearReveal as unknown as ShellNavigation["clearReveal"],
  };
}

function tree({
  shell,
  anchor = "nav:route:incident.list",
  showNonce,
  onStatus,
}: {
  shell: ShellNavigation;
  anchor?: string;
  showNonce: number;
  onStatus?: (props: { status: "found" | "missing"; nonce: number }) => void;
}) {
  return (
    <MemoryRouter>
      <ShellNavigationContext.Provider value={shell}>
        <TourHighlight anchor={anchor} showNonce={showNonce} onStatus={onStatus} />
      </ShellNavigationContext.Provider>
    </MemoryRouter>
  );
}

describe("TourHighlight reveal (Show me where on a narrow screen)", () => {
  beforeEach(() => {
    lowPower = false;
    for (const el of document.querySelectorAll("[data-tour]")) el.remove();
  });

  it("asks the shell to reveal a hidden nav entry, once, then rings it when it appears", async () => {
    const revealNavEntry = mock();
    const onStatus = mock();
    const shell = shellNav({ revealNavEntry });
    await act(async () => {
      render(tree({ shell, showNonce: 1, onStatus }));
    });
    expect(revealNavEntry).toHaveBeenCalledTimes(1);
    expect(revealNavEntry).toHaveBeenCalledWith({ anchor: "nav:route:incident.list" });
    expect(ring()).toBeNull();
    // The drawer rendered the entry.
    await act(async () => {
      addAnchor({ anchor: "nav:route:incident.list" });
      await Promise.resolve();
    });
    expect(ring()).not.toBeNull();
    expect(onStatus).toHaveBeenCalledWith({ status: "found", nonce: 1 });
    expect(revealNavEntry).toHaveBeenCalledTimes(1);
  });

  it("does not open anything for a passive look (a step merely became active)", async () => {
    const revealNavEntry = mock();
    await act(async () => {
      render(tree({ shell: shellNav({ revealNavEntry }), showNonce: 0 }));
    });
    expect(revealNavEntry).not.toHaveBeenCalled();
  });

  it("does not reveal what is already visible", async () => {
    addAnchor({ anchor: "nav:route:incident.list" });
    const revealNavEntry = mock();
    await act(async () => {
      render(tree({ shell: shellNav({ revealNavEntry }), showNonce: 1 }));
    });
    expect(revealNavEntry).not.toHaveBeenCalled();
    expect(ring()).not.toBeNull();
  });

  it("reports missing (and hands the sidebar back) when the entry never appears", async () => {
    const onStatus = mock();
    const clearReveal = mock();
    const shell = shellNav({ clearReveal });
    await act(async () => {
      render(tree({ shell, showNonce: 1, onStatus }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2100));
    });
    expect(onStatus).toHaveBeenCalledWith({ status: "missing", nonce: 1 });
    expect(clearReveal).toHaveBeenCalled();
    expect(ring()).toBeNull();
  });

  it("reports missing for a page anchor that is not on this page", async () => {
    const onStatus = mock();
    await act(async () => {
      render(tree({ shell: shellNav({}), anchor: "incident.create", showNonce: 1, onStatus }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2100));
    });
    expect(onStatus).toHaveBeenCalledWith({ status: "missing", nonce: 1 });
  });

  it("drops the ring when the shell ends the reveal (the drawer was closed)", async () => {
    addAnchor({ anchor: "nav:route:incident.list" });
    const open = shellNav({ reveal: { anchor: "nav:route:incident.list", nonce: 1 } });
    let view: ReturnType<typeof render>;
    await act(async () => {
      view = render(tree({ shell: open, showNonce: 1 }));
    });
    expect(ring()).not.toBeNull();
    // The press that revealed it marked the reveal active; closing ends it.
    await act(async () => {
      view.rerender(tree({ shell: shellNav({}), showNonce: 1 }));
    });
    expect(ring()).toBeNull();
  });

  it("ends the highlight and the reveal when the ringed element is pressed", async () => {
    const element = addAnchor({ anchor: "nav:route:incident.list" });
    const clearReveal = mock();
    await act(async () => {
      render(tree({ shell: shellNav({ clearReveal }), showNonce: 1 }));
    });
    expect(ring()).not.toBeNull();
    await act(async () => {
      fireEvent.click(element);
    });
    expect(ring()).toBeNull();
    expect(clearReveal).toHaveBeenCalled();
  });

  it("does so too when the element was rendered again since", async () => {
    const element = addAnchor({ anchor: "nav:route:incident.list" });
    await act(async () => {
      render(tree({ shell: shellNav({}), showNonce: 1 }));
    });
    expect(ring()).not.toBeNull();
    element.remove();
    const again = addAnchor({ anchor: "nav:route:incident.list" });
    const label = document.createElement("span");
    again.append(label);
    await act(async () => {
      fireEvent.click(label);
    });
    expect(ring()).toBeNull();
  });
});
