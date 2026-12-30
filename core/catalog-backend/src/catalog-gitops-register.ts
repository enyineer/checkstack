import { type GitOpsKindExtensionPoint } from "@checkstack/gitops-backend-api";
import { catalogContract } from "@checkstack/catalog-common";
import {
  environmentKindStatic,
  groupKindStatic,
  systemEnvironmentsExtensionStatic,
  systemGroupsExtensionStatic,
  systemKindStatic,
} from "./catalog-gitops-kinds";
import {
  CatalogNotFoundError,
  type CatalogWriteService,
} from "./services/catalog-writes";

/**
 * The read side the GitOps extensions need to diff memberships (reads only:
 * every WRITE goes through the shared {@link CatalogWriteService}).
 */
export interface CatalogGitOpsReads {
  getGroupsForSystem: (
    systemId: string,
  ) => Promise<ReadonlyArray<{ groupId: string }>>;
}

/**
 * The catalog's GitOps kinds and extensions, with their reconcile logic. The
 * schema and documentation of each live next to it in `catalog-gitops-kinds.ts`
 * (so the repository-wide kind-docs test can validate them without a database).
 *
 * Every write goes through the SAME write service the RPC router uses
 * (`services/catalog-writes.ts`), so a GitOps write gets every side effect an
 * API write gets: the reactive entity write / tombstone (cross-plugin cleanup,
 * `catalog.created` / `catalog.deleted` triggers), notification resources and
 * parents, cache invalidation, the `catalog.changed` broadcast, the
 * environment-deleted hook and the system-name uniqueness check. GitOps has no
 * RPC caller, so per-caller checks (team ownership, group read checks) do not
 * apply: GitOps is an admin-trusted path.
 *
 * The write service and reads are resolved lazily, when a reconcile first
 * runs (always after `init`).
 */
export function registerCatalogGitOpsKinds({
  kindRegistry,
  getWrites,
  getReads,
}: {
  kindRegistry: GitOpsKindExtensionPoint;
  getWrites: () => CatalogWriteService;
  getReads: () => CatalogGitOpsReads;
}): void {
  // Register kind: System
  kindRegistry.register({
    // Free-form custom fields (mirror "Environment"): `spec.fields` surface to
    // health-check config templating as `{{ system.metadata.<key> }}`.
    // Schema + docs live in catalog-gitops-kinds.ts.
    ...systemKindStatic,
    reconcile: async ({ entity, existingEntityId, context }) => {
      const writes = getWrites();
      const displayName = entity.metadata.title ?? entity.metadata.name;
      const data = {
        name: displayName,
        description: entity.metadata.description,
        metadata: entity.spec.fields ?? {},
      };

      if (existingEntityId) {
        try {
          // Declarative: the manifest is the whole truth, so an absent
          // description clears the stored one (`undefined` would leave it).
          await writes.updateSystem({
            id: existingEntityId,
            data: { ...data, description: data.description ?? null },
          });
          context.logger.info(
            `GitOps: updated System "${displayName}" (id: ${existingEntityId})`,
          );
          return { entityId: existingEntityId };
        } catch (error) {
          // The tracked system is gone: converge by creating it again.
          if (!(error instanceof CatalogNotFoundError)) throw error;
        }
      }

      const system = await writes.createSystem({ data });
      context.logger.info(
        `GitOps: created System "${displayName}" (id: ${system.id})`,
      );
      return { entityId: system.id };
    },
    // The API delete: its declared `deletes` releases the system's grants.
    deleteProcedure: catalogContract.deleteSystem,
    delete: async ({ entityId, context }) => {
      if (!entityId) return;
      await getWrites().deleteSystem({ id: entityId });
      context.logger.info(`GitOps: deleted System (id: ${entityId})`);
    },
  });

  // Register kind extension: System -> groups
  kindRegistry.registerKindExtension({
    ...systemGroupsExtensionStatic,
    reconcile: async ({ entity, extensionSpec, entityId, context }) => {
      // An omitted namespace never reaches here (the sync skips it, leaving
      // memberships alone); an explicit `groups: []` IS the desired empty set.
      if (!extensionSpec) return;

      const writes = getWrites();
      const desiredGroupIds = new Set<string>();

      for (const entry of extensionSpec) {
        const groupId = await context.resolveEntityRef({
          apiVersion: entry.apiVersion,
          kind: entry.kind,
          entityName: entry.name,
        });
        if (!groupId) {
          throw new Error(
            `Cannot resolve ${entry.kind} ref "${entry.name}" - ensure the entity exists`,
          );
        }
        desiredGroupIds.add(groupId);
      }

      const current = await getReads().getGroupsForSystem(entityId);
      const currentGroupIds = new Set(current.map((row) => row.groupId));

      for (const groupId of desiredGroupIds) {
        if (currentGroupIds.has(groupId)) continue;
        await writes.addSystemToGroup({ groupId, systemId: entityId });
        context.logger.info(
          `GitOps: associated System "${entity.metadata.name}" with Group ${groupId}`,
        );
      }

      // Remove stale associations not in the spec
      for (const groupId of currentGroupIds) {
        if (desiredGroupIds.has(groupId)) continue;
        await writes.removeSystemFromGroup({ groupId, systemId: entityId });
        context.logger.info(
          `GitOps: removed stale association ${groupId} from System "${entity.metadata.name}"`,
        );
      }
    },
  });

  // Register kind: Group
  kindRegistry.register({
    ...groupKindStatic,
    reconcile: async ({ entity, existingEntityId, context }) => {
      const writes = getWrites();
      const displayName = entity.metadata.title ?? entity.metadata.name;

      if (existingEntityId) {
        try {
          await writes.updateGroup({
            id: existingEntityId,
            data: { name: displayName },
          });
          context.logger.info(
            `GitOps: updated Group "${displayName}" (id: ${existingEntityId})`,
          );
          return { entityId: existingEntityId };
        } catch (error) {
          if (!(error instanceof CatalogNotFoundError)) throw error;
        }
      }

      const group = await writes.createGroup({ data: { name: displayName } });
      context.logger.info(
        `GitOps: created Group "${displayName}" (id: ${group.id})`,
      );
      return { entityId: group.id };
    },
    deleteProcedure: catalogContract.deleteGroup,
    delete: async ({ entityId, context }) => {
      if (!entityId) return;
      await getWrites().deleteGroup({ id: entityId });
      context.logger.info(`GitOps: deleted Group (id: ${entityId})`);
    },
  });

  // Register kind: Environment (mirror "Group")
  kindRegistry.register({
    ...environmentKindStatic,
    reconcile: async ({ entity, existingEntityId, context }) => {
      const writes = getWrites();
      const displayName = entity.metadata.title ?? entity.metadata.name;
      const data = {
        name: displayName,
        description: entity.metadata.description,
        metadata: entity.spec.fields ?? {},
      };

      if (existingEntityId) {
        try {
          // Declarative, like the System: an absent description clears.
          await writes.updateEnvironment({
            id: existingEntityId,
            data: { ...data, description: data.description ?? null },
          });
          context.logger.info(
            `GitOps: updated Environment "${displayName}" (id: ${existingEntityId})`,
          );
          return { entityId: existingEntityId };
        } catch (error) {
          if (!(error instanceof CatalogNotFoundError)) throw error;
        }
      }

      const environment = await writes.createEnvironment({ data });
      context.logger.info(
        `GitOps: created Environment "${displayName}" (id: ${environment.id})`,
      );
      return { entityId: environment.id };
    },
    deleteProcedure: catalogContract.deleteEnvironment,
    delete: async ({ entityId, context }) => {
      if (!entityId) return;
      // Emits the environment-deleted hook, like the admin API.
      await getWrites().deleteEnvironment({ id: entityId });
      context.logger.info(`GitOps: deleted Environment (id: ${entityId})`);
    },
  });

  // Register kind extension: System -> environments (mirror System -> groups)
  kindRegistry.registerKindExtension({
    ...systemEnvironmentsExtensionStatic,
    reconcile: async ({ entity, extensionSpec, entityId, context }) => {
      // As for groups: omitted = untouched (never reaches here), `[]` = none.
      if (!extensionSpec) return;

      const environmentIds: string[] = [];
      for (const entry of extensionSpec) {
        const environmentId = await context.resolveEntityRef({
          apiVersion: entry.apiVersion,
          kind: entry.kind,
          entityName: entry.name,
        });
        if (!environmentId) {
          throw new Error(
            `Cannot resolve ${entry.kind} ref "${entry.name}" - ensure the entity exists`,
          );
        }
        environmentIds.push(environmentId);
      }

      // Same atomic diff-and-apply as the API's setSystemEnvironments: adds
      // the missing memberships and drops the stale ones.
      await getWrites().setSystemEnvironments({
        systemId: entityId,
        environmentIds,
      });
      context.logger.info(
        `GitOps: set environments of System "${entity.metadata.name}" to ${environmentIds.length} environment(s)`,
      );
    },
  });
}
