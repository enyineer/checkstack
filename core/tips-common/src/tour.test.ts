import { describe, expect, it, spyOn } from "bun:test";
import {
  defineResource,
  definePluginMetadata,
  type ProcedureWithMeta, testPluginMetadata } from "@checkstack/common";
import {
  defineContributedTourChapter,
  defineTourChapter,
  defineTourContribution,
  defineTourStepContribution,
  resolveContributedChapters,
  type TourContribution,
} from "./tour";
import { sanitizeTourContribution } from "./tour-sanitize";
import {
  accessFingerprint,
  buildTourSearch,
  canonicalChapterId,
  isViewOnly,
  stepsAtLevel,
  computeNewForYou,
  highestUsableLevel,
  pickWelcomeChapters,
  snoozeUntil,
  type TourProgressRecord,
  type UsableChapter,
} from "./tour-logic";

const plugin = definePluginMetadata(testPluginMetadata({ pluginId: "demo" }));
const access = defineResource({ plugin: { pluginId: "demo" }, id: "widget", label: "Widget", labelPlural: "Widgets", levels: { read: { description: "r" }, manage: { description: "m" } } }).rules;
const gate = (rule: typeof access.read): ProcedureWithMeta => ({
  "~orpc": {
    meta: { userType: "user", operationType: "query", access: [rule] },
  },
});
const step = (id: string) => ({ id, title: `Step ${id}`, text: "Do the thing." });

function chapter({
  key = "things",
  version = 1,
  order = 1,
}: { key?: string; version?: number; order?: number } = {}) {
  return defineTourChapter({
    plugin,
    id: key,
    title: "Things",
    promise: "Use things.",
    order,
    version,
    since: "1.0.0",
    levels: [
      {
        level: "view",
        gate: gate(access.read),
        promise: "Follow things.",
        steps: [step("a"), step("b")],
      },
      {
        level: "edit",
        gate: gate(access.manage),
        promise: "Build things.",
        steps: [step("a"), step("b"), step("c")],
      },
    ],
  });
}

describe("defineTourChapter", () => {
  it("qualifies the id with the plugin", () => {
    expect(chapter().id).toBe("demo.things");
  });

  it("rejects bad shapes at module load", () => {
    expect(() => chapter({ key: "Bad Key" })).toThrow();
    expect(() =>
      defineTourChapter({
        plugin,
        id: "one-step",
        title: "t",
        promise: "p",
        order: 1,
        since: "1",
        levels: [
          { level: "view", gate: gate(access.read), promise: "p", steps: [step("a")] },
        ],
      }),
    ).toThrow(/2 to 4 steps/);
    expect(() =>
      defineTourChapter({
        plugin,
        id: "dash",
        title: "t",
        promise: "p",
        order: 1,
        since: "1",
        levels: [
          {
            level: "view",
            gate: gate(access.read),
            promise: "p",
            steps: [
              { id: "a", title: "a", text: "bad — dash" },
              step("b"),
            ],
          },
        ],
      }),
    ).toThrow(/em dash/);
  });

  it("rejects duplicate chapter ids and empty exemption reasons", () => {
    expect(() =>
      defineTourContribution({ chapters: [chapter(), chapter()] }),
    ).toThrow(/Duplicate/);
  });
});

describe("highestUsableLevel", () => {
  it("shows the highest passing level, or nothing", () => {
    const c = chapter();
    expect(highestUsableLevel({ chapter: c, verdicts: {} })).toBeUndefined();
    expect(highestUsableLevel({ chapter: c, verdicts: { view: true } })).toBe("view");
    expect(
      highestUsableLevel({ chapter: c, verdicts: { view: true, edit: true } }),
    ).toBe("edit");
    // A team editor with no global view rule still reaches the chapter.
    expect(highestUsableLevel({ chapter: c, verdicts: { edit: true } })).toBe("edit");
  });
});

describe("pickWelcomeChapters", () => {
  it("caps at six and leads with first steps", () => {
    const usable: UsableChapter[] = Array.from({ length: 9 }, (_, index) => ({
      chapter: chapter({ key: `c${index}`, order: index }),
      level: "view" as const,
    }));
    usable.push({
      chapter: defineTourChapter({
        plugin: definePluginMetadata(testPluginMetadata({ pluginId: "tips" })),
        id: "first-steps",
        title: "First steps",
        promise: "p",
        order: 99,
        since: "1",
        levels: [
          { level: "admin", gate: gate(access.manage), promise: "p", steps: [step("a"), step("b")] },
        ],
      }),
      level: "admin" as const,
    });
    const picked = pickWelcomeChapters({ usable });
    expect(picked).toHaveLength(6);
    expect(picked[0]?.chapter.id).toBe("tips.first-steps");
  });

  it("has no minimum: shows only the chapters the person can use", () => {
    const usable: UsableChapter[] = [
      { chapter: chapter({ key: "only", order: 1 }), level: "view" as const },
    ];
    expect(pickWelcomeChapters({ usable })).toHaveLength(1);
    expect(pickWelcomeChapters({ usable: [] })).toHaveLength(0);
  });
});

describe("computeNewForYou before the baseline (UX re-check N7)", () => {
  it("counts nothing as new for a brand-new user, however many chapters exist", () => {
    const usable = Array.from({ length: 20 }, (_, index) => ({
      chapter: chapter({ key: `c${index}` }),
      level: "view" as const,
    }));
    expect(
      computeNewForYou({
        usable,
        progress: new Map(),
        muted: new Set(),
        baselineTaken: false,
        now: new Date(),
      }),
    ).toEqual([]);
  });
});

describe("computeNewForYou", () => {
  const now = new Date("2026-01-10T00:00:00Z");
  const c = chapter({ version: 2 });
  const record = (patch: Partial<TourProgressRecord>): TourProgressRecord => ({
    chapterId: c.id,
    state: "offered",
    seenVersion: 2,
    usableLevel: "view",
    snoozedUntil: null,
    ...patch,
  });
  const run = (
    level: "view" | "edit",
    progress: TourProgressRecord[],
    extra: { muted?: string[]; baselineTaken?: boolean } = {},
  ) =>
    computeNewForYou({
      usable: [{ chapter: c, level }],
      progress: new Map(progress.map((row) => [row.chapterId, row])),
      muted: new Set(extra.muted),
      baselineTaken: extra.baselineTaken ?? true,
      now,
    });

  it("is silent before the welcome baseline", () => {
    expect(run("view", [], { baselineTaken: false })).toEqual([]);
  });

  it("offers a chapter never seen", () => {
    expect(run("view", [])[0]?.reason).toBe("new-chapter");
  });

  it("offers a chapter when a team or role change raised the level", () => {
    expect(run("edit", [record({})])[0]?.reason).toBe("gained-access");
  });

  it("offers a rewritten chapter", () => {
    expect(run("view", [record({ seenVersion: 1 })])[0]?.reason).toBe("updated");
  });

  it("stays quiet when nothing changed, when muted, or while snoozed", () => {
    expect(run("view", [record({})])).toEqual([]);
    expect(run("edit", [record({})], { muted: [c.id] })).toEqual([]);
    expect(
      run("edit", [record({ snoozedUntil: snoozeUntil({ now }) })]),
    ).toEqual([]);
  });

  it("offers again once the snooze ended", () => {
    const past = new Date(now.getTime() - 1000);
    expect(run("edit", [record({ snoozedUntil: past })])).toHaveLength(1);
  });

  it("treats a snoozed never-seen chapter as new, not gained access", () => {
    const past = new Date(now.getTime() - 1000);
    expect(
      run("view", [record({ usableLevel: null, seenVersion: 0, snoozedUntil: past })])[0]
        ?.reason,
    ).toBe("new-chapter");
  });
});

describe("accessFingerprint", () => {
  const c = chapter();
  const base = {
    teamIds: ["t1"],
    accessibleTypes: { read: ["a.b"], operate: [], manage: [] },
    usable: [{ chapter: c, level: "view" as const }],
  };
  it("changes with team membership and team-role reach", () => {
    const before = accessFingerprint(base);
    expect(accessFingerprint(base)).toBe(before);
    expect(accessFingerprint({ ...base, teamIds: ["t1", "t2"] })).not.toBe(before);
    expect(
      accessFingerprint({
        ...base,
        accessibleTypes: { ...base.accessibleTypes, manage: ["a.b"] },
      }),
    ).not.toBe(before);
    expect(
      accessFingerprint({ ...base, usable: [{ chapter: c, level: "edit" }] }),
    ).not.toBe(before);
  });
});

describe("buildTourSearch", () => {
  it("opens the tour panel at a chapter", () => {
    expect(buildTourSearch({ chapterId: "demo.things" })).toBe(
      "?panel=tour&chapter=demo.things",
    );
    expect(buildTourSearch({})).toBe("?panel=tour");
  });
});

describe("platform-owned chapters with contributed steps", () => {
  const base = defineContributedTourChapter({
    plugin: definePluginMetadata(testPluginMetadata({ pluginId: "tips" })),
    key: "start",
    title: "Start",
    promise: "p",
    order: 1,
    since: "1",
  });
  const contribute = ({ id, order }: { id: string; order: number }) =>
    defineTourStepContribution({
      chapter: base.id,
      order,
      step: { ...step(id), gate: gate(access.read) },
    });

  it("orders contributed steps and keeps each step's own gate", () => {
    const [resolved] = resolveContributedChapters({
      chapters: [base],
      steps: [contribute({ id: "b", order: 2 }), contribute({ id: "a", order: 1 })],
    });
    const level = resolved?.levels[0];
    expect(level?.steps.map((entry) => entry.id)).toEqual(["a", "b"]);
    expect(level?.steps.every((entry) => entry.gate !== undefined)).toBe(true);
    expect(Array.isArray(level?.gate)).toBe(true);
  });

  it("is dropped when no plugin contributes a step (plugin absent)", () => {
    expect(resolveContributedChapters({ chapters: [base], steps: [] })).toEqual([]);
  });

  it("rejects a duplicate step id and a step without a contract gate", () => {
    expect(() =>
      resolveContributedChapters({
        chapters: [base],
        steps: [contribute({ id: "a", order: 1 }), contribute({ id: "a", order: 2 })],
      }),
    ).toThrow(/contributed twice/);
    expect(() =>
      defineTourStepContribution({
        chapter: base.id,
        order: 1,
        step: { ...step("x"), gate: {} as ProcedureWithMeta },
      }),
    ).toThrow();
  });

  it("an old chapter id still resolves to the new one", () => {
    expect(canonicalChapterId({ chapterId: "anomaly.first-steps" })).toBe(
      "tips.first-steps",
    );
    expect(canonicalChapterId({ chapterId: "incident.respond" })).toBe(
      "incident.respond",
    );
  });
});

describe("sanitizeTourContribution", () => {
  it("skips malformed pieces with a warning naming the source and chapter", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const safe = sanitizeTourContribution({
      source: "demo.tour",
      contribution: {
        chapters: [
          { id: "demo.bad", levels: [{ level: "view", gate: undefined, steps: [] }] },
        ],
        steps: [
          { chapter: "tips.first-steps", order: 1, step: { id: "nogate" } },
        ],
      } as unknown as TourContribution,
    });
    expect({ chapters: safe.chapters, steps: safe.steps, exempt: safe.exempt }).toEqual({ chapters: [], steps: [], exempt: [] });
    const messages = warn.mock.calls.map((call) => String(call[0]));
    expect(messages.some((m) => m.includes("demo.tour") && m.includes("demo.bad"))).toBe(true);
    expect(messages.some((m) => m.includes("tips.first-steps/nogate"))).toBe(true);
    warn.mockRestore();
  });

  it("accepts an older contribution without steps and keeps valid chapters", () => {
    const valid = chapter();
    const safe = sanitizeTourContribution({
      source: "demo.tour",
      contribution: { chapters: [valid] } as unknown as TourContribution,
    });
    expect(safe.chapters).toEqual([valid]);
    expect(safe.steps).toEqual([]);
  });
});

describe("cumulative levels", () => {
  const two = defineTourChapter({
    plugin,
    id: "cumulative",
    title: "Cumulative",
    promise: "p",
    order: 1,
    since: "1",
    levels: [
      { level: "view", gate: gate(access.read), promise: "p", steps: [step("core"), step("more")] },
      {
        level: "edit",
        gate: gate(access.manage),
        promise: "p",
        steps: [{ ...step("more"), text: "Updated." }, step("extra")],
      },
    ],
  });

  it("a higher level keeps the core steps, replaces text in place and adds new ones", () => {
    const edit = stepsAtLevel({ chapter: two, level: "edit" });
    expect(edit.map((entry) => entry.step.id)).toEqual(["core", "more", "extra"]);
    expect(edit[1]?.step.text).toBe("Updated.");
    expect(edit[2]?.from).toBe("edit");
    expect(stepsAtLevel({ chapter: two, level: "view" }).map((e) => e.step.id)).toEqual([
      "core",
      "more",
    ]);
  });

  it("flags only a viewer of a chapter that offers more", () => {
    expect(isViewOnly({ chapter: two, level: "view" })).toBe(true);
    expect(isViewOnly({ chapter: two, level: "edit" })).toBe(false);
  });

  it("rejects a higher level that adds nothing", () => {
    expect(() =>
      defineTourChapter({
        plugin,
        id: "flat",
        title: "Flat",
        promise: "p",
        order: 1,
        since: "1",
        levels: [
          { level: "view", gate: gate(access.read), promise: "p", steps: [step("a"), step("b")] },
          { level: "edit", gate: gate(access.manage), promise: "p", steps: [step("a")] },
        ],
      }),
    ).toThrow(/at least one new step/);
  });
});
