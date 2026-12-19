import { describe, it, expect } from "bun:test";
import { shellRunConfigSchema, scriptRunConfigSchema } from "./automations";

describe("script config bounds", () => {
  it("accepts a minimal shell config and rejects an oversized script", () => {
    expect(shellRunConfigSchema.safeParse({ script: "echo hi" }).success).toBe(true);
    expect(shellRunConfigSchema.safeParse({ script: "x".repeat(1_000_001) }).success).toBe(false);
  });
  it("rejects too many environment variables", () => {
    const env: Record<string, string> = {};
    for (let i = 0; i < 201; i++) env["VAR_" + i] = "v";
    expect(shellRunConfigSchema.safeParse({ script: "x", env }).success).toBe(false);
  });
  it("rejects an oversized working directory", () => {
    expect(shellRunConfigSchema.safeParse({ script: "x", workingDirectory: "x".repeat(4097) }).success).toBe(false);
  });
  it("accepts a minimal script config and rejects an oversized module", () => {
    expect(scriptRunConfigSchema.safeParse({ script: "export default () => 1" }).success).toBe(true);
    expect(scriptRunConfigSchema.safeParse({ script: "x".repeat(1_000_001) }).success).toBe(false);
  });
});
