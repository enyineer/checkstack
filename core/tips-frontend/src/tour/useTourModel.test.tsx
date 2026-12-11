import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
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

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
}));
mock.module("./useTourContributions", () => ({
  useTourContributions: () => ({ chapters: [chapter], stepDone: {} }),
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { LevelProbes } = await import("./LevelProbes");
const { useTourModel } = await import("./useTourModel");
const { resetVerdictsForUser } = await import("./verdict-store");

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
    harness.setQueryData({ "auth.myAccessibleTypes": { types: [] } });
    const before = (await modelFor()).fingerprint;
    harness.setQueryData({
      "auth.myAccessibleTypes": { types: [widgetsResourceTypes.widget] },
    });
    cleanup();
    resetVerdictsForUser({ userId: undefined });
    resetVerdictsForUser({ userId: "u1" });
    expect((await modelFor()).fingerprint).not.toBe(before);
  });
});
