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
        "The installed providers that can mirror pages to an external incident system.",
    },
    ai: {
      title: "List paging sync providers",
      effect: "read",
      description:
        "List the installed paging-sync providers (for example PagerDuty) and what each can do.",
    },
  })
    .input(z.object({}).optional())
    .output(z.array(PagingSyncProviderInfoSchema).max(50)),

  listPagingSyncConnections: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.manage],
    instanceAccess: { by: "global" },
    docs: {
      summary: "The connections (credentials) of a paging-sync provider.",
      description:
        "Names and ids only; secrets never leave the integration platform.",
    },
    ai: {
      title: "List paging sync connections",
      effect: "read",
      description:
        "List the connections of a paging-sync provider, to pick one for a target. Find providers with {{tool:oncall.listPagingSyncProviders}}.",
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
      title: "List paging sync services",
      effect: "read",
      description:
        "List the services of the external incident system behind a paging-sync connection. Find connections with {{tool:oncall.listPagingSyncConnections}}.",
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
    operationType: "mutation",
    userType: "authenticated",
    access: [oncallAccess.policy.manage],
    instanceAccess: { by: "global" },
    docs: {
      summary:
        "Check that a paging-sync connection can be reached and signed in to.",
      description:
        "Runs the provider's own connection test. A completed check that fails answers ok: false with the reason; the result never contains a secret.",
    },
    ai: {
      title: "Test paging sync connection",
      effect: "read",
      description:
        "Test a paging-sync provider connection and report why it fails. Find connections with {{tool:oncall.listPagingSyncConnections}}.",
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
    docs: { summary: "The targets pages are mirrored to." },
    ai: {
      title: "List paging sync targets",
      effect: "read",
      description:
        "List the paging-sync targets: the external incident systems every on-call page is mirrored to.",
    },
  })
    .input(z.object({}).optional())
    .output(z.array(PagingSyncTargetSchema).max(200)),

  createPagingSyncTarget: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.manage],
    instanceAccess: { by: "global" },
    docs: {
      summary: "Mirror every page to an external incident system.",
      sideEffects: [
        "Every page opened from now on (and the lifecycle of pages already open) is sent to the external system.",
      ],
    },
    ai: {
      title: "Create paging sync target",
      effect: "mutate",
      description:
        "Create a paging-sync target: pick a provider ({{tool:oncall.listPagingSyncProviders}}), one of its connections ({{tool:oncall.listPagingSyncConnections}}) and optionally a service ({{tool:oncall.listPagingSyncServices}}). Every page is then mirrored there.",
    },
  })
    .input(CreatePagingSyncTargetInputSchema)
    .output(PagingSyncTargetSchema),

  updatePagingSyncTarget: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.manage],
    instanceAccess: { by: "global" },
    docs: {
      summary: "Rename, re-point, enable or disable a paging-sync target.",
    },
    ai: {
      title: "Update paging sync target",
      effect: "mutate",
      description:
        "Change a paging-sync target's name, connection, service or enabled flag. Find the id with {{tool:oncall.listPagingSyncTargets}}.",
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
      summary: "Stop mirroring pages to a target.",
      sideEffects: ["Deliveries still waiting for this target are dropped."],
    },
    ai: {
      title: "Delete paging sync target",
      effect: "destructive",
      description:
        "Delete a paging-sync target and its waiting deliveries. Incidents already created in the external system stay there. Find the id with {{tool:oncall.listPagingSyncTargets}}.",
    },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.object({ success: z.boolean() })),
};
