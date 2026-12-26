import { z } from "zod";
import {
  createOwnedRegistry,
  enforceConfigBounds,
} from "@checkstack/backend-api";
import {
  compareRegistryEntries,
  resolveText,
  runConnectionTest,
  Versioned,
  type ConnectionTestResult,
} from "@checkstack/common";
import type {
  AlertLink,
  ProviderSchedule,
  ProviderShift,
  ScheduleProvider,
  ScheduleProviderCapabilities,
  ScheduleProviderKind,
} from "@checkstack/oncall-backend-api";
import {
  computeScheduleSegments,
  pluginMetadata,
  segmentsToShifts,
} from "@checkstack/oncall-common";
import {
  resolveProviderConfig,
  type ProviderConnections,
} from "./provider-connections";
import { scheduleProviderShapeIssue } from "./provider-shape";
import type { OncallService } from "./service";

/** The id a provider is contributed under inside the plugin that ships it. */
export const NATIVE_PROVIDER_LOCAL_ID = "native";

/** How many pages of a provider's list the host reads before it gives up. */
export const MAX_PROVIDER_PAGES = 100;

/**
 * Walk a paged provider list to its end. A cursor the provider repeats (or a
 * list that never ends) is a provider bug and fails loudly instead of looping.
 */
export async function collectPages<TItem>({
  fetchPage,
  what,
}: {
  fetchPage: (args: {
    cursor: string | null;
  }) => Promise<{ items: ReadonlyArray<TItem>; nextCursor: string | null }>;
  what: string;
}): Promise<TItem[]> {
  const items: TItem[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PROVIDER_PAGES; page += 1) {
    const result = await fetchPage({ cursor });
    items.push(...result.items);
    if (result.nextCursor === null) return items;
    if (seen.has(result.nextCursor)) {
      throw new Error(
        `The provider returned the same cursor twice while listing ${what}.`,
      );
    }
    seen.add(result.nextCursor);
    cursor = result.nextCursor;
  }
  throw new Error(
    `The provider listed more than ${MAX_PROVIDER_PAGES} pages of ${what}; narrow the request.`,
  );
}

/** What oncall's own code calls on a registered provider: connection ids in, parsed config handled here. */
export interface ScheduleProviderHandle {
  /** The qualified id (`<pluginId>.<id>`), stored on every schedule. */
  id: string;
  ownerPluginId: string;
  kind: ScheduleProviderKind;
  definition: ScheduleProvider;
  capabilities: ScheduleProviderCapabilities;
  test(args: { connectionId: string | null }): Promise<ConnectionTestResult>;
  listSchedules(args: {
    connectionId: string | null;
  }): Promise<ProviderSchedule[]>;
  listShifts(args: {
    connectionId: string | null;
    externalScheduleId: string;
    from: Date;
    to: Date;
  }): Promise<ProviderShift[]>;
  createAlert(args: {
    connectionId: string | null;
    externalServiceId: string;
    summary: string;
    dedupKey: string;
    details: Record<string, string>;
    severity: string | null;
    priority: string | null;
    escalationTarget: string | null;
    links: ReadonlyArray<AlertLink>;
  }): Promise<{ externalAlertId: string }>;
  resolveAlert(args: {
    connectionId: string | null;
    externalServiceId: string;
    externalAlertId: string;
  }): Promise<void>;
}

/** The providers registered through `scheduleProviderExtensionPoint`. */
export interface ScheduleProviderRegistry {
  /** Register a provider for `owner`; the stored id is `<owner>.<provider.id>`. */
  register(args: {
    owner: { pluginId: string };
    provider: ScheduleProvider;
  }): void;
  get(id: string): ScheduleProviderHandle | undefined;
  /** True for the schedule source the on-call plugin ships itself (`kind: "builtin"`). */
  isBuiltin(id: string): boolean;
  /** Every provider, ordered by `order`, then label. */
  list(): ScheduleProviderHandle[];
  /** Provider ids, sorted. */
  ids(): string[];
  /** The plugin that registered a provider. */
  ownerOf(id: string): string | undefined;
}

export function createScheduleProviderRegistry({
  connections,
}: {
  /**
   * Resolves a connection id to its credentials. Without it only providers that
   * need no connection (the built-in one) can be used.
   */
  connections?: ProviderConnections;
} = {}): ScheduleProviderRegistry {
  const registry = createOwnedRegistry<ScheduleProvider>({
    name: "oncall.scheduleProvider",
    idMode: "prefix",
    validate: ({ definition, id, owner }) => {
      const issue = scheduleProviderShapeIssue({ provider: definition });
      if (issue) throw new Error(`Schedule provider "${id}" ${issue}.`);
      if (
        definition.kind === "builtin" &&
        owner.pluginId !== pluginMetadata.pluginId
      ) {
        throw new Error(
          `Schedule provider "${id}": only the ${pluginMetadata.pluginId} plugin may register a builtin provider.`,
        );
      }
      enforceConfigBounds({
        label: `schedule-provider:${id}`,
        schema: definition.config.schema,
      });
    },
  });

  const handles = new Map<string, ScheduleProviderHandle>();
  const handleOf = ({
    id,
    ownerPluginId,
    definition,
  }: {
    id: string;
    ownerPluginId: string;
    definition: ScheduleProvider;
  }): ScheduleProviderHandle => {
    const kind = definition.kind ?? "external";
    const label = resolveText(definition.label);
    const configOf = async ({
      connectionId,
    }: {
      connectionId: string | null;
    }): Promise<unknown> => {
      if (kind === "builtin") return definition.config.validate({});
      if (!connections)
        throw new Error("Schedule providers have no connection store.");
      return resolveProviderConfig({
        connections,
        connectionId,
        providerId: id,
        providerLabel: label,
        config: definition.config,
      });
    };
    const unsupported = (capability: string): Error =>
      new Error(
        `The schedule provider "${id}" does not support ${capability}.`,
      );
    return {
      id,
      ownerPluginId,
      kind,
      definition,
      capabilities: definition.capabilities,
      test: ({ connectionId }) =>
        runConnectionTest({
          test: async () =>
            definition.testConnection({ config: await configOf({ connectionId }) }),
        }),
      listSchedules: async ({ connectionId }) => {
        const { listSchedules } = definition;
        if (!listSchedules) throw unsupported("listing schedules");
        const config = await configOf({ connectionId });
        return collectPages({
          what: "schedules",
          fetchPage: async ({ cursor }) => {
            const page = await listSchedules.call(definition, {
              config,
              cursor,
            });
            return { items: page.schedules, nextCursor: page.nextCursor };
          },
        });
      },
      listShifts: async ({ connectionId, externalScheduleId, from, to }) => {
        const { listShifts } = definition;
        if (!listShifts) throw unsupported("listing shifts");
        const config = await configOf({ connectionId });
        return collectPages({
          what: "shifts",
          fetchPage: async ({ cursor }) => {
            const page = await listShifts.call(definition, {
              config,
              externalScheduleId,
              from,
              to,
              cursor,
            });
            return { items: page.shifts, nextCursor: page.nextCursor };
          },
        });
      },
      createAlert: async ({ connectionId, ...args }) => {
        const { createAlert } = definition;
        if (!createAlert) throw unsupported("alert hand-off");
        return createAlert.call(definition, {
          ...args,
          config: await configOf({ connectionId }),
        });
      },
      resolveAlert: async ({ connectionId, ...args }) => {
        const { resolveAlert } = definition;
        if (!resolveAlert) throw unsupported("alert hand-off");
        await resolveAlert.call(definition, {
          ...args,
          config: await configOf({ connectionId }),
        });
      },
    };
  };

  const get = (id: string): ScheduleProviderHandle | undefined => {
    const entry = registry.getEntry(id);
    if (!entry) {
      handles.delete(id);
      return undefined;
    }
    let handle = handles.get(id);
    if (!handle || handle.definition !== entry.definition) {
      handle = handleOf({
        id: entry.id,
        ownerPluginId: entry.ownerPluginId,
        definition: entry.definition,
      });
      handles.set(id, handle);
    }
    return handle;
  };

  return {
    register: ({ owner, provider }) => {
      registry.register({ owner, definition: provider });
    },
    get,
    isBuiltin: (id) => get(id)?.kind === "builtin",
    list: () =>
      registry
        .ids()
        .map((id) => get(id))
        .filter(
          (handle): handle is ScheduleProviderHandle => handle !== undefined,
        )
        .toSorted((a, b) =>
          compareRegistryEntries(
            { id: a.id, label: a.definition.label, order: a.definition.order },
            { id: b.id, label: b.definition.label, order: b.definition.order },
          ),
        ),
    ids: () => registry.ids().toSorted(),
    ownerOf: (id) => registry.getEntry(id)?.ownerPluginId,
  };
}

/**
 * The provider for schedules Checkstack runs itself. It is registered through
 * the same extension point as every external provider; for it, the "external"
 * schedule id IS the schedule id. It is the one `kind: "builtin"` provider.
 */
export function createNativeScheduleProvider({
  service,
}: {
  service: Pick<
    OncallService,
    "getScheduleRow" | "loadNativeData" | "listAllSchedules"
  >;
}): ScheduleProvider {
  return {
    id: NATIVE_PROVIDER_LOCAL_ID,
    label: "Checkstack",
    description: "Rotations and overrides managed in Checkstack.",
    icon: "CalendarClock",
    kind: "builtin",
    capabilities: { shifts: true, alerts: false },
    config: new Versioned({ version: 1, schema: z.object({}) }),
    testConnection: async () => ({
      ok: true,
      message: "Checkstack schedules need no connection.",
    }),
    listShifts: async ({ externalScheduleId, from, to }) => {
      const schedule = await service.getScheduleRow({ id: externalScheduleId });
      if (!schedule) return { shifts: [], nextCursor: null };
      const loaded = await service.loadNativeData({
        schedules: [schedule],
        from,
        to,
      });
      const data = loaded.get(schedule.id);
      if (!data) return { shifts: [], nextCursor: null };
      const { final } = computeScheduleSegments({
        layers: data.layers,
        overrides: data.overrides,
        timeZone: data.timeZone,
        from,
        to,
      });
      return {
        shifts: segmentsToShifts({ segments: final }).map(
          (shift): ProviderShift => ({
            userRef: {
              externalId: shift.userId,
              name: null,
              email: null,
              checkstackUserId: shift.userId,
            },
            start: shift.start,
            end: shift.end,
          }),
        ),
        nextCursor: null,
      };
    },
    listSchedules: async () => {
      const all = await service.listAllSchedules();
      return {
        schedules: all.map((s) => ({ id: s.id, name: s.name })),
        nextCursor: null,
      };
    },
  };
}
