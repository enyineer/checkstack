import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { ActionCard } from "@checkstack/ui";
import {
  ItemPanelLayout,
  ItemPanelPortal,
  ItemPanelProvider,
  SELECTED_ROW_CLASS,
  useItemPanelItem,
} from "./ItemPanel";
import { PANEL_KEY_STEP, PANEL_WIDTH_STORAGE_KEY } from "./item-panel.logic";

/** A row like the editor's: an ActionCard plus its body in the panel. */
const Row: React.FC<{
  id: string;
  title: string;
  via?: string;
  children?: React.ReactNode;
}> = ({ id, title, via, children }) => {
  const panel = useItemPanelItem({ itemId: `action:${id}`, rowId: id });
  return (
    <>
      <ActionCard
        id={id}
        title={title}
        onOpenSheet={panel.open}
        className={panel.selected ? SELECTED_ROW_CLASS : undefined}
      />
      <ItemPanelPortal item={panel} title={title} description="Action" via={via}>
        <p>{`${title} body`}</p>
        {children}
      </ItemPanelPortal>
    </>
  );
};

const Editor: React.FC = () => (
  <ItemPanelProvider>
    <ItemPanelLayout>
      <Row id="choose" title="Choose">
        <Row id="notify" title="Notify user" via="Branch 2" />
      </Row>
      <Row id="delay" title="Delay" />
    </ItemPanelLayout>
  </ItemPanelProvider>
);

/** Flush the panel's deferred effects (portals mount after the frame ref). */
async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const rowButton = (container: HTMLElement, id: string) =>
  container.querySelector(`[data-action-id="${id}"] button`) as HTMLButtonElement;

const panel = () => document.querySelector('[data-testid="item-panel"]');
const visibleFrame = () =>
  document.querySelector('[data-panel-depth]:not([hidden])') as HTMLElement | null;

describe("ItemPanel", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => cleanup());

  it("opens a row's editor in the panel and highlights the row", async () => {
    const { container } = render(<Editor />);
    expect(panel()).toBeNull();

    act(() => rowButton(container, "delay").click());
    await flush();

    expect(panel()).not.toBeNull();
    expect(visibleFrame()?.textContent).toContain("Delay body");
    expect(panel()?.querySelector("h2")?.textContent).toBe("Delay");
    const card = container.querySelector('[data-action-id="delay"]')!;
    expect(card.className).toContain("ring-primary");
    // The automation stays rendered next to the panel.
    expect(rowButton(container, "choose")).not.toBeNull();
  });

  it("drills into a nested step with a breadcrumb and goes back", async () => {
    const { container } = render(<Editor />);
    act(() => rowButton(container, "choose").click());
    await flush();

    const child = visibleFrame()!.querySelector(
      '[data-action-id="notify"] button',
    ) as HTMLButtonElement;
    act(() => child.click());
    await flush();

    expect(visibleFrame()?.textContent).toContain("Notify user body");
    expect(visibleFrame()?.textContent).not.toContain("Choose body");
    const crumb = panel()!.querySelector('nav[aria-label="Breadcrumb"]')!;
    expect(crumb.textContent).toContain("Choose");
    expect(crumb.textContent).toContain("Branch 2");
    expect(crumb.textContent).toContain("Notify user");

    act(() => (panel()!.querySelector('[aria-label="Back"]') as HTMLButtonElement).click());
    await flush();
    expect(visibleFrame()?.textContent).toContain("Choose body");
  });

  it("closes with Escape and returns focus to the row", async () => {
    const { container } = render(<Editor />);
    act(() => rowButton(container, "delay").click());
    await flush();

    act(() => {
      fireEvent.keyDown(visibleFrame()!, { key: "Escape" });
    });
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    });

    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(rowButton(container, "delay"));
  });

  it("closes from the close button", async () => {
    const { container } = render(<Editor />);
    act(() => rowButton(container, "delay").click());
    await flush();
    act(() =>
      (panel()!.querySelector('[aria-label="Close editor"]') as HTMLButtonElement).click(),
    );
    await flush();
    expect(panel()).toBeNull();
  });

  it("resizes from the keyboard and remembers the width", async () => {
    const { container } = render(<Editor />);
    act(() => rowButton(container, "delay").click());
    await flush();

    expect(panel()!.getAttribute("data-presentation")).toBe("docked");
    const handle = panel()!.querySelector('[role="separator"]') as HTMLElement;
    const before = Number(handle.getAttribute("aria-valuenow"));
    act(() => {
      fireEvent.keyDown(handle, { key: "ArrowLeft" });
    });
    expect(Number(handle.getAttribute("aria-valuenow"))).toBe(before + PANEL_KEY_STEP);
    expect(localStorage.getItem(PANEL_WIDTH_STORAGE_KEY)).toBe(
      String(before + PANEL_KEY_STEP),
    );
  });

  it("drops the editor when its row is removed", async () => {
    const Removable: React.FC = () => {
      const [show, setShow] = React.useState(true);
      return (
        <ItemPanelProvider>
          <ItemPanelLayout>
            {show && <Row id="gone" title="Gone" />}
            <button type="button" onClick={() => setShow(false)}>
              remove
            </button>
          </ItemPanelLayout>
        </ItemPanelProvider>
      );
    };
    const { container, getByText } = render(<Removable />);
    act(() => rowButton(container, "gone").click());
    await flush();
    expect(panel()).not.toBeNull();
    act(() => getByText("remove").click());
    await flush();
    expect(panel()).toBeNull();
  });

  it("shows a bottom sheet with a snapping handle on small screens", async () => {
    const original = globalThis.matchMedia;
    globalThis.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof globalThis.matchMedia;
    try {
      const { container } = render(<Editor />);
      act(() => rowButton(container, "delay").click());
      await flush();
      expect(panel()!.getAttribute("data-presentation")).toBe("sheet");
      expect(visibleFrame()?.textContent).toContain("Delay body");
      const handle = panel()!.querySelector('[role="slider"]') as HTMLElement;
      const before = Number(handle.getAttribute("aria-valuenow"));
      act(() => {
        fireEvent.keyDown(handle, { key: "ArrowUp" });
      });
      expect(Number(handle.getAttribute("aria-valuenow"))).toBe(before + 1);
    } finally {
      globalThis.matchMedia = original;
    }
  });

  it("keeps the editor's local state when the window crosses the lg breakpoint", async () => {
    const original = globalThis.matchMedia;
    let matches = true;
    const listeners = new Set<(event: { matches: boolean }) => void>();
    globalThis.matchMedia = ((query: string) => ({
      get matches() {
        return matches;
      },
      media: query,
      addEventListener: (_: string, listener: (event: { matches: boolean }) => void) =>
        listeners.add(listener),
      removeEventListener: (_: string, listener: (event: { matches: boolean }) => void) =>
        listeners.delete(listener),
    })) as unknown as typeof globalThis.matchMedia;
    const setDocked = (next: boolean) =>
      act(() => {
        matches = next;
        for (const listener of listeners) listener({ matches: next });
      });

    const Counter: React.FC = () => {
      const [count, setCount] = React.useState(0);
      return (
        <button type="button" onClick={() => setCount((c) => c + 1)}>
          {`count ${count}`}
        </button>
      );
    };
    const CounterRow: React.FC = () => {
      const item = useItemPanelItem({ itemId: "action:counter", rowId: "counter" });
      return (
        <>
          <ActionCard id="counter" title="Counter" onOpenSheet={item.open} />
          <ItemPanelPortal item={item} title="Counter">
            <Counter />
          </ItemPanelPortal>
        </>
      );
    };

    try {
      const { container, getByText } = render(
        <ItemPanelProvider>
          <ItemPanelLayout>
            <CounterRow />
          </ItemPanelLayout>
        </ItemPanelProvider>,
      );
      act(() => rowButton(container, "counter").click());
      await flush();
      expect(panel()!.getAttribute("data-presentation")).toBe("docked");
      const frame = visibleFrame();
      act(() => getByText("count 0").click());
      act(() => getByText("count 1").click());

      setDocked(false);
      await flush();
      expect(panel()!.getAttribute("data-presentation")).toBe("sheet");
      expect(getByText("count 2")).toBeTruthy();
      // Same portal target element, not a new frame.
      expect(visibleFrame()).toBe(frame);

      setDocked(true);
      await flush();
      expect(panel()!.getAttribute("data-presentation")).toBe("docked");
      expect(getByText("count 2")).toBeTruthy();
      expect(visibleFrame()).toBe(frame);
    } finally {
      globalThis.matchMedia = original;
    }
  });
});
