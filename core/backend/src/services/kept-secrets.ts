import {
  mergeConfigSecrets,
  type ConfigService,
} from "@checkstack/backend-api";
import { type Versioned } from "@checkstack/common";
import { z } from "zod";

/**
 * Validate a backend config an administrator submitted and return it complete.
 *
 * - Secrets it leaves blank are taken from the saved config. The settings page
 *   only ever received the redacted one, so testing or switching to the
 *   submitted value alone would connect without the stored password.
 * - Only the edit is judged: a field that still holds its saved value may stay
 *   above a limit tightened since it was saved.
 */
export async function validateSubmittedConfig({
  configService,
  id,
  config,
  submitted,
}: {
  configService: ConfigService;
  id: string;
  config: Versioned<unknown>;
  submitted: unknown;
}): Promise<unknown> {
  let stored: unknown;
  try {
    stored = await configService.get({ id, config });
  } catch {
    // An unreadable saved config must not block the save that replaces it.
    stored = undefined;
  }
  const incoming = z.record(z.string(), z.unknown()).safeParse(submitted);
  const saved = z.record(z.string(), z.unknown()).safeParse(stored);
  return config.validateUpdate({
    // Not an object: the validation says so.
    data: incoming.success
      ? mergeConfigSecrets({
          schema: config.schema,
          incoming: incoming.data,
          stored: saved.success ? saved.data : undefined,
        })
      : submitted,
    stored,
  });
}
