import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it, jest, mock } from "bun:test";
import { HEALTH_CHECK_RUN_COMPLETED } from "@checkstack/healthcheck-common";
import { SignalProvider } from "@checkstack/signal-frontend";
import { act, cleanup, render } from "@checkstack/test-utils-frontend";
import { useRollingRange } from "./useRollingRange";

class FakeSocket extends EventTarget {
  static last: FakeSocket | undefined;
  readyState = 1;
  constructor(readonly url: string) {
    super();
    FakeSocket.last = this;
  }
  close() {}
}

const originalWebSocket = globalThis.WebSocket;
beforeEach(() => {
  jest.useFakeTimers();
  globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
});
afterEach(() => {
  cleanup();
  jest.useRealTimers();
  globalThis.WebSocket = originalWebSocket;
});

const run = (systemId: string) => ({
  systemId,
  systemName: "Orders",
  configurationId: "check-1",
  configurationName: "Ping",
  status: "healthy" as const,
});

function start({ enabled = true }: { enabled?: boolean } = {}) {
  const onAdvance = mock((_now: Date) => {});
  function Chart() {
    useRollingRange({ systemId: "sys-1", enabled, onAdvance });
    return null;
  }
  const view = render(
    <SignalProvider backendUrl="http://localhost:3000">
      <Chart />
    </SignalProvider>,
  );
  act(() => jest.advanceTimersByTime(100));
  const send = (payload?: unknown, signalId = HEALTH_CHECK_RUN_COMPLETED.id) =>
    act(() => {
      FakeSocket.last!.dispatchEvent(
        new MessageEvent("message", {
          data: JSON.stringify({
            type: "signal",
            signalId,
            pluginId: "healthcheck",
            payload,
            timestamp: new Date().toISOString(),
          }),
        }),
      );
    });
  const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms));
  return { onAdvance, send, wait, unmount: view.unmount };
}

describe("useRollingRange", () => {
  it("moves at once for a run of the system, and not for another one", () => {
    const { onAdvance, send, wait } = start();
    send(run("sys-2"));
    wait(5000);
    expect(onAdvance).not.toHaveBeenCalled();
    send(run("sys-1"));
    expect(onAdvance).toHaveBeenCalledTimes(1);
  });

  it("moves for a visitor who gets no payload, once for a burst", () => {
    const { onAdvance, send, wait } = start();
    send();
    send();
    expect(onAdvance).not.toHaveBeenCalled();
    wait(2000);
    expect(onAdvance).toHaveBeenCalledTimes(1);
    send();
    wait(2000);
    expect(onAdvance).toHaveBeenCalledTimes(2);
  });

  it("stays for another signal, a fixed range and a closed chart", () => {
    const open = start();
    open.send(undefined, "healthcheck.other");
    open.send();
    open.unmount();
    open.wait(5000);
    expect(open.onAdvance).not.toHaveBeenCalled();

    const fixed = start({ enabled: false });
    fixed.send(run("sys-1"));
    fixed.send();
    fixed.wait(5000);
    expect(fixed.onAdvance).not.toHaveBeenCalled();
  });
});
