import { teamGrantTypes } from "./gate";
import { describe, expect, it } from "bun:test";
import { defineAccessRule } from "./access-utils";
import {
  decideProcedureAccess,
  planProcedureAccess,
  type ProcedureAccessFacts,
} from "./procedure-access";
import type { ProcedureWithMeta } from "./procedure-gate";

const meta = { pluginId: "demo" } as const;
const read = defineAccessRule({
  plugin: meta, label: "Widget", labelPlural: "Widgets",
  resource: "widget",
  level: "read",
  description: "View widgets",
});

function procedure(m: Record<string, unknown>): ProcedureWithMeta {
  return { "~orpc": { meta: m } } as unknown as ProcedureWithMeta;
}

const signedIn: ProcedureAccessFacts = { rulesLoading: false, isAuthenticated: true };
const guest: ProcedureAccessFacts = { rulesLoading: false, isAuthenticated: false };

function verdict({
  proc,
  rules = [],
  facts,
  input,
}: {
  proc: ProcedureWithMeta;
  rules?: string[];
  facts: ProcedureAccessFacts;
  input?: unknown;
}) {
  const plan = planProcedureAccess({
    procedure: proc,
    input,
    accessRules: rules,
    rulesLoading: facts.rulesLoading,
    isAuthenticated: facts.isAuthenticated,
  });
  return { plan, verdict: decideProcedureAccess({ plan, facts }) };
}

describe("procedure access (shared by the real access API and test personas)", () => {
  it("decides a ruleless signed-in-only procedure by user type, never throwing", () => {
    const proc = procedure({ userType: "user", access: [] });
    expect(verdict({ proc, facts: guest }).verdict.allowed).toBe(false);
    expect(verdict({ proc, facts: signedIn }).verdict).toEqual({
      loading: false,
      allowed: true,
      viaGlobalRule: true,
    });
  });

  it("admits a guest to a ruleless public procedure", () => {
    const proc = procedure({ userType: "public", access: [] });
    expect(verdict({ proc, facts: guest }).verdict.allowed).toBe(true);
  });

  it("refuses a guest a signed-in-only procedure even with the rule", () => {
    const proc = procedure({ userType: "authenticated", access: [read] });
    expect(verdict({ proc, rules: [read.qualifiedId], facts: guest }).verdict.allowed).toBe(
      false,
    );
  });

  it("is loading while the rules load for a signed-in-only procedure", () => {
    const proc = procedure({ userType: "user", access: [read] });
    expect(
      verdict({ proc, facts: { rulesLoading: true, isAuthenticated: false } }).verdict,
    ).toEqual({ loading: true, allowed: false });
  });

  it("allows a global rule holder without asking for team facts", () => {
    const proc = procedure({
      userType: "user",
      access: [read],
      instanceAccess: { by: "id", idParam: "id" },
    });
    const { plan, verdict: v } = verdict({
      proc,
      rules: [read.qualifiedId],
      facts: signedIn,
      input: { id: "w1" },
    });
    expect(plan.fetch).toEqual({});
    expect(v).toEqual({ loading: false, allowed: true, viaGlobalRule: true });
  });

  it("asks for and uses the team grant on the instance of an id-gated procedure", () => {
    const proc = procedure({
      userType: "user",
      access: [read],
      instanceAccess: { by: "id", idParam: "id" },
    });
    const { plan } = verdict({ proc, facts: signedIn, input: { id: "w1" } });
    expect(plan.fetch.accessibleIds).toEqual({
      objectType: "demo.widget",
      resourceIds: ["w1"],
      action: "read",
    });
    expect(
      decideProcedureAccess({
        plan,
        facts: { ...signedIn, accessibleIds: { loading: false, value: ["w1"] } },
      }),
    ).toEqual({ loading: false, allowed: true, viaGlobalRule: false });
    expect(
      decideProcedureAccess({
        plan,
        facts: { ...signedIn, accessibleIds: { loading: false, value: [] } },
      }).allowed,
    ).toBe(false);
  });

  it("gates a listFilter read on a team grant on any object of the type", () => {
    const proc = procedure({
      userType: "user",
      access: [read],
      instanceAccess: { by: "listFilter" },
    });
    const { plan } = verdict({ proc, facts: signedIn });
    expect(plan.fetch).toEqual({ teamGrants: true });
    expect(
      decideProcedureAccess({
        plan,
        facts: {
          ...signedIn,
          teamGrants: { loading: false, value: teamGrantTypes({ read: ["demo.widget"] }) },
        },
      }),
    ).toEqual({ loading: false, allowed: true, viaGlobalRule: false });
    // A creator with no object has nothing to list: the server answers 403.
    expect(
      decideProcedureAccess({
        plan,
        facts: {
          ...signedIn,
          teamGrants: { loading: false, value: teamGrantTypes({ create: ["demo.widget"] }) },
        },
      }).allowed,
    ).toBe(false);
  });

  it("opens a type-scoped utility to a role at its level and to a creator", () => {
    const proc = procedure({
      userType: "user",
      access: [read],
      instanceAccess: { by: "type" },
    });
    const { plan } = verdict({ proc, facts: signedIn });
    const allowed = (grants: Parameters<typeof teamGrantTypes>[0]) =>
      decideProcedureAccess({
        plan,
        facts: { ...signedIn, teamGrants: { loading: false, value: teamGrantTypes(grants) } },
      }).allowed;
    expect(allowed({ read: ["demo.widget"] })).toBe(true);
    expect(allowed({ create: ["demo.widget"] })).toBe(true);
    expect(allowed({})).toBe(false);
  });

  it("never asks a guest for team facts", () => {
    const proc = procedure({
      userType: "public",
      access: [read],
      instanceAccess: { by: "id", idParam: "id" },
    });
    expect(verdict({ proc, facts: guest, input: { id: "w1" } }).plan.fetch).toEqual({});
  });
});
