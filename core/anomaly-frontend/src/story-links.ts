import { systemFilterHref } from "@checkstack/common";
import {
  ANOMALY_STORY_SYSTEM_FEED_KIND,
  AnomalyApi,
  anomalyRoutes,
} from "@checkstack/anomaly-common";
import { isAccessDeniedError, storyLinkKey, type StoryLinkResolver } from "@checkstack/problems-common";

/** The href of the anomalies page filtered to one system. */
export function anomalyFeedHref({ systemId }: { systemId: string }): string {
  return systemFilterHref({ route: anomalyRoutes.routes.index, systemId });
}

/**
 * Resolves story links of the `anomaly` namespace: "the anomalies of this
 * system". The feed is gated by the anomaly read rule (and the feed only shows
 * systems the viewer can read), so a viewer without the rule gets null and the
 * link is hidden. Pure given whether the viewer may read the feed.
 */
export function resolveAnomalyStoryLinks({
  links,
  canReadFeed,
}: {
  links: ReadonlyArray<{ kindId: string; resourceType: string; resourceId: string }>;
  canReadFeed: boolean;
}): Awaited<ReturnType<StoryLinkResolver["resolve"]>> {
  return Object.fromEntries(
    links.map((link) => [
      storyLinkKey(link),
      canReadFeed && link.kindId === ANOMALY_STORY_SYSTEM_FEED_KIND
        ? { name: "Anomalies", href: anomalyFeedHref({ systemId: link.resourceId }) }
        : null,
    ]),
  );
}

export const resolveAnomalyLinks: StoryLinkResolver["resolve"] = async ({ links, client }) => {
  let canReadFeed = true;
  try {
    await client(AnomalyApi).getAnomalyCounts.call({
      systemIds: links.map((link) => link.resourceId),
    });
  } catch (error) {
    // Only a refusal means "the viewer may not read the feed" (hide the link).
    // Any other failure is rethrown: the page then says it could not resolve
    // links, never that there are none.
    if (!isAccessDeniedError(error)) throw error;
    canReadFeed = false;
  }
  return resolveAnomalyStoryLinks({ links, canReadFeed });
};
