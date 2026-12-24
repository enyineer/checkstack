import { describe, expect, it } from "bun:test";
import { staticRead } from "@checkstack/frontend-api";
import type { DataFrame } from "@checkstack/dashboards-common";
import {
  panelBodyState,
  panelQueryStatus,
  partialResultNote,
  type PanelQueryRead,
} from "./panel-results";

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
    ).toEqual({ kind: "error", problems: [{ refId: "A", error: new Error("boom") }] });
  });

  it("shows a denied query as no access, never as no data", () => {
    expect(
      panelBodyState({
        results: [{ refId: "A", read: staticRead({ state: "denied" }) }],
      }),
    ).toEqual({ kind: "denied" });
  });

  it("says that a data source is not installed only when that is all there is", () => {
    const missing: PanelQueryRead = {
      refId: "B",
      notInstalled: true,
      read: staticRead({ state: "error", error: new Error("gone") }),
    };
    expect(panelBodyState({ results: [missing] })).toEqual({ kind: "not-installed" });
    expect(
      panelBodyState({
        results: [{ refId: "A", read: staticRead({ state: "denied" }) }, missing],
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

describe("panelQueryStatus", () => {
  it("lists failed and denied queries for the badges", () => {
    expect(
      panelQueryStatus({
        results: [
          { refId: "A", read: ready([frame]) },
          { refId: "B", read: failed("down") },
          { refId: "C", read: staticRead({ state: "denied" }) },
        ],
      }),
    ).toEqual({
      fetching: false,
      errors: [{ refId: "B", error: new Error("down") }],
      denied: ["C"],
    });
  });
});

describe("a query the server refuses", () => {
  const refused = staticRead<DataFrame[]>({
    state: "error",
    error: Object.assign(new Error("Forbidden"), { code: "FORBIDDEN", status: 403 }),
  });

  it("is no access, not a failure", () => {
    expect(panelBodyState({ results: [{ refId: "A", read: refused }] })).toEqual({
      kind: "denied",
    });
  });
});

describe("partialResultNote", () => {
  it("names the queries that are missing from what is drawn", () => {
    expect(
      partialResultNote({
        results: [
          { refId: "A", read: ready([frame]) },
          { refId: "B", read: failed("down") },
          { refId: "C", read: failed("down") },
          { refId: "D", read: staticRead({ state: "denied" }) },
        ],
      }),
    ).toBe("Could not load queries B, C. You do not have access to query D.");
  });

  it("says nothing when all is drawn, or when nothing is", () => {
    expect(partialResultNote({ results: [{ refId: "A", read: ready([frame]) }] })).toBeUndefined();
    expect(partialResultNote({ results: [{ refId: "A", read: failed("x") }] })).toBeUndefined();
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
