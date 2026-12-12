import { describe, expect, it, mock } from "bun:test";
import { readAuthorizedRun } from "./run-read-access";

/**
 * Behavioral guard for the handler-enforced per-run read rule shared by
 * `getRunById` and `getRunCaptures`: the decision is made on the FETCHED run's
 * own configuration/system, and a denied caller gets `undefined` exactly like
 * a missing run.
 */
const RUN = { id: "run-1", configurationId: "cfg-1", systemId: "sys-1" };

describe("readAuthorizedRun", () => {
  it("returns the read when the caller may read the run's scope", async () => {
    const canRead = mock(async () => true);
    const value = await readAuthorizedRun({
      runId: "run-1",
      getRun: async () => RUN,
      canRead,
      read: async () => ({ captured: true }),
    });
    expect(value).toEqual({ captured: true });
    // Authorized against the run's OWN anchor.
    expect(canRead).toHaveBeenCalledWith({
      configurationId: "cfg-1",
      systemId: "sys-1",
    });
  });

  it("an unauthorized caller gets undefined and the read never runs", async () => {
    const read = mock(async () => ({ captured: true }));
    const value = await readAuthorizedRun({
      runId: "run-1",
      getRun: async () => RUN,
      canRead: async () => false,
      read,
    });
    expect(value).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });

  it("a missing run is indistinguishable from a denied one", async () => {
    const canRead = mock(async () => true);
    const value = await readAuthorizedRun({
      runId: "nope",
      getRun: async () => undefined,
      canRead,
      read: async () => ({ captured: true }),
    });
    expect(value).toBeUndefined();
    expect(canRead).not.toHaveBeenCalled();
  });
});
