import { beforeAll, beforeEach, expect, it } from "bun:test";
import { Client } from "ldapts";
import { coreServices } from "@checkstack/backend-api";
import { AuthApi, readSignInMessage, SIGN_IN_MESSAGE_CODE } from "@checkstack/auth-common";
import {
  createTestPlugin,
  describeItService,
  itServices,
  mockApi,
  provideService,
} from "@checkstack/test-utils-backend";
import ldapPlugin from "./index";

const ldap = itServices.ldap;

type Handler = (req: Request) => Promise<Response>;

interface UpsertCall {
  email: string;
  name: string;
  accountId: string;
  syncRoles?: string[] | undefined;
  managedRoleIds?: string[] | undefined;
  emailIsPlaceholder?: boolean | undefined;
  createIfMissing?: boolean | undefined;
}

/** Everything the strategy hands to the (fake) auth plugin during one test. */
const state = {
  config: {} as Record<string, unknown>,
  enabled: true,
  upserts: [] as UpsertCall[],
  failures: [] as string[],
};
let handler: Handler;

const baseConfig = {
  url: ldap.url,
  bindDN: ldap.adminDn,
  bindPassword: ldap.adminPassword,
  baseDN: ldap.usersDn,
  searchFilter: "(uid={0})",
  attributeMapping: { email: "mail", name: "cn", firstName: "givenName", lastName: "sn" },
};

async function login({ username, password }: { username: string; password: string }) {
  return handler(
    new Request("http://localhost/api/auth-ldap/ldap/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password }),
    }),
  );
}

function errorOf(response: Response): string {
  expect(response.status).toBe(302);
  const location = new URL(response.headers.get("location") ?? "");
  expect(location.searchParams.get("error")).toBe(SIGN_IN_MESSAGE_CODE);
  const [cookie = ""] = response.headers.getSetCookie();
  return readSignInMessage({ cookies: cookie.split(";")[0] ?? "", secure: false }) ?? "";
}

describeItService("ldap", "LDAP sign-in against OpenLDAP (real plugin handler)", () => {
  beforeAll(async () => {
    process.env.BASE_URL = "http://localhost:3000";
    const plugin = createTestPlugin({
      plugin: ldapPlugin,
      apis: [
        mockApi(AuthApi, {
          getOwnStrategyConfig: async () => ({ config: state.config, enabled: state.enabled }),
          // An attempt is taken first and given back unless the password was wrong.
          reserveLoginAttempt: async ({ subject }: { subject: string }) => {
            state.failures.push(subject);
            return { allowed: true };
          },
          releaseLoginAttempt: async ({ subject }: { subject: string }) => {
            state.failures.splice(state.failures.indexOf(subject), 1);
          },
          upsertExternalUser: async (input: never) => {
            state.upserts.push(input as UpsertCall);
            return { outcome: "signed-in", userId: "user-1", created: true } as never;
          },
          createSession: async () => ({ sessionId: "s1", setCookies: ["session=abc; Path=/"] }),
        } as never),
      ],
      services: [
        provideService(coreServices.rpc, {
          implement: (() => {
            throw new Error("not used");
          }) as never,
          registerRouter: () => {},
          registerHttpHandler: ({ handler: h, path }: { handler: Handler; path?: string }) => {
            if (path === "/ldap/login") handler = h;
          },
          registerWellKnownHandler: () => {},
        } as never),
      ],
      extensionPoints: [],
      unprovidedServices: "record",
    });
    await plugin.init();
    expect(handler).toBeDefined();
  });

  beforeEach(() => {
    state.config = { ...baseConfig };
    state.enabled = true;
    state.upserts = [];
    state.failures = [];
  });

  it("signs alice in with her password and maps mail and cn into the user", async () => {
    const response = await login({ username: "alice", password: ldap.users.alice.password });
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("session=abc");
    const body = (await response.json()) as { success: boolean; user: { email: string; name: string } };
    expect(body.success).toBe(true);
    expect(body.user.email).toBe(ldap.users.alice.mail);
    expect(body.user.name).toBe(ldap.users.alice.cn);
    expect(state.upserts).toHaveLength(1);
    expect(state.upserts[0]).toMatchObject({
      email: ldap.users.alice.mail,
      name: ldap.users.alice.cn,
      accountId: "alice",
      emailIsPlaceholder: false,
    });
  });

  it("falls back to firstName + lastName when the name attribute is absent", async () => {
    state.config = {
      ...baseConfig,
      attributeMapping: { email: "mail", name: "displayName", firstName: "givenName", lastName: "sn" },
    };
    const response = await login({ username: "bob", password: ldap.users.bob.password });
    expect(response.status).toBe(200);
    expect(state.upserts[0]?.name).toBe("Bob Operator");
  });

  it("uses a placeholder email, flagged as such, when the mail attribute is absent", async () => {
    state.config = {
      ...baseConfig,
      attributeMapping: { email: "noSuchAttribute", name: "cn" },
    };
    const response = await login({ username: "bob", password: ldap.users.bob.password });
    expect(response.status).toBe(200);
    expect(state.upserts[0]?.emailIsPlaceholder).toBe(true);
    expect(state.upserts[0]?.email.startsWith("bob@")).toBe(true);
  });

  it("rejects bob with a wrong password and counts the failure", async () => {
    const response = await login({ username: "bob", password: "not-bob-password" });
    expect(errorOf(response)).toContain("Username or password is not right.");
    expect(state.failures).toEqual(["bob"]);
    expect(state.upserts).toHaveLength(0);
  });

  it("rejects an unknown user with the same message as a wrong password", async () => {
    const response = await login({ username: "mallory", password: "whatever" });
    expect(errorOf(response)).toContain("Username or password is not right.");
    expect(state.failures).toEqual(["mallory"]);
    expect(state.upserts).toHaveLength(0);
  });

  it("does not let a wildcard username match a user (filter injection is escaped)", async () => {
    const response = await login({ username: "*", password: ldap.users.alice.password });
    expect(errorOf(response)).toContain("Username or password is not right.");
    expect(state.upserts).toHaveLength(0);
  });

  it("refuses to sign anyone in while the strategy is disabled", async () => {
    state.enabled = false;
    const response = await login({ username: "alice", password: ldap.users.alice.password });
    expect(errorOf(response)).toContain("turned off");
    expect(state.upserts).toHaveLength(0);
  });

  it("reports an operational failure (not a credential failure) when the directory is unreachable", async () => {
    state.config = { ...baseConfig, url: "ldap://127.0.0.1:9", timeout: 1500 };
    const response = await login({ username: "alice", password: ldap.users.alice.password });
    expect(errorOf(response)).toContain("LDAP authentication failed");
    expect(state.failures).toEqual([]);
  });

  it("asks for no new account when autoCreateUsers is off", async () => {
    state.config = { ...baseConfig, autoCreateUsers: false };
    await login({ username: "alice", password: ldap.users.alice.password });
    expect(state.upserts[0]?.createIfMissing).toBe(false);
  });

  it("recognizes alice however she writes her name", async () => {
    await login({ username: "ALICE", password: ldap.users.alice.password });
    expect(state.upserts[0]?.accountId).toBe("alice");
  });

  it("refuses a filter that matches several people", async () => {
    state.config = { ...baseConfig, searchFilter: "(|(uid={0})(uid=*))" };
    const response = await login({ username: "alice", password: ldap.users.alice.password });
    expect(errorOf(response)).toContain("LDAP authentication failed");
    expect(state.upserts).toHaveLength(0);
    expect(state.failures).toEqual([]);
  });

  const groupMapping = {
    enabled: true,
    memberOfAttribute: "memberOf",
    mappings: [
      { directoryGroup: ldap.groups.admins.dn, checkstackRole: "admin-role" },
      { directoryGroup: ldap.groups.operators.dn, checkstackRole: "operator-role" },
    ],
    defaultRole: "viewer-role",
  };

  it("maps the directory's real memberOf values: alice (admins + operators) gets both roles plus the default", async () => {
    state.config = { ...baseConfig, groupMapping };
    expect((await login({ username: "alice", password: ldap.users.alice.password })).status).toBe(200);
    expect(state.upserts[0]?.syncRoles?.toSorted()).toEqual(["admin-role", "operator-role", "viewer-role"]);
    expect(state.upserts[0]?.managedRoleIds?.toSorted()).toEqual(["admin-role", "operator-role", "viewer-role"]);
  });

  it("bob (operators only) gets the operator role and never the admin role", async () => {
    state.config = { ...baseConfig, groupMapping };
    expect((await login({ username: "bob", password: ldap.users.bob.password })).status).toBe(200);
    expect(state.upserts[0]?.syncRoles?.toSorted()).toEqual(["operator-role", "viewer-role"]);
    expect(state.upserts[0]?.syncRoles).not.toContain("admin-role");
  });

  it("ignores directory groups that have no mapping", async () => {
    state.config = {
      ...baseConfig,
      groupMapping: { ...groupMapping, mappings: [{ directoryGroup: ldap.groups.operators.dn, checkstackRole: "operator-role" }] },
    };
    await login({ username: "alice", password: ldap.users.alice.password });
    // alice is also in admins, which is unmapped: only operators and the default apply.
    expect(state.upserts[0]?.syncRoles?.toSorted()).toEqual(["operator-role", "viewer-role"]);
  });

  it("matches group DNs case-insensitively", async () => {
    state.config = {
      ...baseConfig,
      groupMapping: {
        ...groupMapping,
        mappings: [{ directoryGroup: ldap.groups.admins.dn.toUpperCase(), checkstackRole: "admin-role" }],
      },
    };
    await login({ username: "alice", password: ldap.users.alice.password });
    expect(state.upserts[0]?.syncRoles).toContain("admin-role");
  });

  it("a user with no groups gets only the default role", async () => {
    const dn = `uid=nogroups,${ldap.usersDn}`;
    const password = "nogroups-password";
    const admin = new Client({ url: ldap.url });
    await admin.bind(ldap.adminDn, ldap.adminPassword);
    try {
      await admin.add(dn, {
        objectClass: ["inetOrgPerson", "organizationalPerson", "person"],
        uid: "nogroups",
        cn: "No Groups",
        sn: "Groups",
        mail: "nogroups@checkstack.test",
        userPassword: password,
      });
      state.config = { ...baseConfig, groupMapping };
      expect((await login({ username: "nogroups", password })).status).toBe(200);
      expect(state.upserts[0]?.syncRoles).toEqual(["viewer-role"]);
      expect(state.upserts[0]?.managedRoleIds?.toSorted()).toEqual(["admin-role", "operator-role", "viewer-role"]);
    } finally {
      await admin.del(dn).catch(() => {});
      await admin.unbind();
    }
  });

  it("assigns only the default role when the configured attribute is not in the directory", async () => {
    state.config = { ...baseConfig, groupMapping: { ...groupMapping, memberOfAttribute: "noSuchAttribute" } };
    await login({ username: "alice", password: ldap.users.alice.password });
    expect(state.upserts[0]?.syncRoles).toEqual(["viewer-role"]);
  });

  it("never touches roles when group mapping is disabled", async () => {
    state.config = { ...baseConfig, groupMapping: { ...groupMapping, enabled: false } };
    await login({ username: "alice", password: ldap.users.alice.password });
    expect(state.upserts[0]?.syncRoles).toBeUndefined();
  });
});
