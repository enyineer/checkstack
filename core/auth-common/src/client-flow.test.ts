import { describe, expect, it } from "bun:test";
import { defineMessages } from "@checkstack/common";
import {
  authClientFlowSchema,
  htmlInputTypeOf,
  resolveAuthClientFlow,
  type AuthClientFlow,
} from "./client-flow";
import {
  PASSWORD_ACCOUNT_PROVIDER_ID,
  authStrategyKindSchema,
  isPasswordAccountProvider,
} from "./strategy-kind";

const messages = defineMessages({
  plugin: { pluginId: "acme" },
  messages: { user: "Directory user", hint: "Your corporate id" },
});

describe("resolveAuthClientFlow", () => {
  it("resolves every Text of a form to the served string", () => {
    const flow = resolveAuthClientFlow({
      flow: {
        type: "form",
        target: "/api/acme/login",
        submitLabel: "Sign in",
        fields: [
          {
            name: "user",
            label: messages.user,
            type: "text",
            placeholder: messages.hint,
            autocomplete: "username",
          },
        ],
      },
    });
    expect(flow).toEqual({
      type: "form",
      target: "/api/acme/login",
      submitLabel: "Sign in",
      fields: [
        {
          name: "user",
          label: "Directory user",
          type: "text",
          placeholder: "Your corporate id",
          autocomplete: "username",
        },
      ],
    });
  });

  it("passes the other flows through untouched", () => {
    const redirect: AuthClientFlow<string> = { type: "redirect", target: "/x" };
    expect(resolveAuthClientFlow({ flow: redirect })).toBe(redirect);
    const custom: AuthClientFlow<string> = {
      type: "custom",
      slot: "acme.passkey",
    };
    expect(resolveAuthClientFlow({ flow: custom })).toBe(custom);
  });
});

describe("authClientFlowSchema (the one served shape)", () => {
  it("accepts every flow a strategy can declare", () => {
    for (const flow of [
      { type: "oauth" },
      { type: "redirect", target: "/x" },
      {
        type: "form",
        target: "/x",
        fields: [{ name: "otp", label: "Code", type: "otp", required: true }],
      },
      { type: "custom", slot: "acme.passkey", target: "/y" },
    ]) {
      expect(authClientFlowSchema.safeParse(flow).success).toBe(true);
    }
  });

  it("keeps a field type open: a type this build never heard of still parses", () => {
    expect(
      authClientFlowSchema.safeParse({
        type: "form",
        target: "/x",
        fields: [{ name: "n", label: "N", type: "hardware-key" }],
      }).success,
    ).toBe(true);
  });

  it("renders an unknown field type as a text input and known ones natively", () => {
    expect(htmlInputTypeOf({ fieldType: "hardware-key" })).toBe("text");
    expect(htmlInputTypeOf({ fieldType: "otp" })).toBe("text");
    expect(htmlInputTypeOf({ fieldType: "password" })).toBe("password");
    expect(htmlInputTypeOf({ fieldType: "email" })).toBe("email");
  });
});

describe("strategy kinds", () => {
  it("knows the three wirings and nothing else", () => {
    expect(authStrategyKindSchema.options).toEqual([
      "local-credential",
      "oauth",
      "external",
    ]);
  });

  it("identifies better-auth's password accounts by the framework constant", () => {
    expect(PASSWORD_ACCOUNT_PROVIDER_ID).toBe("credential");
    expect(isPasswordAccountProvider({ providerId: "credential" })).toBe(true);
    expect(isPasswordAccountProvider({ providerId: "github" })).toBe(false);
  });
});
