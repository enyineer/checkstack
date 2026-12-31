import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import {
  findTitleCaseJsxText,
  findTitleCaseLabels,
  toSentenceCase,
} from "./check-display-name-case.logic.ts";

describe("toSentenceCase", () => {
  it("lower-cases later words but keeps acronyms and proper nouns", () => {
    expect(toSentenceCase({ label: "Avg Response Time" })).toBe("Avg response time");
    expect(toSentenceCase({ label: "Create Jira Issue" })).toBe("Create Jira issue");
    expect(toSentenceCase({ label: "Off by default. Nothing leaves this server." })).toBe(
      "Off by default. Nothing leaves this server.",
    );
    expect(toSentenceCase({ label: "Avg CPU Usage" })).toBe("Avg CPU usage");
    expect(toSentenceCase({ label: "Run Script (TypeScript)" })).toBe("Run script (TypeScript)");
  });
});

describe("findTitleCaseLabels", () => {
  it("flags Title Case display names and chart labels only", () => {
    const source = `
      displayName: "Create Incident",
      displayName: "Create incident",
      "x-chart-label": "Success Rate",
      description: "Read Cache Settings",
    `;
    expect(findTitleCaseLabels({ source })).toEqual(["Create Incident", "Success Rate"]);
  });
});

describe("findTitleCaseLabels with defineMessages", () => {
  it("flags a Title Case MessageRef default and accepts sentence case", () => {
    const source = `
      export const messages = defineMessages({
        plugin: pluginMetadata,
        messages: {
          bad: "Health Checks",
          good: "Health checks",
          sentence: "Open the status page (public)",
        },
      });
      const other = { unrelated: "Not A Label" };
    `;
    expect(findTitleCaseLabels({ source })).toEqual(["Health Checks"]);
  });
});

describe("backend-registered display names", () => {
  it("are sentence case across every backend and common package", async () => {
    const offenders: string[] = [];
    const glob = new Glob("{core,plugins}/*/src/**/*.ts");
    for await (const file of glob.scan({ cwd: `${import.meta.dir}/..` })) {
      if (!/(backend|common)\//.test(file)) continue;
      if (/\.(test|stories)\.|generated|node_modules/.test(file)) continue;
      const source = await Bun.file(`${import.meta.dir}/../${file}`).text();
      for (const label of findTitleCaseLabels({ source })) {
        offenders.push(`${file}: "${label}"`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("findTitleCaseJsxText", () => {
  it("flags Title Case button and heading text, keeps page names", () => {
    const source = `
      <Button>Add Group</Button>
      <h2>Loaded Plugins {count}</h2>
      <Link>Go to Systems</Link>
      <Button>Add group</Button>
    `;
    expect(findTitleCaseJsxText({ source })).toEqual(["Add Group", "Loaded Plugins"]);
  });
});

/** Every frontend's JSX text is checked; core/scripts is tooling, not UI. */
const JSX_EXCLUDED = /^core\/scripts\//;

describe("frontend JSX text", () => {
  it("is sentence case across every frontend (UX critic L1)", async () => {
    const offenders: string[] = [];
    const glob = new Glob("{core,plugins}/*/src/**/*.tsx");
    for await (const file of glob.scan({ cwd: `${import.meta.dir}/..` })) {
      if (JSX_EXCLUDED.test(file)) continue;
      if (/\.(test|stories)\.|generated|node_modules/.test(file)) continue;
      const source = await Bun.file(`${import.meta.dir}/../${file}`).text();
      for (const text of findTitleCaseJsxText({ source })) {
        offenders.push(`${file}: "${text}"`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
