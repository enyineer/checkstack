import { describe, expect, it, mock } from "bun:test";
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

  it("says Unknown when the lookup fails", async () => {
    const rpcClient = stubRpcClient({
      forPlugin: () => ({ pickResources: () => Promise.reject(new Error("forbidden")) }),
    });
    const named = await namePreview({
      input: { incidentId: "inc-uuid" },
      current: undefined,
      context,
      rpcClient,
    });
    expect(named.input).toEqual({ incidentId: "Unknown incident" });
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
    expect(named.input).toEqual({ resourceId: "Unknown resource", strategyId: "healthcheck.http" });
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
});
