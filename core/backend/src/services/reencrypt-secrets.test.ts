import { afterAll, afterEach, beforeEach, describe, expect, it } from "bun:test";
import { decrypt, encrypt } from "@checkstack/backend-api/host";
import { reencryptAllSecrets, rotateStoredValue } from "./reencrypt-secrets";

const OLD_KEY = "11".repeat(32);
const NEW_KEY = "22".repeat(32);
const saved = {
  key: process.env.ENCRYPTION_MASTER_KEY,
  previous: process.env.ENCRYPTION_MASTER_KEY_PREVIOUS,
};

const useKeys = ({ key, previous }: { key?: string; previous?: string }) => {
  if (key === undefined) delete process.env.ENCRYPTION_MASTER_KEY;
  else process.env.ENCRYPTION_MASTER_KEY = key;
  if (previous === undefined) delete process.env.ENCRYPTION_MASTER_KEY_PREVIOUS;
  else process.env.ENCRYPTION_MASTER_KEY_PREVIOUS = previous;
};

describe("rotateStoredValue", () => {
  beforeEach(() => useKeys({ key: OLD_KEY }));
  afterEach(() => useKeys({ key: OLD_KEY }));
  afterAll(() => useKeys(saved));

  it("moves a value to the new key", () => {
    const stored = encrypt("value");
    useKeys({ key: NEW_KEY, previous: OLD_KEY });
    const rotated = rotateStoredValue({ value: stored, type: "text" });
    expect(rotated.failed).toBe(false);
    useKeys({ key: NEW_KEY });
    expect(decrypt(rotated.value)).toBe("value");
  });

  it("moves ciphertext anywhere in JSON and leaves the rest of the text alone", () => {
    const [a, b] = [encrypt("a"), encrypt("b")];
    const before = String.raw`{"id": 12345678901234567890, "text": "quote \" and \\", "a": "${a}", "list": [{"b": "${b}"}]}`;
    useKeys({ key: NEW_KEY, previous: OLD_KEY });
    const { value, failed } = rotateStoredValue({ value: before, type: "jsonb" });
    expect(failed).toBe(false);
    useKeys({ key: NEW_KEY });
    const parsed = JSON.parse(value) as { a: string; list: { b: string }[] };
    expect(decrypt(parsed.a)).toBe("a");
    expect(decrypt(parsed.list[0].b)).toBe("b");
    expect(value.replace(parsed.a, a).replace(parsed.list[0].b, b)).toBe(before);
  });

  it("reports a value no key opens, and leaves it and plain text alone", () => {
    useKeys({ key: "99".repeat(32) });
    const orphan = encrypt("orphan");
    useKeys({ key: NEW_KEY, previous: OLD_KEY });
    expect(rotateStoredValue({ value: orphan, type: "text" })).toEqual({
      value: orphan,
      failed: true,
    });
    expect(rotateStoredValue({ value: "a:b:c", type: "text" })).toEqual({
      value: "a:b:c",
      failed: false,
    });
  });
});

describe("reencryptAllSecrets", () => {
  afterAll(() => useKeys(saved));

  it("does not report completion when a row changed while it ran", async () => {
    useKeys({ key: OLD_KEY });
    const stored = encrypt("value");
    useKeys({ key: NEW_KEY, previous: OLD_KEY });
    const updates: string[] = [];
    const result = await reencryptAllSecrets({
      client: {
        query: async (text: string) => {
          if (text.startsWith("SELECT to_")) return { rows: [{ present: true }], rowCount: 1 };
          if (text.startsWith("UPDATE")) {
            updates.push(text);
            // Somebody else wrote the row, so the guarded update matches none.
            return { rows: [], rowCount: 0 };
          }
          return { rows: [{ k0: "row-1", k1: "row-1", value: JSON.stringify(stored) }], rowCount: 1 };
        },
      },
    });
    expect(updates.length).toBeGreaterThan(0);
    expect(result.complete).toBe(false);
    expect(result.columns.flatMap((column) => column.changed).length).toBe(updates.length);
  });
});
