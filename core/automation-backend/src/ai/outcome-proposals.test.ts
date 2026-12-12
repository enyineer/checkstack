import { describe, expect, mock, test } from "bun:test";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import type { AutomationDefinition } from "@checkstack/automation-common";
import { stubRpcClient } from "@checkstack/test-utils-backend";
import { createAutomationProposeTool } from "./automation-propose";
import { createAutomationUpdateTool } from "./automation-update";
import {
  describeTarget,
  outcomeConditionSentence,
  outcomeTriggerSentence,
  triggerTargetDiff,
} from "./outcome-summary";

const principal: AuthUser = {
  type: "user",
  id: "u1",
  accessRules: ["automation.automation.manage"],
};

const OUTCOME_ID = "healthcheck.system_becomes_unhealthy";

const outcomeDefinition = (target: object = { groups: ["grp_pay"] }, behavior = "each") =>
  ({
    name: "Page on payments outage",
    triggers: [{ event: OUTCOME_ID, target, behavior, for: { minutes: 5 } }],
    conditions: [
      {
        not: {
          outcome: {
            id: "maintenance.system_in_maintenance",
            target: { groups: ["grp_pay"] },
          },
        },
      },
    ],
    actions: [],
    mode: "single",
    concurrency_scope: "automation",
    max_runs: 10,
  }) as unknown as AutomationDefinition;

const PREVIEW = {
  available: true,
  systems: [],
  systemCount: 14,
  truncated: false,
  hiddenCount: 0,
  dimensions: [
    {
      dimension: "groups",
      role: "include",
      ids: ["grp_pay"],
      systemCount: 14,
      unknownIds: [],
      summary: "Include group Payments: 14 systems.",
      names: [{ id: "grp_pay", name: "Payments" }],
    },
    {
      dimension: "environments",
      role: "scope",
      ids: ["env_prod"],
      systemCount: 20,
      unknownIds: [],
      summary: "Limit to environment prod: 20 systems linked.",
      names: [{ id: "env_prod", name: "prod" }],
    },
  ],
  environmentScope: { include: ["env_prod"], exclude: [] },
  issues: [],
};

function client({
  validateDefinition,
  getAutomation,
}: {
  validateDefinition: ReturnType<typeof mock>;
  getAutomation?: ReturnType<typeof mock>;
}): RpcClient {
  return stubRpcClient({
    forPlugin: () => ({
      validateDefinition,
      getAutomation,
      getBindableApplications: mock(() => Promise.resolve([{ id: "app-test", name: "Test" }])),
      listActions: mock(() => Promise.resolve({ items: [] })),
      listConnectionSummaries: mock(() => Promise.resolve([])),
      listOutcomes: mock(() =>
        Promise.resolve({
          items: [
            {
              qualifiedId: OUTCOME_ID,
              label: "System becomes unhealthy",
              conditionLabel: "System is unhealthy",
            },
            {
              qualifiedId: "maintenance.system_in_maintenance",
              label: "System enters maintenance",
              conditionLabel: "System is in maintenance",
            },
          ],
        }),
      ),
      previewTarget: mock(() => Promise.resolve(PREVIEW)),
    }),
  });
}

describe("outcome sentences", () => {
  test("a trigger reads as a sentence with target names, environment and count", () => {
    expect(
      outcomeTriggerSentence({
        label: "System becomes unhealthy",
        behavior: "each",
        targetText: describeTarget(PREVIEW as Parameters<typeof describeTarget>[0]),
        forDuration: { minutes: 5 },
      }),
    ).toBe("When any system in group Payments (prod, 14 systems) becomes unhealthy for 5 minutes");
  });

  test("behaviour first / all and exclusions read naturally", () => {
    const text = describeTarget({
      dimensions: [
        { ...PREVIEW.dimensions[0]! },
        {
          dimension: "systems",
          role: "exclude",
          ids: ["s1", "s2"],
          systemCount: 1,
          unknownIds: [],
          summary: "",
          names: [{ id: "s1", name: "Legacy" }],
        },
      ],
      systemCount: 13,
      hiddenCount: 2,
    } as Parameters<typeof describeTarget>[0]);
    expect(text).toBe(
      "group Payments (13 systems, 2 hidden from you), except systems Legacy, 1 other",
    );
    expect(
      outcomeTriggerSentence({ label: "System becomes unhealthy", behavior: "all", targetText: "group X (3 systems)" }),
    ).toBe("When every system in group X (3 systems) become unhealthy");
    expect(
      outcomeConditionSentence({
        conditionLabel: "System is in maintenance",
        match: "any",
        negated: true,
        targetText: "group X (3 systems)",
      }),
    ).toBe("Only if no system in group X (3 systems) is in maintenance");
  });

  test("update diffs the target and behavior of each trigger", () => {
    const diff = triggerTargetDiff({
      before: outcomeDefinition({ groups: ["grp_pay"] }, "each"),
      after: outcomeDefinition({ groups: ["grp_pay", "grp_web"] }, "first"),
    });
    expect(diff.map((d) => d.path).toSorted()).toEqual([
      "definition.triggers[0].behavior",
      "definition.triggers[0].target.groups[1]",
    ]);
  });
});

describe("automation.propose with outcomes", () => {
  test("a valid draft gets a sentence summary and its warnings, and nothing is created", async () => {
    const validateDefinition = mock(() =>
      Promise.resolve({
        valid: true,
        errors: [],
        warnings: [
          { path: ["triggers", 0, "behavior"], message: "Behavior all over 30 instances rarely fires." },
        ],
      }),
    );
    const preview = await createAutomationProposeTool().dryRun!({
      input: { name: "Payments outage", definition: outcomeDefinition(), runAs: "app-test" },
      principal,
      rpcClient: client({ validateDefinition }),
    });
    expect(preview.summary).toContain(
      "When any system in group Payments (prod, 14 systems) becomes unhealthy for 5 minutes.",
    );
    expect(preview.summary).toContain(
      "Only if no system in group Payments (prod, 14 systems) is in maintenance.",
    );
    expect(preview.summary).toContain("Warnings: triggers.0.behavior: Behavior all");
  });

  test("an invalid draft (unreadable target, wrong dimension) is rejected with every issue", async () => {
    const errors = [
      {
        path: ["triggers", 0, "target", "groups", 0],
        message: 'You cannot read group "grp_pay"',
      },
      {
        path: ["triggers", 0, "target", "teams"],
        message: "This outcome cannot be targeted by teams.",
      },
    ];
    const validateDefinition = mock(() => Promise.resolve({ valid: false, errors }));
    let thrown: unknown;
    try {
      await createAutomationProposeTool().dryRun!({
        input: { name: "Bad", definition: outcomeDefinition(), runAs: "app-test" },
        principal,
        rpcClient: client({ validateDefinition }),
      });
    } catch (error) {
      thrown = error;
    }
    expect(String(thrown)).toMatch(/invalid/i);
    expect(JSON.stringify(thrown)).toContain("You cannot read group");
    expect(JSON.stringify(thrown)).toContain("cannot be targeted by teams");
  });
});

describe("automation.update with outcomes", () => {
  test("the proposal diffs target / behavior and reads as a sentence", async () => {
    const existing = {
      id: "a1",
      name: "Payments outage",
      definition: outcomeDefinition({ groups: ["grp_pay"] }, "each"),
    };
    const preview = await createAutomationUpdateTool().dryRun!({
      input: { id: "a1", definition: outcomeDefinition({ groups: ["grp_pay"] }, "first") },
      principal,
      rpcClient: client({
        validateDefinition: mock(() => Promise.resolve({ valid: true, errors: [] })),
        getAutomation: mock(() => Promise.resolve(existing)),
      }),
    });
    expect(preview.diff?.some((d) => d.path === "definition.triggers[0].behavior")).toBe(true);
    expect(preview.summary).toContain("When the first system in group Payments");
  });
});
