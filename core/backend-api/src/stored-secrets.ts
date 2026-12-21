import { z } from "zod";
import { isSecretSchema } from "./zod-config";

/** A secret field, also when wrapped in `.optional()`, `.nullable()` or `.default()`. */
function isSecretField(schema: z.ZodTypeAny): boolean {
  let current: z.ZodTypeAny | undefined = schema;
  while (current) {
    if (isSecretSchema(current)) return true;
    const inner: unknown = (current as { unwrap?: () => unknown }).unwrap?.() ??
      (current as { def?: { innerType?: unknown } }).def?.innerType;
    current = inner as z.ZodTypeAny | undefined;
  }
  return false;
}

/**
 * The top-level `secret()` fields of a stored config that hold a value.
 * A read view returns this list next to the redacted config so an edit form
 * says "stored" only for a secret that really is stored: an optional secret
 * that was never saved must show an empty field, not a "stored" placeholder.
 */
export function storedSecretFieldsOf({
  schema,
  data,
}: {
  schema: z.ZodTypeAny;
  data: Record<string, unknown> | undefined;
}): string[] {
  if (!data || !("shape" in schema)) return [];
  const objectSchema = schema as z.ZodObject<z.ZodRawShape>;
  return Object.entries(objectSchema.shape)
    .filter(([key, fieldSchema]) => {
      if (!isSecretField(fieldSchema as z.ZodTypeAny)) return false;
      const value = data[key];
      return value !== undefined && value !== null && value !== "";
    })
    .map(([key]) => key);
}
