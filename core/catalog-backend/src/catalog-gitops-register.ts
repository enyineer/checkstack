import type { EmitHookFn, SafeDatabase } from "@checkstack/backend-api";
import type { EntityKindRegistry } from "@checkstack/gitops-common";
import {
  environmentKindStatic,
  groupKindStatic,
  systemEnvironmentsExtensionStatic,
  systemGroupsExtensionStatic,
  systemKindStatic,
} from "./catalog-gitops-kinds";
import { catalogHooks } from "./hooks";
import type * as schema from "./schema";
import { EntityService } from "./services/entity-service";

/**
 * The catalog's GitOps kinds and extensions, with their reconcile logic. The
 * schema and documentation of each live next to it in `catalog-gitops-kinds.ts`
 * (so the repository-wide kind-docs test can validate them without a database).
 *
 * Called from the plugin's `register()` phase: everything a reconcile needs
 * (the database, the hook emitter) is read lazily, when it first runs, which is
 * always after `init`.
 */
export function registerCatalogGitOpsKinds({
  kindRegistry,
  getDb,
  getEmitHook,
}: {
  kindRegistry: EntityKindRegistry;
  getDb: () => SafeDatabase<typeof schema>;
  getEmitHook: () => EmitHookFn | undefined;
}): void {
  // Register kind: System
  kindRegistry.register({
    // Free-form custom fields (mirror "Environment"): `spec.fields` surface to
    // health-check config templating as `{{ system.metadata.<key> }}`.
    // Schema + docs live in catalog-gitops-kinds.ts.
    ...systemKindStatic,
    reconcile: async ({ entity, existingEntityId, context }) => {
      const entityService = new EntityService(getDb());
      const displayName = entity.metadata.title ?? entity.metadata.name;
      const description = entity.metadata.description;
      const metadata = entity.spec.fields ?? {};

      if (existingEntityId) {
        await entityService.updateSystem(existingEntityId, {
          name: displayName,
          description,
          metadata,
        });
        context.logger.info(
          `GitOps: updated System "${displayName}" (id: ${existingEntityId})`,
        );
        return { entityId: existingEntityId };
      }

      const system = await entityService.createSystem({
        name: displayName,
        description,
        metadata,
      });
      context.logger.info(
        `GitOps: created System "${displayName}" (id: ${system.id})`,
      );
      return { entityId: system.id };
    },
    delete: async ({ entityId, context }) => {
      if (!entityId) return;
      const entityService = new EntityService(getDb());
      await entityService.deleteSystem(entityId);
      context.logger.info(`GitOps: deleted System (id: ${entityId})`);
    },
  });

  // Register kind extension: System -> groups
  kindRegistry.registerKindExtension({
    ...systemGroupsExtensionStatic,
    reconcile: async ({ entity, extensionSpec, entityId, context }) => {
      if (!extensionSpec || extensionSpec.length === 0) return;

      const entityService = new EntityService(getDb());
      const systemEntityId = entityId;

      const desiredGroupIds = new Set<string>();

      for (const entry of extensionSpec) {
        const groupId = await context.resolveEntityRef({
          kind: entry.kind,
          entityName: entry.name,
        });

        if (!groupId) {
          throw new Error(
            `Cannot resolve ${entry.kind} ref "${entry.name}" — ensure the entity exists`
          );
        }

        desiredGroupIds.add(groupId);

        await entityService.addSystemToGroup({
          groupId: groupId,
          systemId: systemEntityId,
        });

        context.logger.info(
          `GitOps: associated System "${entity.metadata.name}" with Group "${entry.name}" (${groupId})`
        );
      }

      // Remove stale associations not in the spec
      const currentAssociations = await entityService.getGroupsForSystem(systemEntityId);
      for (const existing of currentAssociations) {
        if (!desiredGroupIds.has(existing.groupId)) {
          await entityService.removeSystemFromGroup({
            groupId: existing.groupId,
            systemId: systemEntityId,
          });
          context.logger.info(
            `GitOps: removed stale association ${existing.groupId} from System "${entity.metadata.name}"`
          );
        }
      }
    },
  });

  // Register kind: Group
  kindRegistry.register({
    ...groupKindStatic,
    reconcile: async ({ entity, existingEntityId, context }) => {
      const entityService = new EntityService(getDb());
      const displayName = entity.metadata.title ?? entity.metadata.name;

      if (existingEntityId) {
        await entityService.updateGroup(existingEntityId, {
          name: displayName,
        });
        context.logger.info(
          `GitOps: updated Group "${displayName}" (id: ${existingEntityId})`,
        );
        return { entityId: existingEntityId };
      }

      const group = await entityService.createGroup({
        name: displayName,
      });
      context.logger.info(
        `GitOps: created Group "${displayName}" (id: ${group.id})`,
      );
      return { entityId: group.id };
    },
    delete: async ({ entityId, context }) => {
      if (!entityId) return;
      const entityService = new EntityService(getDb());
      await entityService.deleteGroup(entityId);
      context.logger.info(`GitOps: deleted Group (id: ${entityId})`);
    },
  });

  // Register kind: Environment (mirror "Group")
  kindRegistry.register({
    ...environmentKindStatic,
    reconcile: async ({ entity, existingEntityId, context }) => {
      const entityService = new EntityService(getDb());
      const displayName = entity.metadata.title ?? entity.metadata.name;
      const description = entity.metadata.description;
      const metadata = entity.spec.fields ?? {};

      if (existingEntityId) {
        await entityService.updateEnvironment(existingEntityId, {
          name: displayName,
          description,
          metadata,
        });
        context.logger.info(
          `GitOps: updated Environment "${displayName}" (id: ${existingEntityId})`,
        );
        return { entityId: existingEntityId };
      }

      const environment = await entityService.createEnvironment({
        name: displayName,
        description,
        metadata,
      });
      context.logger.info(
        `GitOps: created Environment "${displayName}" (id: ${environment.id})`,
      );
      return { entityId: environment.id };
    },
    delete: async ({ entityId, context }) => {
      if (!entityId) return;
      const entityService = new EntityService(getDb());
      await entityService.deleteEnvironment(entityId);
      // Same cleanup signal as the admin API, so streams drop the reference.
      await getEmitHook()?.(catalogHooks.environmentDeleted, {
        environmentId: entityId,
      });
      context.logger.info(`GitOps: deleted Environment (id: ${entityId})`);
    },
  });

  // Register kind extension: System -> environments (mirror System -> groups)
  kindRegistry.registerKindExtension({
    ...systemEnvironmentsExtensionStatic,
    reconcile: async ({ entity, extensionSpec, entityId, context }) => {
      if (!extensionSpec || extensionSpec.length === 0) return;

      const entityService = new EntityService(getDb());
      const systemEntityId = entityId;

      const desiredEnvironmentIds = new Set<string>();

      for (const entry of extensionSpec) {
        const environmentId = await context.resolveEntityRef({
          kind: entry.kind,
          entityName: entry.name,
        });

        if (!environmentId) {
          throw new Error(
            `Cannot resolve ${entry.kind} ref "${entry.name}" — ensure the entity exists`,
          );
        }

        desiredEnvironmentIds.add(environmentId);

        await entityService.addSystemToEnvironment({
          environmentId,
          systemId: systemEntityId,
        });

        context.logger.info(
          `GitOps: associated System "${entity.metadata.name}" with Environment "${entry.name}" (${environmentId})`,
        );
      }

      // Remove stale associations not in the spec
      const currentAssociations =
        await entityService.getEnvironmentsForSystem(systemEntityId);
      for (const existing of currentAssociations) {
        if (!desiredEnvironmentIds.has(existing.environmentId)) {
          await entityService.removeSystemFromEnvironment({
            environmentId: existing.environmentId,
            systemId: systemEntityId,
          });
          context.logger.info(
            `GitOps: removed stale association ${existing.environmentId} from System "${entity.metadata.name}"`,
          );
        }
      }
    },
  });
}
