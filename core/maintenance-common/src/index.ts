export * from "./access";
export { maintenanceCapabilities } from "./capabilities";
export {
  maintenanceContract,
  MaintenanceApi,
  ListMaintenancesInputSchema,
  type ListMaintenancesInput,
  type ListMaintenancesFilters,
  type MaintenanceContract,
} from "./rpc-contract";
export {
  MAINTENANCE_STATUS_LABELS,
  MaintenanceStatusEnum,
  MaintenanceVisibilityEnum,
  type MaintenanceVisibility,
  MaintenanceSchema,
  MaintenanceWithSystemsSchema,
  MaintenanceUpdateSchema,
  MaintenanceUpdateEditSnapshotSchema,
  MaintenanceDetailSchema,
  MaintenanceLinkSchema,
  AddMaintenanceLinkInputSchema,
  UpdateMaintenanceLinkInputSchema,
  CreateMaintenanceInputSchema,
  UpdateMaintenanceInputSchema,
  AddMaintenanceUpdateInputSchema,
  EditMaintenanceUpdateInputSchema,
  DeleteMaintenanceUpdateInputSchema,
  BulkMaintenanceActionStatusEnum,
  BulkMaintenanceActionResultSchema,
  BulkMaintenanceIdsInputSchema,
  BulkCloseMaintenancesInputSchema,
  type MaintenanceStatus,
  type Maintenance,
  type MaintenanceWithSystems,
  type MaintenanceUpdate,
  type MaintenanceUpdateEditSnapshot,
  type MaintenanceDetail,
  type MaintenanceLink,
  type AddMaintenanceLinkInput,
  type UpdateMaintenanceLinkInput,
  type CreateMaintenanceInput,
  type UpdateMaintenanceInput,
  type AddMaintenanceUpdateInput,
  type EditMaintenanceUpdateInput,
  type DeleteMaintenanceUpdateInput,
  type BulkMaintenanceActionStatus,
  type BulkMaintenanceActionResult,
  type BulkMaintenanceIdsInput,
  type BulkCloseMaintenancesInput,
} from "./schemas";
export { MaintenanceDetailsSlot, MaintenanceStatusSlot } from "./slots";
export {
  deriveMaintenanceSignals,
  MAINTENANCE_SIGNAL_SOURCE,
} from "./system-signals";
export * from "./plugin-metadata";
export * from "./notifications";
export { maintenanceRoutes } from "./routes";
export { MAINTENANCE_MENTION_TYPE } from "./mentions";

// =============================================================================
// REALTIME SIGNALS
// =============================================================================

import { createSignal } from "@checkstack/signal-common";
import { maintenanceAccess as maintenanceSignalAccess } from "./access";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Broadcast when a maintenance is created, updated, or closed.
 * Frontend components listening to this signal can refetch state for affected systems.
 */
export const MAINTENANCE_UPDATED = createSignal({
  pluginMetadata,
  // Anonymous sockets get it only when the Anonymous role holds this rule.
  accessRule: maintenanceSignalAccess.maintenance.read,
  event: "updated",
  scope: "plugin",
  payloadSchema: z.object({
    maintenanceId: z.string(),
    systemIds: z.array(z.string()),
    action: z.enum(["created", "updated", "closed"]),
  }),
});
export * from "./status-kind";
export * from "./tour";
export { maintenanceMessages } from "./messages";
export { MaintenanceConfigSchema } from "./status-page-widget";
