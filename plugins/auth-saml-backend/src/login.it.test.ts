import { generateKeyPairSync } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it } from "bun:test";
import { coreServices } from "@checkstack/backend-api";
import { AuthApi, readSignInMessage, SIGN_IN_MESSAGE_CODE } from "@checkstack/auth-common";
import {
  createTestPlugin,
  describeItService,
  itServices,
  mockApi,
  provideService,
} from "@checkstack/test-utils-backend";
import samlPlugin from "./index";

const keycloak = itServices.keycloak;
const ACS_URL = "http://localhost:3000/api/auth-saml/saml/acs";

type Handler = (req: Request) => Promise<Response>;
const handlers = new Map<string, Handler>();

interface UpsertCall {
  email: string;
  name: string;
  accountId: string;
  providerId: string;
  syncRoles?: string[] | undefined;
}

const state = {
  config: {} as Record<string, unknown>,
  enabled: true,
  upserts: [] as UpsertCall[],
  consumed: new Set<string>(),
};

// Keycloak's realm descriptor advertises WantAuthnRequestsSigned="true"; samlify
// refuses an unsigned request against such metadata (ERR_METADATA_CONFLICT_REQUEST_SIGNED_FLAG),
// so the SP signs its requests. The realm's client does not verify the signature
// (saml.client.signature=false), which is why a throwaway key is enough.
const spKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({
  type: "pkcs8",
  format: "pem",
}) as string;

function baseConfig(): Record<string, unknown> {
  return {
    idpMetadataUrl: keycloak.samlDescriptorUrl,
    spEntityId: keycloak.samlClientId,
    attributeMapping: { email: "email", name: "email" },
    wantAssertionsSigned: true,
    signAuthnRequest: true,
    spPrivateKey: spKey,
  };
}

/** Minimal cookie jar for following Keycloak's login pages with fetch. */
class CookieJar {
  private readonly cookies = new Map<string, string>();
  store({ response }: { response: Response }) {
    for (const header of response.headers.getSetCookie()) {
      const [pair] = header.split(";");
      const index = pair.indexOf("=");
      this.cookies.set(pair.slice(0, index).trim(), pair.slice(index + 1));
    }
  }
  header(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  }
}

function decodeHtml(value: string): string {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#61;", "=")
    .replaceAll("&#43;", "+")
    .replaceAll("&#x2F;", "/")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}

/** Every `<input name=".." value="..">` of a page, plus the form action. */
function parseForm({ html }: { html: string }): { action: string; fields: Record<string, string> } {
  const action = /<form[^>]*\saction="([^"]+)"/i.exec(html)?.[1];
  if (!action) throw new Error(`No form in page: ${html.slice(0, 300)}`);
  const fields: Record<string, string> = {};
  for (const tag of html.matchAll(/<input\b[^>]*>/gi)) {
    const name = /\sname="([^"]*)"/i.exec(tag[0])?.[1];
    if (name === undefined) continue;
    fields[name] = decodeHtml(/\svalue="([^"]*)"/i.exec(tag[0])?.[1] ?? "");
  }
  return { action: decodeHtml(action), fields };
}

/**
 * Drive SP-initiated SSO without a browser: the plugin's real `/saml/login`
 * handler builds the AuthnRequest, Keycloak serves its login form, we post the
 * credentials, and Keycloak answers with the auto-submit form carrying the
 * SAMLResponse for the ACS.
 */
async function signInAtKeycloak({
  username,
  password,
}: {
  username: string;
  password: string;
}): Promise<{ samlResponse: string; relayState: string | undefined; acsAction: string; authnRequestLocation: string } | { rejected: string }> {
  const start = await handlers.get("/saml/login")!(new Request("http://localhost:3000/api/auth-saml/saml/login"));
  expect(start.status).toBe(302);
  const authnRequestLocation = start.headers.get("location") ?? "";
  expect(authnRequestLocation.slice(0, 140)).toStartWith(`${keycloak.url}/realms/${keycloak.realm}/protocol/saml`);
  expect(new URL(authnRequestLocation).searchParams.get("SAMLRequest")).toBeTruthy();

  const jar = new CookieJar();
  let response = await fetch(authnRequestLocation, { redirect: "manual" });
  jar.store({ response });
  for (let hops = 0; response.status >= 300 && response.status < 400 && hops < 5; hops++) {
    response = await fetch(new URL(response.headers.get("location")!, authnRequestLocation), {
      redirect: "manual",
      headers: { cookie: jar.header() },
    });
    jar.store({ response });
  }
  expect(response.status).toBe(200);
  const login = parseForm({ html: await response.text() });

  const submitted = await fetch(login.action, {
    method: "POST",
    redirect: "manual",
    headers: { cookie: jar.header(), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...login.fields, username, password }),
  });
  jar.store({ response: submitted });
  const html = await submitted.text();
  if (!html.includes("SAMLResponse")) return { rejected: html.slice(0, 200) };
  const form = parseForm({ html });
  return {
    samlResponse: form.fields.SAMLResponse,
    relayState: form.fields.RelayState,
    acsAction: form.action,
    authnRequestLocation,
  };
}

function postToAcs({ samlResponse, relayState }: { samlResponse: string; relayState?: string | undefined }) {
  const body = new URLSearchParams({ SAMLResponse: samlResponse });
  if (relayState) body.set("RelayState", relayState);
  return handlers.get("/saml/acs")!(
    new Request(ACS_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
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

describeItService("keycloak", "SAML sign-in against Keycloak (real plugin handlers)", () => {
  const previous = { PUBLIC_URL: process.env.PUBLIC_URL, BASE_URL: process.env.BASE_URL };

  beforeAll(async () => {
    process.env.PUBLIC_URL = "http://localhost:3000";
    process.env.BASE_URL = "http://localhost:3000";
    const plugin = createTestPlugin({
      plugin: samlPlugin,
      apis: [
        mockApi(AuthApi, {
          getOwnStrategyConfig: async () => ({ config: state.config, enabled: state.enabled }),
          consumeOneTimeId: async (key: { id: string }) => {
            const id = key.id;
            const firstUse = !state.consumed.has(id);
            state.consumed.add(id);
            return { firstUse };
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
    expect(handlers.has("/saml/login")).toBe(true);
    expect(handlers.has("/saml/acs")).toBe(true);
  });

  afterAll(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  beforeEach(() => {
    state.config = baseConfig();
    state.enabled = true;
    state.upserts = [];
    state.consumed = new Set();
  });

  it("alice completes SP-initiated SSO: the signed assertion validates and her email reaches the user upsert", async () => {
    const answer = await signInAtKeycloak({
      username: keycloak.users.alice.username,
      password: keycloak.users.alice.password,
    });
    if ("rejected" in answer) throw new Error(`Keycloak rejected the login: ${answer.rejected}`);
    expect(answer.acsAction).toBe(ACS_URL);

    const response = await postToAcs(answer);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/");
    expect(response.headers.getSetCookie().join(";")).toContain("session=abc");
    expect(state.upserts).toHaveLength(1);
    expect(state.upserts[0]).toMatchObject({
      providerId: "saml",
      email: keycloak.users.alice.email,
      // NameID format is email in the realm: the account id is the asserted email.
      accountId: keycloak.users.alice.email,
    });
  });

  it("bob signs in as himself (the assertion carries the authenticated user, not a fixed one)", async () => {
    const answer = await signInAtKeycloak({
      username: keycloak.users.bob.username,
      password: keycloak.users.bob.password,
    });
    if ("rejected" in answer) throw new Error(`Keycloak rejected the login: ${answer.rejected}`);
    const response = await postToAcs(answer);
    expect(response.status).toBe(302);
    expect(state.upserts[0]?.email).toBe(keycloak.users.bob.email);
  });

  it("the AuthnRequest names this service provider and the ACS the realm accepts", async () => {
    const start = await handlers.get("/saml/login")!(new Request("http://localhost:3000/api/auth-saml/saml/login"));
    const location = new URL(start.headers.get("location") ?? "");
    const { inflateRawSync } = await import("node:zlib");
    const xml = inflateRawSync(Buffer.from(location.searchParams.get("SAMLRequest") ?? "", "base64")).toString();
    expect(xml).toContain(`<saml:Issuer`);
    expect(xml).toContain(keycloak.samlClientId);
    expect(xml).toContain(`AssertionConsumerServiceURL="${ACS_URL}"`);
    expect(xml).toContain("AuthnRequest");
  });

  it("Keycloak refuses a wrong password, so no assertion ever reaches the ACS", async () => {
    const answer = await signInAtKeycloak({
      username: keycloak.users.alice.username,
      password: "not-alice-password",
    });
    expect("rejected" in answer).toBe(true);
    expect(state.upserts).toHaveLength(0);
  });

  it("rejects a replayed assertion: the second post of the same SAMLResponse signs nobody in", async () => {
    const answer = await signInAtKeycloak({
      username: keycloak.users.alice.username,
      password: keycloak.users.alice.password,
    });
    if ("rejected" in answer) throw new Error("login rejected");
    const first = await postToAcs(answer);
    expect(first.headers.get("location")).toBe("/");
    const second = await postToAcs(answer);
    expect(errorOf(second)).toContain("already been used");
    expect(state.upserts).toHaveLength(1);
  });

  it("rejects a tampered assertion (the signature no longer validates)", async () => {
    const answer = await signInAtKeycloak({
      username: keycloak.users.alice.username,
      password: keycloak.users.alice.password,
    });
    if ("rejected" in answer) throw new Error("login rejected");
    const xml = Buffer.from(answer.samlResponse, "base64").toString();
    const forged = xml.replaceAll(keycloak.users.alice.email, keycloak.users.bob.email);
    expect(forged).not.toBe(xml);
    const response = await postToAcs({ samlResponse: Buffer.from(forged).toString("base64") });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toContain("/auth/error");
    expect(state.upserts).toHaveLength(0);
  });

  it("rejects signature wrapping: the signed assertion moved into a wrapper and an unsigned assertion for bob injected", async () => {
    const answer = await signInAtKeycloak({
      username: keycloak.users.alice.username,
      password: keycloak.users.alice.password,
    });
    if ("rejected" in answer) throw new Error("login rejected");
    const xml = Buffer.from(answer.samlResponse, "base64").toString();
    const match = /<(?:saml:)?Assertion\b[\s\S]*<\/(?:saml:)?Assertion>/.exec(xml);
    if (!match) throw new Error(`No Assertion in response: ${xml.slice(0, 300)}`);
    const signed = match[0];
    // The attacker's copy: bob's identity, no signature, a fresh ID.
    const forgedAssertion = signed
      .replaceAll(/<ds:Signature\b[\s\S]*?<\/ds:Signature>/g, "")
      .replace(/\bID="[^"]*"/, 'ID="_forged"')
      .replaceAll(keycloak.users.alice.email, keycloak.users.bob.email);
    expect(forgedAssertion).toContain(keycloak.users.bob.email);
    expect(forgedAssertion).not.toContain("<ds:Signature");

    const attempts: Record<string, string> = {
      // Schema-valid wrapping: the genuine assertion hides in Extensions.
      "in samlp:Extensions": xml.replace(
        signed,
        `${forgedAssertion}<samlp:Extensions>${signed}</samlp:Extensions>`,
      ),
      // Schema-invalid wrapping: the genuine assertion hides in a foreign element.
      "in a foreign element": xml.replace(signed, `${forgedAssertion}<Wrapper>${signed}</Wrapper>`),
      // The unsigned assertion alone, signature stripped.
      "unsigned only": xml.replace(signed, forgedAssertion),
    };
    for (const [name, forged] of Object.entries(attempts)) {
      expect(forged, name).not.toBe(xml);
      const response = await postToAcs({ samlResponse: Buffer.from(forged).toString("base64") });
      expect(response.status, name).toBe(302);
      expect(response.headers.get("location"), name).toContain("/auth/error");
    }
    expect(state.upserts).toHaveLength(0);
  });

  it("an assertion for another service provider's trust (wrong IdP certificate) is refused", async () => {
    // Trust a different IdP cert (a self-signed one) instead of the realm's metadata.
    const { selfSignedTls } = await import("@checkstack/test-utils-backend");
    const other = await selfSignedTls({ commonName: "not-keycloak" });
    state.config = {
      spEntityId: keycloak.samlClientId,
      attributeMapping: { email: "email", name: "email" },
      idpEntityId: `${keycloak.url}/realms/${keycloak.realm}`,
      idpSingleSignOnUrl: `${keycloak.url}/realms/${keycloak.realm}/protocol/saml`,
      idpCertificate: other.cert,
    };
    const answer = await signInAtKeycloak({
      username: keycloak.users.alice.username,
      password: keycloak.users.alice.password,
    });
    if ("rejected" in answer) throw new Error("login rejected");
    const response = await postToAcs(answer);
    expect(response.headers.get("location")).toContain("/auth/error");
    expect(state.upserts).toHaveLength(0);
  });

  it("refuses a valid assertion while the strategy is disabled", async () => {
    const answer = await signInAtKeycloak({
      username: keycloak.users.alice.username,
      password: keycloak.users.alice.password,
    });
    if ("rejected" in answer) throw new Error("login rejected");
    state.enabled = false;
    const response = await postToAcs(answer);
    expect(errorOf(response)).toContain("turned off");
    expect(state.upserts).toHaveLength(0);
  });
});
