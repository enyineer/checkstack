import { z } from "zod";
import { extractErrorMessage, secretFieldNames } from "@checkstack/common";
import type { AuthStrategy } from "@checkstack/backend-api";

/** What `testStrategy` returns (the setup page's test panel shape). */
export interface StrategyTestOutcome {
  ok: boolean;
  message: string;
  details?: string;
  durationMs: number;
}

/**
 * Fill the secrets a draft leaves blank from the stored configuration, the
 * same rule `ConfigService.set` applies on save (a blank or absent secret keeps
 * the stored one). Without this a test of an edited form could never use a
 * secret the browser was never sent.
 */
export function mergeStoredSecrets({
  schema,
  draft,
  stored,
}: {
  schema: z.ZodType;
  draft: Record<string, unknown>;
  stored: Record<string, unknown> | undefined;
}): Record<string, unknown> {
  if (!stored || !(schema instanceof z.ZodObject)) return draft;
  const merged = { ...draft };
  for (const key of secretFieldNames(schema)) {
    const value = merged[key];
    const blank = value === undefined || value === null || value === "";
    if (blank && stored[key] !== undefined) merged[key] = stored[key];
  }
  return merged;
}

/** `path: message` per issue, in one sentence the admin can act on. */
function describeIssues({ error }: { error: z.ZodError }): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.join(".");
      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join("; ");
}

/**
 * Run a strategy's `test` hook against a draft (or the stored configuration),
 * timing it. Never throws for a failed check: an invalid draft, a missing
 * configuration or a throwing hook all come back as `ok: false` with the
 * reason, so the setup page shows the admin what to fix.
 *
 * Callers pass `draft: undefined` to test the stored configuration.
 */
export async function runStrategyTest({
  strategy,
  draft,
  stored,
  now = () => performance.now(),
}: {
  strategy: Pick<AuthStrategy<unknown>, "configSchema" | "test">;
  draft: Record<string, unknown> | undefined;
  stored: Record<string, unknown> | undefined;
  now?: () => number;
}): Promise<StrategyTestOutcome> {
  const test = strategy.test;
  if (!test) {
    return { ok: false, message: "This sign-in method has no connection test.", durationMs: 0 };
  }
  const started = now();
  const elapsed = () => Math.max(0, Math.round(now() - started));

  const candidate = draft
    ? mergeStoredSecrets({ schema: strategy.configSchema, draft, stored })
    : stored;
  if (!candidate) {
    return {
      ok: false,
      message: "Nothing to test yet. Fill in the settings first.",
      durationMs: elapsed(),
    };
  }
  const parsed = strategy.configSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      ok: false,
      message: "The settings are not complete or not valid, so nothing was tried.",
      details: describeIssues({ error: parsed.error }),
      durationMs: elapsed(),
    };
  }
  try {
    const result = await test({ config: parsed.data });
    return {
      ok: result.ok,
      message: result.message,
      ...(result.details ? { details: result.details } : {}),
      durationMs: elapsed(),
    };
  } catch (error) {
    return {
      ok: false,
      message: "The test could not be completed.",
      details: extractErrorMessage(error, "Unknown error"),
      durationMs: elapsed(),
    };
  }
}
