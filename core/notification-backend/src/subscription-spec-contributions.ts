import { eq } from "drizzle-orm";
import {
  createExtensionPoint,
  type ExtensionPointFactory,
  type Logger,
  type SafeDatabase,
} from "@checkstack/backend-api";
import {
  specToRegistration,
  type NotificationSubscriptionSpec,
  type RegisteredSubscriptionSpecRecord,
} from "@checkstack/notification-common";
import * as schema from "./schema";
import { provisionGroupsForSpec } from "./subscription-engine";
import { makeLegacyResolver } from "./legacy-resolver";

/**
 * Where a plugin declares the subscription specs it owns, ONCE, from its `init`:
 *
 * ```ts
 * env
 *   .getExtensionPoint(notificationSubscriptionExtensionPoint)
 *   .register(incidentSystemSubscription);
 * ```
 *
 * The owning plugin is the caller (a spec naming another owner is rejected).
 * notification-backend persists every contributed spec once the whole platform
 * is ready, so the target the spec points at (registered by its owning plugin
 * in its own `afterPluginsReady`) is guaranteed to exist.
 */
export interface NotificationSubscriptionExtensionPoint {
  register<TResource>(
    spec: NotificationSubscriptionSpec<TResource>,
  ): void;
}

/**
 * Declare a notification subscription spec the plugin owns, once from its
 * init.
 */
export const notificationSubscriptionExtensionPoint =
  createExtensionPoint<NotificationSubscriptionExtensionPoint>(
    "notification.subscription",
  );

/** Thrown when a spec points at a target type nobody registered. */
export class SubscriptionTargetNotRegisteredError extends Error {
  constructor({ targetTypeId, specId }: { targetTypeId: string; specId: string }) {
    super(
      `Target type ${targetTypeId} is not registered (needed by subscription spec ${specId}). The plugin that owns the target must register it with notification-backend.`,
    );
    this.name = "SubscriptionTargetNotRegisteredError";
  }
}

/** Insert or update a spec record and provision its notification groups. */
export async function persistSubscriptionSpec({
  database,
  input,
}: {
  database: SafeDatabase<typeof schema>;
  input: RegisteredSubscriptionSpecRecord;
}): Promise<void> {
  const [target] = await database
    .select()
    .from(schema.notificationTargets)
    .where(eq(schema.notificationTargets.targetTypeId, input.targetTypeId))
    .limit(1);
  if (!target) {
    throw new SubscriptionTargetNotRegisteredError({
      targetTypeId: input.targetTypeId,
      specId: input.specId,
    });
  }

  await database
    .insert(schema.subscriptionSpecs)
    .values({
      specId: input.specId,
      ownerPlugin: input.ownerPlugin,
      localId: input.localId,
      targetTypeId: input.targetTypeId,
      displayTitle: input.display.title,
      displayDescription: input.display.description,
      displayIconName: input.display.iconName,
    })
    .onConflictDoUpdate({
      target: [schema.subscriptionSpecs.specId],
      set: {
        ownerPlugin: input.ownerPlugin,
        localId: input.localId,
        targetTypeId: input.targetTypeId,
        displayTitle: input.display.title,
        displayDescription: input.display.description,
        displayIconName: input.display.iconName,
      },
    });

  const [spec] = await database
    .select()
    .from(schema.subscriptionSpecs)
    .where(eq(schema.subscriptionSpecs.specId, input.specId))
    .limit(1);
  if (spec) {
    await provisionGroupsForSpec({
      db: database,
      spec,
      legacyGroupIdFor: target.legacyGroupIdTemplate
        ? makeLegacyResolver(target.legacyGroupIdTemplate)
        : undefined,
    });
  }
}

/**
 * Collects contributed specs until the platform is ready, then persists them
 * (and any contributed afterwards, e.g. by a plugin installed at runtime).
 * Every pod contributes the same code-defined specs and persists them
 * idempotently, so no pod-local state is a source of truth.
 */
export function createSubscriptionSpecContributions() {
  const waiting: RegisteredSubscriptionSpecRecord[] = [];
  let persist:
    | ((record: RegisteredSubscriptionSpecRecord) => Promise<void>)
    | undefined;
  let logger: Logger | undefined;

  const extensionPoint: ExtensionPointFactory<NotificationSubscriptionExtensionPoint> =
    ({ plugin }) => ({
      register: (spec) => {
        if (spec.ownerPlugin !== plugin.pluginId) {
          throw new Error(
            `Plugin ${plugin.pluginId} declared a subscription spec it does not own (ownerPlugin=${spec.ownerPlugin})`,
          );
        }
        const record = specToRegistration(spec);
        if (!persist) {
          waiting.push(record);
          return;
        }
        // Contributed after boot (runtime plugin install): persist now.
        persist(record).catch((error: unknown) => {
          logger?.error(
            `Failed to persist subscription spec ${record.specId}:`,
            error,
          );
        });
      },
    });

  return {
    extensionPoint,
    /** Persist everything contributed so far and everything contributed later. */
    async flush({
      persist: write,
      logger: log,
    }: {
      persist: (record: RegisteredSubscriptionSpecRecord) => Promise<void>;
      logger: Logger;
    }): Promise<void> {
      persist = write;
      logger = log;
      const batch = waiting.splice(0);
      await Promise.all(batch.map((record) => write(record)));
    },
  };
}
