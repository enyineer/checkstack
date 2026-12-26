import { describe, expect, it } from "bun:test";
import {
  defineTourContribution,
  orderChapters,
  type TourContribution,
} from "./tour";

type C = Parameters<
  typeof orderChapters<{
    id: never;
    order: number;
    after?: never;
    before?: never;
  }>
>[0]["chapters"][number];
const ch = (
  id: string,
  order: number,
  anchor?: { after?: string; before?: string },
) => ({ id, order, ...anchor }) as unknown as C;
const ids = (chapters: readonly { id: unknown }[]) => chapters.map((c) => c.id);

describe("orderChapters", () => {
  it("sorts by order, then id", () => {
    expect(
      ids(
        orderChapters({ chapters: [ch("b.x", 2), ch("a.x", 2), ch("c.x", 1)] }),
      ),
    ).toEqual(["c.x", "a.x", "b.x"]);
  });

  it("places a chapter after or before its anchor regardless of order", () => {
    const result = orderChapters({
      chapters: [
        ch("a.one", 1),
        ch("b.two", 2),
        ch("c.far", 99, { after: "a.one" }),
        ch("d.early", 100, { before: "b.two" }),
      ],
    });
    expect(ids(result)).toEqual(["a.one", "c.far", "d.early", "b.two"]);
  });

  it("ignores an anchor that is not registered and survives a cycle", () => {
    expect(
      ids(orderChapters({ chapters: [ch("a.x", 1, { after: "gone.x" })] })),
    ).toEqual(["a.x"]);
    const cyc = orderChapters({
      chapters: [
        ch("a.x", 1, { after: "b.x" }),
        ch("b.x", 2, { after: "a.x" }),
      ],
    });
    expect(ids(cyc).toSorted()).toEqual(["a.x", "b.x"]);
  });
});

describe("defineTourContribution", () => {
  it("is the only way to build a TourContribution", () => {
    // @ts-expect-error a raw literal lacks the brand
    const raw: TourContribution = { chapters: [], steps: [], exempt: [] };
    expect(raw).toBeDefined();
    expect(defineTourContribution({}).chapters).toEqual([]);
  });
});
