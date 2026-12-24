import "../core/test-utils-frontend/src/setup";
import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";
import { resolveText } from "../core/common/src/index";
import type { FrontendPlugin } from "../core/frontend-api/src/plugin";
import { SidebarModeSlot } from "../core/frontend-api/src/index";
import { hostPluginRegistry } from "../core/frontend-api/src/host";
import { adminPersona } from "../core/test-utils-frontend/src/index";
import {
  resolveContributedChapters,
  type TourChapterDef,
} from "../core/tips-common/src/tour";
import * as authFrontend from "../core/auth-frontend/src/index";
import { collectContributions } from "./check-tour.logic";
import { loadFrontendPlugins } from "./lib/load-frontend-plugins";

/**
 * Guards over EVERY chapter of the welcome tour, with the app's real plugins and
 * its real sidebar:
 *
 *  - LATE-2: "Show me where" must find the entry of every step. The day this was
 *    written it failed in 10 of 21 chapters: entries in a folded group, an
 *    anchor of a page that has no entry of its own, and (from a settings page)
 *    every entry, because the Settings list had replaced the app's.
 *  - LATE-39 / AI-18: the steps use the words people see in the app.
 */

const persona = adminPersona();
const realAuthFrontend = { ...authFrontend };
mock.module("@checkstack/auth-frontend", () => ({
  ...realAuthFrontend,
  useGatePrincipal: () => ({ loading: false, principal: persona.principal }),
}));

/** Words a person outside the project does not know. */
const INTERNAL_WORDS =
  /\battach|\bdeclare|\(admin\)|\bstrateg|\bassertion|\bslugs?\b|kind registry|downstream|upstream|error budget|attribution|\bderived\b|\bfeed\b|\bgit-managed\b.*yaml/i;

let plugins: FrontendPlugin[] = [];
let chapters: TourChapterDef[] = [];

beforeAll(async () => {
  const loaded = await loadFrontendPlugins();
  expect(loaded.errors).toEqual([]);
  plugins = loaded.plugins;
  const contributions = collectContributions({ plugins });
  chapters = resolveContributedChapters({
    chapters: contributions.flatMap((contribution) => contribution.chapters),
    steps: contributions.flatMap((contribution) => contribution.steps),
  });
  hostPluginRegistry.reset();
  for (const plugin of plugins) {
    hostPluginRegistry.register({
      ...plugin,
      // Only what replaces the list: badges and starred items read data.
      extensions: (plugin.extensions ?? []).filter(
        (extension) => extension.slot.id === SidebarModeSlot.id,
      ),
    });
  }
}, 120_000);

afterAll(() => {
  hostPluginRegistry.reset();
  mock.module("@checkstack/auth-frontend", () => realAuthFrontend);
});

const stepsOf = (chapter: TourChapterDef) =>
  chapter.levels.flatMap((level) => level.steps);

describe("every tour chapter", () => {
  it("covers the chapters of the app", () => {
    expect(chapters.length).toBeGreaterThanOrEqual(21);
  });

  it("points only at sidebar entries that 'Show me where' brings into view, from Home and from Settings", async () => {
    const { sidebarShowsAnchor } = await import(
      "../core/frontend/src/components/sidebar-anchors.test-utils"
    );
    const anchors = new Map<string, string>();
    for (const chapter of chapters) {
      for (const step of stepsOf(chapter)) {
        if (step.anchor?.startsWith("nav:")) {
          anchors.set(step.anchor, `${chapter.id}/${step.id}`);
        }
      }
    }
    const missing: string[] = [];
    for (const at of ["/", "/settings/profile"]) {
      for (const mode of ["docked", "rail"] as const) {
        for (const [anchor, step] of anchors) {
          if (!sidebarShowsAnchor({ anchor, at, mode, persona })) {
            missing.push(`${step} (${anchor}) from ${at}, ${mode}`);
          }
        }
      }
    }
    expect(missing).toEqual([]);
  }, 120_000);

  it("uses plain words", () => {
    const found = chapters.flatMap((chapter) =>
      [
        chapter.promise,
        ...chapter.levels.map((level) => level.promise),
        ...stepsOf(chapter).flatMap((step) => [
          step.title,
          step.text,
          ...(step.action ? [step.action.label] : []),
        ]),
      ]
        .map((text) => resolveText(text))
        .filter((text) => INTERNAL_WORDS.test(text))
        .map((text) => `${chapter.id}: ${text}`),
    );
    expect(found).toEqual([]);
  });
});
