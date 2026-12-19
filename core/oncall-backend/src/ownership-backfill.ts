import { createHash } from "node:crypto";
import type { AttachmentDefinition } from "@checkstack/oncall-common";

/**
 * Schedules and policies the first migration created from "on call" system
 * contacts have no owning team (a migration cannot write relation tuples: they
 * live in the auth plugin). This boot backfill gives each the owning team of
 * its system, through the auth API, idempotently.
 */

/** The id the migration SQL derives: `md5('oncall-migration:<kind>:<system>')::uuid::text`. */
export function migratedId({
  kind,
  systemId,
}: {
  kind: "schedule" | "policy";
  systemId: string;
}): string {
  const hex = createHash("md5")
    .update(`oncall-migration:${kind}:${systemId}`)
    .digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface BackfillItem {
  objectKind: "schedule" | "policy";
  objectId: string;
  systemId: string;
}

/**
 * Pure: the migrated objects among the attachments (a system attachment whose
 * schedule / policy carries the migration's derived id for that system).
 */
export function migratedObjects({
  attachments,
}: {
  attachments: readonly Pick<
    AttachmentDefinition,
    "targetKind" | "targetId" | "scheduleId" | "policyId"
  >[];
}): BackfillItem[] {
  const out: BackfillItem[] = [];
  for (const a of attachments) {
    if (a.targetKind !== "system") continue;
    if (
      a.scheduleId === migratedId({ kind: "schedule", systemId: a.targetId })
    ) {
      out.push({
        objectKind: "schedule",
        objectId: a.scheduleId,
        systemId: a.targetId,
      });
    }
    if (
      a.policyId &&
      a.policyId === migratedId({ kind: "policy", systemId: a.targetId })
    ) {
      out.push({
        objectKind: "policy",
        objectId: a.policyId,
        systemId: a.targetId,
      });
    }
  }
  return out;
}

/** Pure: the owner writes still to do, given who owns what and each system's team. */
export function planOwnerWrites({
  items,
  ownedObjectIds,
  systemOwnerTeam,
}: {
  items: readonly BackfillItem[];
  ownedObjectIds: ReadonlySet<string>;
  systemOwnerTeam: ReadonlyMap<string, string>;
}): Array<BackfillItem & { teamId: string }> {
  const out: Array<BackfillItem & { teamId: string }> = [];
  for (const item of items) {
    if (ownedObjectIds.has(item.objectId)) continue;
    const teamId = systemOwnerTeam.get(item.systemId);
    if (teamId) out.push({ ...item, teamId });
  }
  return out;
}

/** The calls the runtime backfill makes on the auth plugin. */
export interface BackfillAuth {
  getObjectOwners(args: {
    objectType: string;
    objectIds: string[];
    fallbackToEditors?: boolean;
  }): Promise<{ owners: Array<{ objectId: string }> }>;
  writeRelation(args: {
    objectType: string;
    objectId: string;
    teamId: string;
    relation: "owner";
  }): Promise<unknown>;
}

/**
 * Give every migrated schedule and policy without an owner the owning team of
 * its system, through the auth API (never cross-plugin SQL). Idempotent: an
 * object that has an owner is left alone, so a second boot writes nothing.
 * Failures are logged; the next boot retries.
 */
export async function backfillMigratedOwners({
  service,
  directory,
  auth,
  logger,
  scheduleType,
  policyType,
}: {
  service: { listAllAttachments(): Promise<AttachmentDefinition[]> };
  directory: {
    ownerTeamIds(args: {
      kind: "system";
      ids: string[];
    }): Promise<Map<string, string>>;
  };
  auth: BackfillAuth;
  logger: { info(message: string): void; warn(message: string): void };
  scheduleType: string;
  policyType: string;
}): Promise<number> {
  try {
    const items = migratedObjects({
      attachments: await service.listAllAttachments(),
    });
    if (items.length === 0) return 0;
    const owned = new Set<string>();
    for (const [objectKind, objectType] of [
      ["schedule", scheduleType],
      ["policy", policyType],
    ] as const) {
      const ids = items
        .filter((i) => i.objectKind === objectKind)
        .map((i) => i.objectId);
      if (ids.length === 0) continue;
      const { owners } = await auth.getObjectOwners({
        objectType,
        objectIds: ids,
        fallbackToEditors: true,
      });
      for (const o of owners) owned.add(o.objectId);
    }
    const systemOwnerTeam = await directory.ownerTeamIds({
      kind: "system",
      ids: [...new Set(items.map((i) => i.systemId))],
    });
    const writes = planOwnerWrites({
      items,
      ownedObjectIds: owned,
      systemOwnerTeam,
    });
    for (const write of writes) {
      await auth.writeRelation({
        objectType: write.objectKind === "schedule" ? scheduleType : policyType,
        objectId: write.objectId,
        teamId: write.teamId,
        relation: "owner",
      });
    }
    if (writes.length > 0) {
      logger.info(
        `On-call: gave ${writes.length} migrated schedule(s) and polic(ies) an owning team`,
      );
    }
    return writes.length;
  } catch (error) {
    logger.warn(
      `On-call owner backfill failed (retried at the next boot): ${String(error)}`,
    );
    return 0;
  }
}
