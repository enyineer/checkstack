import { describe, expect, test } from "bun:test";
import type { CachedScope } from "@checkstack/cache-utils";
import { createVerifiedEmailLoader } from "./verified-emails";

const passthroughCache = {
  wrap: async <T>({ loader }: { loader: () => Promise<T> }) => loader(),
} as unknown as CachedScope;

describe("verified email loader", () => {
  test("walks every page of identity facts and indexes verified emails only", async () => {
    const pages = [
      {
        users: [
          {
            id: "u1",
            name: "A",
            email: "A@x.test",
            emailVerified: true,
            emailIsPlaceholder: false,
          },
          {
            id: "u2",
            name: "B",
            email: "b@x.test",
            emailVerified: false,
            emailIsPlaceholder: false,
          },
        ],
        nextAfterId: "u2",
      },
      {
        users: [
          {
            id: "u3",
            name: "C",
            email: "c@x.test",
            emailVerified: true,
            emailIsPlaceholder: false,
          },
        ],
      },
    ];
    const afterIds: Array<string | undefined> = [];
    const load = createVerifiedEmailLoader({
      cache: passthroughCache,
      auth: {
        listUserIdentityFacts: async ({ afterId }: { afterId?: string }) => {
          afterIds.push(afterId);
          return afterId
            ? (pages[1] as (typeof pages)[1])
            : (pages[0] as (typeof pages)[0]);
        },
      } as never,
    });
    const index = await load();
    expect([...index.entries()].toSorted()).toEqual([
      ["a@x.test", "u1"],
      ["c@x.test", "u3"],
    ]);
    expect(afterIds).toEqual([undefined, "u2"]);
  });

  test("does not stop at 100k users: pages through all of them", async () => {
    const total = 250_000;
    const idOf = (n: number) => `u${String(n).padStart(7, "0")}`;
    let calls = 0;
    const load = createVerifiedEmailLoader({
      cache: passthroughCache,
      auth: {
        listUserIdentityFacts: async ({
          afterId,
          limit,
        }: {
          afterId?: string;
          limit: number;
        }) => {
          calls += 1;
          const start = afterId ? Number(afterId.slice(1)) + 1 : 0;
          const end = Math.min(start + limit, total);
          const users = [];
          for (let n = start; n < end; n += 1) {
            users.push({
              id: idOf(n),
              name: "N",
              email: `user${n}@x.test`,
              emailVerified: true,
              emailIsPlaceholder: false,
            });
          }
          return {
            users,
            ...(end < total ? { nextAfterId: idOf(end - 1) } : {}),
          };
        },
      } as never,
    });
    const index = await load();
    expect(index.size).toBe(total);
    expect(index.get(`user${total - 1}@x.test`)).toBe(idOf(total - 1));
    expect(calls).toBe(250);
  });

  test("a cursor that does not advance ends the walk", async () => {
    let calls = 0;
    const load = createVerifiedEmailLoader({
      cache: passthroughCache,
      auth: {
        listUserIdentityFacts: async () => {
          calls += 1;
          return { users: [], nextAfterId: "stuck" };
        },
      } as never,
    });
    await load();
    expect(calls).toBe(2);
  });
});
