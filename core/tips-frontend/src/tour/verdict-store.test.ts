import { afterEach, describe, expect, it } from "bun:test";
import {
  clearVerdict,
  publishVerdict,
  resetVerdictsForUser,
  settleVerdict,
  verdictsSnapshot,
  type GateVerdict,
} from "./verdict-store";

const loading: GateVerdict = { loading: true, allowed: false };
const allowed: GateVerdict = { loading: false, allowed: true };
const denied: GateVerdict = { loading: false, allowed: false };

describe("settleVerdict", () => {
  it("takes the first report as it is, loading included", () => {
    expect(settleVerdict({ current: undefined, incoming: loading })).toEqual(
      loading,
    );
    expect(settleVerdict({ current: undefined, incoming: allowed })).toEqual(
      allowed,
    );
  });

  it("keeps an answered verdict while the probe re-reads", () => {
    expect(settleVerdict({ current: allowed, incoming: loading })).toEqual(
      allowed,
    );
    expect(settleVerdict({ current: denied, incoming: loading })).toEqual(
      denied,
    );
  });

  it("replaces an answer with the new answer, and a loading verdict with its answer", () => {
    expect(settleVerdict({ current: allowed, incoming: denied })).toEqual(
      denied,
    );
    expect(settleVerdict({ current: loading, incoming: allowed })).toEqual(
      allowed,
    );
    expect(settleVerdict({ current: loading, incoming: loading })).toEqual(
      loading,
    );
  });
});

describe("publishVerdict", () => {
  const KEY = "done:test/step";
  afterEach(() => {
    clearVerdict({ key: KEY });
    resetVerdictsForUser({ userId: undefined });
  });

  it("does not flip an answered step to loading on a background refetch", () => {
    publishVerdict({ key: KEY, verdict: allowed });
    publishVerdict({ key: KEY, verdict: loading });
    expect(verdictsSnapshot().get(KEY)).toEqual(allowed);
    publishVerdict({ key: KEY, verdict: denied });
    expect(verdictsSnapshot().get(KEY)).toEqual(denied);
  });

  it("starts loading when the probe has not answered yet", () => {
    publishVerdict({ key: KEY, verdict: loading });
    expect(verdictsSnapshot().get(KEY)).toEqual(loading);
    publishVerdict({ key: KEY, verdict: allowed });
    expect(verdictsSnapshot().get(KEY)).toEqual(allowed);
  });

  it("keeps the whole tour model ready across a probe refetch", () => {
    const keys = ["done:a/one", "done:a/two"];
    for (const key of keys) publishVerdict({ key, verdict: allowed });
    const before = verdictsSnapshot();
    // One probe starts re-reading: nothing the model reads changes.
    publishVerdict({ key: keys[0]!, verdict: loading });
    expect(verdictsSnapshot()).toBe(before);
    for (const key of keys) clearVerdict({ key });
  });
});
