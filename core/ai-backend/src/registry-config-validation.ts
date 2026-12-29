import { z } from "zod";
import {
  getRegistryConfigHint,
  secretsOptionalSchema,
  type RegistryConfigHint,
} from "@checkstack/common";
import type { ConfigRegistryValidator } from "@checkstack/backend-api";
import type { Versioned } from "@checkstack/common";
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

/**
 * Every opaque config `input` really carries, found by walking the value and
 * its schema together. Unlike {@link collectRegistryConfigFields} this also
 * reaches what no fixed path can name: the steps of a recursive definition and
 * the variants of a union. Those variants overlap in a few fields, so a config
 * can be found through more than one of them; it is reported once.
 */
export function findRegistryConfigs({
  schema,
  input,
}: {
  schema: z.ZodType;
  input: unknown;
}): RegistryConfigField[] {
  const found = new Map<string, RegistryConfigField>();
  const visit = (node: z.ZodType, value: unknown, path: string[]): void => {
    if (typeof value !== "object" || value === null) return;
    const hint = getRegistryConfigHint(node);
    if (hint) {
      found.set(JSON.stringify([path, hint]), { path, hint });
      return;
    }
    const inner = unwrap(node);
    if (inner instanceof z.ZodLazy) {
      visit(inner.unwrap() as z.ZodType, value, path);
    } else if (inner instanceof z.ZodUnion) {
      for (const option of inner.options) visit(option as z.ZodType, value, path);
    } else if (inner instanceof z.ZodIntersection) {
      visit(inner.def.left as z.ZodType, value, path);
      visit(inner.def.right as z.ZodType, value, path);
    } else if (inner instanceof z.ZodArray && Array.isArray(value)) {
      for (const [index, item] of value.entries()) {
        visit(inner.element as z.ZodType, item, [...path, String(index)]);
      }
    } else if (inner instanceof z.ZodRecord && isRecord(value)) {
      for (const [key, item] of Object.entries(value)) {
        visit(inner.valueType as z.ZodType, item, [...path, key]);
      }
    } else if (inner instanceof z.ZodObject && isRecord(value)) {
      for (const [key, child] of Object.entries(inner.shape)) {
        if (Object.hasOwn(value, key)) {
          visit(child as z.ZodType, value[key], [...path, key]);
        }
      }
    }
  };
  visit(schema, input, []);
  return [...found.values()];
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
        Object.entries(shape).map(([key, child]) => [
          key,
          secretsOptionalSchema(child).optional(),
        ]),
      ),
    );
  }
  if (!hint.secretsKept) return schema;
  return secretsOptionalSchema(schema);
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
      return `Set it to a value of type ${issue.expected}, as the ${partLabel} settings require.`;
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
      return `Correct the value to what the ${partLabel} settings allow.`;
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

/** Which registered part an opaque config belongs to, and where the input says so. */
async function resolveConfigType({
  hint,
  path,
  input,
  validator,
}: {
  hint: RegistryConfigHint;
  path: string[];
  input: unknown;
  validator: ConfigRegistryValidator;
}): Promise<{ typeId?: string; typePath: string[]; missingObjectId?: string }> {
  const textAt = (at: string[]): string | undefined => {
    const raw = readPath(input, at);
    return typeof raw === "string" && raw.length > 0 ? raw : undefined;
  };
  if (hint.typeKey !== undefined) {
    const typePath = [...path.slice(0, -1), hint.typeKey];
    const typeId = textAt(typePath);
    // Without the sibling, an update may still name the existing object.
    if (typeId !== undefined || hint.objectIdField === undefined) {
      return { typePath, typeId };
    }
  }
  if (hint.typeField !== undefined) {
    const typePath = hint.typeField.split(".");
    return { typePath, typeId: textAt(typePath) };
  }
  if (hint.objectIdField !== undefined && validator.typeOfObject) {
    const typePath = hint.objectIdField.split(".");
    const objectId = textAt(typePath);
    if (objectId === undefined) return { typePath };
    const typeId = await validator.typeOfObject({ objectId });
    return typeId === undefined
      ? { typePath, missingObjectId: objectId }
      : { typePath, typeId };
  }
  return { typePath: path };
}

/** One opaque config of an input, with the schema of the part it configures. */
export interface LocatedRegistryConfig {
  path: string[];
  value: unknown;
  /** Undefined when the part is unknown here: nothing says which fields are secret. */
  schema: z.ZodType | undefined;
}

/** Every opaque config an input carries, each with its part's schema. */
export async function locateRegistryConfigs({
  schema,
  input,
  validators,
}: {
  schema: z.ZodType;
  input: unknown;
  validators: RegistryConfigValidators | undefined;
}): Promise<LocatedRegistryConfig[]> {
  const located: LocatedRegistryConfig[] = [];
  for (const { path, hint } of findRegistryConfigs({ schema, input })) {
    const validator = validators?.get(hint.registry);
    const resolved = validator
      ? await resolveConfigType({ hint, path, input, validator })
      : undefined;
    const typeId = resolved?.typeId;
    located.push({
      path,
      value: readPath(input, path),
      schema:
        validator && typeId !== undefined
          ? validator.schemaOf({ typeId })
          : undefined,
    });
  }
  return located;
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
  const concrete = fields
    .filter(({ hint }) => !hint.validatedByOwner)
    .flatMap(({ path, hint }) =>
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
        message: `The ${label} config must be named fields, not a list or a single value. Send the fields of the ${label} settings.`,
      });
      continue;
    }

    const { typeId, typePath, missingObjectId } = await resolveConfigType({
      hint,
      path,
      input,
      validator,
    });
    if (missingObjectId !== undefined) {
      issues.push({
        path: typePath,
        message: `No ${label.toLowerCase()} has the id "${missingObjectId}". Look the id up with the matching list tool and retry.`,
      });
      continue;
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
