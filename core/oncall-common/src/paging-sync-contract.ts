import { z } from "zod";
import {
  connectionTestResultSchema,
  proc,
  ResourceIdSchema,
  pluginIconSchema,
} from "@checkstack/common";
import { oncallAccess } from "./access";
import { ProviderConnectionOptionSchema } from "./provider-contract";
import { ScheduleProviderIdSchema } from "./schemas";

/** A paging-sync provider that is installed (PagerDuty, Opsgenie, ...). */
export const PagingSyncProviderInfoSchema = z.object({
  id: ScheduleProviderIdSchema,
  label: z.string().max(200),
  description: z.string().max(2000).optional(),
  icon: pluginIconSchema.optional(),
  docsUrl: z.string().max(500).optional(),
  capabilities: z.object({
    /** The external system can acknowledge or resolve what was synced. */
    inbound: z.boolean(),
    /** The provider lists the services a target can point at. */
    services: z.boolean(),
  }),
});
export type PagingSyncProviderInfo = z.infer<
  typeof PagingSyncProviderInfoSchema
>;

/** A service (project, queue) of the external system a target can point at. */
export const PagingSyncServiceOptionSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().max(300),
  description: z.string().max(1000).nullable().default(null),
  url: z.string().max(2000).nullable().default(null),
});

const TargetNameSchema = z.string().trim().min(1).max(100);

/**
 * Where pages are mirrored: one provider, one connection of that provider and,
 * optionally, the service in the external system. EVERY page of the instance
 * is mirrored to every enabled target.
 */
export const PagingSyncTargetSchema = z.object({
  id: ResourceIdSchema,
  name: TargetNameSchema,
  providerId: ScheduleProviderIdSchema,
  /** The integration connection holding the provider's credentials. */
  connectionId: z.string().min(1).max(200),
  /** The service in the external system the incident is raised on; null = the provider's default. */
  externalServiceId: z.string().max(200).nullable(),
  enabled: z.boolean(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type PagingSyncTarget = z.infer<typeof PagingSyncTargetSchema>;

export const CreatePagingSyncTargetInputSchema = z.object({
  name: TargetNameSchema,
  providerId: ScheduleProviderIdSchema,
  connectionId: z.string().min(1).max(200),
  externalServiceId: z.string().trim().min(1).max(200).nullable().default(null),
  enabled: z.boolean().default(true),
});

export const UpdatePagingSyncTargetInputSchema = z.object({
  id: ResourceIdSchema,
  name: TargetNameSchema.optional(),
  connectionId: z.string().min(1).max(200).optional(),
  externalServiceId: z.string().trim().min(1).max(200).nullable().optional(),
  enabled: z.boolean().optional(),
});

/**
 * Procedures for paging-sync targets. Mirroring pages to an external system
 * decides where every page's content goes, so it is an instance-wide setting
 * only the global policy manage rule may change (a team grant is not enough).
 * Spread into `oncallContract`.
 */
export const oncallPagingSyncProcedures = {
  listPagingSyncProviders: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.manage],
    instanceAccess: { by: "global" },
    docs: {
      summary:
        "The installed providers that can send on-call alerts to an external incident tool.",
    },
    ai: {
      label: "List tools to sync with",
      effect: "read",
      description:
        "List the installed providers that sync on-call alerts with another tool (for example PagerDuty) and what each can do.",
    },
  })
    .input(z.object({}).optional())
    .output(z.array(PagingSyncProviderInfoSchema).max(50)),

  listPagingSyncConnections: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.manage],
    instanceAccess: { by: "global" },
    docs: {
      summary: "The connections (credentials) of a tool on-call alerts sync with.",
      description:
        "Names and ids only; secrets never leave the integration platform.",
    },
    ai: {
      label: "List connections of a synced tool",
      effect: "read",
      description:
        "List the connections of a tool on-call alerts can sync with, to pick one for a sync target. Find providers with {{tool:oncall.listPagingSyncProviders}}.",
    },
  })
    .input(z.object({ providerId: ScheduleProviderIdSchema }))
    .output(z.array(ProviderConnectionOptionSchema).max(200)),

  listPagingSyncServices: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.manage],
    instanceAccess: { by: "global" },
    docs: {
      summary: "The services of the external system a target can point at.",
      description:
        "Asks the provider live. Only providers that declare the services capability answer; an unreachable provider answers with an error naming the cause.",
    },
    ai: {
      label: "List services of a synced tool",
      effect: "read",
      description:
        "List the services of the external incident tool behind a sync connection. Find connections with {{tool:oncall.listPagingSyncConnections}}.",
    },
  })
    .input(
      z.object({
        providerId: ScheduleProviderIdSchema,
        connectionId: z.string().min(1).max(200),
      }),
    )
    .output(z.array(PagingSyncServiceOptionSchema).max(5000)),

  testPagingSyncConnection: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.manage],
    instanceAccess: { by: "global" },
    docs: {
      sideEffects: ["Contacts the configured or given address; nothing is stored."],
      summary:
        "Check that the connection to a synced tool can be reached and signed in to.",
      description:
        "Runs the provider's own connection test. A completed check that fails answers ok: false with the reason; the result never contains a secret.",
    },
    ai: {
      label: "Test connection to a synced tool",
      effect: "mutate",
      names: {
        connectionId: { noun: "connection", read: { procedure: "listPagingSyncConnections", args: { providerId: "providerId" } } },
      },
      description:
        "Test the connection to a tool on-call alerts sync with and report why it fails. Find connections with {{tool:oncall.listPagingSyncConnections}}.",
    },
  })
    .input(
      z.object({
        providerId: ScheduleProviderIdSchema,
        connectionId: z.string().min(1).max(200),
      }),
    )
    .output(connectionTestResultSchema),

  listPagingSyncTargets: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.manage],
    instanceAccess: { by: "global" },
    docs: { summary: "The external tools on-call alerts are sent to." },
    ai: {
      label: "List synced tools",
      effect: "read",
      description:
        "List the sync targets: the external incident tools every on-call alert is sent to.",
    },
  })
    .input(z.object({}).optional())
    .output(z.array(PagingSyncTargetSchema).max(200)),

  createPagingSyncTarget: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.manage],
    instanceAccess: { by: "global" },
    docs: {
      summary: "Send every on-call alert to an external incident tool.",
      sideEffects: [
        "Every on-call alert opened from now on (and what happens to alerts already open) is sent to the external tool.",
      ],
    },
    ai: {
      label: "Sync on-call alerts with a tool",
      effect: "mutate",
      names: {
        connectionId: { noun: "connection", read: { procedure: "listPagingSyncConnections", args: { providerId: "providerId" } } },
        externalServiceId: { noun: "service", read: { procedure: "listPagingSyncServices", partial: true, args: { providerId: "providerId", connectionId: "connectionId" } } },
      },
      description:
        "Create a sync target: pick a provider ({{tool:oncall.listPagingSyncProviders}}), one of its connections ({{tool:oncall.listPagingSyncConnections}}) and optionally a service ({{tool:oncall.listPagingSyncServices}}). Every on-call alert is then sent there.",
    },
  })
    .input(CreatePagingSyncTargetInputSchema)
    .output(PagingSyncTargetSchema),

  updatePagingSyncTarget: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.manage],
    instanceAccess: { by: "global" },
    docs: {
      summary: "Rename, re-point, switch on or switch off a sync target.",
    },
    ai: {
      label: "Change a synced tool",
      effect: "mutate",
      names: {
        id: { noun: "paging sync target", read: { procedure: "listPagingSyncTargets" } },
        connectionId: { noun: "connection", read: { procedure: "listPagingSyncConnections", args: { providerId: "providerId" } } },
        externalServiceId: { noun: "service", read: { procedure: "listPagingSyncServices", partial: true, args: { providerId: "providerId", connectionId: "connectionId" } } },
      },
      description:
        "Change a sync target's name, connection, service or enabled flag. Find the id with {{tool:oncall.listPagingSyncTargets}}.",
    },
  })
    .route({ method: "PATCH" })
    .input(UpdatePagingSyncTargetInputSchema)
    .output(PagingSyncTargetSchema),

  deletePagingSyncTarget: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.manage],
    instanceAccess: { by: "global" },
    docs: {
      summary: "Stop sending on-call alerts to a tool.",
      sideEffects: ["Deliveries still waiting for this target are dropped."],
    },
    ai: {
      label: "Stop syncing with a tool",
      effect: "destructive",
      names: {
        id: { noun: "paging sync target", read: { procedure: "listPagingSyncTargets" } },
      },
      description:
        "Delete a sync target and its waiting deliveries. Incidents already created in the external system stay there. Find the id with {{tool:oncall.listPagingSyncTargets}}.",
    },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.object({ success: z.boolean() })),
};
