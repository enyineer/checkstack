import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, renderHook } from "@checkstack/test-utils-frontend";
import { appendPage, useOlderPages, type ListPage } from "./useOlderPages";

afterEach(() => cleanup());

interface Item {
  id: string;
  note?: string;
}
type Page = ListPage<Item, string>;

const page = (ids: string[], nextCursor: string | null): Page => ({
  items: ids.map((id) => ({ id })),
  nextCursor,
});
const getKey = (item: Item) => item.id;

/** The hook over loads that the test answers by hand. */
function setup({ newest = page(["9", "8"], "8") }: { newest?: Page } = {}) {
  const loads: {
    cursor: string;
    answer: (page: Page) => void;
    fail: (error: Error) => void;
  }[] = [];
  const load = (cursor: string) =>
    new Promise<Page>((resolve, reject) =>
      loads.push({ cursor, answer: resolve, fail: reject }),
    );
  const view = renderHook(
    (props: { resetKey: string; newest: Page | undefined; isCurrent: boolean }) =>
      useOlderPages({ ...props, getKey, load }),
    { initialProps: { resetKey: "a", newest, isCurrent: true } },
  );
  const ids = () => view.result.current.items.map((item) => item.id);
  const loadOlder = async (answer: Page) => {
    await act(async () => {
      const done = view.result.current.loadOlder();
      loads.at(-1)?.answer(answer);
      await done;
    });
  };
  return { ...view, loads, ids, loadOlder };
}

describe("appendPage", () => {
  it("keeps the order and skips what is there already", () => {
    expect(
      appendPage({
        items: [{ id: "3" }, { id: "2" }],
        page: [{ id: "2" }, { id: "1" }, { id: "1" }],
        getKey,
      }).map((item) => item.id),
    ).toEqual(["3", "2", "1"]);
  });
});

describe("useOlderPages", () => {
  it("follows the newest page until an older one is loaded", () => {
    const { rerender, ids, result } = setup();
    rerender({ resetKey: "a", newest: page(["10", "9"], "9"), isCurrent: true });
    expect(ids()).toEqual(["10", "9"]);
    expect(result.current.hasNewer).toBe(false);
  });

  it("stands still with older pages, without a gap, and offers what is new", async () => {
    const { rerender, ids, result, loads, loadOlder } = setup();
    await loadOlder(page(["7", "6"], "6"));
    // So many new items that the newest page no longer reaches the older ones.
    rerender({ resetKey: "a", newest: page(["20", "19"], "19"), isCurrent: true });
    expect(ids()).toEqual(["9", "8", "7", "6"]);
    expect(result.current.hasNewer).toBe(true);

    await loadOlder(page(["5"], null));
    expect(loads.map((entry) => entry.cursor)).toEqual(["8", "6"]);
    expect(ids()).toEqual(["9", "8", "7", "6", "5"]);
    expect(result.current.hasOlder).toBe(false);

    act(() => result.current.showNewest());
    expect(ids()).toEqual(["20", "19"]);
    expect(result.current.hasNewer).toBe(false);
    expect(result.current.hasOlder).toBe(true);
  });

  it("keeps the items the newest page brings up to date", async () => {
    const { rerender, result, loadOlder } = setup();
    await loadOlder(page(["7"], null));
    rerender({
      resetKey: "a",
      newest: { items: [{ id: "9", note: "complete" }], nextCursor: "9" },
      isCurrent: true,
    });
    expect(result.current.items[0]).toEqual({ id: "9", note: "complete" });
  });

  it("starts over when the user picks something else, for good", async () => {
    const { rerender, ids, loadOlder } = setup();
    await loadOlder(page(["7"], "7"));
    rerender({ resetKey: "b", newest: page(["x"], null), isCurrent: true });
    expect(ids()).toEqual(["x"]);
    rerender({ resetKey: "a", newest: page(["12"], null), isCurrent: true });
    expect(ids()).toEqual(["12"]);
  });

  it("ignores an answer that belongs to the previous filters", async () => {
    const { rerender, ids, result, loads } = setup();
    let done: Promise<void> | undefined;
    act(() => {
      done = result.current.loadOlder();
    });
    expect(result.current.loading).toBe(true);
    rerender({ resetKey: "b", newest: page(["x"], "x"), isCurrent: true });
    expect(result.current.loading).toBe(false);
    await act(async () => {
      loads[0]?.answer(page(["7"], "7"));
      await done;
    });
    expect(ids()).toEqual(["x"]);
  });

  it("does not use the cursor of the previous filters", async () => {
    const { rerender, result, loads } = setup();
    rerender({ resetKey: "b", newest: page(["9", "8"], "8"), isCurrent: false });
    await act(() => result.current.loadOlder());
    expect(loads).toHaveLength(0);
  });

  it("reports a failed page and loads it on the next try", async () => {
    const { ids, result, loads, loadOlder } = setup();
    await act(async () => {
      const done = result.current.loadOlder();
      loads[0]?.fail(new Error("no answer"));
      await done;
    });
    expect(result.current.error).toBeInstanceOf(Error);
    expect(ids()).toEqual(["9", "8"]);
    await loadOlder(page(["7"], null));
    expect(result.current.error).toBeNull();
    expect(ids()).toEqual(["9", "8", "7"]);
  });
});
