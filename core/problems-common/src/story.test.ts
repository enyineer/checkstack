import { describe, expect, it } from "bun:test";
import {
  ProblemStorySchema,
  STORY_LIMITS,
  defaultProblemStory,
  diffStories,
  normalizeStory,
  storyHasFindings,
  type FactValue,
  type FindingItem,
  type ProblemStory,
  type ProblemStoryInput,
  type StoryFactInput,
} from "./story";

const text = (key: string, value = key) => ({ key: `demo.${key}`, default: value });

function item(id: string, state: "failing" | "ok", age?: string): FindingItem {
  return {
    id,
    label: text(id, id),
    state,
    facts: age === undefined ? [] : [{ field: text("age", "Last sample age"), value: age }],
  };
}

function story(items: FindingItem[], extra: Partial<ProblemStory> = {}): ProblemStory {
  return {
    headline: text("headline", "Metrics stopped"),
    findings: [{ id: "stalled", symptom: text("stalled", "stopped receiving samples"), items }],
    links: [],
    ...extra,
  };
}

describe("diffStories", () => {
  it("classifies failing, new, recovered and ok", () => {
    const atOpen = story([item("a", "failing", "246 s"), item("b", "failing", "10 s"), item("c", "ok")]);
    const later = story([item("a", "failing", "786 s"), item("b", "ok"), item("c", "failing", "5 s"), item("d", "ok")]);
    const diff = diffStories({ atOpen, later });
    const states = Object.fromEntries(diff.groups[0]!.items.map((i) => [i.id, i.state]));
    expect(states).toEqual({ a: "failing", b: "recovered", c: "new", d: "ok" });
    expect(diff.counts).toEqual({ failing: 1, new: 1, recovered: 1, ok: 1 });
    expect(diff.groups[0]!.counts).toEqual({ failing: 1, new: 1, recovered: 1, ok: 1 });
  });

  it("derives then -> now from facts matched by field key", () => {
    const diff = diffStories({
      atOpen: story([item("a", "failing", "246 s")]),
      later: story([item("a", "failing", "786 s")]),
    });
    const fact = diff.groups[0]!.items[0]!.facts[0]!;
    expect(fact).toMatchObject({ before: "246 s", now: "786 s", changed: true });
  });

  it("does not mark an unchanged value as changed", () => {
    const diff = diffStories({
      atOpen: story([item("a", "failing", "5 s")]),
      later: story([item("a", "failing", "5 s")]),
    });
    expect(diff.groups[0]!.items[0]!.facts[0]!.changed).toBe(false);
  });

  it("keeps an item that disappeared as recovered, using its open data", () => {
    const diff = diffStories({
      atOpen: story([item("a", "failing", "9 s"), item("gone", "failing", "3 s")]),
      later: story([item("a", "failing", "9 s")]),
    });
    const gone = diff.groups[0]!.items.find((i) => i.id === "gone")!;
    expect(gone.state).toBe("recovered");
    expect(gone.facts[0]).toMatchObject({ before: "3 s", changed: false });
    expect(gone.facts[0]!.now).toBeUndefined();
  });

  it("includes a group that only existed at open", () => {
    const atOpen: ProblemStory = {
      ...story([item("a", "failing")]),
      findings: [
        ...story([item("a", "failing")]).findings,
        { id: "old", symptom: text("old", "was slow"), items: [item("z", "failing")] },
      ],
    };
    const diff = diffStories({ atOpen, later: story([item("a", "failing")]) });
    expect(diff.groups.map((g) => g.id)).toEqual(["stalled", "old"]);
    expect(diff.groups[1]!.items[0]!.state).toBe("recovered");
  });

  it("computes the trend from failing counts", () => {
    const one = story([item("a", "failing")]);
    const two = story([item("a", "failing"), item("b", "failing")]);
    expect(diffStories({ atOpen: one, later: two }).trend).toBe("worse");
    expect(diffStories({ atOpen: two, later: one }).trend).toBe("better");
    // Nothing measured says how it moved.
    expect(diffStories({ atOpen: one, later: one }).trend).toBeUndefined();
    // One recovered and one new: same number failing, but not the same trouble.
    expect(
      diffStories({ atOpen: story([item("a", "failing"), item("b", "ok")]), later: story([item("a", "ok"), item("b", "failing")]) }).trend,
    ).toBeUndefined();
  });

  describe("when the same items still fail, the measured values decide", () => {
    const stored = (facts: StoryFactInput[]) =>
      normalizeStory({ story: { ...story([]), findings: [{ id: "g", symptom: text("s"), items: [{ ...item("a", "failing"), facts }] }] } });
    const measured = ({ value, worseWhen }: Pick<StoryFactInput, "value" | "worseWhen">) =>
      stored([{ field: text("n", "Waiting jobs"), value, ...(worseWhen && { worseWhen }) }]);
    const jobs = (value: number): FactValue => ({ type: "number", value, unit: "jobs" });
    const trend = ({ before, now, worseWhen }: { before: FactValue; now: FactValue; worseWhen?: "higher" | "lower" }) =>
      diffStories({
        atOpen: measured({ value: before, worseWhen }),
        later: measured({ value: now, worseWhen }),
      }).trend;

    it("says worse for a number that moved the wrong way, never same", () => {
      expect(trend({ before: jobs(120), now: jobs(900), worseWhen: "higher" })).toBe("worse");
      expect(trend({ before: jobs(900), now: jobs(120), worseWhen: "higher" })).toBe("better");
      expect(trend({ before: jobs(5), now: jobs(2), worseWhen: "lower" })).toBe("worse");
      expect(trend({ before: jobs(5), now: jobs(5), worseWhen: "higher" })).toBe("same");
    });

    it("compares durations and times, not their text", () => {
      const ms = (value: number): FactValue => ({ type: "duration", ms: value });
      expect(trend({ before: ms(90_000), now: ms(3_600_000), worseWhen: "higher" })).toBe("worse");
    });

    it("says nothing without a direction, for old text values and for another unit", () => {
      expect(trend({ before: jobs(1), now: jobs(2) })).toBeUndefined();
      expect(trend({ before: "246 s", now: "786 s", worseWhen: "higher" })).toBeUndefined();
      expect(trend({ before: jobs(1), now: { type: "number", value: 2, unit: "%" }, worseWhen: "higher" })).toBeUndefined();
    });

    it("says nothing when two values disagree", () => {
      const two = (a: number, b: number) =>
        stored([
          { field: text("x"), value: jobs(a), worseWhen: "higher" },
          { field: text("y"), value: jobs(b), worseWhen: "higher" },
        ]);
      expect(diffStories({ atOpen: two(1, 5), later: two(2, 4) }).trend).toBeUndefined();
      expect(diffStories({ atOpen: two(1, 5), later: two(2, 5) }).trend).toBe("worse");
    });

    it("marks a typed value as changed only when its measure changed", () => {
      const fact = (now: number) =>
        diffStories({
          atOpen: measured({ value: jobs(5), worseWhen: "higher" }),
          later: measured({ value: jobs(now), worseWhen: "higher" }),
        }).groups[0]!.items[0]!.facts[0]!;
      expect(fact(5).changed).toBe(false);
      expect(fact(6)).toMatchObject({ changed: true, before: jobs(5), now: jobs(6) });
    });
  });

  it("with no story at open compares against nothing", () => {
    const diff = diffStories({ atOpen: null, later: story([item("a", "failing", "1 s"), item("b", "ok")]) });
    expect(diff.trend).toBeUndefined();
    expect(diff.groups[0]!.items.map((i) => i.state)).toEqual(["failing", "ok"]);
    expect(diff.groups[0]!.items[0]!.facts[0]!.before).toBeUndefined();
  });
});

describe("normalizeStory", () => {
  const input = (): ProblemStoryInput => ({
    headline: text("h", "Headline"),
    findings: [{ id: "g", symptom: text("s", "symptom"), items: [item("a", "failing")] }],
    links: [
      {
        namespace: "healthcheck",
        kindId: "check",
        label: text("l", "My check"),
        resourceType: "healthcheck.healthcheck",
        resourceId: "abc",
      },
    ],
  });

  it("defaults a link role to related", () => {
    expect(normalizeStory({ story: input() }).links[0]!.role).toBe("related");
  });

  it("cuts oversized stories to the caps instead of failing", () => {
    const big = input();
    big.findings = Array.from({ length: 30 }, (_, g) => ({
      id: `g${g}`,
      symptom: text("s"),
      items: Array.from({ length: 80 }, (_, i) => ({
        ...item(`i${i}`, "failing"),
        facts: Array.from({ length: 10 }, (_, f) => ({ field: text(`f${f}`), value: "1" })),
      })),
    }));
    const out = normalizeStory({ story: big });
    expect(out.findings).toHaveLength(STORY_LIMITS.groups);
    expect(out.findings[0]!.items).toHaveLength(STORY_LIMITS.itemsPerGroup);
    expect(out.findings[0]!.items[0]!.facts).toHaveLength(STORY_LIMITS.factsPerItem);
  });

  it("shortens long texts and ids instead of failing", () => {
    const long = (length: number) => "x".repeat(length);
    const big = input();
    big.headline = { key: "h", default: long(3000), params: { name: long(900), count: 3 } };
    big.findings = [
      {
        id: long(300),
        symptom: text("s", long(3000)),
        items: ["1", "2"].map((end) => ({
          ...item("i", "failing"),
          id: `${long(400)}${end}`,
          context: text("c", long(3000)),
          facts: [{ field: text("f", long(3000)), value: `${long(198)}\u{1F600}${long(50)}`, expected: long(900) }],
        })),
      },
    ];
    big.links[0]!.label = text("l", long(3000));
    const out = normalizeStory({ story: big });
    const [first, second] = out.findings[0]!.items;
    expect(out.headline.params).toEqual({ name: `${long(499)}…`, count: 3 });
    // Never half an emoji, which Postgres refuses to store as JSON.
    expect(first!.facts[0]!.value).toBe(`${long(198)}…`);
    // Two long ids with the same start stay different, and the same on every report.
    expect(first!.id).not.toBe(second!.id);
    expect(normalizeStory({ story: big }).findings[0]!.items[0]!.id).toBe(first!.id);
  });

  it("stores a typed value with its text, and cuts a long text value", () => {
    const typed = input();
    typed.findings[0]!.items[0]!.facts = [
      { field: text("n"), value: { type: "number", value: 5, unit: "jobs" }, worseWhen: "higher" },
      { field: text("t"), value: "x".repeat(500) },
    ];
    const facts = normalizeStory({ story: typed }).findings[0]!.items[0]!.facts;
    expect(facts[0]).toEqual({
      field: text("n"),
      value: "5 jobs",
      measured: { type: "number", value: 5, unit: "jobs" },
      worseWhen: "higher",
    });
    expect(facts[1]!.measured).toBeUndefined();
    expect(facts[1]!.value).toBe(`${"x".repeat(199)}…`);
  });

  it("rejects duplicate ids and malformed shapes", () => {
    const dup = input();
    dup.findings[0]!.items = [item("a", "failing"), item("a", "ok")];
    expect(() => normalizeStory({ story: dup })).toThrow();
    const bad = input();
    bad.findings[0]!.items[0]!.state = "weird" as never;
    expect(() => normalizeStory({ story: bad })).toThrow();
  });
});

describe("defaultProblemStory", () => {
  it("fits the schema with a very long summary", () => {
    const story = defaultProblemStory({ title: "t", summary: "x".repeat(5000) });
    expect(ProblemStorySchema.safeParse(story).success).toBe(true);
  });

  it("uses the summary, else the title, and has no findings", () => {
    expect(defaultProblemStory({ title: "T", summary: "S" }).headline.default).toBe("S");
    expect(defaultProblemStory({ title: "T", summary: null }).headline.default).toBe("T");
    expect(storyHasFindings({ story: defaultProblemStory({ title: "T", summary: null }) })).toBe(false);
  });
});
