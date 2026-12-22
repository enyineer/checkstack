import {
  mergeConfigSecrets,
  type ConfigService,
  type Versioned,
} from "@checkstack/backend-api";
import { z } from "zod";

/**
 * A backend config as submitted, with the secrets it leaves blank taken from
 * the saved one. The settings page only ever received the redacted config, so
 * testing or switching to the submitted value alone would connect without the
 * stored password.
 */
export async function withKeptSecrets({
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
  const incoming = z.record(z.string(), z.unknown()).safeParse(submitted);
  // Not an object: the schema validation that follows says so.
  if (!incoming.success) return submitted;
  let stored: unknown;
  try {
    stored = await configService.get({ id, config });
  } catch {
    // An unreadable saved config must not block the save that replaces it.
    stored = undefined;
  }
  const saved = z.record(z.string(), z.unknown()).safeParse(stored);
  return mergeConfigSecrets({
    schema: config.schema,
    incoming: incoming.data,
    stored: saved.success ? saved.data : undefined,
  });
}
