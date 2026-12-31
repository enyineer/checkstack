import { mock } from "bun:test";
import type { Fetch } from "@checkstack/backend-api";

/**
 * Creates a mock Fetch instance suitable for unit testing.
 * It has the one member of the real service: `forPlugin`, for raw calls to another plugin on this instance.
 *
 * @returns A mock Fetch object
 *
 * @example
 * ```typescript
 * const mockFetch = createMockFetch();
 * const response = await mockFetch.forPlugin("catalog-backend").get("/entities");
 * ```
 */
export function createMockFetch(): Fetch {
  return {
    forPlugin: mock(() => ({
      fetch: mock(() => Promise.resolve({ ok: true, text: () => "" })),
      get: mock(() =>
        Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
      ),
      post: mock(() =>
        Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
      ),
      put: mock(() =>
        Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
      ),
      patch: mock(() =>
        Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
      ),
      delete: mock(() =>
        Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
      ),
    })),
  } as unknown as Fetch;
}
