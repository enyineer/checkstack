import { describe, expect, it } from "bun:test";
import {
  issueStatusForEnvironment,
  resolveEnvironmentStatus,
  resolveSystemStatus,
} from "./system-status";

describe("resolveSystemStatus", () => {
  it("is the worst of the issue verdict and the measured health", () => {
    expect(resolveSystemStatus({ issueStatus: "down", healthStatus: "up" })).toBe("down");
    expect(resolveSystemStatus({ issueStatus: "degraded", healthStatus: "up" })).toBe("degraded");
    expect(resolveSystemStatus({ issueStatus: null, healthStatus: "down" })).toBe("down");
    expect(resolveSystemStatus({ issueStatus: "degraded", healthStatus: "down" })).toBe("down");
  });

  it("is up for healthy checks without a problem issue (minor incidents are neutral)", () => {
    expect(resolveSystemStatus({ issueStatus: null, healthStatus: "up" })).toBe("up");
  });

  it("a major incident with no checks is down, not no data", () => {
    expect(resolveSystemStatus({ issueStatus: "down", healthStatus: "nodata" })).toBe("down");
    expect(resolveSystemStatus({ issueStatus: "down", healthStatus: undefined })).toBe("down");
  });

  it("is no data only when nothing is known", () => {
    expect(resolveSystemStatus({ issueStatus: null, healthStatus: "nodata" })).toBe("nodata");
    expect(resolveSystemStatus({ issueStatus: null, healthStatus: undefined })).toBe("nodata");
    expect(resolveSystemStatus({ issueStatus: undefined })).toBe("nodata");
  });

  it("maintenance beats no data and up", () => {
    expect(resolveSystemStatus({ issueStatus: "maintenance", healthStatus: "nodata" })).toBe("maintenance");
    expect(resolveSystemStatus({ issueStatus: "maintenance", healthStatus: "up" })).toBe("maintenance");
  });
});

describe("environment status", () => {
  const issues = [
    { environmentId: "prod", status: "degraded" as const },
    { environmentId: null, status: "maintenance" as const },
    { environmentId: "staging", status: null },
  ];

  it("applies an environment's own issues plus the system-wide ones", () => {
    expect(issueStatusForEnvironment({ environmentId: "prod", issues })).toBe("degraded");
    expect(issueStatusForEnvironment({ environmentId: "staging", issues })).toBe("maintenance");
    expect(issueStatusForEnvironment({ environmentId: "dev", issues: [] })).toBeNull();
  });

  it("a system-wide major incident turns every environment down", () => {
    const wide = [{ environmentId: null, status: "down" as const }];
    expect(resolveEnvironmentStatus({ environmentId: "prod", healthStatus: "up", issues: wide })).toBe("down");
    expect(resolveEnvironmentStatus({ environmentId: "staging", healthStatus: "up", issues: wide })).toBe("down");
  });

  it("an environment-scoped issue leaves the others alone", () => {
    const scoped = [{ environmentId: "prod", status: "down" as const }];
    expect(resolveEnvironmentStatus({ environmentId: "prod", healthStatus: "up", issues: scoped })).toBe("down");
    expect(resolveEnvironmentStatus({ environmentId: "staging", healthStatus: "up", issues: scoped })).toBe("up");
  });
});
