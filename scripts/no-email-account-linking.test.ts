/**
 * Guard: no sign-in is ever linked to an existing user because its email
 * matches. Whoever controls an identity provider or directory entry with a
 * victim's email (a malicious IdP, a self-service directory field) would
 * otherwise become the victim, including an administrator. Linking happens
 * only through a session-bound Connect, an approved link request, or an
 * admin invite that never signed in (see core/auth-backend/src/external-login.ts
 * and docs: user-guide/guides/connect-sign-in-methods).
 *
 * This test fails when an email-linking switch comes back (in the external
 * login contract or any auth strategy config), when better-auth's account
 * creation stops going through the linking hook, or when better-auth is told
 * to trust a provider's email for implicit linking.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { z } from "zod";
import { authContract } from "../core/auth-common/src/rpc-contract.ts";
import { ldapConfigV5 } from "../plugins/auth-ldap-backend/src/index.ts";
import { samlConfigV4 } from "../plugins/auth-saml-backend/src/index.ts";
import { githubConfigV2 } from "../plugins/auth-github-backend/src/index.ts";

const ROOT = path.resolve(import.meta.dir, "..");
const EMAIL_LINKING_KEY = /link\w*by\w*email|email\w*link/i;

/**
 * An auth strategy plugin's entry module (`plugins/auth-*-backend/src/index.ts`)
 * holds its versioned config chain. The OLD versions there still declare
 * `linkExistingAccountsByEmail` so stored configs migrate (the current version
 * must not: see the test above). Nowhere else may name the field.
 */
const isAuthStrategyConfigModule = (file: string): boolean =>
  /^plugins\/auth-[\w-]+-backend\/src\/index\.ts$/.test(file);

const keysOf = (schema: z.ZodObject) => Object.keys(schema.shape);

describe("no email-based account linking", () => {
  it("upsertExternalUser takes no email-linking switch", () => {
    const input = z
      .instanceof(z.ZodObject)
      .parse(authContract.upsertExternalUser["~orpc"].inputSchema);
    expect(keysOf(input).filter((k) => EMAIL_LINKING_KEY.test(k))).toEqual([]);
  });

  it("no current auth strategy config has an email-linking setting", () => {
    for (const schema of [ldapConfigV5, samlConfigV4, githubConfigV2]) {
      expect(keysOf(schema).filter((k) => EMAIL_LINKING_KEY.test(k))).toEqual(
        [],
      );
    }
  });

  it("only auth strategy config chains mention linkExistingAccountsByEmail", () => {
    const offenders = [
      ...new Glob("{core,plugins}/*/src/**/*.{ts,tsx}").scanSync({ cwd: ROOT }),
    ]
      .filter((file) => !/\.(it\.)?test\.tsx?$/.test(file))
      .filter((file) => !file.includes("/generated/"))
      .filter((file) => !isAuthStrategyConfigModule(file))
      .filter((file) =>
        readFileSync(path.join(ROOT, file), "utf8").includes(
          "linkExistingAccountsByEmail",
        ),
      );
    expect(offenders).toEqual([]);
  });

  it("every better-auth account insert goes through the linking hook", () => {
    const source = readFileSync(
      path.join(ROOT, "core/auth-backend/src/index.ts"),
      "utf8",
    );
    expect(source).toMatch(
      /account:\s*\{\s*create:\s*\{[\s\S]*?before:[\s\S]*?socialLinking\.onAccountCreate\(/,
    );
    // Trusted providers would let better-auth link on the provider's email
    // claim alone; disabling the hook path would hide the decision.
    for (const file of new Glob("core/auth-backend/src/**/*.ts").scanSync({
      cwd: ROOT,
    })) {
      if (/\.(it\.)?test\.ts$/.test(file)) continue;
      const text = readFileSync(path.join(ROOT, file), "utf8");
      expect({ file, trusted: /trustedProviders\s*:/.test(text) }).toEqual({
        file,
        trusted: false,
      });
    }
  });
});
