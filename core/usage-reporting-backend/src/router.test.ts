import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { type RealUser } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import { pluginMetadata, USAGE_REPORTING_MANAGE_RULE_ID } from "@checkstack/usage-reporting-common";
import { canDecideFor, createUsageReportingRouter } from "./router";
import { createHarness, TEST_FACTS } from "./testing/harness";

const admin: RealUser = { type: "user", id: "a", accessRules: [USAGE_REPORTING_MANAGE_RULE_ID] };
const member: RealUser = { type: "user", id: "m", accessRules: [] };
const as = (user: RealUser) => ({ context: createMockRpcContext({ user, pluginMetadata }) });

function setup(options?: Parameters<typeof createHarness>[0]) {
  const harness = createHarness(options);
  const router = createUsageReportingRouter({ service: harness.service, recorder: harness.recorder });
  return { ...harness, router };
}

describe("canDecideFor", () => {
  it("accepts the manage rule and wildcard only", () => {
    expect(canDecideFor({ accessRules: ["*"] })).toBe(true);
    expect(canDecideFor({ accessRules: [USAGE_REPORTING_MANAGE_RULE_ID] })).toBe(true);
    expect(canDecideFor({ accessRules: ["catalog.system.read"] })).toBe(false);
    expect(canDecideFor({ accessRules: undefined })).toBe(false);
  });
});

describe("usage reporting router", () => {
  it("asks only admins to decide", async () => {
    const { router } = setup();
    expect((await call(router.getStatus, undefined, as(admin))).needsDecision).toBe(true);
    expect((await call(router.getStatus, undefined, as(member))).needsDecision).toBe(false);
  });

  it("setLevel stores the decision and stops asking", async () => {
    const { router } = setup();
    const status = await call(router.setLevel, { level: "usage" }, as(admin));
    expect(status).toMatchObject({ level: "usage", source: "admin", needsDecision: false });
    expect((await call(router.getStatus, undefined, as(admin))).level).toBe("usage");
  });

  it("rejects setLevel when the environment overrides it", async () => {
    const { router } = setup({ env: { CHECKSTACK_USAGE_REPORTING: "basic" } });
    await expect(call(router.setLevel, { level: "errors" }, as(admin))).rejects.toThrow(/environment/);
    const status = await call(router.getStatus, undefined, as(admin));
    expect(status).toMatchObject({ level: "basic", source: "environment", needsDecision: false });
  });

  it("DO_NOT_TRACK forces off", async () => {
    const { router } = setup({ env: { DO_NOT_TRACK: "1" } });
    expect((await call(router.getStatus, undefined, as(admin))).level).toBe("off");
  });

  it("preview is null while off and the report once opted in", async () => {
    const { router } = setup();
    expect((await call(router.previewReport, {}, as(admin))).report).toBeNull();
    await call(router.setLevel, { level: "basic" }, as(admin));
    const { report } = await call(router.previewReport, {}, as(admin));
    expect(report?.level).toBe("basic");
    expect(report?.installationId).toBe("5f1c5a5e-8f5b-4c1e-9f0e-2f9f3c0f8a11");
    expect(report?.usage).toBeUndefined();
  });

  it("preview for a level shows the payload before opting in, without changing anything", async () => {
    const { router } = setup();
    const { report } = await call(router.previewReport, { level: "usage" }, as(admin));
    expect(report?.level).toBe("usage");
    expect(report?.usage).toBeDefined();
    const status = await call(router.getStatus, undefined, as(admin));
    expect(status).toMatchObject({ level: "off", needsDecision: true });
    expect((await call(router.previewReport, {}, as(admin))).report).toBeNull();
  });

  it("recordUiEvents is a no-op below usage and counted at usage", async () => {
    const { router, recorder, store } = setup();
    const events = { routeViews: [{ routeId: "catalog.systems", count: 2 }] };
    await call(router.setLevel, { level: "basic" }, as(admin));
    expect(await call(router.recordUiEvents, events, as(member))).toEqual({ accepted: false });
    await call(router.setLevel, { level: "usage" }, as(admin));
    expect(await call(router.recordUiEvents, events, as(member))).toEqual({ accepted: true });
    await recorder.flush();
    expect([...store.counters.values()]).toEqual([2]);
  });

  it("recordUiEvents rejects ids outside the vocabulary", async () => {
    const { router } = setup();
    await call(router.setLevel, { level: "usage" }, as(admin));
    await expect(
      call(router.recordUiEvents, { routeViews: [{ routeId: "/systems/42?x=1", count: 1 }] }, as(member)),
    ).rejects.toThrow();
  });

  it("recordClientErrors only accepts at errors", async () => {
    const { router } = setup();
    const errors = [{ errorClass: "TypeError", locationHash: "0123456789abcdef", pluginId: "catalog", count: 1 }];
    await call(router.setLevel, { level: "usage" }, as(admin));
    expect(await call(router.recordClientErrors, { errors }, as(member))).toEqual({ accepted: false });
    await call(router.setLevel, { level: "errors" }, as(admin));
    expect(await call(router.recordClientErrors, { errors }, as(member))).toEqual({ accepted: true });
  });

  it("asks again after a new release major following a decline", async () => {
    const first = setup({ releaseVersion: "1.2.0" });
    await call(first.router.setLevel, { level: "off" }, as(admin));
    expect((await call(first.router.getStatus, undefined, as(admin))).needsDecision).toBe(false);
    // Same store, newer major.
    const { createUsageReportingService } = await import("./service");
    const later = createUsageReportingService({
      store: first.store,
      env: first.usageEnv,
      releaseVersion: "2.0.0",
      registry: first.registry,
      loadFacts: async () => TEST_FACTS,
      recorder: first.recorder,
    });
    expect((await later.getStatus({ canDecide: true })).needsDecision).toBe(true);
  });
});
