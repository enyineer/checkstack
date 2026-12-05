import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";
import { queueAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  QueuePluginDtoSchema,
  QueueConfigurationDtoSchema,
  UpdateQueueConfigurationSchema,
  QueueStatsDtoSchema,
  QueueLagStatusSchema,
  QueueLagThresholdsSchema,
  ListJobsInputSchema,
  ListJobsResultSchema,
} from "./schemas";

// Queue RPC Contract with access metadata
export const queueContract = {
  // Queue plugin queries - Read access
  getPlugins: proc({
    ai: {
      effect: "read",
      description:
        "List the available queue backends (in-memory, BullMQ and so on) with their config schemas.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [queueAccess.settings.read],
  }).output(z.array(QueuePluginDtoSchema)),

  getConfiguration: proc({
    ai: {
      effect: "read",
      description:
        "Get the active queue backend and its configuration, with secrets redacted.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [queueAccess.settings.read],
  }).output(QueueConfigurationDtoSchema),

  // Queue configuration updates - Manage access
  updateConfiguration: proc({
    ai: {
      effect: "mutate",
      description:
        "Switch the queue backend or change its configuration. Changing the backend affects how every background job runs; read {{tool:queue.getConfiguration}} first.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [queueAccess.settings.manage],
  })
    .route({ method: "PATCH" })
    .input(UpdateQueueConfigurationSchema)
    .output(QueueConfigurationDtoSchema),

  // Queue statistics - Read access
  getStats: proc({
    ai: {
      effect: "read",
      description:
        "Get queue statistics: pending, active, completed and failed job counts.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [queueAccess.settings.read],
  }).output(QueueStatsDtoSchema),

  // Queue lag status (includes thresholds) - Read access
  getLagStatus: proc({
    ai: {
      effect: "read",
      description:
        "Get the current queue lag status (none, warning or critical) with the thresholds in effect. Use this when background work seems delayed.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [queueAccess.settings.read],
  }).output(QueueLagStatusSchema),

  // Update lag thresholds - Manage access
  updateLagThresholds: proc({
    ai: {
      effect: "mutate",
      description:
        "Change the pending-job counts at which queue lag becomes a warning or critical. Read {{tool:queue.getLagStatus}} for the current values.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [queueAccess.settings.manage],
  })
    .route({ method: "PATCH" })
    .input(QueueLagThresholdsSchema)
    .output(QueueLagThresholdsSchema),

  // List jobs in a state — read access. Payloads omitted by design.
  listJobs: proc({
    ai: {
      effect: "read",
      description:
        "List jobs in one state (for example failed or waiting) with paging. Payloads are omitted. Use this to investigate stuck or failing background work.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [queueAccess.settings.read],
  })
    .input(ListJobsInputSchema)
    .output(ListJobsResultSchema),
};

// Export contract type
export type QueueContract = typeof queueContract;

// Export client definition for type-safe forPlugin usage
// Use: const client = rpcApi.forPlugin(QueueApi);
export const QueueApi = createClientDefinition(queueContract, pluginMetadata);
