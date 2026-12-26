import { z } from "zod";
import {
  extractErrorMessage,
  runConnectionTest,
  type ConnectionTestResult,
} from "@checkstack/common";
import { mergeConfigSecrets } from "@checkstack/backend-api";
import type { AuthStrategy } from "./strategy";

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
  strategy: Pick<AuthStrategy<unknown>, "config" | "testConnection">;
  draft: Record<string, unknown> | undefined;
  stored: Record<string, unknown> | undefined;
  now?: () => number;
}): Promise<ConnectionTestResult> {
  const test = strategy.testConnection;
  if (!test) {
    return { ok: false, message: "This sign-in method has no connection test.", durationMs: 0 };
  }
  const started = now();
  const elapsed = () => Math.max(0, Math.round(now() - started));

  const candidate = draft
    ? mergeConfigSecrets({ schema: strategy.config.schema, incoming: draft, stored })
    : stored;
  if (!candidate) {
    return {
      ok: false,
      message: "Nothing to test yet. Fill in the settings first.",
      durationMs: elapsed(),
    };
  }
  let config: unknown;
  try {
    config = strategy.config.validateUpdate({ data: candidate, stored });
  } catch (error) {
    if (!(error instanceof z.ZodError)) throw error;
    return {
      ok: false,
      message: "The settings are not complete or not valid, so nothing was tried.",
      details: describeIssues({ error }),
      durationMs: elapsed(),
    };
  }
  return runConnectionTest({
    now,
    test: async () => {
      try {
        return await test({ config });
      } catch (error) {
        return {
          ok: false,
          message: "The test could not be completed.",
          details: extractErrorMessage(error, "Unknown error"),
        };
      }
    },
  });
}
