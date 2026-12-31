import { describe, expect, it } from "bun:test";
import type { ProcedureMetadata } from "@checkstack/common";
import { gitopsContract } from "./rpc-contract";

function metaFor(name: keyof typeof gitopsContract): ProcedureMetadata {
  const procedure = gitopsContract[name] as unknown as Record<string, unknown>;
  const orpc = procedure["~orpc"] as { meta?: ProcedureMetadata } | undefined;
  if (!orpc?.meta) throw new Error(`${String(name)} has no meta`);
  return orpc.meta;
}

function ruleIds(name: keyof typeof gitopsContract): string[] {
  return (metaFor(name).access ?? []).map((rule) => `${rule.resource}.${rule.level}`);
}

describe("gitops access levels", () => {
  it("lets an operator trigger a sync without editing providers", () => {
    expect(ruleIds("triggerSync")).toEqual(["provider.operate"]);
  });

  it("keeps changing providers and orphan decisions at manage", () => {
    for (const name of [
      "createProvider",
      "updateProvider",
      "deleteProvider",
      "confirmOrphanDeletion",
      "dismissOrphan",
    ] as const) {
      expect(ruleIds(name)).toEqual(["provider.manage"]);
    }
  });

  it("keeps listing providers at read", () => {
    expect(ruleIds("listProviders")).toEqual(["provider.read"]);
  });
});
