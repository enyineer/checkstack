/**
 * Repo guard: every setting a plugin asks a person for has an input. A field
 * whose schema the form cannot draw (for example one that lost its type) is
 * marked `data-unsupported-field`; this renders the real config form of every
 * registered plugin part and fails on such a mark, naming the field.
 */
import "../core/test-utils-frontend/src/setup";
import { describe, expect, test } from "bun:test";
import path from "node:path";
import { toJsonSchema, Versioned } from "../core/common/src/index.ts";
import { unsupportedFormFields } from "../core/test-utils-frontend/src/unsupported-form-fields.tsx";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";

type Schema = Parameters<typeof toJsonSchema>[0];

/** The parts of a definition that a person fills in. */
const FORM_KEYS = ["config", "userConfig", "layoutConfig", "configSchema", "address"];

function formsOf({ definition, key }: { definition: unknown; key: string }) {
  const found: { key: string; schema: Schema }[] = [];
  if (typeof definition !== "object" || definition === null) return found;
  const record = definition as Record<string, unknown>;
  for (const name of FORM_KEYS) {
    const value = record[name] instanceof Versioned ? record[name].schema : record[name];
    if (typeof value === "object" && value !== null && "_zod" in value) {
      found.push({ key: `${key}:${name}`, schema: value as Schema });
    }
  }
  for (const nested of ["team", "personal"]) {
    found.push(...formsOf({ definition: record[nested], key: `${key}:${nested}` }));
  }
  return found;
}

describe("config forms", () => {
  test("every setting of every plugin has an input", async () => {
    const { definitions } = await captureRegistrations({ root: path.join(import.meta.dir, "..") });
    const forms = definitions.flatMap(({ pluginId, id, definition }) =>
      formsOf({ definition, key: `${pluginId}.${id}` }),
    );
    expect(forms.length).toBeGreaterThan(80);
    expect(forms.some(({ key }) => key.endsWith(":userConfig"))).toBe(true);
    const missing = forms.flatMap(({ key, schema }) =>
      unsupportedFormFields({ schema: toJsonSchema(schema) }).map((field) => `${key} > ${field}`),
    );
    expect(missing).toEqual([]);
  }, 60_000);
});
