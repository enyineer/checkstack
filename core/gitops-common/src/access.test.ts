import { describe, expect, test } from "bun:test";
import type { ProcedureMetadata } from "@checkstack/common";
import { flattenAccessRules } from "@checkstack/common";
import { gitopsAccess } from "./access";
import { gitopsCapabilities } from "./capabilities";
import { gitopsContract } from "./rpc-contract";

function metaFor(procName: keyof typeof gitopsContract): ProcedureMetadata {
  const procedure = gitopsContract[procName] as unknown as Record<
    string,
    unknown
  >;
  const orpc = procedure["~orpc"] as { meta?: ProcedureMetadata } | undefined;
  if (!orpc?.meta) throw new Error(`${String(procName)} has no meta`);
  return orpc.meta;
}

/**
 * Guards the GitOps default-access policy: regular users must NOT see the
 * GitOps page by default (`provider.read` is not a default),
 * while the provenance-lock primitives every editor relies on stay on the
 * DEFAULT `provenance.read` rule - splitting them off `provider.read` is what
 * keeps editor lock indicators working when the page is admin-gated.
 */
describe("gitops default-access policy", () => {
  test("provider.read is NOT a default (page is admin-granted)", () => {
    expect(gitopsCapabilities.viewProvenance.rules).not.toContain(gitopsAccess.provider.read);
    expect(gitopsCapabilities.view.rules).toContain(gitopsAccess.provider.read);
  });

  test("provenance.read IS a default (editor lock indicators keep working)", () => {
    expect(gitopsCapabilities.viewProvenance.level).toBe("view");
    expect(gitopsCapabilities.viewProvenance.rules).toContain(gitopsAccess.provenance.read);
  });

  test("provenance.read is registered with the plugin system", () => {
    expect(flattenAccessRules(gitopsAccess)).toContain(gitopsAccess.provenance.read);
  });

  for (const procName of ["getProvenance", "listProvenance"] as const) {
    test(`${procName} is gated on provenance.read, not provider.read`, () => {
      const accessIds = (metaFor(procName).access ?? []).map((r) => r.id);
      expect(accessIds).toEqual([gitopsAccess.provenance.read.id]);
    });
  }
});
