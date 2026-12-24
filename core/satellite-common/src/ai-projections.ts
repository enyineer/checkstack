import { z } from "zod";

/**
 * Model-facing projection for `satellite.createSatellite`. The create result
 * carries the satellite's plaintext connection token, shown once. Credential
 * material must never enter a model context, so the token is replaced by a
 * redaction marker; the satellite record itself is not secret. Defensive: an
 * unexpected shape is returned unchanged.
 */
const REDACTED = "[redacted: replace the token and copy it in the UI]";

const CreatedSatelliteShape = z.object({ token: z.string() }).passthrough();

export function projectCreatedSatelliteForModel(output: unknown): unknown {
  const parsed = CreatedSatelliteShape.safeParse(output);
  if (!parsed.success) return output;
  return { ...parsed.data, token: REDACTED };
}
