import { z } from "zod";
import { configRegistry, getConfigMeta, readConfigMarkers } from "./zod-config";

/**
 * Partial updates that never reset what the caller left out.
 *
 * `schema.partial()` is NOT enough for an update input: in zod 4 a field with a
 * `.default()` keeps applying it, so `partial().parse({})` returns every
 * default and an update that names one field silently resets the others.
 * {@link partialUpdate} builds the input without the defaults and
 * {@link mergePartialUpdate} applies it to the stored value. Guarded for every
 * contract by `scripts/update-inputs-keep-omitted-fields.test.ts`.
 */

type InnerOf<T> =
  T extends z.ZodDefault<infer I>
    ? InnerOf<I>
    : T extends z.ZodPrefault<infer I>
      ? InnerOf<I>
      : T extends z.ZodOptional<infer I>
        ? InnerOf<I>
        : T;

type HasDefault<S extends z.ZodRawShape> = true extends {
  [K in keyof S]: S[K] extends z.ZodDefault | z.ZodPrefault ? true : false;
}[keyof S]
  ? true
  : false;

type PatchField<T> =
  InnerOf<T> extends z.ZodObject<infer S extends z.ZodRawShape>
    ? HasDefault<S> extends true
      ? z.ZodOptional<PartialUpdateSchema<S>>
      : z.ZodOptional<InnerOf<T>>
    : InnerOf<T> extends z.ZodTypeAny
      ? z.ZodOptional<InnerOf<T>>
      : never;

/** The schema {@link partialUpdate} returns for an object of shape `S`. */
export type PartialUpdateSchema<S extends z.ZodRawShape> = z.ZodObject<{
  [K in keyof S]: PatchField<S[K]>;
}>;

/** Strip `default` / `prefault` / `optional` wrappers, keeping their metadata. */
function withoutDefault(field: z.ZodTypeAny): z.ZodTypeAny {
  if (
    !(field instanceof z.ZodDefault) &&
    !(field instanceof z.ZodPrefault) &&
    !(field instanceof z.ZodOptional)
  ) {
    return field;
  }
  // `.default(5).describe("...")` puts the text on the wrapper. `meta` clones
  // the inner schema (it may be shared with a create input) and drops its
  // config hints, so both are read before and set again after.
  const text = z.globalRegistry.get(field);
  const inner = withoutDefault(field.def.innerType as z.ZodTypeAny);
  if (!text && readConfigMarkers(field) === undefined) return inner;
  const hints = getConfigMeta(field);
  const result = inner.meta({ ...z.globalRegistry.get(inner), ...text });
  if (hints) configRegistry.add(result, hints);
  return result;
}

function carriesDefault(field: z.ZodTypeAny): boolean {
  if (field instanceof z.ZodDefault || field instanceof z.ZodPrefault) return true;
  return field instanceof z.ZodOptional
    ? carriesDefault(field.def.innerType as z.ZodTypeAny)
    : false;
}

const WHOLE_VALUE_KEY = "x-replaced-whole";

/**
 * Mark an object an update replaces AS A WHOLE although its fields have
 * defaults: a document (an automation definition) in which a missing key MEANS
 * the default. The mark is part of the served JSON Schema, so an API or AI
 * caller knows to send the complete object; say it in the description too.
 */
export function wholeValue<T extends z.ZodTypeAny>(schema: T): T {
  const hints = getConfigMeta(schema);
  const marked = schema.meta({ ...z.globalRegistry.get(schema), [WHOLE_VALUE_KEY]: true });
  if (hints) configRegistry.add(marked, hints);
  return marked;
}

/** Whether {@link wholeValue} marked this schema. */
export function isWholeValue(schema: z.ZodTypeAny): boolean {
  return z.globalRegistry.get(schema)?.[WHOLE_VALUE_KEY] === true;
}

/**
 * The nested object an update merges field by field, or `undefined` when the
 * field is ONE value (a scalar, a list, a record, a union, or an object none of
 * whose fields has a default) that an update replaces as a whole.
 */
function mergedObject(field: z.ZodTypeAny): z.ZodObject | undefined {
  const inner = withoutDefault(field);
  if (!(inner instanceof z.ZodObject)) return undefined;
  if (isWholeValue(field) || isWholeValue(inner)) return undefined;
  const fields = Object.values(inner.shape as Record<string, z.ZodTypeAny>);
  return fields.some((entry) => carriesDefault(entry) || mergedObject(entry) !== undefined)
    ? inner
    : undefined;
}

/**
 * The input of an UPDATE of `schema`: every field optional and no defaults, so
 * a field the caller omits is absent instead of reset. A nested object whose
 * fields have defaults is partial too; lists, records and unions are single
 * values and stay as they are, and so is an object marked {@link wholeValue}.
 *
 * Apply the parsed input with {@link mergePartialUpdate}; the merged value is
 * what `schema` (with its refinements) validates.
 *
 * @example
 * ```ts
 * const WidgetConfigSchema = z.object({
 *   retentionDays: z.number().int().min(1).max(365).default(30),
 *   sampling: z.number().min(0).max(1).default(1),
 * });
 * export const UpdateWidgetConfigSchema = partialUpdate(WidgetConfigSchema);
 * // UpdateWidgetConfigSchema.parse({ sampling: 0.5 }) is { sampling: 0.5 }
 * ```
 */
export function partialUpdate<S extends z.ZodRawShape>(
  schema: z.ZodObject<S>,
): PartialUpdateSchema<S> {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const [key, field] of Object.entries(
    schema.shape as unknown as Record<string, z.ZodTypeAny>,
  )) {
    const nested = mergedObject(field);
    shape[key] = (nested ? partialUpdate(nested) : withoutDefault(field)).optional();
  }
  const { catchall } = schema.def;
  const result = catchall
    ? z.object(shape).catchall(catchall)
    : z.object(shape);
  // The mapped type is this loop spelled out; the compiler cannot relate them.
  return result as unknown as PartialUpdateSchema<S>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * `current` with the fields `update` names, following the same rule as
 * {@link partialUpdate}. An absent (or `undefined`) field keeps its value.
 *
 * @example
 * ```ts
 * const WidgetConfigSchema = z.object({ label: z.string(), size: z.number().default(1) });
 * const stored = { label: "Latency", size: 2 };
 *
 * const next = WidgetConfigSchema.parse(
 *   mergePartialUpdate({ schema: WidgetConfigSchema, current: stored, update: { size: 3 } }),
 * );
 * ```
 */
export function mergePartialUpdate<T extends object>({
  schema,
  current,
  update,
}: {
  schema: z.ZodObject;
  current: T;
  update: object;
}): T {
  const shape = schema.shape as Record<string, z.ZodTypeAny>;
  const next = Object.fromEntries(Object.entries(current)) as Record<string, unknown>;
  for (const [key, value] of Object.entries(update)) {
    if (value === undefined) continue;
    const field = shape[key];
    const nested = field ? mergedObject(field) : undefined;
    const stored = next[key];
    next[key] =
      nested && isPlainObject(value) && isPlainObject(stored)
        ? mergePartialUpdate({ schema: nested, current: stored, update: value })
        : value;
  }
  return next as T;
}
