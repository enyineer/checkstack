/**
 * In-memory target providers for tests. Each dimension maps an id to the
 * systems it selects; `readable` lists what the reader may see (by id, any
 * dimension). Not used at runtime.
 */
import type { RpcClient } from "@checkstack/backend-api";
import type {
  AutomationTargetProvider,
  TargetReader,
} from "@checkstack/automation-backend-api";
import type { TargetDimension } from "@checkstack/automation-common";
import type { TargetProviderLookup } from "./target-resolver";

export interface FakeDimensionData {
  /** id -> { name, systems it selects } */
  entries: Record<string, { name: string; systems: string[] }>;
}

export const fakeReader: TargetReader = {
  rpcClient: {
    forPlugin: () => {
      throw new Error("fake reader: no RPC in tests");
    },
  } as unknown as RpcClient,
};

export function createFakeProvider({
  dimension,
  data,
  readable,
}: {
  dimension: TargetDimension;
  data: FakeDimensionData;
  /** Ids the reader can see; absent = everything. */
  readable?: ReadonlySet<string>;
}): AutomationTargetProvider & { calls: string[] } {
  const calls: string[] = [];
  const canRead = (id: string) => readable === undefined || readable.has(id);
  return {
    calls,
    id: dimension,
    label: dimension,
    search: async ({ query, limit }) => {
      calls.push("search");
      return Object.entries(data.entries)
        .filter(
          ([id, entry]) =>
            canRead(id) &&
            entry.name.toLowerCase().includes(query.toLowerCase()),
        )
        .slice(0, limit)
        .map(([id, entry]) => ({ id, name: entry.name }));
    },
    describe: async ({ ids }) => {
      calls.push("describe");
      return ids.flatMap((id) => {
        const entry = data.entries[id];
        return entry && canRead(id) ? [{ id, name: entry.name }] : [];
      });
    },
    resolveSystems: async ({ ids }) => {
      calls.push("resolveSystems");
      const systemIds: string[] = [];
      const unknownIds: string[] = [];
      for (const id of ids) {
        const entry = data.entries[id];
        if (entry) systemIds.push(...entry.systems);
        else unknownIds.push(id);
      }
      return { systemIds: [...new Set(systemIds)], unknownIds };
    },
    containsSystem: async ({ ids, systemId }) => {
      calls.push("containsSystem");
      return ids.some((id) => data.entries[id]?.systems.includes(systemId));
    },
    assertReadable: async ({ ids }) => ({
      unreadableIds: ids.filter((id) => !canRead(id)),
    }),
    filterReadable: async ({ ids }) => {
      calls.push("filterReadable");
      return ids.filter((id) => canRead(id));
    },
  };
}

export function lookupOf(
  providers: ReadonlyArray<AutomationTargetProvider>,
): TargetProviderLookup {
  const byDimension = new Map(providers.map((p) => [p.id, p]));
  return { getProvider: (dimension) => byDimension.get(dimension) };
}

/**
 * A small catalog: systems s1..s6, groups, environments and teams over them.
 */
export function sampleCatalog({
  readable,
}: { readable?: ReadonlySet<string> } = {}) {
  const systems = createFakeProvider({
    dimension: "systems",
    readable,
    data: {
      entries: Object.fromEntries(
        ["s1", "s2", "s3", "s4", "s5", "s6"].map((id) => [
          id,
          { name: `System ${id}`, systems: [id] },
        ]),
      ),
    },
  });
  const groups = createFakeProvider({
    dimension: "groups",
    readable,
    data: {
      entries: {
        g_pay: { name: "Payments", systems: ["s1", "s2", "s3"] },
        g_web: { name: "Web", systems: ["s3", "s4"] },
      },
    },
  });
  const environments = createFakeProvider({
    dimension: "environments",
    readable,
    data: {
      entries: {
        e_prod: { name: "Production", systems: ["s1", "s3", "s4", "s5"] },
        e_stage: { name: "Staging", systems: ["s2", "s6"] },
      },
    },
  });
  const teams = createFakeProvider({
    dimension: "teams",
    readable,
    data: {
      entries: { t_sre: { name: "SRE", systems: ["s5", "s6"] } },
    },
  });
  return { systems, groups, environments, teams };
}
