import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { createAuthClient } from "better-auth/react";
import {
  ApiProvider,
  ApiRegistryBuilder,
  OrpcQueryProvider,
  rpcApiRef,
  type RpcApi,
} from "@checkstack/frontend-api";
import { AppQueryClient } from "@checkstack/frontend-api/host";
import { QueryClientProvider } from "@tanstack/react-query";
import { authApiRef, type AuthApi } from "../api";
import * as realAuthClient from "./auth-client";

/**
 * A server that is away must never look like "signed out". The real auth client
 * and the real query client run here; only the network is ours.
 */
const realAuthClientModule = { ...realAuthClient };
type Answer = () => Promise<Response>;
const network = { session: (async () => new Response("null")) as Answer, sessionCalls: 0 };
const rules = { answer: async (): Promise<unknown> => ({}), calls: 0 };

let client: ReturnType<typeof createAuthClient>;
mock.module("./auth-client", () => ({ getAuthClientLazy: () => client }));
afterAll(() => {
  mock.module("./auth-client", () => realAuthClientModule);
});

const { SessionProvider, useSessionContext } = await import("./SessionProvider");
const { useGatePrincipal } = await import("../hooks/useGatePrincipal");

const SESSION = {
  session: { id: "s", userId: "u", token: "t", expiresAt: "2099-01-01T00:00:00.000Z" },
  user: { id: "u", email: "a@b.c", name: "Ada" },
};
const json = (body: unknown, status = 200) =>
  Response.json(body, { status });
const down: Answer = () => Promise.reject(new TypeError("Failed to fetch"));

beforeEach(() => {
  network.sessionCalls = 0;
  rules.calls = 0;
  rules.answer = async () => ({ accessRules: ["*"], isInAnyTeam: false, managesAnyTeam: false });
  client = createAuthClient({
    baseURL: "http://localhost:3000",
    fetchOptions: {
      customFetchImpl: (async () => {
        network.sessionCalls += 1;
        return network.session();
      }) as unknown as typeof fetch,
    },
  });
});
afterEach(() => cleanup());

const NO_GRANTS = { read: [], operate: [], manage: [], create: [] };

function mount() {
  const seen: ReturnType<typeof useGatePrincipal>[] = [];
  function Probe() {
    const result = useGatePrincipal();
    seen.push(result);
    return (
      <>
        <p>{result.loading ? "loading" : result.principal.isAuthenticated ? "signed in" : "signed out"}</p>
        {result.failure && <button onClick={result.failure.retry}>retry</button>}
      </>
    );
  }
  const plugin = {
    getMyAccessRules: async () => {
      rules.calls += 1;
      return rules.answer();
    },
    myTeamGrantTypes: async () => NO_GRANTS,
  };
  const rpc = {
    client: { auth: plugin },
  } as unknown as RpcApi;
  const auth = { useSession: () => useSessionContext() } as unknown as AuthApi;
  const registry = new ApiRegistryBuilder()
    .register(rpcApiRef, rpc)
    .register(authApiRef, auth)
    .build();
  const queryClient = new AppQueryClient();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <ApiProvider registry={registry}>
        <OrpcQueryProvider>
          <SessionProvider>
            <Probe />
          </SessionProvider>
        </OrpcQueryProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
  return { view, seen, queryClient };
}

/** Nobody was ever told that they are signed out. */
const neverSignedOut = (seen: ReturnType<typeof useGatePrincipal>[]) =>
  seen.every((result) => result.loading || result.principal.isAuthenticated);

describe("the session while the server is away", () => {
  for (const [name, answer] of [
    ["no answer", down],
    ["a 500", async () => json({ message: "boom" }, 500)],
    ["a 503", async () => json({ message: "Service Unavailable" }, 503)],
  ] as const) {
    it(`${name}: stays loading with a failure, and signs in by itself when it is back`, async () => {
      network.session = answer;
      const { view, seen } = mount();
      await view.findByText("retry");
      expect(view.getByText("loading")).toBeTruthy();
      network.session = async () => json(SESSION);
      await waitFor(() => expect(view.getByText("signed in")).toBeTruthy(), { timeout: 5000 });
      expect(neverSignedOut(seen)).toBe(true);
    }, 10_000);
  }

  it("asks at once when the person says so", async () => {
    network.session = down;
    const { view, seen } = mount();
    const button = await view.findByText("retry");
    network.session = async () => json(SESSION);
    act(() => button.click());
    await waitFor(() => expect(view.getByText("signed in")).toBeTruthy(), { timeout: 900 });
    expect(neverSignedOut(seen)).toBe(true);
  });

  it("the access rules failing is not `no access` either", async () => {
    network.session = async () => json(SESSION);
    rules.answer = async () => {
      throw new TypeError("Failed to fetch");
    };
    const { view, seen } = mount();
    await view.findByText("retry", {}, { timeout: 5000 });
    expect(view.getByText("loading")).toBeTruthy();
    rules.answer = async () => ({ accessRules: ["*"], isInAnyTeam: false, managesAnyTeam: false });
    act(() => view.getByText("retry").click());
    await waitFor(() => expect(view.getByText("signed in")).toBeTruthy(), { timeout: 3000 });
    expect(neverSignedOut(seen)).toBe(true);
    expect(seen.at(-1)?.principal.accessRules).toEqual(["*"]);
  }, 10_000);
});

describe("a real answer", () => {
  it("a 401 and an empty session both sign out", async () => {
    for (const answer of [async () => json({ message: "Unauthorized" }, 401), async () => json(null)]) {
      network.session = answer;
      const { view } = mount();
      await view.findByText("signed out");
      cleanup();
    }
  });

  it("a refused read makes the app ask, and an ended session signs out", async () => {
    network.session = async () => json(SESSION);
    const { view, queryClient } = mount();
    await view.findByText("signed in");
    network.session = async () => json(null);
    const refused = Object.assign(new Error("Unauthorized"), { status: 401 });
    await act(async () => {
      await queryClient
        .fetchQuery({ queryKey: ["x"], queryFn: () => Promise.reject(refused) })
        .catch(() => {});
    });
    await waitFor(() => expect(view.getByText("signed out")).toBeTruthy(), { timeout: 3000 });
  });
});

describe("somebody else signed in from another tab", () => {
  it("drops everything read for the person before, access rules included", async () => {
    network.session = async () => json(SESSION);
    const { view, seen, queryClient } = mount();
    await view.findByText("signed in");
    await waitFor(() => expect(seen.at(-1)?.principal.accessRules).toEqual(["*"]));
    queryClient.setQueryData(["private-to-ada"], "secret");

    network.session = async () =>
      json({
        session: { ...SESSION.session, id: "s2", userId: "v" },
        user: { id: "v", email: "v@b.c", name: "Vic" },
      });
    rules.answer = async () => ({ accessRules: [], isInAnyTeam: false, managesAnyTeam: false });
    const refused = Object.assign(new Error("Unauthorized"), { status: 401 });
    await act(async () => {
      await queryClient
        .fetchQuery({ queryKey: ["x"], queryFn: () => Promise.reject(refused) })
        .catch(() => {});
    });
    await waitFor(() => expect(seen.at(-1)?.principal.accessRules).toEqual([]), { timeout: 3000 });
    expect(queryClient.getQueryData(["private-to-ada"])).toBeUndefined();
  }, 10_000);
});
