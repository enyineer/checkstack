import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { configString, SECRET_CLEAR_SENTINEL, secret } from "@checkstack/common";
import type { AuthUser } from "@checkstack/backend-api";
import { assertSourceSecretUse, type StoredSourceConfig } from "./source-secret-access";

const schema = z.object({
  url: configString({ "x-destination": true }),
  note: z.string().optional(),
  token: secret().optional(),
});
const REF = "${{ secrets.PROD }}";
const A = "https://a.example";
const B = "https://b.example";

const user = (accessRules: string[]): AuthUser => ({
  type: "user",
  id: "u",
  accessRules,
});
const callers: Array<{ name: string; user: AuthUser | undefined; mayUse: boolean }> = [
  { name: "nobody", user: undefined, mayUse: false },
  { name: "a team member (grant only)", user: user([]), mayUse: false },
  { name: "a global responder", user: user(["telemetry.source.operate"]), mayUse: false },
  { name: "a global source manager", user: user(["telemetry.source.manage"]), mayUse: true },
  {
    name: "a holder of the secret-use rule",
    user: user(["secrets.secret-reference.operate"]),
    mayUse: true,
  },
  { name: "an administrator", user: user(["*"]), mayUse: true },
  { name: "a service", user: { type: "service", pluginId: "gitops" }, mayUse: true },
];

const allowed = ({
  as,
  stored,
  incoming,
}: {
  as: AuthUser | undefined;
  stored?: StoredSourceConfig;
  incoming: Record<string, unknown>;
}): boolean => {
  try {
    assertSourceSecretUse({ user: as, schema, stored, incoming });
    return true;
  } catch (error) {
    expect(error).toMatchObject({ code: "FORBIDDEN" });
    return false;
  }
};

const typed: StoredSourceConfig = { values: { url: A }, storedSecretFields: ["token"] };
const referenced: StoredSourceConfig = {
  values: { url: A, token: REF },
  storedSecretFields: [],
};

describe("assertSourceSecretUse", () => {
  for (const { name, user: as, mayUse } of callers) {
    it(`${name} ${mayUse ? "may" : "may not"} add a reference or send a stored secret elsewhere`, () => {
      const cases = [
        { incoming: { url: A, token: REF } },
        { incoming: { url: A, note: REF } },
        { stored: typed, incoming: { url: A, token: REF } },
        { stored: typed, incoming: { url: B } },
        { stored: typed, incoming: { url: B, token: "" } },
        { stored: referenced, incoming: { url: B, token: REF } },
        { stored: referenced, incoming: { url: B } },
      ];
      expect(cases.map((one) => allowed({ as, ...one }))).toEqual(
        cases.map(() => mayUse),
      );
    });

    it(`${name} may do what sends no stored secret anywhere new`, () => {
      const cases = [
        { incoming: { url: B, token: "typed" } },
        { stored: typed, incoming: { url: A, note: "x" } },
        { stored: typed, incoming: { url: B, token: "typed again" } },
        { stored: typed, incoming: { url: B, token: SECRET_CLEAR_SENTINEL } },
        { stored: referenced, incoming: { url: A, token: REF } },
      ];
      expect(cases.every((one) => allowed({ as, ...one }))).toBe(true);
    });
  }
});
