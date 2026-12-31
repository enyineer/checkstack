import { describe, expect, it } from "bun:test";
import {
  SESSION_PATH,
  SESSION_PREFETCH_GLOBAL,
  SESSION_PREFETCH_MAX_AGE_MS,
  buildSessionPrefetchScript,
  prefetchAwareFetch,
  takeSessionPrefetch,
} from "./session-prefetch";

const URL_ = `http://localhost:3000${SESSION_PATH}`;

describe("takeSessionPrefetch", () => {
  const park = (at: number, url = URL_) => ({
    [SESSION_PREFETCH_GLOBAL]: { url, at, promise: Promise.resolve(undefined) },
  });

  it("returns the parked prefetch once", () => {
    const target = park(1000);
    expect(takeSessionPrefetch({ url: URL_, now: 1500, target })).toBeDefined();
    expect(takeSessionPrefetch({ url: URL_, now: 1500, target })).toBeUndefined();
  });
  it("ignores an expired or foreign-url prefetch", () => {
    expect(
      takeSessionPrefetch({
        url: URL_,
        now: 1000 + SESSION_PREFETCH_MAX_AGE_MS + 1,
        target: park(1000),
      }),
    ).toBeUndefined();
    expect(
      takeSessionPrefetch({ url: URL_, now: 1000, target: park(1000, "http://x/y") }),
    ).toBeUndefined();
  });
});

describe("prefetchAwareFetch without an answer", () => {
  const silent = ((_input: unknown, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    })) as unknown as typeof fetch;

  it("gives a silent session request up, so the caller can ask again", async () => {
    const f = prefetchAwareFetch({ baseFetch: silent, take: () => undefined, timeoutMs: 10 });
    await expect(f(URL_)).rejects.toMatchObject({ name: "TimeoutError" });
  });

  it("gives a silent prefetch up as well", async () => {
    const f = prefetchAwareFetch({
      baseFetch: silent,
      take: () => ({ url: URL_, at: 0, promise: new Promise(() => {}) }),
      timeoutMs: 10,
    });
    await expect(f(URL_)).rejects.toMatchObject({ name: "TimeoutError" });
  });
});

describe("prefetchAwareFetch", () => {
  const network = () => {
    const calls: string[] = [];
    const baseFetch = (async (input: Parameters<typeof fetch>[0]) => {
      calls.push(String(input));
      return new Response("net");
    }) as typeof fetch;
    return { calls, baseFetch };
  };

  it("answers the first session GET from the prefetch: ONE request total", async () => {
    const { calls, baseFetch } = network();
    const pre = new Response("prefetched");
    const f = prefetchAwareFetch({
      baseFetch,
      take: () => ({ url: URL_, at: 0, promise: Promise.resolve(pre) }),
    });
    expect(await (await f(URL_)).text()).toBe("prefetched");
    expect(calls).toEqual([]);
  });

  it("falls back to the network when the prefetch failed or is absent", async () => {
    const { calls, baseFetch } = network();
    const failed = prefetchAwareFetch({
      baseFetch,
      take: () => ({ url: URL_, at: 0, promise: Promise.resolve(undefined) }),
    });
    expect(await (await failed(URL_)).text()).toBe("net");
    const absent = prefetchAwareFetch({ baseFetch, take: () => undefined });
    await absent(URL_);
    expect(calls).toHaveLength(2);
  });

  it("never intercepts other endpoints or non-GET calls", async () => {
    const { calls, baseFetch } = network();
    const f = prefetchAwareFetch({
      baseFetch,
      take: () => {
        throw new Error("must not be consulted");
      },
    });
    await f("http://localhost:3000/api/auth/sign-in/email", { method: "POST" });
    await f(URL_, { method: "POST" });
    expect(calls).toHaveLength(2);
  });
});

describe("buildSessionPrefetchScript", () => {
  const run = ({
    bootstrap,
    pathname = "/",
    origin = "http://localhost:3000",
  }: {
    bootstrap: unknown;
    pathname?: string;
    origin?: string;
  }) => {
    const fetched: string[] = [];
    const win: Record<string, unknown> = { __CHECKSTACK_BOOTSTRAP__: bootstrap };
    const location = {
      pathname,
      href: `${origin}${pathname}`,
      origin,
    };
    new Function("window", "location", "fetch", "Date", "URL", buildSessionPrefetchScript())(
      win,
      location,
      (url: string) => {
        fetched.push(url);
        return Promise.resolve(new Response("{}"));
      },
      Date,
      URL,
    );
    return { fetched, parked: win[SESSION_PREFETCH_GLOBAL] };
  };

  it("fetches the session once on the admin origin", () => {
    const { fetched, parked } = run({
      bootstrap: { config: { baseUrl: "http://localhost:3000/" } },
    });
    expect(fetched).toEqual([URL_]);
    expect(parked).toBeDefined();
  });
  it("does nothing on a public host or public path prefix", () => {
    expect(
      run({ bootstrap: { config: { baseUrl: "http://localhost:3000", publicHost: { kind: "x" } } } })
        .fetched,
    ).toEqual([]);
    expect(
      run({
        bootstrap: { config: { baseUrl: "http://localhost:3000", publicPathPrefixes: ["/statuspage/view"] } },
        pathname: "/statuspage/view/acme",
      }).fetched,
    ).toEqual([]);
  });
  it("does nothing without a bootstrap blob or on a cross-origin base", () => {
    expect(run({ bootstrap: undefined }).fetched).toEqual([]);
    expect(
      run({ bootstrap: { config: { baseUrl: "https://api.other.com" } } }).fetched,
    ).toEqual([]);
  });
});
