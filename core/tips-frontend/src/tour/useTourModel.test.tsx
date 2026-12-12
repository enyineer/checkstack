import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { registerChapterRoutes } from "./test-route-gates";
import { act, cleanup, render } from "@testing-library/react";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import {
  widgetsAccess,
  widgetsResourceTypes,
  widgetsTourContribution,
} from "../testing/fixture-plugin.test-utils";

const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();
const chapter = widgetsTourContribution.chapters[0];

/** The harness's flat answer of one read (`data` plus the gate verdict). */
interface HarnessRead {
  data?: unknown;
  allowed: boolean;
}

/**
 * The gate harness answers `useGatedQuery` with a flat result; the tour model
 * reads it as a `GatedRead`, so serve the same answer in that shape: denied
 * without the rule, loading until data is set, else ready.
 */
function asGatedRead(read: HarnessRead): realFrontendApi.GatedRead<unknown> {
  if (!read.allowed) return realFrontendApiModule.staticRead({ state: "denied" });
  if (read.data === undefined) return realFrontendApiModule.staticRead({ state: "loading" });
  return realFrontendApiModule.staticRead({ state: "ready", data: read.data });
}

const usePluginClient = (
  definition: Parameters<typeof harness.usePluginClient>[0],
): Record<string, Record<string, unknown>> => {
  const client = harness.usePluginClient(definition) as Record<
    string,
    Record<string, unknown> & { useGatedQuery?: () => HarnessRead }
  >;
  return Object.fromEntries(
    Object.entries(client).map(([name, procedure]) => {
      const { useGatedQuery } = procedure;
      return [
        name,
        useGatedQuery
          ? { ...procedure, useGatedQuery: () => asGatedRead(useGatedQuery()) }
          : procedure,
      ];
    }),
  );
};

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient,
}));
mock.module("./useTourContributions", () => ({
  useTourContributions: () => ({ chapters: [chapter], stepDone: {} }),
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { LevelProbes } = await import("./LevelProbes");
const { useTourModel } = await import("./useTourModel");
const { resetVerdictsForUser, useVerdicts, visibleSteps } = await import(
  "./verdict-store"
);

const MANAGE = `${widgetsAccess.widget.manage.pluginId}.${widgetsAccess.widget.manage.id}`;
const READ = `${widgetsAccess.widget.read.pluginId}.${widgetsAccess.widget.read.id}`;

type Model = ReturnType<typeof useTourModel>;

async function modelFor(): Promise<Model> {
  let latest: Model | undefined;
  function Reader() {
    latest = useTourModel();
    return null;
  }
  await act(async () => {
    render(
      <>
        <LevelProbes chapters={[chapter]} />
        <Reader />
      </>,
    );
  });
  if (!latest) throw new Error("model not rendered");
  return latest;
}

describe("the tour model gives each principal the chapters the real UI would", () => {
  beforeEach(() => {
    harness.reset();
    harness.setApi("auth.api", {
      useSession: () => ({ data: { user: { id: "u1" } }, isPending: false }),
    });
    resetVerdictsForUser({ userId: undefined });
    resetVerdictsForUser({ userId: "u1" });
    registerChapterRoutes({ chapters: [chapter] });
  });

  const level = (model: Model) =>
    model.usable.find((entry) => entry.chapter.id === chapter.id)?.level;

  it("global-rule holder: the edit text", async () => {
    harness.hold([MANAGE]);
    expect(level(await modelFor())).toBe("edit");
  });

  it("team creator grant only (no global rule): the edit text", async () => {
    harness.holdTeam({ canCreate: true });
    expect(level(await modelFor())).toBe("edit");
  });

  it("team viewer grant only: the view text", async () => {
    harness.holdTeam({ types: [widgetsResourceTypes.widget] });
    expect(level(await modelFor())).toBe("view");
  });

  it("global reader: the view text", async () => {
    harness.hold([READ]);
    expect(level(await modelFor())).toBe("view");
  });

  it("a team grant whose pages the route gates deny: the chapter is hidden like the sidebar entry", async () => {
    // Regression (UX critic H6): the team-only user was offered Dependencies,
    // Anomalies and SLOs; every "Open it" ended in Access denied because the
    // pages are gated on a global rule the person does not hold.
    harness.holdTeam({ types: [widgetsResourceTypes.widget] });
    registerChapterRoutes({
      chapters: [chapter],
      gate: { anyRule: [widgetsAccess.widget.manage] },
    });
    expect(level(await modelFor())).toBeUndefined();
  });

  it("a step whose page the person cannot reach is dropped, the chapter stays", async () => {
    harness.holdTeam({ types: [widgetsResourceTypes.widget] });
    const [first, ...rest] = chapter.covers;
    registerChapterRoutes({
      chapters: [chapter],
      gates: Object.fromEntries(
        rest.map((route) => [route.id, { anyRule: [widgetsAccess.widget.manage] }]),
      ),
    });
    const model = await modelFor();
    expect(level(model)).toBe("view");
    let steps: ReturnType<typeof visibleSteps> = [];
    function StepReader() {
      steps = visibleSteps({ chapter, level: "view", verdicts: useVerdicts() });
      return null;
    }
    await act(async () => {
      render(<StepReader />);
    });
    const restIds = new Set(rest.map((route) => route.id));
    expect(steps.some((step) => step.route && restIds.has(step.route.id))).toBe(false);
    expect(steps.some((step) => step.route?.id === first?.id)).toBe(true);
  });

  it("no grant at all: the chapter is not usable", async () => {
    expect(level(await modelFor())).toBeUndefined();
  });

  it("a team membership change changes the access fingerprint", async () => {
    harness.setQueryData({ "auth.getMyTeams": { teams: [{ id: "t1", name: "A" }] } });
    const before = (await modelFor()).fingerprint;
    harness.setQueryData({
      "auth.getMyTeams": { teams: [{ id: "t1", name: "A" }, { id: "t2", name: "B" }] },
    });
    cleanup();
    resetVerdictsForUser({ userId: undefined });
    resetVerdictsForUser({ userId: "u1" });
    expect((await modelFor()).fingerprint).not.toBe(before);
  });

  it("a team role change (types the person reaches) changes the fingerprint", async () => {
    harness.setQueryData({ "auth.myAccessibleTypes": { types: [], byAction: { read: [], operate: [], manage: [] } } });
    const before = (await modelFor()).fingerprint;
    harness.setQueryData({
      "auth.myAccessibleTypes": {
        types: [],
        byAction: { read: [widgetsResourceTypes.widget], operate: [], manage: [] },
      },
    });
    cleanup();
    resetVerdictsForUser({ userId: undefined });
    resetVerdictsForUser({ userId: "u1" });
    expect((await modelFor()).fingerprint).not.toBe(before);
  });
});
