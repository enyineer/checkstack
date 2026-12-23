import { describe, expect, it } from "bun:test";
import { decidableRequestIds, decisionToastText } from "./link-requests.logic";

describe("decidableRequestIds", () => {
  it("drops expired, decided and unselected requests", () => {
    const requests = [
      { id: "a", status: "pending", expired: false },
      { id: "b", status: "pending", expired: true },
      { id: "c", status: "approved", expired: false },
      { id: "d", status: "pending", expired: false },
    ];
    expect(
      decidableRequestIds({ requests, selectedIds: new Set(["a", "b", "c"]) }),
    ).toEqual(["a"]);
  });
});

describe("decisionToastText", () => {
  it("summarizes approved, denied and skipped requests", () => {
    expect(
      decisionToastText({
        results: [
          { outcome: "approved" },
          { outcome: "approved" },
          { outcome: "expired" },
        ],
      }),
    ).toBe(
      "2 approved, 1 skipped (expired, already decided, already connected elsewhere or the user has more access than you).",
    );
    expect(decisionToastText({ results: [{ outcome: "denied" }] })).toBe(
      "1 denied.",
    );
    expect(decisionToastText({ results: [] })).toBe("Nothing to decide.");
  });
});
