import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { z } from "zod";
import {
  collectConnectorSchemas,
  connectorShapes,
  type ConnectorSchema,
} from "./connector-schemas.logic.ts";

/**
 * Connector setup pages split a connector's config JSON Schema into its
 * declared sections (root `x-sections`, per-field `x-section`). This guards
 * every connector config a person fills in (notification strategies, sign-in
 * methods, integration connections, secrets backends):
 *
 *  1. each one declares its sections, and every visible field sits in one;
 *  2. only METADATA changed: with every title, description and `x-*` key
 *     stripped, the JSON Schema is identical to the snapshot in
 *     `scripts/__fixtures__/connector-schema-shapes.json`. Sections, labels and
 *     help never change what stored data is valid. If you change a connector's
 *     data shape on purpose (with a migration), regenerate the snapshot:
 *     `UPDATE_CONNECTOR_SCHEMA_SHAPES=1 bun run test scripts/connector-schema-sections.test.ts`.
 */

const SectionSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1).optional(),
});
const RootSchema = z.object({
  properties: z.record(z.string(), z.record(z.string(), z.unknown())),
  "x-sections": z.array(SectionSchema).optional(),
});

const FIXTURE = join(import.meta.dir, "__fixtures__", "connector-schema-shapes.json");

/** Problems of one schema's section declarations (empty when fine). */
function sectionProblems({ key, schema }: ConnectorSchema): string[] {
  const root = RootSchema.parse(schema);
  const fields = Object.entries(root.properties).filter(
    ([, property]) => property["x-hidden"] !== true,
  );
  // A connector with nothing to fill in (e.g. email & password sign-in) has
  // nothing to group.
  if (fields.length === 0) return [];
  const sections = root["x-sections"] ?? [];
  if (sections.length === 0) {
    return [`${key}: declares no x-sections (use defineForm with at least one titled section)`];
  }
  const problems: string[] = [];
  const declared = new Set(sections.map((section) => section.id));
  if (declared.size !== sections.length) problems.push(`${key}: duplicate section ids`);
  for (const section of sections) {
    if (section.description === undefined) {
      problems.push(`${key}: section "${section.id}" has no description`);
    }
  }
  const used = new Set<string>();
  for (const [name, property] of fields) {
    const section = property["x-section"];
    if (typeof section !== "string") {
      problems.push(`${key}: field "${name}" belongs to no section`);
      continue;
    }
    if (declared.has(section)) used.add(section);
    else problems.push(`${key}: field "${name}" names undeclared section "${section}"`);
  }
  for (const id of declared) {
    if (!used.has(id)) problems.push(`${key}: section "${id}" has no fields`);
  }
  return problems;
}

describe("connector config schemas", () => {
  test("every connector declares sections and each field belongs to one; only metadata differs from the snapshot", async () => {
    const schemas = await collectConnectorSchemas();
    // Guard against the harness silently capturing nothing.
    expect(schemas.length).toBeGreaterThanOrEqual(30);

    expect(schemas.flatMap((entry) => sectionProblems(entry))).toEqual([]);

    const shapes = connectorShapes({ schemas });
    if (process.env.UPDATE_CONNECTOR_SCHEMA_SHAPES === "1") {
      await Bun.write(FIXTURE, `${JSON.stringify(shapes, null, 2)}\n`);
    }
    const snapshot: unknown = await Bun.file(FIXTURE).json();
    expect(shapes).toEqual(snapshot as Record<string, unknown>);
  }, 240_000);
});
