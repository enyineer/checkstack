import { describe, expect, it } from "bun:test";
import { addSloHref, slosTabState } from "./system-hub.logic";

describe("slosTabState", () => {
  it("counts objectives and the breaching ones as problems", () => {
    expect(
      slosTabState({
        objectives: [
          { status: { isBreaching: true } },
          { status: { isBreaching: false } },
        ],
        loading: false,
      }),
    ).toEqual({ visible: true, count: 2, problemCount: 1, loading: false });
  });

  it("is hidden without objectives", () => {
    expect(slosTabState({ objectives: undefined, loading: true }).visible).toBe(
      false,
    );
  });
});

describe("addSloHref", () => {
  it("opens the new-SLO editor with the system preselected", () => {
    expect(addSloHref({ systemId: "s1" })).toBe(
      "/slos/new?system=s1",
    );
  });
});
