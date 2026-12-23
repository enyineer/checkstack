import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import {
  RuntimeConfigProvider,
  resetRuntimeConfigRequestForTests,
  useRuntimeConfigContext,
} from "./runtime-config";

const realFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  globalThis.fetch = realFetch;
  resetRuntimeConfigRequestForTests();
});

function Probe() {
  const { config, isLoading, error, failure } = useRuntimeConfigContext();
  return (
    <>
      <p>{isLoading ? "loading" : config ? "ready" : "stopped"}</p>
      {error && <p>setup mistake</p>}
      {failure && <button onClick={failure.retry}>retry</button>}
    </>
  );
}

describe("RuntimeConfigProvider while the server is away", () => {
  for (const [name, down] of [
    ["no answer", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a 503", () => Promise.resolve(new Response("busy", { status: 503 }))],
  ] as const) {
    it(`${name}: keeps loading, never reports a setup mistake, and starts by itself`, async () => {
      resetRuntimeConfigRequestForTests();
      let up = false;
      globalThis.fetch = (async () =>
        up
          ? Response.json({ baseUrl: globalThis.location.origin })
          : down()) as unknown as typeof fetch;
      const view = render(
        <RuntimeConfigProvider>
          <Probe />
        </RuntimeConfigProvider>,
      );
      await view.findByText("retry");
      expect(view.getByText("loading")).toBeTruthy();
      expect(view.queryByText("setup mistake")).toBeNull();
      up = true;
      await waitFor(() => expect(view.getByText("ready")).toBeTruthy(), { timeout: 3000 });
      expect(view.queryByText("retry")).toBeNull();
    });
  }

  it("asks at once when the person says so", async () => {
    resetRuntimeConfigRequestForTests();
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      if (calls === 1) throw new TypeError("Failed to fetch");
      return Response.json({ baseUrl: globalThis.location.origin });
    }) as unknown as typeof fetch;
    const view = render(
      <RuntimeConfigProvider>
        <Probe />
      </RuntimeConfigProvider>,
    );
    const button = await view.findByText("retry");
    act(() => button.click());
    await waitFor(() => expect(view.getByText("ready")).toBeTruthy(), { timeout: 800 });
  });
});
