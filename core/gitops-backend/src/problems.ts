import type {
  ProblemKindHandle,
  ProblemNotifyContext,
} from "@checkstack/problems-backend-api";
import {
  severityImportance,
  type ProblemEvidenceOf,
  type ProblemKeyOf,
} from "@checkstack/problems-common";
import {
  createGitopsProviderSubject,
  gitopsProviderCollapseKey,
  gitopsProviderTarget,
  gitopsSyncHealthAlertType,
  type gitopsSyncFailingProblem,
} from "@checkstack/gitops-common";

type Key = ProblemKeyOf<typeof gitopsSyncFailingProblem>;
type Evidence = ProblemEvidenceOf<typeof gitopsSyncFailingProblem>;

/** Max chars of the sync error kept in the evidence. */
const MAX_EVIDENCE_ERROR_CHARS = 500;

/** The outcome of one provider sync run. */
export interface GitopsSyncOutcome {
  providerId: string;
  /** Null on success. */
  error: string | null;
}

export type GitopsSyncOutcomeReporter = (outcome: GitopsSyncOutcome) => Promise<void>;

/** What the reporter needs to know about a provider. */
export interface GitopsProviderProblemRow {
  id: string;
  type: string;
  target: string;
  syncInterval: number;
}

/** "github my-org/repo" */
export function providerLabel({ type, target }: { type: string; target: string }): string {
  return `${type} ${target}`;
}

/**
 * Turn sync outcomes into "GitOps sync failing" reports: a failed sync (the
 * provider could not be read) reports `bad`, a successful one `clear`. The
 * recovery time is the provider's sync interval. A provider that no longer
 * exists reports nothing.
 */
export function createGitopsSyncProblemReporter({
  handle,
  loadProvider,
  now = () => new Date(),
}: {
  handle: Pick<ProblemKindHandle<Key, Evidence>, "report">;
  loadProvider: (providerId: string) => Promise<GitopsProviderProblemRow | null>;
  now?: () => Date;
}): GitopsSyncOutcomeReporter {
  return async ({ providerId, error }) => {
    const provider = await loadProvider(providerId);
    if (!provider) return;
    const lastSyncError =
      error === null
        ? null
        : error.length > MAX_EVIDENCE_ERROR_CHARS
          ? `${error.slice(0, MAX_EVIDENCE_ERROR_CHARS)}…`
          : error;
    const label = providerLabel(provider);
    await handle.report({
      key: { providerId: provider.id },
      condition: error === null ? "clear" : "bad",
      severity: "error",
      title: `GitOps sync failing: ${label}`,
      summary:
        `GitOps provider **${label}** could not be synced, so changes in Git ` +
        "do not reach Checkstack." +
        (lastSyncError ? `\n\nError: ${lastSyncError}` : ""),
      evidence: {
        providerType: provider.type,
        target: provider.target,
        syncIntervalSeconds: provider.syncInterval,
        lastSyncError,
      },
      observedAt: now(),
      ...(provider.syncInterval > 0 ? { recoveryMs: provider.syncInterval * 1000 } : {}),
    });
  };
}

/** The `notifyFollowers` input for one "GitOps sync failing" message. */
export function buildGitopsSyncProblemDispatch({
  context,
}: {
  context: ProblemNotifyContext<Key, Evidence>;
}) {
  const { message, problem, idempotencyKey, flapSummary, defaultFollowerUserIds } = context;
  const label = providerLabel({
    type: problem.evidenceLatest.providerType,
    target: problem.evidenceLatest.target,
  });
  const recovered = message === "recovered";
  const title = recovered
    ? `GitOps sync recovered: ${label}`
    : message === "flapping"
      ? `GitOps sync flapping: ${label}`
      : message === "still-open"
        ? `GitOps sync still failing: ${label}`
        : problem.title;
  const body = recovered
    ? `GitOps provider **${label}** syncs successfully again.` +
      (flapSummary ? ` It ${flapSummary}.` : "")
    : message === "flapping"
      ? `GitOps provider **${label}** failed again shortly after it recovered. ` +
        "You will hear once it stayed healthy."
      : (problem.summary ?? `GitOps provider **${label}** is failing to sync.`);
  return {
    alertTypeId: gitopsSyncHealthAlertType.alertTypeId,
    about: [gitopsSyncHealthAlertType.about(gitopsProviderTarget, problem.key.providerId)],
    subjects: [createGitopsProviderSubject({ id: problem.key.providerId, name: label })],
    title,
    body,
    importance: recovered ? ("info" as const) : severityImportance({ severity: problem.severity }),
    collapseKey: gitopsProviderCollapseKey(problem.key.providerId),
    action: { label: "View problem", url: problem.href },
    idempotencyKey,
    ...(defaultFollowerUserIds.length > 0 ? { defaultFollowerUserIds } : {}),
  };
}
