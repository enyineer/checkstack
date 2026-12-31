import { describe, expect, it } from "bun:test";
import { consentScopeProblem, scopesAtWriteLevel } from "./mcp-consent";

const READ = "checkstack:read";
const NONE = "checkstack:write:none";
const SAFE = "checkstack:write:safe";
const ALL = "checkstack:write";
const LEVEL_SAFE = "checkstack:level:safe";
const LEVEL_ALL = "checkstack:level:all";
const MANAGE = "incident.incident.manage";
const OPERATE = "incident.incident.operate";
const VIEW = "incident.incident.read";

describe("scopesAtWriteLevel", () => {
  const scopes = [READ, NONE, SAFE, ALL, MANAGE, OPERATE, VIEW];
  it("leaves a read-only connection nothing that changes things", () => {
    expect(scopesAtWriteLevel({ scopes, level: "none" })).toEqual([READ, NONE, VIEW]);
  });
  it("keeps one marker and the named rules otherwise", () => {
    expect(scopesAtWriteLevel({ scopes, level: "non-destructive" })).toEqual([READ, SAFE, MANAGE, OPERATE, VIEW]);
    expect(scopesAtWriteLevel({ scopes, level: "all" })).toEqual([READ, ALL, MANAGE, OPERATE, VIEW]);
  });
});

describe("an app that names its rules and a level", () => {
  const scopes = [READ, NONE, LEVEL_SAFE, LEVEL_ALL, MANAGE];
  it("keeps its rules with the level that was chosen, and no other level", () => {
    expect(scopesAtWriteLevel({ scopes, level: "none" })).toEqual([READ, NONE]);
    expect(scopesAtWriteLevel({ scopes, level: "non-destructive" })).toEqual([READ, LEVEL_SAFE, MANAGE]);
    expect(scopesAtWriteLevel({ scopes, level: "all" })).toEqual([READ, LEVEL_ALL, MANAGE]);
  });
});

describe("consentScopeProblem", () => {
  it.each([
    [undefined],
    [""],
    [`${READ} ${MANAGE}`],
    [`${READ} ${NONE} ${OPERATE}`],
    [`${NONE} ${ALL}`],
    [`${SAFE} ${ALL}`],
    [`${LEVEL_SAFE} ${LEVEL_ALL} ${MANAGE}`],
    [`${LEVEL_SAFE} ${ALL}`],
    [`${NONE} ${LEVEL_ALL} ${MANAGE}`],
  ])("refuses %p", (scope) => {
    expect(consentScopeProblem({ scope })).toBeString();
  });
  it.each([[READ], [`openid ${READ} ${NONE}`], [`${READ} ${SAFE} ${MANAGE}`], [ALL], [`${READ} ${LEVEL_SAFE} ${MANAGE}`], [`${LEVEL_ALL} ${MANAGE}`]])(
    "accepts %p",
    (scope) => {
      expect(consentScopeProblem({ scope })).toBeUndefined();
    },
  );
});
