import type { CapabilityLevel } from "@checkstack/common";
import type {
  CapabilityCatalog,
  PreviewRoleChangeOutput,
} from "@checkstack/auth-common";
import { catalogEntryIndex, plural } from "../../lib/capability-registry";

/** A role without any permission can be saved, but says what that means. */
export const NOTHING_ALLOWED = "This role does not allow anything yet.";

/** One capability row in the diff dialog. */
export interface DiffCapability {
  id: string;
  title: string;
  description: string;
  level: CapabilityLevel | undefined;
}

/** A feature's gained or lost capabilities. */
export interface DiffGroup {
  title: string;
  capabilities: DiffCapability[];
}

/** A validation problem with where it is and how to fix it, in words. */
export interface DiffIssue {
  /** The capability or field the issue is about, when it can be named. */
  subject?: string;
  message: string;
  fix: string;
}

/** Everything the diff dialog renders, derived from `previewRoleChange`. */
export interface RoleDiffModel {
  /** False when the server rejected the draft: Save stays disabled. */
  canSave: boolean;
  headline: string;
  gained: DiffGroup[];
  lost: DiffGroup[];
  gainedRules: string[];
  lostRules: string[];
  affectedText: string;
  warnings: string[];
  issues: DiffIssue[];
  /** What to say instead of a list when access is the same before and after. */
  noChangeText: string | undefined;
}

function groupCapabilities({
  ids,
  catalog,
}: {
  ids: readonly string[];
  catalog: CapabilityCatalog;
}): DiffGroup[] {
  const index = catalogEntryIndex({ catalog });
  const groups = new Map<string, DiffGroup>();
  const groupOf = new Map<string, string>();
  for (const group of catalog.groups) {
    groups.set(group.title, { title: group.title, capabilities: [] });
    for (const capability of group.capabilities) groupOf.set(capability.id, group.title);
  }
  const orphans: DiffCapability[] = [];
  for (const id of ids) {
    const entry = index.get(id);
    const row: DiffCapability = {
      id,
      title: entry?.title ?? id,
      description: entry?.description ?? "",
      level: entry?.level,
    };
    const group = groups.get(groupOf.get(id) ?? "");
    if (group) group.capabilities.push(row);
    else orphans.push(row);
  }
  const result = [...groups.values()]
    .filter((group) => group.capabilities.length > 0)
    .map((group) => ({
      ...group,
      capabilities: group.capabilities.toSorted((a, b) =>
        a.title.localeCompare(b.title),
      ),
    }))
    .toSorted((a, b) => a.title.localeCompare(b.title));
  if (orphans.length > 0) {
    result.push({ title: "Other", capabilities: orphans });
  }
  return result;
}

/** "Affects 3 users and 1 application", "Affects every visitor who is not signed in", ... */
export function describeAffected({
  affected,
  isNew,
}: {
  affected: PreviewRoleChangeOutput["affected"];
  isNew: boolean;
}): string {
  if (isNew) return "Nobody has this role yet. Give it to people when it is saved.";
  const parts: string[] = [];
  if (affected.users > 0) parts.push(plural({ count: affected.users, word: "user" }));
  if (affected.applications > 0) {
    parts.push(plural({ count: affected.applications, word: "application" }));
  }
  if (affected.guests) parts.push("every visitor who is not signed in");
  if (parts.length === 0) return "Nobody has this role right now.";
  return `Affects ${parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`}.`;
}

/** Name the thing a draft issue path points at (`addedCapabilities.2` -> its title). */
export function describeIssuePath({
  path,
  draft,
  catalog,
}: {
  path: string;
  draft: {
    addedCapabilities?: readonly string[];
    removedCapabilities?: readonly string[];
    extraRules?: readonly string[];
  };
  catalog: CapabilityCatalog;
}): string | undefined {
  const index = catalogEntryIndex({ catalog });
  const match = /^(addedCapabilities|removedCapabilities|extraRules)\.(\d+)$/.exec(path);
  if (match) {
    const list = draft[match[1] as keyof typeof draft] ?? [];
    const value = list[Number(match[2])];
    if (value === undefined) return undefined;
    return match[1] === "extraRules" ? value : (index.get(value)?.title ?? value);
  }
  if (path === "basePreset") return "Start from";
  return undefined;
}

/**
 * The diff dialog's view model: what is gained and lost grouped by feature, the
 * people affected in words, every warning and every validation issue with its
 * fix.
 */
export function buildRoleDiffModel({
  preview,
  catalog,
  draft,
  isNew,
}: {
  preview: PreviewRoleChangeOutput;
  catalog: CapabilityCatalog;
  draft: {
    addedCapabilities?: readonly string[];
    removedCapabilities?: readonly string[];
    extraRules?: readonly string[];
  };
  isNew: boolean;
}): RoleDiffModel {
  const gained = groupCapabilities({ ids: preview.diff.gainedCapabilities, catalog });
  const lost = groupCapabilities({ ids: preview.diff.lostCapabilities, catalog });
  // A rule of a listed permission is not news; only the others are named apart.
  const index = catalogEntryIndex({ catalog });
  const unnamed = ({ rules, capabilityIds }: { rules: readonly string[]; capabilityIds: readonly string[] }) => {
    const named = new Set(capabilityIds.flatMap((id) => index.get(id)?.ruleIds ?? []));
    return rules.filter((rule) => !named.has(rule));
  };
  const noAccessChange =
    preview.diff.gainedCapabilities.length === 0 &&
    preview.diff.lostCapabilities.length === 0 &&
    preview.diff.gainedRules.length === 0 &&
    preview.diff.lostRules.length === 0;
  return {
    canSave: preview.valid && preview.issues.length === 0,
    headline: preview.summary,
    gained,
    lost,
    gainedRules: unnamed({
      rules: preview.diff.gainedRules,
      capabilityIds: preview.diff.gainedCapabilities,
    }),
    lostRules: unnamed({
      rules: preview.diff.lostRules,
      capabilityIds: preview.diff.lostCapabilities,
    }),
    affectedText: describeAffected({ affected: preview.affected, isNew }),
    warnings: preview.warnings,
    issues: preview.issues.map((issue) => ({
      subject: describeIssuePath({ path: issue.path, draft, catalog }),
      message: issue.message,
      fix: issue.fix,
    })),
    noChangeText: noAccessChange
      ? preview.effectiveCapabilities.length === 0 && !draft.extraRules?.length
        ? NOTHING_ALLOWED
        : "Nobody's access changes. Only the name or the description does."
      : undefined,
  };
}
