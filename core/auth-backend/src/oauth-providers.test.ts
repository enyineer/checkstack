import { describe, expect, it, mock } from "bun:test";
import { z } from "zod";
import { Versioned } from "@checkstack/common";
import type { AuthStrategy } from "@checkstack/auth-backend-api";
import { buildOAuthProviders } from "./oauth-providers";

const config = new Versioned({ version: 1, schema: z.object({}) });

const strategy = (
  overrides: Partial<AuthStrategy<unknown>> & { id: string },
): AuthStrategy<unknown> => ({
  kind: "oauth",
  label: overrides.id,
  config,
  ...overrides,
});

describe("buildOAuthProviders", () => {
  it("wires a social strategy through the built-in factory named by its id", () => {
    const github = mock((options: unknown) => ({ built: options }));
    const result = buildOAuthProviders({
      strategies: [
        {
          strategy: strategy({ id: "github", oauth: { protocol: "social" } }),
          config: { clientId: "id" },
        },
      ],
      socialFactories: { github },
    });
    expect(result.socialProviders).toEqual({
      github: { built: { clientId: "id" } },
    });
    expect(github).toHaveBeenCalledWith({ clientId: "id" });
    expect(result.genericProviders).toEqual([]);
    expect(result.skipped).toEqual([]);
  });

  it("lets a social strategy shape the better-auth options from its config", () => {
    const github = mock((options: unknown) => options);
    buildOAuthProviders({
      strategies: [
        {
          strategy: strategy({
            id: "github",
            oauth: {
              protocol: "social",
              options: ({ config: c }) => ({ renamed: c }),
            },
          }),
          config: { a: 1 },
        },
      ],
      socialFactories: { github },
    });
    expect(github).toHaveBeenCalledWith({ renamed: { a: 1 } });
  });

  it("adds a provider better-auth does not ship, without any core edit (F3)", () => {
    const result = buildOAuthProviders({
      strategies: [
        {
          strategy: strategy({
            id: "acme-sso.oidc",
            label: "Acme SSO",
            oauth: {
              protocol: "generic",
              describe: ({ config: c }) => {
                const { issuer, clientId, clientSecret } = z
                  .object({
                    issuer: z.string(),
                    clientId: z.string(),
                    clientSecret: z.string(),
                  })
                  .parse(c);
                return {
                  clientId,
                  clientSecret,
                  discoveryUrl: `${issuer}/.well-known/openid-configuration`,
                  scopes: ["openid", "email", "profile"],
                  mapProfile: ({ profile }) => ({
                    name: String(profile.display_name),
                  }),
                  accountSubject: ({ profile }) => String(profile.employee_id),
                };
              },
            },
          }),
          config: {
            issuer: "https://idp.acme.test",
            clientId: "cid",
            clientSecret: "sec",
          },
        },
      ],
      socialFactories: {},
    });
    expect(result.socialProviders).toEqual({});
    expect(result.skipped).toEqual([]);
    const [provider] = result.genericProviders;
    expect(provider).toMatchObject({
      providerId: "acme-sso.oidc",
      name: "Acme SSO",
      clientId: "cid",
      clientSecret: "sec",
      discoveryUrl: "https://idp.acme.test/.well-known/openid-configuration",
      scopes: ["openid", "email", "profile"],
    });
    expect(
      provider.mapProfileToUser?.({ display_name: "Jo" } as never),
    ).toEqual({ name: "Jo" });
    expect(
      provider.accountSubject?.({
        profile: { employee_id: 42 },
        tokens: {},
      } as never),
    ).toBe("42");
  });

  it("reports (never silently drops) a social strategy better-auth has no provider for", () => {
    const result = buildOAuthProviders({
      strategies: [
        {
          strategy: strategy({ id: "acme.x", oauth: { protocol: "social" } }),
          config: {},
        },
        { strategy: strategy({ id: "broken" }), config: {} },
      ],
      socialFactories: {},
    });
    expect(result.socialProviders).toEqual({});
    expect(result.skipped.map((s) => s.id)).toEqual(["acme.x", "broken"]);
    expect(result.skipped[0]?.reason).toContain('protocol "generic"');
  });

  it("reports a provider whose config cannot be described instead of failing the others", () => {
    const github = mock(() => ({}));
    const result = buildOAuthProviders({
      strategies: [
        {
          strategy: strategy({
            id: "bad.one",
            oauth: {
              protocol: "generic",
              describe: () => {
                throw new Error("missing client id");
              },
            },
          }),
          config: {},
        },
        {
          strategy: strategy({ id: "github", oauth: { protocol: "social" } }),
          config: {},
        },
      ],
      socialFactories: { github },
    });
    expect(result.skipped).toEqual([
      { id: "bad.one", reason: "missing client id" },
    ]);
    expect(Object.keys(result.socialProviders)).toEqual(["github"]);
  });
});
