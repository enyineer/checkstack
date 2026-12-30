/**
 * Seed the notification platform with what the catalog holds. Runs on every
 * startup; every write is an upsert, so a later start repairs what failed.
 */
import {
  chunk,
  countLabel,
  extractErrorMessage,
  type InferClient,
  type Logger,
} from "@checkstack/common";
import { catalogGroupTarget, catalogSystemTarget } from "@checkstack/catalog-common";
import { NotificationApi, targetToRegistration } from "@checkstack/notification-common";

/** The most resources `upsertNotificationResources` takes in one call. */
const RESOURCES_PER_CALL = 1000;

type BootstrapClient = Pick<
  InferClient<typeof NotificationApi>,
  | "registerNotificationTarget"
  | "upsertNotificationResources"
  | "setNotificationResourceParents"
>;

interface Named {
  id: string;
  name: string;
}

/**
 * Register the catalog target types, every system and group, and which groups a
 * system is in. Each step is taken on its own, so one failure does not hold
 * back the others.
 */
export async function bootstrapNotificationTargets({
  systems,
  groups,
  memberships,
  notificationClient,
  logger,
}: {
  systems: Named[];
  groups: Named[];
  memberships: Array<{ systemId: string; groupId: string }>;
  notificationClient: BootstrapClient;
  logger: Pick<Logger, "debug" | "warn">;
}): Promise<void> {
  let failures = 0;
  const attempt = async (what: string, run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (error) {
      failures++;
      // One warning per start is enough to know; the rest is detail.
      const log = failures === 1 ? logger.warn : logger.debug;
      log(
        `Could not register ${what} for notifications: ${extractErrorMessage(error)}`,
      );
    }
  };

  for (const [what, target, rows] of [
    ["systems", catalogSystemTarget, systems],
    ["groups", catalogGroupTarget, groups],
  ] as const) {
    await attempt(`the ${what} target`, () =>
      notificationClient.registerNotificationTarget(targetToRegistration(target)),
    );
    for (const part of chunk({ items: rows, size: RESOURCES_PER_CALL })) {
      await attempt(what, () =>
        notificationClient.upsertNotificationResources({
          targetTypeId: target.id,
          resources: part.map(({ id, name }) => ({
            resourceKey: id,
            displayLabel: name,
          })),
        }),
      );
    }
  }

  // Parent edges, so the dispatcher can walk inheritance without asking the
  // catalog at notification time.
  const parentsBySystem = new Map<string, string[]>();
  for (const { systemId, groupId } of memberships) {
    parentsBySystem.set(systemId, [...(parentsBySystem.get(systemId) ?? []), groupId]);
  }
  for (const [systemId, groupIds] of parentsBySystem) {
    await attempt("the groups of a system", () =>
      notificationClient.setNotificationResourceParents({
        childTargetTypeId: catalogSystemTarget.id,
        childResourceKey: systemId,
        parents: groupIds.map((groupId) => ({
          parentTargetTypeId: catalogGroupTarget.id,
          parentResourceKey: groupId,
        })),
      }),
    );
  }

  logger.debug(
    `Bootstrapped notification targets: ${countLabel({ count: systems.length, singular: "system" })}, ${countLabel({ count: groups.length, singular: "group" })}, ${countLabel({ count: memberships.length, singular: "parent edge" })}, ${countLabel({ count: failures, singular: "failure" })}`,
  );
}
