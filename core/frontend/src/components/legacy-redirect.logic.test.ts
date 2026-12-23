import { describe, expect, it } from "bun:test";
import { buildRedirectRules } from "@checkstack/frontend-api/host";
import {
  redirectLocation,
  uniqueRedirectRules,
} from "./legacy-redirect.logic";

const rules = buildRedirectRules({
  routes: [
    {
      id: "incident.detail",
      pluginId: "incident",
      path: "/incidents/:incidentId",
      legacy: ["/incident/:incidentId"],
    },
    {
      id: "auth.settings",
      pluginId: "auth",
      path: "/settings/access",
      legacy: ["/auth/settings"],
    },
  ],
  pluginRedirects: [
    {
      pluginId: "auth",
      redirect: {
        from: "/auth/settings",
        to: ({ search }) =>
          search.get("tab") === "teams"
            ? "/settings/access/teams"
            : "/settings/access",
      },
    },
  ],
});

describe("uniqueRedirectRules", () => {
  it("keeps one rule per old path, preferring the function redirect", () => {
    const unique = uniqueRedirectRules({ rules });
    const authRules = unique.filter((rule) => rule.path === "/auth/settings");
    expect(authRules).toHaveLength(1);
    expect(authRules[0]?.source).toBe("plugin");
    expect(unique.map((rule) => rule.path).toSorted()).toEqual([
      "/auth/settings",
      "/incident/:incidentId",
    ]);
  });
});

describe("redirectLocation", () => {
  const incidentRule = rules.find(
    (rule) => rule.path === "/incident/:incidentId",
  );
  if (!incidentRule) throw new Error("incident rule missing");

  it("fills params and preserves the query and hash", () => {
    expect(
      redirectLocation({
        rule: incidentRule,
        params: { incidentId: "inc-1" },
        search: "?tab=updates&x=1",
        hash: "#latest",
      }),
    ).toBe("/incidents/inc-1?tab=updates&x=1#latest");
  });

  it("ignores undefined params from the router", () => {
    expect(
      redirectLocation({
        rule: incidentRule,
        params: { incidentId: "inc-2", "*": undefined },
        search: "",
        hash: "",
      }),
    ).toBe("/incidents/inc-2");
  });

  it("lets a function redirect read the query", () => {
    const [authRule] = uniqueRedirectRules({ rules }).filter(
      (rule) => rule.path === "/auth/settings",
    );
    if (!authRule) throw new Error("auth rule missing");
    expect(
      redirectLocation({
        rule: authRule,
        params: {},
        search: "?tab=teams",
        hash: "",
      }),
    ).toBe("/settings/access/teams");
  });
});
