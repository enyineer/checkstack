import { describe, expect, it } from "bun:test";
import type { ProcedureMetadata } from "@checkstack/common";
import { scriptPackagesContract } from "./rpc-contract";

function metaFor(name: keyof typeof scriptPackagesContract): ProcedureMetadata {
  const procedure = scriptPackagesContract[name] as unknown as Record<string, unknown>;
  const orpc = procedure["~orpc"] as { meta?: ProcedureMetadata } | undefined;
  if (!orpc?.meta) throw new Error(`${String(name)} has no meta`);
  return orpc.meta;
}

function ruleIds(name: keyof typeof scriptPackagesContract): string[] {
  return (metaFor(name).access ?? []).map((rule) => `${rule.resource}.${rule.level}`);
}

describe("script-packages access levels", () => {
  it("lets a viewer read every state the settings page shows", () => {
    for (const name of [
      "listPackages",
      "getRegistryConfig",
      "getSizeCapConfig",
      "getStorageConfig",
      "listStorageBackends",
      "getStorageMigrationState",
      "getBlobGcState",
      "getAuditState",
      "listSatelliteSyncState",
    ] as const) {
      expect(ruleIds(name)).toEqual(["script-packages.read"]);
    }
  });

  it("keeps every change and the registry-facing search at manage", () => {
    for (const name of [
      "addPackage",
      "removePackage",
      "setPackageEnabled",
      "searchPackages",
      "getPackageVersions",
      "setRegistryConfig",
      "installNow",
      "setSizeCapConfig",
      "setStorageBackend",
      "migrateStorage",
      "gcBlobs",
      "auditNow",
    ] as const) {
      expect(ruleIds(name)).toEqual(["script-packages.manage"]);
    }
  });

  it("keeps the sandbox policy on its own admin rule for read and write", () => {
    expect(ruleIds("getSandboxPolicy")).toEqual(["script-sandbox.manage"]);
    expect(ruleIds("setSandboxPolicy")).toEqual(["script-sandbox.manage"]);
  });

  it("never returns a registry token to a reader", () => {
    // The DTO carries only `hasAuthToken`, so reading it needs no manage rule.
    const shape = Object.keys(
      (
        (scriptPackagesContract.getRegistryConfig as unknown as {
          "~orpc": { outputSchema?: { shape?: Record<string, unknown> } };
        })["~orpc"].outputSchema?.shape ?? {}
      ),
    );
    expect(shape).toContain("hasAuthToken");
    expect(shape).not.toContain("authToken");
  });
});
