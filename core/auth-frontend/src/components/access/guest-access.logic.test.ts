import { describe, expect, it } from "bun:test";
import {
  describeGuestAccess,
  guestAccessDirty,
  guestDraft,
  guestSingleOptions,
  rulesOfGuestDraft,
  storedGuestSelection,
  visitorSummary,
} from "./guest-access.logic";
import {
  TEST_CATALOG,
  VISITOR_CATALOG,
  VISITOR_DEFAULTS,
  makeVisitorRole,
} from "./catalog.fixture";

const catalog = VISITOR_CATALOG;
const fresh = makeVisitorRole({ extraRules: VISITOR_DEFAULTS });
const select = (choice: string, { selected = [], extraRules = [] }: { selected?: string[]; extraRules?: string[] } = {}) => ({
  choice,
  selected: new Set(selected),
  extraRules: new Set(extraRules),
});
const titlesOf = (rules: readonly string[]) =>
  describeGuestAccess({ catalog, rules }).areas.flatMap((area) =>
    area.capabilities.map((capability) => capability.title),
  );

describe("the defaults of a fresh instance", () => {
  it("are what visitors really have, not nothing", () => {
    expect(titlesOf(fresh.accessRules)).toEqual([
      "View public dashboards",
      "View published status pages",
    ]);
    expect(storedGuestSelection({ catalog, role: fresh }).choice).toBe("published-pages-only");
    expect(visitorSummary({ role: fresh, catalog })).toBe(
      "Right now they have: View public dashboards and View published status pages.",
    );
  });

  it("are the preset exactly, without the systems the dashboard permission needs", () => {
    const draft = guestDraft({ selection: select("published-pages-only"), catalog });
    expect(guestAccessDirty({ draft, catalog, role: fresh })).toBe(false);
    expect(rulesOfGuestDraft({ draft, catalog })).toEqual(VISITOR_DEFAULTS);
  });

  it("are taken away by Nothing, which is a change", () => {
    const draft = guestDraft({ selection: select("none"), catalog });
    expect(draft).toEqual({
      basePreset: "none",
      addedCapabilities: [],
      removedCapabilities: [],
      extraRules: [],
    });
    expect(guestAccessDirty({ draft, catalog, role: fresh })).toBe(true);
    const closed = makeVisitorRole();
    expect(guestAccessDirty({ draft, catalog, role: closed })).toBe(false);
    expect(storedGuestSelection({ catalog, role: closed }).choice).toBe("none");
    expect(visitorSummary({ role: closed, catalog })).toBe("Right now they only see the sign-in page.");
  });
});

describe("storedGuestSelection", () => {
  it("recognizes a preset by what it opens, whichever way it was granted", () => {
    const added = ["incident.view", "statuspage.viewPublished", "dashboards.viewPublished"];
    for (const extraRules of [[], VISITOR_DEFAULTS]) {
      const role = makeVisitorRole({ added, extraRules });
      expect(storedGuestSelection({ catalog, role }).choice).toBe("status-overview");
    }
  });

  it("ticks what raw rules open and keeps the rest apart, without changing access", () => {
    const role = makeVisitorRole({
      added: ["incident.view", "gone.plugin"],
      extraRules: ["dashboards.published.read", "old.thing.read", "statuspage.published.read"],
    });
    const stored = storedGuestSelection({ catalog, role });
    expect(stored.choice).toBe("custom");
    expect([...stored.selected].toSorted()).toEqual([
      "dashboards.viewPublished",
      "incident.view",
      "statuspage.viewPublished",
    ]);
    expect([...stored.extraRules]).toEqual(["old.thing.read"]);
    expect(guestAccessDirty({ draft: guestDraft({ selection: stored, catalog }), catalog, role })).toBe(false);
  });

  it("shows a rule no permission names", () => {
    const role = makeVisitorRole({ extraRules: ["old.thing.read"] });
    expect(describeGuestAccess({ catalog, rules: role.accessRules })).toEqual({
      areas: [],
      otherRules: ["old.thing.read"],
    });
    expect(visitorSummary({ role, catalog })).toBe("Right now they have: 1 more.");
  });
});

describe("choosing yourself", () => {
  it("offers the public dashboards on their own and says what is left out", () => {
    const stored = storedGuestSelection({ catalog, role: fresh });
    expect(guestSingleOptions({ catalog, stored, current: { ...stored, choice: "custom" } })).toEqual([
      {
        ruleId: "dashboards.published.read",
        title: "View public dashboards",
        without: ["View systems"],
      },
    ]);
  });

  it("does not offer or store what a ticked permission already includes", () => {
    const stored = storedGuestSelection({ catalog, role: fresh });
    const current = select("custom", {
      selected: ["dashboards.viewPublished"],
      extraRules: ["dashboards.published.read"],
    });
    expect(guestSingleOptions({ catalog, stored, current })).toEqual([]);
    expect(guestDraft({ selection: current, catalog }).extraRules).toEqual([]);
  });

  it("still offers a held rule after it was unticked", () => {
    const role = makeVisitorRole({ extraRules: ["old.thing.read"] });
    const stored = storedGuestSelection({ catalog: TEST_CATALOG, role });
    expect(
      guestSingleOptions({ catalog: TEST_CATALOG, stored, current: select("custom") }),
    ).toEqual([{ ruleId: "old.thing.read", title: undefined, without: [] }]);
  });
});

describe("visitorSummary", () => {
  it("names a few permissions and counts the rest", () => {
    const role = makeVisitorRole({
      added: ["incident.view", "healthcheck.viewStatus", "statuspage.viewPublished", "dashboards.viewPublished"],
    });
    expect(visitorSummary({ role, catalog })).toBe(
      "Right now they have: View systems, View public dashboards, View health status, View incidents and 1 more.",
    );
    expect(visitorSummary({ role, catalog: undefined })).not.toContain("sign-in page");
  });
});
