import {
  resolveText,
  type SettingsKeywordContribution,
} from "@checkstack/common";
import {
  accessSettingsPage,
  profileSettingsPage,
  signInSettingsPage,
} from "@checkstack/auth-common";
import type { AuthStrategy } from "@checkstack/auth-backend-api";

/**
 * PURE: the search words of the sections that talk about sign-in methods,
 * derived from the REGISTERED strategies (their id, label and `keywords`), so
 * a plugin that adds a sign-in method is found by its own name and no settings
 * definition names a vendor.
 */
export function strategySearchKeywords({
  strategies,
}: {
  strategies: readonly Pick<
    AuthStrategy<unknown>,
    "id" | "label" | "keywords"
  >[];
}): SettingsKeywordContribution[] {
  if (strategies.length === 0) return [];
  const keywords = strategies.flatMap((strategy) => [
    strategy.id,
    resolveText(strategy.label),
    ...(strategy.keywords ?? []).map((keyword) => resolveText(keyword)),
  ]);
  return [
    { pageId: signInSettingsPage.id, sectionId: "strategies", keywords },
    { pageId: accessSettingsPage.id, sectionId: "link-requests", keywords },
    { pageId: profileSettingsPage.id, sectionId: "sign-in-methods", keywords },
  ];
}
