import React from "react";
import { AlertTriangle, Flag, Pencil } from "lucide-react";
import {
  nodeTitle,
  outlineOrder,
  outputPortsOf,
  paletteItemsOf,
  type FlowGraph,
  type FlowIssue,
} from "@checkstack/voice-common";
import {
  Button,
  DynamicIcon,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
  IdText,
} from "@checkstack/ui";
import { OutputRows } from "./OutputRows";
import { nodeLabelOf, type DestinationChoice } from "./flow-editor.logic";
import { nodeIconName, nodeSummary, useFlowNodeTypes } from "./node-types";

/**
 * The phone view of the flow: one card per node in flow order (the first node,
 * then breadth-first along the outputs). Each output is a row "Press 1" with a
 * picker for where it goes, so nothing needs a drag. Editing a node opens the
 * same inspector in a bottom sheet.
 */
export function FlowOutline({
  graph,
  locale,
  issues,
  onEdit,
  onChoose,
  onAdd,
}: {
  graph: FlowGraph;
  locale: string;
  issues: ReadonlyMap<string, readonly FlowIssue[]>;
  onEdit: (args: { nodeId: string }) => void;
  onChoose: (args: {
    nodeId: string;
    port: string;
    choice: DestinationChoice;
  }) => void;
  onAdd: (args: { item: string }) => void;
}): React.ReactElement {
  const nodeTypes = useFlowNodeTypes();
  const order = outlineOrder({ graph, catalog: nodeTypes.catalog });
  return (
    <div className="space-y-3">
      <ol className="space-y-3" aria-label="Call flow outline">
        {order.map((id, index) => {
          const node = graph.nodes.find((candidate) => candidate.id === id);
          if (!node) return null;
          const nodeIssues = issues.get(id) ?? [];
          return (
            <li
              key={id}
              id={`vc-node-${id}`}
              data-testid={`outline-node-${id}`}
              className={cn(
                "rounded-lg border bg-card p-3",
                nodeIssues.length > 0 ? "border-destructive" : "border-border",
              )}
            >
              <div className="flex items-start gap-2">
                <span
                  className="mt-0.5 shrink-0 text-muted-foreground"
                  aria-hidden
                >
                  <DynamicIcon
                    name={nodeIconName({ node, nodeTypes })}
                    className="h-4 w-4"
                  />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-medium">
                      {index + 1}.{" "}
                      {nodeTitle({ node, catalog: nodeTypes.catalog })}
                    </span>
                    <span className="font-mono text-xs text-muted-foreground">
                      <IdText value={id} kind="key" />
                    </span>
                    {graph.entryNodeId === id && (
                      <span className="inline-flex items-center gap-0.5 rounded border border-border bg-surface-inset px-1 text-xs">
                        <Flag className="h-3 w-3" aria-hidden />
                        Start
                      </span>
                    )}
                    {nodeIssues.length > 0 && (
                      <span className="inline-flex items-center gap-0.5 rounded border border-destructive px-1 text-xs text-destructive">
                        <AlertTriangle className="h-3 w-3" aria-hidden />
                        {nodeIssues.length}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 line-clamp-3 text-sm text-muted-foreground">
                    {nodeSummary({ node, locale, nodeTypes })}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`Edit ${nodeLabelOf({ graph, id, locale, nodeTypes })}`}
                  onClick={() => onEdit({ nodeId: id })}
                >
                  <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden />
                  Edit
                </Button>
              </div>
              {outputPortsOf({ node, catalog: nodeTypes.catalog }).length >
                0 && (
                <div className="mt-3 border-t border-border pt-3">
                  <OutputRows
                    graph={graph}
                    node={node}
                    locale={locale}
                    issues={nodeIssues}
                    onChoose={({ port, choice }) =>
                      onChoose({ nodeId: id, port, choice })
                    }
                  />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className="flex items-center gap-2">
        <Select value="" onValueChange={(item) => onAdd({ item })}>
          <SelectTrigger aria-label="Add a node" className="flex-1">
            <SelectValue placeholder="+ Add a node" />
          </SelectTrigger>
          <SelectContent>
            {paletteItemsOf({ catalog: nodeTypes.catalog }).map((item) => (
              <SelectItem key={item.key} value={item.key}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
