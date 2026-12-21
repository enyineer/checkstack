import { describe, expect, it } from "bun:test";
import { staticRead } from "@checkstack/frontend-api";
import type { DataFrame } from "@checkstack/dashboards-common";
import { panelBodyState, panelHeaderState } from "./panel-results";

const frame: DataFrame = { kind: "table", columns: [], rows: [] };
const ready = (frames: DataFrame[]) => staticRead({ state: "ready", data: frames });
const failed = (message: string) =>
  staticRead<DataFrame[]>({ state: "error", error: new Error(message) });

describe("panelBodyState", () => {
  it("draws the frames of ready reads", () => {
    expect(
      panelBodyState({ results: [{ refId: "A", read: ready([frame]) }] }),
    ).toEqual({ kind: "data", frames: [frame] });
  });

  it("draws a ready EMPTY result as data (the visualization says no data)", () => {
    expect(
      panelBodyState({ results: [{ refId: "A", read: ready([]) }] }),
    ).toEqual({ kind: "data", frames: [] });
  });

  it("shows a failed query as an error, never as no data", () => {
    expect(
      panelBodyState({ results: [{ refId: "A", read: failed("boom") }] }),
    ).toEqual({ kind: "error", problems: [{ refId: "A", message: "boom" }] });
  });

  it("shows a denied query as no access, never as no data", () => {
    expect(
      panelBodyState({
        results: [{ refId: "A", read: staticRead({ state: "denied" }) }],
      }),
    ).toEqual({ kind: "denied" });
  });

  it("prefers an error over denied when nothing is ready", () => {
    expect(
      panelBodyState({
        results: [
          { refId: "A", read: staticRead({ state: "denied" }) },
          { refId: "B", read: failed("down") },
        ],
      }).kind,
    ).toBe("error");
  });

  it("is loading while a query loads or has not started and nothing is ready", () => {
    expect(
      panelBodyState({
        results: [
          { refId: "A", read: staticRead({ state: "loading" }) },
          { refId: "B", read: failed("down") },
        ],
      }).kind,
    ).toBe("loading");
    expect(
      panelBodyState({ results: [{ refId: "A", read: staticRead({ state: "idle" }) }] })
        .kind,
    ).toBe("loading");
  });

  it("draws the ready frames when another query failed", () => {
    expect(
      panelBodyState({
        results: [
          { refId: "A", read: ready([frame]) },
          { refId: "B", read: failed("down") },
        ],
      }),
    ).toEqual({ kind: "data", frames: [frame] });
  });
});

describe("panelHeaderState", () => {
  it("lists failed and denied queries for the badges", () => {
    expect(
      panelHeaderState({
        results: [
          { refId: "A", read: ready([frame]) },
          { refId: "B", read: failed("down") },
          { refId: "C", read: staticRead({ state: "denied" }) },
        ],
      }),
    ).toEqual({
      fetching: false,
      errors: [{ refId: "B", message: "down" }],
      denied: ["C"],
    });
  });
});

describe("panelBodyState: a query waiting for input", () => {
  it("is a neutral prompt, never an error", () => {
    const body = panelBodyState({
      results: [
        {
          refId: "A",
          read: staticRead({ state: "idle" }),
          needsInput: "Pick a system to see data.",
        },
      ],
    });
    expect(body).toEqual({
      kind: "needs-input",
      message: "Pick a system to see data.",
    });
  });
});
