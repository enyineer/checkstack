import { describe, it, expect } from "bun:test";
import { healthStatusAlertType } from "@checkstack/healthcheck-common";
import { buildHealthTransitionNotification } from "./health-notification-content";

describe("buildHealthTransitionNotification", () => {
  const base = {
    systemId: "sys-1",
    systemName: "Payments API",
    configurationId: "cfg-9",
    checkName: "HTTP 200 probe",
    newStatus: "unhealthy" as const,
  };

  it("names the failing check in the body for an unhealthy transition", () => {
    const payload = buildHealthTransitionNotification({
      ...base,
      transition: "escalation",
    });
    expect(payload.body).toContain('Health check **"HTTP 200 probe"**');
    expect(payload.body).toContain("**Payments API**");
    expect(payload.importance).toBe("critical");
  });

  it("names the failing check for a degraded transition", () => {
    const payload = buildHealthTransitionNotification({
      ...base,
      newStatus: "degraded",
      transition: "escalation",
    });
    expect(payload.body).toContain('Health check **"HTTP 200 probe"**');
    expect(payload.importance).toBe("warning");
  });

  it("pushes a healthcheck.healthcheck subject alongside the system subject", () => {
    const payload = buildHealthTransitionNotification({
      ...base,
      transition: "escalation",
    });
    const subjects = payload.subjects ?? [];
    expect(subjects).toHaveLength(2);
    expect(subjects[0]).toMatchObject({
      kind: "catalog.system",
      id: "sys-1",
      name: "Payments API",
    });
    expect(subjects[1]).toMatchObject({
      kind: "healthcheck.healthcheck",
      id: "cfg-9",
      name: "HTTP 200 probe",
      status: "unhealthy",
    });
    // Check subject deep-links to its run history.
    expect(subjects[1]?.url).toContain("sys-1");
    expect(subjects[1]?.url).toContain("cfg-9");
  });

  it("falls back to the configuration id when no name is resolved", () => {
    const payload = buildHealthTransitionNotification({
      ...base,
      checkName: "cfg-9",
      transition: "escalation",
    });
    expect(payload.body).toContain('Health check **"cfg-9"**');
    expect((payload.subjects ?? [])[1]).toMatchObject({ name: "cfg-9" });
  });

  it("qualifies the body with the environment name when env-scoped", () => {
    const payload = buildHealthTransitionNotification({
      ...base,
      transition: "escalation",
      environmentId: "env-prod",
      environmentName: "Production",
    });
    expect(payload.body).toContain("in environment **Production**");
    expect(payload.title).toContain("(Production)");
  });

  it("carries the origin environment id for an env-scoped transition", () => {
    const payload = buildHealthTransitionNotification({
      ...base,
      transition: "escalation",
      environmentId: "env-prod",
      environmentName: "Production",
    });
    // The status-page fan-out reads this to drop the change for a page that does
    // not publish env-prod.
    expect(payload.originEnvironmentId).toBe("env-prod");
  });

  it("omits the origin environment id for a system-rollup transition", () => {
    const payload = buildHealthTransitionNotification({
      ...base,
      transition: "escalation",
    });
    // No environmentId => a whole-system rollup; it must reach every page that
    // surfaces the system regardless of environment.
    expect(payload.originEnvironmentId).toBeUndefined();
  });

  it("stays system-level and omits the check subject on recovery", () => {
    const payload = buildHealthTransitionNotification({
      ...base,
      newStatus: "healthy",
      transition: "recovery",
    });
    expect(payload.body).not.toContain("Health check **");
    expect(payload.importance).toBe("info");
    const subjects = payload.subjects ?? [];
    expect(subjects).toHaveLength(1);
    expect(subjects[0]).toMatchObject({ kind: "catalog.system" });
  });

  it("is dispatched about the CHECK, with the system as its parent for this event", () => {
    for (const transition of ["escalation", "recovery"] as const) {
      const payload = buildHealthTransitionNotification({
        ...base,
        newStatus: transition === "recovery" ? "healthy" : "unhealthy",
        transition,
      });
      expect(payload.alertTypeId).toBe(healthStatusAlertType.alertTypeId);
      expect(payload.alertTypeId).toBe("healthcheck.health");
      // Followers of the check hear it on every system; followers of the
      // system (or its groups) hear it for this system only.
      expect(payload.about).toEqual([
        {
          targetTypeId: "healthcheck.check",
          resourceKey: "cfg-9",
          parents: [{ targetTypeId: "catalog.system", resourceKey: "sys-1" }],
        },
      ]);
    }
  });
});
