import { describe, expect, it } from "bun:test";
import type { ProcedureMetadata } from "@checkstack/common";
import { logstreamContract } from "./rpc-contract";

function metaFor(name: keyof typeof logstreamContract): ProcedureMetadata {
  const procedure = logstreamContract[name] as unknown as Record<string, unknown>;
  const orpc = procedure["~orpc"] as { meta?: ProcedureMetadata } | undefined;
  if (!orpc?.meta) throw new Error(`${String(name)} has no meta`);
  return orpc.meta;
}

function ruleIds(name: keyof typeof logstreamContract): string[] {
  return (metaFor(name).access ?? []).map((rule) => `${rule.resource}.${rule.level}`);
}

describe("logstream access levels", () => {
  it("lets an operator mute a pattern, which is reversible and alert-only", () => {
    expect(ruleIds("setPatternMuted")).toEqual(["stream.operate"]);
  });

  it("keeps hiding a pattern and every configuration change at manage", () => {
    for (const name of [
      "createStream",
      "updateStream",
      "deleteStream",
      "setSystemLinks",
      "createPattern",
      "deletePattern",
      "setPatternHidden",
    ] as const) {
      expect(ruleIds(name)).toEqual(["stream.manage"]);
    }
  });
});
