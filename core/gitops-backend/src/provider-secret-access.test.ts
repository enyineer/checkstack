/**
 * Who may keep a stored provider token while changing where it is sent: the
 * drift guard of the handler-enforced check in `updateProvider`.
 */
import { describe, expect, it } from "bun:test";
import { gitProviderConfigForm } from "@checkstack/gitops-common";
import {
  SECRET_USE_ACCESS_RULE_ID,
  type SecretReferencePrincipal,
} from "@checkstack/secrets-common";
import { secretsToReenter } from "./provider-secret-access";

const type = {
  configForm: gitProviderConfigForm({
    targetPlaceholder: "org",
    targetDescription: "The repository.",
    baseUrlPlaceholder: "https://git.example.com/api",
    baseUrlDescription: "a server of your own",
    tokenPlaceholder: "token",
    tokenDescription: "The token.",
  }),
};
const manager: SecretReferencePrincipal = {
  type: "user",
  accessRules: ["gitops.provider.manage"],
};
const secretUser: SecretReferencePrincipal = {
  type: "user",
  accessRules: ["gitops.provider.manage", SECRET_USE_ACCESS_RULE_ID],
};
const stored = {
  target: "org",
  baseUrl: "https://git.internal/api",
  authToken: "encrypted",
  config: {},
};

const decide = ({
  principal = manager,
  incoming = {},
  value = {},
  from = stored,
}: {
  principal?: SecretReferencePrincipal;
  incoming?: Record<string, unknown>;
  value?: { target?: string; baseUrl?: string };
  from?: Parameters<typeof secretsToReenter>[0]["stored"];
}) =>
  secretsToReenter({
    principal,
    type,
    stored: from,
    incoming,
    value: { target: "org", baseUrl: "https://git.internal/api", ...value },
  });

describe("secretsToReenter", () => {
  const moved = { baseUrl: "https://elsewhere.test/api" };

  it("asks for the token when the server changes", () => {
    expect(decide({ value: moved })).toEqual(["authToken"]);
    expect(decide({ value: { baseUrl: undefined } })).toEqual(["authToken"]);
    expect(decide({ value: moved, from: { ...stored, baseUrl: null } })).toEqual(["authToken"]);
  });

  it("does not ask when the token is entered again, or there is none", () => {
    expect(decide({ value: moved, incoming: { authToken: "new" } })).toEqual([]);
    expect(decide({ value: moved, from: { ...stored, authToken: null } })).toEqual([]);
  });

  it("does not ask when the server stays", () => {
    expect(decide({})).toEqual([]);
    expect(decide({ value: { target: "org/repo" } })).toEqual([]);
  });

  it("does not ask somebody who may use stored secrets", () => {
    expect(decide({ value: moved, principal: secretUser })).toEqual([]);
    expect(decide({ value: moved, principal: { type: "user", accessRules: ["*"] } })).toEqual([]);
    expect(decide({ value: moved, principal: { type: "service" } })).toEqual([]);
  });
});
