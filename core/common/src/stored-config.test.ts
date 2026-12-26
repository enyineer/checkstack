import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { parseConfigUpdate, parseStoredConfig } from "./stored-config";
import { Versioned } from "./config-versioning";

const schema = z.object({
  url: z.string().url(),
  name: z.string().max(5),
  port: z.number().max(100).default(80),
  tags: z.array(z.string().max(3)).default([]),
  nested: z.object({ note: z.string().max(4) }).default({ note: "x" }),
});

function run({ data }: { data: unknown }) {
  const calls: string[][] = [];
  const result = parseStoredConfig({
    schema,
    data,
    onBoundViolation: ({ paths }) => calls.push(paths),
  });
  return { result, calls };
}

describe("parseStoredConfig", () => {
  it("returns parsed data and does not report for a conforming value", () => {
    const { result, calls } = run({ data: { url: "https://a.test", name: "ok" } });
    expect(result.port).toBe(80);
    expect(calls).toHaveLength(0);
  });

  it("keeps over-bound values, applies defaults, reports once with every path", () => {
    const { result, calls } = run({
      data: {
        url: "https://a.test",
        name: "far-too-long",
        port: 500,
        tags: ["ok", "toolong"],
        nested: { note: "too long note" },
      },
    });
    expect(result.name).toBe("far-too-long");
    expect(result.port).toBe(500);
    expect(result.tags).toEqual(["ok", "toolong"]);
    expect(result.nested.note).toBe("too long note");
    expect(calls).toHaveLength(1);
    expect(calls[0].toSorted()).toEqual(
      ["name", "nested.note", "port", "tags.1"].toSorted(),
    );
  });

  it("treats a string format violation as a bound issue", () => {
    const { result, calls } = run({ data: { url: "not a url", name: "ok" } });
    // No stand-in exists for a failed format, so defaults around it cannot be
    // applied; the stored value is still returned and reported.
    expect(result.url).toBe("not a url");
    expect(calls[0]).toEqual(["url"]);
  });

  it("throws for a type-invalid value, even alongside a bound violation", () => {
    expect(() =>
      run({ data: { url: "https://a.test", name: 5 } }),
    ).toThrow();
    expect(() =>
      run({
        data: { url: "https://a.test", name: "far-too-long", port: "x" },
      }),
    ).toThrow();
  });

  it("throws for a missing required field", () => {
    expect(() => run({ data: { name: "ok" } })).toThrow();
  });

  it("Versioned.parseStoredAssumingV1 migrates then tolerates bounds", async () => {
    const versioned = new Versioned({ version: 1, schema });
    const paths: string[][] = [];
    const result = await versioned.parseStoredAssumingV1({
      rawData: { url: "https://a.test", name: "far-too-long" },
      onBoundViolation: ({ paths: p }) => paths.push(p),
    });
    expect(result.name).toBe("far-too-long");
    expect(paths).toEqual([["name"]]);
    // Writes (create/validate) still reject over-bound input.
    expect(() =>
      versioned.create({
        url: "https://a.test",
        name: "far-too-long",
        port: 80,
        tags: [],
        nested: { note: "x" },
      }),
    ).toThrow();
  });
});

describe("parseConfigUpdate", () => {
  const schema = z.object({
    timeout: z.number().int().max(100).default(10),
    host: z.string().min(1).max(5),
    mappings: z.array(z.object({ group: z.string().max(3) })).max(2).default([]),
  });

  it("accepts an unchanged value above a newer limit next to an edited field", () => {
    const stored = { timeout: 700, host: "db", mappings: [] };
    expect(parseConfigUpdate({ schema, data: { ...stored, host: "db2" }, stored })).toEqual({
      timeout: 700,
      host: "db2",
      mappings: [],
    });
  });

  it("rejects a NEW value above the limit and names only that field", () => {
    const stored = { timeout: 700, host: "db", mappings: [] };
    let issues: string[] = [];
    try {
      parseConfigUpdate({ schema, data: { ...stored, host: "too-long" }, stored });
    } catch (error) {
      issues = error instanceof z.ZodError ? error.issues.map((issue) => issue.path.join(".")) : [];
    }
    expect(issues).toEqual(["host"]);
    expect(() => parseConfigUpdate({ schema, data: { ...stored, timeout: 800 }, stored })).toThrow();
    expect(() => parseConfigUpdate({ schema, data: stored, stored: undefined })).toThrow();
  });

  it("follows a list item that moved, and lets an oversized list shrink but not grow", () => {
    const stored = { host: "db", mappings: [{ group: "a" }, { group: "admins" }, { group: "b" }] };
    const moved = { host: "db", mappings: [{ group: "admins" }, { group: "a" }, { group: "b" }] };
    expect(parseConfigUpdate({ schema, data: moved, stored }).mappings).toEqual(moved.mappings);
    expect(() =>
      parseConfigUpdate({
        schema,
        data: { host: "db", mappings: [...stored.mappings, { group: "c" }] },
        stored,
      }),
    ).toThrow();
  });

  it("still refuses a wrong type, even when it is stored", () => {
    const stored = { host: 5 };
    expect(() => parseConfigUpdate({ schema, data: stored, stored })).toThrow();
  });

  it("reads a stored fraction of a field that is an integer now", () => {
    expect(parseStoredConfig({ schema, data: { host: "db", timeout: 1.5 } }).timeout).toBe(1.5);
  });
});
