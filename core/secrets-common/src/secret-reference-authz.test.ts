import { describe, it, expect } from "bun:test";
import {
  LEGACY_SECRET_USE_ACCESS_RULE_ID,
  SECRET_USE_ACCESS_RULE_ID,
  authorizeSecretReferences,
  collectSecretReferenceNames,
  findAddedSecretReferences,
} from "./secret-reference-authz";
import { secretsAccessRules } from "./access";

const teamUser = { type: "user", accessRules: ["healthcheck.healthcheck.read"] };
const secretUser = { type: "user", accessRules: [SECRET_USE_ACCESS_RULE_ID] };
const admin = { type: "user", accessRules: ["*"] };
const service = { type: "service" };

describe("SECRET_USE_ACCESS_RULE_ID", () => {
  it("is the qualified secrets.secret-reference.operate rule and is registered, not default", () => {
    expect(SECRET_USE_ACCESS_RULE_ID).toBe("secrets.secret-reference.operate");
    const rule = secretsAccessRules.find(
      (r) => r.id === "secret-reference.operate",
    );
    expect(rule).toBeDefined();
    expect(rule?.isDefault).toBeFalsy();
    expect(rule?.isPublic).toBeFalsy();
  });
});

describe("collectSecretReferenceNames", () => {
  it("collects templates anywhere and bare names inside secretEnv", () => {
    const names = collectSecretReferenceNames({
      value: {
        url: "https://x/${{ secrets.URL_TOKEN }}",
        collectors: [
          { config: { secretEnv: { A: "bare_name", B: "${{ secrets.TPL }}" } } },
        ],
        other: "bare_not_in_secret_env",
      },
    });
    expect(names).toEqual(["TPL", "URL_TOKEN", "bare_name"]);
  });

  it("returns nothing for undefined / plain values", () => {
    expect(collectSecretReferenceNames({ value: undefined })).toEqual([]);
    expect(collectSecretReferenceNames({ value: { a: 1 } })).toEqual([]);
  });
});

describe("findAddedSecretReferences", () => {
  it("returns only references absent from the previous version", () => {
    expect(
      findAddedSecretReferences({
        previous: { a: "${{ secrets.OLD }}" },
        next: { a: "${{ secrets.OLD }}", b: "${{ secrets.NEW }}" },
      }),
    ).toEqual(["NEW"]);
  });

  it("treats every reference as new on create", () => {
    expect(
      findAddedSecretReferences({
        previous: undefined,
        next: { secretEnv: { X: "tok" } },
      }),
    ).toEqual(["tok"]);
  });
});

describe("authorizeSecretReferences", () => {
  const next = { token: "${{ secrets.PROD_DB }}" };

  it("allows a global-manage holder to add a reference", () => {
    expect(
      authorizeSecretReferences({
        principal: teamUser,
        holdsGlobalManage: true,
        previous: undefined,
        next,
      }),
    ).toEqual({ allowed: true });
  });

  it("rejects a team-only caller without the use rule, naming the secret", () => {
    const verdict = authorizeSecretReferences({
      principal: teamUser,
      holdsGlobalManage: false,
      previous: undefined,
      next,
    });
    expect(verdict.allowed).toBe(false);
    if (!verdict.allowed) {
      expect(verdict.secretNames).toEqual(["PROD_DB"]);
      expect(verdict.message).toContain('"PROD_DB"');
      expect(verdict.message).toContain(SECRET_USE_ACCESS_RULE_ID);
    }
  });

  it("still honours the pre-redesign secrets.secret.use.manage id until roles migrate", () => {
    expect(
      authorizeSecretReferences({
        principal: {
          type: "user",
          accessRules: [LEGACY_SECRET_USE_ACCESS_RULE_ID],
        },
        holdsGlobalManage: false,
        previous: undefined,
        next,
      }).allowed,
    ).toBe(true);
  });

  it("does not let managing secrets imply using them in configuration", () => {
    expect(
      authorizeSecretReferences({
        principal: { type: "user", accessRules: ["secrets.secret.manage"] },
        holdsGlobalManage: false,
        previous: undefined,
        next,
      }).allowed,
    ).toBe(false);
  });

  it("allows a team-only caller holding secrets.secret-reference.operate", () => {
    expect(
      authorizeSecretReferences({
        principal: secretUser,
        holdsGlobalManage: false,
        previous: undefined,
        next,
      }).allowed,
    ).toBe(true);
  });

  it("allows a team-only caller when references are unchanged", () => {
    expect(
      authorizeSecretReferences({
        principal: teamUser,
        holdsGlobalManage: false,
        previous: { token: "${{ secrets.PROD_DB }}", url: "a" },
        next: { token: "${{ secrets.PROD_DB }}", url: "b" },
      }).allowed,
    ).toBe(true);
  });

  it("allows wildcard admins and trusted services", () => {
    for (const principal of [admin, service]) {
      expect(
        authorizeSecretReferences({
          principal,
          holdsGlobalManage: false,
          previous: undefined,
          next,
        }).allowed,
      ).toBe(true);
    }
  });

  it("rejects an anonymous principal adding a reference", () => {
    expect(
      authorizeSecretReferences({
        principal: undefined,
        holdsGlobalManage: true,
        previous: undefined,
        next,
      }).allowed,
    ).toBe(false);
  });
});
