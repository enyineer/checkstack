import { z } from "zod";

/**
 * Model-facing projection for `auth.createApplication`. The create result
 * carries the application's secret, shown once. Credential material must never
 * enter a model context, so the secret is replaced by a redaction marker; the
 * application record itself is not secret. Defensive: an unexpected shape is
 * returned unchanged.
 */
const REDACTED = "[redacted: regenerate and reveal it in the admin UI]";

const CreatedApplicationShape = z
  .object({ secret: z.string() })
  .passthrough();

export function projectCreatedApplicationForModel(output: unknown): unknown {
  const parsed = CreatedApplicationShape.safeParse(output);
  if (!parsed.success) return output;
  return { ...parsed.data, secret: REDACTED };
}
