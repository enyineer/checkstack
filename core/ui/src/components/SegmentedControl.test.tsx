import "@checkstack/test-dom-setup";
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { SegmentedControl, segmentedFits } from "./SegmentedControl";

const options = [
  { value: "starred", label: "Starred" },
  { value: "teams", label: "My teams" },
  { value: "all", label: "All" },
] as const;

describe("SegmentedControl", () => {
  it("is a named radio group with the current one checked", () => {
    const { getByRole } = render(
      <SegmentedControl
        ariaLabel="Scope"
        options={options}
        value="teams"
        onValueChange={() => {}}
      />,
    );
    expect(getByRole("radiogroup", { name: "Scope" })).toBeTruthy();
    expect(
      getByRole("radio", { name: "My teams" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      getByRole("radio", { name: "All" }).getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("never squeezes a segment below its words, so it can tell that it does not fit", () => {
    const { getAllByRole } = render(
      <SegmentedControl ariaLabel="Scope" options={options} value="all" onValueChange={() => {}} />,
    );
    for (const segment of getAllByRole("radio")) expect(segment.className).toContain("shrink-0");
  });

  it("is one tab stop and arrow keys move and select", () => {
    const onValueChange = mock(() => {});
    const { getByRole } = render(
      <SegmentedControl
        ariaLabel="Scope"
        options={options}
        value="teams"
        onValueChange={onValueChange}
      />,
    );
    expect(getByRole("radio", { name: "My teams" }).tabIndex).toBe(0);
    expect(getByRole("radio", { name: "All" }).tabIndex).toBe(-1);
    const teams = getByRole("radio", { name: "My teams" });
    teams.focus();
    fireEvent.keyDown(teams, { key: "ArrowRight" });
    expect(onValueChange).toHaveBeenCalledWith("all");
  });

  it("an option's ariaLabel is its accessible name", () => {
    const { getByRole } = render(
      <SegmentedControl
        ariaLabel="Filter"
        options={[
          { value: "a", label: "Down 1", ariaLabel: "Show only down systems" },
          { value: "b", label: "All" },
        ]}
        value="b"
        onValueChange={() => {}}
      />,
    );
    expect(getByRole("radio", { name: "Show only down systems" }).textContent).toBe("Down 1");
  });

  it("reports a new choice but not a click on the current one", () => {
    const onValueChange = mock(() => {});
    const { getByRole } = render(
      <SegmentedControl
        ariaLabel="Scope"
        options={options}
        value="teams"
        onValueChange={onValueChange}
      />,
    );
    fireEvent.click(getByRole("radio", { name: "My teams" }));
    expect(onValueChange).not.toHaveBeenCalled();
    fireEvent.click(getByRole("radio", { name: "All" }));
    expect(onValueChange).toHaveBeenCalledWith("all");
  });
});

describe("segmentedFits", () => {
  it("fits while the content is no wider than the container", () => {
    expect(segmentedFits({ contentWidth: 300, containerWidth: 300 })).toBe(true);
    expect(segmentedFits({ contentWidth: 301, containerWidth: 300 })).toBe(false);
  });

  it("needs the hysteresis to spare before returning to segments", () => {
    const base = { contentWidth: 300, hysteresis: 4, wasFitting: false };
    expect(segmentedFits({ ...base, containerWidth: 300 })).toBe(false);
    expect(segmentedFits({ ...base, containerWidth: 303 })).toBe(false);
    expect(segmentedFits({ ...base, containerWidth: 304 })).toBe(true);
    // A control that already fits is not held to the margin.
    expect(
      segmentedFits({ contentWidth: 300, containerWidth: 300, hysteresis: 4, wasFitting: true }),
    ).toBe(true);
  });
});

describe("SegmentedControl overflow", () => {
  const observers: Array<() => void> = [];
  const original = {
    ResizeObserver: globalThis.ResizeObserver,
    scrollWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth"),
    clientWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth"),
  };
  /** Widths by element role: the group/root is the container, the copy the content. */
  let widths = { content: 0, container: 0 };

  beforeEach(() => {
    observers.length = 0;
    widths = { content: 0, container: 0 };
    globalThis.ResizeObserver = class {
      constructor(callback: () => void) {
        observers.push(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    // The container is the element carrying the group role, or the wrapper
    // around the dropdown; the measuring copy is the inert one.
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get: () => widths.container,
    });
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
      configurable: true,
      get: () => widths.content,
    });
  });

  afterEach(() => {
    cleanup();
    globalThis.ResizeObserver = original.ResizeObserver;
    for (const key of ["scrollWidth", "clientWidth"] as const) {
      const descriptor = original[key];
      if (descriptor) Object.defineProperty(HTMLElement.prototype, key, descriptor);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[key];
    }
  });

  const renderControl = (props: { onValueChange?: (value: string) => void } = {}) =>
    render(
      <SegmentedControl
        ariaLabel="Scope"
        options={[
          { value: "starred", label: "Starred" },
          { value: "teams", label: "My teams", disabled: true, title: "No teams" },
          { value: "all", label: "All" },
        ]}
        value="all"
        onValueChange={props.onValueChange ?? (() => {})}
      />,
    );

  const resize = (next: { content: number; container: number }) => {
    widths = next;
    act(() => {
      for (const callback of observers) callback();
    });
  };

  it("renders segments by default and when everything fits", () => {
    widths = { content: 200, container: 300 };
    const { getByRole, queryByRole } = renderControl();
    expect(getByRole("radiogroup", { name: "Scope" })).toBeTruthy();
    expect(queryByRole("combobox")).toBeNull();
  });

  it("falls back to a dropdown with the same accessible name when the segments are wider", () => {
    widths = { content: 400, container: 280 };
    const { getByRole, queryByRole } = renderControl();
    expect(queryByRole("radiogroup")).toBeNull();
    const trigger = getByRole("combobox", { name: "Scope" });
    expect(trigger.textContent).toContain("All");
  });

  it("switches both ways as the container resizes", () => {
    widths = { content: 200, container: 300 };
    const { getByRole, queryByRole } = renderControl();
    resize({ content: 200, container: 150 });
    expect(queryByRole("radiogroup")).toBeNull();
    expect(getByRole("combobox", { name: "Scope" })).toBeTruthy();
    // Back inside the hysteresis band: stays a dropdown.
    resize({ content: 200, container: 202 });
    expect(queryByRole("radiogroup")).toBeNull();
    resize({ content: 200, container: 300 });
    expect(getByRole("radiogroup", { name: "Scope" })).toBeTruthy();
  });

  it("wraps a deselectable filter, which has no dropdown, and returns to one row", () => {
    const { getByRole, getAllByRole, queryByRole } = render(
      <SegmentedControl
        ariaLabel="Filter"
        mode="optional"
        options={options}
        value={null}
        onValueChange={() => {}}
      />,
    );
    const isWrapped = () => getByRole("group", { name: "Filter" }).className.includes("flex-wrap");
    expect(isWrapped()).toBe(false);
    resize({ content: 300, container: 200 });
    expect(isWrapped()).toBe(true);
    expect(queryByRole("combobox")).toBeNull();
    expect(getAllByRole("button")).toHaveLength(3);
    resize({ content: 300, container: 400 });
    expect(isWrapped()).toBe(false);
  });

  it("reports the picked option and keeps disabled options disabled in the dropdown", () => {
    widths = { content: 400, container: 280 };
    const onValueChange = mock(() => {});
    const { getByRole, getAllByRole } = renderControl({ onValueChange });
    fireEvent.keyDown(getByRole("combobox", { name: "Scope" }), { key: "Enter" });
    const items = getAllByRole("option");
    const teams = items.find((item) => item.textContent === "My teams");
    expect(teams?.getAttribute("aria-disabled")).toBe("true");
    const starred = items.find((item) => item.textContent === "Starred");
    expect(starred).toBeTruthy();
    fireEvent.pointerUp(starred as Element);
    fireEvent.click(starred as Element);
    expect(onValueChange).toHaveBeenCalledWith("starred");
  });

  it("keeps segments when the environment has no ResizeObserver", () => {
    // @ts-expect-error simulating an environment without ResizeObserver
    delete globalThis.ResizeObserver;
    widths = { content: 0, container: 0 };
    const { getByRole } = renderControl();
    expect(getByRole("radiogroup", { name: "Scope" })).toBeTruthy();
  });
});
