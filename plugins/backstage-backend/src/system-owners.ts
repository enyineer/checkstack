import {
  ownerTeamOf,
  normalizeGroupRef,
  type TeamSyncOptions,
} from "@checkstack/backstage-common";

import type { BackstageCatalogReport } from "./import-provider";
import type { ReportedEntityLink } from "./reporter";

/**
 * The owning team of imported systems (plan v2, decision 3): the import gives a
 * system the team of its Backstage owner, by the provider's team settings. Once
 * per system, and never to a system a team already owns, so what people change
 * in the system's team access afterwards stays.
 */
export interface SystemOwnersPort {
  /** The provider's team settings. */
  loadSettings(): Promise<{ options: TeamSyncOptions; defaultOwnerGroup: string | undefined }>;
  /** The teams the team sync made or adopted for this provider's groups. */
  listManagedTeams(): Promise<ReadonlyArray<{ groupRef: string; teamId: string }>>;
  listTeamIds(): Promise<string[]>;
  /** The systems among `systemIds` that already got a team from the import. */
  listAssigned(systemIds: readonly string[]): Promise<string[]>;
  /** The owning team of each system that has one. */
  listOwners(systemIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
  setOwner(args: { systemId: string; teamId: string }): Promise<void>;
  recordAssigned(args: { systemId: string; teamId: string }): Promise<void>;
}

/** Assign the owning teams that are missing. Returns how many systems got one. */
export async function assignSystemOwners({
  port,
  imported,
  catalog,
}: {
  port: SystemOwnersPort;
  imported: readonly ReportedEntityLink[];
  catalog: Pick<BackstageCatalogReport, "owners" | "groupRefs">;
}): Promise<number> {
  const assigned = new Set(await port.listAssigned(imported.map((link) => link.systemId)));
  // A system whose entity is gone from the catalog has no owner to read.
  const open = imported.flatMap(({ entityRef, systemId }) => {
    const entity = catalog.owners.get(entityRef);
    return entity === undefined || assigned.has(systemId) ? [] : [{ systemId, ...entity }];
  });
  if (open.length === 0) return 0;

  const [{ options, defaultOwnerGroup }, managed, teamIds, owners] = await Promise.all([
    port.loadSettings(),
    port.listManagedTeams(),
    port.listTeamIds(),
    port.listOwners(open.map(({ systemId }) => systemId)),
  ]);
  const existingTeams = new Set(teamIds);
  const managedTeams = new Map(
    managed.map(({ groupRef, teamId }) => [normalizeGroupRef({ ref: groupRef }), teamId]),
  );
  let count = 0;
  for (const { systemId, owner, namespace } of open) {
    const current = owners.get(systemId);
    if (current !== undefined) {
      await port.recordAssigned({ systemId, teamId: current });
      continue;
    }
    const teamId = ownerTeamOf({
      owner,
      namespace,
      defaultOwnerGroup,
      groupRefs: catalog.groupRefs,
      managedTeams,
      teamIds: existingTeams,
      options,
    });
    if (teamId === undefined) continue;
    await port.setOwner({ systemId, teamId });
    await port.recordAssigned({ systemId, teamId });
    count += 1;
  }
  return count;
}
