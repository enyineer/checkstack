import { afterAll, beforeAll, expect, it } from "bun:test";
import { AuthApi, readSignInMessage, SIGN_IN_MESSAGE_CODE } from "@checkstack/auth-common";
import { coreServices } from "@checkstack/backend-api";
import { createTestPlugin, mockApi, provideService } from "@checkstack/test-utils-backend";
import samlPlugin from "./index";

/** What the browser gets while SAML is switched off, from the real handlers. */
type Handler = (req: Request) => Promise<Response>;
const handlers = new Map<string, Handler>();
const previous = process.env.BASE_URL;

beforeAll(async () => {
  process.env.BASE_URL = "http://localhost:3000";
  const plugin = createTestPlugin({
    plugin: samlPlugin,
    apis: [
      mockApi(AuthApi, {
        getOwnStrategyConfig: async () => ({
          // As the core answers for a method nobody has set up.
          config: {},
          enabled: false,
        }),
      } as never),
    ],
    services: [
      provideService(coreServices.rpc, {
        registerRouter: () => {},
        registerHttpHandler: ({ handler, path }: { handler: Handler; path?: string }) => {
          if (path) handlers.set(path, handler);
        },
        registerWellKnownHandler: () => {},
      } as never),
      provideService(coreServices.cacheManager, {
        getProvider: () => ({ get: async () => undefined, set: async () => {} }),
      } as never),
    ],
    unprovidedServices: "record",
  });
  await plugin.init();
});
afterAll(() => {
  if (previous === undefined) delete process.env.BASE_URL;
  else process.env.BASE_URL = previous;
});

it("registers every path with its slash", () => {
  expect([...handlers.keys()].toSorted()).toEqual(["/saml/acs", "/saml/login", "/saml/metadata"]);
});

for (const path of ["/saml/login", "/saml/acs"]) {
  it(`${path} sends the message in the cookie, not in the address`, async () => {
    const response = await handlers.get(path)!(
      new Request(`http://localhost:3000/api/auth-saml${path}`),
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      `http://localhost:3000/auth/error?error=${SIGN_IN_MESSAGE_CODE}`,
    );
    const cookies = response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
    expect(readSignInMessage({ cookies, secure: false })).toBe("Sign-in with SAML is turned off.");
  });
}

it("serves the metadata before anything is set up", async () => {
  const response = await handlers.get("/saml/metadata")!(
    new Request("http://localhost:3000/api/auth-saml/saml/metadata"),
  );
  expect(response.status).toBe(200);
  expect(await response.text()).toContain("http://localhost:3000/api/auth-saml/saml/acs");
});
