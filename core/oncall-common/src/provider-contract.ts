import { z } from "zod";
import {
  connectionTestResultSchema,
  proc,
  ResourceIdSchema,
  pluginIconSchema,
} from "@checkstack/common";
import { oncallAccess } from "./access";
import { ScheduleProviderIdSchema } from "./schemas";

/**
 * A schedule provider that is installed. `kind` is `"builtin"` for the
 * schedules Checkstack runs itself and `"external"` for providers whose
 * schedules live elsewhere (GoAlert, PagerDuty). Treat an unknown `kind` as
 * external.
 */
export const ScheduleProviderInfoSchema = z.object({
  id: ScheduleProviderIdSchema,
  kind: z.enum(["builtin", "external"]),
  label: z.string().max(200),
  description: z.string().max(2000).optional(),
  icon: pluginIconSchema.optional(),
  docsUrl: z.string().max(500).optional(),
  /** What the provider declared it can do; a flag the UI gates on. */
  capabilities: z.object({
    /** It serves schedules a Checkstack schedule can mirror. */
    shifts: z.boolean(),
    /** It can take over paging for a page (alert hand-off). */
    alerts: z.boolean(),
  }),
});
export type ScheduleProviderInfo = z.infer<typeof ScheduleProviderInfoSchema>;

/** A connection (credentials set) of an external provider, without its secrets. */
export const ProviderConnectionOptionSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().max(200),
});
export type ProviderConnectionOption = z.infer<
  typeof ProviderConnectionOptionSchema
>;

/** One of the provider's own schedules. */
export const ExternalScheduleOptionSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().max(300),
  description: z.string().max(1000).nullable().default(null),
  /** IANA time zone the provider defines the schedule in, when it says. */
  timeZone: z.string().max(64).nullable().default(null),
  /** Where to open the schedule in the provider's own UI. */
  url: z.string().max(2000).nullable().default(null),
});
export type ExternalScheduleOption = z.infer<
  typeof ExternalScheduleOptionSchema
>;

/** A person on an external schedule and the Checkstack user they resolve to. */
export const ExternalPersonSchema = z.object({
  externalId: z.string().min(1).max(200),
  name: z.string().max(200).nullable(),
  email: z.string().max(320).nullable(),
  /** The Checkstack user they resolve to; null while nobody is mapped. */
  userId: ResourceIdSchema.nullable(),
  userName: z.string().max(200).nullable(),
  /** How they were matched: an admin's mapping, or the verified email. */
  source: z.enum(["manual", "email"]).nullable(),
});
export type ExternalPerson = z.infer<typeof ExternalPersonSchema>;

/**
 * Procedures for external schedule providers: what the schedule editor needs
 * to pick a provider, its connection and its schedule, and to map the
 * provider's people to Checkstack users. Spread into `oncallContract`.
 */
export const oncallProviderProcedures = {
  listScheduleProviders: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    // A utility list a team-scoped schedule manager needs to open the editor.
    instanceAccess: { by: "type" },
    docs: {
      summary:
        "The schedule providers that are installed (native and external).",
    },
    ai: {
      label: "List schedule providers",
      effect: "read",
      callAssistant: true,
      description:
        "List the installed schedule providers: native Checkstack schedules and external ones such as GoAlert.",
    },
  })
    .input(z.object({}).optional())
    .output(z.array(ScheduleProviderInfoSchema).max(50)),

  listProviderConnections: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    instanceAccess: { by: "type" },
    docs: {
      summary:
        "The connections (credentials) of an external schedule provider.",
      description:
        "Names and ids only; secrets never leave the integration platform. Connections are managed under Integrations.",
    },
    ai: {
      label: "List provider connections",
      effect: "read",
      callAssistant: true,
      description:
        "List the connections of an external schedule provider (for example GoAlert), to pick one for a schedule. Find providers with {{tool:oncall.listScheduleProviders}}.",
    },
  })
    .input(z.object({ providerId: ScheduleProviderIdSchema }))
    .output(z.array(ProviderConnectionOptionSchema).max(200)),

  testScheduleProvider: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    instanceAccess: { by: "type" },
    docs: {
      sideEffects: ["Contacts the configured or given address; nothing is stored."],
      summary:
        "Check that a provider connection can be reached and signed in to.",
      description:
        "Runs the provider's own connection test. A completed check that fails answers ok: false with the reason; the result never contains a secret.",
    },
    ai: {
      label: "Test schedule provider",
      effect: "mutate",
      names: {
        connectionId: { noun: "connection", read: { procedure: "listProviderConnections", args: { providerId: "providerId" } } },
      },
      description:
        "Test the connection of an external schedule provider (for example GoAlert) and report why it fails. Find connections with {{tool:oncall.listProviderConnections}}.",
    },
  })
    .input(
      z.object({
        providerId: ScheduleProviderIdSchema,
        connectionId: z.string().min(1).max(200),
      }),
    )
    .output(connectionTestResultSchema),

  listProviderSchedules: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    instanceAccess: { by: "type" },
    docs: {
      summary: "The schedules an external provider connection offers.",
      description:
        "Asks the provider live (for example GoAlert), so an unreachable provider answers with an error naming the cause.",
    },
    ai: {
      label: "List provider schedules",
      effect: "read",
      callAssistant: true,
      description:
        "List the schedules inside an external provider connection, to pick the one a Checkstack schedule mirrors. Find connections with {{tool:oncall.listProviderConnections}}.",
    },
  })
    .input(
      z.object({
        providerId: ScheduleProviderIdSchema,
        connectionId: z.string().min(1).max(200),
      }),
    )
    .output(z.array(ExternalScheduleOptionSchema).max(5000)),

  listExternalPeople: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.read],
    instanceAccess: { by: "id", idParam: "scheduleId" },
    docs: {
      summary:
        "The people on an external schedule in the next 30 days, and who they map to.",
    },
    ai: {
      label: "List external people",
      effect: "read",
      callAssistant: true,
      description:
        "List the people an external schedule puts on call in the next 30 days and the Checkstack user each maps to (by verified email or a manual mapping). Unmapped people cannot be paged. Find the schedule with {{tool:oncall.listSchedules}}.",
    },
  })
    .input(z.object({ scheduleId: ResourceIdSchema }))
    .output(z.array(ExternalPersonSchema).max(2000)),

  setExternalUserMapping: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    // A mapping is shared by every schedule reading through the same provider
    // connection, so it decides who is paged on schedules the caller may not
    // manage: only the global manage rule may set it, not a single team grant.
    instanceAccess: { by: "global" },
    docs: {
      summary:
        "Map a person of an external schedule to a Checkstack user, or clear the mapping.",
      description:
        "A mapping applies to every schedule that reads through the same provider connection. A manual mapping wins over the verified-email match. Needs the global manage rule.",
    },
    ai: {
      label: "Set external user mapping",
      effect: "mutate",
      names: {
        externalId: { readable: true },
      },
      description:
        "Map an external on-call person (by their provider id) to a Checkstack user, or pass userId null to clear it. Find people with {{tool:oncall.listExternalPeople}} and users with {{tool:auth.searchUsers}}.",
    },
  })
    .input(
      z.object({
        scheduleId: ResourceIdSchema,
        externalId: z.string().min(1).max(200),
        userId: ResourceIdSchema.nullable(),
        /** The provider's display name, kept with the mapping for the admin's list. Omitted: unchanged. */
        externalName: z.string().max(200).nullable().optional(),
      }),
    )
    .output(z.object({ success: z.boolean() })),
};
