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
  streamSentence,
  ingestModeLabels,
  ingestModeText,
  NO_STREAM_TEXT,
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
  it("tells where each kind of data goes, in full sentences", () => {
    expect(streamSentence({ signal: "metrics", streamId: "s1", streamName: "Prod metrics" })).toBe(
      "Metrics go to Prod metrics.",
    );
    expect(streamSentence({ signal: "logs", streamId: "s1" })).toBe("Logs go to a stream.");
    expect(streamSentence({ signal: "logs", streamId: null })).toBe("Logs are not kept.");
    expect(NO_STREAM_TEXT).toBe("This source is not sent to any stream yet. Pick one below.");
  });

  it("marks the type default interval", () => {
    expect(scheduleSummary({ descriptor: poller, intervalSeconds: null })).toContain("(default)");
    expect(scheduleSummary({ descriptor: poller, intervalSeconds: 300 })).not.toContain("default");
  });

  // Every text of a new source, for each way data arrives and 0, 1 and 2 streams.
  const cases = {
    pull: poller,
    push: { ...pusher, signals: ["metrics", "logs"] },
    webhook: { ...poller, modes: ["webhook"], pull: undefined },
    listener: { ...poller, modes: ["listener"], pull: undefined },
    derive: { ...poller, modes: ["derive"], pull: undefined },
  } satisfies Record<string, SourceTypeDescriptor>;
  const streamCases: SourceEditorValues["bindings"][] = [
    {},
    { metrics: "a" },
    { metrics: "a", logs: "b" },
  ];

  it("reads as sentences for every type and number of streams", () => {
    const texts = Object.fromEntries(
      Object.entries(cases).map(([mode, descriptor]) => [
        mode,
        {
          labels: ingestModeLabels(descriptor),
          subtitle: ingestModeText(descriptor),
          create: streamCases.map((bindings) =>
            sourceSaveSummary({ mode: "create", descriptor, values: values({ bindings }) }).join(" "),
          ),
          edit: streamCases.map((bindings) =>
            sourceSaveSummary({ mode: "edit", descriptor, values: values({ bindings }) }).join(" "),
          ),
        },
      ]),
    );
    expect(texts).toMatchInlineSnapshot(`
      {
        "derive": {
          "create": [
            "Creates prod. Pick a stream for its data first.",
            "Creates prod. Its data goes to 1 stream.",
            "Creates prod. Its data goes to 2 streams.",
          ],
          "edit": [
            "Saves prod. Pick a stream for its data first.",
            "Saves prod. Its data goes to 1 stream.",
            "Saves prod. Its data goes to 2 streams.",
          ],
          "labels": [
            "Made from data you have",
          ],
          "subtitle": "Checkstack makes this data from data it already has.",
        },
        "listener": {
          "create": [
            "Creates prod. Pick a stream for its data first.",
            "Creates prod. Its data goes to 1 stream.",
            "Creates prod. Its data goes to 2 streams.",
          ],
          "edit": [
            "Saves prod. Pick a stream for its data first.",
            "Saves prod. Its data goes to 1 stream.",
            "Saves prod. Its data goes to 2 streams.",
          ],
          "labels": [
            "You send it",
          ],
          "subtitle": "Your systems send data to Checkstack.",
        },
        "pull": {
          "create": [
            "Creates prod. Pick a stream for its data first.",
            "Creates prod. Its data goes to 1 stream.",
            "Creates prod. Its data goes to 2 streams.",
          ],
          "edit": [
            "Saves prod. Pick a stream for its data first.",
            "Saves prod. Its data goes to 1 stream.",
            "Saves prod. Its data goes to 2 streams.",
          ],
          "labels": [
            "Checkstack fetches it",
          ],
          "subtitle": "Checkstack fetches the data on a schedule.",
        },
        "push": {
          "create": [
            "Creates prod. Pick a stream for its data first. You then copy its token into your tool.",
            "Creates prod. Its data goes to 1 stream. You then copy its token into your tool.",
            "Creates prod. Its data goes to 2 streams. You then copy its token into your tool.",
          ],
          "edit": [
            "Saves prod. Pick a stream for its data first.",
            "Saves prod. Its data goes to 1 stream.",
            "Saves prod. Its data goes to 2 streams.",
          ],
          "labels": [
            "You send it",
          ],
          "subtitle": "Your tools send data to Checkstack.",
        },
        "webhook": {
          "create": [
            "Creates prod. Pick a stream for its data first. You then copy its secret into the service.",
            "Creates prod. Its data goes to 1 stream. You then copy its secret into the service.",
            "Creates prod. Its data goes to 2 streams. You then copy its secret into the service.",
          ],
          "edit": [
            "Saves prod. Pick a stream for its data first.",
            "Saves prod. Its data goes to 1 stream.",
            "Saves prod. Its data goes to 2 streams.",
          ],
          "labels": [
            "You send it",
          ],
          "subtitle": "A service sends data to an address of Checkstack.",
        },
      }
    `);
    for (const { subtitle, create, edit } of Object.values(texts)) {
      for (const text of [subtitle, ...create, ...edit]) {
        expect(text).toMatch(/^[A-Z].*\.$/);
        // The name once, and no word of the plugin API.
        expect(text.match(/prod/g)?.length ?? 0).toBeLessThanOrEqual(1);
        expect(text).not.toMatch(/rout|signal|ingest|telemetry|Poller|Push/);
      }
    }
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
