import { describe, expect, it } from "bun:test";
import type { ProcedureMetadata } from "@checkstack/common";
import { integrationContract } from "./rpc-contract";

function metaFor(name: keyof typeof integrationContract): ProcedureMetadata {
  const procedure = integrationContract[name] as unknown as Record<string, unknown>;
  const orpc = procedure["~orpc"] as { meta?: ProcedureMetadata } | undefined;
  if (!orpc?.meta) throw new Error(`${String(name)} has no meta`);
  return orpc.meta;
}

function ruleIds(name: keyof typeof integrationContract): string[] {
  return (metaFor(name).access ?? []).map((rule) => `${rule.resource}.${rule.level}`);
}

describe("integration access levels", () => {
  it("lets a viewer list providers and connections (the preview is redacted)", () => {
    for (const name of ["listProviders", "listConnections", "getConnection"] as const) {
      expect(ruleIds(name)).toEqual(["integration.read"]);
    }
  });

  it("tests a saved connection at operate level", () => {
    expect(ruleIds("testConnection")).toEqual(["integration.operate"]);
  });

  it("keeps changing connections and anything that takes a raw config at manage", () => {
    for (const name of [
      "createConnection",
      "updateConnection",
      "deleteConnection",
      "testProviderConnection",
      "getConnectionOptions",
    ] as const) {
      expect(ruleIds(name)).toEqual(["integration.manage"]);
    }
  });
});
