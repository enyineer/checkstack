import {
  connectionTestResultSchema,
  createClientDefinition,
  proc,
  partialUpdate,
} from "@checkstack/common";
import { z } from "zod";
import { queueAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  QueuePluginDtoSchema,
  QueueConfigurationDtoSchema,
  UpdateQueueConfigurationSchema,
  TestQueueConnectionInputSchema,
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
      title: "List queue backends",
      effect: "read",
      description:
        "List the available queue backends (in-memory, BullMQ and so on) with their config schemas.",
    },
    userType: "authenticated",
    access: [queueAccess.settings.read],
  }).output(z.array(QueuePluginDtoSchema)),

  getConfiguration: proc({
    ai: {
      title: "Get queue configuration",
      effect: "read",
      description:
        "Get the active queue backend and its configuration, with secrets redacted.",
    },
    userType: "authenticated",
    access: [queueAccess.settings.read],
  }).output(QueueConfigurationDtoSchema),

  // Queue configuration updates - Manage access
  updateConfiguration: proc({
    ai: {
      title: "Update queue configuration",
      effect: "mutate",
      description:
        "Switch the queue backend or change its configuration. Changing the backend affects how every background job runs; read {{tool:queue.getConfiguration}} first.",
    },
    userType: "authenticated",
    access: [queueAccess.settings.manage],
  })
    .route({ method: "PATCH" })
    .input(UpdateQueueConfigurationSchema)
    .output(QueueConfigurationDtoSchema),

  // Test a candidate backend without saving it - Manage access (it connects)
  testConnection: proc({
    ai: {
      title: "Test queue connection",
      effect: "read",
      description:
        "Check that a queue backend can be reached with a candidate configuration, without saving it. Use it before {{tool:queue.updateConfiguration}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [queueAccess.settings.manage],
  })
    .input(TestQueueConnectionInputSchema)
    .output(connectionTestResultSchema),

  // Queue statistics - Read access
  getStats: proc({
    ai: {
      title: "Get queue statistics",
      effect: "read",
      description:
        "Get queue statistics: pending, active, completed and failed job counts.",
    },
    userType: "authenticated",
    access: [queueAccess.settings.read],
  }).output(QueueStatsDtoSchema),

  // Queue lag status (includes thresholds) - Read access
  getLagStatus: proc({
    ai: {
      title: "Get queue lag status",
      effect: "read",
      description:
        "Get the current queue lag status (none, warning or critical) with the thresholds in effect. Use this when background work seems delayed.",
    },
    userType: "authenticated",
    access: [queueAccess.settings.read],
  }).output(QueueLagStatusSchema),

  // Update lag thresholds - Manage access
  updateLagThresholds: proc({
    ai: {
      title: "Update queue lag thresholds",
      effect: "mutate",
      description:
        "Change the pending-job counts at which queue lag becomes a warning or critical. Read {{tool:queue.getLagStatus}} for the current values.",
    },
    userType: "authenticated",
    access: [queueAccess.settings.manage],
  })
    .route({ method: "PATCH" })
    .input(partialUpdate(QueueLagThresholdsSchema))
    .output(QueueLagThresholdsSchema),

  // List jobs in a state — read access. Payloads omitted by design.
  listJobs: proc({
    ai: {
      title: "List queue jobs",
      effect: "read",
      description:
        "List jobs in one state (for example failed or waiting) with paging. Payloads are omitted. Use this to investigate stuck or failing background work.",
    },
    userType: "authenticated",
    access: [queueAccess.settings.read],
  })
    .input(ListJobsInputSchema)
    .output(ListJobsResultSchema),
};

// Export client definition for type-safe forPlugin usage
// Use: const client = rpcApi.forPlugin(QueueApi);
export const QueueApi = createClientDefinition({ plugin: pluginMetadata, contract: queueContract });
