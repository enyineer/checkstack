import { describe, expect, it } from "bun:test";
import type { QueryResult } from "pg";
import { answerOf } from "./strategy";

const result = ({
  rows,
  columns,
  rowCount,
}: {
  rows: unknown[];
  columns: number;
  rowCount: number | null;
}): QueryResult => ({
  command: "SELECT",
  oid: 0,
  rowCount,
  rows,
  fields: Array.from({ length: columns }, () => ({
    name: "n",
    tableID: 0,
    columnID: 0,
    dataTypeID: 23,
    dataTypeSize: 4,
    dataTypeModifier: -1,
    format: "text",
  })),
});

describe("the answer of a query", () => {
  const set = result({ rows: [], columns: 0, rowCount: null });
  const select = result({ rows: [{ n: 1 }], columns: 1, rowCount: 1 });

  it("is the statement that returns rows when there are several", () => {
    expect(answerOf([set, select])).toEqual({ rowCount: 1, rows: [{ n: 1 }] });
    expect(answerOf([select, set])).toEqual({ rowCount: 1, rows: [{ n: 1 }] });
  });

  it("is the result of a single statement", () => {
    expect(answerOf(select)).toEqual({ rowCount: 1, rows: [{ n: 1 }] });
  });

  it("is the last statement when none returns rows", () => {
    const update = result({ rows: [], columns: 0, rowCount: 3 });
    expect(answerOf([set, update])).toEqual({ rowCount: 3, rows: [] });
  });
});
