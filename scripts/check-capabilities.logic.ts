/**
 * Pure logic behind `scripts/check-capabilities.ts`: collect capabilities and
 * access rules from loaded `*-common` modules, then audit them.
 *
 * Kept free of file-system access so it is unit-tested without loading the
 * monorepo. See `scripts/check-capabilities.ts` for the CLI and its modes.
 */
import { z } from "zod";
import {
  validateCapabilityRegistry,
  type CapabilityDefinition,
  type CapabilityIssue,
} from "../core/common/src/index.ts";

const capabilityShape = z.object({
  id: z.string(),
  pluginId: z.string(),
  key: z.string(),
  title: z.string(),
  description: z.string(),
  level: z.enum(["view", "operate", "edit", "admin"]),
  ruleIds: z.array(z.string()),
  requires: z.array(z.string()),
  publicSafe: z.boolean(),
  ref: z.object({ capabilityId: z.string() }),
});

const accessRuleShape = z.object({
  id: z.string(),
  resource: z.string(),
  pluginId: z.string(),
  level: z.enum(["read", "operate", "manage"]),
});

/** A loaded module: export name -> exported value. */
export type LoadedModule = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function walk({
  value,
  visit,
  seen,
}: {
  value: unknown;
  visit: (value: unknown) => boolean;
  seen: Set<unknown>;
}): void {
  if (!isRecord(value) || seen.has(value)) return;
  seen.add(value);
  if (visit(value)) return;
  for (const child of Object.values(value)) walk({ value: child, visit, seen });
}

/**
 * Every capability exported by the modules (any nesting depth), deduplicated by
 * object identity so a re-exported record is counted once. Duplicate IDS from
 * different objects are kept so validation can report them.
 */
export function collectCapabilities({
  modules,
}: {
  modules: readonly LoadedModule[];
}): CapabilityDefinition[] {
  const found: CapabilityDefinition[] = [];
  const seen = new Set<unknown>();
  for (const mod of modules) {
    walk({
      value: mod,
      seen,
      visit: (value) => {
        if (!capabilityShape.safeParse(value).success) return false;
        found.push(value as unknown as CapabilityDefinition);
        return true;
      },
    });
  }
  return found;
}

/** Qualified ids (`<pluginId>.<id>`) of every access rule the modules export. */
export function collectQualifiedRuleIds({
  modules,
}: {
  modules: readonly LoadedModule[];
}): string[] {
  const ids = new Set<string>();
  const seen = new Set<unknown>();
  for (const mod of modules) {
    walk({
      value: mod,
      seen,
      visit: (value) => {
        const parsed = accessRuleShape.safeParse(value);
        if (!parsed.success) return false;
        ids.add(`${parsed.data.pluginId}.${parsed.data.id}`);
        return true;
      },
    });
  }
  return [...ids].toSorted();
}

export interface CapabilityAudit {
  capabilityCount: number;
  ruleCount: number;
  registryIssues: CapabilityIssue[];
  /** Qualified rule ids that no capability claims. */
  unclaimedRules: string[];
  /** Capability rule ids that no exported access rule defines. */
  unknownRules: string[];
}

export function auditCapabilities({
  capabilities,
  ruleIds,
}: {
  capabilities: readonly CapabilityDefinition[];
  ruleIds: readonly string[];
}): CapabilityAudit {
  const claimed = new Set(capabilities.flatMap((c) => c.ruleIds));
  const known = new Set(ruleIds);
  return {
    capabilityCount: capabilities.length,
    ruleCount: ruleIds.length,
    registryIssues: validateCapabilityRegistry({ capabilities }),
    unclaimedRules: ruleIds.filter((id) => !claimed.has(id)).toSorted(),
    unknownRules: [...claimed].filter((id) => !known.has(id)).toSorted(),
  };
}

/**
 * Exit code policy. Default: only registry issues (and capability rules that do
 * not exist) fail; rules that belong to no capability are reported but allowed
 * until every plugin declares capabilities (wave 2). `strict` also fails on
 * unclaimed rules; `reportOnly` never fails.
 */
export function exitCodeFor({
  audit,
  strict,
  reportOnly,
}: {
  audit: CapabilityAudit;
  strict: boolean;
  reportOnly: boolean;
}): 0 | 1 {
  if (reportOnly) return 0;
  if (audit.registryIssues.length > 0 || audit.unknownRules.length > 0) return 1;
  if (strict && audit.unclaimedRules.length > 0) return 1;
  return 0;
}

export function formatAudit({ audit }: { audit: CapabilityAudit }): string {
  const lines: string[] = [
    `Capabilities: ${audit.capabilityCount}, access rules: ${audit.ruleCount}.`,
  ];
  if (audit.registryIssues.length > 0) {
    lines.push("", "Registry issues:");
    for (const issue of audit.registryIssues) {
      lines.push(`  - [${issue.code}] ${issue.message}`, `      fix: ${issue.fix}`);
    }
  }
  if (audit.unknownRules.length > 0) {
    lines.push("", "Capability rules that no access rule defines:");
    for (const id of audit.unknownRules) lines.push(`  - ${id}`);
  }
  if (audit.unclaimedRules.length > 0) {
    lines.push("", `Rules that belong to no capability (${audit.unclaimedRules.length}):`);
    for (const id of audit.unclaimedRules) lines.push(`  - ${id}`);
  }
  return lines.join("\n");
}
