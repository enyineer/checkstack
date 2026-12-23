import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  createClientDefinition,
  defineResource,
  proc,
  testPluginMetadata,
} from "@checkstack/common";
import { signalScopeMeta } from "@checkstack/signal-common/host";
import { z } from "zod";
import { ApiProvider, ApiRegistryBuilder } from "./api-context";
import { AppQueryClient } from "./app-query-client";
import { accessApiRef, rpcApiRef, type AccessApi, type RpcApi } from "./core-apis";
import { readyData, type GatedRead } from "./gated-read";
import {
  OrpcQueryProvider,
  usePluginClient,
  usePluginQueryInvalidation,
} from "./orpc-query";

afterEach(cleanup);

const metadata = testPluginMetadata({ pluginId: "demo" });
const { rules } = defineResource({
  plugin: metadata,
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: { read: { description: "r" }, manage: { description: "m" } },
});
const shared = {
  userType: "authenticated",
  instanceAccess: { by: "global" },
  ai: { exclude: "Test fixture." },
  docs: { summary: "Fixture" },
} as const;
const ListSchema = z.object({ page: z.number(), names: z.array(z.string()) });
const DemoApi = createClientDefinition({
  plugin: metadata,
  contract: {
    list: proc({ ...shared, operationType: "query", access: [rules.read] })
      .input(z.object({ page: z.number() }))
      .output(ListSchema),
    rename: proc({ ...shared, operationType: "mutation", access: [rules.manage] })
      .input(z.object({ name: z.string() }))
      .output(z.object({ ok: z.literal(true) })),
  },
});
type List = z.infer<typeof ListSchema>;

/** Mounts `use` over a real query layer whose answers the test provides. */
function mount<T>({
  use,
  list,
  rename = async () => ({ ok: true }),
  client = new AppQueryClient(),
}: {
  use: () => T;
  list: (input: { page: number }) => Promise<List>;
  rename?: (input: { name: string }) => Promise<{ ok: true }>;
  client?: AppQueryClient;
}) {
  const current: { value?: T } = {};
  const access = {
    useProcedureAccess: () => ({ loading: false, allowed: true, viaGlobalRule: true }),
  } as unknown as AccessApi;
  const rpc = { client: { demo: { list, rename } } } as unknown as RpcApi;
  function Probe() {
    current.value = use();
    return null;
  }
  render(
    <QueryClientProvider client={client}>
      <ApiProvider
        registry={new ApiRegistryBuilder()
          .register(accessApiRef, access)
          .register(rpcApiRef, rpc)
          .build()}
      >
        <OrpcQueryProvider>
          <Probe />
        </OrpcQueryProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
  return () => current.value as T;
}

const readyList = (read: GatedRead<List>) => readyData(read)?.names;

describe("read options", () => {
  it("polls by the last answer and stops when the function says so", async () => {
    let calls = 0;
    const seen: (List | undefined)[] = [];
    mount({
      list: async ({ page }) => ({ page, names: [`n${++calls}`] }),
      use: () =>
        usePluginClient(DemoApi).list.useGatedQuery(
          { page: 1 },
          {
            refetchInterval: (data) => {
              seen.push(data);
              return data?.names[0] === "n3" ? false : 5;
            },
          },
        ),
    });
    await waitFor(() => expect(calls).toBe(3));
    await act(() => new Promise((resolve) => setTimeout(resolve, 40)));
    expect(calls).toBe(3);
    expect(seen).toContainEqual({ page: 1, names: ["n1"] });
  });

  it("keeps the previous input's data while the next one loads", async () => {
    let page = 1;
    let release: () => void = () => {};
    let rerender: () => void = () => {};
    const read = mount({
      list: async (input) => {
        if (input.page === 2) await new Promise<void>((resolve) => (release = resolve));
        return { page: input.page, names: [`p${input.page}`] };
      },
      use: () => {
        const invalidate = usePluginQueryInvalidation();
        rerender = () => void invalidate(DemoApi);
        return usePluginClient(DemoApi).list.useGatedQuery({ page }, { keepPrevious: true });
      },
    });
    await waitFor(() => expect(readyList(read())).toEqual(["p1"]));
    page = 2;
    act(() => rerender());
    await waitFor(() => expect(read()).toMatchObject({ isPlaceholderData: true }));
    expect(readyList(read())).toEqual(["p1"]);
    await act(async () => release());
    await waitFor(() => expect(readyList(read())).toEqual(["p2"]));
  });

  it("keeps both markers of a read: which signals refresh it, and whose read it is", async () => {
    // Regression: the page/shell marker replaced the signal marker, and stream
    // lists no longer refreshed when a stream changed.
    const client = new AppQueryClient();
    const read = mount({
      client,
      list: async ({ page }) => ({ page, names: ["a"] }),
      use: () => usePluginClient(DemoApi).list.useGatedQuery({ page: 1 }, { signalScope: "plugin" }),
    });
    await waitFor(() => expect(readyList(read())).toEqual(["a"]));
    expect(client.getQueryCache().getAll()[0]?.meta).toEqual({ ...signalScopeMeta, scope: "page" });
  });

  it("reports the first failure with `retry: false`", async () => {
    let calls = 0;
    const read = mount({
      list: async () => {
        calls += 1;
        throw new Error("backend down");
      },
      use: () => usePluginClient(DemoApi).list.useGatedQuery({ page: 1 }, { retry: false }),
    });
    await waitFor(() => expect(read().state).toBe("error"));
    expect(calls).toBe(1);
  });

  it("takes no option of the query library", () => {
    const use = () => {
      const { list } = usePluginClient(DemoApi);
      list.useGatedQuery({ page: 1 }, { staleTime: 1000, gcTime: 0, signalScope: "plugin" });
      // @ts-expect-error `placeholderData` is `keepPrevious`
      list.useGatedQuery({ page: 1 }, { placeholderData: (previous: List) => previous });
      // @ts-expect-error `meta` is `signalScope`
      list.useGatedQuery({ page: 1 }, { meta: { signalScope: "plugin" } });
      // @ts-expect-error the key is the procedure and its input
      list.useGatedQuery({ page: 1 }, { queryKeyHashFn: () => "x" });
      // @ts-expect-error the callback gets the data, not the library's query object
      list.useGatedQuery({ page: 1 }, { refetchInterval: (q) => (q.state.data ? 1 : false) });
      // @ts-expect-error the app owns the retry policy; a plugin can only turn it off
      list.useGatedQuery({ page: 1 }, { retry: 5 });
    };
    expect(use).toBeFunction();
  });
});

describe("useCachedRead", () => {
  const useRename = () => {
    const client = usePluginClient(DemoApi);
    const read = client.list.useGatedQuery({ page: 1 });
    const cached = client.list.useCachedRead({ page: 1 });
    const rename = client.rename.useMutation({
      onMutate: async ({ name }) => ({
        undo: await cached.patch((list) => ({ ...list, names: [name] })),
      }),
      onError: (_error, _variables, context) => context?.undo(),
    });
    return { read, rename };
  };

  it("changes the answer at once and undoes it when the write fails", async () => {
    let fail: (error: Error) => void = () => {};
    const current = mount({
      list: async ({ page }) => ({ page, names: ["old"] }),
      rename: () => new Promise((_resolve, reject) => (fail = reject)),
      use: useRename,
    });
    await waitFor(() => expect(readyList(current().read)).toEqual(["old"]));
    act(() => current().rename.mutate({ name: "new" }));
    await waitFor(() => expect(readyList(current().read)).toEqual(["new"]));
    await act(async () => fail(new Error("refused")));
    await waitFor(() => expect(current().rename.isError).toBe(true));
    expect(readyList(current().read)).toEqual(["old"]);
  });

  it("does nothing while the read has no answer", async () => {
    const current = mount({
      list: () => new Promise<List>(() => {}),
      use: () => usePluginClient(DemoApi).list.useCachedRead({ page: 1 }),
    });
    let patched = false;
    const undo = await current().patch((list) => {
      patched = true;
      return list;
    });
    undo();
    expect(patched).toBe(false);
  });
});

describe("mutation result", () => {
  it("runs the callbacks of the hook and of the call, and refreshes the plugin", async () => {
    const log: string[] = [];
    let reads = 0;
    const current = mount({
      list: async ({ page }) => ({ page, names: [`${++reads}`] }),
      use: () => {
        const client = usePluginClient(DemoApi);
        client.list.useGatedQuery({ page: 1 });
        return client.rename.useMutation({
          onMutate: () => "context",
          onSuccess: (data, variables, context) => {
            log.push(`hook ${data.ok} ${variables.name} ${context}`);
          },
          onSettled: (_data, error, _variables, context) => {
            log.push(`settled ${error} ${context}`);
          },
        });
      },
    });
    await waitFor(() => expect(reads).toBe(1));
    await act(async () => {
      await current().mutateAsync(
        { name: "a" },
        { onSuccess: (data) => void log.push(`call ${data.ok}`) },
      );
    });
    expect(log).toEqual(["hook true a context", "settled null context", "call true"]);
    await waitFor(() => expect(reads).toBe(2));
    expect(current().isSuccess).toBe(true);
  });

  it("carries only Checkstack's fields", () => {
    const use = () => {
      const rename = usePluginClient(DemoApi).rename.useMutation();
      rename.mutate({ name: "a" });
      // @ts-expect-error the input is required
      rename.mutate();
      // @ts-expect-error a field of the query library only
      expect(rename.failureReason).toBeNull();
      // @ts-expect-error a field of the query library only
      expect(rename.submittedAt).toBe(0);
    };
    expect(use).toBeFunction();
  });
});
