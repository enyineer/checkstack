import { describe, expect, it } from "bun:test";
import { computeSecretRotation, rotateEveryDaysSchema } from "./rotation";

const DAY = 86_400_000;
const rotatedAt = new Date("2026-01-01T00:00:00Z");
const at = (days: number) => new Date(rotatedAt.getTime() + days * DAY);

describe("computeSecretRotation", () => {
  it("is 'none' without a policy", () => {
    expect(
      computeSecretRotation({ rotateEveryDays: null, rotatedAt, now: at(500) }),
    ).toEqual({ status: "none", nextRotationAt: null });
  });

  it("is 'unknown' with a policy but no rotation record", () => {
    expect(
      computeSecretRotation({ rotateEveryDays: 30, rotatedAt: null, now: at(1) })
        .status,
    ).toBe("unknown");
  });

  it("is 'ok' well before the deadline and reports the next rotation", () => {
    const result = computeSecretRotation({
      rotateEveryDays: 90,
      rotatedAt,
      now: at(10),
    });
    expect(result.status).toBe("ok");
    expect(result.nextRotationAt?.getTime()).toBe(at(90).getTime());
  });

  it("is 'due' inside the last 10% of the interval", () => {
    expect(
      computeSecretRotation({ rotateEveryDays: 90, rotatedAt, now: at(82) })
        .status,
    ).toBe("due");
    expect(
      computeSecretRotation({ rotateEveryDays: 90, rotatedAt, now: at(80) })
        .status,
    ).toBe("ok");
  });

  it("uses at least a one-day due window for short intervals", () => {
    expect(
      computeSecretRotation({ rotateEveryDays: 2, rotatedAt, now: at(1.1) })
        .status,
    ).toBe("due");
  });

  it("is 'overdue' past the deadline", () => {
    expect(
      computeSecretRotation({ rotateEveryDays: 30, rotatedAt, now: at(31) })
        .status,
    ).toBe("overdue");
  });
});

describe("rotateEveryDaysSchema", () => {
  it("accepts null and whole days in range, rejects the rest", () => {
    expect(rotateEveryDaysSchema.safeParse(null).success).toBe(true);
    expect(rotateEveryDaysSchema.safeParse(30).success).toBe(true);
    expect(rotateEveryDaysSchema.safeParse(0).success).toBe(false);
    expect(rotateEveryDaysSchema.safeParse(1.5).success).toBe(false);
    expect(rotateEveryDaysSchema.safeParse(3651).success).toBe(false);
  });
});
