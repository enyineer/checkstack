import { describe, expect, test } from "bun:test";
import { HEARTBEAT_INTERVAL_MS } from "@checkstack/satellite-common";
import {
  OFFLINE_THRESHOLD_MIN,
  deriveSatelliteFormErrors,
  formatDuration,
  hasSatelliteFormErrors,
} from "./offline-threshold.logic";

describe("formatDuration", () => {
  test("renders seconds, minutes and hours in the largest fitting unit", () => {
    expect(formatDuration(45_000)).toBe("45 seconds");
    expect(formatDuration(120_000)).toBe("2 minutes");
    expect(formatDuration(3_600_000)).toBe("1 hour");
    expect(formatDuration(86_400_000)).toBe("24 hours");
  });

  test("singularises a unit of one", () => {
    expect(formatDuration(60_000)).toBe("1 minute");
    expect(formatDuration(1000)).toBe("1 second");
  });
});

describe("OFFLINE_THRESHOLD_MIN", () => {
  test("is one heartbeat interval, the schema's floor", () => {
    expect(OFFLINE_THRESHOLD_MIN).toBe(`${HEARTBEAT_INTERVAL_MS / 1000}s`);
  });
});

describe("deriveSatelliteFormErrors", () => {
  test("asks for a name and a region inline instead of a toast", () => {
    expect(deriveSatelliteFormErrors({ name: " ", region: "" })).toEqual({
      name: "Enter a name.",
      region: "Enter a region, like eu-west-1.",
    });
  });

  test("rejects an over-long name with the schema's limit", () => {
    expect(deriveSatelliteFormErrors({ name: "x".repeat(201), region: "eu" }).name).toBe(
      "Use at most 200 characters.",
    );
  });

  test("accepts the platform default and an override in bounds", () => {
    expect(
      hasSatelliteFormErrors(deriveSatelliteFormErrors({ name: "EU", region: "eu", threshold: { useDefault: true } })),
    ).toBe(false);
    expect(
      hasSatelliteFormErrors(
        deriveSatelliteFormErrors({
          name: "EU",
          region: "eu",
          threshold: { useDefault: false, ms: 5 * 60_000 },
        }),
      ),
    ).toBe(false);
  });

  test("rejects an override below one heartbeat, above 24 hours, or left empty", () => {
    for (const ms of [1000, 25 * 3_600_000, undefined]) {
      expect(
        deriveSatelliteFormErrors({ name: "EU", region: "eu", threshold: { useDefault: false, ms } })
          .offlineThreshold,
      ).toBeDefined();
    }
  });

  test("does not check the threshold on create, where it is not offered", () => {
    expect(deriveSatelliteFormErrors({ name: "EU", region: "eu" })).toEqual({});
  });
});
