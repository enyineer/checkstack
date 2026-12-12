import {
  createExtensionPoint,
  type ExtensionPointFactory,
  type Logger,
  type SafeDatabase,
} from "@checkstack/backend-api";
import {
  alertTypeToRecord,
  targetToRegistration,
  type AlertType,
  type AlertTypeRecord,
  type AnyNotificationTarget,
  type RegisteredNotificationTargetRecord,
} from "@checkstack/notification-common";
import * as schema from "./schema";

/**
 * How a plugin makes things followable:
 *
 * ```ts
 * init: async () => {
 *   const follows = env.getExtensionPoint(notificationFollowExtensionPoint);
 *   follows.registerTarget(incidentTarget);      // a kind of resource you own
 *   follows.registerAlertType(incidentAlertType); // a kind of notification you send
 * },
 * ```
 *
 * Both are bound to the registering plugin: a target or alert type owned by
 * another plugin is rejected. Everything contributed is persisted once every
 * plugin is ready (targets first, so alert types can point at them), and at
 * once when contributed later by a plugin installed at runtime.
 */
export interface NotificationFollowExtensionPoint {
  registerTarget(target: AnyNotificationTarget): void;
  registerAlertType(alertType: AlertType): void;
}

/** Make a plugin's resources followable and its notifications reach their followers. */
export const notificationFollowExtensionPoint =
  createExtensionPoint<NotificationFollowExtensionPoint>("notification.follow");

export async function persistTarget({
  database,
  record,
}: {
  database: SafeDatabase<typeof schema>;
  record: RegisteredNotificationTargetRecord;
}): Promise<void> {
  const values = {
    ownerPlugin: record.ownerPlugin,
    resourceKind: record.resourceKind,
    parentTargetTypeId: record.parentTargetTypeId ?? null,
    linkTemplate: record.linkTemplate ?? null,
  };
  await database
    .insert(schema.notificationTargets)
    .values({ targetTypeId: record.targetTypeId, ...values })
    .onConflictDoUpdate({ target: [schema.notificationTargets.targetTypeId], set: values });
}

type Contribution =
  | { kind: "target"; record: RegisteredNotificationTargetRecord }
  | { kind: "alertType"; record: AlertTypeRecord };

export interface FollowPersisters {
  target: (record: RegisteredNotificationTargetRecord) => Promise<void>;
  alertType: (record: AlertTypeRecord) => Promise<void>;
}

/**
 * Collects contributions until the platform is ready, then persists them.
 * Every pod contributes the same code-defined records and persists them
 * idempotently, so no pod-local state is a source of truth.
 */
export function createFollowContributions() {
  const waiting: Contribution[] = [];
  let persisters: FollowPersisters | undefined;
  let logger: Logger | undefined;

  const write = async (c: Contribution, p: FollowPersisters) => {
    await (c.kind === "target" ? p.target(c.record) : p.alertType(c.record));
  };
  const contribute = (c: Contribution) => {
    if (!persisters) {
      waiting.push(c);
      return;
    }
    write(c, persisters).catch((error: unknown) => {
      logger?.error(`Failed to persist follow ${c.kind} ${"targetTypeId" in c.record ? c.record.targetTypeId : c.record.alertTypeId}:`, error);
    });
  };

  const extensionPoint: ExtensionPointFactory<NotificationFollowExtensionPoint> = ({
    plugin,
  }) => ({
    registerTarget: (target) => {
      if (target.ownerPlugin !== plugin.pluginId) {
        throw new Error(
          `Plugin ${plugin.pluginId} registered notification target ${target.targetTypeId} it does not own`,
        );
      }
      contribute({ kind: "target", record: targetToRegistration(target) });
    },
    registerAlertType: (alertType) => {
      if (alertType.ownerPlugin !== plugin.pluginId) {
        throw new Error(
          `Plugin ${plugin.pluginId} registered alert type ${alertType.alertTypeId} it does not own`,
        );
      }
      contribute({ kind: "alertType", record: alertTypeToRecord(alertType) });
    },
  });

  return {
    extensionPoint,
    /** Persist everything contributed so far (targets first) and later. */
    async flush({ persist, logger: log }: { persist: FollowPersisters; logger: Logger }) {
      persisters = persist;
      logger = log;
      const batch = waiting.splice(0);
      const targets = batch.filter((c) => c.kind === "target");
      const types = batch.filter((c) => c.kind === "alertType");
      await Promise.all(targets.map((c) => write(c, persist)));
      const results = await Promise.allSettled(types.map((c) => write(c, persist)));
      for (const [i, result] of results.entries()) {
        if (result.status === "rejected") {
          const c = types[i];
          log.error(
            `Failed to persist alert type ${c && c.kind === "alertType" ? c.record.alertTypeId : "?"}:`,
            result.reason,
          );
        }
      }
    },
  };
}

export { persistAlertType } from "./follow-engine";
