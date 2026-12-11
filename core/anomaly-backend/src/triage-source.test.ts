import { describe, expect, test } from "bun:test";
import type { AnomalySignalRow } from "@checkstack/anomaly-common";
import {
  createAnomalyTriageSource,
  deriveAnomalyTriageDrafts,
} from "./triage-source";

const row = (overrides: Partial<AnomalySignalRow>): AnomalySignalRow => ({
  systemId: "sys-1",
  configurationId: "cfg-1",
  environmentId: null,
  fieldPath: "latencyMs",
  startedAt: "2026-06-01T10:00:00.000Z",
  state: "anomaly",
  ...overrides,
});

describe("deriveAnomalyTriageDrafts", () => {
  test("one issue per active field, check and environment", () => {
    const drafts = deriveAnomalyTriageDrafts({
      rows: [
        row({}),
        row({ environmentId: "prod" }),
        row({ fieldPath: "statusCode", state: "suspicious" }),
        row({ fieldPath: "gone", state: "recovered" }),
      ],
    });
    expect(
      drafts.map((d) => [d.dedupeKey, d.severity, d.environmentId]),
    ).toEqual([
      ["cfg-1::latencyMs", "warn", null],
      ["cfg-1:prod:latencyMs", "warn", "prod"],
      ["cfg-1::statusCode", "info", null],
    ]);
    expect(drafts[0]).toMatchObject({
      kind: "anomaly",
      title: "Anomaly detected",
      detail: "latencyMs",
      since: "2026-06-01T10:00:00.000Z",
      href: "/health-checks/cfg-1/systems/sys-1",
    });
  });

  test("the source reads the active rows", async () => {
    const source = createAnomalyTriageSource({
      service: { getActiveSignalAnomalies: async () => [row({})] },
    });
    expect(source.sourceId).toBe("anomaly");
    expect(await source.readAll()).toHaveLength(1);
  });

  test("a caller without the feed rule is gated on READ access to the system (anomalies have no grants of their own)", () => {
    const source = createAnomalyTriageSource({
      service: { getActiveSignalAnomalies: async () => [] },
    });
    expect(source.resourceType).toBe("catalog.system");
  });
});
