import type { z } from "zod";

/**
 * Shared upper bounds for health-check strategy and collector config fields.
 *
 * Strategy and collector configs are the AI-facing and GitOps-facing surface of
 * the platform: an agent or a manifest can send ANY value, and the config is
 * stored, templated, copied to satellites and shown in the UI. Every string,
 * array and number therefore carries a bound, drawn from this one list so the
 * same kind of field has the same limit in every plugin.
 */

/** Longest valid DNS hostname (RFC 1035). */
export const MAX_HOSTNAME_CHARS = 253;
/** Longest URL accepted in a config (the de-facto browser/proxy limit). */
export const MAX_URL_CHARS = 2048;
/** User, database, job, node, service and similar short identifiers. */
export const MAX_IDENTIFIER_CHARS = 255;
/** Passwords, API tokens and community strings. */
export const MAX_CREDENTIAL_CHARS = 1024;
/** PEM material: a private key or a CA bundle. */
export const MAX_PEM_CHARS = 65_536;
/** A file path, job path or OID. */
export const MAX_PATH_CHARS = 1024;
/** A single command line or SQL statement. */
export const MAX_COMMAND_CHARS = 10_000;
/** A script body (inline script, executed file contents). */
export const MAX_SCRIPT_CHARS = 100_000;
/** A request body sent by a probe. */
export const MAX_REQUEST_BODY_CHARS = 100_000;
/** Header / environment variable names and values. */
export const MAX_KEY_CHARS = 256;
export const MAX_VALUE_CHARS = 8192;
/** Entries in a header list, an environment map or a CIDR list. */
export const MAX_LIST_ENTRIES = 100;
/** Upper bound on a probe timeout (ten minutes), in milliseconds. */
export const MAX_TIMEOUT_MS = 600_000;

/**
 * Cap the number of entries of a `z.record` (a record has no native size
 * bound). Returns the same schema type, so it composes with `withConfigMeta`.
 */
export function maxEntries<TRecord extends z.ZodType<Record<string, unknown>>>({
  schema,
  max = MAX_LIST_ENTRIES,
}: {
  schema: TRecord;
  max?: number;
}): TRecord {
  return schema.refine((value) => Object.keys(value).length <= max, {
    message: `At most ${max} entries are allowed`,
  }) as TRecord;
}
