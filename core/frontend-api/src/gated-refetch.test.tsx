import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { act, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { defineResource, proc } from "@checkstack/common";
import { z } from "zod";
import { ApiProvider, ApiRegistryBuilder } from "./api-context";
import { accessApiRef, type AccessApi } from "./core-apis";
import {
  useGatedCustomQuery,
  useGatedInfiniteQuery,
  useGatedQueries,
} from "./orpc-query";
import type { GatedRead } from "./gated-read";

/**
 * "`refetch` is a no-op while the caller is denied or disabled": TanStack's own
 * `refetch` ignores `enabled`, so a retry button on a refused read sent the
 * request the gate had held back (a guaranteed 403).
 */
const widget = defineResource({
  plugin: { pluginId: "demo" },
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: { read: { description: "r" }, manage: { description: "m" } },
});
const procedure = proc({
  userType: "authenticated",
  operationType: "query",
  access: [widget.rules.read],
  instanceAccess: { by: "global" },
  ai: { exclude: "Test fixture." },
  docs: { summary: "Fixture" },
}).output(z.string());

type Read = GatedRead<unknown> & { fetchNextPage?: () => Promise<unknown> };

const HOOKS: Record<string, (args: { enabled: boolean; queryFn: () => Promise<string> }) => Read> = {
  useGatedRead: ({ enabled, queryFn }) =>
    useGatedCustomQuery({ reads: procedure, queryKey: ["one"], queryFn, enabled }),
  useGatedQueries: ({ enabled, queryFn }) =>
    useGatedQueries({ reads: procedure, queries: [{ queryKey: ["many"], queryFn }], enabled })[0]!,
  useGatedInfiniteQuery: ({ enabled, queryFn }) =>
    useGatedInfiniteQuery({
      reads: procedure,
      queryKey: ["pages"],
      queryFn,
      initialPageParam: 0,
      getNextPageParam: () => 1,
      enabled,
    }),
};

function setup({
  hook,
  allowed,
  enabled,
}: {
  hook: keyof typeof HOOKS;
  allowed: boolean;
  enabled: boolean;
}) {
  const calls = { count: 0 };
  const seen: { read?: Read } = {};
  const access = {
    useProcedureAccess: () => ({ loading: false, allowed, viaGlobalRule: allowed }),
  } as unknown as AccessApi;
  const useRead = HOOKS[hook]!;
  function Probe() {
    seen.read = useRead({
      enabled,
      queryFn: async () => {
        calls.count += 1;
        return "data";
      },
    });
    return null;
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ApiProvider registry={new ApiRegistryBuilder().register(accessApiRef, access).build()}>
        <Probe />
      </ApiProvider>
    </QueryClientProvider>,
  );
  return { calls, seen };
}

for (const hook of Object.keys(HOOKS)) {
  describe(`${hook}: refetch`, () => {
    for (const [name, state] of Object.entries({
      denied: { allowed: false, enabled: true },
      disabled: { allowed: true, enabled: false },
    })) {
      it(`sends nothing while the read is ${name}`, async () => {
        const { calls, seen } = setup({ hook, ...state });
        await act(async () => {
          await seen.read?.refetch();
          await seen.read?.fetchNextPage?.();
        });
        expect(calls.count).toBe(0);
      });
    }

    it("runs an allowed read again", async () => {
      const { calls, seen } = setup({ hook, allowed: true, enabled: true });
      await act(async () => {
        await seen.read?.refetch();
      });
      const before = calls.count;
      expect(before).toBeGreaterThan(0);
      await act(async () => {
        await seen.read?.refetch();
      });
      expect(calls.count).toBe(before + 1);
    });
  });
}

describe("the access verdict itself cannot be loaded", () => {
  it("reports the failure instead of loading for ever, and retries the verdict", async () => {
    let retries = 0;
    let calls = 0;
    const seen: { read?: Read } = {};
    const error = new TypeError("Failed to fetch");
    const access = {
      useProcedureAccess: () => ({
        loading: true,
        allowed: false,
        failure: { error, retry: () => (retries += 1) },
      }),
    } as unknown as AccessApi;
    for (const useRead of Object.values(HOOKS)) {
      function Probe() {
        seen.read = useRead({
          enabled: true,
          queryFn: async () => {
            calls += 1;
            return "data";
          },
        });
        return null;
      }
      const view = render(
        <QueryClientProvider client={new QueryClient()}>
          <ApiProvider registry={new ApiRegistryBuilder().register(accessApiRef, access).build()}>
            <Probe />
          </ApiProvider>
        </QueryClientProvider>,
      );
      expect(seen.read).toMatchObject({ state: "error", error });
      await act(async () => void (await seen.read?.refetch()));
      view.unmount();
    }
    expect(retries).toBe(3);
    expect(calls).toBe(0);
  });
});
