import { describe, expect, it } from "bun:test";
import {
  CREATE_FIELD_IDS,
  EMPTY_CREATE_DRAFT,
  createIssues,
  createPayload,
  environmentsSummary,
  publicPathFor,
} from "./status-page-create.logic";

const valid = { ...EMPTY_CREATE_DRAFT, title: "Acme status", slug: "acme" };

describe("createIssues", () => {
  it("has no blockers for a titled page with a valid slug", () => {
    expect(createIssues({ draft: valid, requireTeam: false })).toEqual([]);
  });

  it("asks for a title and a slug, anchored on their fields", () => {
    const issues = createIssues({ draft: EMPTY_CREATE_DRAFT, requireTeam: false });
    expect(issues.map((issue) => issue.anchor)).toEqual([
      CREATE_FIELD_IDS.title,
      CREATE_FIELD_IDS.slug,
    ]);
    expect(issues.every((issue) => issue.section === "basics")).toBe(true);
  });

  it("rejects a slug the server would refuse", () => {
    const issues = createIssues({
      draft: { ...valid, slug: "Not-valid-" },
      requireTeam: false,
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toMatch(/lowercase letters, numbers and dashes/);
  });

  it("requires an owning team only without the global manage rule", () => {
    expect(createIssues({ draft: valid, requireTeam: true })).toEqual([
      expect.objectContaining({ section: "ownership", message: "Choose an owning team." }),
    ]);
    expect(
      createIssues({ draft: { ...valid, teamId: "team-1" }, requireTeam: true }),
    ).toEqual([]);
  });
});

describe("publicPathFor", () => {
  it("previews the public address, with a placeholder for an empty slug", () => {
    expect(publicPathFor({ slug: "acme" })).toBe("/statuspage/view/acme");
    expect(publicPathFor({ slug: "" })).toBe("/statuspage/view/your-address");
  });
});

describe("environmentsSummary", () => {
  it("names the default and counts a selection", () => {
    expect(environmentsSummary({ count: 0 })).toBe("All environments");
    expect(environmentsSummary({ count: 1 })).toBe("1 environment");
    expect(environmentsSummary({ count: 3 })).toBe("3 environments");
  });
});

describe("createPayload", () => {
  it("sends only the fields the caller set", () => {
    expect(createPayload({ draft: { ...valid, title: " Acme status " } })).toEqual({
      title: "Acme status",
      slug: "acme",
    });
    expect(
      createPayload({
        draft: { ...valid, teamId: "team-1", publishedEnvironmentIds: ["env-1"] },
      }),
    ).toEqual({
      title: "Acme status",
      slug: "acme",
      teamId: "team-1",
      publishedEnvironmentIds: ["env-1"],
    });
  });
});
