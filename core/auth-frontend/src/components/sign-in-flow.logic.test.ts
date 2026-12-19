import { describe, expect, it } from "bun:test";
import type { EnabledAuthStrategy } from "../api";
import {
  formFieldProps,
  oauthStrategies,
  providerActionOf,
  splitStrategies,
} from "./sign-in-flow.logic";

const strategy = (
  overrides: Partial<EnabledAuthStrategy> & { id: string },
): EnabledAuthStrategy => ({
  label: overrides.id,
  kind: "external",
  requiresManualRegistration: false,
  supportsConnect: false,
  ...overrides,
});

describe("splitStrategies", () => {
  it("picks the password method by its declared kind, never by id", () => {
    const strategies = [
      strategy({ id: "credential", kind: "external" }),
      strategy({ id: "acme.pw", kind: "local-credential" }),
    ];
    const { password, providers } = splitStrategies({ strategies });
    expect(password?.id).toBe("acme.pw");
    expect(providers.map((s) => s.id)).toEqual(["credential"]);
  });

  it("has no password method when none is enabled", () => {
    expect(
      splitStrategies({
        strategies: [strategy({ id: "github", kind: "oauth" })],
      }).password,
    ).toBeUndefined();
  });
});

describe("providerActionOf", () => {
  it("maps every known flow and shows an unknown one as unavailable", () => {
    expect(providerActionOf({ flow: { type: "oauth" } })).toEqual({
      kind: "oauth",
    });
    expect(
      providerActionOf({ flow: { type: "redirect", target: "/x" } }),
    ).toEqual({
      kind: "redirect",
      target: "/x",
    });
    expect(
      providerActionOf({ flow: { type: "form", target: "/x", fields: [] } }),
    ).toEqual({
      kind: "form",
    });
    expect(
      providerActionOf({ flow: { type: "custom", slot: "acme.passkey" } }),
    ).toEqual({ kind: "custom", slot: "acme.passkey", target: undefined });
    expect(providerActionOf({ flow: undefined })).toEqual({
      kind: "unavailable",
    });
    expect(
      providerActionOf({
        flow: { type: "device-code" } as unknown as AuthFlow,
      }),
    ).toEqual({ kind: "unavailable" });
  });
});

type AuthFlow = Parameters<typeof providerActionOf>[0]["flow"];

describe("oauthStrategies", () => {
  it("offers only OAuth redirects as one-click sign-up", () => {
    const list = [
      strategy({ id: "github", kind: "oauth", clientFlow: { type: "oauth" } }),
      strategy({ id: "saml", clientFlow: { type: "redirect", target: "/x" } }),
    ];
    expect(oauthStrategies({ strategies: list }).map((s) => s.id)).toEqual([
      "github",
    ]);
  });
});

describe("formFieldProps", () => {
  it("renders known types natively, falls back to text and defaults to required", () => {
    expect(
      formFieldProps({ field: { name: "p", label: "P", type: "password" } }),
    ).toMatchObject({
      type: "password",
      required: true,
    });
    expect(
      formFieldProps({
        field: {
          name: "c",
          label: "C",
          type: "passkey-pin",
          autocomplete: "one-time-code",
          required: false,
        },
      }),
    ).toMatchObject({
      type: "text",
      required: false,
      autoComplete: "one-time-code",
    });
  });
});
