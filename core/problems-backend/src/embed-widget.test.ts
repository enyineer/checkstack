import { describe, expect, it } from "bun:test";

import type { RpcClient } from "@checkstack/backend-api";
import type { EmbedWidgetRegistration, WidgetExtensionPoint } from "@checkstack/embed-backend";

import { registerProblemsEmbedWidgets } from "./embed-widget";

/** The problems embed widgets carry a mapped tone and a kind label, never a raw enum. */

function widget(id: string): EmbedWidgetRegistration {
  const widgets: EmbedWidgetRegistration[] = [];
  const ext = {
    register: (entry: EmbedWidgetRegistration) => widgets.push(entry),
  } as unknown as WidgetExtensionPoint;
  registerProblemsEmbedWidgets(ext);
  const found = widgets.find((entry) => entry.id === id);
  if (!found) throw new Error(`${id} not registered`);
  return found;
}

const rpc = {
  forPlugin: () => ({
    listProblems: async () => ({
      total: 1,
      problems: [
        {
          title: "Checkout TLS certificate failing",
          kindLabel: "Health check failing",
          severity: "critical",
        },
      ],
    }),
  }),
} as unknown as RpcClient;

describe("problems embed widgets", () => {
  it("maps severity to a tone and keeps only the summary, never the raw enum", async () => {
    const dto = (await widget("problems.openSection").resolve({
      context: { systemIds: ["sys1"], rpcClient: rpc, environment: "production" },
    })) as { open: number; problems: Array<{ title: string; subtitle?: string; tone: string }> };

    expect(dto.open).toBe(1);
    expect(dto.problems[0]?.title).toBe("Checkout TLS certificate failing");
    expect(dto.problems[0]?.subtitle).toBe("Health check failing");
    expect(dto.problems[0]?.tone).toBe("danger");
    expect(JSON.stringify(dto)).not.toContain("critical");
  });

  it("is empty when nothing is linked", async () => {
    const empty = { forPlugin: () => ({}) } as unknown as RpcClient;
    const dto = (await widget("problems.openHome").resolve({
      context: { systemIds: [], rpcClient: empty, environment: "production" },
    })) as { open: number; problems: unknown[] };
    expect(dto).toEqual({ open: 0, problems: [] });
  });
});
