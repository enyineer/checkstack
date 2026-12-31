import { useMemo } from "react";
import {
  useGatedCustomQuery,
  usePluginClientFactory,
  useSlotExtensions,
  type GatedRead,
} from "@checkstack/frontend-api";
import {
  ProblemStoryLinkSlot,
  ProblemsApi,
  resolveStoryLinks,
  storyLinkKey,
  type ProblemStory,
  type ResolveStoryLinksResult,
  type StoryLinkResolver,
} from "@checkstack/problems-common";

/**
 * Resolve a story's links in ONE batched pass (one call per owning plugin):
 * each target's current name, its href, and whether the viewer may read it.
 * Unreadable links come back hidden. The read is gated on the problem read the
 * page itself already made; the targets are checked by their owners.
 */
export function useStoryLinks({
  problemId,
  story,
}: {
  problemId: string;
  story: ProblemStory;
}): GatedRead<ResolveStoryLinksResult> {
  const client = usePluginClientFactory();
  const extensions = useSlotExtensions(ProblemStoryLinkSlot);
  const resolvers = useMemo(
    () =>
      new Map<string, StoryLinkResolver["resolve"]>(
        extensions.flatMap((extension) =>
          extension.metadata ? [[extension.metadata.namespace, extension.metadata.resolve] as const] : [],
        ),
      ),
    [extensions],
  );
  const linksKey = story.links.map((link) => `${storyLinkKey(link)}@${link.namespace}`).join(",");
  return useGatedCustomQuery({
    reads: ProblemsApi.contract.getProblem,
    gateInput: { id: problemId },
    queryKey: ["problems", "story-links", problemId, linksKey, resolvers.size],
    queryFn: () => resolveStoryLinks({ links: story.links, resolvers, client }),
    enabled: story.links.length > 0,
    staleTime: 30_000,
  });
}
