import { z } from "zod";

/** Where a push endpoint stands right now. */
export const PushEndpointStateSchema = z.enum([
  /** The slice has no token yet: nothing can ping it. */
  "no-endpoint",
  /** A token exists but no ping has arrived yet. */
  "waiting",
  /** The last finish ping reported success and the next one is not due yet. */
  "ok",
  /** The last finish ping reported failure. */
  "failed",
  /** A start ping arrived and the job has not finished yet. */
  "running",
  /** The deadline passed without a ping. */
  "late",
]);
export type PushEndpointState = z.infer<typeof PushEndpointStateSchema>;

/** One assignment slice (system x environment) of a push check. */
export const PushEndpointSchema = z.object({
  /** null = the env-less slice. */
  environmentId: z.string().nullable(),
  environmentName: z.string().nullable(),
  /** Whether a token exists. The token itself is NEVER returned by a read. */
  hasToken: z.boolean(),
  tokenCreatedAt: z.string().nullable(),
  lastPingAt: z.string().nullable(),
  /** `ok` or `fail` as reported by the last finish ping. */
  lastPingStatus: z.enum(["ok", "fail"]).nullable(),
  /** Set while a `/start` ping is awaiting its finish ping. */
  lastStartAt: z.string().nullable(),
  /** When the next ping is due at the latest (the grace period included). */
  nextDeadline: z.string().nullable(),
  state: PushEndpointStateSchema,
});
export type PushEndpoint = z.infer<typeof PushEndpointSchema>;

/** What the editor needs to show a check's endpoints. */
export const PushEndpointListSchema = z.object({
  /** Whether the check expects a `/start` ping (shapes the snippets). */
  expectStartPing: z.boolean(),
  endpoints: z.array(PushEndpointSchema),
});
export type PushEndpointList = z.infer<typeof PushEndpointListSchema>;

/** A freshly minted token. Returned ONCE, never retrievable again. */
export const PushTokenRevealSchema = z.object({
  token: z.string(),
  /** Host-relative ping path including the token, e.g. `/api/push/<token>`. */
  path: z.string(),
});
export type PushTokenReveal = z.infer<typeof PushTokenRevealSchema>;

export const PushSliceInputSchema = z.object({
  configId: z.string().max(100),
  systemId: z.string().max(100),
  /** null = the env-less slice. */
  environmentId: z.string().max(100).nullable(),
});
export type PushSliceInput = z.infer<typeof PushSliceInputSchema>;

export const PushListInputSchema = z.object({
  configId: z.string().max(100),
  systemId: z.string().max(100),
});
export type PushListInput = z.infer<typeof PushListInputSchema>;
