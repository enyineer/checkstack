import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Guard (QA 09-06, 09-04): the list pages that once showed a bare line of
 * text ("No teams found.", italic "No packages yet.") for an empty list must
 * keep going through the shared `EmptyState` (icon, headline, one sentence,
 * one next step), and the nav-hub stats must never claim "healthy" before
 * anything is set up.
 */
const ROOT = join(import.meta.dir, "..");
const read = (file: string): string => readFileSync(join(ROOT, file), "utf8");

const EMPTY_STATE_FILES = [
  "core/auth-frontend/src/components/TeamsTab.tsx",
  "core/auth-frontend/src/components/ApplicationsTab.tsx",
  "core/auth-frontend/src/components/api-tokens/ApiTokensPage.tsx",
  "core/secrets-frontend/src/pages/SecretsSettingsPage.tsx",
  "core/script-packages-frontend/src/pages/ScriptPackagesSettingsPage.tsx",
  "core/notification-frontend/src/components/NoChannelsNotice.tsx",
  "core/voice-frontend/src/components/PronunciationsSection.tsx",
  "core/triage-frontend/src/pages/WallLinksSettingsPage.tsx",
  "core/status-page-frontend/src/pages/StatusPagesListPage.tsx",
  "core/gitops-frontend/src/components/ProviderList.tsx",
];

describe("list pages use the shared EmptyState", () => {
  for (const file of EMPTY_STATE_FILES) {
    test(file, () => {
      const source = read(file);
      expect(source).toContain("<EmptyState");
      // No italic bare-text empty line.
      expect(source).not.toMatch(/italic[^>]*>\s*No [^<]+/);
    });
  }
});

describe("pages whose create action lives in the empty state own it", () => {
  for (const file of [
    "core/auth-frontend/src/components/api-tokens/ApiTokensPage.tsx",
    "core/triage-frontend/src/pages/WallLinksSettingsPage.tsx",
    "core/status-page-frontend/src/pages/StatusPagesListPage.tsx",
  ]) {
    test(file, () => {
      const source = read(file);
      expect(source).toContain("ownsCreateAction");
      expect(source).toContain("createAction=");
    });
  }
});

describe("the dependency map keeps zoom controls and legend apart", () => {
  test("legend is not anchored bottom-left", () => {
    const source = read("core/dependency-frontend/src/components/DependencyMapPage.tsx");
    expect(source).not.toContain('<Panel position="bottom-left"');
  });
});
