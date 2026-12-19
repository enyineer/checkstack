import React from "react";
import { Plus, Trash } from "lucide-react";
import { Button, Input } from "@checkstack/ui";
import type { FieldIssue } from "@checkstack/frontend-api";
import { isSensitiveHeaderName } from "@checkstack/healthcheck-common";
import type { RequestStep } from "@checkstack/healthcheck-http-common";
import { TemplateField } from "./TemplateField";
import { useFlowEditor } from "./flow-context";

type Headers = NonNullable<RequestStep["headers"]>;

const COMMON_HEADERS = [
  "Accept",
  "Authorization",
  "Content-Type",
  "Cookie",
  "User-Agent",
  "X-API-Key",
  "X-CSRF-Token",
];

/** A credential header whose value is typed in plain text instead of coming from a secret. */
function isPlainCredential({ name, value }: { name: string; value: string }): boolean {
  return isSensitiveHeaderName(name) && value.trim() !== "" && !value.includes("${{");
}

/** Header rows: a name, a value that completes variables and secrets, and a remove button. */
export const HeadersEditor: React.FC<{
  idPrefix: string;
  stepIndex: number;
  headers: Headers;
  onChange: (next: Headers) => void;
  /** Problems inside this step's headers (paths start with "headers"). */
  issues: readonly FieldIssue[];
}> = ({ idPrefix, stepIndex, headers, onChange, issues }) => {
  const { disabled } = useFlowEditor();
  const listId = `${idPrefix}-header-names`;
  const update = (index: number, patch: Partial<Headers[number]>) =>
    onChange(headers.map((header, i) => (i === index ? { ...header, ...patch } : header)));
  return (
    <div className="space-y-2">
      <datalist id={listId}>
        {COMMON_HEADERS.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {headers.length === 0 && (
        <p className="text-xs text-muted-foreground">No headers.</p>
      )}
      <ul className="space-y-2">
        {headers.map((header, index) => {
          const own = issues.filter((issue) => issue.path[1] === index);
          const plain = isPlainCredential(header);
          return (
            <li key={index} className="space-y-1">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-1 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]">
                <Input
                  id={`${idPrefix}-header-${index}-name`}
                  list={listId}
                  aria-label={`Header ${index + 1} name`}
                  placeholder="Name"
                  value={header.name}
                  invalid={own.some((issue) => issue.path[2] === "name")}
                  disabled={disabled}
                  onChange={(event) => update(index, { name: event.target.value })}
                  className="col-span-1"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="shrink-0 text-destructive hover:text-destructive sm:order-3"
                  aria-label={`Remove header ${header.name || index + 1}`}
                  disabled={disabled}
                  onClick={() => onChange(headers.filter((_, i) => i !== index))}
                >
                  <Trash className="h-4 w-4" aria-hidden />
                </Button>
                <TemplateField
                  id={`${idPrefix}-header-${index}-value`}
                  stepIndex={stepIndex}
                  label={`Header ${index + 1} value`}
                  placeholder="Value"
                  value={header.value}
                  onChange={(value) => update(index, { value })}
                  className="col-span-2 sm:col-span-1 sm:order-2"
                />
              </div>
              {plain && (
                <p className="text-xs text-status-degraded-text" role="note">
                  This looks like a credential in plain text. Use Insert secret so it is stored as a secret.
                </p>
              )}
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
        variant="ghost"
        size="sm"
        disabled={disabled}
        onClick={() => onChange([...headers, { name: "", value: "" }])}
      >
        <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
        Add header
      </Button>
    </div>
  );
};
