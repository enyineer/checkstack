/**
 * Behavioral authorization of mirror credentials: naming a secret on a mirror
 * rule is USING it (its value goes to the mirror host). The pure decision is
 * pinned per principal kind; this is the drift guard of the handler-enforced
 * check (`beforeChange` of the settings) and of the reviewed
 * `credentialsSecretName` field in `secret-name-fields-guard.test.ts`.
 */
import { describe, expect, it } from "bun:test";
import { SECRET_USE_ACCESS_RULE_ID } from "@checkstack/secrets-common";
import { OUTBOUND_PROXY_MANAGE_RULE_ID } from "@checkstack/outbound-proxy-common";
import {
  addedSecretNames,
  decideMirrorSecrets,
  mirrorCallerOf,
  mirrorSecretDenial,
  type MirrorCaller,
} from "./mirror-secret-access";

const ALL = { kind: "all", except: [] } as const;
const NONE = { kind: "ids", ids: [] } as const;

const manager: MirrorCaller = {
  kind: "user",
  accessRules: [OUTBOUND_PROXY_MANAGE_RULE_ID],
};
const secretUser: MirrorCaller = {
  kind: "user",
  accessRules: [SECRET_USE_ACCESS_RULE_ID],
};
const nobody: MirrorCaller = { kind: "user", accessRules: [] };
const service: MirrorCaller = { kind: "service" };
const anonymous: MirrorCaller = { kind: "other" };

const rule = (id: string, credentialsSecretName?: string) => ({
  id,
  credentialsSecretName,
});

const decide = (
  caller: MirrorCaller,
  over: Partial<Parameters<typeof decideMirrorSecrets>[0]> = {},
) =>
  decideMirrorSecrets({
    caller,
    previous: [],
    next: [rule("a", "artifactory-token")],
    secretReadScope: ALL,
    existingSecretNames: ["artifactory-token"],
    ...over,
  });

describe("decideMirrorSecrets", () => {
  it("lets a service, a global manager and a secret-reference holder name a readable secret", () => {
    for (const caller of [service, manager, secretUser]) {
      expect(decide(caller)).toEqual({ allowed: true });
    }
  });

  it("refuses a caller with neither rule, and anonymous callers", () => {
    expect(decide(nobody)).toMatchObject({
      allowed: false,
      reason: "forbidden",
    });
    expect(decide(anonymous)).toMatchObject({
      allowed: false,
      reason: "forbidden",
    });
  });

  it("refuses a secret the caller may not read (read scope), even for a manager", () => {
    expect(decide(manager, { secretReadScope: NONE })).toMatchObject({
      allowed: false,
      reason: "unreadable",
    });
  });

  it("refuses a secret that does not exist", () => {
    expect(decide(manager, { existingSecretNames: [] })).toMatchObject({
      allowed: false,
      reason: "unknown-secret",
    });
  });

  it("only checks CHANGED secret names: an unchanged rule keeps saving, clearing is free", () => {
    const stored = [rule("a", "artifactory-token")];
    expect(decide(nobody, { previous: stored, next: stored })).toEqual({
      allowed: true,
    });
    expect(decide(nobody, { previous: stored, next: [rule("a")] })).toEqual({
      allowed: true,
    });
    expect(
      decide(nobody, { previous: stored, next: [rule("a", "other")] }),
    ).toMatchObject({
      allowed: false,
    });
  });

  it("treats a secret moved to a NEW rule id as added", () => {
    expect(
      addedSecretNames({
        previous: [rule("a", "s1")],
        next: [rule("b", "s1")],
      }),
    ).toEqual(["s1"]);
  });

  it("explains each refusal", () => {
    expect(
      mirrorSecretDenial({
        verdict: { allowed: false, reason: "forbidden", secretName: "s" },
      }),
    ).toContain("Use secrets in configuration");
    expect(
      mirrorSecretDenial({
        verdict: { allowed: false, reason: "unknown-secret", secretName: "s" },
      }),
    ).toContain('"s"');
  });
});

describe("mirrorCallerOf", () => {
  it("maps the RPC principal kinds", () => {
    expect(mirrorCallerOf(undefined)).toEqual({ kind: "other" });
    expect(mirrorCallerOf({ type: "service" })).toEqual({ kind: "service" });
    expect(mirrorCallerOf({ type: "user", accessRules: ["x"] })).toEqual({
      kind: "user",
      accessRules: ["x"],
    });
    expect(mirrorCallerOf({ type: "application" })).toEqual({ kind: "other" });
  });
});
