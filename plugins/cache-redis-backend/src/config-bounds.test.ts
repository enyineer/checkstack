import { describe, it, expect } from "bun:test";
import { isSecretSchema } from "@checkstack/backend-api";
import type { z } from "zod";
import { RedisCachePlugin } from "./plugin";

describe("redis cache config bounds", () => {
  const schema = new RedisCachePlugin(undefined).config.schema as unknown as z.ZodObject<Record<string, z.ZodTypeAny>>;
  it("accepts the defaults", () => {
    expect(schema.safeParse({}).success).toBe(true);
  });
  it("rejects invalid ports, databases and hosts", () => {
    expect(schema.safeParse({ port: 0 }).success).toBe(false);
    expect(schema.safeParse({ port: 65_536 }).success).toBe(false);
    expect(schema.safeParse({ db: 256 }).success).toBe(false);
    expect(schema.safeParse({ host: "x".repeat(254) }).success).toBe(false);
  });
  it("treats the password as a secret and bounds it", () => {
    expect(isSecretSchema(schema.shape.password)).toBe(true);
    expect(schema.safeParse({ password: "x".repeat(4097) }).success).toBe(false);
  });
});
