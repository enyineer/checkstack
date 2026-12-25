import "@checkstack/test-dom-setup";
import { describe, expect, it, mock, jest } from "bun:test";
import { act, fireEvent, render } from "@testing-library/react";
import { scrollEdges, scrollLeftToReveal, Tabs, wheelToStripScroll } from "./Tabs";

const items = [
  { id: "one", label: "One", icon: <svg data-testid="icon-one" /> },
  { id: "two", label: "Two" },
];

describe("tab strip overflow", () => {
  it("reports which ends hide tabs", () => {
    expect(scrollEdges({ scrollLeft: 0, scrollWidth: 300, clientWidth: 300 })).toEqual({ start: false, end: false });
    expect(scrollEdges({ scrollLeft: 0, scrollWidth: 600, clientWidth: 300 })).toEqual({ start: false, end: true });
    expect(scrollEdges({ scrollLeft: 150, scrollWidth: 600, clientWidth: 300 })).toEqual({ start: true, end: true });
    expect(scrollEdges({ scrollLeft: 300, scrollWidth: 600, clientWidth: 300 })).toEqual({ start: true, end: false });
  });

  it("turns a vertical wheel into a sideways scroll only while the strip can move", () => {
    const both = { start: true, end: true };
    expect(wheelToStripScroll({ deltaX: 0, deltaY: 40, edges: both })).toBe(40);
    expect(wheelToStripScroll({ deltaX: 0, deltaY: -40, edges: both })).toBe(-40);
    // At the end the page scrolls instead.
    expect(wheelToStripScroll({ deltaX: 0, deltaY: 40, edges: { start: true, end: false } })).toBeUndefined();
    // A trackpad's sideways swipe is left to the browser.
    expect(wheelToStripScroll({ deltaX: 30, deltaY: 5, edges: both })).toBeUndefined();
  });
});

describe("Tabs", () => {
  it("changes the tab on click", () => {
    const onValueChange = mock();
    const { getByRole } = render(
      <Tabs items={items} value="one" onValueChange={onValueChange} />,
    );
    fireEvent.click(getByRole("tab", { name: "Two" }));
    expect(onValueChange).toHaveBeenCalledWith("two");
  });

  it("prevents mouse-down focus so no highlight can flash before the click commits", () => {
    const { getByRole } = render(
      <Tabs items={items} value="one" onValueChange={() => {}} />,
    );
    // fireEvent returns false when a handler called preventDefault - the
    // Safari fix: pressing (without releasing) must not focus the button.
    expect(fireEvent.mouseDown(getByRole("tab", { name: "Two" }))).toBe(false);
  });

  it("flashes the activated tab on click, then clears the flash", () => {
    // Drive the flash timer with fake timers instead of waiting on the real
    // 250ms setTimeout. A real-timer `waitFor` flaked under the parallel suite:
    // scheduler starvation could push the clear callback past the poll window.
    // Advancing fake time is deterministic and asserts the exact same behavior.
    jest.useFakeTimers();
    try {
      const { getByRole } = render(
        <Tabs items={items} value="one" onValueChange={() => {}} />,
      );
      const tab = getByRole("tab", { name: "Two" });
      expect(tab.className).not.toContain("ring-2 ring-inset ring-ring/40");
      fireEvent.click(tab);
      expect(tab.className).toContain("ring-2 ring-inset ring-ring/40");
      // Past the flash window (the component clears at 250ms); wrap the timer
      // flush in act() so the resulting state update is applied.
      act(() => {
        jest.advanceTimersByTime(300);
      });
      expect(tab.className).not.toContain("ring-2 ring-inset ring-ring/40");
    } finally {
      jest.useRealTimers();
    }
  });

  it("only transitions transform on the icon so its color never lags the label", () => {
    const { getByTestId } = render(
      <Tabs items={items} value="one" onValueChange={() => {}} />,
    );
    const iconWrapper = getByTestId("icon-one").parentElement;
    // Regression guard for the Safari icon-lag fix: `transition-all` on this
    // span would re-transition the color inherited from the (already
    // transitioning) button.
    expect(iconWrapper?.className).toContain("transition-transform");
    expect(iconWrapper?.className).not.toContain("transition-all");
  });

  it("selects tabs with arrow keys", () => {
    const onValueChange = mock();
    const { getByRole } = render(
      <Tabs items={items} value="one" onValueChange={onValueChange} />,
    );
    fireEvent.keyDown(getByRole("tab", { name: "One" }), {
      key: "ArrowRight",
    });
    expect(onValueChange).toHaveBeenCalledWith("two");
  });

  describe("href tabs", () => {
    const linkItems = [
      { id: "one", label: "One", href: "/x/one" },
      { id: "two", label: "Two", href: "/x/two" },
    ];

    it("renders a link with tab semantics", () => {
      const { getByRole } = render(
        <Tabs items={linkItems} value="one" onValueChange={() => {}} />,
      );
      const tab = getByRole("tab", { name: "Two" });
      expect(tab.tagName).toBe("A");
      expect(tab.getAttribute("href")).toBe("/x/two");
      expect(tab.getAttribute("aria-selected")).toBe("false");
    });

    it("routes a plain click through onValueChange and suppresses navigation", () => {
      const onValueChange = mock();
      const { getByRole } = render(
        <Tabs items={linkItems} value="one" onValueChange={onValueChange} />,
      );
      const notPrevented = fireEvent.click(getByRole("tab", { name: "Two" }));
      expect(onValueChange).toHaveBeenCalledWith("two");
      expect(notPrevented).toBe(false);
    });

    it("leaves modified clicks to the browser", () => {
      const onValueChange = mock();
      const { getByRole } = render(
        <Tabs items={linkItems} value="one" onValueChange={onValueChange} />,
      );
      const notPrevented = fireEvent.click(getByRole("tab", { name: "Two" }), {
        ctrlKey: true,
      });
      expect(onValueChange).not.toHaveBeenCalled();
      expect(notPrevented).toBe(true);
    });
  });
});

describe("Tabs on a narrow screen (UX critic M14)", () => {
  it("is one horizontal, scrollable strip, never a stacked list", () => {
    const { getByRole } = render(
      <Tabs items={items} value="one" onValueChange={() => {}} />,
    );
    const list = getByRole("tablist");
    expect(list.className).toContain("overflow-x-auto");
    expect(list.className).not.toContain("flex-col");
    expect(getByRole("tab", { name: "Two" }).className).toContain("shrink-0");
  });

  it("scrolls just enough to reveal the active tab", () => {
    // In view: no move.
    expect(scrollLeftToReveal({ scrollLeft: 0, viewWidth: 300, itemStart: 100, itemWidth: 50 })).toBe(0);
    // Off to the right: align its end with the view's end.
    expect(scrollLeftToReveal({ scrollLeft: 0, viewWidth: 300, itemStart: 400, itemWidth: 80 })).toBe(180);
    // Off to the left: align its start.
    expect(scrollLeftToReveal({ scrollLeft: 200, viewWidth: 300, itemStart: 120, itemWidth: 40 })).toBe(120);
  });

  it("keeps padding between a revealed tab and the strip edge (never clipped at the chevron)", () => {
    // Tab ends exactly at the view edge: still moved so 8px of air remain.
    expect(
      scrollLeftToReveal({ scrollLeft: 0, viewWidth: 300, itemStart: 220, itemWidth: 80, padding: 8 }),
    ).toBe(8);
    // Already comfortably inside: no move.
    expect(
      scrollLeftToReveal({ scrollLeft: 0, viewWidth: 300, itemStart: 100, itemWidth: 50, padding: 8 }),
    ).toBe(0);
    // Left side: padding, but never a negative scroll.
    expect(
      scrollLeftToReveal({ scrollLeft: 50, viewWidth: 300, itemStart: 4, itemWidth: 40, padding: 8 }),
    ).toBe(0);
  });
});

describe("Tabs whose content grows later", () => {
  it("shows the scroll arrow when a count makes the strip overflow", () => {
    // The strip keeps its own size while its content grows, so a resize observer
    // on the strip alone never fires. Layout is faked: the
    // content is as wide as its text.
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth");
    const client = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
      configurable: true,
      get(this: HTMLElement) {
        return (this.textContent ?? "").length * 10;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 80 });
    try {
      const tabs = (total?: number) => (
        <Tabs
          items={[{ id: "a", label: "Runs", count: total === undefined ? undefined : { total } }, { id: "b", label: "Info" }]}
          value="a"
          onValueChange={() => {}}
        />
      );
      const { queryByLabelText, rerender } = render(tabs());
      expect(queryByLabelText("Scroll tabs right")).toBeNull();
      rerender(tabs(12_800));
      expect(queryByLabelText("Scroll tabs right")).not.toBeNull();
    } finally {
      if (width) Object.defineProperty(HTMLElement.prototype, "scrollWidth", width);
      else Reflect.deleteProperty(HTMLElement.prototype, "scrollWidth");
      if (client) Object.defineProperty(HTMLElement.prototype, "clientWidth", client);
      else Reflect.deleteProperty(HTMLElement.prototype, "clientWidth");
    }
  });
});

describe("Tabs that count problems", () => {
  it("names the problems of a total in the tab's text and in its name", () => {
    // Regression: "3/31" told nobody what the two numbers were.
    const { getByRole } = render(
      <Tabs
        items={[{ id: "checks", label: "Checks", count: { problems: 3, total: 31 } }]}
        value="checks"
        onValueChange={() => {}}
      />,
    );
    const tab = getByRole("tab", { name: "Checks 3 failing of 31" });
    expect(tab.textContent).toBe("Checks3 failing");
  });

  it("says what it counts instead of showing one number over another", () => {
    const { getByRole } = render(
      <Tabs
        items={[
          { id: "logs", label: "Logs", count: { problems: 54, problemWord: "errors" } },
          { id: "metrics", label: "Metrics", count: { total: 128, totalNoun: "metrics" } },
        ]}
        value="logs"
        onValueChange={() => {}}
      />,
    );
    const logs = getByRole("tab", { name: /Logs/ });
    expect(logs.textContent).toContain("54 errors");
    expect(logs.textContent).not.toContain("/");
    expect(getByRole("tab", { name: /Metrics/ }).textContent).toContain("128");
  });
});
