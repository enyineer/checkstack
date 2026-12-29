import type { StatusPage } from "@checkstack/status-page-common";

type LiveSettings = Pick<
  StatusPage,
  | "published"
  | "visibility"
  | "publishedEnvironmentIds"
  | "emailSubscriptionsEnabled"
  | "emailVerificationRequired"
>;

/**
 * What a change of settings would make a PUBLISHED page show to more people, in
 * words for the refusal. These settings have no draft: they are live on save. So
 * widening them is publishing and needs the publication rule, which a role on
 * the page does not include. Narrowing them never does.
 */
export function wideningChanges({
  page,
  changes,
}: {
  page: LiveSettings;
  changes: {
    [K in Exclude<keyof LiveSettings, "published">]?: LiveSettings[K] | null;
  };
}): string[] {
  if (!page.published) return [];
  const found: string[] = [];
  if (page.visibility === "authenticated" && changes.visibility === "public") {
    found.push("make it public");
  }
  const shown = page.publishedEnvironmentIds ?? [];
  if (changes.publishedEnvironmentIds !== undefined && shown.length > 0) {
    const next = changes.publishedEnvironmentIds ?? [];
    // An empty list means every environment.
    if (next.length === 0 || next.some((id) => !shown.includes(id))) {
      found.push("show more environments");
    }
  }
  if (!page.emailSubscriptionsEnabled && changes.emailSubscriptionsEnabled === true) {
    found.push("turn on email updates");
  }
  if (page.emailVerificationRequired && changes.emailVerificationRequired === false) {
    found.push("stop asking subscribers to confirm their address");
  }
  return found;
}
