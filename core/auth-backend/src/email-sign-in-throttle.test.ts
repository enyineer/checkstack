import { describe, expect, it, mock } from "bun:test";
import { APIError } from "better-auth/api";
import { loginThrottleKey } from "./login-throttle";
import {
  EMAIL_SIGN_IN_PATH,
  EMAIL_SIGN_IN_THROTTLED_MESSAGE,
  createEmailSignInThrottlePlugin,
  emailSignInThrottleKey,
  isFailedCredentialSignIn,
  recordEmailSignInOutcome,
  shouldRefuseEmailSignIn,
} from "./email-sign-in-throttle";

const silentLogger = { warn: () => {} };

describe("emailSignInThrottleKey", () => {
  it("normalizes the email so case/whitespace variants share a counter", () => {
    expect(emailSignInThrottleKey({ email: " Alice@Example.COM " })).toBe(
      emailSignInThrottleKey({ email: "alice@example.com" }),
    );
  });

  it("uses a namespace no LDAP (auth-*) strategy key can collide with", () => {
    // Strategy ids derive from kebab-case plugin ids, which never contain "@".
    expect(emailSignInThrottleKey({ email: "a@b.c" })).not.toBe(
      loginThrottleKey({ strategyId: "ldap", subject: "a@b.c" }),
    );
    expect(emailSignInThrottleKey({ email: "a@b.c" })).toStartWith(
      "login-throttle:@",
    );
  });
});

describe("isFailedCredentialSignIn", () => {
  it("counts a wrong email/password (401)", () => {
    expect(
      isFailedCredentialSignIn(
        new APIError("UNAUTHORIZED", { message: "Invalid email or password" }),
      ),
    ).toBe(true);
  });

  it("never counts a success, a validation error, or an unverified email", () => {
    expect(isFailedCredentialSignIn({ token: "t", user: { id: "u" } })).toBe(
      false,
    );
    expect(isFailedCredentialSignIn(undefined)).toBe(false);
    expect(isFailedCredentialSignIn(new APIError("BAD_REQUEST"))).toBe(false);
    expect(isFailedCredentialSignIn(new APIError("FORBIDDEN"))).toBe(false);
  });
});

describe("shouldRefuseEmailSignIn", () => {
  it("refuses once the email is over the failure cap", async () => {
    const isAllowed = mock(async () => false);
    expect(
      await shouldRefuseEmailSignIn({
        body: { email: "Victim@Example.com", password: "x" },
        isAllowed,
        logger: silentLogger,
      }),
    ).toBe(true);
    expect(isAllowed).toHaveBeenCalledWith(
      emailSignInThrottleKey({ email: "victim@example.com" }),
    );
  });

  it("lets an email under the cap through", async () => {
    expect(
      await shouldRefuseEmailSignIn({
        body: { email: "a@b.c", password: "x" },
        isAllowed: async () => true,
        logger: silentLogger,
      }),
    ).toBe(false);
  });

  it("does not throttle a body without an email (better-auth rejects it)", async () => {
    const isAllowed = mock(async () => false);
    expect(
      await shouldRefuseEmailSignIn({
        body: { password: "x" },
        isAllowed,
        logger: silentLogger,
      }),
    ).toBe(false);
    expect(isAllowed).not.toHaveBeenCalled();
  });

  it("fails open when the throttle store errors (IP limiter still applies)", async () => {
    const warn = mock(() => {});
    expect(
      await shouldRefuseEmailSignIn({
        body: { email: "a@b.c" },
        isAllowed: () => Promise.reject(new Error("db down")),
        logger: { warn },
      }),
    ).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("recordEmailSignInOutcome", () => {
  it("records a failed sign-in against the normalized email", async () => {
    const recordFailure = mock(async () => {});
    await recordEmailSignInOutcome({
      body: { email: "Bob@Example.com" },
      returned: new APIError("UNAUTHORIZED"),
      recordFailure,
      logger: silentLogger,
    });
    expect(recordFailure).toHaveBeenCalledWith(
      emailSignInThrottleKey({ email: "bob@example.com" }),
    );
  });

  it("never counts a successful sign-in", async () => {
    const recordFailure = mock(async () => {});
    await recordEmailSignInOutcome({
      body: { email: "bob@example.com" },
      returned: { redirect: false, token: "t", user: { id: "u" } },
      recordFailure,
      logger: silentLogger,
    });
    expect(recordFailure).not.toHaveBeenCalled();
  });

  it("swallows a store error so the sign-in response is unchanged", async () => {
    const warn = mock(() => {});
    await recordEmailSignInOutcome({
      body: { email: "bob@example.com" },
      returned: new APIError("UNAUTHORIZED"),
      recordFailure: () => Promise.reject(new Error("db down")),
      logger: { warn },
    });
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("createEmailSignInThrottlePlugin", () => {
  const plugin = createEmailSignInThrottlePlugin({
    isAllowed: async () => true,
    recordFailure: async () => {},
    logger: silentLogger,
  });

  it("hooks only the email/password sign-in endpoint", () => {
    const before = plugin.hooks?.before ?? [];
    const after = plugin.hooks?.after ?? [];
    expect(before).toHaveLength(1);
    expect(after).toHaveLength(1);
    const ctxFor = (path: string) =>
      ({ path }) as Parameters<(typeof before)[number]["matcher"]>[0];
    expect(before[0]!.matcher(ctxFor(EMAIL_SIGN_IN_PATH))).toBe(true);
    expect(after[0]!.matcher(ctxFor(EMAIL_SIGN_IN_PATH))).toBe(true);
    expect(before[0]!.matcher(ctxFor("/sign-up/email"))).toBe(false);
    expect(after[0]!.matcher(ctxFor("/sign-in/social"))).toBe(false);
  });

  it("uses a generic message that does not reveal whether the email exists", () => {
    expect(EMAIL_SIGN_IN_THROTTLED_MESSAGE.toLowerCase()).not.toContain(
      "exist",
    );
    expect(EMAIL_SIGN_IN_THROTTLED_MESSAGE.toLowerCase()).not.toContain(
      "account",
    );
  });
});
