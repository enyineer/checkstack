import { describe, expect, it } from "bun:test";
import { consentScopeProblem, scopesAtWriteLevel } from "./mcp-consent";

const READ = "checkstack:read";
const NONE = "checkstack:write:none";
const SAFE = "checkstack:write:safe";
const ALL = "checkstack:write";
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

describe("consentScopeProblem", () => {
  it.each([
    [undefined],
    [""],
    [`${READ} ${MANAGE}`],
    [`${READ} ${NONE} ${OPERATE}`],
    [`${NONE} ${ALL}`],
    [`${SAFE} ${ALL}`],
  ])("refuses %p", (scope) => {
    expect(consentScopeProblem({ scope })).toBeString();
  });
  it.each([[READ], [`openid ${READ} ${NONE}`], [`${READ} ${SAFE} ${MANAGE}`], [ALL]])(
    "accepts %p",
    (scope) => {
      expect(consentScopeProblem({ scope })).toBeUndefined();
    },
  );
});
