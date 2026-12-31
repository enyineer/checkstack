import { pluginMetadata } from "./plugin-metadata";
import { createElement, type ComponentType } from "react";
import {
  createSlot,
  type Extension,
  type ExtensionScope,
  type SlotOrdering,
} from "@checkstack/frontend-api";
import type { ProblemEvidence, ProblemKey, ProblemKind } from "./kind";
import type { ProblemDetail } from "./schemas";
import type { StoryLinkResolver } from "./story-links";

/** Which frozen evidence a renderer is showing. */
export type ProblemEvidenceMoment = "open" | "close" | "latest";

/** Context of a {@link ProblemEvidenceSlot} filler (untyped on the wire). */
export interface ProblemEvidenceContext {
  kindId: string;
  evidence: ProblemEvidence;
  moment: ProblemEvidenceMoment;
}

/** Metadata of a {@link ProblemEvidenceSlot} filler: the kind it renders. */
export interface ProblemEvidenceMetadata extends SlotOrdering {
  kindId: string;
}

/**
 * Evidence renderers on the problem page, one per kind. Do not fill it by hand:
 * use {@link defineProblemEvidenceRenderer}, which types the props from the
 * kind and parses the stored evidence first. Kinds without a renderer show
 * their evidence as a table.
 */
export const ProblemEvidenceSlot = createSlot<
  ProblemEvidenceContext,
  ProblemEvidenceMetadata
>({ plugin: pluginMetadata, id: "evidence" });

/** Props a kind's evidence renderer receives, typed from the kind. */
export interface ProblemEvidenceRendererProps<
  TEvidence extends ProblemEvidence,
> {
  evidence: TEvidence;
  moment: ProblemEvidenceMoment;
}

/**
 * The evidence renderer of one kind, for `createFrontendPlugin({ extensions })`.
 * The evidence prop is typed from the kind; stored evidence that no longer
 * matches the kind's schema (an older release) renders nothing, and the page
 * falls back to the table.
 *
 * ```tsx
 * export const queueLagEvidence = defineProblemEvidenceRenderer({
 *   scope: extensionScope({ plugin: pluginMetadata }),
 *   kind: queueLagProblem,
 *   component: ({ evidence }) => <StatTile label="Waiting jobs" value={String(evidence.pending)} />,
 * });
 * ```
 *
 * The extension id is minted by the scope as
 * `<contributorPluginId>.problem-evidence.<kindId>`: it is namespaced by the
 * plugin that contributes the renderer, never by the problems plugin.
 */
export function defineProblemEvidenceRenderer<
  TKey extends ProblemKey,
  TEvidence extends ProblemEvidence,
>({
  scope,
  kind,
  component: Renderer,
}: {
  /** The contributing plugin's scope (`extensionScope({ plugin: pluginMetadata })`). */
  scope: ExtensionScope;
  kind: ProblemKind<TKey, TEvidence>;
  component: ComponentType<ProblemEvidenceRendererProps<TEvidence>>;
}): Extension<typeof ProblemEvidenceSlot> {
  const Parsed = ({ evidence, moment }: ProblemEvidenceContext) => {
    const parsed = kind.evidence.safeValidate(evidence);
    if (!parsed.success) return null;
    return createElement(Renderer, { evidence: parsed.data, moment });
  };
  Parsed.displayName = `ProblemEvidence(${kind.id})`;
  return scope.slot(ProblemEvidenceSlot, {
    id: `problem-evidence.${kind.id}`,
    metadata: { kindId: kind.id },
    component: Parsed,
  });
}

/** Context of a {@link ProblemActionsSlot} filler. */
export interface ProblemActionsContext {
  problem: ProblemDetail;
}

/**
 * Actions in the problem page header, next to Follow (e.g. "Open incident"
 * from incident-frontend). A filler gates itself on its own contract.
 */
export const ProblemActionsSlot = createSlot<ProblemActionsContext>({ plugin: pluginMetadata, id: "detail.actions" });

/**
 * Short notes on the problem page about what did or did not happen for this
 * problem (e.g. why on-call was not alerted). A filler gates itself on its own
 * contract and renders nothing when it has nothing to say.
 */
export const ProblemNoticeSlot = createSlot<ProblemActionsContext>({ plugin: pluginMetadata, id: "detail.notices" });

/** Metadata of a {@link ProblemStoryLinkSlot} filler. */
export type ProblemStoryLinkMetadata = StoryLinkResolver;

/**
 * Resolvers of the links a problem story points at ("Where to look"). The
 * plugin that OWNS a link namespace contributes ONE resolver for it with
 * {@link defineStoryLinkResolver}; problems never imports a domain package.
 * The page resolves all of a story's links in one batched pass per namespace
 * (current name, href, and whether the viewer may read the target; unreadable
 * links are hidden).
 */
export const ProblemStoryLinkSlot = createSlot<undefined, ProblemStoryLinkMetadata>({ plugin: pluginMetadata, id: "story-links" });

/**
 * The link resolver of one namespace, for `createFrontendPlugin({ extensions })`.
 *
 * ```ts
 * defineStoryLinkResolver({
 *   scope: ext,
 *   namespace: "stations",
 *   resolve: async ({ links, client }) => {
 *     const { items } = await client(StationApi).listStations.call({});
 *     return Object.fromEntries(
 *       links.map((link) => {
 *         const station = items.find((item) => item.id === link.resourceId);
 *         return [storyLinkKey(link), station ? { name: station.name, href: `/stations/${station.id}` } : null];
 *       }),
 *     );
 *   },
 * });
 * ```
 */
export function defineStoryLinkResolver({
  scope,
  namespace,
  resolve,
}: {
  scope: ExtensionScope;
  namespace: string;
  resolve: StoryLinkResolver["resolve"];
}): Extension<typeof ProblemStoryLinkSlot> {
  return scope.metadata(ProblemStoryLinkSlot, {
    id: `story-links.${namespace}`,
    metadata: { namespace, resolve },
  });
}
