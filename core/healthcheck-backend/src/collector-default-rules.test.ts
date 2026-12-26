import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
import type { RegisteredCollector } from "@checkstack/healthcheck-backend-api";
import { healthResultString } from "@checkstack/healthcheck-common";
import { postProcessCollectorResult } from "./collector-post-process";

const schema = z.object({
  status: healthResultString({ "x-chart-type": "status", "x-anomaly-enabled": false }),
});
const contract = defineCollectorResult({
  schema,
  assertable: { status: { label: "Status", symptom: "had an unexpected value", kind: "string" } },
  defaults: [{ field: "status", operator: "equals", value: "ok" }],
});

function collector({ defaultRulesWhenUnruled }: { defaultRulesWhenUnruled: boolean }) {
  return {
    qualifiedId: "x.ping",
    collector: {
      result: { schema },
      resultContract: contract,
      ...(defaultRulesWhenUnruled ? { defaultRulesWhenUnruled: true } : {}),
    },
  } as unknown as RegisteredCollector;
}

const run = ({
  assertions,
  status,
  flag,
}: {
  assertions?: unknown;
  status: string;
  flag: boolean;
}) =>
  postProcessCollectorResult({
    entry: { id: "e1", collectorId: "x.ping", ...(assertions === undefined ? {} : { assertions }) },
    registered: collector({ defaultRulesWhenUnruled: flag }),
    result: { status },
    secretValues: new Set(),
  });

describe("defaultRulesWhenUnruled", () => {
  it("grades a check with NO rules by the contract defaults, however it was created", () => {
    expect(run({ status: "fail", flag: true }).verdict).toBe("unhealthy");
    expect(run({ status: "fail", assertions: [], flag: true }).verdict).toBe("unhealthy");
    expect(run({ status: "ok", flag: true }).verdict).toBe("healthy");
  });

  it("rules of its own replace the defaults entirely", () => {
    const own = [{ field: "status", operator: "equals", value: "fail" }];
    expect(run({ status: "fail", assertions: own, flag: true }).verdict).toBe("healthy");
  });

  it("every other collector with no rules stays healthy (defaults are editor-only there)", () => {
    expect(run({ status: "fail", flag: false }).verdict).toBe("healthy");
  });
});
