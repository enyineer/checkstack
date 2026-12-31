import { describe, expect, it } from "bun:test";
import { SECRET_CHANGE_KINDS, secretsChangedPayloadSchema } from "./hooks";

describe("secrets.secret.changed payload", () => {
  it("accepts every change kind the platform emits today", () => {
    for (const change of SECRET_CHANGE_KINDS) {
      expect(
        secretsChangedPayloadSchema.safeParse({ name: "DB_PASSWORD", change })
          .success,
      ).toBe(true);
    }
  });

  it("still parses a change kind a newer emitter adds, so older subscribers can ignore it", () => {
    const parsed = secretsChangedPayloadSchema.safeParse({
      name: "DB_PASSWORD",
      change: "expired",
    });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.change).toBe("expired");
  });

  it("rejects an empty or missing change", () => {
    expect(
      secretsChangedPayloadSchema.safeParse({ name: "X", change: "" }).success,
    ).toBe(false);
    expect(secretsChangedPayloadSchema.safeParse({ name: "X" }).success).toBe(
      false,
    );
  });
});
