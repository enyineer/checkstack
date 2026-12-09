import { createClientDefinition, proc } from "@checkstack/common";
import { usageReportingAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  LastReportOutputSchema,
  PreviewReportInputSchema,
  PreviewReportOutputSchema,
  RecordAcceptedOutputSchema,
  RecordClientErrorsInputSchema,
  RecordUiEventsInputSchema,
  SetLevelInputSchema,
  UsageReportingStatusSchema,
} from "./schemas";

/**
 * Usage reporting contract. The settings procedures are platform-admin only
 * (`usage-reporting.settings.manage`, never team-scoped). `getStatus` is open
 * to every signed-in user (the About page shows it) but only reports
 * `needsDecision` to admins. The two `record*` procedures are fed by the
 * browser, are no-ops unless an admin opted in to the matching level, and
 * validate against closed vocabularies.
 */
export const usageReportingContract = {
  getStatus: proc({
    ai: {
      effect: "read",
      description:
        "Get the usage reporting status: the level this instance reports at (off, basic, usage or errors), whether the environment fixes it, whether an admin still needs to decide, and when and how the last anonymous usage report was sent. Usage reporting is opt-in, anonymous product usage data; it is not the OpenTelemetry telemetry feature.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  }).output(UsageReportingStatusSchema),

  setLevel: proc({
    ai: {
      exclude:
        "Consent is a human decision: an agent must never choose, change or withdraw what usage data this instance shares. The settings page and consent dialog are the only way to set the level; agents can read the status and preview the report to explain it.",
    },
    operationType: "mutation",
    userType: "user",
    access: [usageReportingAccess.settings],
    instanceAccess: { global: true },
  })
    .input(SetLevelInputSchema)
    .output(UsageReportingStatusSchema),

  previewReport: proc({
    ai: {
      effect: "read",
      description:
        "Preview the exact anonymous usage report this instance would send now, without sending it or changing anything. Pass a level (basic, usage or errors) to see what that level would send before opting in; omit it to see the current level (null while off). Use it to show a user what usage reporting collects.",
    },
    operationType: "query",
    userType: "user",
    access: [usageReportingAccess.settings],
    instanceAccess: { global: true },
  })
    .input(PreviewReportInputSchema)
    .output(PreviewReportOutputSchema),

  getLastReport: proc({
    ai: {
      effect: "read",
      description:
        "Get the last usage report that was sent (or attempted), with when it was sent and whether it succeeded.",
    },
    operationType: "query",
    userType: "user",
    access: [usageReportingAccess.settings],
    instanceAccess: { global: true },
  }).output(LastReportOutputSchema),

  recordUiEvents: proc({
    ai: {
      exclude:
        "Batched page-view counters the app shell sends while usage reporting is at the usage level; it is not a user action an agent should take.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(RecordUiEventsInputSchema)
    .output(RecordAcceptedOutputSchema),

  recordClientErrors: proc({
    ai: {
      exclude:
        "Batched frontend error fingerprints the app shell sends while usage reporting is at the errors level; it is not a user action an agent should take.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(RecordClientErrorsInputSchema)
    .output(RecordAcceptedOutputSchema),
};

export type UsageReportingContract = typeof usageReportingContract;

/**
 * Client definition for type-safe `forPlugin` usage:
 * `const client = rpcApi.forPlugin(UsageReportingApi);`
 */
export const UsageReportingApi = createClientDefinition(
  usageReportingContract,
  pluginMetadata,
);
