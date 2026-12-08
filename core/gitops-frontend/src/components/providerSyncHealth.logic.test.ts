import { describe, expect, it } from "bun:test";
import { classifySyncHealth } from "./providerSyncHealth.logic";

describe("classifySyncHealth", () => {
  it("reports a sync error as down, even when a last-sync time exists", () => {
    expect(
      classifySyncHealth({
        lastSyncAt: new Date("2026-01-01T00:00:00Z"),
        lastSyncError: "boom",
      }),
    ).toEqual({ status: "down", label: "Sync error" });
  });

  it("reports an error as down when there is no last-sync time", () => {
    expect(
      classifySyncHealth({ lastSyncAt: null, lastSyncError: "boom" }),
    ).toEqual({ status: "down", label: "Sync error" });
  });

  it("reports a clean successful sync as up", () => {
    expect(
      classifySyncHealth({
        lastSyncAt: new Date("2026-01-01T00:00:00Z"),
        lastSyncError: null,
      }),
    ).toEqual({ status: "up", label: "Synced" });
  });

  it("reports a never-synced provider as no data", () => {
    expect(
      classifySyncHealth({ lastSyncAt: null, lastSyncError: null }),
    ).toEqual({ status: "nodata", label: "Never synced" });
  });
});
