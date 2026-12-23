import { pluginMetadata } from "@checkstack/oncall-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type { PagingSyncProvider } from "./paging-sync";
import type { ScheduleProvider } from "./schedule-provider";

export {
  ExternalUserRefSchema,
  type ExternalUserRef,
  type ProviderShift,
} from "./external-user-ref";
export {
  type AlertLink,
  type CreateAlertArgs,
  type ProviderSchedule,
  type ProviderSchedulePage,
  type ProviderShiftPage,
  type ScheduleProvider,
  type ScheduleProviderCapabilities,
  type ScheduleProviderKind,
} from "./schedule-provider";
export {
  type ExternalPageLink,
  type PageSyncActor,
  type PageSyncEvent,
  type PageSyncPage,
  type PagingSyncActorRef,
  type PagingSyncCapabilities,
  type PagingSyncInbound,
  type PagingSyncInboundResult,
  type PagingSyncInboundStatus,
  type PagingSyncProvider,
  type PagingSyncService,
  type PagingSyncServicePage,
} from "./paging-sync";
export {
  buildVerifiedEmailIndex,
  matchExternalUsers,
  normalizeEmail,
  type ExternalUserMatch,
  type ExternalUserMatchSource,
} from "./external-users";

export interface ScheduleProviderExtensionPoint {
  /**
   * Register a schedule provider. The handle is bound to the calling plugin:
   * the stored id is `<pluginId>.<provider.id>`, a duplicate throws naming both
   * plugins, and the provider leaves with the plugin on uninstall.
   * Registration is buffered: load order does not matter.
   */
  register<TConfig>(provider: ScheduleProvider<TConfig>): void;
}

/**
 * Contribute an on-call schedule provider.
 *
 * oncall-backend owns the registry and registers the native provider through
 * this very point.
 */
export const scheduleProviderExtensionPoint =
  createExtensionPoint<ScheduleProviderExtensionPoint>({
    plugin: pluginMetadata,
    id: "scheduleProvider",
    contributions: { register: { ids: "local", boundedConfigs: ["config"] } },
    description: "Contribute an on-call schedule provider.",
    since: "1.0.0",
  });

export interface PagingSyncProviderExtensionPoint {
  /**
   * Register a paging-sync provider (PagerDuty, Opsgenie style). The handle is
   * bound to the calling plugin: the stored id is `<pluginId>.<provider.id>`, a
   * duplicate throws naming both plugins, and the provider leaves with the
   * plugin on uninstall.
   */
  register<TConfig>(provider: PagingSyncProvider<TConfig>): void;
}

/** Contribute a provider that mirrors on-call pages to an external incident system. */
export const pagingSyncProviderExtensionPoint =
  createExtensionPoint<PagingSyncProviderExtensionPoint>({
    plugin: pluginMetadata,
    id: "pagingSyncProvider",
    contributions: { register: { ids: "local", boundedConfigs: ["config"] } },
    description: "Contribute a provider that mirrors on-call pages to an external incident system.",
    since: "1.0.0",
  });
