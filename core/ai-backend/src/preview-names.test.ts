import { describe, expect, it, mock } from "bun:test";
import type { AiNameSpec } from "@checkstack/common";
import { stubRpcClient } from "@checkstack/test-utils-backend";
import { namePreview, type NamingContext } from "./preview-names";

const context: NamingContext = {
  pluginId: "incident",
  procedureKey: "addUpdate",
  names: undefined,
  hints: new Map(),
  targets: new Map([["incidentId", "incident.incident"]]),
  resourceTypes: new Set(["incident.incident", "catalog.system", "telemetry.source"]),
};

/** `pickResources` as auth serves it: a name only for what the caller may read. */
function client({ readable }: { readable: Record<string, string> }) {
  const pickResources = mock(({ selectedIds }: { selectedIds: string[] }) =>
    Promise.resolve({
      items: [],
      hasMore: false,
      selected: selectedIds.map((id) => ({
        id,
        name: readable[id] ?? null,
        accessible: id in readable,
      })),
    }),
  );
  return {
    pickResources,
    rpcClient: stubRpcClient({ forPlugin: () => ({ pickResources }) }),
  };
}

describe("namePreview", () => {
  it("names the incident and the systems, keeping the payload untouched", async () => {
    const { rpcClient } = client({
      readable: { "inc-uuid": "INC-3 Checkout errors", "sys-uuid": "Checkout" },
    });
    const input = { incidentId: "inc-uuid", systemIds: ["sys-uuid"], message: "Rolled back" };
    const named = await namePreview({ input, current: undefined, context, rpcClient });
    expect(named.input).toEqual({
      incidentId: "INC-3 Checkout errors",
      systemIds: ["Checkout"],
      message: "Rolled back",
    });
    expect(input.incidentId).toBe("inc-uuid");
    expect(named.byId).toEqual({
      "inc-uuid": "INC-3 Checkout errors",
      "sys-uuid": "Checkout",
    });
  });

  it("says Unknown for what is missing or not readable, never the id", async () => {
    const { rpcClient } = client({ readable: {} });
    const named = await namePreview({
      input: { incidentId: "inc-uuid" },
      current: { systemIds: ["sys-uuid"] },
      context,
      rpcClient,
    });
    expect(named.input).toEqual({ incidentId: "Unknown incident" });
    expect(named.current).toEqual({ systemIds: ["Unknown system"] });
  });

  it.each([
    ["is forbidden", { code: "FORBIDDEN" }, "Unknown incident"],
    ["times out", new Error("timeout"), "an incident (name could not be loaded)"],
  ])("tells a lookup that %s from a missing record", async (_, error, shown) => {
    const rpcClient = stubRpcClient({
      forPlugin: () => ({ pickResources: () => Promise.reject(error) }),
    });
    const named = await namePreview({
      input: { incidentId: "inc-uuid" },
      current: undefined,
      context,
      rpcClient,
    });
    expect(named.input).toEqual({ incidentId: shown });
  });

  it("matches whole words of a field name only, and leaves type ids readable", async () => {
    const { rpcClient, pickResources } = client({ readable: {} });
    const named = await namePreview({
      input: { resourceId: "r-1", strategyId: "healthcheck.http" },
      current: undefined,
      context,
      rpcClient,
    });
    expect(pickResources).not.toHaveBeenCalled();
    expect(named.input).toEqual({
      resourceId: "a resource (name could not be loaded)",
      strategyId: "healthcheck.http",
    });
  });

  it("reads a single record per id when the read takes the id", async () => {
    const getThing = mock(({ id }: { id: string }) =>
      Promise.resolve(id === "a" ? { id, title: "First" } : null),
    );
    const named = await namePreview({
      input: { thingIds: ["a", "b"] },
      current: undefined,
      context: {
        ...context,
        names: { thingIds: { noun: "thing", read: { procedure: "getThing", args: { id: "$id" } } } },
      },
      rpcClient: stubRpcClient({ forPlugin: () => ({ getThing }) }),
    });
    expect(named.input).toEqual({ thingIds: ["First", "Unknown thing"] });
  });

  it("reads a list once per owner and sends the fixed input", async () => {
    const listThings = mock(({ ownerId }: { ownerId: string; limit: number }) =>
      ownerId === "o-1"
        ? Promise.reject(new Error("forbidden"))
        : Promise.resolve([{ id: "a", name: "First" }]),
    );
    const named = await namePreview({
      input: { thingId: "a" },
      current: undefined,
      context: {
        ...context,
        names: {
          thingId: {
            read: {
              procedure: "listThings",
              input: { limit: 100 },
              each: { procedure: "listOwners", arg: "ownerId" },
            },
          },
        },
      },
      rpcClient: stubRpcClient({
        forPlugin: () => ({
          listOwners: () => Promise.resolve([{ id: "o-1" }, { id: "o-2" }]),
          listThings,
        }),
      }),
    });
    expect(named.input).toEqual({ thingId: "First" });
    expect(listThings).toHaveBeenCalledWith({ limit: 100, ownerId: "o-2" });
  });

  /** Name `ids` against a list read, with the given spec extras. */
  async function fromList({
    ids,
    read,
    list,
  }: {
    ids: string[];
    read: Partial<Extract<AiNameSpec, { read: unknown }>["read"]>;
    list: (input: Record<string, unknown>) => Promise<unknown>;
  }) {
    const named = await namePreview({
      input: { thingIds: ids },
      current: undefined,
      context: {
        ...context,
        names: { thingIds: { noun: "thing", read: { procedure: "listThings", ...read } } },
      },
      rpcClient: stubRpcClient({ forPlugin: () => ({ listThings: list }) }),
    });
    return named.input;
  }

  const all = Array.from({ length: 5 }, (_, index) => ({ id: `t${index}`, name: `Thing ${index}` }));
  const byOffset = (input: Record<string, unknown>) =>
    Promise.resolve(all.slice(Number(input["offset"] ?? 0)).slice(0, Number(input["limit"])));

  it("follows offset pages until the ids are found", async () => {
    const input = await fromList({
      ids: ["t4", "gone"],
      read: { paging: "offset", input: { limit: 2 } },
      list: byOffset,
    });
    expect(input).toEqual({ thingIds: ["Thing 4", "Unknown thing"] });
  });

  it("follows cursor pages until the ids are found", async () => {
    const list = mock(({ cursor }: Record<string, unknown>) =>
      Promise.resolve(
        cursor === "next"
          ? { items: [all[1]] }
          : { items: [all[0]], nextCursor: "next" },
      ),
    );
    const input = await fromList({
      ids: ["t1"],
      read: { paging: "cursor", items: "items", input: { limit: 1 } },
      list,
    });
    expect(input).toEqual({ thingIds: ["Thing 1"] });
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("does not call a record unknown when it gave up paging", async () => {
    const list = mock(() => Promise.resolve([{ id: "other", name: "Other" }]));
    const input = await fromList({
      ids: ["t4"],
      read: { paging: "offset", input: { limit: 1 } },
      list,
    });
    expect(input).toEqual({ thingIds: ["a thing (name could not be loaded)"] });
    expect(list).toHaveBeenCalledTimes(20);
  });

  it.each([
    ["a failed read", {}, () => Promise.reject(new Error("boom"))],
    ["a list that is known to be partial", { partial: true as const }, () => Promise.resolve([])],
  ])("does not call a record unknown after %s", async (_, read, list) => {
    expect(await fromList({ ids: ["t1"], read, list })).toEqual({
      thingIds: ["a thing (name could not be loaded)"],
    });
  });

  it("passes all ids to a list with an id filter", async () => {
    const list = mock(({ ids }: Record<string, unknown>) =>
      Promise.resolve(all.filter((thing) => (ids as string[]).includes(thing.id))),
    );
    const input = await fromList({ ids: ["t3"], read: { args: { ids: "$ids" } }, list });
    expect(input).toEqual({ thingIds: ["Thing 3"] });
    expect(list).toHaveBeenCalledWith({ ids: ["t3"] });
  });
});

