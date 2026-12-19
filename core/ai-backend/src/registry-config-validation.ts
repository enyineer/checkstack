import { z } from "zod";
import {
  getRegistryConfigHint,
  isSecretSchema,
  type RegistryConfigHint,
} from "@checkstack/common";
import type {
  ConfigRegistryValidator,
  Versioned,
} from "@checkstack/backend-api";
import type { ToolValidationIssue } from "@checkstack/ai-backend-api";

/**
 * Validation of the opaque plugin configs a contract input carries
 * (`registryConfig` markers): the generated dry run checks each one against
 * the schema of the part it names, so the model learns about a wrong field
 * BEFORE the user confirms the card, with every issue at once.
 */

/** Path segment standing for "every item" of an array on the way to a config. */
export const ARRAY_ITEMS = "*";

/** One `registryConfig` field of a procedure input. */
export interface RegistryConfigField {
  /**
   * Path of the config value from the input root. An {@link ARRAY_ITEMS}
   * segment stands for every item of an array (a layout's blocks).
   */
  path: string[];
  hint: RegistryConfigHint;
}

/** Looks up the validator of a registry id. */
export interface RegistryConfigValidators {
  get(registryId: string): ConfigRegistryValidator | undefined;
}

const WRAPPER_TYPES = new Set([
  "optional",
  "nullable",
  "default",
  "prefault",
  "readonly",
  "catch",
]);

function defOf(schema: z.ZodType): { type: string; innerType?: z.ZodType } {
  return (schema as unknown as { _zod: { def: { type: string; innerType?: z.ZodType } } })
    ._zod.def;
}

function unwrap(schema: z.ZodType): z.ZodType {
  let current = schema;
  for (let depth = 0; depth < 16; depth++) {
    const def = defOf(current);
    if (!WRAPPER_TYPES.has(def.type) || def.innerType === undefined) break;
    current = def.innerType;
  }
  return current;
}

function objectShape(schema: z.ZodType): Record<string, z.ZodType> | undefined {
  const inner = unwrap(schema);
  if (defOf(inner).type !== "object") return undefined;
  return (inner as unknown as z.ZodObject).shape as Record<string, z.ZodType>;
}

/** The item schema of an array (through wrappers and refinements), if any. */
function arrayElement(schema: z.ZodType): z.ZodType | undefined {
  const inner = unwrap(schema);
  const def = defOf(inner) as { type: string; element?: z.ZodType };
  return def.type === "array" ? def.element : undefined;
}

/** Every `registryConfig` field of an input schema (nested objects included). */
export function collectRegistryConfigFields({
  schema,
}: {
  schema: z.ZodType | undefined;
}): RegistryConfigField[] {
  const fields: RegistryConfigField[] = [];
  const visit = (node: z.ZodType, path: string[], depth: number): void => {
    if (depth > 8) return;
    const element = arrayElement(node);
    if (element) {
      visit(element, [...path, ARRAY_ITEMS], depth + 1);
      return;
    }
    const shape = objectShape(node);
    if (!shape) return;
    for (const [key, child] of Object.entries(shape)) {
      const hint = getRegistryConfigHint(child);
      if (hint) {
        fields.push({ path: [...path, key], hint });
        continue;
      }
      visit(child, [...path, key], depth + 1);
    }
  };
  if (schema) visit(schema, [], 0);
  return fields;
}

function readPath(root: unknown, path: readonly string[]): unknown {
  let current = root;
  for (const segment of path) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The concrete paths a (possibly wildcard) config path names in an input:
 * every {@link ARRAY_ITEMS} segment becomes each index of the array there.
 */
export function expandConfigPaths({
  input,
  path,
}: {
  input: unknown;
  path: readonly string[];
}): string[][] {
  const star = path.indexOf(ARRAY_ITEMS);
  if (star === -1) return [[...path]];
  const items = readPath(input, path.slice(0, star));
  if (!Array.isArray(items)) return [];
  return items.flatMap((_item, index) =>
    expandConfigPaths({
      input,
      path: [...path.slice(0, star), String(index), ...path.slice(star + 1)],
    }),
  );
}

/**
 * The schema a config is checked against: optional fields for a patch, and an
 * optional secret when the update keeps the stored one.
 */
function effectiveSchema({
  schema,
  hint,
}: {
  schema: z.ZodType;
  hint: RegistryConfigHint;
}): z.ZodType {
  const shape = objectShape(schema);
  if (!shape) return schema;
  if (hint.mode === "patch") {
    return z.object(
      Object.fromEntries(
        Object.entries(shape).map(([key, child]) => [key, child.optional()]),
      ),
    );
  }
  if (!hint.secretsKept) return schema;
  return z.object(
    Object.fromEntries(
      Object.entries(shape).map(([key, child]) => [
        key,
        isSecretSchema(child) ? child.optional() : child,
      ]),
    ),
  );
}

function listForFix(values: readonly string[]): string {
  if (values.length === 0) return "none are registered";
  const shown = values.slice(0, 20).map((value) => `"${value}"`);
  return values.length > shown.length
    ? `${shown.join(", ")} and ${values.length - shown.length} more`
    : shown.join(", ");
}

/** A fix sentence for one zod issue of a part config. */
function fixFor({
  issue,
  partLabel,
}: {
  issue: z.core.$ZodIssue;
  partLabel: string;
}): string {
  switch (issue.code) {
    case "invalid_type": {
      return `Set it to a value of type ${issue.expected}, as the ${partLabel} config schema requires.`;
    }
    case "invalid_value": {
      return `Use one of: ${listForFix(issue.values.map(String))}.`;
    }
    case "too_small":
    case "too_big": {
      return "Change the value to fit the limit.";
    }
    case "invalid_format": {
      return `Write it in the ${issue.format} format.`;
    }
    default: {
      return `Correct the value to match the ${partLabel} config schema.`;
    }
  }
}

/**
 * True when `value` fails the part's CURRENT schema but is a valid config of an
 * older version: the part's migration chain carries it to the current shape,
 * which then passes. Only a part with migrations (version above 1) can accept
 * an older shape; a failing migration means the value is simply invalid.
 */
async function acceptsOlderShape({
  versioned,
  value,
  checkSchema,
}: {
  versioned: Versioned<unknown> | undefined;
  value: Record<string, unknown>;
  checkSchema: z.ZodType;
}): Promise<boolean> {
  if (versioned === undefined || versioned.version <= 1) return false;
  try {
    const migrated = await versioned.migrateRecord({ version: 1, data: value });
    return checkSchema.safeParse(migrated.data).success;
  } catch {
    return false;
  }
}

/**
 * Validate every `registryConfig` field of a (base-validated) procedure input
 * against the part schema its validator resolves. Returns every issue; an
 * empty list means the configs are valid or cannot be checked (no validator
 * or no type to check against: the base validation reports a missing type).
 */
export async function validateRegistryConfigs({
  fields,
  input,
  validators,
}: {
  fields: readonly RegistryConfigField[];
  input: unknown;
  validators: RegistryConfigValidators;
}): Promise<ToolValidationIssue[]> {
  const issues: ToolValidationIssue[] = [];
  const concrete = fields.flatMap(({ path, hint }) =>
    expandConfigPaths({ input, path }).map((expanded) => ({ path: expanded, hint })),
  );
  for (const { path, hint } of concrete) {
    const value = readPath(input, path);
    if (value === undefined) continue;
    const validator = validators.get(hint.registry);
    if (!validator) continue;
    const label = validator.registry.label;
    if (!isRecord(value)) {
      issues.push({
        path,
        message: `The ${label} config must be an object of its fields. Send an object shaped by the ${label} config schema.`,
      });
      continue;
    }

    let typeId: string | undefined;
    let typePath: string[] = path;
    if (hint.typeKey !== undefined) {
      typePath = [...path.slice(0, -1), hint.typeKey];
      const raw = readPath(input, typePath);
      typeId = typeof raw === "string" && raw.length > 0 ? raw : undefined;
    } else if (hint.typeField !== undefined) {
      typePath = hint.typeField.split(".");
      const raw = readPath(input, typePath);
      typeId = typeof raw === "string" && raw.length > 0 ? raw : undefined;
    } else if (hint.objectIdField !== undefined && validator.typeOfObject) {
      const idPath = hint.objectIdField.split(".");
      const objectId = readPath(input, idPath);
      if (typeof objectId === "string" && objectId.length > 0) {
        typeId = await validator.typeOfObject({ objectId });
        if (typeId === undefined) {
          issues.push({
            path: idPath,
            message: `No ${label.toLowerCase()} object has the id "${objectId}". Look the id up with the matching list tool and retry.`,
          });
          continue;
        }
      }
    }
    if (typeId === undefined) continue;

    const partSchema = validator.schemaOf({ typeId });
    if (!partSchema) {
      issues.push({
        path: typePath,
        message: `Unknown ${label.toLowerCase()} "${typeId}". Use one of: ${listForFix(validator.typeIds())}.`,
      });
      continue;
    }

    const checkSchema = effectiveSchema({ schema: partSchema, hint });
    const parsed = checkSchema.safeParse(value);
    if (
      !parsed.success &&
      (await acceptsOlderShape({
        versioned: validator.configOf?.({ typeId }),
        value,
        checkSchema,
      }))
    ) {
      continue;
    }

    const partLabel = `${label.toLowerCase()} "${typeId}"`;
    const shape = objectShape(partSchema);
    if (shape) {
      const known = Object.keys(shape);
      for (const key of Object.keys(value)) {
        if (!known.includes(key)) {
          issues.push({
            path: [...path, key],
            message: `The ${partLabel} config has no field "${key}". Remove it; the fields are ${listForFix(known)}.`,
          });
        }
      }
    }
    if (parsed.success) continue;
    for (const issue of parsed.error.issues) {
      if (issue.code === "unrecognized_keys") continue;
      issues.push({
        path: [
          ...path,
          ...issue.path.map((segment) =>
            typeof segment === "number" ? segment : String(segment),
          ),
        ],
        message: `${issue.message}. ${fixFor({ issue, partLabel })}`,
      });
    }
  }
  return issues;
}
