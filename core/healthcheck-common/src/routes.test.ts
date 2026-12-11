import { describe, expect, it } from "bun:test";
import {
  healthChecksIndexLegacyTarget,
  healthcheckLegacyRedirects,
  healthcheckRoutes,
} from "./routes";
import { healthCheckSettingsPage } from "./settings";
import { healthCheckContract } from "./rpc-contract";

describe("health check settings page", () => {
  it("is served at /settings/health-checks", () => {
    expect(healthcheckRoutes.routes.healthChecks.fullPath).toBe(
      "/settings/health-checks",
    );
  });

  it("gates notification defaults on the procedure that writes them", () => {
    const section = healthCheckSettingsPage.sections.find(
      (candidate) => candidate.id === "notification-defaults",
    );
    expect(section?.gate).toEqual({
      procedure: healthCheckContract.setPlatformNotificationDefaults,
    });
    expect(healthCheckSettingsPage.keywords).toContain("notification defaults");
  });
});

describe("healthChecksIndexLegacyTarget", () => {
  it("sends the former Configure tab to Settings", () => {
    expect(
      healthChecksIndexLegacyTarget({ search: new URLSearchParams("tab=configure") }),
    ).toBe("/settings/health-checks");
  });

  it("leaves every other query to the index", () => {
    expect(
      healthChecksIndexLegacyTarget({ search: new URLSearchParams("tab=runs") }),
    ).toBeUndefined();
    expect(healthChecksIndexLegacyTarget({ search: new URLSearchParams("") })).toBeUndefined();
  });
});

describe("healthcheckLegacyRedirects", () => {
  const byFrom = (from: string) => {
    const found = healthcheckLegacyRedirects.find((candidate) => candidate.from === from);
    if (!found) throw new Error(`no legacy redirect from ${from}`);
    return found;
  };
  const redirect = byFrom("/healthcheck/config");

  it("moves a check's run history under Monitors > Health checks (N6)", () => {
    expect(
      byFrom("/systems/:systemId/health-checks/:configurationId").to({
        params: { systemId: "s1", configurationId: "c1" },
        search: new URLSearchParams(""),
      }),
    ).toBe("/health-checks/c1/systems/s1");
    expect(
      byFrom("/systems/:systemId/health-checks/:configurationId/runs/:runId").to({
        params: { systemId: "s1", configurationId: "c1", runId: "r1" },
        search: new URLSearchParams(""),
      }),
    ).toBe("/health-checks/c1/systems/s1/runs/r1");
  });
  it("keeps the pre-IA index URL and its query", () => {
    expect(redirect.from).toBe("/healthcheck/config");
    expect(redirect.to({ params: {}, search: new URLSearchParams("action=create") })).toBe(
      "/health-checks?action=create",
    );
    expect(redirect.to({ params: {}, search: new URLSearchParams("") })).toBe("/health-checks");
  });

  it("sends the pre-IA Configure tab to Settings", () => {
    expect(redirect.to({ params: {}, search: new URLSearchParams("tab=configure") })).toBe(
      "/settings/health-checks",
    );
  });
});
