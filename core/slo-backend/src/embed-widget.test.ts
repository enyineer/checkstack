import { describe, expect, it } from "bun:test";

import type { RpcClient } from "@checkstack/backend-api";
import type { EmbedWidgetRegistration, WidgetExtensionPoint } from "@checkstack/embed-backend";

import { registerSloEmbedWidgets } from "./embed-widget";

/** The SLO embed widgets render a human budget state, never a raw boolean. */

function widget(id: string): EmbedWidgetRegistration {
  const widgets: EmbedWidgetRegistration[] = [];
  const ext = {
    register: (entry: EmbedWidgetRegistration) => widgets.push(entry),
  } as unknown as WidgetExtensionPoint;
  registerSloEmbedWidgets(ext);
  const found = widgets.find((entry) => entry.id === id);
  if (!found) throw new Error(`${id} not registered`);
  return found;
}

const rpcWith = ({
  systems,
}: {
  systems: Record<string, Array<{ status: { errorBudgetRemainingPercent: number; isBreaching: boolean } }>>;
}): RpcClient =>
  ({
    forPlugin: () => ({ getBulkObjectivesForSystems: async () => ({ systems }) }),
  }) as unknown as RpcClient;

describe("slo embed widgets", () => {
  it("renders Breaching with a danger tone, never the raw boolean", async () => {
    const rpc = rpcWith({
      systems: { sys1: [{ status: { errorBudgetRemainingPercent: 0, isBreaching: true } }] },
    });
    const dto = (await widget("slo.budget").resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, environment: "production" },
    })) as { remainingPercent: number; items: Array<{ title: string; tone: string }> };

    expect(dto.remainingPercent).toBe(0);
    expect(dto.items[0]?.title).toBe("Breaching");
    expect(dto.items[0]?.tone).toBe("danger");
    expect(JSON.stringify(dto)).not.toContain("isBreaching");
    expect(JSON.stringify(dto)).not.toContain("breaching");
  });

  it("renders Within budget when no objective is breaching", async () => {
    const rpc = rpcWith({
      systems: { sys1: [{ status: { errorBudgetRemainingPercent: 82, isBreaching: false } }] },
    });
    const dto = (await widget("slo.budgetHome").resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, environment: "production" },
    })) as { items: Array<{ title: string; tone: string }> };
    expect(dto.items[0]?.title).toBe("Within budget");
    expect(dto.items[0]?.tone).toBe("success");
  });

  it("returns an empty payload, never a 100% budget, when the linked systems define no objective", async () => {
    const rpc = rpcWith({ systems: {} });
    for (const id of ["slo.budget", "slo.budgetHome"]) {
      const dto = (await widget(id).resolve({
        context: { systemIds: ["sys1"], rpcClient: rpc, environment: "production" },
      })) as { remainingPercent: number | null; items: unknown[] };
      expect(dto.remainingPercent).toBeNull();
      expect(dto.items).toEqual([]);
    }
  });

  it("returns an empty payload when no system is linked", async () => {
    const rpc = rpcWith({ systems: {} });
    const dto = (await widget("slo.budget").resolve({
      context: { systemIds: [], rpcClient: rpc, environment: "production" },
    })) as { remainingPercent: number | null; items: unknown[] };
    expect(dto.remainingPercent).toBeNull();
    expect(dto.items).toEqual([]);
  });
});
