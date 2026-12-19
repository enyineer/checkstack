import { describe, expect, it } from "bun:test";
import type { RequestStep } from "@checkstack/healthcheck-http-common";
import {
  clientIssues,
  describeIssuePlace,
  groupIssuesByStep,
  issueLine,
  issuesByTab,
  mergeIssues,
  tabForIssue,
} from "./issues.logic";

const step = (patch: Partial<RequestStep>): RequestStep => ({
  type: "request",
  id: "a",
  name: "A",
  method: "GET",
  url: "https://x.test/",
  ...patch,
});

describe("tabForIssue", () => {
  it("sends each field to its tab", () => {
    expect(tabForIssue({ path: ["url"] })).toBe("request");
    expect(tabForIssue({ path: ["headers", 0, "name"] })).toBe("request");
    expect(tabForIssue({ path: ["body"] })).toBe("request");
    expect(tabForIssue({ path: ["extract", 1, "variable"] })).toBe("extract");
    expect(tabForIssue({ path: ["assertions", 0] })).toBe("assertions");
    expect(tabForIssue({ path: [] })).toBe("request");
  });
});

describe("describeIssuePlace and issueLine", () => {
  it("names the place for a reader", () => {
    expect(describeIssuePlace({ path: ["url"] })).toBe("URL");
    expect(describeIssuePlace({ path: ["headers", 1, "value"] })).toBe("Header 2 value");
    expect(describeIssuePlace({ path: ["extract", 0, "expression"] })).toBe("Extract 1 expression");
    expect(issueLine({ issue: { path: ["url"], message: "Required" } })).toBe("URL: Required");
    expect(issueLine({ issue: { path: [], message: "Bad" } })).toBe("Bad");
  });
});

describe("clientIssues", () => {
  it("is empty for a valid flow", () => {
    expect(clientIssues({ steps: [step({})], secretEnv: undefined })).toEqual([]);
  });

  it("puts a stored-schema problem on the step and field", () => {
    const issues = clientIssues({ steps: [step({}), step({ id: "b", url: "" })], secretEnv: undefined });
    expect(issues.some((issue) => issue.path[0] === 1 && issue.path[1] === "url")).toBe(true);
  });

  it("says it in words when the flow has no steps or too many", () => {
    expect(clientIssues({ steps: [], secretEnv: undefined })).toEqual([
      { path: [], message: "Add at least one step." },
    ]);
    const many = Array.from({ length: 26 }, (_, index) => step({ id: `s${index}`, name: `s${index}` }));
    expect(clientIssues({ steps: many, secretEnv: undefined })).toContainEqual({
      path: [],
      message: "A flow can have at most 25 steps.",
    });
  });

  it("flags a reference to a later step (validateFlowSteps) on the field", () => {
    const issues = clientIssues({
      steps: [step({ url: "https://x.test/${{ steps.b.token }}" }), step({ id: "b", extract: [{ from: "jsonPath", expression: "$.t", variable: "token" }] })],
      secretEnv: undefined,
    });
    expect(issues).toContainEqual({
      path: [0, "url"],
      message: expect.stringContaining('step "b"'),
    });
  });

  it("flags duplicate ids on the id field", () => {
    const issues = clientIssues({ steps: [step({}), step({})], secretEnv: undefined });
    expect(issues).toContainEqual({ path: [1, "id"], message: expect.stringContaining("used twice") });
  });

  it("flags an env reference that nothing maps, and accepts a mapped one", () => {
    const steps = [step({ headers: [{ name: "Authorization", value: "Bearer ${{ env.TOKEN }}" }] })];
    expect(clientIssues({ steps, secretEnv: undefined })).toContainEqual({
      path: [0, "headers", 0, "value"],
      message: expect.stringContaining("is not a secret of this flow"),
    });
    expect(clientIssues({ steps, secretEnv: { TOKEN: "${{ secrets.t }}" } })).toEqual([]);
  });

  it("flags a reference written without the dollar sign", () => {
    const issues = clientIssues({ steps: [step({ url: "https://x.test/{{ steps.a.b }}" })], secretEnv: undefined });
    expect(issues.some((issue) => issue.message.includes("with the dollar sign"))).toBe(true);
    expect(
      clientIssues({ steps: [step({ url: "https://x.test/{{ environment.baseUrl }}" })], secretEnv: undefined }),
    ).toEqual([]);
  });
});

describe("mergeIssues and grouping", () => {
  it("drops repeats of the same message on the same path", () => {
    const merged = mergeIssues({
      lists: [
        [{ path: [0, "url"], message: "Required" }],
        [{ path: [0, "url"], message: "Required" }, { path: [1], message: "Other" }],
      ],
    });
    expect(merged).toHaveLength(2);
  });

  it("groups by step and keeps the list's own problems apart", () => {
    const { byStep, flow } = groupIssuesByStep({
      issues: [
        { path: [0, "url"], message: "a" },
        { path: [0, "body"], message: "b" },
        { path: [2, "id"], message: "c" },
        { path: [], message: "Add at least one step" },
      ],
    });
    expect(byStep.get(0)).toHaveLength(2);
    expect(byStep.get(2)).toHaveLength(1);
    expect(flow).toEqual([{ path: [], message: "Add at least one step" }]);
  });

  it("splits a step's problems by tab with paths relative to the step", () => {
    const tabs = issuesByTab({
      issues: [
        { path: [0, "url"], message: "u" },
        { path: [0, "extract", 0, "variable"], message: "e" },
        { path: [0, "assertions", 1], message: "r" },
      ],
    });
    expect(tabs.request).toEqual([{ path: ["url"], message: "u" }]);
    expect(tabs.extract[0]?.path).toEqual(["extract", 0, "variable"]);
    expect(tabs.assertions[0]?.path).toEqual(["assertions", 1]);
  });
});
