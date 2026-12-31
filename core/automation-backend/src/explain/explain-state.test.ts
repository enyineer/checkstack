import { describe, expect, it } from "bun:test";
import type { Logger } from "@checkstack/common";
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import type { AutomationDefinition } from "@checkstack/automation-common";
import type { AutomationHealthStateProvider } from "@checkstack/automation-backend-api/host";
import { resolveExplainState } from "./explain-state";

const logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as unknown as Logger;

const definition = {
  uses_state: ["sys-2"],
  state_window_minutes: 30,
} as unknown as AutomationDefinition;

function provider(): {
  client: AutomationHealthStateProvider;
  calls: Array<{ systemIds: string[]; transitionWindowMinutes?: number }>;
} {
  const calls: Array<{ systemIds: string[]; transitionWindowMinutes?: number }> = [];
  const client = {
    getHealthState: async () => {
      throw new Error("not used");
    },
    getBulkHealthState: async (input: {
      systemIds: string[];
      transitionWindowMinutes?: number;
    }) => {
      calls.push(input);
      return {
        states: {
          "sys-1": {
            status: "unhealthy",
            inStatusSince: null,
            inStatusForMs: 600_000,
            inMaintenance: false,
            transitionsInWindow: 0,
            transitionWindowMinutes: 30,
            evaluatedAt: new Date("2026-01-01T00:00:00Z"),
          },
        },
      };
    },
  } satisfies AutomationHealthStateProvider;
  return { client, calls };
}

describe("resolveExplainState", () => {
  it("prefers the run's saved scope", async () => {
    const { client, calls } = provider();
    const snapshot = { variables: { ticket: "OPS-1" }, health: { systems: {} } };
    const result = await resolveExplainState({
      snapshot,
      definition,
      runAsAccess: fakeRunAsAccess(),
      contextKey: "sys-1",
      healthStateProvider: client,
      logger,
    });
    expect(result).toEqual({ values: snapshot, source: "run-snapshot" });
    expect(calls).toHaveLength(0);
  });

  it("reads live health through the dispatch enrichment without a saved scope", async () => {
    const { client, calls } = provider();
    const result = await resolveExplainState({
      definition,
      runAsAccess: fakeRunAsAccess(),
      contextKey: "sys-1",
      healthStateProvider: client,
      logger,
    });
    expect(result.source).toBe("live");
    expect(calls).toEqual([{ systemIds: ["sys-1", "sys-2"], transitionWindowMinutes: 30 }]);
    const health = result.values.health as { systems: Record<string, { status: string; in_status_for_ms: number }> };
    expect(health.systems["sys-1"]).toMatchObject({ status: "unhealthy", in_status_for_ms: 600_000 });
  });

  it("has nothing to read without a health provider", async () => {
    const result = await resolveExplainState({
      definition,
      runAsAccess: fakeRunAsAccess(),
      contextKey: "sys-1",
      healthStateProvider: undefined,
      logger,
    });
    expect(result).toEqual({ values: {}, source: "none" });
  });
});
