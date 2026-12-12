import { describe, expect, it } from "bun:test";
import type { ProcedureMetadata } from "@checkstack/common";
import { automationContract } from "./rpc-contract";

function metaFor(name: keyof typeof automationContract): ProcedureMetadata {
  const procedure = automationContract[name] as unknown as Record<string, unknown>;
  const orpc = procedure["~orpc"] as { meta?: ProcedureMetadata } | undefined;
  if (!orpc?.meta) throw new Error(`${String(name)} has no meta`);
  return orpc.meta;
}

function ruleIds(name: keyof typeof automationContract): string[] {
  return (metaFor(name).access ?? []).map((rule) => `${rule.resource}.${rule.level}`);
}

describe("automation access levels", () => {
  it("lets an operator run and cancel runs without editing the automation", () => {
    expect(ruleIds("manualRun")).toEqual(["automation.operate"]);
    expect(ruleIds("cancelRun")).toEqual(["automation.operate"]);
  });

  it("keeps testing a script at manage because it runs user code", () => {
    expect(ruleIds("testScript")).toEqual(["automation.manage"]);
  });

  it("keeps changing automations at manage", () => {
    for (const name of [
      "createAutomation",
      "updateAutomation",
      "deleteAutomation",
      "toggleAutomation",
    ] as const) {
      expect(ruleIds(name)).toEqual(["automation.manage"]);
    }
  });

  it("keeps the template playground at read", () => {
    expect(ruleIds("renderTemplate")).toEqual(["automation.read"]);
  });
});
