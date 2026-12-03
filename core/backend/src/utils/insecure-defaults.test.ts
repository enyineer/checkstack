import { describe, expect, it } from "bun:test";
import { detectInsecureDefaults } from "./insecure-defaults";

const STRONG_KEY =
  "3f9a1c7e5b2d4f6a8c0e1b3d5f7a9c2e4b6d8f0a1c3e5b7d9f2a4c6e8b0d1f3a";
const STRONG_SECRET = "Zx8vQ2mL9pT4rW7yK1nB5cF3hJ6gD0sA";

describe("detectInsecureDefaults", () => {
  it("returns nothing for strong values", () => {
    expect(
      detectInsecureDefaults({
        env: {
          ENCRYPTION_MASTER_KEY: STRONG_KEY,
          BETTER_AUTH_SECRET: STRONG_SECRET,
        },
      }),
    ).toEqual([]);
  });

  it("flags the all-zero .env.example encryption key", () => {
    const warnings = detectInsecureDefaults({
      env: {
        ENCRYPTION_MASTER_KEY: "0".repeat(64),
        BETTER_AUTH_SECRET: STRONG_SECRET,
      },
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("ENCRYPTION_MASTER_KEY");
  });

  it("flags any single repeated character key, case-insensitively", () => {
    expect(
      detectInsecureDefaults({ env: { ENCRYPTION_MASTER_KEY: "aAaA".repeat(16) } }),
    ).toHaveLength(1);
  });

  it("flags the BETTER_AUTH_SECRET placeholder", () => {
    const warnings = detectInsecureDefaults({
      env: {
        ENCRYPTION_MASTER_KEY: STRONG_KEY,
        BETTER_AUTH_SECRET: "your-random-secret",
      },
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("placeholder");
  });

  it("flags a short BETTER_AUTH_SECRET", () => {
    const warnings = detectInsecureDefaults({
      env: { ENCRYPTION_MASTER_KEY: STRONG_KEY, BETTER_AUTH_SECRET: "short" },
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("shorter than 32");
  });

  it("never echoes the secret value", () => {
    const warnings = detectInsecureDefaults({
      env: { BETTER_AUTH_SECRET: "hunter2" },
    });
    expect(warnings.join(" ")).not.toContain("hunter2");
  });

  it("ignores unset values (startup validation reports those separately)", () => {
    expect(detectInsecureDefaults({ env: {} })).toEqual([]);
  });
});
