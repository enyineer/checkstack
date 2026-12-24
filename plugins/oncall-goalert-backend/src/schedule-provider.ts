import type { ScheduleProvider } from "@checkstack/oncall-backend-api";
import {
  GOALERT_CONNECTION_CONFIG,
  type GoAlertConnectionConfig,
} from "./connection-config";
import {
  alertBody,
  createGoAlertClient,
  GoAlertError,
  postGenericAlert,
} from "./goalert-client";
import { extractErrorMessage } from "@checkstack/common";

/** Local id of the provider (the plugin contributes it as `oncall-goalert.goalert`) and of its integration connection kind. */
export const GOALERT_PROVIDER_ID = "goalert";

/**
 * GoAlert as a source of on-call schedules.
 *
 * `config` is the resolved connection config (oncall-backend reads the
 * integration connection, its secrets resolved, and parses it with
 * `GOALERT_CONNECTION_CONFIG`), so this code never sees a connection id and
 * never reads a secret store itself.
 *
 * GoAlert answers a whole list in one request, so every list is a single page
 * (`nextCursor: null`).
 *
 * Hand-off: `externalServiceId` is the integration key of a GENERIC API
 * integration on the GoAlert service that should alert. GoAlert's generic API
 * answers without an alert id, so the Checkstack dedup key IS the external
 * alert id; resolving needs the same service key. The generic API has no
 * severity, priority or link fields, so those travel in the alert details.
 */
export function createGoAlertScheduleProvider({
  fetchImpl,
  now = () => new Date(),
}: {
  fetchImpl?: typeof fetch;
  now?: () => Date;
} = {}): ScheduleProvider<GoAlertConnectionConfig> {
  return {
    id: GOALERT_PROVIDER_ID,
    label: "GoAlert",
    description:
      "Read on-call schedules from GoAlert and send on-call alerts to a GoAlert service.",
    icon: "PhoneCall",
    kind: "external",
    capabilities: { shifts: true, alerts: true },
    config: GOALERT_CONNECTION_CONFIG,
    testConnection: async ({ config }) => {
      try {
        const schedules = await createGoAlertClient({
          config,
          fetchImpl,
        }).listSchedules();
        return {
          ok: true,
          message: `Connected. ${schedules.length} schedule${schedules.length === 1 ? "" : "s"} visible.`,
        };
      } catch (error) {
        return {
          ok: false,
          message:
            error instanceof GoAlertError
              ? error.message
              : extractErrorMessage(error, "Could not connect to GoAlert."),
        };
      }
    },
    listSchedules: async ({ config }) => ({
      schedules: await createGoAlertClient({
        config,
        fetchImpl,
      }).listSchedules(),
      nextCursor: null,
    }),
    listShifts: async ({ config, externalScheduleId, from, to }) => ({
      shifts: await createGoAlertClient({ config, fetchImpl }).listShifts({
        scheduleId: externalScheduleId,
        from,
        to,
        now: now(),
      }),
      nextCursor: null,
    }),
    createAlert: async ({
      config,
      externalServiceId,
      summary,
      dedupKey,
      details,
      severity,
      priority,
      escalationTarget,
      links,
    }) => {
      await postGenericAlert({
        config,
        integrationKey: externalServiceId,
        body: alertBody({
          summary,
          details: {
            ...details,
            ...(severity ? { severity } : {}),
            ...(priority ? { priority } : {}),
            ...(escalationTarget ? { escalation: escalationTarget } : {}),
            ...Object.fromEntries(links.map((link) => [link.label, link.url])),
          },
          dedupKey,
        }),
        fetchImpl,
      });
      return { externalAlertId: dedupKey };
    },
    resolveAlert: async ({ config, externalServiceId, externalAlertId }) => {
      await postGenericAlert({
        config,
        integrationKey: externalServiceId,
        body: { dedup: externalAlertId, action: "close" },
        fetchImpl,
      });
    },
  };
}
