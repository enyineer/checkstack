import { describe, expect, it } from "bun:test";
import {
  getShellScrollElement,
  getShellScrollMetrics,
  getShellStickyTopInset,
  isScrollableOverflow,
  isShellAtBottom,
  isShellPageScroll,
  SHELL_SCROLL_ATTR,
  SHELL_TOPBAR_ATTR,
  scrollShellTo,
  subscribeShellScroll,
  type ShellScrollDocument,
} from "./shell-scroll";

interface FakeElement {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  overflowY?: string;
  top?: number;
  bottom?: number;
  scrollTo?: (options: { top: number }) => void;
}

function fakeDocument({
  main,
  bar,
}: {
  main?: FakeElement;
  bar?: FakeElement;
}): { doc: ShellScrollDocument; documentElement: FakeElement; main?: FakeElement } {
  const documentElement: FakeElement = {
    scrollTop: 0,
    scrollHeight: 3000,
    clientHeight: 800,
  };
  const asElement = (element: FakeElement | undefined): Element | null =>
    element
      ? (Object.assign(element, {
          getBoundingClientRect: () => ({
            top: element.top ?? 0,
            bottom: element.bottom ?? 0,
          }),
        }) as unknown as Element)
      : null;
  const doc: ShellScrollDocument = {
    querySelector: (selector) => {
      if (selector === `[${SHELL_SCROLL_ATTR}]`) return asElement(main);
      if (selector === `[${SHELL_TOPBAR_ATTR}]`) return asElement(bar);
      return null;
    },
    scrollingElement: documentElement as unknown as Element,
    documentElement: documentElement as unknown as Element,
    defaultView: {
      getComputedStyle: (element) => ({
        overflowY: (element as unknown as FakeElement).overflowY ?? "visible",
      }),
    },
  };
  return { doc, documentElement, ...(main ? { main } : {}) };
}

describe("isScrollableOverflow", () => {
  it("treats auto, scroll and overlay as scroll containers", () => {
    for (const overflowY of ["auto", "scroll", "overlay"]) {
      expect(isScrollableOverflow({ overflowY })).toBe(true);
    }
    for (const overflowY of ["visible", "hidden", "clip"]) {
      expect(isScrollableOverflow({ overflowY })).toBe(false);
    }
  });
});

describe("getShellScrollElement", () => {
  it("is the document below md, where <main> does not scroll", () => {
    const { doc, documentElement } = fakeDocument({
      main: { scrollTop: 0, scrollHeight: 900, clientHeight: 900, overflowY: "visible" },
    });
    expect(isShellPageScroll({ doc })).toBe(true);
    expect(getShellScrollElement({ doc })).toBe(documentElement as unknown as HTMLElement);
  });

  it("is <main> from md up, where it scrolls", () => {
    const main: FakeElement = {
      scrollTop: 10,
      scrollHeight: 2000,
      clientHeight: 700,
      overflowY: "auto",
    };
    const { doc } = fakeDocument({ main });
    expect(isShellPageScroll({ doc })).toBe(false);
    expect(getShellScrollElement({ doc })).toBe(main as unknown as HTMLElement);
  });

  it("falls back to the document when no shell is mounted", () => {
    const { doc, documentElement } = fakeDocument({});
    expect(isShellPageScroll({ doc })).toBe(true);
    expect(getShellScrollElement({ doc })).toBe(documentElement as unknown as HTMLElement);
  });
});

describe("getShellScrollMetrics", () => {
  it("measures <main> against its own top on desktop", () => {
    const main: FakeElement = {
      scrollTop: 40,
      scrollHeight: 2000,
      clientHeight: 700,
      overflowY: "auto",
      top: 56,
    };
    const { doc } = fakeDocument({ main });
    expect(getShellScrollMetrics({ doc })).toEqual({
      scrollTop: 40,
      scrollHeight: 2000,
      clientHeight: 700,
      viewportTop: 56,
    });
  });

  it("measures the document from the viewport top on mobile", () => {
    const { doc, documentElement } = fakeDocument({
      main: { scrollTop: 0, scrollHeight: 1, clientHeight: 1, overflowY: "visible" },
    });
    documentElement.scrollTop = 120;
    const metrics = getShellScrollMetrics({ doc });
    expect(metrics.scrollTop).toBe(120);
    expect(metrics.scrollHeight).toBe(3000);
    expect(metrics.viewportTop).toBe(0);
  });
});

describe("getShellStickyTopInset", () => {
  const main = (overflowY: string): FakeElement => ({
    scrollTop: 0,
    scrollHeight: 1,
    clientHeight: 1,
    overflowY,
  });

  it("is the pinned top bar's bottom edge when the document scrolls", () => {
    const { doc } = fakeDocument({
      main: main("visible"),
      bar: { scrollTop: 0, scrollHeight: 0, clientHeight: 0, bottom: 56 },
    });
    expect(getShellStickyTopInset({ doc })).toBe(56);
  });

  it("is 0 on desktop, where the bar sits above <main>", () => {
    const { doc } = fakeDocument({
      main: main("auto"),
      bar: { scrollTop: 0, scrollHeight: 0, clientHeight: 0, bottom: 56 },
    });
    expect(getShellStickyTopInset({ doc })).toBe(0);
  });

  it("is 0 without a top bar and never negative", () => {
    expect(getShellStickyTopInset({ doc: fakeDocument({ main: main("visible") }).doc })).toBe(0);
    const scrolledAway = fakeDocument({
      main: main("visible"),
      bar: { scrollTop: 0, scrollHeight: 0, clientHeight: 0, bottom: -4 },
    });
    expect(getShellStickyTopInset({ doc: scrolledAway.doc })).toBe(0);
  });
});

describe("isShellAtBottom", () => {
  const base = { scrollHeight: 2000, clientHeight: 800, viewportTop: 0 };
  it("is true at the end of a scrolled page", () => {
    expect(isShellAtBottom({ metrics: { ...base, scrollTop: 1200 } })).toBe(true);
    expect(isShellAtBottom({ metrics: { ...base, scrollTop: 1199 } })).toBe(true);
  });
  it("is false mid-page and for a page that never scrolled", () => {
    expect(isShellAtBottom({ metrics: { ...base, scrollTop: 600 } })).toBe(false);
    expect(
      isShellAtBottom({ metrics: { scrollTop: 0, scrollHeight: 800, clientHeight: 800, viewportTop: 0 } }),
    ).toBe(false);
  });
});

describe("scrollShellTo", () => {
  it("scrolls whichever element scrolls the page", () => {
    const calls: number[] = [];
    const main: FakeElement = {
      scrollTop: 0,
      scrollHeight: 2000,
      clientHeight: 700,
      overflowY: "auto",
      scrollTo: ({ top }) => calls.push(top),
    };
    scrollShellTo({ top: 250, doc: fakeDocument({ main }).doc });
    expect(calls).toEqual([250]);
  });

  it("falls back to scrollTop without scrollTo", () => {
    const { doc, documentElement } = fakeDocument({});
    scrollShellTo({ top: 90, doc });
    expect(documentElement.scrollTop).toBe(90);
  });
});

describe("subscribeShellScroll", () => {
  it("fires for document scrolls and the marked <main>, not other scrollers", () => {
    type Handler = (event: Event) => void;
    let handler: Handler | undefined;
    const fakeDoc = {
      addEventListener: (_type: string, listener: Handler) => {
        handler = listener;
      },
      removeEventListener: () => {
        handler = undefined;
      },
    } as unknown as Document;
    let count = 0;
    const unsubscribe = subscribeShellScroll({ onScroll: () => count++, doc: fakeDoc });
    handler?.({ target: fakeDoc } as unknown as Event);
    expect(count).toBe(1);
    // A code block or table scrolling elsewhere is not the page.
    handler?.({ target: { hasAttribute: () => false } } as unknown as Event);
    expect(count).toBe(1);
    handler?.({ target: { hasAttribute: (name: string) => name === SHELL_SCROLL_ATTR } } as unknown as Event);
    expect(count).toBe(2);
    unsubscribe();
    expect(handler).toBeUndefined();
  });
});
