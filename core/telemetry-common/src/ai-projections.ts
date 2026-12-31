import { z } from "zod";

/**
 * Model-facing projection for `telemetry.createSource`. The create result
 * carries a freshly minted webhook secret / push bearer token that is shown
 * once. Credential material must never enter a model context, so both are
 * replaced by a redaction marker (paths and endpoints stay, they are not
 * secret). Defensive: an unexpected shape is returned unchanged.
 */
const REDACTED = "[redacted: replace it in the UI to see a new one]";

const CreatedSourceShape = z
  .object({
    webhook: z.object({ path: z.string(), secret: z.string() }).optional(),
    push: z.object({ token: z.string() }).passthrough().optional(),
  })
  .passthrough();

export function projectCreatedSourceForModel(output: unknown): unknown {
  const parsed = CreatedSourceShape.safeParse(output);
  if (!parsed.success) return output;
  const { webhook, push, ...rest } = parsed.data;
  return {
    ...rest,
    ...(webhook ? { webhook: { path: webhook.path, secret: REDACTED } } : {}),
    ...(push ? { push: { ...push, token: REDACTED } } : {}),
  };
}
