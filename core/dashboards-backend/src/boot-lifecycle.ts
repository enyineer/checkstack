import {
  emitResourceLifecycle,
  type EmitHookFn,
  type Logger,
  type OutboxExecutor,
} from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";
import { dashboardsResourceTypes } from "@checkstack/dashboards-common";

interface DashboardWrites {
  replaceVisibleRole(args: { fromRoleId: string; toRoleId: string }): Promise<string[]>;
  deleteForSystem(args: { systemId: string }): Promise<string[]>;
  /** Run `run` in one transaction with a tx-bound twin of the service. */
  inTransaction<T>(args: {
    run: (args: { tx: OutboxExecutor; store: DashboardWrites }) => Promise<T>;
  }): Promise<T>;
}

/**
 * The 1.0 role conversion replaced the uncustomized "users" role by Viewer:
 * dashboards that listed it follow. Idempotent on every boot; a failed read is
 * retried on the next boot, never fatal. Each rewrite announces `updated`.
 */
export async function rewriteReplacedRoles({
  service,
  auth,
  emitHook,
  logger,
}: {
  service: Pick<DashboardWrites, "replaceVisibleRole" | "inTransaction">;
  auth: { getReplacedRoles(): Promise<{ fromRoleId: string; toRoleId: string }[]> };
  emitHook: EmitHookFn;
  logger: Pick<Logger, "info" | "warn">;
}): Promise<void> {
  let replaced: { fromRoleId: string; toRoleId: string }[];
  try {
    replaced = await auth.getReplacedRoles();
  } catch (error) {
    logger.warn(`Could not read replaced roles: ${extractErrorMessage(error)}`);
    return;
  }
  for (const { fromRoleId, toRoleId } of replaced) {
    // One transaction per role pair: the rewrite and its outbox event commit
    // together, so a crash never leaves rewritten dashboards unannounced.
    const rewritten = await service.inTransaction({
      run: async ({ tx, store }) => {
        const ids = await store.replaceVisibleRole({ fromRoleId, toRoleId });
        await emitResourceLifecycle({
          emitHook,
          tx,
          event: "updated",
          resourceType: dashboardsResourceTypes.dashboard,
          ids,
          changedFields: ["visibleRoleIds"],
        });
        return ids;
      },
    });
    if (rewritten.length > 0) {
      logger.info(
        `Pointed ${rewritten.length} dashboard(s) from role "${fromRoleId}" to "${toRoleId}".`,
      );
    }
  }
}

/** A deleted catalog system takes its dashboards with it; announce `deleted`. */
export async function removeDashboardsOfDeletedSystem({
  service,
  systemId,
  emitHook,
  logger,
}: {
  service: Pick<DashboardWrites, "deleteForSystem" | "inTransaction">;
  systemId: string;
  emitHook: EmitHookFn;
  logger: Pick<Logger, "debug">;
}): Promise<void> {
  // The cascade and its outbox event share ONE transaction.
  const removed = await service.inTransaction({
    run: async ({ tx, store }) => {
      const ids = await store.deleteForSystem({ systemId });
      await emitResourceLifecycle({
        emitHook,
        tx,
        event: "deleted",
        resourceType: dashboardsResourceTypes.dashboard,
        ids,
      });
      return ids;
    },
  });
  if (removed.length === 0) return;
  logger.debug(`Removed ${removed.length} dashboard(s) of deleted system ${systemId}`);
}
