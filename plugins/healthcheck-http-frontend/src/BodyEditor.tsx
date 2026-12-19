import React from "react";
import { Braces, KeyRound, Variable } from "lucide-react";
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SegmentedControl,
  Textarea,
  type StepVariableGroup,
} from "@checkstack/ui";
import { templateRefFor } from "@checkstack/ui";
import type { RequestStep } from "@checkstack/healthcheck-http-common";
import {
  bodyKindOf,
  changeBodyKind,
  formatJson,
  jsonProblem,
  withBody,
  type BodyKind,
} from "./body.logic";
import { SecretCreate } from "@checkstack/secrets-frontend";
import { useFlowEditor } from "./flow-context";
import { insertAtCaret } from "./secrets.logic";

const KIND_OPTIONS: ReadonlyArray<{ value: BodyKind; label: string }> = [
  { value: "none", label: "None" },
  { value: "json", label: "JSON" },
  { value: "text", label: "Text" },
];

/** "Insert variable": the variables of earlier steps and the flow's secrets, written at the caret. */
const InsertMenu: React.FC<{
  groups: readonly StepVariableGroup[];
  onInsert: (text: string) => void;
}> = ({ groups, onInsert }) => {
  const { secretNames, canInsertSecrets, referenceSecret, disabled } = useFlowEditor();
  const [open, setOpen] = React.useState(false);
  const variables = groups.flatMap((group) =>
    group.variables.map((variable) => ({
      label: `${group.title ?? "Step"}: ${variable.name}`,
      text: `\${{ ${templateRefFor({ stepId: group.stepId, name: variable.name })} }}`,
    })),
  );
  const pick = (text: string) => {
    onInsert(text);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" disabled={disabled}>
          <Variable className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          Insert variable
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 space-y-2 bg-popover p-2" align="start">
        <p className="px-1 text-xs font-medium text-muted-foreground">Earlier steps</p>
        {variables.length === 0 ? (
          <p className="px-1 pb-1 text-xs text-muted-foreground">
            No variables yet. Extract a value in an earlier step.
          </p>
        ) : (
          <ul className="max-h-40 space-y-0.5 overflow-y-auto" aria-label="Variables">
            {variables.map((variable) => (
              <li key={variable.text}>
                <button
                  type="button"
                  className="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
                  onClick={() => pick(variable.text)}
                >
                  {variable.label}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="px-1 text-xs font-medium text-muted-foreground">Secrets</p>
        {secretNames.length === 0 || !canInsertSecrets ? (
          <p className="px-1 pb-1 text-xs text-muted-foreground">No secrets to insert.</p>
        ) : (
          <ul className="max-h-40 space-y-0.5 overflow-y-auto" aria-label="Secrets">
            {secretNames.map((name) => (
              <li key={name}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
                  onClick={() => pick(referenceSecret({ secretName: name }))}
                >
                  <KeyRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="truncate font-mono text-xs">{name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {canInsertSecrets && (
          <SecretCreate existing={secretNames} onCreated={(name) => pick(referenceSecret({ secretName: name }))} />
        )}
      </PopoverContent>
    </Popover>
  );
};

/**
 * The body of a request: None, JSON (validated, with Format) or Text, and an
 * "Insert variable" menu that writes a reference at the caret.
 */
export const BodyEditor: React.FC<{
  id: string;
  step: RequestStep;
  onChange: (next: RequestStep) => void;
  /** Variables of the steps before this one. */
  groups: readonly StepVariableGroup[];
  issueMessages: readonly string[];
}> = ({ id, step, onChange, groups, issueMessages }) => {
  const { disabled } = useFlowEditor();
  const derived = bodyKindOf({ step });
  // The choice sticks while the body is empty (None and an emptied JSON body look alike).
  const [chosen, setChosen] = React.useState<BodyKind | undefined>();
  const kind = chosen !== undefined && (step.body ?? "") === "" ? chosen : derived;
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const body = step.body ?? "";
  const problem = kind === "json" ? jsonProblem({ text: body }) : undefined;
  const formatted = kind === "json" ? formatJson({ text: body }) : undefined;

  const insert = (text: string) => {
    const element = textareaRef.current;
    const { text: next, caret } = insertAtCaret({
      text: body,
      insert: text,
      ...(element ? { selectionStart: element.selectionStart, selectionEnd: element.selectionEnd } : {}),
    });
    onChange(withBody({ step, body: next }));
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(caret, caret);
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          ariaLabel="Body type"
          size="sm"
          options={KIND_OPTIONS}
          value={kind}
          onValueChange={(next) => {
            setChosen(next);
            onChange(changeBodyKind({ step, kind: next }));
          }}
        />
        {kind !== "none" && <InsertMenu groups={groups} onInsert={insert} />}
        {kind === "json" && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled || formatted === undefined || formatted === body}
            onClick={() => formatted !== undefined && onChange(withBody({ step, body: formatted }))}
          >
            <Braces className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Format
          </Button>
        )}
      </div>
      {kind !== "none" && (
        <Textarea
          id={id}
          ref={textareaRef}
          aria-label="Request body"
          aria-invalid={problem !== undefined || issueMessages.length > 0}
          className="min-h-32 font-mono text-xs"
          spellCheck={false}
          placeholder={kind === "json" ? '{ "user": "monitor" }' : "Body text"}
          value={body}
          disabled={disabled}
          onChange={(event) => onChange(withBody({ step, body: event.target.value }))}
        />
      )}
      {problem && (
        <p className="text-xs text-status-degraded-text" role="note">
          Not valid JSON yet: {problem}
        </p>
      )}
      {issueMessages.map((message) => (
        <p key={message} className="text-xs text-destructive" role="alert">
          {message}
        </p>
      ))}
    </div>
  );
};
