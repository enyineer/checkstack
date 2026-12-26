import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it, jest } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { QueryObserver } from "@tanstack/react-query";
import { AppQueryClient } from "@checkstack/frontend-api/host";
import { porcelainTokens } from "@checkstack/ui/host";
import { bootShellCss } from "../boot/boot-shell";
import { ConnectionNotice } from "./ConnectionNotice";
import { PageLoadFailure } from "./PageLoadFailure";
import { startConnectionRecovery } from "./connection-recovery";

const flush = async () => {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};
const advance = async (ms: number) => {
  jest.advanceTimersByTime(ms);
  await flush();
};

let stops: (() => void)[] = [];
beforeEach(() => void jest.useFakeTimers());
afterEach(() => {
  for (const stop of stops) stop();
  stops = [];
  cleanup();
  jest.useRealTimers();
});

function setup({ error }: { error: Error }) {
  const queryClient = new AppQueryClient();
  const server = { up: false, probes: 0, reads: 0 };
  stops.push(
    startConnectionRecovery({
      queryClient,
      probe: async () => {
        server.probes += 1;
        return server.up;
      },
    }),
  );
  const observer = new QueryObserver(queryClient, {
    queryKey: ["systems"],
    retry: false,
    queryFn: async () => {
      server.reads += 1;
      if (!server.up) throw error;
      return "ok";
    },
  });
  stops.push(observer.subscribe(() => {}));
  return { server, observer };
}

describe("startConnectionRecovery", () => {
  it("asks with growing waits, and loads the failed reads once the server is back", async () => {
    const { server, observer } = setup({ error: new TypeError("Failed to fetch") });
    await flush();
    await advance(5000);
    expect(server.probes).toBe(1);
    await advance(10_000);
    expect(server.probes).toBe(2);
    await advance(15_000);
    expect(server.probes).toBe(2);
    expect(server.reads).toBe(1);
    server.up = true;
    await advance(5000);
    expect(observer.getCurrentResult().data).toBe("ok");
    expect(server.reads).toBe(2);
    await advance(300_000);
    expect(server.probes).toBe(3);
  });

  it("asks at once when the browser is online again", async () => {
    const { server, observer } = setup({ error: new TypeError("Failed to fetch") });
    await flush();
    server.up = true;
    globalThis.dispatchEvent(new Event("online"));
    await flush();
    expect(observer.getCurrentResult().data).toBe("ok");
  });

  it("leaves a fault of the server to `Try again`", async () => {
    const { server } = setup({ error: Object.assign(new Error("x"), { status: 500 }) });
    await flush();
    await advance(300_000);
    expect(server).toMatchObject({ probes: 0, reads: 1 });
  });
});

describe("PageLoadFailure", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => void (globalThis.fetch = realFetch));

  function open({ up }: { up: boolean }) {
    const server = { up, probes: 0, reloads: 0 };
    globalThis.fetch = Object.assign(
      async () => {
        server.probes += 1;
        if (!server.up) throw new TypeError("Failed to fetch");
        return new Response("{}");
      },
      { preconnect: realFetch.preconnect },
    );
    const view = render(
      <PageLoadFailure
        title="This page failed to load"
        description="Reloading usually fixes it."
        reload={() => (server.reloads += 1)}
      />,
    );
    return { server, view };
  }

  it("says that the server is away and loads the page again once it is back", async () => {
    const { server, view } = open({ up: false });
    await act(flush);
    expect(view.getByText("Checkstack cannot be reached. Trying again...")).toBeTruthy();
    await act(() => advance(60_000));
    // 2, 4, 8, 16, 30 seconds apart: not a stream of requests.
    expect(server.probes).toBeLessThan(8);
    expect(server.reloads).toBe(0);
    server.up = true;
    await act(() => advance(60_000));
    expect(server.reloads).toBe(1);
  });

  it("never reloads by itself while the server answers: the page itself is broken", async () => {
    const { server, view } = open({ up: true });
    await act(() => advance(120_000));
    expect(view.getByText("Reloading usually fixes it.")).toBeTruthy();
    expect(server.reloads).toBe(0);
    fireEvent.click(view.getByRole("button", { name: "Reload page" }));
    expect(server.reloads).toBe(1);
  });
});

describe("ConnectionNotice", () => {
  const error = new TypeError("Failed to fetch");

  it("is silent, then still loading, then says what is wrong with a way to try now", () => {
    let retries = 0;
    const view = render(<ConnectionNotice error={error} onRetry={() => (retries += 1)} />);
    expect(view.getByRole("status").textContent).toBe("");
    act(() => void jest.advanceTimersByTime(3000));
    expect(view.getByText("Still loading...")).toBeTruthy();
    act(() => void jest.advanceTimersByTime(2000));
    expect(view.getByText("Checkstack cannot be reached. Trying again...")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Try again now" }));
    expect(retries).toBe(1);
  });

  it("lies above the boot frame, which covers the whole screen", () => {
    const view = render(<ConnectionNotice error={error} />);
    const layer = Number(view.getByRole("status").style.zIndex);
    const css = bootShellCss({ tokens: porcelainTokens });
    expect(layer).toBeGreaterThan(Number(/\.boot-shell\{[^}]*z-index:(\d+)/.exec(css)?.[1]));
  });

  it("a slow start without a failure stays at still loading", () => {
    const view = render(<ConnectionNotice />);
    act(() => void jest.advanceTimersByTime(60_000));
    expect(view.getByText("Still loading...")).toBeTruthy();
    expect(view.queryByRole("button")).toBeNull();
  });

  it("does not name Checkstack or the reason on a public page", () => {
    const view = render(<ConnectionNotice publicPage error={error} onRetry={() => {}} />);
    act(() => void jest.advanceTimersByTime(5000));
    expect(view.getByText("This status page is not available right now. Trying again...")).toBeTruthy();
    expect(view.container.textContent).not.toMatch(/Checkstack|fetch/);
  });
});
