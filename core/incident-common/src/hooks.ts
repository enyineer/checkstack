import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import { defineHook } from "@checkstack/common";
import { IncidentSeverityEnum, IncidentStatusEnum } from "./schemas";

/**
 * Public incident lifecycle hooks. A hook is data (id + payload schema), so the
 * emitter (`incident-backend`) and every backend consumer (`slo-backend`,
 * `oncall-backend`, ...) share ONE definition without depending on
 * `incident-backend`.
 *
 * Every hook carries ids and key facts only, never the record body: listeners
 * that need the title, timeline or links re-read the incident through the
 * incident API with their own access.
 *
 * Each hook fires from EVERY path that causes it (RPC, bulk actions,
 * automation actions, the auto-incident paths, problem timeline events, system
 * deletion), after the write committed. An override-only edit (a health
 * override added, changed or cleared) is an `updated`, which is how
 * `@checkstack/slo-backend` reconciles incident-forced downtime. All four are
 * `outbox` hooks: the event is recorded with the write and relayed at least once.
 */
const incidentFactsShape = {
  /** The incident the event is about. */
  incidentId: z.string(),
  /** Systems affected by the incident, as of the event. */
  systemIds: z.array(z.string()),
  /** The incident status, as of the event. */
  status: IncidentStatusEnum,
  /** The incident severity, as of the event. */
  severity: IncidentSeverityEnum,
};

export const incidentCreatedPayloadSchema = z.object(incidentFactsShape);
export type IncidentCreatedPayload = z.infer<typeof incidentCreatedPayloadSchema>;

export const incidentUpdatedPayloadSchema = z.object({
  ...incidentFactsShape,
  /**
   * Top-level incident fields that changed (`title`, `description`, `severity`,
   * `status`, `systemIds`, `suppressNotifications`, `healthOverride`), plus
   * `updates` / `links` when the timeline or the links changed.
   */
  changedFields: z.array(z.string()).optional(),
  /**
   * Systems this change took off the incident; they are no longer in
   * `systemIds`. Omitted when none were.
   */
  removedSystemIds: z.array(z.string()).optional(),
});
export type IncidentUpdatedPayload = z.infer<typeof incidentUpdatedPayloadSchema>;

export const incidentResolvedPayloadSchema = z.object(incidentFactsShape);
export type IncidentResolvedPayload = z.infer<typeof incidentResolvedPayloadSchema>;

export const incidentDeletedPayloadSchema = z.object(incidentFactsShape);
export type IncidentDeletedPayload = z.infer<typeof incidentDeletedPayloadSchema>;

/**
 * Every system an incident event changes something for: the affected ones, and
 * the ones the incident stopped affecting.
 */
export function systemIdsOfIncidentEvent({
  systemIds,
  removedSystemIds = [],
}: {
  systemIds: readonly string[];
  removedSystemIds?: readonly string[];
}): string[] {
  return [...new Set([...systemIds, ...removedSystemIds])];
}

export const incidentHooks = {
  created: defineHook({
    plugin: pluginMetadata,
    id: "incident.created",
    version: 1,
    description: "An incident was opened.",
    payload: incidentCreatedPayloadSchema,
    outbox: true,
  }),
  updated: defineHook({
    plugin: pluginMetadata,
    id: "incident.updated",
    version: 1,
    description:
      "An incident changed without resolving: its fields, systems, health override, timeline or links (a reopen is an update).",
    payload: incidentUpdatedPayloadSchema,
    outbox: true,
  }),
  resolved: defineHook({
    plugin: pluginMetadata,
    id: "incident.resolved",
    version: 1,
    description: "An incident moved to the resolved status.",
    payload: incidentResolvedPayloadSchema,
    outbox: true,
  }),
  deleted: defineHook({
    plugin: pluginMetadata,
    id: "incident.deleted",
    version: 1,
    description:
      "An incident was deleted. The payload is the incident as it was just before.",
    payload: incidentDeletedPayloadSchema,
    outbox: true,
  }),
} as const;
