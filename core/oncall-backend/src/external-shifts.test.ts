import { describe, expect, test } from "bun:test";
import {
  EXTERNAL_WINDOW_BUCKET_MS,
  createExternalShiftsReader,
  externalShiftsKey,
} from "./external-shifts";
import type { CachedScope } from "@checkstack/cache-utils";

describe("externalShiftsKey", () => {
  const base = {
    scheduleId: "s1",
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };

  test("widens the window to the bucket grid so nearby reads share an entry", () => {
    const a = externalShiftsKey({
      ...base,
      from: new Date("2026-01-05T10:01:10Z"),
      to: new Date("2026-02-04T10:01:10Z"),
    });
    const b = externalShiftsKey({
      ...base,
      from: new Date("2026-01-05T10:03:59Z"),
      to: new Date("2026-02-04T10:03:59Z"),
    });
    expect(a.key).toBe(b.key);
    expect(a.from.getTime() % EXTERNAL_WINDOW_BUCKET_MS).toBe(0);
    expect(a.to.getTime() % EXTERNAL_WINDOW_BUCKET_MS).toBe(0);
    expect(a.from <= new Date("2026-01-05T10:01:10Z")).toBe(true);
    expect(a.to >= new Date("2026-02-04T10:01:10Z")).toBe(true);
  });

  test("editing the schedule changes the key", () => {
    const window = {
      from: new Date("2026-01-05T10:00:00Z"),
      to: new Date("2026-01-06T10:00:00Z"),
    };
    expect(externalShiftsKey({ ...base, ...window }).key).not.toBe(
      externalShiftsKey({
        ...base,
        updatedAt: new Date("2026-01-02T00:00:00Z"),
        ...window,
      }).key,
    );
  });
});

describe("createExternalShiftsReader", () => {
  /** A cache that JSON-roundtrips like the shared one, to prove plain-data storage. */
  const makeCache = () => {
    const store = new Map<string, string>();
    let loads = 0;
    const cache = {
      wrap: async <T>({
        key,
        loader,
      }: {
        key: string;
        loader: () => Promise<T>;
      }) => {
        const hit = store.get(key);
        if (hit !== undefined) return JSON.parse(hit) as T;
        loads += 1;
        const value = await loader();
        store.set(key, JSON.stringify(value));
        return JSON.parse(store.get(key)!) as T;
      },
    } as unknown as CachedScope;
    return { cache, loads: () => loads };
  };

  test("asks the provider once per bucket and restores dates and users", async () => {
    const { cache, loads } = makeCache();
    const read = createExternalShiftsReader({ cache });
    const schedule = {
      id: "s1",
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    } as never;
    const load = async ({ from, to }: { from: Date; to: Date }) => [
      {
        userRef: {
          externalId: "ext-1",
          name: "Alice",
          email: "a@x.test",
          checkstackUserId: null,
        },
        start: from,
        end: to,
      },
    ];
    const args = {
      schedule,
      from: new Date("2026-01-05T10:00:10Z"),
      to: new Date("2026-01-06T10:00:10Z"),
      load,
    };
    const first = await read(args);
    const second = await read({
      ...args,
      from: new Date("2026-01-05T10:00:50Z"),
    });
    expect(loads()).toBe(1);
    expect(first[0]!.start).toBeInstanceOf(Date);
    expect(first[0]!.userRef).toEqual({
      externalId: "ext-1",
      name: "Alice",
      email: "a@x.test",
      checkstackUserId: null,
    });
    expect(second).toHaveLength(1);
  });

  test("a failed provider read is not remembered: the next read asks again", async () => {
    const { cache, loads } = makeCache();
    const read = createExternalShiftsReader({ cache });
    const schedule = {
      id: "s1",
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    } as never;
    const args = {
      schedule,
      from: new Date("2026-01-05T10:00:10Z"),
      to: new Date("2026-01-06T10:00:10Z"),
    };
    await expect(
      read({
        ...args,
        load: async () => {
          throw new Error("GoAlert has not finished setting up this schedule");
        },
      }),
    ).rejects.toThrow(/not finished/);
    const recovered = await read({
      ...args,
      load: async ({ from, to }) => [
        {
          userRef: {
            externalId: "ext-1",
            name: "Alice",
            email: null,
            checkstackUserId: null,
          },
          start: from,
          end: to,
        },
      ],
    });
    expect(loads()).toBe(2);
    expect(recovered).toHaveLength(1);
  });
});

describe("external people mapping on read", () => {
  const memory = () => {
    const store = new Map<string, string>();
    return {
      wrap: async <T>({
        key,
        loader,
      }: {
        key: string;
        loader: () => Promise<T>;
      }) => {
        const hit = store.get(key);
        if (hit !== undefined) return JSON.parse(hit) as T;
        const value = await loader();
        store.set(key, JSON.stringify(value));
        return JSON.parse(store.get(key) as string) as T;
      },
    } as unknown as CachedScope;
  };
  const schedule = {
    id: "s1",
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  } as never;
  const person = (externalId: string, email: string | null) => ({
    externalId,
    name: externalId,
    email,
    checkstackUserId: null,
  });
  const load = async ({ from, to }: { from: Date; to: Date }) => [
    { userRef: person("g-alice", "alice@x.test"), start: from, end: to },
    { userRef: person("g-bob", "bob@x.test"), start: from, end: to },
  ];
  const args = {
    schedule,
    from: new Date("2026-01-05T10:00:00Z"),
    to: new Date("2026-01-06T10:00:00Z"),
    load,
  };

  test("mapped people carry their Checkstack user id, unmapped ones stay external", async () => {
    const read = createExternalShiftsReader({
      cache: memory(),
      mapUsers: async ({ refs }) => {
        expect(refs.map((r) => r.externalId).toSorted()).toEqual([
          "g-alice",
          "g-bob",
        ]);
        return new Map([
          ["g-alice", { userId: "u-alice", source: "email" as const }],
        ]);
      },
    });
    const shifts = await read(args);
    expect(
      shifts.find((s) => s.userRef.externalId === "g-alice")?.userRef
        .checkstackUserId,
    ).toBe("u-alice");
    expect(
      shifts.find((s) => s.userRef.externalId === "g-bob")?.userRef
        .checkstackUserId,
    ).toBeNull();
  });

  test("a mapping change applies to the next read of the SAME cached shifts", async () => {
    const cache = memory();
    let mapped = false;
    const read = createExternalShiftsReader({
      cache,
      mapUsers: async () =>
        mapped
          ? new Map([["g-bob", { userId: "u-bob", source: "manual" as const }]])
          : new Map(),
    });
    const before = await read(args);
    expect(before.every((s) => s.userRef.checkstackUserId === null)).toBe(true);
    mapped = true;
    const after = await read(args);
    expect(
      after.find((s) => s.userRef.externalId === "g-bob")?.userRef
        .checkstackUserId,
    ).toBe("u-bob");
  });
});
