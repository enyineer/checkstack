import React, { useMemo } from "react";
import { MarkdownBlock } from "@checkstack/ui";
import { useSlotExtensions } from "@checkstack/frontend-api";
import {
  BUILTIN_WIDGET_IDS,
  StatusWidgetRendererSlot,
  statusWidgetRenderer,
  TextDtoSchema,
  HeadingDtoSchema,
  LinksDtoSchema,
  ImageDtoSchema,
  type BuildDetailHref,
  type PublicMentionResolver,
  type StatusWidgetRendererProps,
  type TextDto,
  type HeadingDto,
  type LinksDto,
  type ImageDto,
  type ResolvedBlock,
} from "@checkstack/status-page-common";
import {
  mergeWidgetRenderers,
  type WidgetRenderer,
  type WidgetRendererMap,
} from "./renderer-map";

export {
  mergeWidgetRenderers,
  type WidgetRenderer,
  type WidgetRendererMap,
} from "./renderer-map";

/**
 * PURE public widget renderers. The single security rule for this layer: a
 * renderer receives the resolver's already-allow-listed `data` as props and has
 * NO data-fetching ability (no RPC client, no fetch). Both the admin preview and
 * the public page render through this registry.
 *
 * status-page ships ONLY the content widgets (text, heading, links, image,
 * divider): they bind no domain resource. Every domain widget (incidents,
 * maintenance, system health, ...) is rendered by the plugin that owns it,
 * contributed through `StatusWidgetRendererSlot` from that plugin's lean public
 * remote, so the lean custom-domain bundle can load it on demand.
 */

type RendererProps<TDto> = StatusWidgetRendererProps<TDto>;

/**
 * The optional per-block heading ("Block heading" in the builder) for content
 * widgets that are not wrapped in a Section (which renders the label itself).
 */
const BlockLabel: React.FC<{ label?: string }> = ({ label }) =>
  label ? (
    <h3 className="mb-2 text-sm font-semibold text-muted-foreground">
      {label}
    </h3>
  ) : null;

const TextRenderer: React.FC<RendererProps<TextDto>> = ({
  data,
  label,
  resolveMention,
}) => {
  // A Text block is operator-authored markdown, so it can carry `#` mentions
  // just like an update can - and they resolve under the same page-scoped rule.
  if (!data.markdown.trim()) return null;
  return (
    <div>
      <BlockLabel label={label} />
      <div className="text-sm leading-relaxed text-muted-foreground">
        <MarkdownBlock {...(resolveMention ? { resolveMention } : {})}>
          {data.markdown}
        </MarkdownBlock>
      </div>
    </div>
  );
};

const HeadingRenderer: React.FC<RendererProps<HeadingDto>> = ({ data, label }) => {
  if (!data.text) return null;
  const size =
    data.level === 1
      ? "text-2xl"
      : data.level === 2
        ? "text-xl"
        : "text-lg";
  return (
    <div>
      <BlockLabel label={label} />
      <h2 className={`pt-2 font-semibold tracking-tight ${size}`}>
        {data.text}
      </h2>
    </div>
  );
};

const LinksRenderer: React.FC<RendererProps<LinksDto>> = ({ data, label }) => {
  if (data.links.length === 0) return null;
  return (
    <div>
      <BlockLabel label={label} />
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {data.links.map((l, i) => (
          <a
            key={i}
            href={l.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-medium text-link hover:underline"
          >
            {l.label}
          </a>
        ))}
      </div>
    </div>
  );
};

const ImageRenderer: React.FC<RendererProps<ImageDto>> = ({ data, label }) => {
  return (
    <div>
      <BlockLabel label={label} />
      <img
        src={data.url}
        alt={data.alt ?? ""}
        style={
          data.maxHeight ? { maxHeight: data.maxHeight } : undefined
        }
        className="object-contain"
      />
    </div>
  );
};

const DividerRenderer: React.FC<RendererProps<unknown>> = () => (
  <hr className="border-border" />
);

/** The content renderers status-page ships itself, keyed by widget-type id. */
export const BUILTIN_WIDGET_RENDERERS: Record<string, WidgetRenderer> = {
  [BUILTIN_WIDGET_IDS.text]: statusWidgetRenderer({
    dtoSchema: TextDtoSchema,
    component: TextRenderer,
  }),
  [BUILTIN_WIDGET_IDS.heading]: statusWidgetRenderer({
    dtoSchema: HeadingDtoSchema,
    component: HeadingRenderer,
  }),
  [BUILTIN_WIDGET_IDS.links]: statusWidgetRenderer({
    dtoSchema: LinksDtoSchema,
    component: LinksRenderer,
  }),
  [BUILTIN_WIDGET_IDS.image]: statusWidgetRenderer({
    dtoSchema: ImageDtoSchema,
    component: ImageRenderer,
  }),
  [BUILTIN_WIDGET_IDS.divider]: DividerRenderer,
};

/**
 * Resolve the full renderer map: the content built-ins plus every renderer
 * contributed by plugins via `StatusWidgetRendererSlot`. Reactive: re-resolves
 * when plugins register/unregister. In the lean public bundle no plugin is
 * loaded up front; the page loads the renderer remotes its widgets name, and
 * the map updates as each registers.
 */
export function useStatusWidgetRenderers(): WidgetRendererMap {
  const extensions = useSlotExtensions(StatusWidgetRendererSlot);
  return useMemo(
    () =>
      mergeWidgetRenderers(
        BUILTIN_WIDGET_RENDERERS,
        extensions.flatMap((ext) =>
          ext.component
            ? [{ widgetTypeId: ext.metadata.widgetTypeId, component: ext.component }]
            : [],
        ),
      ),
    [extensions],
  );
}

/**
 * Render one resolved block via a resolved renderer map (skips unknown / null
 * data). `resolveMention` and `buildDetailHref` are handed to the renderer as
 * props: a renderer from a plugin's public remote cannot read this bundle's
 * React contexts, so the host passes what it provides explicitly. Both are
 * absent on surfaces that resolve nothing (the builder preview).
 */
export const BlockRenderer: React.FC<{
  block: ResolvedBlock;
  renderers: WidgetRendererMap;
  resolveMention?: PublicMentionResolver | null;
  buildDetailHref?: BuildDetailHref | null;
}> = ({ block, renderers, resolveMention, buildDetailHref }) => {
  const Renderer = renderers.get(block.type);
  if (!Renderer || block.data === null || block.data === undefined) return null;
  return (
    <Renderer
      data={block.data}
      label={block.label}
      {...(resolveMention ? { resolveMention } : {})}
      {...(buildDetailHref ? { buildDetailHref } : {})}
    />
  );
};
