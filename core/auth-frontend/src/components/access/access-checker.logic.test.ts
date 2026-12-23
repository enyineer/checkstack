import { describe, expect, it } from "bun:test";
import {
  availablePrincipalTypes,
  buildCheckerResultModel,
  buildExplainInput,
  describeTarget,
  EMPTY_CHECKER_FORM,
  formFromSearchParams,
} from "./access-checker.logic";

describe("availablePrincipalTypes", () => {
  it("needs roles.read for anything and the matching read rule for people and teams", () => {
    const all = { canReadUsers: true, canReadTeams: true, canListApplications: true };
    expect(availablePrincipalTypes({ ...all, canReadRoles: false })).toEqual({
      user: false,
      application: false,
      team: false,
      role: false,
      guest: false,
    });
    expect(
      availablePrincipalTypes({
        canReadRoles: true,
        canReadUsers: false,
        canReadTeams: false,
        canListApplications: true,
      }),
    ).toEqual({ user: false, application: false, team: false, role: true, guest: true });
    expect(availablePrincipalTypes({ ...all, canReadRoles: true })).toEqual({
      user: true,
      application: true,
      team: true,
      role: true,
      guest: true,
    });
    // Applications also need the rule that lists them.
    expect(
      availablePrincipalTypes({ ...all, canReadRoles: true, canListApplications: false })
        .application,
    ).toBe(false);
  });
});

describe("buildExplainInput", () => {
  it("lists what is missing", () => {
    const request = buildExplainInput({ form: EMPTY_CHECKER_FORM });
    expect(request).toEqual({
      ok: false,
      missing: ["Choose a user.", "Choose a capability."],
    });
  });

  it("builds a capability question", () => {
    expect(
      buildExplainInput({
        form: { ...EMPTY_CHECKER_FORM, principalId: "u1", capabilityId: "incident.respond" },
      }),
    ).toEqual({
      ok: true,
      input: {
        principal: { type: "user", id: "u1" },
        target: { capabilityId: "incident.respond" },
      },
    });
  });

  it("builds an object question for a team and needs no id for a guest", () => {
    expect(
      buildExplainInput({
        form: {
          ...EMPTY_CHECKER_FORM,
          principalType: "team",
          principalId: "t1",
          targetKind: "object",
          objectType: "catalog.system",
          objectId: "s1",
          action: "manage",
        },
      }),
    ).toEqual({
      ok: true,
      input: {
        principal: { type: "team", id: "t1" },
        target: { objectType: "catalog.system", objectId: "s1", action: "manage" },
      },
    });
    const guest = buildExplainInput({
      form: {
        ...EMPTY_CHECKER_FORM,
        principalType: "guest",
        capabilityId: "incident.view",
      },
    });
    expect(guest.ok && guest.input.principal).toEqual({ type: "guest" });
  });

  it("asks for both the object type and the object", () => {
    const request = buildExplainInput({
      form: { ...EMPTY_CHECKER_FORM, principalType: "guest", targetKind: "object" },
    });
    expect(request).toEqual({
      ok: false,
      missing: ["Choose a type of object.", "Choose the object."],
    });
  });
});

describe("buildCheckerResultModel", () => {
  it("shows an allow with its sources", () => {
    const model = buildCheckerResultModel({
      output: {
        allowed: true,
        summary: "Ana can.",
        sources: [{ kind: "role", label: "Role Responder", detail: "Grants it." }],
        blockers: [],
      },
    });
    expect(model.tone).toBe("allowed");
    expect(model.sources).toHaveLength(1);
    expect(model.cheapestFix).toBeUndefined();
  });

  it("shows a denial with the cheapest fix and the other options", () => {
    const model = buildCheckerResultModel({
      output: {
        allowed: false,
        summary: "Ana cannot.",
        sources: [],
        blockers: [{ kind: "no-role", label: "No role", detail: "Nothing grants it." }],
        missing: {
          cheapestFix: "Give Ana Responder.",
          options: [
            { label: "Give Ana Responder.", detail: "Role." },
            { label: "Make her team Responder.", detail: "Team." },
          ],
        },
      },
    });
    expect(model.tone).toBe("denied");
    expect(model.cheapestFix).toBe("Give Ana Responder.");
    expect(model.otherOptions).toEqual([{ label: "Make her team Responder.", detail: "Team." }]);
  });

  it("collects the raw rule ids once, for the collapsed Advanced section only", () => {
    const model = buildCheckerResultModel({
      output: {
        allowed: false,
        summary: "Guests cannot.",
        sources: [],
        blockers: [
          { kind: "missing-rule", label: "Missing", detail: "Human words.", advanced: "Rule incident.incident.read." },
        ],
        missing: {
          cheapestFix: "Enable it.",
          options: [
            { label: "Enable", detail: "Enable it.", advanced: "Rule incident.incident.read." },
          ],
        },
      },
    });
    expect(model.advanced).toEqual(["Rule incident.incident.read."]);
    expect(model.summary).not.toContain("incident.incident.read");
  });
});

describe("describeTarget and prefill", () => {
  it("describes each target kind", () => {
    expect(describeTarget({ target: { capabilityId: "incident.respond" }, capabilityTitle: "Respond to incidents" })).toBe(
      'Hold the capability "Respond to incidents"',
    );
    expect(describeTarget({ target: { procedure: "incident.resolveIncident" } })).toBe(
      "Call incident.resolveIncident",
    );
    expect(
      describeTarget({
        target: { objectType: "catalog.system", objectId: "s1", action: "manage" },
        objectName: "Checkout",
        objectTypeLabel: "System",
      }),
    ).toBe("Change Checkout (System)");
    // Never an id: neutral words when the names are not known.
    expect(describeTarget({ target: { capabilityId: "incident.respond" } })).toBe("Hold this capability");
    expect(
      describeTarget({ target: { objectType: "catalog.system", objectId: "s1", action: "read" } }),
    ).toBe("See this resource");
  });

  it("reads a prefill from the URL and ignores junk", () => {
    expect(
      formFromSearchParams({
        search: new URLSearchParams("principal=user&id=u1&capability=incident.respond"),
      }),
    ).toEqual({
      principalType: "user",
      principalId: "u1",
      targetKind: "capability",
      capabilityId: "incident.respond",
    });
    expect(
      formFromSearchParams({
        search: new URLSearchParams("principal=hacker&objectType=catalog.system&objectId=s&action=nope"),
      }),
    ).toEqual({ targetKind: "object", objectType: "catalog.system", objectId: "s" });
  });
});
