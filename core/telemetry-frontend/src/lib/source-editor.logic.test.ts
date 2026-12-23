import { describe, expect, it } from "bun:test";
import type { SourceTypeDescriptor } from "@checkstack/telemetry-common";
import {
  parseSourceEditorPrefill,
  scheduleSummary,
  sourceCreateHref,
  sourceEditHref,
  sourceEditorExitPath,
  sourceEditorIssues,
  sourceEditorSections,
  sourceSaveSummary,
  sourceSectionAnchor,
  streamsSummary,
} from "./source-editor.logic";
import type { SourceEditorValues } from "./source-form.logic";

const poller = {
  id: "demo.poller",
  ownerPluginId: "demo",
  displayName: "Poller",
  description: "",
  signals: ["metrics", "logs"],
  modes: ["pull"],
  configSchema: { type: "object", properties: {} },
  supportsSatellite: false,
  pull: { defaultIntervalSeconds: 60, minIntervalSeconds: 10 },
} satisfies SourceTypeDescriptor;

const pusher = {
  ...poller,
  id: "demo.push",
  displayName: "Push",
  signals: ["logs"],
  modes: ["push"],
  pull: undefined,
} satisfies SourceTypeDescriptor;

const values = (over: Partial<SourceEditorValues> = {}): SourceEditorValues => ({
  name: "prod",
  description: "",
  config: {},
  intervalSeconds: 60,
  satelliteId: null,
  bindings: { metrics: "stream-1", logs: null },
  ...over,
});

describe("sourceEditorSections", () => {
  it("asks for the type first and hides type-dependent sections until one is picked", () => {
    expect(sourceEditorSections({ mode: "create", descriptor: null }).map((s) => s.id)).toEqual([
      "type",
      "basics",
    ]);
  });

  it("orders a pull type's create sections by what the user decides first", () => {
    expect(sourceEditorSections({ mode: "create", descriptor: poller }).map((s) => s.id)).toEqual([
      "type",
      "basics",
      "connection",
      "streams",
      "schedule",
      "ownership",
    ]);
  });

  it("has no type, schedule or ownership section when editing a push source", () => {
    expect(sourceEditorSections({ mode: "edit", descriptor: pusher }).map((s) => s.id)).toEqual([
      "basics",
      "connection",
      "streams",
    ]);
  });
});

describe("sourceEditorIssues", () => {
  it("blocks on a missing type and name before anything else", () => {
    const issues = sourceEditorIssues({ descriptor: null, values: values({ name: "" }), configValid: true });
    expect(issues.map((i) => i.message)).toEqual(["Choose a source type.", "Enter a name."]);
    expect(issues[0]?.anchor).toBe(sourceSectionAnchor("type"));
    expect(issues[1]?.anchor).toBe("source-name");
  });

  it("is empty for a valid draft", () => {
    expect(sourceEditorIssues({ descriptor: poller, values: values(), configValid: true })).toEqual([]);
  });

  it("anchors each blocker at its field, in page order", () => {
    const issues = sourceEditorIssues({
      descriptor: poller,
      values: values({ name: " ", intervalSeconds: 5, bindings: { metrics: null, logs: null } }),
      configValid: false,
      ownerRequired: true,
      ownerTeamId: null,
    });
    expect(issues.map((i) => [i.section, i.anchor])).toEqual([
      ["basics", "source-name"],
      ["connection", "source-config"],
      ["streams", "binding-metrics"],
      ["schedule", "source-interval"],
      ["ownership", sourceSectionAnchor("ownership")],
    ]);
  });

  it("does not ask for a team when the caller may create an un-owned source", () => {
    expect(
      sourceEditorIssues({ descriptor: poller, values: values(), configValid: true, ownerRequired: false }),
    ).toEqual([]);
  });
});

describe("summaries", () => {
  it("names each routed signal's stream", () => {
    expect(
      streamsSummary({
        descriptor: poller,
        selection: { metrics: "s1", logs: null },
        streamNames: { metrics: "Prod metrics" },
      }),
    ).toBe("Metrics to Prod metrics, Logs not routed");
    expect(streamsSummary({ descriptor: poller, selection: {} })).toBe("No signal routed yet");
  });

  it("marks the type default interval", () => {
    expect(scheduleSummary({ descriptor: poller, intervalSeconds: null })).toContain("(type default)");
    expect(scheduleSummary({ descriptor: poller, intervalSeconds: 300 })).not.toContain("default");
  });

  it("warns that a push token is shown once on create only", () => {
    const create = sourceSaveSummary({ mode: "create", descriptor: pusher, values: values({ bindings: { logs: "s" } }) });
    expect(create).toHaveLength(2);
    expect(create[1]).toContain("shown once");
    const edit = sourceSaveSummary({ mode: "edit", descriptor: pusher, values: values({ bindings: { logs: "s" } }) });
    expect(edit).toEqual(["Saves prod and routes it into 1 stream."]);
  });
});

describe("links and prefill", () => {
  it("round-trips a stream preset and a return path", () => {
    const href = sourceCreateHref({ signal: "metrics", streamId: "s1", returnTo: "/metric-streams/s1" });
    expect(href.startsWith("/settings/telemetry/source/new?")).toBe(true);
    const prefill = parseSourceEditorPrefill(new URLSearchParams(href.split("?")[1]));
    expect(prefill).toEqual({ signal: "metrics", streamId: "s1", returnTo: "/metric-streams/s1" });
  });

  it("drops an unknown signal, a stream without its signal and off-site return paths", () => {
    expect(
      parseSourceEditorPrefill(
        new URLSearchParams({ signal: "bogus", stream: "s1", returnTo: "//evil.example" }),
      ),
    ).toEqual({});
    expect(parseSourceEditorPrefill(new URLSearchParams({ returnTo: "https://evil.example" }))).toEqual({});
  });

  it("builds the edit link and falls back to the Sources list on exit", () => {
    expect(sourceEditHref({ sourceId: "abc" })).toBe("/settings/telemetry/source/abc");
    expect(sourceEditorExitPath({})).toBe("/settings/telemetry");
    expect(sourceEditorExitPath({ returnTo: "/log-streams/x" })).toBe("/log-streams/x");
  });
});
