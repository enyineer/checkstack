import { z } from "zod";
import { resolveRoute, Versioned } from "@checkstack/common";
import {
  createAlertTypeFactory,
  createCollapseKeyBuilder,
  createSubjectKindBuilder,
  defineNotificationTarget,
} from "@checkstack/notification-common";
import { defineProblemKind, type ProblemSeverity } from "@checkstack/problems-common";
import { pluginMetadata } from "./plugin-metadata";
import { scriptPackagesAccess } from "./access";
import { scriptPackagesRoutes } from "./routes";
import { AuditSeveritySchema, type AuditSeverity } from "./schemas";

/**
 * "Script package vulnerability": the daily audit found an advisory at or
 * above `AUDIT_NOTIFY_THRESHOLD` in the installed script-packages tree. One
 * problem per (package, advisory); it closes as soon as an audit no longer
 * finds it (recovery 0: an audit is a full re-scan, not a flaky probe).
 * Script-package managers see it and hear about it without a follow.
 */
export const scriptPackageVulnerabilityProblem = defineProblemKind({
  plugin: pluginMetadata,
  localId: "vulnerability",
  label: "Script package vulnerability",
  description:
    "The vulnerability audit found a security advisory in an installed script package.",
  icon: "ShieldExclamationPoint",
  key: new Versioned({ version: 1, schema: z.object({ packageName: z.string(), advisoryId: z.string() }) }),
  evidence: new Versioned({ version: 1, schema: z.object({
    packageName: z.string(),
    /** The installed version when the package is a direct allowlist entry. */
    installedVersion: z.string().nullable(),
    advisoryId: z.string(),
    title: z.string(),
    url: z.string().nullable(),
    advisorySeverity: AuditSeveritySchema,
    /** Affected version range (the audit reports no fixed-in range). */
    vulnerableVersions: z.string(),
    cvssScore: z.number().nullable(),
  }) }),
  gate: { by: "rule", rule: scriptPackagesAccess.manage },
  gateId: (key) => `${key.packageName} ${key.advisoryId}`,
  recovery: { defaultMs: 0 },
  defaultFollowers: "gate-rule-holders",
});

/** Problem severity of an advisory severity at or above the threshold. */
export function vulnerabilityProblemSeverity({
  severity,
}: {
  severity: AuditSeverity;
}): ProblemSeverity {
  if (severity === "critical") return "critical";
  if (severity === "high") return "error";
  return "warning";
}

/** The installed script packages as a followable notification resource. */
export interface ScriptPackagesFollowResource {
  scope: string;
  label: string;
}

/** The script-packages tree as a follow target (one resource: the tree). */
export const scriptPackagesTarget = defineNotificationTarget({
  pluginMetadata,
  localId: "packages",
  resourceKind: "script-packages",
  keyOf: ({ scope }: ScriptPackagesFollowResource) => scope,
  labelOf: ({ label }) => label,
  linkOf: () => resolveRoute(scriptPackagesRoutes.routes.settings),
});

/** The follow resource key of the installed script-packages tree. */
export const SCRIPT_PACKAGES_TREE_SCOPE = "installed";

const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

export const scriptPackageVulnerabilityAlertType = defineAlertType({
  localId: "vulnerability",
  about: [scriptPackagesTarget],
  display: {
    title: "Script package vulnerabilities",
    description: "A security advisory found in, or gone from, the installed script packages.",
    iconName: "ShieldExclamationPoint",
  },
});

/** Names the vulnerable package a notification is about. */
export const createScriptPackageSubject = createSubjectKindBuilder(pluginMetadata, "package");

/** One thread per advisory. */
export const scriptPackageAdvisoryCollapseKey = createCollapseKeyBuilder(
  pluginMetadata,
  "advisory",
);
