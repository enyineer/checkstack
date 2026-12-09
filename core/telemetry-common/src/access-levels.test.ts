import { describe, expect, it } from "bun:test";
import type { ProcedureMetadata } from "@checkstack/common";
import { telemetryContract } from "./rpc-contract";

function metaFor(name: keyof typeof telemetryContract): ProcedureMetadata {
  const procedure = telemetryContract[name] as unknown as Record<string, unknown>;
  const orpc = procedure["~orpc"] as { meta?: ProcedureMetadata } | undefined;
  if (!orpc?.meta) throw new Error(`${String(name)} has no meta`);
  return orpc.meta;
}

function ruleIds(name: keyof typeof telemetryContract): string[] {
  return (metaFor(name).access ?? []).map((rule) => `${rule.resource}.${rule.level}`);
}

describe("telemetry access levels", () => {
  it("tests a source (saved or draft) at operate level", () => {
    expect(ruleIds("testSourceConfig")).toEqual(["source.operate"]);
    expect(ruleIds("testExistingSource")).toEqual(["source.operate"]);
  });

  it("keeps changing sources at manage", () => {
    for (const name of ["createSource", "updateSource", "deleteSource", "listBindableStreams"] as const) {
      expect(ruleIds(name)).toEqual(["source.manage"]);
    }
  });

  it("makes rotating an ingest credential an admin, global rule", () => {
    for (const name of ["rotatePushToken", "rotateWebhookSecret"] as const) {
      expect(ruleIds(name)).toEqual(["source-credential.manage"]);
      expect(metaFor(name).instanceAccess).toEqual({ global: true });
    }
  });
});
