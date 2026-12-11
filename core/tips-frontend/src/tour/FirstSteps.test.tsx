import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { registerChapterRoutes } from "./test-route-gates";
import { act, cleanup, render } from "@testing-library/react";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import {
  catalogAccess,
  catalogTourContribution,
} from "@checkstack/catalog-common";
import {
  healthCheckAccess,
  healthcheckTourContribution,
} from "@checkstack/healthcheck-common";
import { notificationTourContribution } from "@checkstack/notification-common";
import {
  FIRST_STEPS_CHAPTER_ID,
  resolveContributedChapters,
  tipsTourContribution,
} from "@checkstack/tips-common";

const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();

// Contributed in the "wrong" order on purpose: assembly sorts by `order`.
const contributions = [
  notificationTourContribution,
  healthcheckTourContribution,
  catalogTourContribution,
  tipsTourContribution,
];
const chapters = resolveContributedChapters({
  chapters: contributions.flatMap((c) => c.chapters),
  steps: contributions.flatMap((c) => c.steps),
});
const firstSteps = chapters.find((c) => c.id === FIRST_STEPS_CHAPTER_ID);

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
}));
let stepDone: Record<string, (() => boolean | undefined) | undefined> = {};
mock.module("./useTourContributions", () => ({
  useTourContributions: () => ({ chapters, stepDone }),
}));
afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { LevelProbes } = await import("./LevelProbes");
const { StepDoneProbes } = await import("./StepDoneProbes");
const { resetVerdictsForUser, useVerdicts, visibleSteps } = await import(
  "./verdict-store"
);
const { useTourModel } = await import("./useTourModel");

const rule = (access: { pluginId: string; id: string }) =>
  `${access.pluginId}.${access.id}`;

async function stepIds(): Promise<string[] | undefined> {
  let ids: string[] | undefined;
  function Reader() {
    const model = useTourModel();
    const verdicts = useVerdicts();
    const entry = model.usable.find((u) => u.chapter.id === FIRST_STEPS_CHAPTER_ID);
    ids = entry
      ? visibleSteps({ chapter: entry.chapter, level: entry.level, verdicts }).map(
          (step) => step.id,
        )
      : undefined;
    return null;
  }
  await act(async () => {
    render(
      <>
        <LevelProbes chapters={chapters} />
        <Reader />
      </>,
    );
  });
  return ids;
}

describe("First steps: platform chapter, steps contributed by their plugins", () => {
  beforeEach(() => {
    cleanup();
    stepDone = {};
    harness.reset();
    harness.setApi("auth.api", {
      useSession: () => ({ data: { user: { id: "u1" } }, isPending: false }),
    });
    resetVerdictsForUser({ userId: undefined });
    resetVerdictsForUser({ userId: "u1" });
    registerChapterRoutes({ chapters });
  });

  it("is a platform chapter in the tips namespace, ordered by step order", () => {
    expect(FIRST_STEPS_CHAPTER_ID).toBe("tips.first-steps");
    expect(firstSteps?.levels[0]?.steps.map((s) => s.id)).toEqual([
      "add-system",
      "attach-check",
      "enable-channel",
      "connect-channel",
    ]);
  });

  it("global-rule holder: every step they can act on", async () => {
    harness.hold([
      rule(catalogAccess.system.manage),
      rule(healthCheckAccess.configuration.manage),
    ]);
    expect(await stepIds()).toEqual([
      "add-system",
      "attach-check",
      "connect-channel",
    ]);
  });

  it("team creator grant only (no global rule): the steps their grant allows", async () => {
    harness.holdTeam({ canCreate: true });
    const ids = await stepIds();
    expect(ids).toContain("add-system");
    expect(ids).toContain("connect-channel");
  });

  it("a notification admin is first sent to turn a channel on (channels ship switched off)", async () => {
    // Regression (UX critic H7): "Connect a notification channel" was a dead
    // end on a fresh install, because every channel ships disabled.
    harness.hold(["*"]);
    expect(await stepIds()).toEqual([
      "add-system",
      "attach-check",
      "enable-channel",
      "connect-channel",
    ]);
  });

  it("no grant: only the personal step, so a viewer still has somewhere to start", async () => {
    expect(await stepIds()).toEqual(["connect-channel"]);
  });

  it("an established instance: First steps is completed once every usable step is detected done", async () => {
    harness.hold([
      rule(catalogAccess.system.manage),
      rule(healthCheckAccess.configuration.manage),
    ]);
    const done = () => true;
    stepDone = {
      [`${FIRST_STEPS_CHAPTER_ID}/add-system`]: done,
      [`${FIRST_STEPS_CHAPTER_ID}/attach-check`]: done,
      [`${FIRST_STEPS_CHAPTER_ID}/connect-channel`]: done,
    };
    let completed: ReadonlySet<string> | undefined;
    function Reader() {
      completed = useTourModel().completed;
      return null;
    }
    await act(async () => {
      render(
        <>
          <LevelProbes chapters={chapters} />
          <StepDoneProbes stepDone={stepDone} />
          <Reader />
        </>,
      );
    });
    expect(completed?.has(FIRST_STEPS_CHAPTER_ID)).toBe(true);
  });

  it("a fresh instance: one undone step keeps it open", async () => {
    harness.hold([rule(catalogAccess.system.manage)]);
    stepDone = {
      [`${FIRST_STEPS_CHAPTER_ID}/add-system`]: () => true,
      [`${FIRST_STEPS_CHAPTER_ID}/connect-channel`]: () => false,
    };
    let completed: ReadonlySet<string> | undefined;
    function Reader() {
      completed = useTourModel().completed;
      return null;
    }
    await act(async () => {
      render(
        <>
          <LevelProbes chapters={chapters} />
          <StepDoneProbes stepDone={stepDone} />
          <Reader />
        </>,
      );
    });
    expect(completed?.has(FIRST_STEPS_CHAPTER_ID)).toBe(false);
  });

  it("a plugin that is not installed adds no step and the chapter still works", () => {
    const without = resolveContributedChapters({
      chapters: [...tipsTourContribution.chapters],
      steps: catalogTourContribution.steps,
    });
    expect(without[0]?.levels[0]?.steps.map((s) => s.id)).toEqual(["add-system"]);
  });
});
