import React from "react";
import type { FlowGraph, FlowIssue } from "@checkstack/voice-common";
import type { PendingConnection } from "./flow-editor.logic";

/** What the node cards and rows need from the editor, without threading it through React Flow. */
export interface FlowEditorContextValue {
  graph: FlowGraph;
  locale: string;
  /** Problems by node id. */
  issues: ReadonlyMap<string, readonly FlowIssue[]>;
  /** The output selected for tap-to-connect, if any. */
  pending: PendingConnection | undefined;
  /** A read-only view (the phone overview): outputs are plain rows, nothing connects. */
  readOnly: boolean;
  onTapPort: (args: { nodeId: string; port: string }) => void;
  onTapNode: (args: { nodeId: string }) => void;
}

const noop = () => {};

export const FlowEditorContext = React.createContext<FlowEditorContextValue>({
  graph: { nodes: [], edges: [], entryNodeId: "" },
  locale: "en",
  issues: new Map(),
  pending: undefined,
  readOnly: true,
  onTapPort: noop,
  onTapNode: noop,
});

export function useFlowEditor(): FlowEditorContextValue {
  return React.useContext(FlowEditorContext);
}
