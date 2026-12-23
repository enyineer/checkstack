import { describe, expect, it } from "bun:test";
import {
  defineResource,
  definePluginMetadata,
  type ProcedureWithMeta, testPluginMetadata } from "@checkstack/common";
import {
  defineContributedTourChapter,
  defineTourChapter,
  defineTourStepContribution,
  resolveContributedChapters,
  type TourChapterDef,
} from "@checkstack/tips-common";
import { resolveChapterAccess, type TeamFetchers } from "./chapter-access";

const plugin = definePluginMetadata(testPluginMetadata({ pluginId: "demo" }));
const access = defineResource({
  plugin: { pluginId: "demo" },
  id: "widget", label: "Widget", labelPlural: "Widgets", levels: {
    read: { description: "r" },
    operate: { description: "o" },
    manage: { description: "m" },
  } }).rules;
const proc = (
  rule: typeof access.read,
  instanceAccess?: ProcedureWithMeta["~orpc"]["meta"]["instanceAccess"],
): ProcedureWithMeta => ({
  "~orpc": {
    meta: {
      userType: "user",
      operationType: "mutation",
      access: [rule],
      instanceAccess,
    },
  },
});
const step = (id: string) => ({ id, title: id, text: "Do it." });

const chapter: TourChapterDef = defineTourChapter({
  plugin,
  id: "widgets",
  title: "Widgets",
  promise: "p",
  order: 1,
  since: "1",
  levels: [
    { level: "view", gate: proc(access.read, { by: "listFilter" }), promise: "p", steps: [step("a"), step("b")] },
    {
      level: "edit",
      gate: proc(access.manage, { by: "create", teamIdParam: "teamId", idField: "id" }),
      promise: "p",
      steps: [step("c")],
    },
  ],
});

const noTeam: TeamFetchers = {
  canCreate: async () => false,
  accessibleTypes: async () => [],
};

const levelOf = async (props: {
  rules: string[];
  team?: Partial<TeamFetchers>;
}) =>
  (
    await resolveChapterAccess({
      chapters: [chapter],
      grantedRuleIds: props.rules,
      team: { ...noTeam, ...props.team },
    })
  ).get(chapter.id)?.level;

describe("resolveChapterAccess (server verdict, team-aware)", () => {
  it("global-rule holder", async () => {
    expect(await levelOf({ rules: ["demo.widget.manage"] })).toBe("edit");
    expect(await levelOf({ rules: ["demo.widget.read"] })).toBe("view");
  });

  it("team-grant holder only (viewer on one object)", async () => {
    const level = await levelOf({
      rules: [],
      team: { accessibleTypes: async () => ["demo.widget"] },
    });
    expect(level).toBe("view");
  });

  it("neither a rule nor a grant", async () => {
    expect(await levelOf({ rules: [] })).toBeUndefined();
  });

  it("team creator grant lifts the person to the edit level", async () => {
    const level = await levelOf({
      rules: [],
      team: { canCreate: async () => true },
    });
    expect(level).toBe("edit");
  });

  it("asks auth once per distinct question", async () => {
    let calls = 0;
    await resolveChapterAccess({
      chapters: [chapter, { ...chapter, id: "demo.other" }],
      grantedRuleIds: [],
      team: {
        canCreate: async () => false,
        accessibleTypes: async () => {
          calls += 1;
          return [];
        },
      },
    });
    expect(calls).toBe(1);
  });
});

describe("First steps: steps contributed by other plugins, gated per step", () => {
  const other = defineResource({ plugin: { pluginId: "gadgets" }, id: "gadget", label: "Gadget", labelPlural: "Gadgets", levels: { read: { description: "r" }, manage: { description: "m" } } }).rules;
  const createWidget = proc(access.manage, {
    by: "create", teamIdParam: "teamId", idField: "id",
  });
  const createGadget = proc(other.manage, {
    by: "create", teamIdParam: "teamId", idField: "id",
  });
  const personal: ProcedureWithMeta = {
    "~orpc": { meta: { userType: "user", operationType: "query", access: [] } },
  };
  const base = defineContributedTourChapter({
    plugin,
    key: "first-steps",
    title: "First steps",
    promise: "p",
    order: 1,
    since: "1",
  });
  const contribution = ({
    id,
    order,
    gate,
  }: {
    id: string;
    order: number;
    gate: ProcedureWithMeta;
  }) =>
    defineTourStepContribution({
      chapter: base.id,
      order,
      step: { id, title: id, text: "Do it.", gate },
    });
  // Contributed out of order on purpose.
  const steps = [
    contribution({ id: "connect", order: 30, gate: personal }),
    contribution({ id: "gadget", order: 20, gate: createGadget }),
    contribution({ id: "widget", order: 10, gate: createWidget }),
  ];
  const [assembled] = resolveContributedChapters({ chapters: [base], steps });

  const stepIdsFor = async (props: {
    rules: string[];
    team?: Partial<TeamFetchers>;
  }) =>
    (
      await resolveChapterAccess({
        chapters: assembled ? [assembled] : [],
        grantedRuleIds: props.rules,
        team: { ...noTeam, ...props.team },
      })
    )
      .get(base.id)
      ?.steps.map((step) => step.id);

  it("orders steps by `order`, not by registration", () => {
    expect(assembled?.levels[0]?.steps.map((step) => step.id)).toEqual([
      "widget",
      "gadget",
      "connect",
    ]);
  });

  it("global-rule holder sees the steps of the features they can use", async () => {
    expect(await stepIdsFor({ rules: ["demo.widget.manage"] })).toEqual([
      "widget",
      "connect",
    ]);
  });

  it("team creator grant sees the step of that feature only", async () => {
    expect(
      await stepIdsFor({
        rules: [],
        team: {
          canCreate: async ({ objectType }) => objectType === "gadgets.gadget",
        },
      }),
    ).toEqual(["gadget", "connect"]);
  });

  it("a team viewer with no create grant only gets the personal step", async () => {
    expect(
      await stepIdsFor({
        rules: [],
        team: { accessibleTypes: async () => ["demo.widget"] },
      }),
    ).toEqual(["connect"]);
  });

  it("the chapter exists for everyone through the personal step, and for nobody without any usable step", async () => {
    const [onlyGated] = resolveContributedChapters({
      chapters: [base],
      steps: steps.filter((entry) => entry.step.id !== "connect"),
    });
    const none = await resolveChapterAccess({
      chapters: onlyGated ? [onlyGated] : [],
      grantedRuleIds: [],
      team: noTeam,
    });
    expect(none.has(base.id)).toBe(false);
  });

  it("a chapter whose contributing plugins are all absent does not exist", () => {
    expect(resolveContributedChapters({ chapters: [base], steps: [] })).toEqual([]);
  });
});
