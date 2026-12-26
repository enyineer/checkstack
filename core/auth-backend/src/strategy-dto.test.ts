import { describe, expect, it } from "bun:test";
import { Versioned, defineMessages } from "@checkstack/common";
import { z } from "zod";
import {
  isStrategyConfigured,
  resolveStrategySetup,
  sortStrategies,
  strategyClientFlow,
  strategyMeta,
  strategyRequiresManualRegistration,
  strategySupportsConnect,
} from "./strategy-dto";
import { fixtureStrategy } from "./test-strategies";

const messages = defineMessages({
  plugin: { pluginId: "acme" },
  messages: { name: "Acme SSO" },
});

describe("what a strategy declares decides how it behaves (never its id)", () => {
  it("connect: oauth always, password never, external only with a link intent", () => {
    expect(strategySupportsConnect({ strategy: { kind: "oauth" } })).toBe(true);
    expect(
      strategySupportsConnect({ strategy: { kind: "local-credential" } }),
    ).toBe(false);
    expect(strategySupportsConnect({ strategy: { kind: "external" } })).toBe(
      false,
    );
    expect(
      strategySupportsConnect({
        strategy: { kind: "external", supportsLinkIntent: true },
      }),
    ).toBe(true);
    // An id that merely looks like the password method changes nothing.
    expect(
      strategySupportsConnect({
        strategy: fixtureStrategy({ id: "credential", kind: "external" }),
      }),
    ).toBe(false);
  });

  it("manual registration defaults to the password kind and can be declared", () => {
    expect(
      strategyRequiresManualRegistration({
        strategy: { kind: "local-credential" },
      }),
    ).toBe(true);
    expect(
      strategyRequiresManualRegistration({ strategy: { kind: "oauth" } }),
    ).toBe(false);
    expect(
      strategyRequiresManualRegistration({
        strategy: { kind: "external", requiresManualRegistration: true },
      }),
    ).toBe(true);
  });

  it("derives the client flow: oauth from the kind, none for a password, resolved for external", () => {
    expect(strategyClientFlow({ strategy: { kind: "oauth" } })).toEqual({
      type: "oauth",
    });
    expect(
      strategyClientFlow({ strategy: { kind: "local-credential" } }),
    ).toBeUndefined();
    expect(
      strategyClientFlow({
        strategy: {
          kind: "external",
          clientFlow: {
            type: "form",
            target: "/x",
            fields: [{ name: "u", label: messages.name, type: "text" }],
          },
        },
      }),
    ).toEqual({
      type: "form",
      target: "/x",
      fields: [{ name: "u", label: "Acme SSO", type: "text" }],
    });
  });
});

describe("served metadata", () => {
  it("serves the shared registry fields with Text resolved", () => {
    const dto = strategyMeta({
      strategy: fixtureStrategy({
        id: "acme.sso",
        label: messages.name,
        category: "enterprise",
        order: 5,
        icon: "Github",
      }),
    });
    expect(dto).toMatchObject({
      id: "acme.sso",
      label: "Acme SSO",
      category: "enterprise",
      order: 5,
      icon: "Github",
    });
  });

  it("orders by order, then label, then id", () => {
    const sorted = sortStrategies({
      strategies: [
        fixtureStrategy({ id: "z", label: "Zed" }),
        fixtureStrategy({ id: "b", label: "Beta", order: 1 }),
        fixtureStrategy({ id: "a", label: "Alpha" }),
      ],
    });
    expect(sorted.map((s) => s.id)).toEqual(["b", "a", "z"]);
  });
});

describe("resolveStrategySetup", () => {
  it("uses the interpolated instructions over the static ones and resolves Text", () => {
    const setup = resolveStrategySetup({
      setup: {
        urls: [
          {
            id: "cb",
            label: messages.name,
            url: "https://x/cb",
            description: "Paste it",
          },
        ],
        instructions: "Register https://x/cb",
      },
      staticInstructions: "static",
    });
    expect(setup.adminInstructions).toBe("Register https://x/cb");
    expect(setup.setupUrls).toEqual([
      {
        id: "cb",
        label: "Acme SSO",
        url: "https://x/cb",
        description: "Paste it",
      },
    ]);
  });

  it("falls back to the static instructions and an empty URL list", () => {
    expect(
      resolveStrategySetup({ setup: undefined, staticInstructions: "static" }),
    ).toEqual({ setupUrls: [], adminInstructions: "static" });
  });
});

describe("isStrategyConfigured: judged like a notification channel", () => {
  const withSchema = (schema: z.ZodType<unknown>) => ({
    config: new Versioned<unknown>({ version: 1, schema }),
  });

  it("needs a value for a required setting, and nothing for a setting with a default", () => {
    const required = withSchema(z.object({ url: z.string().min(1) }));
    expect(isStrategyConfigured({ strategy: required, stored: undefined })).toBe(false);
    expect(isStrategyConfigured({ strategy: required, stored: { url: "x" } })).toBe(true);
    const defaults = withSchema(z.object({ url: z.string().default("x") }));
    expect(isStrategyConfigured({ strategy: defaults, stored: undefined })).toBe(true);
    expect(isStrategyConfigured({ strategy: withSchema(z.object({})), stored: undefined })).toBe(true);
  });

  it("asks the method when its settings are optional but needed", () => {
    const strategy = {
      ...withSchema(z.object({ clientId: z.string().optional() })),
      isConfigured: ({ config }: { config: unknown }) =>
        z.object({ clientId: z.string() }).safeParse(config).success,
    };
    expect(isStrategyConfigured({ strategy, stored: undefined })).toBe(false);
    // Saved, but without what it needs: the old rule called this configured.
    expect(isStrategyConfigured({ strategy, stored: {} })).toBe(false);
    expect(isStrategyConfigured({ strategy, stored: { clientId: "x" } })).toBe(true);
  });
});
