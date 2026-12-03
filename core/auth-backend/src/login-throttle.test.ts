import { describe, expect, it, mock } from "bun:test";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";
import {
  LOGIN_THROTTLE_MAX_FAILURES,
  isLoginAllowed,
  loginThrottleKey,
  recordLoginFailure,
} from "./login-throttle";

function selectDb({ count }: { count: number | undefined }) {
  const chain = {
    from: () => chain,
    where: () => chain,
    limit: () => Promise.resolve(count === undefined ? [] : [{ count }]),
  };
  return { select: mock(() => chain) } as unknown as SafeDatabase<
    typeof schema
  >;
}

function upsertDb({ count }: { count: number }) {
  return {
    insert: mock(() => ({
      values: () => ({
        onConflictDoUpdate: () => ({
          returning: () => Promise.resolve([{ count }]),
        }),
      }),
    })),
  } as unknown as SafeDatabase<typeof schema>;
}

describe("loginThrottleKey", () => {
  it("normalizes the subject so case/whitespace variants share a counter", () => {
    expect(loginThrottleKey({ strategyId: "ldap", subject: " Alice " })).toBe(
      loginThrottleKey({ strategyId: "ldap", subject: "alice" }),
    );
  });

  it("keeps strategies apart", () => {
    expect(loginThrottleKey({ strategyId: "ldap", subject: "a" })).not.toBe(
      loginThrottleKey({ strategyId: "other", subject: "a" }),
    );
  });
});

describe("isLoginAllowed", () => {
  it("allows a subject with no failures", async () => {
    expect(
      await isLoginAllowed({ db: selectDb({ count: undefined }), key: "k" }),
    ).toBe(true);
  });

  it("allows a subject below the generous cap", async () => {
    expect(
      await isLoginAllowed({
        db: selectDb({ count: LOGIN_THROTTLE_MAX_FAILURES - 1 }),
        key: "k",
      }),
    ).toBe(true);
  });

  it("blocks a subject at the cap", async () => {
    expect(
      await isLoginAllowed({
        db: selectDb({ count: LOGIN_THROTTLE_MAX_FAILURES }),
        key: "k",
      }),
    ).toBe(false);
  });
});

describe("recordLoginFailure", () => {
  it("reports still-allowed below the cap and blocked at the cap", async () => {
    expect(
      await recordLoginFailure({ db: upsertDb({ count: 1 }), key: "k" }),
    ).toBe(true);
    expect(
      await recordLoginFailure({
        db: upsertDb({ count: LOGIN_THROTTLE_MAX_FAILURES }),
        key: "k",
      }),
    ).toBe(false);
  });
});
