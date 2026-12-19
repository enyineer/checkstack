import React from "react";
import { Copy, Plus, Trash } from "lucide-react";
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Toggle,
  Label,
} from "@checkstack/ui";
import type { FieldIssue } from "@checkstack/frontend-api";
import {
  EXTRACT_SOURCES,
  type ExtractSource,
  type FlowExtract,
  type RequestStep,
} from "@checkstack/healthcheck-http-common";
import { useFlowEditor } from "./flow-context";
import {
  EXTRACT_PLACEHOLDERS,
  extractSourceLabel,
  isExtractSensitive,
  newExtract,
  setExtractSensitive,
  variableReference,
} from "./step-model.logic";

/**
 * The Extract tab: rows that read a value from the response (JSON body,
 * header, body regex or cookie) into a named variable for later steps. A
 * value read from a header or cookie, or named like a credential, is masked
 * unless the mask is switched off.
 */
export const ExtractTab: React.FC<{
  idPrefix: string;
  step: RequestStep;
  onChange: (next: RequestStep) => void;
  issues: readonly FieldIssue[];
}> = ({ idPrefix, step, onChange, issues }) => {
  const { disabled } = useFlowEditor();
  const extracts = step.extract ?? [];
  const set = (next: FlowExtract[]) => {
    const { extract: _drop, ...rest } = step;
    onChange(next.length === 0 ? rest : { ...rest, extract: next });
  };
  const update = (index: number, patch: Partial<FlowExtract>) =>
    set(extracts.map((extract, i) => (i === index ? { ...extract, ...patch } : extract)));
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Read values from this step&apos;s response. Later steps use them as{" "}
        <code className="font-mono text-xs">{variableReference({ stepId: step.id, variable: "name" })}</code>. If a
        value is not found, the flow stops here.
      </p>
      {extracts.length === 0 && (
        <p className="text-xs italic text-muted-foreground">Nothing is extracted from this step.</p>
      )}
      <ul className="space-y-3">
        {extracts.map((extract, index) => {
          const own = issues.filter((issue) => issue.path[1] === index);
          const masked = isExtractSensitive({ extract });
          const base = `${idPrefix}-extract-${index}`;
          return (
            <li
              key={index}
              className="space-y-2 rounded-md border border-border bg-surface-inset p-3"
              aria-label={`Extract ${index + 1}`}
            >
              <div className="grid gap-2 sm:grid-cols-[11rem_minmax(0,1fr)]">
                <Select
                  value={extract.from}
                  disabled={disabled}
                  onValueChange={(from) => update(index, { from: from as ExtractSource })}
                >
                  <SelectTrigger aria-label={`Extract ${index + 1} source`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EXTRACT_SOURCES.map((source) => (
                      <SelectItem key={source} value={source}>
                        {extractSourceLabel({ from: source })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  id={`${base}-expression`}
                  aria-label={`Extract ${index + 1} expression`}
                  className="font-mono text-xs"
                  placeholder={EXTRACT_PLACEHOLDERS[extract.from]}
                  value={extract.expression}
                  disabled={disabled}
                  invalid={own.some((issue) => issue.path[2] === "expression")}
                  spellCheck={false}
                  onChange={(event) => update(index, { expression: event.target.value })}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">as</span>
                <Input
                  id={`${base}-variable`}
                  aria-label={`Extract ${index + 1} variable name`}
                  className="w-44 font-mono text-xs"
                  placeholder="token"
                  value={extract.variable}
                  disabled={disabled}
                  invalid={own.some((issue) => issue.path[2] === "variable")}
                  spellCheck={false}
                  onChange={(event) => update(index, { variable: event.target.value })}
                />
                <div className="flex items-center gap-2">
                  <Toggle
                    id={`${base}-mask`}
                    checked={masked}
                    disabled={disabled}
                    onCheckedChange={(sensitive) =>
                      set(
                        extracts.map((current, i) =>
                          i === index ? setExtractSensitive({ extract: current, sensitive }) : current,
                        ),
                      )
                    }
                  />
                  <Label htmlFor={`${base}-mask`} className="font-normal leading-normal text-xs text-muted-foreground">
                    Mask the value
                  </Label>
                </div>
                <div className="ml-auto flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Copy reference of ${extract.variable || "variable"}`}
                    disabled={extract.variable === ""}
                    onClick={() =>
                      void globalThis.navigator?.clipboard?.writeText(
                        variableReference({ stepId: step.id, variable: extract.variable }),
                      )
                    }
                  >
                    <Copy className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-destructive hover:text-destructive"
                    aria-label={`Remove extract ${index + 1}`}
                    disabled={disabled}
                    onClick={() => set(extracts.filter((_, i) => i !== index))}
                  >
                    <Trash className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              </div>
              {own.map((issue) => (
                <p key={issue.message} className="text-xs text-destructive" role="alert">
                  {issue.message}
                </p>
              ))}
            </li>
          );
        })}
      </ul>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={disabled || extracts.length >= 20}
        onClick={() => set([...extracts, newExtract({ existing: extracts })])}
      >
        <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
        Add extract
      </Button>
    </div>
  );
};
