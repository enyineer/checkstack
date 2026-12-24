import React from "react";
import { Flag } from "lucide-react";
import {
  configOf,
  nodeTitle,
  NODE_ENVELOPE_KEYS,
  type FlowGraph,
  type FlowIssue,
  type FlowNode,
  type FlowNodeTypeInfo,
  type FlowPort,
  outputPortsOf,
} from "@checkstack/voice-common";
import {
  ActionIcon,
  Button,
  DynamicForm,
  Input,
  Label,
  type JsonSchema,
  FormError,
  Subheading,
} from "@checkstack/ui";
import { OutputRows } from "./OutputRows";
import { nodeLabelOf, type DestinationChoice } from "./flow-editor.logic";
import { useFlowNodeTypes } from "./node-types";

/**
 * The settings form of a node type nobody contributed an editor for: made from
 * the JSON Schema of its configuration by the same form renderer the platform
 * uses everywhere else. The node keeps its id, type, position and end ports;
 * the form edits the rest.
 */
function GenericNodeForm({
  node,
  info,
  onChange,
}: {
  node: FlowNode;
  info: FlowNodeTypeInfo;
  onChange: (next: FlowNode) => void;
}): React.ReactElement {
  const envelope = Object.fromEntries(
    Object.entries(node).filter(([key]) => NODE_ENVELOPE_KEYS.includes(key)),
  );
  return (
    <DynamicForm
      key={node.id}
      schema={info.configSchema as JsonSchema}
      value={configOf({ node })}
      onValueChange={(value) => onChange({ ...envelope, ...value } as FlowNode)}
      // A new node starts from its type's `defaultConfig`; looking at an old one changes nothing.
      onDefaultsFilled={() => {}}
      idPrefix={`vc-${node.id}-config`}
    />
  );
}

/**
 * The settings of one node: name, the settings of its node type (its
 * contributed editor, or the generic form), and where each output goes. The
 * same panel is the desktop inspector and the phone's bottom sheet. It knows no
 * node type by name.
 */
export function NodeInspector({
  node,
  graph,
  locale,
  issues,
  isEntry,
  onChange,
  onRename,
  onSetEntry,
  onDelete,
  onChoose,
}: {
  node: FlowNode;
  graph: FlowGraph;
  locale: string;
  issues: readonly FlowIssue[];
  isEntry: boolean;
  onChange: (next: FlowNode) => void;
  onRename: (to: string) => void;
  onSetEntry: () => void;
  onDelete: () => void;
  onChoose: (args: { port: string; choice: DestinationChoice }) => void;
}): React.ReactElement {
  const nodeTypes = useFlowNodeTypes();
  const info = nodeTypes.catalog.get({ type: node.type });
  const Editor = nodeTypes.editors.get(node.type)?.component;
  const ports: FlowPort[] = outputPortsOf({ node, catalog: nodeTypes.catalog });
  const idPrefix = `vc-${node.id}`;
  const nodeLabel = nodeLabelOf({ graph, id: node.id, locale, nodeTypes });
  const [draftId, setDraftId] = React.useState(node.id);
  React.useEffect(() => setDraftId(node.id), [node.id]);
  const ownIssues = issues.filter((issue) => issue.port === undefined);

  return (
    <div className="space-y-5" data-testid="node-inspector">
      <div className="flex items-start justify-between gap-2">
        <div>
          <Subheading className="text-base">
            {nodeTitle({ node, catalog: nodeTypes.catalog })}
          </Subheading>
          {isEntry && (
            <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Flag className="h-3 w-3" aria-hidden />
              The call starts here
            </p>
          )}
        </div>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Delete ${nodeLabel}`}
          onClick={onDelete}
        >
          <ActionIcon kind="delete" className="mr-1 h-4 w-4" />
          Delete
        </Button>
      </div>

      {ownIssues.length > 0 && (
        <ul className="space-y-1" aria-label={`Problems with ${nodeLabel}`}>
          {ownIssues.map((issue, index) => (
            <li key={index} role="alert" className="text-sm text-destructive">
              {issue.message}
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-1">
        <Label htmlFor={`${idPrefix}-id`}>Step name</Label>
        <Input
          id={`${idPrefix}-id`}
          value={draftId}
          onChange={(event) => setDraftId(event.target.value)}
          onBlur={() => {
            const next = draftId.trim().replaceAll(/\s+/g, "-");
            if (
              next === "" ||
              next === node.id ||
              graph.nodes.some((other) => other.id === next)
            ) {
              setDraftId(node.id);
            } else {
              onRename(next);
            }
          }}
        />
        <p className="text-xs text-muted-foreground">
          Only used to tell steps apart in this editor.
        </p>
      </div>
      {!isEntry && (
        <Button variant="secondary" size="sm" onClick={onSetEntry}>
          <Flag className="mr-1 h-4 w-4" aria-hidden />
          Make this the first node
        </Button>
      )}

      {info === undefined ? (
        <FormError>
          The node type {node.type} is not installed. Delete the node, or
          install the plugin that provides it.
        </FormError>
      ) : Editor ? (
        <Editor
          node={node}
          onChange={onChange}
          locale={locale}
          idPrefix={idPrefix}
          info={info}
        />
      ) : (
        <GenericNodeForm node={node} info={info} onChange={onChange} />
      )}

      {ports.length > 0 && (
        <div className="space-y-2">
          <Subheading>Where each output goes</Subheading>
          <OutputRows
            graph={graph}
            node={node}
            locale={locale}
            issues={issues}
            onChoose={onChoose}
          />
        </div>
      )}
    </div>
  );
}
