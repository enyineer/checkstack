import { describe, expect, it } from "bun:test";
import {
  assertQualifiedBy,
  isQualifiedBy,
  parseQualifiedId,
  qualifiedIdSchema,
  qualifyId,
} from "./qualified-id";

describe("qualified ids", () => {
  it("qualifies and parses at the first dot", () => {
    expect(qualifyId({ pluginId: "slo", localId: "burn.fast" })).toBe(
      "slo.burn.fast",
    );
    expect(parseQualifiedId({ id: "slo.burn.fast" })).toEqual({
      pluginId: "slo",
      localId: "burn.fast",
    });
  });

  it("rejects ids without an owner or local part", () => {
    expect(parseQualifiedId({ id: "memory" })).toBeUndefined();
    expect(parseQualifiedId({ id: ".x" })).toBeUndefined();
    expect(parseQualifiedId({ id: "x." })).toBeUndefined();
    expect(() => qualifyId({ pluginId: "a.b", localId: "x" })).toThrow();
    expect(() => qualifyId({ pluginId: "a", localId: "" })).toThrow();
  });

  it("validates the wire shape", () => {
    expect(qualifiedIdSchema.safeParse("a.b").success).toBe(true);
    expect(qualifiedIdSchema.safeParse("ab").success).toBe(false);
    expect(qualifiedIdSchema.safeParse("a b.c").success).toBe(false);
  });

  it("detects the owner prefix", () => {
    expect(isQualifiedBy({ id: "embed.health", pluginId: "embed" })).toBe(true);
    expect(isQualifiedBy({ id: "embedx.health", pluginId: "embed" })).toBe(
      false,
    );
  });

  describe("assertQualifiedBy", () => {
    it("accepts the plugin's own namespace", () => {
      expect(() =>
        assertQualifiedBy({
          id: "mine.widget",
          pluginId: "mine",
          kind: "widget",
        }),
      ).not.toThrow();
    });

    it("rejects a spoofed foreign namespace, naming the plugin and the owner", () => {
      expect(() =>
        assertQualifiedBy({
          id: "healthcheck.health",
          pluginId: "evil",
          kind: "embed widget",
        }),
      ).toThrow(
        /Plugin 'evil': embed widget id "healthcheck.health" is in the namespace of plugin 'healthcheck'/,
      );
    });

    it("rejects an unqualified id", () => {
      expect(() =>
        assertQualifiedBy({ id: "health", pluginId: "evil", kind: "command" }),
      ).toThrow(/must be qualified as "evil\.<id>"/);
    });

    it("allows a declared alias namespace only", () => {
      expect(() =>
        assertQualifiedBy({
          id: "statuspage.system",
          pluginId: "status-page",
          kind: "widget",
          allowedNamespaces: ["statuspage"],
        }),
      ).not.toThrow();
      expect(() =>
        assertQualifiedBy({
          id: "other.system",
          pluginId: "status-page",
          kind: "widget",
          allowedNamespaces: ["statuspage"],
        }),
      ).toThrow();
    });
  });
});
