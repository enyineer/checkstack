import {
  configValidationError,
  visitConfigSecrets,
} from "@checkstack/backend-api";
import {
  collectSecretNames,
  findStoredSecretRedirects,
} from "@checkstack/secrets-common";
import type { z } from "zod";

/** Said at the secret field that has to be typed again. */
export const REENTER_SECRET_MESSAGE =
  "Enter this again. A saved secret is not sent to a new address.";

const SCOPE = "config";

/** Stands in for a stored value, which no form or API answer shows. */
const STORED_VALUE = "\u0000stored";

/**
 * The stored secrets that `incoming` would keep and send to another address
 * (a changed `x-destination` field), as paths inside the config.
 *
 * `incoming` is the config as the caller submitted it: a blank or absent secret
 * keeps the stored one, the same value typed again does not count as keeping it.
 */
export async function keptSecretsAtNewDestination({
  schema,
  stored,
  incoming,
}: {
  schema: z.ZodType;
  /** The saved config with its secrets (decrypted or as stored). */
  stored: Record<string, unknown> | undefined;
  incoming: Record<string, unknown>;
}): Promise<string[]> {
  if (!stored) return [];
  const redirects = findStoredSecretRedirects({
    scopes: [
      {
        path: SCOPE,
        schema,
        // Without the values. A `${{ secrets.NAME }}` reference stays, because
        // sending it back is keeping it.
        stored: await visitConfigSecrets({
          schema,
          data: stored,
          visit: async ({ value }) =>
            value.trim() === "" || collectSecretNames({ value }).length > 0
              ? value
              : STORED_VALUE,
        }),
        incoming,
      },
    ],
  });
  return redirects
    .filter((redirect) => redirect.kind === "destination")
    .flatMap((redirect) =>
      redirect.secretFields.map((path) => path.slice(SCOPE.length + 1)),
    );
}

/**
 * Refuse a save or a test that would send a stored secret to another address.
 * This holds for every caller: nobody can read a stored secret, and changing the
 * address must not be a way to. The error sits on the secret field.
 */
export async function assertKeptSecretsStayWithDestination({
  what,
  ...change
}: Parameters<typeof keptSecretsAtNewDestination>[0] & {
  /** Names the config in the error, e.g. "connection settings". */
  what: string;
}): Promise<void> {
  const fields = await keptSecretsAtNewDestination(change);
  if (fields.length === 0) return;
  throw configValidationError({
    what,
    issues: fields.map((field) => ({
      path: field.split(/[.[\]]+/).filter(Boolean),
      message: REENTER_SECRET_MESSAGE,
    })),
  });
}
