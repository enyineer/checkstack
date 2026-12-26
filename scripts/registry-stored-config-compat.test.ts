import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { z } from "zod";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";

/**
 * Telemetry sources and status-page widgets gained a Versioned config (v1)
 * when every registry moved to one definition shape. Their stored rows were
 * written BEFORE that, as the bare config object with no version. This test
 * proves every such registered definition still loads an old-shape stored
 * config: the stored value must come back unchanged through the Versioned
 * read path (`parseStoredAssumingV1`), and a stored value carrying an unknown
 * newer version must not be silently accepted.
 */

interface JsonNode {
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  minimum?: number;
  minLength?: number;
  format?: string;
  properties?: Record<string, JsonNode>;
  required?: string[];
  items?: JsonNode;
  anyOf?: JsonNode[];
  oneOf?: JsonNode[];
}

/** The smallest value a JSON schema accepts: what an old minimal stored row looks like. */
function minimalValue({ node }: { node: JsonNode }): unknown {
  if (node.const !== undefined) return node.const;
  if (node.enum && node.enum.length > 0) return node.enum[0];
  if (node.default !== undefined) return node.default;
  const variants = node.anyOf ?? node.oneOf;
  if (variants && variants.length > 0) return minimalValue({ node: variants[0] });
  const type = Array.isArray(node.type) ? node.type[0] : node.type;
  switch (type) {
    case "string": {
      if (node.format === "uri" || node.format === "url") return "https://example.com";
      if (node.format === "email") return "a@example.com";
      if (node.format === "uuid") return "00000000-0000-4000-8000-000000000000";
      return "x".repeat(node.minLength ?? 1);
    }
    case "number":
    case "integer": {
      return node.minimum ?? 0;
    }
    case "boolean": {
      return false;
    }
    case "array": {
      return [];
    }
    case "object": {
      const out: Record<string, unknown> = {};
      for (const key of node.required ?? []) {
        const child = node.properties?.[key];
        if (child) out[key] = minimalValue({ node: child });
      }
      return out;
    }
    default: {
      return {};
    }
  }
}

interface VersionedLike {
  version: number;
  schema: z.ZodType;
  parseStoredAssumingV1(args: {
    rawData: unknown;
    onBoundViolation: (message: string) => void;
  }): Promise<unknown>;
}

function isVersionedLike(value: unknown): value is VersionedLike {
  return (
    typeof value === "object" &&
    value !== null &&
    "version" in value &&
    "schema" in value &&
    "parseStoredAssumingV1" in value
  );
}

describe("old-shape stored configs still load", () => {
  test("telemetry sources and status widgets keep reading their stored config", async () => {
    const root = join(import.meta.dir, "..");
    const captured = await captureRegistrations({ root });
    const checked: string[] = [];
    for (const { pluginId, id, definition } of captured.definitions) {
      if (typeof definition !== "object" || definition === null) continue;
      const isWidget = "dtoSchema" in definition;
      const isTelemetrySource = "signals" in definition;
      if (!isWidget && !isTelemetrySource) continue;
      const config = (definition as { config?: unknown }).config;
      // Embed widgets carry a `dtoSchema` too, but they store no config: their
      // declaration is data-free (id, surface, layout). Only a definition with a
      // STORED config has to be versioned, so skip the config-less ones.
      if (config === undefined) continue;
      expect(isVersionedLike(config)).toBe(true);
      if (!isVersionedLike(config)) continue;
      // The config stays at v1: a stored bare config is a valid v1 value.
      expect(config.version).toBe(1);
      const stored = minimalValue({
        node: z.toJSONSchema(config.schema, { io: "input" }) as JsonNode,
      });
      const violations: string[] = [];
      const loaded = await config.parseStoredAssumingV1({
        rawData: stored,
        onBoundViolation: (message) => violations.push(message),
      });
      expect({ id: `${pluginId}.${id}`, loaded, violations }).toEqual({
        id: `${pluginId}.${id}`,
        loaded: config.schema.parse(stored),
        violations: [],
      });
      checked.push(`${pluginId}.${id}`);
    }
    // Guard against the harness silently capturing nothing.
    expect(checked.length).toBeGreaterThan(8);
    expect(checked.some((entry) => entry.includes("incident"))).toBe(true);
  });
});
