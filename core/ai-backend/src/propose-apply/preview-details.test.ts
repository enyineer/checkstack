import { describe, expect, it, mock } from "bun:test";
import { z } from "zod";
import { field, foreignResourceType } from "@checkstack/common";
import { stubRpcClient } from "@checkstack/test-utils-backend";
import { previewDetailsFor } from "./preview-details";

/**
 * Every mutate confirm card gets readable rows: a tool's own `details` win,
 * any other tool's rows are derived from its payload and input schema with
 * resource ids resolved to names AS THE CALLER.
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

function client(resolve: ReturnType<typeof mock>) {
  return stubRpcClient({ forPlugin: () => ({ resolveResourceNames: resolve }) });
}

describe("previewDetailsFor", () => {
  it("keeps a tool's own details", async () => {
    const resolve = mock(() => Promise.resolve({ names: {} }));
    const rows = await previewDetailsFor({
      preview: {
        summary: "x",
        payload: { title: "a" },
        details: [{ label: "Target", value: "https://x.test" }],
      },
      input,
      rpcClient: client(resolve),
    });
    expect(rows).toEqual([{ label: "Target", value: "https://x.test" }]);
    expect(resolve).not.toHaveBeenCalled();
  });

  it("derives rows with system names instead of ids", async () => {
    const resolve = mock(() =>
      Promise.resolve({ names: { "0b1c": "Checkout API" } }),
    );
    const rows = await previewDetailsFor({
      preview: { summary: "x", payload: { title: "Checkout errors", systemIds: ["0b1c", "9z"] } },
      input,
      rpcClient: client(resolve),
    });
    expect(resolve).toHaveBeenCalledWith({
      resourceType: "catalog.system",
      resourceIds: ["0b1c", "9z"],
    });
    expect(rows).toEqual([
      { label: "Title", value: "Checkout errors" },
      // An id the caller cannot resolve stays an id (no name leak).
      { label: "Systems", value: "Checkout API, 9z" },
    ]);
  });

  it("never fails the proposal when name resolution fails", async () => {
    const resolve = mock(() => Promise.reject(new Error("forbidden")));
    const rows = await previewDetailsFor({
      preview: { summary: "x", payload: { title: "t", systemIds: ["0b1c"] } },
      input,
      rpcClient: client(resolve),
    });
    expect(rows).toEqual([
      { label: "Title", value: "t" },
      { label: "Systems", value: "0b1c" },
    ]);
  });
});
