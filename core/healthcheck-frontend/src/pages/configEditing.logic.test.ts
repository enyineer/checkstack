import { describe, expect, it } from "bun:test";
import {
  resolveCreatePrefill,
  resolvePersistedConfigId,
} from "./configEditing.logic";

describe("resolveCreatePrefill", () => {
  it("reads the type and system from the query", () => {
    expect(resolveCreatePrefill({ search: new URLSearchParams() })).toEqual({});
    expect(resolveCreatePrefill({ search: new URLSearchParams("strategy=&systemId=") })).toEqual({});
    expect(
      resolveCreatePrefill({ search: new URLSearchParams("strategy=http&systemId=s1") }),
    ).toEqual({ strategyId: "http", systemId: "s1" });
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
