/**
 * Test-only helper for the contract (`*.it.test.ts`) suites: a `fetch` that
 * sends the vendor's hard-coded API origins to an in-process stub, keeping
 * path, query, headers and body untouched. Any outbound request to an origin
 * that is not mapped throws, so a test can never reach the real vendor by
 * accident.
 *
 * The test file installs it (`globalThis.fetch = redirect.fetch` in
 * `beforeAll`, restored in `afterAll`) and may re-point an origin through
 * `redirect.routes` (e.g. at a closed port to test an unreachable vendor).
 */
export function createVendorRedirect({
  routes,
  original = globalThis.fetch,
}: {
  routes: Record<string, string>;
  /** The real fetch the redirected request is sent with. */
  original?: typeof fetch;
}): {
  fetch: typeof fetch;
  /** Origin -> stub base URL; mutable. */
  routes: Record<string, string>;
  /** The vendor URLs the code under test asked for, before redirecting. */
  intended: string[];
} {
  const intended: string[] = [];
  const redirected = async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const origin = Object.keys(routes).find((candidate) => url.startsWith(candidate));
    if (origin === undefined) {
      throw new Error(`unexpected outbound request to ${url}`);
    }
    intended.push(url);
    return original(`${routes[origin]}${url.slice(origin.length)}`, init);
  };
  return { fetch: redirected as typeof fetch, routes, intended };
}
