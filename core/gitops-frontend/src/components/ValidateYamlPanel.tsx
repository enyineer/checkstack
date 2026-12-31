import { namespaceOf, qualifiedKindName } from "@checkstack/gitops-common";
import { useState } from "react";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Badge,
  Button,
  Textarea,
  Panel,
  Subheading,
} from "@checkstack/ui";
import type { ManifestIssue, ManifestValidationResult } from "@checkstack/gitops-common";

const ACTION_LABEL: Record<string, string> = {
  create: "Would be created",
  update: "Would be updated",
  unchanged: "Unchanged",
  none: "Not applied",
};

/** A kind outside Checkstack's namespace names it (`acme.com/System`). */
const kindName = ({ apiVersion, kind }: { apiVersion?: string; kind?: string }) =>
  apiVersion === undefined
    ? kind
    : qualifiedKindName({ namespace: namespaceOf(apiVersion), kind: kind ?? "" });

function IssueRow({ issue }: { issue: ManifestIssue }) {
  const Icon = issue.severity === "error" ? XCircle : AlertTriangle;
  return (
    <li className="flex gap-2 py-2 text-sm">
      <Icon
        className={
          issue.severity === "error"
            ? "mt-0.5 size-4 shrink-0 text-status-down-text"
            : "mt-0.5 size-4 shrink-0 text-status-degraded-text"
        }
        aria-hidden
      />
      <div className="min-w-0 space-y-0.5">
        <p className="text-foreground">
          <span className="sr-only">{issue.severity === "error" ? "Error" : "Warning"}: </span>
          {issue.path !== "" && (
            <code className="mr-1.5 font-mono text-xs">{issue.path}</code>
          )}
          {issue.line !== undefined && (
            <span className="mr-1.5 text-xs text-muted-foreground">line {issue.line}</span>
          )}
          {issue.message}
        </p>
        {issue.fix && <p className="text-muted-foreground">Fix: {issue.fix}</p>}
      </div>
    </li>
  );
}

export interface ValidationResultViewProps {
  result: ManifestValidationResult;
}

/** What a validation found: summary, every issue per document, references, apply order. */
export function ValidationResultView({ result }: ValidationResultViewProps) {
  const { summary } = result;
  return (
    <div className="space-y-4" aria-live="polite">
      <Alert tone={result.valid ? "success" : "danger"}>
        <AlertIcon>
          {result.valid ? <CheckCircle2 className="size-4" aria-hidden /> : <XCircle className="size-4" aria-hidden />}
        </AlertIcon>
        <AlertContent>
        <AlertTitle>
          {result.valid ? "Valid: a sync would accept this" : "Not valid: a sync would reject it"}
        </AlertTitle>
        <AlertDescription>
          {summary.documents} document{summary.documents === 1 ? "" : "s"}: {summary.create} to create,{" "}
          {summary.update} to update, {summary.unchanged} unchanged, {summary.invalid} invalid
          {summary.warnings > 0 ? `, ${summary.warnings} warning${summary.warnings === 1 ? "" : "s"}` : ""}.
        </AlertDescription>
        </AlertContent>
      </Alert>

      {result.issues.length > 0 && (
        <Panel as="ul" padding="none" className="divide-y divide-border px-3">
          {result.issues.map((issue, index) => (
            <IssueRow key={`${issue.code}-${index}`} issue={issue} />
          ))}
        </Panel>
      )}

      {result.documents.map((document) => (
        <Panel
          as="section"
          key={document.index}
          aria-label={`Document ${document.index + 1}`}
        >
          <div className="flex flex-wrap items-center gap-2">
            {document.valid ? (
              <CheckCircle2 className="size-4 text-status-up-text" aria-hidden />
            ) : (
              <XCircle className="size-4 text-status-down-text" aria-hidden />
            )}
            <span className="text-sm font-medium text-foreground">
              Document {document.index + 1}
              {document.kind ? `: ${kindName(document)}` : ""}
              {document.name ? ` "${document.name}"` : ""}
            </span>
            <Badge variant="secondary" className="text-xs">
              {ACTION_LABEL[document.action] ?? document.action}
            </Badge>
            <span className="text-xs text-muted-foreground">line {document.line}</span>
          </div>
          {document.owner && (
            <p className="mt-1 text-xs text-muted-foreground">
              Managed from {document.owner.repository}, {document.owner.filePath}
            </p>
          )}
          {document.issues.length > 0 && (
            <ul className="mt-2 divide-y divide-border">
              {document.issues.map((issue, index) => (
                <IssueRow key={`${issue.code}-${index}`} issue={issue} />
              ))}
            </ul>
          )}
          {document.references.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
              {document.references.map((reference) => (
                <li key={`${reference.path}-${reference.kind}-${reference.name}`}>
                  <code className="font-mono">{reference.path}</code> refers to {kindName(reference)} "{reference.name}":{" "}
                  {reference.resolution === "manifest"
                    ? "defined in this text"
                    : reference.resolution === "synced"
                      ? "already synced"
                      : "not found"}
                </li>
              ))}
            </ul>
          )}
          {document.secrets.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
              {document.secrets.map((secret) => (
                <li key={secret.name}>
                  Secret <code className="font-mono">{secret.name}</code>: {secret.exists ? "exists" : "missing"}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ))}

      {result.applyOrder.length > 0 && (
        <div className="text-sm">
          <Subheading headingLevel={4} className="mb-1">Apply order</Subheading>
          <ol className="list-decimal space-y-0.5 pl-5 text-muted-foreground">
            {result.applyOrder.map((entry) => (
              <li key={`${kindName(entry)}/${entry.name}`}>
                {kindName(entry)} <code className="font-mono">{entry.name}</code>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

export interface ValidateYamlPanelProps {
  /** Runs the validation (the backend dry run). */
  onValidate: (params: { content: string }) => void;
  pending: boolean;
  result?: ManifestValidationResult;
  errorMessage?: string;
  /** Starting text, for example an example copied from a kind. */
  initialContent?: string;
}

/** Paste manifest YAML, validate it with the rules of a real sync, read the findings. Read-only. */
export function ValidateYamlPanel({
  onValidate,
  pending,
  result,
  errorMessage,
  initialContent = "",
}: ValidateYamlPanelProps) {
  const [content, setContent] = useState(initialContent);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Paste one or more documents separated by <code className="font-mono">---</code>. Checkstack
        checks them with the rules a sync applies and reports every problem at once. Nothing is
        written.
      </p>
      <Textarea
        value={content}
        onChange={(event) => setContent(event.target.value)}
        rows={14}
        spellCheck={false}
        aria-label="Manifest YAML"
        className="font-mono text-sm"
        placeholder={"apiVersion: checkstack.dev/v1\nkind: System\nmetadata:\n  name: my-system\nspec: {}"}
      />
      <Button
        onClick={() => onValidate({ content })}
        disabled={pending || content.trim() === ""}
      >
        {pending ? "Validating" : "Validate"}
      </Button>
      {errorMessage && (
        <Alert tone="danger">
          <AlertIcon>
            <XCircle className="size-4" aria-hidden />
          </AlertIcon>
          <AlertContent>
            <AlertTitle>Could not check the YAML</AlertTitle>
            <AlertDescription>{errorMessage}</AlertDescription>
          </AlertContent>
        </Alert>
      )}
      {result && <ValidationResultView result={result} />}
    </div>
  );
}
