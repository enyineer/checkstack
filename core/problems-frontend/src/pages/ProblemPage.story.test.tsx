import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { z } from "zod";
import { Versioned, testPluginMetadata } from "@checkstack/common";
import { createFrontendPlugin, extensionScope } from "@checkstack/frontend-api";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import {
  fireEvent,
  mockApi,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import {
  ProblemsApi,
  defineProblemEvidenceRenderer,
  defineProblemKind,
  defineStoryLinkResolver,
  problemsRoutes,
  storyLinkKey,
  type ProblemDetail,
  type ProblemStory,
  type StoryLink,
} from "@checkstack/problems-common";
import { fixtureHealthKind } from "@checkstack/problems-common/testing";
import problemsPlugin from "../index";

const MIN = 60_000;
const openedAt = new Date("2026-06-01T04:38:00Z");
const t = (key: string, value: string, params?: Record<string, string | number>) => ({
  key: `demo.${key}`,
  default: value,
  ...(params ? { params } : {}),
});

function item(id: string, name: string, state: "failing" | "ok", age?: string) {
  return {
    id,
    label: t(id, name),
    state,
    facts: age === undefined ? [] : [{ field: t("age", "Last sample age"), value: age, expected: "under 60 s" }],
  };
}

const atOpen: ProblemStory = {
  headline: t("h", "4 of 5 metrics stopped reporting"),
  findings: [
    {
      id: "stalled",
      symptom: t("stalled", "Stopped receiving samples"),
      items: [
        item("m1", "Connections", "failing", "246 s"),
        item("m2", "Messages", "failing", "200 s"),
        item("m3", "Clients", "failing", "100 s"),
        item("m4", "Channels", "failing", "90 s"),
        item("m5", "Uptime", "ok"),
      ],
    },
  ],
  links: [],
};

const latest: ProblemStory = {
  ...atOpen,
  trend: "same",
  findings: [
    {
      id: "stalled",
      symptom: t("stalled", "Stopped receiving samples"),
      items: [
        item("m1", "Connections", "failing", "786 s"),
        item("m2", "Messages", "failing", "200 s"),
        item("m3", "Clients", "ok"),
        item("m4", "Channels", "failing", "90 s"),
        item("m5", "Uptime", "ok"),
      ],
    },
  ],
  links: [
    link({ role: "subject", id: "stream-1", label: "Centrifugo stream" }),
    link({ role: "primary", id: "check-1", label: "Open check" }),
    link({ role: "related", id: "stream-1", label: "Metric stream" }),
    link({ role: "related", id: "secret-1", label: "Secret thing" }),
  ],
};

function link({ role, id, label }: { role: StoryLink["role"]; id: string; label: string }): StoryLink {
  return {
    namespace: "demo",
    kindId: id.startsWith("check") ? "check" : "stream",
    label: t(`l-${id}-${role}`, label),
    resourceType: "demo.thing",
    resourceId: id,
    role,
  };
}

function problem(overrides: Partial<ProblemDetail> = {}): ProblemDetail {
  return {
    id: "p-1",
    kindId: "metricstream.metric-window",
    kindLabel: "Metric window",
    icon: "Activity",
    title: "Centrifugo is not reporting",
    summary: null,
    severity: "critical",
    state: "open",
    systemId: null,
    environmentId: null,
    openedAt,
    lastBadAt: openedAt,
    recoveringSince: null,
    closeAt: null,
    closedAt: null,
    flapCount: 0,
    flapStartedAt: null,
    occurrence: 1,
    responderUserId: null,
    responderName: null,
    href: "/problems/p-1",
    key: { streamId: "stream-1" },
    evidenceAtOpen: { staleSeconds: 246, streamName: "Centrifugo" },
    evidenceAtClose: null,
    evidenceLatest: { staleSeconds: 786, streamName: "Centrifugo" },
    story: latest,
    storyAtOpen: atOpen,
    hasStory: true,
    recoveryMs: 5 * MIN,
    flapLookbackMs: 60 * MIN,
    stableMs: 45 * MIN,
    mutedBy: null,
    events: Array.from({ length: 7 }, (_, i) => ({
      seq: i + 1,
      at: new Date(openedAt.getTime() + i * MIN),
      type: i === 0 ? ("opened" as const) : ("failing" as const),
      severity: "critical" as const,
      note: null,
    })),
    previousOccurrences: [],
    links: [],
    eventsTruncated: false,
    ...overrides,
  };
}

const scope = extensionScope({ plugin: { pluginId: "story-test" } });
afterEach(() => hostPluginRegistry.reset());
const linkResolver = defineStoryLinkResolver({
  scope,
  namespace: "demo",
  resolve: async ({ links }) =>
    Object.fromEntries(
      links.map((l) => [
        storyLinkKey(l),
        // The viewer may not read the secret thing: the owner answers null.
        l.resourceId === "secret-1"
          ? null
          : { name: l.resourceId === "stream-1" ? "Centrifugo" : "API check", href: `/demo/${l.resourceId}` },
      ]),
    ),
});

const rendererKind = defineProblemKind({
  plugin: { pluginId: "metricstream" },
  id: "metric-window",
  label: "Metric window",
  description: "A metric stopped reporting.",
  icon: "Activity",
  key: new Versioned({ version: 1, schema: z.object({ systemId: z.string(), environmentId: z.string().nullable() }) }),
  evidence: new Versioned({
    version: 1,
    schema: z.object({ staleSeconds: z.number(), streamName: z.string() }),
  }),
  gate: fixtureHealthKind.gate,
  gateId: () => "g",
  recovery: { defaultMs: 60_000 },
});
const evidenceRenderer = defineProblemEvidenceRenderer({
  scope,
  kind: rendererKind,
  component: ({ evidence }) => (
    <p data-testid="custom-renderer">
      {evidence.streamName} silent for {evidence.staleSeconds} seconds
    </p>
  ),
});

async function renderPage(detail: ProblemDetail) {
  // The owning plugins' contributions: a link resolver and an evidence renderer.
  hostPluginRegistry.register(
    createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "story-test" }),
      extensions: [linkResolver, evidenceRenderer],
    }),
  );
  return renderPlugin({
    plugin: problemsPlugin,
    route: problemsRoutes.routes.detail,
    routeParams: { problemId: detail.id },
    apis: [mockApi(ProblemsApi, { getProblem: async () => detail })],
  });
}

/** A raw plugin id shown as text: `<plugin>.<slug>` or a kebab id like `metric-window` with a dotted prefix. */
const RAW_ID = /\b(metricstream|healthcheck|satellite|anomaly|slo|logstream|tracestream)\.[a-z][a-z0-9-]*\b/;

describe("ProblemPage with a story", () => {
  it("leads with the headline, the trend and the facts that moved", async () => {
    const view = await renderPage(problem());
    const headline = await view.findByTestId("problem-headline");
    expect(headline.textContent).toContain("4 of 5 metrics stopped reporting");
    expect(headline.textContent).toContain("Getting better");
    // The one findings group is open right below with the same facts.
    expect(view.queryByTestId("problem-headline-facts")).toBeNull();
  });

  it("shows the facts that moved when the findings are folded", async () => {
    const second = { ...latest.findings[0]!, id: "slow", symptom: t("slow", "Responding slowly") };
    const view = await renderPage(problem({ story: { ...latest, findings: [...latest.findings, second] } }));
    await view.findByTestId("problem-findings");
    expect(view.getByTestId("problem-headline-facts").textContent).toContain("786 s, was 246 s");
  });

  it("does not repeat the title as a headline", async () => {
    const title = "Centrifugo is not reporting";
    const view = await renderPage(
      problem({ title, story: { ...atOpen, headline: t("h", `${title}.`) }, storyAtOpen: atOpen }),
    );
    await view.findByTestId("problem-findings");
    expect(view.queryByTestId("problem-headline")).toBeNull();
    expect(view.getAllByText(new RegExp(title))).toHaveLength(1);
  });

  it("tells a closed problem as a start and an end, with no trend and nothing failing now", async () => {
    const closedAt = new Date(openedAt.getTime() + 33_589);
    const recovered: ProblemStory = {
      ...atOpen,
      headline: t("ok", "All metrics report again"),
      findings: [
        { ...atOpen.findings[0]!, items: atOpen.findings[0]!.items.map((i) => ({ ...i, state: "ok" as const })) },
      ],
    };
    const view = await renderPage(
      problem({
        state: "closed",
        closedAt,
        story: recovered,
        events: [
          { seq: 1, at: openedAt, type: "opened", severity: "critical", note: "Centrifugo is not reporting" },
          { seq: 2, at: closedAt, type: "closed", severity: "critical", note: "4 minutes without coming back" },
        ],
      }),
    );
    const card = await view.findByTestId("problem-headline");
    const text = card.textContent ?? "";
    expect(text).toContain("What happened");
    expect(text).toContain("Started");
    expect(text).toContain("4 of 5 metrics stopped reporting");
    expect(text).toContain("Ended");
    expect(text).toContain("All metrics report again");
    expect(text).toContain("4 minutes without coming back");
    const page = view.container.textContent ?? "";
    expect(page).toContain("What was affected");
    // Whole seconds: nobody reads the milliseconds of a problem.
    expect(page).toContain("33 s");
    expect(page).not.toContain("589 ms");
    expect(page).not.toMatch(/Getting (?:better|worse)|\d failing|What is affected/);
  });

  it("groups findings: a single group opens, with a state chip and a then-to-now delta per item", async () => {
    const view = await renderPage(problem());
    await view.findByTestId("problem-findings");
    const items = view.getAllByTestId("finding-item");
    const connections = items.find((el) => el.textContent?.includes("Connections"))!;
    expect(connections.getAttribute("data-state")).toBe("failing");
    expect(connections.textContent).toContain("786 s, was 246 s");
    expect(connections.textContent).toContain("expected under 60 s");
    const clients = items.find((el) => el.textContent?.includes("Clients"))!;
    expect(clients.getAttribute("data-state")).toBe("recovered");
  });

  it("folds healthy items into N items OK", async () => {
    const view = await renderPage(problem());
    await view.findByTestId("problem-findings");
    const fold = view.getByTestId("finding-healthy");
    expect(fold.textContent).toContain("1 item OK");
    expect(fold.textContent).not.toContain("Uptime");
    fireEvent.click(fold.querySelector("button")!);
    expect(fold.textContent).toContain("Uptime");
  });

  it("shows item chips while a group is collapsed (several groups)", async () => {
    const second = { ...latest.findings[0]!, id: "slow", symptom: t("slow", "Responding slowly") };
    const view = await renderPage(problem({ story: { ...latest, findings: [...latest.findings, second] } }));
    await view.findByTestId("problem-findings");
    expect(view.queryAllByTestId("finding-item")).toHaveLength(0);
    const chips = view.getAllByTestId("finding-chips")[0]!;
    expect(chips.textContent).toContain("Connections");
    fireEvent.click(view.getAllByRole("button", { name: /Stopped receiving samples/ })[0]!);
    expect(view.getAllByTestId("finding-item").length).toBeGreaterThan(0);
  });

  it("resolves links in one pass: subject chip, primary action, related link; hides the unreadable one", async () => {
    const view = await renderPage(problem());
    const subjects = await view.findByTestId("problem-subjects");
    expect(subjects.textContent).toContain("Centrifugo");
    const action = await view.findByRole("link", { name: "Open check" });
    expect(action.getAttribute("href")).toBe("/demo/check-1");
    const where = await view.findByTestId("problem-where-to-look");
    await waitFor(() => expect(where.textContent).toContain("Metric stream"));
    expect(where.textContent).not.toContain("Secret thing");
    expect(view.container.textContent).not.toContain("Secret thing");
  });

  it("never shows a raw plugin id in the default view", async () => {
    const view = await renderPage(problem());
    await view.findByTestId("problem-headline");
    await waitFor(() => expect(view.queryByTestId("problem-where-to-look")).not.toBeNull());
    const text = view.container.textContent ?? "";
    expect(text).not.toMatch(RAW_ID);
    expect(text).not.toContain("metric-window");
    expect(text).not.toContain("p-1");
  });

  it("keeps ids and raw JSON one fold away in Technical details", async () => {
    const view = await renderPage(problem());
    await view.findByTestId("problem-headline");
    expect(view.queryByTestId("problem-raw-json")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: /Technical details/ }));
    fireEvent.click(await view.findByRole("button", { name: /Raw evidence/ }));
    expect((await view.findByTestId("problem-raw-json")).textContent).toContain("staleSeconds");
    // The kind ships a story, so its own renderer moved here.
    expect(view.getAllByTestId("custom-renderer").length).toBeGreaterThan(0);
  });

  it("shows the last five timeline events and folds the earlier ones", async () => {
    const view = await renderPage(problem());
    const timeline = await view.findByTestId("problem-timeline");
    expect(timeline.querySelectorAll("li")).toHaveLength(5);
    expect(view.getByRole("button", { name: /Earlier events/ })).toBeTruthy();
  });
});

describe("ProblemPage without a story", () => {
  const noStory = (overrides: Partial<ProblemDetail> = {}) =>
    problem({
      story: { headline: t("d", "Centrifugo is not reporting"), findings: [], links: [] },
      storyAtOpen: null,
      hasStory: false,
      ...overrides,
    });

  it("lets the kind's evidence renderer fill the Findings position", async () => {
    const view = await renderPage(noStory());
    const findings = await view.findByTestId("problem-findings");
    await waitFor(() =>
      expect(findings.querySelector("[data-testid='custom-renderer']")?.textContent).toContain(
        "Centrifugo silent for 246 seconds",
      ),
    );
    // Not duplicated into the technical details.
    fireEvent.click(view.getByRole("button", { name: /Technical details/ }));
    expect(view.getAllByTestId("custom-renderer")).toHaveLength(2);
  });

  it("falls back to a labeled table (no raw field paths) when the kind has no renderer", async () => {
    const view = await renderPage(noStory({ kindId: "satellite.offline" }));
    const findings = await view.findByTestId("problem-findings");
    expect(findings.textContent).toContain("Stale seconds");
    expect(findings.textContent).toContain("Stream name");
    expect(findings.textContent).not.toContain("staleSeconds");
    expect(view.container.textContent ?? "").not.toMatch(RAW_ID);
  });

  it("shows no Where to look section for a story without links", async () => {
    const view = await renderPage(noStory());
    await view.findByTestId("problem-findings");
    expect(view.queryByTestId("problem-where-to-look")).toBeNull();
  });

  it("says so when a link namespace cannot be resolved instead of showing nothing", async () => {
    const story: ProblemStory = {
      headline: t("h", "Something"),
      findings: [],
      links: [{ ...link({ role: "related", id: "x-1", label: "Somewhere" }), namespace: "unknown-owner" }],
    };
    const view = await renderPage(noStory({ story }));
    await waitFor(() => expect(view.container.textContent).toContain("Could not load some links."));
  });
});
