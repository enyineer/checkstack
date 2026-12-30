import { afterAll, beforeAll, beforeEach, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as samlify from "samlify";
import { AuthApi, readSignInMessage } from "@checkstack/auth-common";
import { authStrategyExtensionPoint } from "@checkstack/auth-backend-api";
import { coreServices } from "@checkstack/backend-api";
import { createTestPlugin, mockApi, provideService } from "@checkstack/test-utils-backend";
import samlPlugin from "./index";
import { idpMetadataCacheKey } from "./helpers";

/**
 * Who an assertion is for, through the real `/saml/acs` handler: every response
 * here carries a valid signature of the configured identity provider.
 */
type Handler = (req: Request) => Promise<Response>;
const handlers = new Map<string, Handler>();
const ACS_URL = "http://localhost:3000/api/auth-saml/saml/acs";
const SP = "checkstack";
const IDP = "https://idp.example.com";
const EMAIL = "alice@example.com";
const previous = { BASE_URL: process.env.BASE_URL, PUBLIC_URL: process.env.PUBLIC_URL };

let dir: string;
let privateKey: string;
let certificate: string;
const state = { signedIn: [] as string[], consumed: new Set<string>() };
const deletedKeys: string[] = [];
const onConfigChanged: Array<(args: { config: unknown; enabled: boolean }) => unknown> = [];

beforeAll(async () => {
  process.env.BASE_URL = "http://localhost:3000";
  delete process.env.PUBLIC_URL;
  dir = mkdtempSync(path.join(tmpdir(), "saml-idp-"));
  execFileSync(
    "openssl",
    ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "idp.key", "-out", "idp.pem", "-days", "2", "-subj", "/CN=idp.test"],
    { cwd: dir, stdio: "pipe" },
  );
  privateKey = readFileSync(path.join(dir, "idp.key"), "utf8");
  certificate = readFileSync(path.join(dir, "idp.pem"), "utf8")
    .replaceAll(/-----[^-]+-----|\s/g, "");
  const metadata = samlify
    .IdentityProvider({
      entityID: IDP,
      signingCert: certificate,
      singleSignOnService: [
        { Binding: samlify.Constants.namespace.binding.redirect, Location: `${IDP}/sso` },
      ],
    })
    .getMetadata();

  const plugin = createTestPlugin({
    plugin: samlPlugin,
    apis: [
      mockApi(AuthApi, {
        getOwnStrategyConfig: async () => ({
          config: {
            idpMetadata: metadata,
            spEntityId: SP,
            attributeMapping: { email: "email", name: "email" },
          },
          enabled: true,
        }),
        consumeOneTimeId: async ({ id }: { id: string }) => {
          const firstUse = !state.consumed.has(id);
          state.consumed.add(id);
          return { firstUse };
        },
        upsertExternalUser: async ({ email }: { email: string }) => {
          state.signedIn.push(email);
          return { outcome: "signed-in", userId: "user-1", created: false };
        },
        createSession: async () => ({ sessionId: "s1", setCookies: ["session=abc; Path=/"] }),
      } as never),
    ],
    services: [
      provideService(coreServices.rpc, {
        registerRouter: () => {},
        registerHttpHandler: ({ handler, path: route }: { handler: Handler; path?: string }) => {
          if (route) handlers.set(route, handler);
        },
        registerWellKnownHandler: () => {},
      } as never),
      provideService(coreServices.cacheManager, {
        getProvider: () => ({
          get: async () => undefined,
          set: async () => {},
          delete: async ({ key }: { key: string }) => {
            deletedKeys.push(key);
          },
        }),
      } as never),
    ],
    extensionPoints: [
      {
        ref: authStrategyExtensionPoint,
        handle: {
          register: (strategy: { onConfigChanged?: (typeof onConfigChanged)[number] }) => {
            if (strategy.onConfigChanged) onConfigChanged.push(strategy.onConfigChanged);
          },
        } as never,
      },
    ],
    unprovidedServices: "record",
  });
  await plugin.init();
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

beforeEach(() => {
  state.signedIn = [];
  state.consumed.clear();
});

const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

interface Shape {
  audience: string;
  confirmation: string;
  destination: string;
  authnStatement: string;
  notBefore: string;
}

const audienceFor = (...ids: string[]) =>
  `<saml:AudienceRestriction>${ids.map((id) => `<saml:Audience>${id}</saml:Audience>`).join("")}</saml:AudienceRestriction>`;

const bearer = ({
  recipient = ACS_URL,
  until = at(5),
  method = "bearer",
}: { recipient?: string; until?: string; method?: string } = {}) =>
  `<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:${method}"><saml:SubjectConfirmationData${recipient ? ` Recipient="${recipient}"` : ""}${until ? ` NotOnOrAfter="${until}"` : ""}/></saml:SubjectConfirmation>`;

function signedResponse(overrides: Partial<Shape> = {}): string {
  const shape: Shape = {
    audience: audienceFor(SP),
    confirmation: bearer(),
    destination: ` Destination="${ACS_URL}"`,
    notBefore: at(-1),
    authnStatement: `<saml:AuthnStatement AuthnInstant="${at(-1)}" SessionIndex="_s1"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:Password</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>`,
    ...overrides,
  };
  const xml = `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_r1" Version="2.0" IssueInstant="${at(-1)}"${shape.destination}><saml:Issuer>${IDP}</saml:Issuer><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status><saml:Assertion xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xs="http://www.w3.org/2001/XMLSchema" ID="_a1" Version="2.0" IssueInstant="${at(-1)}"><saml:Issuer>${IDP}</saml:Issuer><saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">${EMAIL}</saml:NameID>${shape.confirmation}</saml:Subject><saml:Conditions NotBefore="${shape.notBefore}" NotOnOrAfter="${at(5)}">${shape.audience}</saml:Conditions>${shape.authnStatement}<saml:AttributeStatement><saml:Attribute Name="email" NameFormat="urn:oasis:names:tc:SAML:2.0:attrname-format:basic"><saml:AttributeValue xsi:type="xs:string">${EMAIL}</saml:AttributeValue></saml:Attribute></saml:AttributeStatement></saml:Assertion></samlp:Response>`;
  return samlify.SamlLib.constructSAMLSignature({
    rawSamlMessage: xml,
    privateKey,
    signingCert: certificate,
    signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
    referenceTagXPath: "/*[local-name(.)='Response']/*[local-name(.)='Assertion']",
    transformationAlgorithms: [
      "http://www.w3.org/2000/09/xmldsig#enveloped-signature",
      "http://www.w3.org/2001/10/xml-exc-c14n#",
    ],
    signatureConfig: {
      prefix: "ds",
      location: {
        reference: "/*[local-name(.)='Response']/*[local-name(.)='Assertion']/*[local-name(.)='Issuer']",
        action: "after",
      },
    },
  });
}

const post = (samlResponse: string) =>
  handlers.get("/saml/acs")!(
    new Request(ACS_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ SAMLResponse: samlResponse }),
    }),
  );

const refusalOf = (response: Response) =>
  readSignInMessage({
    cookies: response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "),
    secure: false,
  });

it.each([
  ["our entity ID and ACS URL", {}],
  ["several audiences including ours", { audience: audienceFor("https://other.example.com", SP) }],
  ["no Destination on the response", { destination: "" }],
  ["a second confirmation for another endpoint", { confirmation: bearer({ recipient: "https://other.example.com/acs" }) + bearer() }],
] satisfies Array<[string, Partial<Shape>]>)("signs in with an assertion for %s", async (_what, shape) => {
  const response = await post(signedResponse(shape));
  expect(refusalOf(response)).toBeUndefined();
  expect(response.headers.get("location")).toBe("/");
  expect(state.signedIn).toEqual([EMAIL]);
});

it.each([
  ["another application's audience", { audience: audienceFor("https://other.example.com") }],
  ["no audience at all", { audience: "" }],
  ["a second restriction that leaves us out", { audience: audienceFor(SP) + audienceFor("https://other.example.com") }],
  ["another recipient", { confirmation: bearer({ recipient: "https://other.example.com/acs" }) }],
  ["no recipient", { confirmation: bearer({ recipient: "" }) }],
  ["an expired confirmation", { confirmation: bearer({ until: at(-2) }) }],
  ["a confirmation without an end", { confirmation: bearer({ until: "" }) }],
  ["no bearer confirmation", { confirmation: bearer({ method: "sender-vouches" }) }],
  ["another destination", { destination: ` Destination="https://other.example.com/acs"` }],
] satisfies Array<[string, Partial<Shape>]>)("signs nobody in with %s", async (_what, shape) => {
  const response = await post(signedResponse(shape));
  expect(refusalOf(response)).toContain("not for this Checkstack");
  expect(response.headers.getSetCookie().join(";")).not.toContain("session=abc");
  expect(state.signedIn).toEqual([]);
});

// The identity provider's clock is a little ahead of this server's.
it("signs in with an assertion that starts a few seconds from now", async () => {
  const response = await post(signedResponse({ notBefore: at(0.25) }));
  expect(refusalOf(response)).toBeUndefined();
  expect(state.signedIn).toEqual([EMAIL]);
});

it("signs nobody in with an assertion that starts further ahead than a clock may differ", async () => {
  await post(signedResponse({ notBefore: at(3) }));
  expect(state.signedIn).toEqual([]);
});

it("accepts an assertion without an AuthnStatement only once", async () => {
  const samlResponse = signedResponse({ authnStatement: "" });
  expect((await post(samlResponse)).headers.get("location")).toBe("/");
  expect(refusalOf(await post(samlResponse))).toContain("already been used");
  expect(state.signedIn).toHaveLength(1);
});

it("reads the metadata again after an administrator saves the method", async () => {
  const url = "https://idp.example.com/metadata";
  expect(onConfigChanged).toHaveLength(1);
  await onConfigChanged[0]!({ config: { idpMetadataUrl: url }, enabled: true });
  expect(deletedKeys).toEqual([`auth-saml:${idpMetadataCacheKey({ url })}`]);
});
