import { describe, expect, it } from "bun:test";
import type { RpcClient } from "@checkstack/backend-api";
import {
  LOGSTREAM_QUALIFIED_STRATEGY_ID,
  PATTERN_OCCURRENCE_QUALIFIED_COLLECTOR_ID,
} from "@checkstack/logstream-common";
import { createPatternAlertCounter } from "./pattern-alerts";
import { PatternOccurrenceCollector } from "./pattern-occurrence-collector";
import { stubRpcClient } from "@checkstack/test-utils-backend";

const alert = (id: string, patternId: string, streamId = "st1") => ({
  id,
  name: `Alert ${id}`,
  strategyId: LOGSTREAM_QUALIFIED_STRATEGY_ID,
  config: { streamId },
  collectors: [
    {
      id: `c-${id}`,
      collectorId: PATTERN_OCCURRENCE_QUALIFIED_COLLECTOR_ID,
      config: { patternId },
    },
  ],
});

/** A platform client whose health-check `getConfigurations` returns `configurations`. */
function clientWith(configurations: unknown[]): RpcClient {
  return stubRpcClient({
    forPlugin: () => ({ getConfigurations: async () => ({ configurations }) }),
  });
}

describe("createPatternAlertCounter", () => {
  const counter = createPatternAlertCounter({
    rpcClient: clientWith([alert("a", "p1"), alert("b", "p2"), alert("c", "p1", "other")]),
  });

  it("counts the alerts on the pattern in the stream", async () => {
    expect(await counter({ streamId: "st1", patternId: "p1" })).toBe(1);
    expect(await counter({ streamId: "st1", patternId: "p3" })).toBe(0);
  });

  it("excludes the check being edited, so it never collides with itself", async () => {
    expect(
      await counter({ streamId: "st1", patternId: "p1", excludeConfigurationId: "a" }),
    ).toBe(0);
  });

  it("is 0 without a platform client", async () => {
    expect(
      await createPatternAlertCounter({ rpcClient: undefined })({
        streamId: "st1",
        patternId: "p1",
      }),
    ).toBe(0);
  });
});

describe("PatternOccurrenceCollector.checkDuplicate", () => {
  const config = { patternId: "p1" };
  const strategyConfig = { streamId: "st1" };

  it("reports an alert that already watches the pattern", async () => {
    const collector = new PatternOccurrenceCollector(undefined, async () => 1);
    const issue = await collector.checkDuplicate({ config, strategyConfig });
    expect(issue?.path).toEqual(["patternId"]);
    expect(issue?.message).toContain("already exists");
  });

  it("is clean when no alert exists, and passes the edited check id through", async () => {
    const seen: Array<string | undefined> = [];
    const collector = new PatternOccurrenceCollector(undefined, async (params) => {
      seen.push(params.excludeConfigurationId);
      return 0;
    });
    expect(
      await collector.checkDuplicate({
        config,
        strategyConfig,
        existingConfigurationId: "self",
      }),
    ).toBeUndefined();
    expect(seen).toEqual(["self"]);
  });

  it("keys the lock on stream and pattern", () => {
    const collector = new PatternOccurrenceCollector();
    expect(collector.duplicateKey({ config, strategyConfig })).toBe("st1:p1");
    expect(collector.duplicateKey({ config, strategyConfig: {} })).toBeUndefined();
  });

  it("is off without a lookup or without a stream", async () => {
    expect(
      await new PatternOccurrenceCollector().checkDuplicate({ config, strategyConfig }),
    ).toBeUndefined();
    const collector = new PatternOccurrenceCollector(undefined, async () => 5);
    expect(
      await collector.checkDuplicate({ config, strategyConfig: {} }),
    ).toBeUndefined();
  });
});
