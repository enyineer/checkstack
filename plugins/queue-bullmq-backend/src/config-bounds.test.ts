import { describe, it, expect } from "bun:test";
import { isSecretSchema } from "@checkstack/backend-api";
import { BullMQPlugin } from "./plugin";

describe("bullmq config bounds", () => {
  const plugin = new BullMQPlugin(undefined);
  const schema = plugin.config.schema as unknown as import("zod").ZodObject<Record<string, import("zod").ZodTypeAny>>;
  it("accepts the defaults", () => {
    expect(schema.safeParse({}).success).toBe(true);
  });
  it("rejects invalid ports, databases and hosts", () => {
    expect(schema.safeParse({ port: 0 }).success).toBe(false);
    expect(schema.safeParse({ port: 65_536 }).success).toBe(false);
    expect(schema.safeParse({ port: 6379.5 }).success).toBe(false);
    expect(schema.safeParse({ db: 256 }).success).toBe(false);
    expect(schema.safeParse({ host: "" }).success).toBe(false);
    expect(schema.safeParse({ host: "x".repeat(254) }).success).toBe(false);
  });
  it("keeps the password a secret and bounds it", () => {
    expect(isSecretSchema(schema.shape.password)).toBe(true);
    expect(schema.safeParse({ password: "x".repeat(4097) }).success).toBe(false);
  });
});
