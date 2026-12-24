import React from "react";
import {
  END_CALL_NODE_TYPE,
  paletteItemsOf,
  type FlowGraph,
} from "@checkstack/voice-common";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import {
  currentChoice,
  decodeChoice,
  encodeChoice,
  hangupItemOf,
  NO_NEXT_STEP,
  nodeLabelOf,
  nodeOptions,
  type DestinationChoice,
} from "./flow-editor.logic";
import { useFlowNodeTypes } from "./node-types";

/**
 * Where one output goes: the other steps, a new Hang up step, "No next step" and
 * a new step. The same control on the phone outline and in the desktop
 * inspector, so connecting never needs a drag.
 */
export function DestinationPicker({
  graph,
  nodeId,
  port,
  portLabel,
  locale,
  onChoose,
  id,
}: {
  graph: FlowGraph;
  nodeId: string;
  port: string;
  /** "Press 1": names the control for assistive technology. */
  portLabel: string;
  locale: string;
  onChoose: (choice: DestinationChoice) => void;
  id?: string;
}): React.ReactElement {
  const value = encodeChoice({
    choice: currentChoice({ graph, nodeId, port }),
  });
  const nodeTypes = useFlowNodeTypes();
  const options = nodeOptions({ graph, locale, nodeTypes, fromNodeId: nodeId });
  return (
    <Select
      value={value}
      onValueChange={(next) => onChoose(decodeChoice({ value: next }))}
    >
      <SelectTrigger
        id={id}
        aria-label={`${portLabel} of ${nodeLabelOf({ graph, id: nodeId, locale, nodeTypes })}: what happens next`}
        className="min-w-0"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="none">{NO_NEXT_STEP}</SelectItem>
        {hangupItemOf({ nodeTypes }) && (
          <SelectItem value="hangup">Add a hang up step</SelectItem>
        )}
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>Go to</SelectLabel>
          {options.map((option) => (
            <SelectItem key={option.id} value={`node:${option.id}`}>
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>New step</SelectLabel>
          {paletteItemsOf({ catalog: nodeTypes.catalog })
            .filter((item) => item.type !== END_CALL_NODE_TYPE)
            .map((item) => (
              <SelectItem key={item.key} value={`new:${item.key}`}>
                New: {item.label}
              </SelectItem>
            ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
