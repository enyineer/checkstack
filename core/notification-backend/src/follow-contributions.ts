import {
  createOwnedRegistry,
  type ExtensionPointFactory,
  type Logger,
  type SafeDatabase,
} from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";
import {
  alertTypeToRecord,
  targetToRegistration,
  type AlertType,
  type AlertTypeRecord,
  type AnyNotificationTarget,
  type RegisteredNotificationTargetRecord,
} from "@checkstack/notification-common";
import type { NotificationFollowExtensionPoint } from "@checkstack/notification-backend-api";
import * as schema from "./schema";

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
  /**
   * Late writes, one after the other: an alert type refers to its target, and a
   * plugin installed while the platform runs registers both in one go.
   */
  let lateWrites: Promise<void> = Promise.resolve();

  const idOfContribution = (c: Contribution): string =>
    c.kind === "target" ? c.record.targetTypeId : c.record.alertTypeId;

  // Contributions are owner-tracked: a duplicate id throws naming both plugins,
  // and an uninstalled plugin's not-yet-persisted contributions are dropped
  // (what was already persisted stays: persisted data never breaks).
  const dropWaiting = ({ kind, id }: { kind: Contribution["kind"]; id: string }) => {
    const index = waiting.findIndex((c) => c.kind === kind && idOfContribution(c) === id);
    if (index !== -1) waiting.splice(index, 1);
  };
  const targets = createOwnedRegistry<AnyNotificationTarget>({
    name: "notification.follow.target",
    idMode: "verify",
    idOf: (target) => target.targetTypeId,
    onRemoved: (entry) => dropWaiting({ kind: "target", id: entry.id }),
  });
  const alertTypes = createOwnedRegistry<AlertType>({
    name: "notification.follow.alertType",
    idMode: "verify",
    idOf: (alertType) => alertType.alertTypeId,
    onRemoved: (entry) => dropWaiting({ kind: "alertType", id: entry.id }),
  });

  const write = async (c: Contribution, p: FollowPersisters) => {
    await (c.kind === "target" ? p.target(c.record) : p.alertType(c.record));
  };
  const contribute = (c: Contribution) => {
    if (!persisters) {
      waiting.push(c);
      return;
    }
    const persist = persisters;
    lateWrites = lateWrites.then(async () => {
      try {
        await write(c, persist);
      } catch (error) {
        logger?.error(
          `Failed to persist follow ${c.kind} ${idOfContribution(c)}:`,
          error,
        );
      }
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
      targets.register({ owner: plugin, definition: target });
      contribute({ kind: "target", record: targetToRegistration(target) });
    },
    registerAlertType: (alertType) => {
      if (alertType.ownerPlugin !== plugin.pluginId) {
        throw new Error(
          `Plugin ${plugin.pluginId} registered alert type ${alertType.alertTypeId} it does not own`,
        );
      }
      alertTypes.register({ owner: plugin, definition: alertType });
      contribute({ kind: "alertType", record: alertTypeToRecord(alertType) });
    },
  });

  return {
    extensionPoint,
    /**
     * Persist everything contributed so far (targets first) and later. What
     * fails stays waiting, and the call throws, so it can be repeated.
     */
    async flush({ persist, logger: log }: { persist: FollowPersisters; logger: Logger }) {
      persisters = persist;
      logger = log;
      const batch = waiting.splice(0);
      const targets = batch.filter((c) => c.kind === "target");
      const types = batch.filter((c) => c.kind === "alertType");
      let left = 0;
      for (const group of [targets, types]) {
        const results = await Promise.allSettled(group.map((c) => write(c, persist)));
        for (const [i, result] of results.entries()) {
          const c = group[i];
          if (result.status === "fulfilled" || !c) continue;
          left += 1;
          waiting.push(c);
          log.warn(
            `Could not persist follow ${c.kind} ${c.kind === "target" ? c.record.targetTypeId : c.record.alertTypeId}: ${extractErrorMessage(result.reason)}`,
          );
        }
      }
      if (left > 0) throw new Error(`${left} follow target(s) and alert type(s) are left`);
    },
  };
}

export { persistAlertType } from "./follow-engine";
