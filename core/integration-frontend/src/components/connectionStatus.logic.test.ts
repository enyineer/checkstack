import { describe, expect, it } from "bun:test";
import { presentConnectionStatus } from "./connectionStatus.logic";

describe("presentConnectionStatus", () => {
  it("maps a missing test result to the resting neutral state", () => {
    expect(presentConnectionStatus({ testResult: undefined })).toEqual({
      label: "Not tested yet",
      status: "neutral",
    });
  });

  it("maps a successful test to the up 'Working' state", () => {
    expect(
      presentConnectionStatus({ testResult: { ok: true, message: "Connected" } }),
    ).toEqual({ label: "Working", status: "up" });
  });

  it("maps a failed test to the down 'Not working' state", () => {
    expect(
      presentConnectionStatus({
        testResult: { ok: false, message: "nope" },
      }),
    ).toEqual({ label: "Not working", status: "down" });
  });
});
