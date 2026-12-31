import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { field, foreignResourceType, type AiNameSpec } from "@checkstack/common";
import type { AiProposalPreview } from "@checkstack/ai-common";
import type { RpcClient } from "@checkstack/backend-api";
import { stubRpcClient } from "@checkstack/test-utils-backend";
import { namedProposal, previewDetailsFor } from "./preview-details";

/**
 * Every mutate confirm card gets readable rows: a tool's own `details` win,
 * any other tool's rows are derived from its payload and input schema. Ids are
 * named AS THE CALLER in both, and never shown.
 */
const input = z.object({
  title: z.string().meta({ title: "Title" }),
  systemIds: z.array(
    field.resource({
      label: "Systems",
      type: foreignResourceType({ qualified: "catalog.system" }),
      action: "manage",
    }),
  ),
});

/** `pickResources` as auth serves it: a name only for what the caller may read. */
function client(names: Record<string, string>) {
  return stubRpcClient({
    forPlugin: () => ({
      pickResources: ({ selectedIds }: { selectedIds: string[] }) =>
        Promise.resolve({
          items: [],
          hasMore: false,
          selected: selectedIds.map((id) => ({ id, name: names[id] ?? null, accessible: id in names })),
        }),
    }),
  });
}

async function rowsFor({
  preview,
  rpcClient,
  names,
}: {
  preview: AiProposalPreview;
  rpcClient: RpcClient;
  names?: Record<string, AiNameSpec>;
}) {
  const named = await namedProposal({
    preview,
    tool: { input, names },
    toolName: "demo.proposeThing",
    resourceTypes: new Set(["catalog.system"]),
    rpcClient,
  });
  return { summary: named.summary, rows: previewDetailsFor({ preview: named, input }) };
}

describe("a hand-authored tool's card", () => {
  it("keeps a tool's own details, with names for the ids in them", async () => {
    const { summary, rows } = await rowsFor({
      preview: {
        summary: "Assign to 0b1c",
        payload: { title: "a", systemIds: ["0b1c"] },
        details: [{ label: "Target", value: "0b1c" }],
      },
      rpcClient: client({ "0b1c": "Checkout API" }),
    });
    expect(summary).toBe("Assign to Checkout API");
    expect(rows).toEqual([{ label: "Target", value: "Checkout API" }]);
  });

  it("derives rows with system names, never an id", async () => {
    const { rows } = await rowsFor({
      preview: { summary: "x", payload: { title: "Checkout errors", systemIds: ["0b1c", "9z"] } },
      rpcClient: client({ "0b1c": "Checkout API" }),
    });
    expect(rows).toEqual([
      { label: "Title", value: "Checkout errors" },
      { label: "Systems", value: "Checkout API, Unknown system" },
    ]);
  });

  it("says a name could not be loaded when the lookup fails", async () => {
    const { rows } = await rowsFor({
      preview: { summary: "x", payload: { title: "t", systemIds: ["0b1c"] } },
      rpcClient: stubRpcClient({
        forPlugin: () => ({ pickResources: () => Promise.reject(new Error("timeout")) }),
      }),
    });
    expect(rows).toEqual([
      { label: "Title", value: "t" },
      { label: "Systems", value: "a system (name could not be loaded)" },
    ]);
  });
});
