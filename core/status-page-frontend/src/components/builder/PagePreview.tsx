import React from "react";
import {
  Badge,
  Card,
  EmptyHint,
  Panel,
  Subheading,
} from "@checkstack/ui";
import type {
  ResolvedBlock,
  StatusPageBlock,
  WidgetTypeDescriptor,
} from "@checkstack/status-page-common";
import { BlockRenderer, useStatusWidgetRenderers } from "../../renderers";
import { previewSource, type PreviewSource } from "../widget-config.logic";

/**
 * How the page will look: its title and every block with the real data of the
 * saved draft. A block edited since then asks for a save, unless its settings
 * are all it shows (a text, links).
 */
export const PagePreview: React.FC<{
  title: string;
  blocks: readonly StatusPageBlock[];
  savedBlocks: readonly StatusPageBlock[];
  resolvedById: ReadonlyMap<string, ResolvedBlock>;
  descriptorOf: (type: string) => WidgetTypeDescriptor | undefined;
  dirty: boolean;
}> = ({ title, blocks, savedBlocks, resolvedById, descriptorOf, dirty }) => (
  <div className="space-y-3">
    <Subheading
      headingLevel={2}
      actions={<Badge variant="outline">{dirty ? "Saved draft" : "Live data"}</Badge>}
    >
      Preview
    </Subheading>
    <Panel padding="lg" className="space-y-4">
      {title && (
        <p className="text-center text-xl font-bold tracking-tight [overflow-wrap:anywhere]">
          {title}
        </p>
      )}
      {blocks.length === 0 ? (
        <EmptyHint>Add blocks to build your page.</EmptyHint>
      ) : (
        blocks.map((block) => {
          const descriptor = descriptorOf(block.type);
          const resolved = resolvedById.get(block.id);
          return (
            <PreviewBlock
              key={block.id}
              block={block}
              descriptor={descriptor}
              source={previewSource({
                block,
                saved: savedBlocks.find((saved) => saved.id === block.id),
                resolved: resolved !== undefined,
                previewFromConfig: Boolean(descriptor?.previewFromConfig),
              })}
              resolved={resolved}
            />
          );
        })
      )}
    </Panel>
  </div>
);

const PreviewBlock: React.FC<{
  block: StatusPageBlock;
  descriptor: WidgetTypeDescriptor | undefined;
  source: PreviewSource;
  resolved: ResolvedBlock | undefined;
}> = ({ block, descriptor, source, resolved }) => {
  const renderers = useStatusWidgetRenderers();
  if (source === "resolved" && resolved) {
    return <BlockRenderer block={resolved} renderers={renderers} />;
  }
  if (source === "config") {
    return (
      <BlockRenderer
        block={{ id: block.id, type: block.type, label: block.label, data: block.config }}
        renderers={renderers}
      />
    );
  }
  return (
    <Card className="p-3 text-sm text-muted-foreground">
      <span className="font-medium text-foreground">
        {block.label ?? descriptor?.displayName ?? "Block"}
      </span>
      <br />
      {source === "loading" ? "Loading..." : "Save the changes to see its data."}
    </Card>
  );
};
