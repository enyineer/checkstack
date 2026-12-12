import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { z } from "zod";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";
import { toJsonSchema } from "../core/common/src/schema-utils.ts";
import { auditFormSchema } from "./check-form-hints.logic.ts";

/**
 * Guard 1 (critic-3 section 5): every config schema a plugin registers on an
 * extension point (strategies, collectors, notification and auth strategies,
 * integration providers, telemetry sources, status widgets, secrets backends,
 * GitOps providers, automation actions and triggers) round-trips to JSON
 * Schema and carries the form hints SchemaForm needs: a label, enum labels and
 * `field.duration` for time spans.
 *
 * Strict: every registered schema is clean, so any finding fails. Fix it with
 * `field.*` (`field.enum` labels, `field.duration`, a `label`).
 */

/** The definition keys that hold a user-edited config schema. */
const CONFIG_KEYS = ["config", "configSchema", "userConfig", "layoutConfig"] as const;

function isZodSchema(value: unknown): value is z.ZodType {
  return typeof value === "object" && value !== null && "_zod" in value;
}

/** A config schema: a zod schema or a `Versioned` carrying one. */
function configSchemaOf(value: unknown): z.ZodType | undefined {
  if (isZodSchema(value)) return value;
  if (typeof value === "object" && value !== null && "schema" in value) {
    const inner = (value as { schema: unknown }).schema;
    if (isZodSchema(inner)) return inner;
  }
  return undefined;
}

describe("registered config schemas carry form hints", () => {
  test("no form-hint findings", async () => {
    const root = join(import.meta.dir, "..");
    const captured = await captureRegistrations({ root, afterPluginsReady: true });
    const findings = new Set<string>();
    let audited = 0;
    for (const { pluginId, id, definition } of captured.definitions) {
      if (typeof definition !== "object" || definition === null) continue;
      for (const key of CONFIG_KEYS) {
        const schema = configSchemaOf((definition as Record<string, unknown>)[key]);
        if (!schema) continue;
        const owner = `${pluginId}.${id}:${key}`;
        let jsonSchema: Record<string, unknown>;
        try {
          jsonSchema = toJsonSchema(schema, { io: "input" });
        } catch {
          findings.add(`${owner}#:json-schema`);
          continue;
        }
        audited++;
        for (const finding of auditFormSchema({ owner, jsonSchema })) {
          findings.add(finding.id);
        }
      }
    }
    // The harness must actually see the registries.
    expect(audited).toBeGreaterThan(40);

    expect([...findings].toSorted()).toEqual([]);
  }, 120_000);
});
