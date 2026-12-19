import React from "react";
import type { FlowGraph, FlowIssue, FlowNode } from "@checkstack/voice-common";
import { cn } from "@checkstack/ui";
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
      className={cn("space-y-2", className)}
      aria-label={`Outputs of ${nodeLabelOf({ graph, id: node.id, locale, nodeTypes })}`}
    >
      {rows.map((row) => (
        <li
          key={row.port}
          data-testid={`output-${node.id}-${row.port}`}
          className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1"
        >
          <span
            className={cn(
              "text-sm",
              row.issue ? "font-medium text-destructive" : "text-foreground",
            )}
          >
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
            <p role="alert" className="col-span-2 text-xs text-destructive">
              {row.issue.message}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
