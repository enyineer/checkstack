import "@checkstack/test-utils-frontend/setup";
import { TestQueryProvider } from "@checkstack/test-utils-frontend";
import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { useState } from "react";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import * as realFrontendApi from "@checkstack/frontend-api";

const realFrontendApiModule = { ...realFrontendApi };

interface PickCall {
  resourceType: string;
  action: string;
  query?: string;
  offset?: number;
  selectedIds?: string[];
  excludeIds?: string[];
}

const calls: PickCall[] = [];
const SYSTEMS = [
  { id: "s1", name: "Checkout" },
  { id: "s2", name: "Search" },
  { id: "s3", name: "Shipping" },
];

const fakeClient = {
  pickResources: {
    call: async (input: PickCall) => {
      calls.push(input);
      const excluded = new Set(input.excludeIds ?? []);
      const items = SYSTEMS.filter(
        (system) =>
          !excluded.has(system.id) &&
          system.name.toLowerCase().includes((input.query ?? "").toLowerCase()),
      );
      return {
        items,
        hasMore: false,
        selected: (input.selectedIds ?? []).map((id) => {
          const found = SYSTEMS.find((system) => system.id === id);
          return { id, name: found?.name ?? null, accessible: Boolean(found) };
        }),
      };
    },
  },
};

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  usePluginClient: () => fakeClient,
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { ScopedResourcePicker, resolveNamesInChunks } = await import("./ScopedResourcePicker");

function Harness({ initial, excludeIds }: { initial: string[]; excludeIds?: string[] }) {
  const [value, setValue] = useState<string[]>(initial);
  return (
    <TestQueryProvider>
      <ScopedResourcePicker
        id="systems"
        resourceType="catalog.system"
        action="manage"
        mode="multiple"
        excludeIds={excludeIds}
        value={value}
        onValueChange={setValue}
      />
      <output data-testid="value">{JSON.stringify(value)}</output>
    </TestQueryProvider>
  );
}

const screen = () => within(document.body);

describe("ScopedResourcePicker", () => {
  beforeEach(() => {
    calls.length = 0;
  });
  afterEach(cleanup);

  it("searches auth.pickResources at the given action and leaves excluded ids out", async () => {
    render(<Harness initial={[]} excludeIds={["s2"]} />);
    act(() => {
      fireEvent.focus(screen().getByRole("combobox"));
    });
    await waitFor(() => expect(screen().getAllByRole("option")).toHaveLength(2));
    const search = calls.find((call) => call.selectedIds === undefined);
    expect(search).toMatchObject({ resourceType: "catalog.system", action: "manage", excludeIds: ["s2"] });
    expect(screen().queryByRole("option", { name: "Search" })).toBeNull();
  });

  it("keeps a selection the caller can no longer pick, labelled", async () => {
    render(<Harness initial={["s1", "gone"]} />);
    await waitFor(() => expect(screen().getByText("Checkout")).toBeDefined());
    expect(screen().getByText(/No longer accessible/)).toBeDefined();
  });

  it("returns the ids as an array when picking several", async () => {
    render(<Harness initial={["s1"]} />);
    act(() => {
      fireEvent.focus(screen().getByRole("combobox"));
    });
    await waitFor(() => expect(screen().getByRole("option", { name: "Shipping" })).toBeDefined());
    act(() => {
      fireEvent.click(screen().getByRole("option", { name: "Shipping" }));
    });
    expect(screen().getByTestId("value").textContent).toBe(JSON.stringify(["s1", "s3"]));
  });
});

describe("resolveNamesInChunks", () => {
  it("asks in chunks of 100 and drops names the caller may not read", async () => {
    const ids = Array.from({ length: 150 }, (_, index) => `id-${index}`);
    const chunks: number[] = [];
    const names = await resolveNamesInChunks({
      ids,
      resolve: async (chunk) => {
        chunks.push(chunk.length);
        return chunk.map((id) => ({ id, name: id === "id-3" ? null : id.toUpperCase() }));
      },
    });
    expect(chunks).toEqual([100, 50]);
    expect(names.size).toBe(149);
    expect(names.has("id-3")).toBe(false);
    expect(names.get("id-149")).toBe("ID-149");
  });
});
