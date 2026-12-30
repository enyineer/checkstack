import { beforeAll, beforeEach, expect, it, mock } from "bun:test";
import { AuthApi, readSignInMessage } from "@checkstack/auth-common";
import { coreServices } from "@checkstack/backend-api";
import {
  createTestPlugin,
  mockApi,
  provideService,
} from "@checkstack/test-utils-backend";

/**
 * Who an LDAP sign-in is, through the real `/ldap/login` handler with a
 * directory held in memory (`login.it.test.ts` runs it against OpenLDAP).
 */
type Entry = Record<string, unknown> & { dn: string };
const directory = {
  entries: [] as Entry[],
  passwords: {} as Record<string, string>,
  searches: [] as Array<Record<string, unknown>>,
  failSearchWith: undefined as Error | undefined,
  failBindWith: undefined as Error | undefined,
};

const realLdapts = await import("ldapts");
const { SizeLimitExceededError } = realLdapts;
class Client {
  async bind(dn: string, password: string) {
    if (directory.failBindWith) throw directory.failBindWith;
    if (directory.passwords[dn] !== password) throw new realLdapts.InvalidCredentialsError();
  }
  async search(_base: string, options: Record<string, unknown>) {
    directory.searches.push(options);
    if (directory.failSearchWith) throw directory.failSearchWith;
    return { searchEntries: directory.entries, searchReferences: [] };
  }
  async unbind() {}
}
await mock.module("ldapts", () => ({ ...realLdapts, Client }));
const { default: ldapPlugin } = await import("./index");

const upserts: Array<Record<string, unknown>> = [];
let taken = 0;
let config: Record<string, unknown> = {};
let handler: (req: Request) => Promise<Response>;

beforeAll(async () => {
  process.env.BASE_URL = "http://localhost:3000";
  const plugin = createTestPlugin({
    plugin: ldapPlugin,
    apis: [
      mockApi(AuthApi, {
        getOwnStrategyConfig: async () => ({ config, enabled: true }),
        reserveLoginAttempt: async () => {
          taken += 1;
          return { allowed: taken <= 1 };
        },
        releaseLoginAttempt: async () => {
          taken -= 1;
        },
        upsertExternalUser: async (input: Record<string, unknown>) => {
          upserts.push(input);
          return { outcome: "signed-in", userId: "user-1", created: false };
        },
        createSession: async () => ({ sessionId: "s1", setCookies: ["session=abc"] }),
      } as never),
    ],
    services: [
      provideService(coreServices.rpc, {
        registerRouter: () => {},
        registerHttpHandler: (args: { handler: typeof handler }) => {
          handler = args.handler;
        },
        registerWellKnownHandler: () => {},
      } as never),
    ],
    unprovidedServices: "record",
  });
  await plugin.init();
});

const jdoe: Entry = { dn: "uid=jdoe,ou=people", uid: "jdoe", mail: "jdoe@corp.test", cn: "J Doe" };

beforeEach(() => {
  upserts.length = 0;
  taken = 0;
  config = { url: "ldap://directory.test", baseDN: "ou=people" };
  directory.entries = [jdoe];
  directory.passwords = { [jdoe.dn]: "right" };
  directory.searches = [];
  directory.failSearchWith = undefined;
  directory.failBindWith = undefined;
});

const login = (username: string, password = "right") =>
  handler(
    new Request("http://localhost/api/auth-ldap/ldap/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  );
const refusalOf = (response: Response) =>
  readSignInMessage({
    cookies: response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "),
    secure: false,
  });

it("is the same person however the name was typed", async () => {
  for (const typed of ["jdoe", "JDoe", "jdoe ", "jdoe@corp.test"]) {
    expect((await login(typed)).status).toBe(200);
  }
  expect(upserts.map((call) => call.accountId)).toEqual(["jdoe", "jdoe", "jdoe", "jdoe"]);
  // An account an earlier version stored under the typed name is still found.
  expect(upserts[3]?.previousAccountIds).toEqual(["jdoe", "jdoe@corp.test"]);
});

it("reads the configured username attribute, whatever its spelling in the directory", async () => {
  config.usernameAttribute = "samaccountname";
  directory.entries = [{ ...jdoe, sAMAccountName: "JDOE1" }];
  await login("jdoe");
  expect(upserts[0]).toMatchObject({ accountId: "jdoe1", previousAccountIds: ["jdoe1", "jdoe"] });
});

it("falls back to the typed name when the entry has no username attribute", async () => {
  config.usernameAttribute = "employeeNumber";
  await login("JDoe");
  expect(upserts[0]?.accountId).toBe("jdoe");
});

it("leaves it to the account lookup whether somebody without an account may enter", async () => {
  config.autoCreateUsers = false;
  directory.entries = [{ ...jdoe, mail: "changed@corp.test" }];
  expect((await login("jdoe")).status).toBe(200);
  expect(upserts[0]).toMatchObject({ createIfMissing: false, email: "changed@corp.test" });
});

it("signs nobody in when the filter matches several entries", async () => {
  directory.entries = [jdoe, { ...jdoe, dn: "uid=jdoe,ou=contractors" }];
  const response = await login("jdoe");
  expect(refusalOf(response)).toContain("LDAP authentication failed");
  expect(upserts).toEqual([]);
  expect(directory.searches[0]?.sizeLimit).toBe(2);
});

it("signs nobody in when the directory only reports too many matches", async () => {
  directory.failSearchWith = new SizeLimitExceededError();
  expect(refusalOf(await login("jdoe"))).toContain("LDAP authentication failed");
  expect(upserts).toEqual([]);
});

it("takes the attempt before the password is checked and keeps it only when that was wrong", async () => {
  await login("jdoe");
  expect(taken).toBe(0);
  directory.failSearchWith = new Error("directory down");
  await login("jdoe");
  expect(taken).toBe(0);
  directory.failSearchWith = undefined;
  const [first, second] = await Promise.all([login("jdoe", "wrong"), login("jdoe", "wrong")]);
  expect([first, second].map((r) => refusalOf(r)).toSorted()).toEqual([
    "Too many failed sign-in attempts. Please wait a few minutes and try again.",
    "Username or password is not right.",
  ]);
});

it("does not take a lost connection for a wrong password, nor count it", async () => {
  directory.failBindWith = new Error("Connection timeout");
  const response = await login("jdoe");
  expect(refusalOf(response)).toContain("LDAP authentication failed");
  expect(taken).toBe(0);
});

it("signs nobody in for a page of another website", async () => {
  const post = (headers: Record<string, string>) =>
    handler(
      new Request("http://localhost:3000/api/auth-ldap/ldap/login", {
        method: "POST",
        headers,
        body: JSON.stringify({ username: "jdoe", password: "right" }),
      }),
    );
  const foreign: Array<Record<string, string>> = [
    { "content-type": "text/plain", origin: "https://other.example.net" },
    { "content-type": "application/json", origin: "null" },
    { "content-type": "text/plain", "sec-fetch-site": "cross-site" },
  ];
  for (const headers of foreign) {
    const response = await post(headers);
    expect(refusalOf(response)).toContain("Sign in on the Checkstack login page");
    expect(response.headers.getSetCookie().join()).not.toContain("session=");
  }
  expect(directory.searches).toEqual([]);

  const own = await post({
    "content-type": "application/json",
    origin: "http://localhost:3000",
    "sec-fetch-site": "same-origin",
  });
  expect(own.headers.getSetCookie()).toEqual(["session=abc"]);
});
