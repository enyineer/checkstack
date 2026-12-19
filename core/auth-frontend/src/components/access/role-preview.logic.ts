import type {
  CapabilityCatalog,
  PreviewRoleChangeOutput,
} from "@checkstack/auth-common";
import { catalogEntryIndex, plural } from "../../lib/capability-registry";

/** One capability row in the diff dialog. */
export interface DiffCapability {
  id: string;
  title: string;
  description: string;
  adminLevel: boolean;
}

/** A feature's gained or lost capabilities. */
export interface DiffGroup {
  pluginId: string;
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
  /** Admin-level capabilities the change grants, by title. */
  adminLevelGained: string[];
  affectedText: string;
  warnings: string[];
  issues: DiffIssue[];
  /** True when access is identical before and after. */
  noAccessChange: boolean;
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
  for (const group of catalog.groups) {
    groups.set(group.pluginId, {
      pluginId: group.pluginId,
      title: group.title,
      capabilities: [],
    });
  }
  const orphans: DiffCapability[] = [];
  for (const id of ids) {
    const entry = index.get(id);
    const row: DiffCapability = {
      id,
      title: entry?.title ?? id,
      description: entry?.description ?? "",
      adminLevel: entry?.level === "admin",
    };
    const group = entry ? groups.get(entry.pluginId) : undefined;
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
    result.push({ pluginId: "other", title: "Other", capabilities: orphans });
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
  if (isNew) return "Nobody holds this role yet. Assign it to people afterwards.";
  const parts: string[] = [];
  if (affected.users > 0) parts.push(plural({ count: affected.users, word: "user" }));
  if (affected.applications > 0) {
    parts.push(plural({ count: affected.applications, word: "application" }));
  }
  if (affected.guests) parts.push("every visitor who is not signed in");
  if (parts.length === 0) return "Nobody holds this role right now.";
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
  if (path === "basePreset") return "Base preset";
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
  const index = catalogEntryIndex({ catalog });
  const gained = groupCapabilities({ ids: preview.diff.gainedCapabilities, catalog });
  const lost = groupCapabilities({ ids: preview.diff.lostCapabilities, catalog });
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
    gainedRules: preview.diff.gainedRules,
    lostRules: preview.diff.lostRules,
    adminLevelGained: preview.diff.adminLevelGained.map(
      (id) => index.get(id)?.title ?? id,
    ),
    affectedText: describeAffected({ affected: preview.affected, isNew }),
    warnings: preview.warnings,
    issues: preview.issues.map((issue) => ({
      subject: describeIssuePath({ path: issue.path, draft, catalog }),
      message: issue.message,
      fix: issue.fix,
    })),
    noAccessChange,
  };
}
