import { describe, expect, it } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import {
  definitionsEqual,
  hasGlobalAutomationManage,
  resolveAutomationSecretReferenceAccess,
  resolveRunAsToRecheck,
} from "./write-access";

/**
 * Behavioral drift guard for the handler-enforced automation write rules:
 * secret references (create/update) and the runAs bind re-check (update).
 */

const GLOBAL_MANAGE = "automation.automation.manage";
const SECRET_USE = "secrets.secret-reference.operate";

const user = (accessRules: string[]): AuthUser => ({
  type: "user",
  id: "u1",
  accessRules,
});
const service: AuthUser = { type: "service", pluginId: "gitops" };
const teamOnly = user([]);

const scriptDefinition = (secretEnv: Record<string, string>) => ({
  actions: [{ action: "integration-script.run", config: { secretEnv } }],
});

describe("hasGlobalAutomationManage", () => {
  it("global manage, wildcard and services only", () => {
    expect(hasGlobalAutomationManage(user([GLOBAL_MANAGE]))).toBe(true);
    expect(hasGlobalAutomationManage(user(["*"]))).toBe(true);
    expect(hasGlobalAutomationManage(service)).toBe(true);
    expect(hasGlobalAutomationManage(teamOnly)).toBe(false);
    expect(hasGlobalAutomationManage(undefined)).toBe(false);
  });
});

describe("resolveAutomationSecretReferenceAccess", () => {
  it("global holder may add a reference", () => {
    expect(
      resolveAutomationSecretReferenceAccess({
        user: user([GLOBAL_MANAGE]),
        previous: undefined,
        next: scriptDefinition({ TOKEN: "jira_token" }),
      }).allowed,
    ).toBe(true);
  });

  it("team-only caller without the use rule is rejected for a new reference", () => {
    const verdict = resolveAutomationSecretReferenceAccess({
      user: teamOnly,
      previous: scriptDefinition({}),
      next: scriptDefinition({ TOKEN: "jira_token" }),
    });
    expect(verdict.allowed).toBe(false);
    if (!verdict.allowed) expect(verdict.secretNames).toEqual(["jira_token"]);
  });

  it("team-only caller with secrets.secret-reference.operate may add it", () => {
    expect(
      resolveAutomationSecretReferenceAccess({
        user: user([SECRET_USE]),
        previous: undefined,
        next: scriptDefinition({ TOKEN: "${{ secrets.jira_token }}" }),
      }).allowed,
    ).toBe(true);
  });

  it("unchanged references pass for a team-only caller", () => {
    expect(
      resolveAutomationSecretReferenceAccess({
        user: teamOnly,
        previous: scriptDefinition({ TOKEN: "jira_token" }),
        next: scriptDefinition({ OTHER_ENV: "${{ secrets.jira_token }}" }),
      }).allowed,
    ).toBe(true);
  });
});

describe("resolveRunAsToRecheck", () => {
  it("always checks an explicit runAs", () => {
    expect(
      resolveRunAsToRecheck({
        user: teamOnly,
        inputRunAs: "app-new",
        existingRunAs: "app-old",
        definitionChanged: false,
      }),
    ).toEqual({ kind: "explicit", runAs: "app-new" });
  });

  it("re-checks the EXISTING runAs when the definition changes", () => {
    expect(
      resolveRunAsToRecheck({
        user: teamOnly,
        inputRunAs: undefined,
        existingRunAs: "app-old",
        definitionChanged: true,
      }),
    ).toEqual({ kind: "existing", runAs: "app-old" });
  });

  it("re-checks nothing for metadata-only edits, legacy automations, or services", () => {
    expect(
      resolveRunAsToRecheck({
        user: teamOnly,
        inputRunAs: undefined,
        existingRunAs: "app-old",
        definitionChanged: false,
      }).kind,
    ).toBe("none");
    expect(
      resolveRunAsToRecheck({
        user: teamOnly,
        inputRunAs: undefined,
        existingRunAs: null,
        definitionChanged: true,
      }).kind,
    ).toBe("none");
    expect(
      resolveRunAsToRecheck({
        user: service,
        inputRunAs: undefined,
        existingRunAs: "app-old",
        definitionChanged: true,
      }).kind,
    ).toBe("none");
  });
});

describe("definitionsEqual", () => {
  it("ignores key order and undefined keys", () => {
    expect(
      definitionsEqual({
        a: { x: 1, y: { b: 2, a: 1 }, z: undefined },
        b: { y: { a: 1, b: 2 }, x: 1 },
      }),
    ).toBe(true);
    expect(definitionsEqual({ a: { x: 1 }, b: { x: 2 } })).toBe(false);
  });
});
