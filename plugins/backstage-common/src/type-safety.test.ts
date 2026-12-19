import { describe, expect, it } from "bun:test";

import type { BackstageEntityRef, BackstageImportConfig } from "./index";

/**
 * Type-level test (`.claude/rules/type-safety.md`): the Backstage contracts are
 * typed from their schemas/constants, so a shape outside them does not compile.
 */
describe("backstage type safety", () => {
  it("rejects a missing required field on a parsed entity ref", () => {
    // @ts-expect-error - a BackstageEntityRef needs all of kind, namespace, name.
    const bad: BackstageEntityRef = { kind: "component", namespace: "default" };
    expect(bad).toBeDefined();
  });

  it("rejects a non-boolean team toggle on the import config", () => {
    const config: BackstageImportConfig = {
      catalogUrl: "https://backstage.example.com",
      authToken: "token",
      namespaces: ["default"],
      kinds: ["component"],
      createTeamPerOwnerGroup: true,
      syncIntervalSeconds: 300,
    };
    // @ts-expect-error - createTeamPerOwnerGroup is a boolean.
    const bad: BackstageImportConfig = { ...config, createTeamPerOwnerGroup: "yes" };
    expect(bad).toBeDefined();
  });
});
