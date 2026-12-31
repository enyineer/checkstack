import { describe, expect, it } from "bun:test";
import { createDefaultFilterRegistry } from "@checkstack/template-engine";
import { EMPTY_READ_SCOPE, type ReadScope } from "@checkstack/common";
import { automationAccess, automationResourceTypes } from "@checkstack/automation-common";
import {
  ARTIFACT_REFS_SCOPE_KEY,
  artifactRowOf,
  bindArtifact,
  readScopeCovers,
  resolveArtifactKey,
  resolveArtifactReadScope,
  resolveFindArtifactKeys,
  resolveFindArtifactSource,
  unbindArtifact,
} from "./find-artifact";

const filters = createDefaultFilterRegistry();

type ResolveInput = Parameters<
  Parameters<typeof resolveArtifactReadScope>[0]["resolveReadScope"]
>[0];

/** A stand-in for the auth service: team grants on auto-team only. */
function authWithTeamGrant(calls: ResolveInput[]) {
  return async (input: ResolveInput): Promise<ReadScope> => {
    calls.push(input);
    return input.hasGlobalAccess
      ? { kind: "all", except: [] }
      : { kind: "ids", ids: input.userId === "app-team" ? ["auto-team"] : [] };
  };
}

describe("resolveArtifactReadScope (who may read another automation's artifacts)", () => {
  it("global rule: reads every automation", async () => {
    const calls: ResolveInput[] = [];
    const scope = await resolveArtifactReadScope({
      principal: {
        kind: "application",
        id: "app-global",
        accessRules: [automationAccess.read.qualifiedId],
      },
      resolveReadScope: authWithTeamGrant(calls),
    });
    expect(scope).toEqual({ kind: "all", except: [] });
    expect(calls[0]).toEqual({
      userId: "app-global",
      userType: "application",
      objectType: automationResourceTypes.automation,
      action: "read",
      hasGlobalAccess: true,
    });
  });

  it("team grant: reads only the granted automations", async () => {
    const scope = await resolveArtifactReadScope({
      principal: { kind: "application", id: "app-team", accessRules: [] },
      resolveReadScope: authWithTeamGrant([]),
    });
    expect(readScopeCovers({ scope, id: "auto-team" })).toBe(true);
    expect(readScopeCovers({ scope, id: "auto-other" })).toBe(false);
  });

  it("neither: reads nothing", async () => {
    const scope = await resolveArtifactReadScope({
      principal: { kind: "application", id: "app-none", accessRules: ["catalog.system.read"] },
      resolveReadScope: authWithTeamGrant([]),
    });
    expect(scope).toEqual(EMPTY_READ_SCOPE);
  });

  it("service: reads everything without asking the auth service", async () => {
    const calls: ResolveInput[] = [];
    const scope = await resolveArtifactReadScope({
      principal: { kind: "service" },
      resolveReadScope: authWithTeamGrant(calls),
    });
    expect(scope).toEqual({ kind: "all", except: [] });
    expect(calls).toEqual([]);
  });

  it("no principal reads nothing; an auth error is not an answer", async () => {
    expect(
      await resolveArtifactReadScope({
        principal: { kind: "none" },
        resolveReadScope: authWithTeamGrant([]),
      }),
    ).toEqual(EMPTY_READ_SCOPE);
    await expect(
      resolveArtifactReadScope({
        principal: {
          kind: "application",
          id: "app-global",
          accessRules: [automationAccess.read.qualifiedId],
        },
        resolveReadScope: async () => {
          throw new Error("auth down");
        },
      }),
    ).rejects.toThrow("auth down");
  });
});

describe("resolveFindArtifactSource", () => {
  const teamScope: ReadScope = { kind: "ids", ids: ["auto-team"] };

  it("this automation never consults the read scope", async () => {
    let asked = false;
    const result = await resolveFindArtifactSource({
      from: "this_automation",
      ownAutomationId: "auto-1",
      readScope: async () => {
        asked = true;
        return EMPTY_READ_SCOPE;
      },
    });
    expect(result).toEqual({
      source: { kind: "automation", automationId: "auto-1" },
      description: "this automation",
    });
    expect(asked).toBe(false);
  });

  it("any automation searches within the read scope", async () => {
    const result = await resolveFindArtifactSource({
      from: "any_automation",
      ownAutomationId: "auto-1",
      readScope: async () => teamScope,
    });
    expect(result).toEqual({
      source: { kind: "scope", scope: teamScope },
      description: "every automation the run-as account can read",
    });
  });

  it("one automation needs read access to it", async () => {
    expect(
      await resolveFindArtifactSource({
        from: "auto-team",
        ownAutomationId: "auto-1",
        readScope: async () => teamScope,
      }),
    ).toEqual({
      source: { kind: "automation", automationId: "auto-team" },
      description: "automation auto-team",
    });
    const denied = await resolveFindArtifactSource({
      from: "auto-other",
      ownAutomationId: "auto-1",
      readScope: async () => teamScope,
    });
    expect("problem" in denied && denied.problem).toContain("cannot read automation");
  });
});

describe("resolveFindArtifactKeys", () => {
  const scope = {
    subject: { systems: ["sys-1", "sys-2"] },
    trigger: { payload: { issueKey: "OPS-7", empty: "", keys: ["a", 2] } },
  };

  it("omitted key matches any key", () => {
    expect(resolveFindArtifactKeys({ key: undefined, scope, filters })).toEqual({
      keys: undefined,
      description: "any key",
    });
  });

  it("subject matches this run's systems, and nothing without one", () => {
    expect(resolveFindArtifactKeys({ key: "subject", scope, filters })).toMatchObject({
      keys: ["sys-1", "sys-2"],
    });
    expect(resolveFindArtifactKeys({ key: " subject ", scope: {}, filters })).toMatchObject({
      keys: [],
    });
  });

  it("renders a template, keeping a whole expression's list", () => {
    expect(
      resolveFindArtifactKeys({ key: "{{ trigger.payload.issueKey }}", scope, filters }),
    ).toEqual({ keys: ["OPS-7"], description: "key OPS-7" });
    expect(
      resolveFindArtifactKeys({ key: "{{ trigger.payload.keys }}", scope, filters }),
    ).toMatchObject({ keys: ["a", "2"] });
    expect(
      resolveFindArtifactKeys({ key: "issue-{{ trigger.payload.issueKey }}", scope, filters }),
    ).toMatchObject({ keys: ["issue-OPS-7"] });
  });

  it("an empty render is a problem, never 'any key'", () => {
    const result = resolveFindArtifactKeys({
      key: "{{ trigger.payload.empty }}",
      scope,
      filters,
    });
    expect("problem" in result && result.problem).toContain("rendered to nothing");
  });
});

describe("resolveArtifactKey (artifact identity)", () => {
  it("explicit key, else the single subject system, else the context key, else none", () => {
    const one = { subject: { systems: ["sys-1"] } };
    const many = { subject: { systems: ["a", "b"] } };
    expect(resolveArtifactKey({ explicit: "OPS-1", scope: one, contextKey: "c" })).toBe("OPS-1");
    expect(resolveArtifactKey({ explicit: " ", scope: one, contextKey: "c" })).toBe("sys-1");
    expect(resolveArtifactKey({ explicit: undefined, scope: many, contextKey: "c" })).toBe("c");
    expect(resolveArtifactKey({ explicit: undefined, scope: {}, contextKey: null })).toBeNull();
  });
});

describe("artifact bindings and row refs", () => {
  it("binds, remembers the row, and unbinds", () => {
    const scope: Record<string, unknown> = { artifacts: { other: { x: 1 } } };
    bindArtifact({
      scope,
      actionId: "open_issue",
      localName: "issue",
      data: { issueKey: "OPS-1" },
      ref: { artifactId: "art-1", automationId: "auto-1" },
    });
    expect(scope.artifacts).toEqual({
      other: { x: 1 },
      open_issue: { issue: { issueKey: "OPS-1" } },
    });
    expect(artifactRowOf({ scope, actionId: "open_issue", localName: "issue" })).toEqual({
      artifactId: "art-1",
      automationId: "auto-1",
    });
    // The refs live outside `artifacts`, so templates and ai_analyze never see them.
    expect(Object.keys(scope)).toContain(ARTIFACT_REFS_SCOPE_KEY);

    unbindArtifact({ scope, actionId: "open_issue", localName: "issue" });
    expect(scope.artifacts).toEqual({ other: { x: 1 }, open_issue: {} });
    expect(artifactRowOf({ scope, actionId: "open_issue", localName: "issue" })).toBeUndefined();
  });

  it("rebinding without a row forgets the old row", () => {
    const scope: Record<string, unknown> = {};
    bindArtifact({
      scope,
      actionId: "a",
      localName: "issue",
      data: 1,
      ref: { artifactId: "art-1", automationId: "auto-1" },
    });
    bindArtifact({ scope, actionId: "a", localName: "issue", data: 2 });
    expect(artifactRowOf({ scope, actionId: "a", localName: "issue" })).toBeUndefined();
  });
});
