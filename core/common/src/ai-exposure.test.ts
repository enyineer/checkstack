import { describe, expect, it } from "bun:test";
import {
  extractAiToolPlaceholders,
  isAiExposureRequired,
  replaceAiToolPlaceholders,
  resolveAiToolPlaceholders,
} from "./ai-exposure";

describe("resolveAiToolPlaceholders", () => {
  const known = new Map([["incident.list", "incident_list"]]);
  const resolve = (name: string) => known.get(name);

  it("replaces known placeholders", () => {
    const result = resolveAiToolPlaceholders({
      text: "Use {{tool:incident.list}} first, then {{tool:incident.list}}.",
      resolve,
    });
    expect(result.text).toBe("Use incident_list first, then incident_list.");
    expect(result.unresolved).toEqual([]);
  });

  it("reports unresolved names once and leaves them in place", () => {
    const result = resolveAiToolPlaceholders({
      text: "{{tool:nope.x}} and {{tool:nope.x}} and {{tool:incident.list}}",
      resolve,
    });
    expect(result.text).toBe(
      "{{tool:nope.x}} and {{tool:nope.x}} and incident_list",
    );
    expect(result.unresolved).toEqual(["nope.x"]);
  });

  it("returns text without placeholders unchanged", () => {
    expect(resolveAiToolPlaceholders({ text: "plain", resolve }).text).toBe(
      "plain",
    );
  });
});

describe("extractAiToolPlaceholders", () => {
  it("lists distinct names", () => {
    expect(
      extractAiToolPlaceholders({
        text: "{{tool:a.b}} {{tool:c.d}} {{tool:a.b}}",
      }),
    ).toEqual(["a.b", "c.d"]);
  });
});

describe("isAiExposureRequired", () => {
  it("requires exposure for public, authenticated and user", () => {
    for (const userType of ["public", "authenticated", "user"] as const) {
      expect(isAiExposureRequired({ userType })).toBe(true);
    }
  });
  it("does not require it for service or anonymous", () => {
    for (const userType of ["service", "anonymous"] as const) {
      expect(isAiExposureRequired({ userType })).toBe(false);
    }
  });
});

describe("placeholder matching on adversarial input", () => {
  // CodeQL js/polynomial-redos: a name pattern that allowed `{` / `:` let
  // overlapping `{{tool:` candidates backtrack into each other (quadratic).
  const hostile = "{{tool:" + "{{tool:!".repeat(50_000);

  it("stays linear and finds nothing in overlapping candidates", () => {
    const started = performance.now();
    expect(extractAiToolPlaceholders({ text: hostile })).toEqual([]);
    expect(
      replaceAiToolPlaceholders({ text: hostile, replace: () => "X" }),
    ).toBe(hostile);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("still matches a valid placeholder after a broken one", () => {
    expect(
      extractAiToolPlaceholders({ text: "{{tool:{{tool:incident.list}}" }),
    ).toEqual(["incident.list"]);
  });

  it("rejects names with characters outside the tool-name alphabet", () => {
    expect(
      extractAiToolPlaceholders({ text: "{{tool:a b}} {{tool:a}b}} {{tool:}}" }),
    ).toEqual([]);
  });

  it("matches hyphenated and underscored names", () => {
    expect(
      extractAiToolPlaceholders({ text: "{{tool:my-plugin.do_it}}" }),
    ).toEqual(["my-plugin.do_it"]);
  });
});
