/**
 * Contract mistakes no type and no boot check catches: they lose data later.
 */
import {
  qualifyResourceType,
  type AccessRule,
  type ProcedureMetadata,
} from "@checkstack/common";
import { z } from "zod";
import type { LoadedModule } from "./contracts";

const DOCS = "https://enyineer.github.io/checkstack/developer-guide";

interface ContractProcedure {
  name: string;
  meta: Partial<ProcedureMetadata>;
  input: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** The procedures of every contract a module exports, each once. */
function proceduresOf({ module }: { module: LoadedModule }): ContractProcedure[] {
  const seen = new Set<unknown>();
  const found: ContractProcedure[] = [];
  for (const exported of Object.values(module)) {
    if (!isRecord(exported)) continue;
    for (const [name, procedure] of Object.entries(exported)) {
      const orpc = isRecord(procedure) ? procedure["~orpc"] : undefined;
      if (!isRecord(orpc) || !isRecord(orpc.meta) || seen.has(orpc.meta)) continue;
      seen.add(orpc.meta);
      found.push({
        name,
        meta: orpc.meta as Partial<ProcedureMetadata>,
        input: orpc.inputSchema,
      });
    }
  }
  return found;
}

/** The object behind `.optional()`, `.nullable()` and `.default()`. */
function objectOf(schema: unknown): z.ZodObject | undefined {
  let current = schema;
  while (
    current instanceof z.ZodOptional ||
    current instanceof z.ZodNullable ||
    current instanceof z.ZodDefault
  ) {
    current = current.def.innerType;
  }
  return current instanceof z.ZodObject ? current : undefined;
}

/** The input field a REST-style update carries its changes in. */
const CHANGES = new Set(["data", "body", "patch", "changes"]);

/** Whether a missing value is replaced by one. */
function fillsIn({ field }: { field: z.ZodType }): boolean {
  const probe = z.object({ value: field }).safeParse({});
  return probe.success && probe.data.value !== undefined;
}

/**
 * The fields of an update a missing value is filled in for, at the top level
 * and in the object that carries the changes. Deeper objects are values of
 * their own: whoever sends one replaces it as a whole.
 */
function defaultedFields({ schema }: { schema: z.ZodObject }): string[] {
  const filled = ({ object, prefix }: { object: z.ZodObject; prefix: string }) =>
    Object.entries(object.shape as Record<string, unknown>)
      .filter(
        ([, field]) =>
          field instanceof z.ZodType && fillsIn({ field }),
      )
      .map(([key]) => `${prefix}${key}`);
  return [
    ...filled({ object: schema, prefix: "" }),
    ...Object.entries(schema.shape as Record<string, unknown>).flatMap(([key, field]) => {
      const nested = CHANGES.has(key) ? objectOf(field) : undefined;
      return nested ? filled({ object: nested, prefix: `${key}.` }) : [];
    }),
  ];
}

/**
 * An update that names one object by id and whose input fills in defaults: a
 * caller who changes one field silently resets the others. `.partial()` does
 * not help, zod applies a default to a missing optional field too.
 */
export function auditUpdateDefaults({ module }: { module: LoadedModule }): string[] {
  return proceduresOf({ module }).flatMap(({ name, meta, input }) => {
    if (!/^(?:update|edit|patch)[A-Z]/.test(name)) return [];
    if (meta.instanceAccess?.by !== "id") return [];
    const schema = objectOf(input);
    const fields = schema ? defaultedFields({ schema }) : [];
    if (fields.length === 0) return [];
    return [
      `${name}: the input fills in a default for ${fields.map((field) => `\`${field}\``).join(", ")}, so an update that leaves it out overwrites the stored value. \`.partial()\` keeps the defaults: declare the update schema's fields yourself, each \`.optional()\` and without \`.default()\`.`,
    ];
  });
}

/**
 * A procedure that deletes a team-scoped object without saying so: the grants
 * that point at the object stay behind.
 */
export function auditTeamScopedDeletes({ module }: { module: LoadedModule }): string[] {
  return proceduresOf({ module }).flatMap(({ name, meta }) => {
    if (!/^delete(?:[A-Z]|$)/.test(name) || meta.deletes) return [];
    const access = meta.instanceAccess;
    if (access?.by !== "id") return [];
    const rule = (meta.access as readonly AccessRule[] | undefined)?.[0];
    if (!rule) return [];
    // `deleteWidget` on the rule of `widget`; a delete of something INSIDE the
    // object (`deleteIncidentUpdate`) leaves the object and its grants alone.
    const noun = rule.resource.replaceAll(/[-_]/g, "").toLowerCase();
    const target = name.slice("delete".length).toLowerCase();
    if (target !== "" && target !== noun) return [];
    const type = qualifyResourceType(rule.pluginId, rule.resource);
    return [
      `${name}: it deletes a \`${type}\`, which teams can be granted, without declaring it, so its grants outlive it. Add \`deletes: { resourceType: <the resource>.type, idParam: ${JSON.stringify(access.param)} }\` to the procedure. See ${DOCS}/backend/teams/.`,
    ];
  });
}
