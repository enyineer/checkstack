import {
  mergeConfigSecrets,
  visitConfigSecrets,
  type ConfigService,
} from "@checkstack/backend-api";
import { type Versioned } from "@checkstack/common";
import {
  findStoredSecretRedirects,
  formatStoredSecretRedirects,
} from "@checkstack/secrets-common";
import { ORPCError } from "@orpc/server";
import { z } from "zod";

/**
 * Validate a backend config an administrator submitted and return it complete.
 *
 * - Secrets it leaves blank are taken from the saved config. The settings page
 *   only ever received the redacted one, so testing or switching to the
 *   submitted value alone would connect without the stored password.
 * - They are not taken when the server the config names changed: whoever may
 *   edit the settings would otherwise learn a password the page hides. The
 *   secret has to be entered again.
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
  if (incoming.success && saved.success) {
    await assertSecretsStay({ config, incoming: incoming.data, stored: saved.data });
  }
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

/** Refuse a config that would send a stored secret to another server. */
async function assertSecretsStay({
  config,
  incoming,
  stored,
}: {
  config: Versioned<unknown>;
  incoming: Record<string, unknown>;
  stored: Record<string, unknown>;
}): Promise<void> {
  const redirects = findStoredSecretRedirects({
    scopes: [
      {
        path: "config",
        schema: config.schema,
        // Without the values: typing the same password again is allowed.
        stored: await visitConfigSecrets({
          schema: config.schema,
          data: stored,
          visit: async () => "stored",
        }),
        incoming,
      },
    ],
  });
  if (redirects.length === 0) return;
  const message = formatStoredSecretRedirects({ redirects });
  // The shape of every config refusal, so the form shows it on the field.
  throw new ORPCError("BAD_REQUEST", {
    message,
    data: {
      code: "CONFIG_VALIDATION",
      issues: redirects.flatMap(({ secretFields }) =>
        secretFields.map((field) => ({ path: field.split(".").slice(1), message })),
      ),
    },
  });
}
