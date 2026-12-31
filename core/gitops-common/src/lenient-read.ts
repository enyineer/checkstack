import { z } from "zod";

/**
 * Read one value with a schema, or `undefined` when it does not match.
 *
 * For a kind's `validate` hook, which also runs on specs the schema rejected
 * (see `EntityKindDefinition.validate`): a missing or malformed field reads as
 * absent instead of failing the whole check, so the hook still reports what it
 * can next to the schema errors.
 */
export function readLenient<T>({
  schema,
  value,
}: {
  schema: z.ZodType<T>;
  value: unknown;
}): T | undefined {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

const LenientRecordSchema = z.record(z.string(), z.unknown());

/** Read a value as a plain object record; anything else reads as `{}`. */
export function readLenientRecord(value: unknown): Record<string, unknown> {
  return readLenient({ schema: LenientRecordSchema, value }) ?? {};
}

/** Read a value as an array; anything else reads as `[]`. */
export function readLenientArray(value: unknown): unknown[] {
  return readLenient({ schema: z.array(z.unknown()), value }) ?? [];
}
