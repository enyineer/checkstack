import { describe, expect, it } from "bun:test";
import { GetBulkSystemHeartbeatInputSchema } from "@checkstack/healthcheck-common";
import {
  HOURLY_TIER_MIN_BUCKET_MS,
  foldHeartbeatRows,
  heartbeatCacheKey,
  heartbeatSystemPrefix,
  planHeartbeat,
} from "./heartbeat";

const from = new Date("2026-12-08T00:00:00.000Z");
const sixHours = new Date("2026-12-08T06:00:00.000Z");

describe("planHeartbeat", () => {
  it("splits the window into equal buckets and reads raw runs below an hour", () => {
    const plan = planHeartbeat({ from, to: sixHours, buckets: 36 });
    expect(plan.bucketMs).toBe(10 * 60_000);
    expect(plan.tier).toBe("raw");
  });

  it("reads the hourly aggregates from one-hour buckets on", () => {
    const plan = planHeartbeat({
      from,
      to: new Date(from.getTime() + 24 * HOURLY_TIER_MIN_BUCKET_MS),
      buckets: 24,
    });
    expect(plan.bucketMs).toBe(HOURLY_TIER_MIN_BUCKET_MS);
    expect(plan.tier).toBe("hourly");
  });
});

describe("foldHeartbeatRows", () => {
  const plan = planHeartbeat({ from, to: sixHours, buckets: 12 });

  it("returns exactly `buckets` buckets per system, oldest first, no_data where empty", () => {
    const out = foldHeartbeatRows({ systemIds: ["a", "b"], plan, rows: [] });
    expect(out.a).toHaveLength(12);
    expect(out.b).toHaveLength(12);
    expect(out.a?.every((b) => b.status === "no_data")).toBe(true);
    expect(out.a?.[0]?.start).toBe(from.toISOString());
    expect(out.a?.[1]?.start).toBe("2026-12-08T00:30:00.000Z");
  });

  it("maps ranks to statuses and keeps the worst per bucket", () => {
    const out = foldHeartbeatRows({
      systemIds: ["a"],
      plan,
      rows: [
        { systemId: "a", index: 0, rank: 1 },
        { systemId: "a", index: 1, rank: 2 },
        { systemId: "a", index: 2, rank: 3 },
        { systemId: "a", index: 2, rank: 1 },
      ],
    });
    expect(out.a?.slice(0, 4).map((b) => b.status)).toEqual([
      "healthy",
      "degraded",
      "unhealthy",
      "no_data",
    ]);
  });

  it("clamps out-of-range rows onto the strip edges and ignores unknown systems", () => {
    const out = foldHeartbeatRows({
      systemIds: ["a"],
      plan,
      rows: [
        { systemId: "a", index: -1, rank: 2 },
        { systemId: "a", index: 99, rank: 3 },
        { systemId: "zzz", index: 3, rank: 3 },
      ],
    });
    expect(out.a?.[0]?.status).toBe("degraded");
    expect(out.a?.[11]?.status).toBe("unhealthy");
    expect(Object.keys(out)).toEqual(["a"]);
  });

  it("accepts numeric strings from the driver", () => {
    const out = foldHeartbeatRows({
      systemIds: ["a"],
      plan,
      rows: [{ systemId: "a", index: "4" as unknown as number, rank: "3" as unknown as number }],
    });
    expect(out.a?.[4]?.status).toBe("unhealthy");
  });
});

describe("heartbeat cache keys", () => {
  it("are per system, window, buckets and environment, under the system prefix", () => {
    const plan = planHeartbeat({ from, to: sixHours, buckets: 36 });
    const all = heartbeatCacheKey({ systemId: "s1", plan, environmentId: null });
    const prod = heartbeatCacheKey({ systemId: "s1", plan, environmentId: "prod" });
    expect(all).not.toBe(prod);
    expect(all.startsWith(heartbeatSystemPrefix({ systemId: "s1" }))).toBe(true);
    expect(prod.startsWith(heartbeatSystemPrefix({ systemId: "s1" }))).toBe(true);
    // A system id that merely starts with another id is a different family.
    expect(
      heartbeatCacheKey({ systemId: "s10", plan, environmentId: null }).startsWith(
        heartbeatSystemPrefix({ systemId: "s1" }),
      ),
    ).toBe(false);
  });
});

describe("GetBulkSystemHeartbeatInputSchema", () => {
  const base = { systemIds: ["a"], startDate: from, endDate: sixHours, buckets: 36 };

  it("accepts a valid request and coerces ISO strings", () => {
    const parsed = GetBulkSystemHeartbeatInputSchema.parse({
      ...base,
      startDate: from.toISOString(),
      endDate: sixHours.toISOString(),
    });
    expect(parsed.startDate).toBeInstanceOf(Date);
  });

  it("rejects a reversed window, too many buckets, too many systems and windows over 31 days", () => {
    expect(
      GetBulkSystemHeartbeatInputSchema.safeParse({ ...base, startDate: sixHours, endDate: from }).success,
    ).toBe(false);
    expect(GetBulkSystemHeartbeatInputSchema.safeParse({ ...base, buckets: 97 }).success).toBe(false);
    expect(GetBulkSystemHeartbeatInputSchema.safeParse({ ...base, buckets: 11 }).success).toBe(false);
    expect(
      GetBulkSystemHeartbeatInputSchema.safeParse({
        ...base,
        systemIds: Array.from({ length: 201 }, (_, i) => `s${i}`),
      }).success,
    ).toBe(false);
    expect(
      GetBulkSystemHeartbeatInputSchema.safeParse({
        ...base,
        endDate: new Date(from.getTime() + 32 * 24 * 3_600_000),
      }).success,
    ).toBe(false);
  });
});
