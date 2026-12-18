import { describe, expect, it } from "bun:test";
import { presentConnectionStatus } from "./connectionStatus.logic";

describe("presentConnectionStatus", () => {
  it("maps a missing test result to the resting neutral state", () => {
    expect(presentConnectionStatus({ testResult: undefined })).toEqual({
      label: "Untested",
      status: "neutral",
    });
  });

  it("maps a successful test to the up 'Connected' state", () => {
    expect(
      presentConnectionStatus({ testResult: { ok: true, message: "Connected" } }),
    ).toEqual({ label: "Connected", status: "up" });
  });

  it("maps a failed test to the down 'Failed' state", () => {
    expect(
      presentConnectionStatus({
        testResult: { ok: false, message: "nope" },
      }),
    ).toEqual({ label: "Failed", status: "down" });
  });
});
