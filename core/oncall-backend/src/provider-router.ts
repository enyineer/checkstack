import { ORPCError } from "@orpc/server";
import { implementContract } from "@checkstack/backend-api";
import { oncallContract, type Schedule } from "@checkstack/oncall-common";
import { extractErrorMessage, toRegistryMetaDto } from "@checkstack/common";
import { peopleOfShifts, readExternalShifts } from "./external-shifts";
import type { OnCallDirectory } from "./on-call";
import type { ProviderConnections } from "./provider-connections";
import type { ScheduleProviderRegistry } from "./providers";
import type { OncallService } from "./service";
import type { ExternalUserMappings, MappingScope } from "./user-mapping";
import type { CachedScope } from "@checkstack/cache-utils";

const os = implementContract(oncallContract);

/** How far ahead the people of an external schedule are listed. */
export const EXTERNAL_PEOPLE_HORIZON_MS = 30 * 86_400_000;

const badRequest = (message: string): ORPCError<"BAD_REQUEST", undefined> =>
  new ORPCError("BAD_REQUEST", { message });

/** A provider failure shown to the person at the editor, not a server fault. */
const providerFailure = (error: unknown): ORPCError<"BAD_GATEWAY", undefined> =>
  new ORPCError("BAD_GATEWAY", {
    message: extractErrorMessage(
      error,
      "The schedule provider did not answer.",
    ),
  });

/** The mapping scope of a schedule: its provider and the connection it reads through. */
export function mappingScopeOf({
  schedule,
}: {
  schedule: Pick<Schedule, "providerId" | "providerConfigRef">;
}): MappingScope {
  return {
    providerId: schedule.providerId,
    connectionRef: schedule.providerConfigRef,
  };
}

/**
 * The handlers of the external-provider procedures (picker lists, the people of
 * an external schedule and their mapping). Spread into the oncall router.
 */
export function createProviderHandlers({
  service,
  providers,
  connections,
  mappings,
  directory,
  cache,
}: {
  service: OncallService;
  providers: ScheduleProviderRegistry;
  connections: ProviderConnections;
  mappings: ExternalUserMappings;
  directory: OnCallDirectory;
  cache: CachedScope;
}) {
  const externalProvider = ({ providerId }: { providerId: string }) => {
    const provider = providers.get(providerId);
    if (!provider || provider.kind === "builtin") {
      throw badRequest(
        `The schedule provider "${providerId}" is not installed.`,
      );
    }
    return provider;
  };

  const externalScheduleOrFail = async ({
    scheduleId,
  }: {
    scheduleId: string;
  }): Promise<Schedule> => {
    const schedule = await service.getScheduleRow({ id: scheduleId });
    if (!schedule)
      throw new ORPCError("NOT_FOUND", { message: "Schedule not found." });
    if (providers.isBuiltin(schedule.providerId)) {
      throw badRequest("A Checkstack schedule has no external people.");
    }
    return schedule;
  };

  return {
    listScheduleProviders: os.listScheduleProviders.handler(async () =>
      providers.list().map((provider) => {
        const { id, label, description, icon, docsUrl } = toRegistryMetaDto({
          definition: provider.definition,
          id: provider.id,
        });
        return {
          id,
          kind: provider.kind,
          label,
          ...(description === undefined ? {} : { description }),
          ...(icon === undefined ? {} : { icon }),
          ...(docsUrl === undefined ? {} : { docsUrl }),
          capabilities: {
            shifts: provider.capabilities.shifts,
            alerts: provider.capabilities.alerts,
          },
        };
      }),
    ),

    listProviderConnections: os.listProviderConnections.handler(
      async ({ input }) => {
        externalProvider({ providerId: input.providerId });
        // The connection kind of a provider is the integration provider of the
        // same qualified id (`<pluginId>.<id>`).
        return connections.list({ integrationProviderId: input.providerId });
      },
    ),

    testScheduleProvider: os.testScheduleProvider.handler(async ({ input }) =>
      externalProvider({ providerId: input.providerId }).test({
        connectionId: input.connectionId,
      }),
    ),

    listProviderSchedules: os.listProviderSchedules.handler(
      async ({ input }) => {
        const provider = externalProvider({ providerId: input.providerId });
        if (!provider.capabilities.shifts) {
          throw badRequest(
            `The schedule provider "${input.providerId}" does not serve schedules.`,
          );
        }
        try {
          const schedules = await provider.listSchedules({
            connectionId: input.connectionId,
          });
          return schedules.map((schedule) => ({
            id: schedule.id,
            name: schedule.name,
            description: schedule.description ?? null,
            timeZone: schedule.timeZone ?? null,
            url: schedule.url ?? null,
          }));
        } catch (error) {
          throw providerFailure(error);
        }
      },
    ),

    listExternalPeople: os.listExternalPeople.handler(async ({ input }) => {
      const schedule = await externalScheduleOrFail({
        scheduleId: input.scheduleId,
      });
      const provider = externalProvider({ providerId: schedule.providerId });
      const from = new Date();
      const to = new Date(from.getTime() + EXTERNAL_PEOPLE_HORIZON_MS);
      let shifts;
      try {
        shifts = await readExternalShifts({
          cache,
          schedule,
          from,
          to,
          load: (window) =>
            provider.listShifts({
              connectionId: schedule.providerConfigRef,
              externalScheduleId: schedule.externalScheduleId ?? "",
              from: window.from,
              to: window.to,
            }),
        });
      } catch (error) {
        throw providerFailure(error);
      }
      const people = await mappings.describePeople({
        scope: mappingScopeOf({ schedule }),
        refs: peopleOfShifts({ shifts }),
      });
      const names = await directory.userNames({
        ids: people.flatMap((p) => (p.userId ? [p.userId] : [])),
      });
      return people.map((p) => ({
        ...p,
        userName: p.userId ? (names.get(p.userId) ?? null) : null,
      }));
    }),

    setExternalUserMapping: os.setExternalUserMapping.handler(
      async ({ input }) => {
        const schedule = await externalScheduleOrFail({
          scheduleId: input.scheduleId,
        });
        if (input.userId) {
          const names = await directory.userNames({ ids: [input.userId] });
          if ((names.get(input.userId) ?? null) === null) {
            throw badRequest("That user does not exist.");
          }
        }
        await mappings.setMapping({
          scope: mappingScopeOf({ schedule }),
          externalId: input.externalId,
          externalName: input.externalName,
          userId: input.userId,
        });
        return { success: true };
      },
    ),
  };
}
