import { describe, expect, it, mock } from "bun:test";
import {
  buildAnomalyFailing,
  createAnomalyHubContributor,
  type HubAnomalyRow,
} from "./system-hub";

const row: HubAnomalyRow = {
  id: "an-1",
  systemId: "sys-1",
  configurationId: "cfg-1",
  fieldPath: "latencyMs",
  direction: "up",
  observedValue: "950",
  baselineValue: 120.456,
  startedAt: "2026-01-01T00:00:00.000Z",
  confirmedAt: "2026-01-01T00:05:00.000Z",
};

describe("buildAnomalyFailing", () => {
  it("maps confirmed anomalies to degraded failing items", () => {
    expect(buildAnomalyFailing({ rows: [row] })).toEqual([
      {
        sourceId: "anomaly",
        kind: "anomaly",
        id: "an-1",
        name: "Unusual latencyMs",
        status: "degraded",
        since: new Date("2026-01-01T00:05:00.000Z"),
        locations: null,
        lastResult: "Observed 950, usually 120.46",
        lastResultAt: null,
        href: "/health-checks/cfg-1/systems/sys-1",
      },
    ]);
  });

  it("falls back to startedAt and omits a missing baseline", () => {
    const [item] = buildAnomalyFailing({
      rows: [{ ...row, confirmedAt: null, baselineValue: null }],
    });
    expect(item?.since).toEqual(new Date("2026-01-01T00:00:00.000Z"));
    expect(item?.lastResult).toBe("Observed 950");
  });
});

describe("createAnomalyHubContributor", () => {
  it("is gated on the anomaly feed read rule and passes the environment through", async () => {
    const listActiveAnomalies = mock(async () => [row]);
    const contributor = createAnomalyHubContributor({ listActiveAnomalies });
    expect(contributor.access).toMatchObject({ kind: "system" });
    const result = await contributor.readSituation?.({
      systemId: "sys-1",
      environmentId: "prod",
      user: undefined,
      auth: {} as never,
    });
    expect(listActiveAnomalies).toHaveBeenCalledWith({
      systemId: "sys-1",
      environmentId: "prod",
    });
    expect(result).toMatchObject({ accessible: true });
  });
});
