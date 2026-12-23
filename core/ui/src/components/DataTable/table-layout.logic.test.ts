import { describe, expect, it } from "bun:test";
import {
  CARDS_BELOW_PX,
  columnWidthPx,
  listLayouts,
  pickLayout,
  type LayoutColumn,
} from "./table-layout.logic";

const columns: LayoutColumn[] = [
  { id: "status", width: "8rem" },
  { id: "name", width: "16rem" },
  { id: "groups", width: "20rem", priority: "low" },
  { id: "team", width: "15rem", priority: "medium" },
  { id: "actions", width: "6rem" },
];
const NONE: ReadonlyMap<number, number> = new Map();

describe("columnWidthPx", () => {
  it("reads rem and px and guesses the rest", () => {
    expect(columnWidthPx({ width: "14rem" })).toBe(224);
    expect(columnWidthPx({ width: "2.5rem" })).toBe(40);
    expect(columnWidthPx({ width: "80px" })).toBe(80);
    expect(columnWidthPx({ width: "20%" })).toBe(columnWidthPx({}));
  });
});

describe("listLayouts", () => {
  it("gives up low, then medium columns, then becomes cards", () => {
    expect(listLayouts({ columns, cards: true })).toEqual([
      { kind: "table", hidden: [], needs: 1040 },
      { kind: "table", hidden: ["groups"], needs: CARDS_BELOW_PX },
      { kind: "table", hidden: ["groups", "team"], needs: CARDS_BELOW_PX },
      { kind: "cards", hidden: [], needs: 0 },
    ]);
  });

  it("skips a step that hides nothing", () => {
    const high = columns.filter((column) => column.priority === undefined);
    expect(listLayouts({ columns: high, cards: true }).map((l) => l.kind)).toEqual([
      "table",
      "cards",
    ]);
  });

  it("a table without a card form never asks for the card width", () => {
    const layouts = listLayouts({ columns, cards: false });
    expect(layouts.map((layout) => layout.kind)).toEqual(["table", "table", "table"]);
    expect(layouts.at(-1)?.needs).toBe(480);
  });
});

describe("pickLayout", () => {
  const layouts = listLayouts({ columns, cards: true });
  const pick = (width: number, current = 0, measured = NONE) =>
    pickLayout({ layouts, width, measured, current });

  it("keeps every column while they fit", () => {
    expect(pick(1040)).toBe(0);
    expect(pick(1039)).toBe(1);
  });

  it("is cards below the card width, whatever the columns need", () => {
    expect(pick(CARDS_BELOW_PX)).toBe(1);
    expect(pick(CARDS_BELOW_PX - 1)).toBe(3);
  });

  it("goes on when the drawn table needed more than it declared", () => {
    expect(pick(1000, 1, new Map([[1, 1010]]))).toBe(2);
    expect(pick(1000, 2, new Map([[1, 1010], [2, 1005]]))).toBe(3);
  });

  it("returns to a wider layout only with room to spare", () => {
    expect(pick(1050, 1)).toBe(1);
    expect(pick(1064, 1)).toBe(0);
  });

  it("falls back to the last layout when nothing fits", () => {
    const tables = listLayouts({ columns, cards: false });
    expect(pickLayout({ layouts: tables, width: 100, measured: NONE, current: 0 })).toBe(2);
  });
});
