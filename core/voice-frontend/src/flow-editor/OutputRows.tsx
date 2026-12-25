import React from "react";
import type { FlowGraph, FlowIssue, FlowNode } from "@checkstack/voice-common";
import { AlertTriangle } from "lucide-react";
import { FormError, cn } from "@checkstack/ui";
import { DestinationPicker } from "./DestinationPicker";
import {
  nodeLabelOf,
  outputRows,
  type DestinationChoice,
} from "./flow-editor.logic";
import { useFlowNodeTypes } from "./node-types";

/**
 * Every output of a node with a picker for where it goes. This is the
 * no-drag way to wire a flow (phone outline, desktop inspector), and it is
 * how a keyboard user connects outputs.
 */
export function OutputRows({
  graph,
  node,
  locale,
  issues,
  onChoose,
  className,
}: {
  graph: FlowGraph;
  node: FlowNode;
  locale: string;
  issues: readonly FlowIssue[];
  onChoose: (args: { port: string; choice: DestinationChoice }) => void;
  className?: string;
}): React.ReactElement | null {
  const nodeTypes = useFlowNodeTypes();
  const rows = outputRows({ graph, node, issues, locale, nodeTypes });
  if (rows.length === 0) {
    return (
      <p className={cn("text-sm text-muted-foreground", className)}>
        The call ends here.
      </p>
    );
  }
  return (
    <ul
      // The room of the list decides, not the screen: the inspector is narrow too.
      className={cn("@container space-y-3", className)}
      aria-label={`What happens after ${nodeLabelOf({ graph, id: node.id, locale, nodeTypes })}`}
    >
      {rows.map((row) => (
        <li
          key={row.port}
          data-testid={`output-${node.id}-${row.port}`}
          className="grid grid-cols-[minmax(0,1fr)] items-center @[24rem]:grid-cols-[6.5rem_minmax(0,1fr)] gap-x-2 gap-y-1"
        >
          <span
            className={cn(
              "inline-flex items-center gap-1 text-sm text-foreground",
              row.issue && "font-medium",
            )}
          >
            {row.issue && (
              <AlertTriangle
                className="size-3.5 shrink-0 text-status-down-text"
                aria-hidden
              />
            )}
            {row.label}
          </span>
          <DestinationPicker
            graph={graph}
            nodeId={node.id}
            port={row.port}
            portLabel={row.label}
            locale={locale}
            onChoose={(choice) => onChoose({ port: row.port, choice })}
          />
          {row.issue && (
            <FormError className="@[24rem]:col-span-2 text-xs">
              {row.issue.message}
            </FormError>
          )}
        </li>
      ))}
    </ul>
  );
}
