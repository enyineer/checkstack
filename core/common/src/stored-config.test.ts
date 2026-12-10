import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { parseStoredConfig } from "./stored-config";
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
