/**
 * Helpers for an action's `dryRun`.
 *
 * A dry run performs NO writes and NO outbound side effects (no network at
 * all for external services). It validates the rendered input against live
 * platform state and reports what `execute` WOULD do. Build both the real
 * request and the dry-run report from ONE shared `plan` function so the two can
 * never drift.
 */
import type { ActionResult, DryRunReport } from "./action-types";

/** Header names whose values are never shown in a dry-run payload. */
const SECRET_HEADER =
  /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|x-.*(token|secret|key).*)$/i;

export const REDACTED = "[redacted]";

/** Copy of `headers` with credential-bearing values replaced by `[redacted]`. */
export function redactHeaders({
  headers,
}: {
  headers: Record<string, string> | undefined;
}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers ?? {})) {
    out[name] = SECRET_HEADER.test(name) ? REDACTED : value;
  }
  return out;
}

/** Replace `secrets` wherever they occur inside `text`. */
export function redactSecretsInText({
  text,
  secrets,
}: {
  text: string;
  secrets: ReadonlyArray<string | undefined>;
}): string {
  let result = text;
  for (const secret of secrets) {
    if (secret && secret.length > 0)
      result = result.split(secret).join(REDACTED);
  }
  return result;
}

/** A successful dry run: what would happen plus the exact payload. */
export function dryRunPlan<TArtifact = never>({
  summary,
  payload,
  externalId,
  artifact,
}: DryRunReport & {
  externalId?: string;
  artifact?: TArtifact;
}): ActionResult<TArtifact> {
  return {
    success: true,
    dryRun: payload === undefined ? { summary } : { summary, payload },
    externalId,
    artifact,
  };
}

/**
 * A dry run that found the step would fail: every problem at once, so the
 * author fixes them in one pass.
 */
export function dryRunProblems<TArtifact = never>({
  problems,
}: {
  problems: string[];
}): ActionResult<TArtifact> {
  return {
    success: false,
    error: problems.join(" "),
    dryRun: {
      summary: "This step would fail if it ran now.",
      payload: { problems },
    },
  };
}
