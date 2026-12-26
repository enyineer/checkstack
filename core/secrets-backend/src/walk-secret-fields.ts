import type { z } from "zod";
import {
  visitConfigSecrets,
  type SecretPathSegment,
} from "@checkstack/backend-api";

/** The information the walk hands a visitor for each `x-secret` string leaf. */
export interface SecretFieldVisit {
  /** Walk path (`"auth.password"`, `"hosts[0]"`), `"(root)"` for the value itself. */
  path: string;
  /**
   * The field's stable extraction id (`x-secret-id`), or `undefined` for a
   * plain `secret()`. Extraction-channel callers key
   * the internal secret by this - never by `path`.
   */
  secretId: string | undefined;
  /** The current string value at this leaf. */
  value: string;
}

/**
 * `hosts[0].password`. WIRE FORMAT: core keys the just-in-time secret values it
 * sends to a satellite by this path, and the satellite parses it back.
 */
function wirePath(path: readonly SecretPathSegment[]): string {
  let out = "";
  for (const segment of path) {
    if (typeof segment === "number") out += `[${segment}]`;
    else out += out === "" ? segment : `.${segment}`;
  }
  return out === "" ? "(root)" : out;
}

/**
 * Visit every `x-secret` STRING leaf of a value and replace it with what
 * `visit` returns. The platform's one secret walk (`visitConfigSecrets`) with
 * string paths: the machinery behind runtime secret resolution and the
 * config-secret extraction channel. Non-secret fields are returned unchanged.
 */
export async function walkSecretFields({
  value,
  schema,
  visit,
}: {
  value: unknown;
  schema: z.ZodTypeAny;
  visit: (input: SecretFieldVisit) => Promise<string>;
}): Promise<unknown> {
  return visitConfigSecrets({
    schema,
    data: value,
    visit: ({ path, secretId, value: current }) =>
      visit({
        path: wirePath(path),
        secretId,
        value: current,
      }),
  });
}
