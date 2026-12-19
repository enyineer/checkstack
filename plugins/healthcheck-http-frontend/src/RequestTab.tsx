import React from "react";
import { X } from "lucide-react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertTitle,
  Button,
  Disclosure,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type StepVariableGroup,
} from "@checkstack/ui";
import type { FieldIssue } from "@checkstack/frontend-api";
import {
  HTTP_STEP_METHODS,
  type HttpStepMethod,
  type RequestStep,
} from "@checkstack/healthcheck-http-common";
import { BodyEditor } from "./BodyEditor";
import { HeadersEditor } from "./HeadersEditor";
import { TemplateField } from "./TemplateField";
import { useFlowEditor } from "./flow-context";
import { importCurl, looksLikeCurl, type CurlImport } from "./curl.logic";
import { validateStepIdInput, variableReference } from "./step-model.logic";

const ids = (prefix: string) => ({
  name: `${prefix}-name`,
  method: `${prefix}-method`,
  url: `${prefix}-url`,
  body: `${prefix}-body`,
  delay: `${prefix}-delay`,
  timeout: `${prefix}-timeout`,
  id: `${prefix}-id`,
});

const messagesAt = (issues: readonly FieldIssue[], key: string): string[] =>
  issues.filter((issue) => issue.path[0] === key).map((issue) => issue.message);

/** A number field that stores nothing when emptied. */
function parseOptionalInt(text: string): number | undefined | "invalid" {
  if (text.trim() === "") return undefined;
  const value = Number(text);
  return Number.isInteger(value) ? value : "invalid";
}

/**
 * The Request tab: name, method and URL (a pasted `curl ...` in the URL becomes
 * the request), headers, body and the wait before sending. The id and the
 * request timeout sit under Advanced.
 */
export const RequestTab: React.FC<{
  idPrefix: string;
  steps: readonly RequestStep[];
  index: number;
  onChange: (next: RequestStep) => void;
  /** Rename the step; the id follows the name while it has not been edited. */
  onRename: (name: string) => void;
  onChangeId: (id: string) => void;
  /** A pasted cURL command: put its request into this step. */
  onImportCurl: (imported: RequestStep) => void;
  groups: readonly StepVariableGroup[];
  /** Problems of this step (paths relative to the step). */
  issues: readonly FieldIssue[];
}> = ({ idPrefix, steps, index, onChange, onRename, onChangeId, onImportCurl, groups, issues }) => {
  const { disabled } = useFlowEditor();
  const step = steps[index] as RequestStep;
  const fieldIds = ids(idPrefix);
  const [curl, setCurl] = React.useState<CurlImport | undefined>();
  const [idDraft, setIdDraft] = React.useState<string | undefined>();
  const idProblem =
    idDraft === undefined ? undefined : validateStepIdInput({ steps, index, id: idDraft });
  const urlMessages = messagesAt(issues, "url");

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <Label htmlFor={fieldIds.name}>Name</Label>
        <Input
          id={fieldIds.name}
          value={step.name}
          disabled={disabled}
          invalid={messagesAt(issues, "name").length > 0}
          onChange={(event) => onRename(event.target.value)}
        />
        {messagesAt(issues, "name").map((message) => (
          <p key={message} className="text-xs text-destructive" role="alert">
            {message}
          </p>
        ))}
      </div>

      <div className="space-y-1">
        <Label htmlFor={fieldIds.url}>Request</Label>
        <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-start gap-2">
          <Select
            value={step.method ?? "GET"}
            disabled={disabled}
            onValueChange={(method) => onChange({ ...step, method: method as HttpStepMethod })}
          >
            <SelectTrigger id={fieldIds.method} aria-label="Method">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {HTTP_STEP_METHODS.map((method) => (
                <SelectItem key={method} value={method}>
                  {method}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <TemplateField
            id={fieldIds.url}
            stepIndex={index}
            label="URL"
            placeholder="https://example.com/api/me, or paste a curl command"
            value={step.url}
            onChange={(url) => {
              if (looksLikeCurl({ text: url })) {
                const imported = importCurl({ command: url, steps });
                setCurl(imported);
                if (imported.ok) onImportCurl(imported.step);
                return;
              }
              setCurl(undefined);
              onChange({ ...step, url });
            }}
          />
        </div>
        {urlMessages.map((message) => (
          <p key={message} className="text-xs text-destructive" role="alert">
            {message}
          </p>
        ))}
        <p className="text-xs text-muted-foreground">
          Type <code className="font-mono">{"${{"}</code> to use a value from an earlier step or a secret.
        </p>
      </div>

      {curl && (
        <Alert variant={curl.ok ? "info" : "error"} role="status">
          <AlertContent>
            <AlertTitle>{curl.ok ? "Imported from cURL" : "Could not import the cURL command"}</AlertTitle>
            <AlertDescription>
              {curl.ok ? (
                curl.warnings.length === 0 ? (
                  "The method, URL, headers and body were filled in."
                ) : (
                  <ul className="list-disc space-y-0.5 pl-4">
                    {curl.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                )
              ) : (
                curl.error
              )}
            </AlertDescription>
          </AlertContent>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="shrink-0"
            aria-label="Dismiss"
            onClick={() => setCurl(undefined)}
          >
            <X className="h-4 w-4" aria-hidden />
          </Button>
        </Alert>
      )}

      <section className="space-y-2" aria-label="Headers">
        <h4 className="text-sm font-medium">Headers</h4>
        <HeadersEditor
          idPrefix={idPrefix}
          stepIndex={index}
          headers={step.headers ?? []}
          issues={issues.filter((issue) => issue.path[0] === "headers")}
          onChange={(headers) => {
            const { headers: _drop, ...rest } = step;
            onChange(headers.length === 0 ? rest : { ...rest, headers });
          }}
        />
      </section>

      <section className="space-y-2" aria-label="Body">
        <h4 className="text-sm font-medium">Body</h4>
        <BodyEditor
          id={fieldIds.body}
          step={step}
          onChange={onChange}
          groups={groups}
          issueMessages={messagesAt(issues, "body")}
        />
      </section>

      <div className="space-y-1">
        <Label htmlFor={fieldIds.delay}>Wait before sending (ms)</Label>
        <Input
          id={fieldIds.delay}
          type="number"
          min={0}
          max={60_000}
          inputMode="numeric"
          className="w-40"
          placeholder="0"
          value={step.delayBeforeMs ?? ""}
          disabled={disabled}
          invalid={messagesAt(issues, "delayBeforeMs").length > 0}
          onChange={(event) => {
            const value = parseOptionalInt(event.target.value);
            if (value === "invalid") return;
            const { delayBeforeMs: _drop, ...rest } = step;
            onChange(value === undefined ? rest : { ...rest, delayBeforeMs: value });
          }}
        />
        {messagesAt(issues, "delayBeforeMs").map((message) => (
          <p key={message} className="text-xs text-destructive" role="alert">
            {message}
          </p>
        ))}
      </div>

      <Disclosure
        label="Advanced"
        defaultOpen={messagesAt(issues, "id").length > 0 || messagesAt(issues, "timeout").length > 0}
      >
        <div className="mt-2 grid gap-3 rounded-md border border-border bg-surface-inset p-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor={fieldIds.id}>Step id</Label>
            <Input
              id={fieldIds.id}
              className="font-mono text-xs"
              value={idDraft ?? step.id}
              disabled={disabled}
              invalid={idProblem !== undefined || messagesAt(issues, "id").length > 0}
              onChange={(event) => {
                const next = event.target.value;
                setIdDraft(next);
                if (validateStepIdInput({ steps, index, id: next }) === undefined) onChangeId(next);
              }}
              onBlur={() => setIdDraft(undefined)}
            />
            <p className="text-xs text-muted-foreground">
              Names this step in <code className="font-mono">{variableReference({ stepId: step.id, variable: "<name>" })}</code> and in failure messages. Later steps that use it are updated when you change it.
            </p>
            {[idProblem, ...messagesAt(issues, "id")]
              .filter((message): message is string => message !== undefined)
              .map((message) => (
                <p key={message} className="text-xs text-destructive" role="alert">
                  {message}
                </p>
              ))}
          </div>
          <div className="space-y-1">
            <Label htmlFor={fieldIds.timeout}>Request timeout (ms)</Label>
            <Input
              id={fieldIds.timeout}
              type="number"
              min={100}
              inputMode="numeric"
              placeholder="Rest of the flow timeout"
              value={step.timeout ?? ""}
              disabled={disabled}
              invalid={messagesAt(issues, "timeout").length > 0}
              onChange={(event) => {
                const value = parseOptionalInt(event.target.value);
                if (value === "invalid") return;
                const { timeout: _drop, ...rest } = step;
                onChange(value === undefined ? rest : { ...rest, timeout: value });
              }}
            />
            {messagesAt(issues, "timeout").map((message) => (
              <p key={message} className="text-xs text-destructive" role="alert">
                {message}
              </p>
            ))}
          </div>
        </div>
      </Disclosure>
    </div>
  );
};
