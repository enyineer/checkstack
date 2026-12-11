export {
  INCIDENT_REFERENCE_PREFIX,
  formatIncidentReference,
  parseIncidentReference,
  incidentNumberFromSearch,
} from "./reference";
export * from "./access";
export { incidentCapabilities } from "./capabilities";
export {
  incidentContract,
  IncidentApi,
  SystemHealthOverrideSchema,
  ListIncidentsInputSchema,
  type ListIncidentsInput,
  type ListIncidentsFilters,
  type SystemHealthOverride,
  type IncidentContract,
} from "./rpc-contract";
export {
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  IncidentStatusEnum,
  IncidentSeverityEnum,
  IncidentHealthOverrideEnum,
  type IncidentHealthOverride,
  IncidentVisibilityEnum,
  type IncidentVisibility,
  IncidentSchema,
  IncidentWithSystemsSchema,
  IncidentUpdateSchema,
  IncidentUpdateEditSnapshotSchema,
  IncidentDetailSchema,
  IncidentLinkSchema,
  AddIncidentLinkInputSchema,
  UpdateIncidentLinkInputSchema,
  CreateIncidentInputSchema,
  UpdateIncidentInputSchema,
  AddIncidentUpdateInputSchema,
  EditIncidentUpdateInputSchema,
  DeleteIncidentUpdateInputSchema,
  BulkIncidentActionStatusEnum,
  BulkIncidentActionResultSchema,
  BulkIncidentIdsInputSchema,
  BulkResolveIncidentsInputSchema,
  LinkIncidentProblemsInputSchema,
  UnlinkIncidentProblemInputSchema,
  type LinkIncidentProblemsInput,
  type UnlinkIncidentProblemInput,
  type IncidentStatus,
  type IncidentSeverity,
  type Incident,
  type IncidentWithSystems,
  type IncidentUpdate,
  type IncidentUpdateEditSnapshot,
  type IncidentDetail,
  type IncidentLink,
  type AddIncidentLinkInput,
  type UpdateIncidentLinkInput,
  type CreateIncidentInput,
  type UpdateIncidentInput,
  type AddIncidentUpdateInput,
  type EditIncidentUpdateInput,
  type DeleteIncidentUpdateInput,
  type BulkIncidentActionStatus,
  type BulkIncidentActionResult,
  type BulkIncidentIdsInput,
  type BulkResolveIncidentsInput,
} from "./schemas";
export {
  incidentLifecycleChangedHook,
  IncidentLifecycleActionEnum,
  incidentLifecycleChangedPayloadSchema,
  type IncidentLifecycleAction,
  type IncidentLifecycleChangedPayload,
} from "./hooks";
export { IncidentDetailsSlot, IncidentStatusSlot } from "./slots";
export {
  INCIDENT_SIGNAL_SOURCE_ID,
  deriveIncidentSignals,
} from "./signals";
export * from "./plugin-metadata";
export * from "./notifications";
export { incidentRoutes } from "./routes";
export { incidentMessages } from "./messages";
export { INCIDENT_MENTION_TYPE } from "./mentions";

// =============================================================================
// REALTIME SIGNALS
// =============================================================================

import { createSignal } from "@checkstack/signal-common";
import { incidentAccess as incidentSignalAccess } from "./access";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Broadcast when an incident is created, updated, or resolved.
 * Frontend components listening to this signal can refetch state for affected systems.
 */
export const INCIDENT_UPDATED = createSignal({
  pluginMetadata,
  // Anonymous sockets get it only when the Anonymous role holds this rule.
  accessRule: incidentSignalAccess.incident.read,
  event: "updated",
  scope: "plugin",
  payloadSchema: z.object({
    incidentId: z.string(),
    systemIds: z.array(z.string()),
    action: z.enum(["created", "updated", "resolved", "deleted"]),
  }),
});
export * from "./status-kind";
export * from "./tour";
export {
  incidentProblemLink,
  incidentLinkLabel,
  incidentSeverityForProblem,
  incidentDraftFromProblem,
  problemLinkedUpdateText,
  problemEventUpdateText,
} from "./problem-links";
export { IncidentsConfigSchema } from "./status-page-widget";
