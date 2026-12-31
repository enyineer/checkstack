import { runAsProblems } from "@checkstack/automation-backend-api";
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import { describe, expect, test } from "bun:test";
import {
  createOncallActions,
  firstOnCallUser,
  onCallTriggers,
} from "./automations";

describe("on-call automation surface", () => {
  test("registers the trigger and action ids the docs promise", () => {
    expect(onCallTriggers.map((t) => t.id).toSorted()).toEqual([
      "on_call_changed",
      "page_acknowledged",
      "page_declined",
      "page_escalated",
      "page_expired",
      "page_opened",
    ]);
    expect(
      createOncallActions()
        .map((a) => a.id)
        .toSorted(),
    ).toEqual(["assign_problem", "page_system"]);
  });

  test("every trigger is backed by a hook", () => {
    for (const trigger of onCallTriggers) expect(trigger.hook).toBeDefined();
  });

  test("on_call_changed needs the schedule, with or without attached systems", async () => {
    const trigger = onCallTriggers.find((t) => t.id === "on_call_changed");
    const problems = (accessRules: string[], systemIds: string[]) =>
      runAsProblems({
        runAsAccess: fakeRunAsAccess({ accessRules }),
        requires:
          trigger?.reads?.({ payload: { scheduleId: "sch-1", systemIds } }) ?? [],
      });
    expect(await problems(["catalog.system.read"], [])).toHaveLength(1);
    expect(await problems(["oncall.schedule.read"], [])).toEqual([]);
    expect(await problems(["oncall.schedule.read"], ["sys-1"])).toHaveLength(1);
  });

  test("alert triggers need the rule to see on-call alerts", () => {
    const pages = onCallTriggers.filter((t) => t.id.startsWith("page_"));
    expect(pages).toHaveLength(5);
    for (const trigger of pages) {
      expect(trigger.requiredAccessRules?.map((rule) => rule.qualifiedId)).toEqual([
        "oncall.page.read",
      ]);
    }
  });

  test("firstOnCallUser skips shifts with no Checkstack user", () => {
    expect(
      firstOnCallUser({
        current: [
          { user: { userId: null, name: "External" } },
          { user: { userId: "u2", name: "Bea" } },
        ],
      }),
    ).toEqual({ userId: "u2", name: "Bea" });
    expect(firstOnCallUser({ current: [] })).toBeNull();
  });

  test("page_system pages through the RPC as the run's service account and reports failures", async () => {
    const [pageSystem] = createOncallActions();
    const calls: unknown[] = [];
    const ok = await pageSystem!.execute({
      config: { systemId: "s1", message: "m", problemId: "p" },
      rpcClient: {
        forPlugin: () => ({
          pageSystem: async (input: unknown) => {
            calls.push(input);
            return { pageId: "pg", created: true };
          },
        }),
      },
      logger: { info: () => {} },
    } as never);
    expect(ok).toMatchObject({ ok: true, externalId: "pg" });
    expect(calls).toEqual([{ systemId: "s1", message: "m", problemId: "p" }]);
    const failed = await pageSystem!.execute({
      config: { systemId: "s1" },
      rpcClient: {
        forPlugin: () => ({
          pageSystem: async () => {
            throw new Error("nobody on call");
          },
        }),
      },
      logger: { info: () => {} },
    } as never);
    expect(failed).toMatchObject({ ok: false, error: "nobody on call" });
  });

  test("assign_problem makes the first on-call person the responder", async () => {
    const assign = createOncallActions()[1]!;
    const set: unknown[] = [];
    const rpcClient = {
      forPlugin: (api: { name?: string }) => ({
        getProblem: async () => ({ systemId: "s1", title: "T" }),
        whoIsOnCallForSystem: async () => ({
          current: [{ user: { userId: "u9", name: "Nine" } }],
          unknownReason: null,
        }),
        setProblemResponder: async (input: unknown) => {
          set.push(input);
        },
        api,
      }),
    };
    const result = await assign.execute({
      config: { problemId: "p1" },
      rpcClient,
      logger: { info: () => {} },
    } as never);
    expect(result).toMatchObject({ ok: true, externalId: "u9" });
    expect(set).toEqual([{ id: "p1", userId: "u9" }]);
    const none = await assign.execute({
      config: { problemId: "p1" },
      rpcClient: {
        forPlugin: () => ({
          getProblem: async () => ({ systemId: "s1" }),
          whoIsOnCallForSystem: async () => ({
            current: [],
            unknownReason: "provider missing",
          }),
        }),
      },
      logger: { info: () => {} },
    } as never);
    expect(none).toMatchObject({ ok: false, error: "provider missing" });
  });
});
