import { describe, expect, test } from "bun:test";
import { defineAccessRule } from "@checkstack/common";
import { collectAnonymousUsableRuleIds } from "./plugin-manager";

// A fake contract is just a record of procedures; each procedure carries its
// metadata under `~orpc.meta`, exactly like a real oRPC contract procedure.
const proc = (userType: string, access_: ReturnType<typeof defineAccessRule>[]) => ({
  ["~orpc"]: { meta: { userType, access: access_ } },
});

const incidentRead = defineAccessRule({ plugin: { pluginId: "incident" }, label: "Incident", labelPlural: "Incidents", resource: "incident", level: "read", description: "" });
const incidentManage = defineAccessRule({ plugin: { pluginId: "incident" }, label: "Incident", labelPlural: "Incidents", resource: "incident", level: "manage", description: "" });
const catalogRead = defineAccessRule({ plugin: { pluginId: "catalog" }, label: "System", labelPlural: "Systems", resource: "system", level: "read", description: "" });

describe("collectAnonymousUsableRuleIds", () => {
  test("includes rules required by a public procedure (qualified id)", () => {
    const contracts = [
      { getIncidents: proc("public", [incidentRead]) },
      { listSystems: proc("public", [catalogRead]) },
    ];
    expect(collectAnonymousUsableRuleIds({ contracts, registeredRules: [] }).sort()).toEqual([
      "catalog.system.read",
      "incident.incident.read",
    ]);
  });

  test("excludes rules required only by authenticated/user procedures", () => {
    const contracts = [
      {
        createIncident: proc("authenticated", [incidentManage]),
        deleteIncident: proc("user", [incidentManage]),
      },
    ];
    expect(collectAnonymousUsableRuleIds({ contracts, registeredRules: [] })).toEqual([]);
  });

  test("a rule on BOTH a public and an authenticated procedure is usable", () => {
    const contracts = [
      {
        getIncidents: proc("public", [incidentRead]),
        createIncident: proc("authenticated", [incidentManage]),
      },
    ];
    // read is usable (public); manage is not (only authenticated).
    expect(collectAnonymousUsableRuleIds({ contracts, registeredRules: [] })).toEqual([
      "incident.incident.read",
    ]);
  });

  test("ignores procedures without metadata and anonymous-userType ones", () => {
    const contracts = [
      { notAProc: {} as unknown },
      // anonymous userType skips access checks entirely, so its rules are not
      // 'usable via grant' - they would never be consulted.
      { ping: proc("anonymous", [incidentRead]) },
    ];
    expect(collectAnonymousUsableRuleIds({ contracts, registeredRules: [] })).toEqual([]);
  });

  test("includes a registered isPublic rule that only a handler checks", () => {
    const registeredRules = [
      { id: "dashboards.published.read", isPublic: true },
      { id: "dashboards.dashboard.read" },
    ];
    expect(
      collectAnonymousUsableRuleIds({
        contracts: [{ getPublished: proc("public", []) }],
        registeredRules,
      }),
    ).toEqual(["dashboards.published.read"]);
  });
});
