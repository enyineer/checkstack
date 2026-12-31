import { afterEach, describe, expect, test } from "bun:test";
import type { RpcClient } from "@checkstack/backend-api";
import {
  createRpcClientAsUser,
  resolveUserPrincipal,
} from "./user-principal";
import { createMockRpcClient } from "@checkstack/test-utils-backend";

type AuthClient = Parameters<typeof resolveUserPrincipal>[0]["authClient"];

const errors: string[] = [];
const logger = { error: (message: string) => errors.push(message) };

function authClient(
  enrich: (args: { userId: string }) => Promise<unknown>,
): AuthClient {
  return { enrichUserPrincipal: enrich } as unknown as AuthClient;
}

describe("resolveUserPrincipal", () => {
  test("resolves to a USER principal with the user's live rules and teams", async () => {
    const user = await resolveUserPrincipal({
      userId: "ada",
      logger,
      authClient: authClient(async ({ userId }) => ({
        id: userId,
        name: "Ada",
        roles: ["responder"],
        accessRules: ["triage.issues.operate"],
        teamIds: ["team-1"],
      })),
    });
    expect(user).toEqual({
      type: "user",
      id: "ada",
      name: "Ada",
      roles: ["responder"],
      accessRules: ["triage.issues.operate"],
      teamIds: ["team-1"],
    });
    // Never a trusted service, which would bypass every access check.
    expect(user?.type).toBe("user");
  });

  test("a deleted user is unauthenticated", async () => {
    expect(
      await resolveUserPrincipal({
        userId: "gone",
        logger,
        authClient: authClient(async () => undefined),
      }),
    ).toBeUndefined();
  });

  test("fails closed when enrichment errors, and logs it", async () => {
    errors.length = 0;
    expect(
      await resolveUserPrincipal({
        userId: "ada",
        logger,
        authClient: authClient(async () => {
          throw new Error("auth backend down");
        }),
      }),
    ).toBeUndefined();
    expect(errors[0]).toContain("denying");
  });
});

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("createRpcClientAsUser", () => {
  test("every request carries a fresh Bearer token for exactly that user", async () => {
    let signed = 0;
    let baseUrl = "";
    let authHeaders: (() => Promise<Record<string, string>>) | undefined;
    const asUser = createRpcClientAsUser({
      apiBaseUrl: "http://internal:3000",
      sign: async (payload) => {
        signed += 1;
        return `tok-${signed}-${JSON.stringify(payload)}`;
      },
      createClient: (args) => {
        baseUrl = args.baseUrl;
        authHeaders = args.authHeaders;
        return createMockRpcClient();
      },
    });
    await asUser({ userId: "ada" });
    expect(baseUrl).toBe("http://internal:3000");
    expect(await authHeaders?.()).toEqual({
      Authorization: 'Bearer tok-1-{"userPrincipal":"ada"}',
    });
    expect(await authHeaders?.()).toEqual({
      Authorization: 'Bearer tok-2-{"userPrincipal":"ada"}',
    });
  });
});
