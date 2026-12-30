import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";

let reconnect: (() => void) | undefined;

void mock.module("@checkstack/signal-frontend", () => ({
  useSignalReconnected: (callback: () => void) => {
    reconnect = callback;
  },
  useSubscribeAllSignals: () => {},
}));

const { SignalAutoInvalidator } = await import("./SignalAutoInvalidator");
const { scopeReconnectStore } = await import("../shell/scope/reconnect-store");

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(cleanup);

describe("SignalAutoInvalidator after a reconnect", () => {
  it("refreshes every plugin's queries after a random delay", async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData([["incident", "getIncident"]], "open");
    const random = spyOn(Math, "random").mockReturnValue(0.02);
    render(
      <QueryClientProvider client={queryClient}>
        <SignalAutoInvalidator />
      </QueryClientProvider>,
    );
    const invalidated = () =>
      queryClient.getQueryCache().getAll()[0]?.state.isInvalidated;

    act(() => reconnect?.());
    // Recorded at once, so the page no longer counts as live.
    expect(scopeReconnectStore.reconnectedAt()).toBeInstanceOf(Date);
    expect(invalidated()).toBe(false);

    await act(() => wait(500));
    expect(invalidated()).toBe(true);
    random.mockRestore();
  });
});
