import { describe, expect, it } from "bun:test";
import {
  accountCreatedAt,
  getStartedView,
  stepHref,
  type GetStartedStep,
} from "./get-started.logic";

const now = new Date("2026-06-10T12:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
const step = (id: string, done: boolean | undefined = undefined): GetStartedStep => ({
  id,
  title: `Step ${id}`,
  href: `/${id}`,
  done,
});
const base = { now, dismissed: false, teamCount: 1 };

describe("getStartedView visibility", () => {
  it("shows during the first week even when nothing is detectable", () => {
    const view = getStartedView({ ...base, steps: [step("a"), step("b")], accountCreatedAt: daysAgo(2) });
    expect(view.visible).toBe(true);
    expect(view.progress).toBe("0/2");
  });

  it("shows after the first week while a detected step is open", () => {
    const view = getStartedView({
      ...base,
      steps: [step("a", true), step("b", false)],
      accountCreatedAt: daysAgo(30),
    });
    expect(view.visible).toBe(true);
    expect(view.progress).toBe("1/2");
  });

  it("hides after the first week when nothing detected is open", () => {
    expect(
      getStartedView({ ...base, steps: [step("a"), step("b", true)], accountCreatedAt: daysAgo(30) }).visible,
    ).toBe(false);
  });

  it("hides a finished checklist even in the first week", () => {
    expect(
      getStartedView({ ...base, steps: [step("a", true), step("b", true)], accountCreatedAt: daysAgo(1) }).visible,
    ).toBe(false);
  });

  it("an unknown account age is not the first week", () => {
    expect(getStartedView({ ...base, steps: [step("a")], accountCreatedAt: undefined }).visible).toBe(false);
    expect(getStartedView({ ...base, steps: [step("a", false)], accountCreatedAt: undefined }).visible).toBe(true);
  });

  it("is hidden once dismissed", () => {
    expect(
      getStartedView({ ...base, dismissed: true, steps: [step("a", false)], accountCreatedAt: daysAgo(1) }).visible,
    ).toBe(false);
  });

  it("hides with no steps for someone who is in a team", () => {
    expect(getStartedView({ ...base, steps: [], accountCreatedAt: daysAgo(1) }).visible).toBe(false);
  });
});

describe("getStartedView by access", () => {
  it("asks a person with no team and no way to add systems to ask their admin", () => {
    const view = getStartedView({
      ...base,
      teamCount: 0,
      steps: [step("connect-channel")],
      accountCreatedAt: daysAgo(40),
    });
    expect(view.visible).toBe(true);
    expect(view.askAdmin).toBe(true);
  });

  it("does not ask a person who can add systems", () => {
    const view = getStartedView({
      ...base,
      teamCount: 0,
      steps: [step("add-system", false)],
      accountCreatedAt: daysAgo(40),
    });
    expect(view.askAdmin).toBe(false);
  });

  it("shows the ask-admin row even with no steps at all", () => {
    const view = getStartedView({ ...base, teamCount: 0, steps: [], accountCreatedAt: daysAgo(40) });
    expect(view.visible).toBe(true);
    expect(view.steps).toEqual([]);
  });
});

describe("getStartedView while a step is unknown (LATE-13)", () => {
  it("stays away: a failed read must not tell a person with 20 systems to add one", () => {
    const view = getStartedView({
      ...base,
      steps: [{ ...step("add-system"), unknown: true }, step("attach-check", false)],
      accountCreatedAt: daysAgo(1),
    });
    expect(view.visible).toBe(false);
  });
});

describe("getStartedView steps", () => {
  it("lists at most 5 and counts progress over those", () => {
    const many = Array.from({ length: 8 }, (_, index) => step(`s${index}`, index < 2));
    const view = getStartedView({ ...base, steps: many, accountCreatedAt: daysAgo(1) });
    expect(view.steps).toHaveLength(5);
    expect(view.progress).toBe("2/5");
  });
});

describe("accountCreatedAt", () => {
  it("reads a date or ISO string and ignores anything else", () => {
    expect(accountCreatedAt({ user: { createdAt: "2026-06-01T00:00:00Z" } })?.toISOString()).toBe(
      "2026-06-01T00:00:00.000Z",
    );
    expect(accountCreatedAt({ user: { createdAt: new Date("2026-06-01T00:00:00Z") } })).toBeInstanceOf(Date);
    expect(accountCreatedAt({ user: { id: "u" } })).toBeUndefined();
    expect(accountCreatedAt({ user: { createdAt: "nope" } })).toBeUndefined();
    expect(accountCreatedAt({ user: undefined })).toBeUndefined();
  });
});

describe("stepHref", () => {
  it("prefers the page over the action target", () => {
    expect(stepHref({ routeHref: "/a", actionHref: "/b" })).toBe("/a");
    expect(stepHref({ routeHref: undefined, actionHref: "/b" })).toBe("/b");
    expect(stepHref({ routeHref: undefined, actionHref: undefined })).toBeUndefined();
  });
});
