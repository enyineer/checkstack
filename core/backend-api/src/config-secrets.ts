import { z } from "zod";
import { decrypt, isEncrypted } from "./encryption";
import { isSecretSchema } from "./zod-config";

/**
 * Decrypt every `secret()` field of a stored config object, recursing into
 * nested objects and arrays of objects. The ONE implementation: the platform's
 * `ConfigService` and any headless reader of `plugin_configs` (the speech
 * library's init-container prefetch) use it, so a stored value is read the same
 * way everywhere.
 *
 * FAIL CLOSED: a value that cannot be decrypted calls `onFailure` (which must
 * throw); ciphertext is never substituted for the secret.
 */
export function decryptConfigSecrets({
  schema,
  data,
  onFailure,
}: {
  schema: z.ZodTypeAny;
  data: Record<string, unknown>;
  onFailure: (args: { key: string; error: unknown }) => never;
}): Record<string, unknown> {
  if (!("shape" in schema)) return data;
  const objectSchema = schema as z.ZodObject<z.ZodRawShape>;
  const result: Record<string, unknown> = { ...data };
  for (const [key, fieldSchema] of Object.entries(objectSchema.shape)) {
    const value = data[key];
    if (isSecretSchema(fieldSchema as z.ZodTypeAny)) {
      if (typeof value === "string" && isEncrypted(value)) {
        try {
          result[key] = decrypt(value);
        } catch (error) {
          onFailure({ key, error });
        }
      }
    } else if (
      typeof value === "object" &&
      value !== null &&
      fieldSchema instanceof z.ZodObject
    ) {
      result[key] = decryptConfigSecrets({
        schema: fieldSchema,
        data: value as Record<string, unknown>,
        onFailure,
      });
    } else if (
      typeof value === "object" &&
      value !== null &&
      fieldSchema instanceof z.ZodArray &&
      Array.isArray(value) &&
      fieldSchema.element instanceof z.ZodObject
    ) {
      result[key] = value.map((item) =>
        decryptConfigSecrets({
          schema: fieldSchema.element as z.ZodTypeAny,
          data: item,
          onFailure,
        }),
      );
    }
  }
  return result;
}
