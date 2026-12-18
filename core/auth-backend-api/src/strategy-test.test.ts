import { describe, expect, it, mock } from "bun:test";
import { z } from "zod";
import { secret, Versioned } from "@checkstack/common";
import { mergeStoredSecrets, runStrategyTest } from "./strategy-test";

const schema = z.object({
  url: z.string().min(1),
  password: secret().optional(),
});

describe("mergeStoredSecrets", () => {
  it("keeps the stored secret when the draft leaves it blank or absent", () => {
    const stored = { url: "old", password: "stored-pw" };
    expect(mergeStoredSecrets({ schema, draft: { url: "new" }, stored })).toEqual({
      url: "new",
      password: "stored-pw",
    });
    expect(mergeStoredSecrets({ schema, draft: { url: "new", password: "" }, stored })).toEqual({
      url: "new",
      password: "stored-pw",
    });
  });

  it("uses a typed secret over the stored one", () => {
    expect(
      mergeStoredSecrets({ schema, draft: { url: "u", password: "typed" }, stored: { password: "stored-pw" } }),
    ).toEqual({ url: "u", password: "typed" });
  });

  it("returns the draft untouched when nothing is stored", () => {
    const draft = { url: "u" };
    expect(mergeStoredSecrets({ schema, draft, stored: undefined })).toBe(draft);
  });
});

describe("runStrategyTest", () => {
  const clock = () => {
    let t = 0;
    return () => (t += 40);
  };

  it("passes the parsed, secret-filled draft to the hook and times it", async () => {
    const test = mock(async ({ config }: { config: z.infer<typeof schema> }) => ({
      ok: true,
      message: `bound as ${config.password}`,
    }));
    const result = await runStrategyTest({
      strategy: { config: new Versioned({ version: 1, schema }), test },
      draft: { url: "ldap://x" },
      stored: { url: "old", password: "stored-pw" },
      now: clock(),
    });
    expect(result).toEqual({ ok: true, message: "bound as stored-pw", durationMs: 40 });
    expect(test).toHaveBeenCalledTimes(1);
  });

  it("tests the stored configuration when there is no draft", async () => {
    const test = mock(async ({ config }: { config: z.infer<typeof schema> }) => ({
      ok: true,
      message: config.url,
    }));
    const result = await runStrategyTest({
      strategy: { config: new Versioned({ version: 1, schema }), test },
      draft: undefined,
      stored: { url: "stored-url" },
    });
    expect(result.message).toBe("stored-url");
  });

  it("reports an invalid draft as a failed test without running the hook", async () => {
    const test = mock(async () => ({ ok: true, message: "never" }));
    const result = await runStrategyTest({
      strategy: { config: new Versioned({ version: 1, schema }), test },
      draft: { url: "" },
      stored: undefined,
    });
    expect(result.ok).toBe(false);
    expect(result.details).toContain("url");
    expect(test).not.toHaveBeenCalled();
  });

  it("reports nothing to test when neither a draft nor a stored config exists", async () => {
    const result = await runStrategyTest({
      strategy: { config: new Versioned({ version: 1, schema }), test: async () => ({ ok: true, message: "x" }) },
      draft: undefined,
      stored: undefined,
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("Nothing to test");
  });

  it("turns a throwing hook into a failed result with the error as detail", async () => {
    const result = await runStrategyTest({
      strategy: {
        config: new Versioned({ version: 1, schema }),
        test: async () => {
          throw new Error("ECONNREFUSED");
        },
      },
      draft: { url: "u" },
      stored: undefined,
    });
    expect(result.ok).toBe(false);
    expect(result.details).toBe("ECONNREFUSED");
  });

  it("keeps the hook's own failure message and details", async () => {
    const result = await runStrategyTest({
      strategy: {
        config: new Versioned({ version: 1, schema }),
        test: async () => ({ ok: false, message: "Bind rejected.", details: "49 Invalid credentials" }),
      },
      draft: { url: "u" },
      stored: undefined,
    });
    expect(result).toMatchObject({ ok: false, message: "Bind rejected.", details: "49 Invalid credentials" });
  });

  it("says so when the strategy has no test", async () => {
    const result = await runStrategyTest({
      strategy: { config: new Versioned({ version: 1, schema }) },
      draft: { url: "u" },
      stored: undefined,
    });
    expect(result.ok).toBe(false);
  });
});
