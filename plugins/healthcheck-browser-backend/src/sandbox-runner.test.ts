import { describe, expect, it } from "bun:test";
import { sandboxPolicySchema } from "@checkstack/common";
import {
  EventCollector,
  buildBrowserSandboxPolicy,
  outcomeFromProcess,
  resolveWorkerReadOnlyPaths,
} from "./sandbox-runner";
import { passingFinal } from "./testing/fakes";

describe("buildBrowserSandboxPolicy", () => {
  const policy = sandboxPolicySchema.parse(
    buildBrowserSandboxPolicy({ denyCidrs: ["169.254.0.0/16", "10.9.0.0/16"] }),
  );

  it("is always fail-closed and enabled", () => {
    expect(policy.enabled).toBe(true);
    expect(policy.onUnavailable).toBe("fail");
  });

  it("opens the network except the blocked ranges (the same as the HTTP check)", () => {
    expect(policy.network).toMatchObject({
      mode: "unrestricted",
      denyLinkLocalAndMetadata: true,
      denyCidrs: ["169.254.0.0/16", "10.9.0.0/16"],
    });
  });

  it("confines the filesystem and leaves room for a browser's processes", () => {
    expect(policy.filesystem.mode).toBe("scratch-only");
    expect(policy.resources.maxProcesses).toBeGreaterThanOrEqual(1024);
    expect(policy.resources.maxOpenFiles).toBeGreaterThanOrEqual(8192);
  });
});

describe("outcomeFromProcess", () => {
  const finished = (extra: object = {}) => ({
    kind: "finished" as const,
    exitCode: 0,
    timedOut: false,
    outputExceeded: false,
    stderr: "",
    sandbox: {} as never,
    ...extra,
  });

  it("returns the worker's own report when it sent one", () => {
    const events = new EventCollector();
    const final = passingFinal({ steps: [] });
    events.accept({ event: final });
    expect(
      outcomeFromProcess({ result: finished(), events, durationMs: 5, aborted: false }),
    ).toMatchObject({ kind: "final" });
  });

  it("names the running step when the budget killed the worker", () => {
    const events = new EventCollector();
    events.accept({ event: { t: "stepStart", id: "login", type: "click" } });
    const outcome = outcomeFromProcess({
      result: finished({ timedOut: true, exitCode: null }),
      events,
      durationMs: 1,
      aborted: false,
    });
    expect(outcome).toMatchObject({ kind: "died", reason: "timeout", lastStepId: "login" });
  });

  it("a crash carries the stderr tail; an abort and an output flood are told apart", () => {
    const events = new EventCollector();
    const crashed = outcomeFromProcess({
      result: finished({ exitCode: 139, stderr: "line1\nSegmentation fault" }),
      events,
      durationMs: 1,
      aborted: false,
    });
    expect(crashed).toMatchObject({ kind: "died", reason: "crashed" });
    if (crashed.kind === "died") expect(crashed.message).toContain("Segmentation fault");
    expect(
      outcomeFromProcess({ result: finished(), events, durationMs: 1, aborted: true }),
    ).toMatchObject({ reason: "aborted" });
    expect(
      outcomeFromProcess({ result: finished({ outputExceeded: true }), events, durationMs: 1, aborted: false }),
    ).toMatchObject({ reason: "output_exceeded" });
  });
});

describe("resolveWorkerReadOnlyPaths", () => {
  it("binds the worker directory, both Playwright packages and the browser's directory", () => {
    const resolved = resolveWorkerReadOnlyPaths({
      executablePath: "/opt/chrome/chrome",
      resolve: (specifier) =>
        specifier === "playwright-core"
          ? import.meta.resolve("playwright-core").replace("file://", "")
          : import.meta.resolve("playwright/test").replace("file://", ""),
    });
    expect(resolved.paths).toContain("/opt/chrome");
    expect(resolved.paths.some((path) => path.endsWith("/src/worker"))).toBe(true);
    expect(resolved.paths.some((path) => path.endsWith("/playwright-core"))).toBe(true);
    expect(resolved.paths.some((path) => path.endsWith("/playwright"))).toBe(true);
  });
});
