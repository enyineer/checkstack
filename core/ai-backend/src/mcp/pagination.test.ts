import { describe, expect, test } from "bun:test";
import { InvalidCursorError, paginate } from "./pagination";

const items = ["d", "a", "c", "b", "e"];

describe("paginate", () => {
  test("sorts, pages and ends without a cursor", () => {
    const first = paginate({ items, getKey: (i) => i, pageSize: 2 });
    expect(first.page).toEqual(["a", "b"]);
    const second = paginate({
      items,
      getKey: (i) => i,
      pageSize: 2,
      cursor: first.nextCursor,
    });
    expect(second.page).toEqual(["c", "d"]);
    const third = paginate({
      items,
      getKey: (i) => i,
      pageSize: 2,
      cursor: second.nextCursor,
    });
    expect(third.page).toEqual(["e"]);
    expect(third.nextCursor).toBeUndefined();
  });

  test("an exact multiple of the page size has no trailing empty page", () => {
    const result = paginate({ items: ["a", "b"], getKey: (i) => i, pageSize: 2 });
    expect(result.nextCursor).toBeUndefined();
  });

  test("the cursor survives the list changing between pages", () => {
    const first = paginate({ items, getKey: (i) => i, pageSize: 2 });
    const changed = items.filter((i) => i !== "a");
    const second = paginate({
      items: changed,
      getKey: (i) => i,
      pageSize: 2,
      cursor: first.nextCursor,
    });
    expect(second.page).toEqual(["c", "d"]);
  });

  test("rejects a cursor the server did not issue", () => {
    expect(() =>
      paginate({ items, getKey: (i) => i, cursor: "###" }),
    ).toThrow(InvalidCursorError);
    expect(() => paginate({ items, getKey: (i) => i, cursor: 5 })).toThrow(
      InvalidCursorError,
    );
  });
});
