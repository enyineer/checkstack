import { describe, expect, it } from "bun:test";
import {
  assertSatellitesCanRun,
  findUnreadySatellites,
  type SatelliteReadinessReader,
} from "./satellite-readiness-guard";

const BROWSER = "healthcheck-browser.browser";

const reader =
  (
    rows: Awaited<ReturnType<SatelliteReadinessReader>>,
  ): SatelliteReadinessReader =>
  async (ids) => rows.filter((row) => ids.includes(row.id));

const withBrowser = {
  id: "s-ok",
  name: "Berlin",
  strategyReadiness: { [BROWSER]: { ready: true as const } },
};
const withoutBrowser = {
  id: "s-no",
  name: "Paris",
  strategyReadiness: {
    [BROWSER]: { ready: false as const, reason: "No browser is installed here.", code: "missing" as const, needs: "browser" },
  },
};
const unknown = { id: "s-old", name: "Old agent", strategyReadiness: {} };

describe("findUnreadySatellites", () => {
  it("returns only satellites that reported not ready", () => {
    const found = findUnreadySatellites({
      strategyId: BROWSER,
      satellites: [withBrowser, withoutBrowser, unknown],
    });
    expect(found).toEqual([
      { id: "s-no", name: "Paris", reason: "Paris has no browser installed." },
    ]);
  });

  it("does not refuse a satellite that never reported (unknown is not unready)", () => {
    expect(
      findUnreadySatellites({ strategyId: BROWSER, satellites: [unknown] }),
    ).toEqual([]);
  });

  it("ignores readiness reported for another strategy", () => {
    expect(
      findUnreadySatellites({
        strategyId: "healthcheck-http.http",
        satellites: [withoutBrowser],
      }),
    ).toEqual([]);
  });
});

describe("assertSatellitesCanRun", () => {
  const base = { strategyId: BROWSER };

  it("rejects with a BAD_REQUEST naming the satellite and the reason", async () => {
    const run = assertSatellitesCanRun({
      ...base,
      satelliteIds: ["s-ok", "s-no"],
      readSatellites: reader([withBrowser, withoutBrowser]),
    });
    await expect(run).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("Paris has no browser installed. Choose another satellite."),
    });
  });

  it("names every unready satellite when several are refused", async () => {
    const second = { ...withoutBrowser, id: "s-no2", name: "Madrid" };
    const run = assertSatellitesCanRun({
      ...base,
      satelliteIds: ["s-no", "s-no2"],
      readSatellites: reader([withoutBrowser, second]),
    });
    await expect(run).rejects.toMatchObject({
      message: expect.stringMatching(/Paris.*Madrid/),
    });
  });

  it("accepts ready and never-reported satellites", async () => {
    await expect(
      assertSatellitesCanRun({
        ...base,
        satelliteIds: ["s-ok", "s-old"],
        readSatellites: reader([withBrowser, unknown]),
      }),
    ).resolves.toBeUndefined();
  });

  it("is a no-op without satellites or without a reader", async () => {
    await expect(
      assertSatellitesCanRun({ ...base, satelliteIds: [], readSatellites: reader([withoutBrowser]) }),
    ).resolves.toBeUndefined();
    await expect(
      assertSatellitesCanRun({ ...base, satelliteIds: ["s-no"], readSatellites: undefined }),
    ).resolves.toBeUndefined();
  });
});
