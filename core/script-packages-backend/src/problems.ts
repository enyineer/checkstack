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
  AUDIT_NOTIFY_THRESHOLD,
  AUDIT_SEVERITY_LABELS,
  createScriptPackageSubject,
  SCRIPT_PACKAGES_TREE_SCOPE,
  scriptPackageAdvisoryCollapseKey,
  scriptPackageProblemMessages,
  scriptPackagesTarget,
  scriptPackageVulnerabilityAlertType,
  vulnerabilityProblemSeverity,
  type AuditAdvisory,
  type scriptPackageVulnerabilityProblem,
} from "@checkstack/script-packages-common";
import { meetsThreshold } from "./audit-parse";

type Key = ProblemKeyOf<typeof scriptPackageVulnerabilityProblem>;
type Evidence = ProblemEvidenceOf<typeof scriptPackageVulnerabilityProblem>;

/** An advisory without a title is cited by its published reference (GHSA-...), which people read. */
function advisoryReference({ advisoryId: reference }: { advisoryId: string }): string {
  return reference;
}

/** Identity of one advisory: `<package> <advisoryId>`. */
export function advisoryKey(advisory: { packageName: string; advisoryId: string }): string {
  return `${advisory.packageName} ${advisory.advisoryId}`;
}

/** The severity inside a sentence: "a medium security advisory". */
const severityInText = ({ severity }: { severity: AuditAdvisory["severity"] }): string =>
  AUDIT_SEVERITY_LABELS[severity].toLowerCase();

const MAX_ADVISORY_TITLE = 140;

/** Stable ids of the story: the group is fixed, the item is the advisory. */
export const VULNERABILITY_STORY_GROUP_ID = "advisory";

/**
 * The plain-language story of one advisory in one package: the package and its
 * severity in the headline, one finding (the advisory) with human facts, and
 * links to the package and the script-packages settings.
 */
export function buildVulnerabilityStory({
  advisory,
  installedVersion,
  condition,
}: {
  advisory: AuditAdvisory;
  installedVersion: string | null;
  condition: "bad" | "clear";
}): ProblemStoryInput {
  const m = scriptPackageProblemMessages;
  const failing = condition === "bad";
  const name = advisory.packageName;
  const title =
    advisory.title.length > MAX_ADVISORY_TITLE
      ? `${advisory.title.slice(0, MAX_ADVISORY_TITLE - 1)}...`
      : advisory.title;
  const params = { package: name, severity: severityInText({ severity: advisory.severity }), advisory: title };
  const headlineRef = failing
    ? title === ""
      ? m.headlineNoTitle
      : m.headline
    : title === ""
      ? m.headlineResolvedNoTitle
      : m.headlineResolved;
  const link = (role: "subject" | "primary", ref: typeof m.linkPackage) => ({
    namespace: "script-packages",
    kindId: "package",
    label: toStoredText({ ref, params: { package: name } }),
    resourceType: "script-packages.package",
    resourceId: name,
    role,
  });
  return {
    headline: toStoredText({ ref: headlineRef, params }),
    findings: [
      {
        id: VULNERABILITY_STORY_GROUP_ID,
        symptom: toStoredText({ ref: failing ? m.symptom : m.symptomResolved }),
        items: [
          {
            id: advisory.advisoryId,
            label: toStoredText({ ref: m.itemAdvisory, params: { package: name } }),
            context: toStoredText({ ref: m.context }),
            state: failing ? "failing" : "ok",
            facts: [
              { field: toStoredText({ ref: m.factSeverity }), value: AUDIT_SEVERITY_LABELS[advisory.severity] },
              ...(installedVersion
                ? [{ field: toStoredText({ ref: m.factInstalledVersion }), value: installedVersion }]
                : []),
              ...(advisory.vulnerableVersions === ""
                ? []
                : [
                    {
                      field: toStoredText({ ref: m.factAffectedVersions }),
                      value: advisory.vulnerableVersions,
                    },
                  ]),
              ...(advisory.cvssScore === null
                ? []
                : [{ field: toStoredText({ ref: m.factScore }), value: { type: "number" as const, value: advisory.cvssScore }, worseWhen: "higher" as const }]),
            ],
          },
        ],
      },
    ],
    links: [link("subject", m.linkPackage), link("primary", m.linkOpenPackages)],
  };
}

/** What one audit pass reported. */
export interface VulnerabilityReportSummary {
  /** Advisories at or above the threshold reported `bad`. */
  reported: number;
  /** Previously reported advisories reported `clear`. */
  cleared: number;
}

/**
 * Turn one audit pass into "Script package vulnerability" reports:
 * - every current advisory at or above `AUDIT_NOTIFY_THRESHOLD` reports `bad`
 *   (re-reporting an open one is a no-op; an escalation raises its severity);
 * - every advisory of `previous` (the durably stored findings of the last pass,
 *   any lockfile hash) at or above the threshold that the current pass no
 *   longer has there (fixed, removed, or de-escalated below the threshold)
 *   reports `clear`.
 * The problems platform is the notification de-dup: an unchanged set opens
 * nothing new, so it notifies nobody. Throws when any report fails, so the
 * caller keeps the previous findings for the next pass to retry the clears.
 */
export async function reportVulnerabilityProblems({
  handle,
  previous,
  current,
  installedVersions,
  now = () => new Date(),
}: {
  handle: Pick<ProblemKindHandle<Key, Evidence>, "report">;
  previous: AuditAdvisory[];
  current: AuditAdvisory[];
  /** Installed version by package name. */
  installedVersions: ReadonlyMap<string, string>;
  now?: () => Date;
}): Promise<VulnerabilityReportSummary> {
  const open = current.filter((a) => meetsThreshold(a.severity, AUDIT_NOTIFY_THRESHOLD));
  const openKeys = new Set(open.map((a) => advisoryKey(a)));
  const observedAt = now();
  const failures: unknown[] = [];
  const report = async (advisory: AuditAdvisory, condition: "bad" | "clear") => {
    const installedVersion = installedVersions.get(advisory.packageName) ?? null;
    try {
      await handle.report({
        key: { packageName: advisory.packageName, advisoryId: advisory.advisoryId },
        condition,
        severity: vulnerabilityProblemSeverity({ severity: advisory.severity }),
        title: `Vulnerable script package: ${advisory.packageName}`,
        summary:
          `**${advisory.packageName}**${installedVersion ? ` ${installedVersion}` : ""} has a ` +
          `${severityInText({ severity: advisory.severity })} security advisory: ${advisory.title || advisoryReference(advisory)}` +
          (advisory.vulnerableVersions ? ` (affected: ${advisory.vulnerableVersions})` : "") +
          ".",
        evidence: {
          packageName: advisory.packageName,
          installedVersion,
          advisoryId: advisory.advisoryId,
          title: advisory.title,
          url: advisory.url,
          advisorySeverity: advisory.severity,
          vulnerableVersions: advisory.vulnerableVersions,
          cvssScore: advisory.cvssScore,
        },
        story: buildVulnerabilityStory({ advisory, installedVersion, condition }),
        observedAt,
      });
    } catch (error) {
      failures.push(error);
    }
  };

  for (const advisory of open) await report(advisory, "bad");
  const seen = new Set<string>();
  let cleared = 0;
  for (const advisory of previous) {
    const key = advisoryKey(advisory);
    if (openKeys.has(key) || seen.has(key)) continue;
    if (!meetsThreshold(advisory.severity, AUDIT_NOTIFY_THRESHOLD)) continue;
    seen.add(key);
    cleared++;
    await report(advisory, "clear");
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, `${failures.length} vulnerability report(s) failed`);
  }
  return { reported: open.length, cleared };
}

/** The `notifyFollowers` input for one "Script package vulnerability" message. */
export function buildVulnerabilityProblemDispatch({
  context,
}: {
  context: ProblemNotifyContext<Key, Evidence>;
}) {
  const { message, problem, idempotencyKey, defaultFollowerUserIds } = context;
  const evidence = problem.evidenceLatest;
  const advisory = evidence.title || advisoryReference(evidence);
  const recovered = message === "recovered";
  const title = recovered
    ? `Vulnerability resolved: ${evidence.packageName}`
    : message === "escalated"
      ? `Vulnerability now ${severityInText({ severity: evidence.advisorySeverity })}: ${evidence.packageName}`
      : message === "still-open"
        ? `Vulnerable script package still installed: ${evidence.packageName}`
        : problem.title;
  const body = recovered
    ? `The audit no longer finds **${advisory}** in **${evidence.packageName}**.`
    : (problem.summary ?? `**${evidence.packageName}** has a security advisory: ${advisory}.`);
  return {
    alertTypeId: scriptPackageVulnerabilityAlertType.id,
    stage: problemMessageStage({ message }),
    about: [
      scriptPackageVulnerabilityAlertType.about(scriptPackagesTarget, SCRIPT_PACKAGES_TREE_SCOPE),
    ],
    subjects: [
      createScriptPackageSubject({
        id: evidence.packageName,
        name: evidence.installedVersion
          ? `${evidence.packageName}@${evidence.installedVersion}`
          : evidence.packageName,
        ...(evidence.url ? { url: evidence.url } : {}),
      }),
    ],
    title,
    body,
    importance: recovered ? ("info" as const) : severityImportance({ severity: problem.severity }),
    collapseKey: scriptPackageAdvisoryCollapseKey(advisoryKey(problem.key)),
    action: { label: "View problem", url: problem.href },
    idempotencyKey,
    ...(defaultFollowerUserIds.length > 0 ? { defaultFollowerUserIds } : {}),
  };
}
