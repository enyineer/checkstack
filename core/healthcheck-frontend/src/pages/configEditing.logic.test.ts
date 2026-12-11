import { describe, expect, it } from "bun:test";
import {
  resolveCreatePrefill,
  resolvePersistedConfigId,
} from "./configEditing.logic";

describe("resolveCreatePrefill", () => {
  it("reads the type and system from the query", () => {
    expect(resolveCreatePrefill({ search: new URLSearchParams(), state: null })).toEqual({});
    expect(resolveCreatePrefill({ search: new URLSearchParams("strategy=&systemId="), state: undefined })).toEqual({});
    expect(
      resolveCreatePrefill({ search: new URLSearchParams("strategy=http&systemId=s1"), state: undefined }),
    ).toEqual({ strategyId: "http", systemId: "s1" });
  });

  it("prefers the quick start draft from router state", () => {
    const quickStartDraft = {
      strategyId: "tcp",
      config: { host: "db" },
      collectors: [{ collectorId: "tcp.connect", config: {} }],
      systemId: "s2",
    };
    expect(
      resolveCreatePrefill({ search: new URLSearchParams("strategy=http&systemId=s1"), state: { quickStartDraft } }),
    ).toEqual({ strategyId: "tcp", systemId: "s2", quickStart: quickStartDraft });
  });

  it("ignores router state that is not a quick start draft", () => {
    expect(
      resolveCreatePrefill({ search: new URLSearchParams(), state: { quickStartDraft: { strategyId: 3 } } }),
    ).toEqual({});
  });
});

describe("resolvePersistedConfigId", () => {
  it("returns undefined for the 'new' sentinel so plugin editor sections do not query it", () => {
    // Regression: a truthy "new" defeated `enabled: !!configurationId` guards,
    // so the Anomaly Defaults panel fired getAnomalyConfig/getConfiguration with
    // id "new" and the parent-scope lookup 400'd until the check was saved.
    expect(resolvePersistedConfigId("new")).toBeUndefined();
  });

  it("returns undefined when there is no id at all", () => {
    expect(resolvePersistedConfigId(undefined)).toBeUndefined();
    expect(resolvePersistedConfigId("")).toBeUndefined();
  });

  it("passes through a real persisted configuration id", () => {
    expect(resolvePersistedConfigId("cfg_123")).toBe("cfg_123");
  });
});
