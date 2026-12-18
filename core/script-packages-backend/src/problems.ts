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
  AUDIT_NOTIFY_THRESHOLD,
  createScriptPackageSubject,
  SCRIPT_PACKAGES_TREE_SCOPE,
  scriptPackageAdvisoryCollapseKey,
  scriptPackagesTarget,
  scriptPackageVulnerabilityAlertType,
  vulnerabilityProblemSeverity,
  type AuditAdvisory,
  type scriptPackageVulnerabilityProblem,
} from "@checkstack/script-packages-common";
import { meetsThreshold } from "./audit-parse";

type Key = ProblemKeyOf<typeof scriptPackageVulnerabilityProblem>;
type Evidence = ProblemEvidenceOf<typeof scriptPackageVulnerabilityProblem>;

/** Identity of one advisory: `<package> <advisoryId>`. */
export function advisoryKey(advisory: { packageName: string; advisoryId: string }): string {
  return `${advisory.packageName} ${advisory.advisoryId}`;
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
  /** Installed version by package name (direct allowlist entries). */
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
          `${advisory.severity} security advisory: ${advisory.title || advisory.advisoryId}` +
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
  const advisory = evidence.title || evidence.advisoryId;
  const recovered = message === "recovered";
  const title = recovered
    ? `Vulnerability resolved: ${evidence.packageName}`
    : message === "escalated"
      ? `Vulnerability now ${evidence.advisorySeverity}: ${evidence.packageName}`
      : message === "still-open"
        ? `Vulnerable script package still installed: ${evidence.packageName}`
        : problem.title;
  const body = recovered
    ? `The audit no longer finds **${advisory}** in **${evidence.packageName}**.`
    : (problem.summary ?? `**${evidence.packageName}** has a security advisory: ${advisory}.`);
  return {
    alertTypeId: scriptPackageVulnerabilityAlertType.alertTypeId,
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
