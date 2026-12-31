import type {
  ProblemKindHandle,
  ProblemNotifyContext,
} from "@checkstack/problems-backend-api";
import { toStoredText } from "@checkstack/common";
import {
  severityImportance,
  type ProblemEvidenceOf,
  type ProblemKeyOf,
  type ProblemStoryInput,
  problemMessageStage,
} from "@checkstack/problems-common";
import {
  createGitopsProviderSubject,
  gitopsProblemMessages,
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
  /** The provider type's display name ("GitHub"); the loader resolves it from the type registry. */
  typeLabel: string;
}

/** "GitHub my-org/repo": the host's display name and the repository, never the provider type id. */
export function providerLabel({
  typeLabel,
  target,
}: {
  typeLabel?: string | undefined;
  target: string;
}): string {
  return typeLabel ? `${typeLabel} ${target}` : target;
}

/** Stable ids of the "GitOps sync failing" story. */
export const GITOPS_STORY_IDS = { group: "repository", item: "repository" } as const;

/** The error text of a failed sync without the JS `Error:` prefix. */
function plainError(error: string): string {
  return error.replace(/^(?:[A-Za-z]*Error):\s*/, "");
}

/**
 * The plain-language story of a provider's sync: the repository and host in
 * the headline, one finding (the repository could not be read) with the error
 * and the sync interval, and links to the provider.
 */
export function buildGitopsSyncStory({
  provider,
  error,
}: {
  provider: GitopsProviderProblemRow;
  error: string | null;
}): ProblemStoryInput {
  const m = gitopsProblemMessages;
  const failing = error !== null;
  const params = { target: provider.target, host: provider.typeLabel };
  const link = (role: "subject" | "primary", ref: typeof m.linkProvider) => ({
    namespace: "gitops",
    kindId: "provider",
    label: toStoredText({ ref, params: { target: provider.target } }),
    resourceType: "gitops.provider",
    resourceId: provider.id,
    role,
  });
  return {
    headline: toStoredText({ ref: failing ? m.headline : m.headlineRecovered, params }),
    findings: [
      {
        id: GITOPS_STORY_IDS.group,
        symptom: toStoredText({ ref: failing ? m.symptom : m.symptomRecovered }),
        items: [
          {
            id: GITOPS_STORY_IDS.item,
            label: toStoredText({ ref: m.itemRepository, params: { target: provider.target } }),
            context: toStoredText({ ref: m.itemContext, params: { host: provider.typeLabel } }),
            state: failing ? "failing" : "ok",
            facts: [
              ...(failing
                ? [
                    {
                      field: toStoredText({ ref: m.factError }),
                      value: plainError(error).slice(0, 200),
                    },
                  ]
                : []),
              ...(provider.syncInterval > 0
                ? [
                    {
                      field: toStoredText({ ref: m.factSyncEvery }),
                      value: { type: "duration" as const, ms: provider.syncInterval * 1000 },
                    },
                  ]
                : []),
            ],
          },
        ],
      },
    ],
    links: [link("subject", m.linkProvider), link("primary", m.linkOpenProvider)],
  };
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
    const label = providerLabel({ typeLabel: provider.typeLabel, target: provider.target });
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
        typeLabel: provider.typeLabel,
        target: provider.target,
        syncIntervalSeconds: provider.syncInterval,
        lastSyncError,
      },
      story: buildGitopsSyncStory({ provider, error }),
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
    typeLabel: problem.evidenceLatest.typeLabel,
    target: problem.evidenceLatest.target,
  });
  const recovered = message === "recovered";
  const title = recovered
    ? `GitOps sync recovered: ${label}`
    : message === "flapping"
      ? `GitOps sync keeps failing: ${label}`
      : message === "still-open"
        ? `GitOps sync still failing: ${label}`
        : problem.title;
  const body = recovered
    ? `GitOps provider **${label}** syncs successfully again.` +
      (flapSummary ? ` It ${flapSummary}.` : "")
    : message === "flapping"
      ? `GitOps provider **${label}** failed again shortly after it recovered. ` +
        "You will hear once it keeps working."
      : (problem.summary ?? `GitOps provider **${label}** is failing to sync.`);
  return {
    alertTypeId: gitopsSyncHealthAlertType.id,
    stage: problemMessageStage({ message }),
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
