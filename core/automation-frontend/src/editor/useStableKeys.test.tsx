import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import React from "react";
import { act, cleanup, render } from "@testing-library/react";
import { ActionCard } from "@checkstack/ui";
import {
  ItemPanelLayout,
  ItemPanelPortal,
  ItemPanelProvider,
  useItemPanelItem,
} from "./ItemPanel";
import { useStableKeys } from "./useStableKeys";

interface Item {
  name: string;
}

const Row: React.FC<{ stableKey: string; item: Item }> = ({ stableKey, item }) => {
  const panel = useItemPanelItem({ itemId: `row:${stableKey}`, rowId: stableKey });
  return (
    <>
      <ActionCard id={stableKey} title={item.name} onOpenSheet={panel.open} />
      <ItemPanelPortal item={panel} title={item.name}>
        <p>{`editing ${item.name}`}</p>
      </ItemPanelPortal>
    </>
  );
};

/** A list keyed like the editor's, with delete, reorder and one-step undo. */
const List: React.FC<{ initial: Item[] }> = ({ initial }) => {
  const [items, setItems] = React.useState(initial);
  const [past, setPast] = React.useState<Item[][]>([]);
  const { keys } = useStableKeys({ items, prefix: "row" });
  const change = (next: Item[]) => {
    setPast((p) => [...p, items]);
    setItems(next);
  };
  return (
    <ItemPanelProvider>
      <ItemPanelLayout>
        {items.map((item, index) => (
          <Row key={keys[index]} stableKey={keys[index]!} item={item} />
        ))}
        <button type="button" onClick={() => change(items.slice(1))}>
          delete first
        </button>
        <button type="button" onClick={() => change(items.toReversed())}>
          reverse
        </button>
        <button type="button" onClick={() => change([...items, { name: "new" }])}>
          add
        </button>
        <button
          type="button"
          onClick={() => {
            const previous = past.at(-1);
            if (!previous) return;
            setPast((p) => p.slice(0, -1));
            setItems(previous);
          }}
        >
          undo
        </button>
      </ItemPanelLayout>
    </ItemPanelProvider>
  );
};

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const openBody = () =>
  document.querySelector("[data-panel-depth]:not([hidden])")?.textContent ?? null;

async function openRow(container: HTMLElement, title: string): Promise<void> {
  const button = [...container.querySelectorAll("[data-action-id] button")].find(
    (candidate) => candidate.textContent?.includes(title),
  ) as HTMLButtonElement;
  act(() => button.click());
  await flush();
}

async function press(getByText: (text: string) => HTMLElement, label: string) {
  act(() => getByText(label).click());
  await flush();
}

describe("open editor follows its item, not its index", () => {
  afterEach(() => cleanup());

  const initial = [{ name: "alpha" }, { name: "beta" }, { name: "gamma" }];

  it("survives deleting a row above it", async () => {
    const { container, getByText } = render(<List initial={initial} />);
    await openRow(container, "beta");
    expect(openBody()).toBe("editing beta");
    await press(getByText, "delete first");
    expect(openBody()).toBe("editing beta");
  });

  it("survives a reorder", async () => {
    const { container, getByText } = render(<List initial={initial} />);
    await openRow(container, "alpha");
    await press(getByText, "reverse");
    expect(openBody()).toBe("editing alpha");
  });

  it("stays on the item through undo, and closes when undo removes it", async () => {
    const { container, getByText } = render(<List initial={initial} />);
    await openRow(container, "gamma");
    await press(getByText, "delete first");
    await press(getByText, "undo");
    expect(openBody()).toBe("editing gamma");

    await press(getByText, "add");
    await openRow(container, "new");
    expect(openBody()).toBe("editing new");
    await press(getByText, "undo");
    expect(openBody()).toBeNull();
    expect(document.querySelector('[data-testid="item-panel"]')).toBeNull();
  });
});
