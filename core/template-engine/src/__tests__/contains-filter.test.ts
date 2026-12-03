import { describe, expect, it } from "bun:test";
import { parseCondition } from "../parser";
import { evaluateBoolean } from "../renderer";
import { createDefaultFilterRegistry } from "../filters";

const filters = createDefaultFilterRegistry();

function evalBool(src: string, scope: Record<string, unknown>): boolean {
  return evaluateBoolean(parseCondition(src), scope, { filters });
}

describe("contains filter", () => {
  it("matches a substring of a string", () => {
    expect(evalBool('title | contains("db")', { title: "prod-db-01" })).toBe(
      true,
    );
    expect(evalBool('title | contains("web")', { title: "prod-db-01" })).toBe(
      false,
    );
  });

  it("checks array membership with loose equality", () => {
    expect(evalBool('tags | contains("a")', { tags: ["a", "b"] })).toBe(true);
    expect(evalBool("ids | contains(2)", { ids: [1, 2] })).toBe(true);
    expect(evalBool('ids | contains("2")', { ids: [1, 2] })).toBe(true);
    expect(evalBool('tags | contains("z")', { tags: ["a"] })).toBe(false);
  });

  it("is false (never throws) for missing or non-collection values", () => {
    expect(evalBool('missing | contains("a")', {})).toBe(false);
    expect(evalBool('n | contains("1")', { n: 1 })).toBe(false);
    expect(evalBool("s | contains(null)", { s: "null" })).toBe(false);
  });

  it("composes with && / ! when parenthesized", () => {
    const scope = { title: "prod-db", severity: "high" };
    expect(
      evalBool('(title | contains("db")) && severity == "high"', scope),
    ).toBe(true);
    expect(evalBool('!(title | contains("db"))', scope)).toBe(false);
  });
});
