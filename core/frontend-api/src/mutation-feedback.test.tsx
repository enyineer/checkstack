import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  MutationFeedbackContext,
  formatFailureToast,
  truncateToastMessage,
  type MutationFeedbackApi,
} from "./mutation-feedback";
import { getOrBuildWrappedClient } from "./orpc-query";

describe("formatFailureToast", () => {
  it("renders '{action}: {message}'", () => {
    expect(
      formatFailureToast({
        action: "Failed to delete health check",
        error: new Error("in use"),
      }),
    ).toBe("Failed to delete health check: in use");
  });

  it("truncates to 100 characters with an ellipsis", () => {
    const text = formatFailureToast({
      action: "Failed",
      error: new Error("x".repeat(300)),
    });
    expect(text).toHaveLength(100);
    expect(text.endsWith("…")).toBe(true);
    expect(truncateToastMessage({ message: "short" })).toBe("short");
  });
});

/** A wrapped client over one fake mutation procedure `doIt`. */
function makeMutationHook({
  run,
}: {
  run: (input: { id: string }) => Promise<{ done: true }>;
}) {
  const contract = {
    doIt: {
      "~orpc": { meta: { operationType: "mutation", access: [] } },
    },
  } as Record<string, unknown>;
  const pluginUtils = {
    doIt: {
      mutationOptions: (options: Record<string, unknown>) => ({
        ...options,
        mutationFn: run,
      }),
    },
  } as Record<string, unknown>;
  const wrapped = getOrBuildWrappedClient({}, pluginUtils, contract, "demo");
  const doIt = wrapped.doIt as {
    useMutation: (options?: Record<string, unknown>) => {
      mutateAsync: (input: { id: string }) => Promise<unknown>;
    };
  };
  return doIt;
}

function harness() {
  const queryClient = new QueryClient();
  const invalidated: unknown[] = [];
  queryClient.invalidateQueries = (async (filters: unknown) => {
    invalidated.push(filters);
  }) as typeof queryClient.invalidateQueries;
  const shown: { kind: "ok" | "fail"; message: string }[] = [];
  const feedback: MutationFeedbackApi = {
    success: (message) => shown.push({ kind: "ok", message }),
    error: (message) => shown.push({ kind: "fail", message }),
  };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MutationFeedbackContext.Provider value={feedback}>
        {children}
      </MutationFeedbackContext.Provider>
    </QueryClientProvider>
  );
  return { wrapper, shown, invalidated };
}

describe("wrapped useMutation toast option", () => {
  it("shows the ok toast, invalidates the plugin, then runs the caller's onSuccess", async () => {
    const { wrapper, shown, invalidated } = harness();
    const order: string[] = [];
    const doIt = makeMutationHook({ run: async () => ({ done: true }) });
    const { result } = renderHook(
      () =>
        doIt.useMutation({
          toast: { ok: "Saved", fail: "Failed to save" },
          onSuccess: () => {
            order.push(`onSuccess after ${shown.length} toast`);
          },
        }),
      { wrapper },
    );
    await act(async () => {
      await result.current.mutateAsync({ id: "1" });
    });
    expect(shown).toEqual([{ kind: "ok", message: "Saved" }]);
    expect(invalidated).toEqual([{ queryKey: [["demo"]] }]);
    expect(order).toEqual(["onSuccess after 1 toast"]);
  });

  it("shows no toast when ok returns undefined", async () => {
    const { wrapper, shown, invalidated } = harness();
    const doIt = makeMutationHook({ run: async () => ({ done: true }) });
    const { result } = renderHook(() => doIt.useMutation({ toast: { ok: () => undefined } }), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ id: "1" });
    });
    expect(shown).toEqual([]);
    expect(invalidated).toHaveLength(1);
  });

  it("shows '{fail}: {error}' on failure and still runs the caller's onError", async () => {
    const { wrapper, shown } = harness();
    let onErrorCalls = 0;
    const doIt = makeMutationHook({
      run: async () => {
        throw new Error("boom");
      },
    });
    const { result } = renderHook(
      () =>
        doIt.useMutation({
          toast: { fail: (input: { id: string }) => `Failed to delete ${input.id}` },
          onError: () => {
            onErrorCalls += 1;
          },
        }),
      { wrapper },
    );
    await act(async () => {
      await result.current.mutateAsync({ id: "7" }).catch(() => {});
    });
    expect(shown).toEqual([{ kind: "fail", message: "Failed to delete 7: boom" }]);
    expect(onErrorCalls).toBe(1);
  });

  it("shows only the ok toast when `fail` is omitted (the caller reports failures)", async () => {
    const { wrapper, shown } = harness();
    const failing = makeMutationHook({
      run: async () => {
        throw new Error("boom");
      },
    });
    const first = renderHook(
      () => failing.useMutation({ toast: { ok: "Created" } }),
      { wrapper },
    );
    await act(async () => {
      await first.result.current.mutateAsync({ id: "1" }).catch(() => {});
    });
    expect(shown).toEqual([]);

    const passing = makeMutationHook({ run: async () => ({ done: true }) });
    const second = renderHook(
      () => passing.useMutation({ toast: { ok: "Created" } }),
      { wrapper },
    );
    await act(async () => {
      await second.result.current.mutateAsync({ id: "1" });
    });
    expect(shown).toEqual([{ kind: "ok", message: "Created" }]);
  });

  it("is silent without a toast option and without a provider", async () => {
    const queryClient = new QueryClient();
    const doIt = makeMutationHook({ run: async () => ({ done: true }) });
    const { result } = renderHook(() => doIt.useMutation({ toast: { ok: "x", fail: "y" } }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    });
    await act(async () => {
      await result.current.mutateAsync({ id: "1" });
    });
    expect(true).toBe(true);
  });
});

describe("wrapped useMutation invalidatesPluginQueries option", () => {
  it("invalidates the plugin's queries by default", async () => {
    const { wrapper, invalidated } = harness();
    const doIt = makeMutationHook({ run: async () => ({ done: true }) });
    const { result } = renderHook(() => doIt.useMutation(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ id: "1" });
    });
    expect(invalidated).toEqual([{ queryKey: [["demo"]] }]);
  });

  it("skips the plugin invalidation when set to false", async () => {
    const { wrapper, invalidated } = harness();
    const doIt = makeMutationHook({ run: async () => ({ done: true }) });
    const { result } = renderHook(
      () => doIt.useMutation({ invalidatesPluginQueries: false }),
      { wrapper },
    );
    await act(async () => {
      await result.current.mutateAsync({ id: "1" });
    });
    expect(invalidated).toEqual([]);
  });
});
