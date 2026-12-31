import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Glob } from "bun";
import { z } from "zod";
import { CALL_FACT_KEYS } from "../core/common/src/index";
import { VOICE_TEMPLATE_VARIABLES } from "../core/voice-common/src/index";

/**
 * The phone call assistant finds the system or problem of a call by name when
 * it has no id (`callAssistantNameLookup`). The lookup names fields as strings,
 * so a renamed field would silently find nothing, and the assistant would then
 * answer from whatever else it reads (once: the start time of another anomaly).
 */

const ROOT = join(import.meta.dir, "..");

const LookupSchema = z.object({
  fact: z.string(),
  variable: z.string(),
  input: z.string(),
  items: z.string(),
  id: z.string(),
  name: z.string(),
});
const ProcedureSchema = z.object({
  "~orpc": z.object({
    meta: z.object({
      ai: z.object({ callAssistantNameLookup: LookupSchema }),
    }),
    inputSchema: z.instanceof(z.ZodType),
    outputSchema: z.instanceof(z.ZodType),
  }),
});
const ContractSchema = z.object({
  pluginId: z.string(),
  contract: z.record(z.string(), z.unknown()),
});

async function lookups() {
  const found = new Map<string, z.infer<typeof ProcedureSchema>["~orpc"]>();
  for (const pattern of ["core/*-common/src/index.ts", "plugins/*-common/src/index.ts"])
    for (const file of new Glob(pattern).scanSync(ROOT)) {
      const module: Record<string, unknown> = await import(join(ROOT, file));
      for (const value of Object.values(module)) {
        const definition = ContractSchema.safeParse(value);
        if (!definition.success) continue;
        for (const [name, procedure] of Object.entries(definition.data.contract)) {
          const parsed = ProcedureSchema.safeParse(procedure);
          if (parsed.success)
            found.set(`${definition.data.pluginId}.${name}`, parsed.data["~orpc"]);
        }
      }
    }
  return found;
}

const JsonObjectSchema = z.object({
  properties: z.record(z.string(), z.unknown()),
});
const fieldsOf = (schema: unknown) =>
  JsonObjectSchema.parse(schema).properties;
const jsonOf = ({ schema, io }: { schema: z.ZodType; io: "input" | "output" }) =>
  z.toJSONSchema(schema, { io, unrepresentable: "any", reused: "inline" });

describe("finding what a call is about by name", () => {
  test("every fact has exactly one lookup, and it names fields that exist", async () => {
    const found = await lookups();
    const facts = [...found.values()].map(
      ({ meta }) => meta.ai.callAssistantNameLookup.fact,
    );
    expect(facts.toSorted()).toEqual([...CALL_FACT_KEYS].toSorted());
    for (const { meta, inputSchema, outputSchema } of found.values()) {
      const lookup = meta.ai.callAssistantNameLookup;
      expect(VOICE_TEMPLATE_VARIABLES.map(({ name }) => name as string)).toContain(lookup.variable);
      expect(Object.keys(fieldsOf(jsonOf({ schema: inputSchema, io: "input" })))).toContain(
        lookup.input,
      );
      const rows = z
        .object({ items: z.unknown() })
        .parse(fieldsOf(jsonOf({ schema: outputSchema, io: "output" }))[lookup.items]);
      const row = Object.keys(fieldsOf(rows.items));
      expect(row).toContain(lookup.id);
      expect(row).toContain(lookup.name);
    }
  }, 60_000);
});
