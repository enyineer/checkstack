import { useMemo, useState } from "react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Badge,
  Button,
  useConfirm,
  CopyableValue,
  Markdown,
  MarkdownBlock,
  SchemaViewer,
  StatusBadge,
  ResultValue,
  ResultViewer,
  Textarea,
  SegmentedControl,
  FormError,
  Subheading,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Label,
} from "@checkstack/ui";
import { useRuntimeConfig } from "@checkstack/frontend-api";
import { userFacingErrorText, type JsonValue, type ResultEnvelope } from "@checkstack/common";
import {
  buildRequestExamples,
  type Availability,
  type EndpointDetail,
} from "@checkstack/api-docs-common";
import { Play, TriangleExclamationPoint} from "lucide-react";
import { parseInputText, planTryIt, tryItEnvelope, tryItErrorEnvelope } from "./tryit.logic";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <Subheading headingLevel={4}>{title}</Subheading>
      {children}
    </section>
  );
}

function BulletList({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
      {items.map((item) => (
        <li key={item}>
          <MarkdownBlock size="sm" prose={false}>
            {item}
          </MarkdownBlock>
        </li>
      ))}
    </ul>
  );
}

const VIA_LABEL: Record<NonNullable<Availability["via"]>, string> = {
  "global-rule": "Your role",
  "team-grant": "Your team",
  "creator-grant": "Your team may create it",
  open: "Open",
  unrestricted: "Any signed-in caller",
};

function AccessSection({
  detail,
  availability,
}: {
  detail: EndpointDetail;
  availability: Availability | undefined;
}) {
  const { authorization } = detail;
  return (
    <Section title="Access">
      <div className="text-sm text-muted-foreground">
        <MarkdownBlock size="sm">{authorization.summary}</MarkdownBlock>
      </div>
      {authorization.globalRules.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Permissions:</span>
          {authorization.globalRules.map((rule) => (
            <Badge key={rule} variant="secondary" className="font-mono">
              {rule}
            </Badge>
          ))}
        </div>
      )}
      {authorization.instance.length > 0 && (
        <div>
          <p className="mb-1 text-xs text-muted-foreground">
            Or through a team that looks after it:
          </p>
          <BulletList items={authorization.instance} />
        </div>
      )}
      {authorization.handlerNote && (
        <p className="text-sm text-muted-foreground">
          Also checked: {authorization.handlerNote}
        </p>
      )}
      {detail.userType === "user" && (
        <p className="text-sm text-muted-foreground">
          Browser session only: an application key cannot call this endpoint.
        </p>
      )}
      {availability && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-card p-2 text-sm">
          <StatusBadge
            size="sm"
            status={availability.available ? "up" : "down"}
            label={availability.available ? "You can call this" : "You cannot call this"}
          />
          {availability.via && <Badge variant="outline">{VIA_LABEL[availability.via]}</Badge>}
          <span className="text-muted-foreground">
            <Markdown size="sm">{availability.reason}</Markdown>
          </span>
        </div>
      )}
    </Section>
  );
}

function ErrorsTable({ errors }: { errors: EndpointDetail["errors"] }) {
  return (
    <div className="overflow-clip rounded-md border border-border bg-card">
      <Table scrollAriaLabel="Errors" density="compact">
        <TableHeader>
          <TableRow>
            <TableHead>Code</TableHead>
            <TableHead>When</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {errors.map((error) => (
            <TableRow key={error.code}>
              <TableCell className="align-top font-mono text-xs">{error.code}</TableCell>
              <TableCell className="text-muted-foreground">
                <Markdown size="sm">{error.when}</Markdown>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function TryIt({
  detail,
  availability,
  inputText,
}: {
  detail: EndpointDetail;
  availability: Availability | undefined;
  inputText: string;
}) {
  const confirm = useConfirm();
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<ResultEnvelope>();
  const plan = planTryIt({ endpoint: detail, availability, inputText });

  const send = async () => {
    if (!plan.request) return;
    setSending(true);
    setResult(undefined);
    const started = performance.now();
    try {
      const response = await fetch(plan.request.url, plan.request.init);
      const text = await response.text();
      const contentType = response.headers.get("content-type") ?? undefined;
      setResult(
        tryItEnvelope({
          status: response.status,
          statusText: response.statusText,
          durationMs: Math.round(performance.now() - started),
          ...(contentType ? { contentType } : {}),
          text,
          headers: [...response.headers.entries()],
        }),
      );
    } catch (error) {
      setResult(tryItErrorEnvelope({ message: userFacingErrorText({ error: error, fallback: "Request failed" }) }));
    } finally {
      setSending(false);
    }
  };

  const onClick = async () => {
    if (plan.requiresConfirmation && plan.confirmation) {
      const confirmed = await confirm.confirmAction({
        action: plan.confirmation.action,
        type: "request",
        name: "this request",
        effect: plan.confirmation.effect,
        // Side effects are Markdown: names of calls and events are code.
        details: <Markdown size="sm">{plan.confirmation.details}</Markdown>,
      });
      if (!confirmed) return;
    }
    void send();
  };

  return (
    <Section title="Try it">
      <p className="text-sm text-muted-foreground">
        Sends the request above with your signed-in session (no key is used or shown).{" "}
        {detail.effect === "read"
          ? "It only reads."
          : "It is a write: you will be asked to confirm."}
      </p>
      {plan.blockedReason ? (
        <Alert tone="info">
          <AlertIcon />
          <AlertContent>
            <AlertDescription>{plan.blockedReason}</AlertDescription>
          </AlertContent>
        </Alert>
      ) : (
        <Button
          variant={detail.effect === "read" ? "secondary" : "primary"}
          size="sm"
          onClick={() => void onClick()}
          disabled={sending || !plan.canSend}
        >
          <Play className="mr-1.5 size-3.5" />
          {sending ? "Sending..." : detail.effect === "read" ? "Send request" : "Review and send"}
        </Button>
      )}
      {result && (
        <div aria-live="polite">
          <ResultViewer
            result={result}
            density="compact"
            onRunAgain={() => void onClick()}
            pending={sending}
          />
        </div>
      )}
    </Section>
  );
}

type SnippetTab = "curl" | "fetch" | "sdk";

/**
 * Everything about one endpoint: description, access (global and team scoping),
 * side effects, input and output schemas, an editable example that drives the
 * curl / fetch / SDK snippets against this instance's real base URL, and a
 * guarded Try it.
 */
export function EndpointDetailPanel({
  detail,
  availability,
}: {
  detail: EndpointDetail;
  availability: Availability | undefined;
}) {
  const config = useRuntimeConfig();
  const baseUrl = config.baseUrl || globalThis.location.origin;
  const initialText = useMemo(
    () => (detail.exampleInput === undefined ? "" : JSON.stringify(detail.exampleInput, null, 2)),
    [detail.exampleInput],
  );
  const [inputText, setInputText] = useState(initialText);
  const [tab, setTab] = useState<SnippetTab>("curl");
  const parsed = parseInputText({ text: inputText });
  const input: JsonValue | undefined = parsed.ok ? parsed.value : (detail.exampleInput as JsonValue | undefined);
  const requests = useMemo(
    () =>
      buildRequestExamples({
        baseUrl,
        path: detail.path,
        encoding: detail.inputEncoding,
        input,
        plugin: detail.plugin,
        procedure: detail.procedure,
      }),
    [baseUrl, detail, input],
  );

  return (
    <div className="space-y-5 border-t border-border bg-card p-4">
      {detail.deprecated && (
        <Alert tone="warning">
          <AlertIcon>
            <TriangleExclamationPoint className="size-4" />
          </AlertIcon>
          <AlertContent>
            <AlertTitle>Deprecated since {detail.deprecated.since}</AlertTitle>
            <AlertDescription>
              {detail.deprecated.removeIn ? `Removed in ${detail.deprecated.removeIn}. ` : ""}
              {detail.deprecated.use ? `Use ${detail.deprecated.use} instead.` : ""}
            </AlertDescription>
          </AlertContent>
        </Alert>
      )}

      {detail.description && (
        <div className="text-sm text-muted-foreground">
          <MarkdownBlock size="sm">{detail.description}</MarkdownBlock>
        </div>
      )}

      <div className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <p>
          <span className="text-muted-foreground">Effect: </span>
          {detail.effect === "read"
            ? "Read-only"
            : detail.effect === "mutate"
              ? "Writes data"
              : "Destructive"}
        </p>
        <p>
          <span className="text-muted-foreground">Repeat the call: </span>
          {detail.idempotent === undefined
            ? "not guaranteed to be safe"
            : detail.idempotent
              ? "safe (idempotent)"
              : "not safe (may duplicate)"}
        </p>
        <p>
          <span className="text-muted-foreground">Input: </span>
          {detail.inputSchema === null
            ? "none"
            : detail.inputEncoding === "query"
              ? "bracket-notation query string"
              : "JSON body"}
        </p>
        <p>
          <span className="text-muted-foreground">Version: </span>v{detail.version}
          {detail.version === 1 && (
            <span className="text-muted-foreground"> (also served without /v1)</span>
          )}
        </p>
      </div>

      <AccessSection detail={detail} availability={availability} />

      <Section title="Side effects">
        <BulletList items={detail.sideEffects} />
      </Section>

      {detail.notes.length > 0 && (
        <Section title="Notes">
          <BulletList items={detail.notes} />
        </Section>
      )}

      <Section title="Errors">
        <ErrorsTable errors={detail.errors} />
      </Section>

      <div className="grid gap-5">
        <Section
          title={
            detail.inputEncoding === "query" ? "Input (query parameters)" : "Input (JSON body)"
          }
        >
          <SchemaViewer
            schema={detail.inputSchema}
            ariaLabel="Input"
            emptyText="This endpoint takes no input."
            example={detail.exampleInput}
          />
        </Section>
        <Section title="Output">
          <SchemaViewer
            schema={detail.outputSchema}
            ariaLabel="Output"
            emptyText="No response body."
            example={detail.exampleOutput}
          />
        </Section>
      </div>

      {detail.examples.length > 0 && (
        <Section title="Examples">
          {detail.examples.map((example) => (
            <div key={example.title} className="space-y-1">
              <p className="text-sm font-medium">{example.title}</p>
              <ResultValue
                value={{ input: example.input, output: example.output }}
                label={example.title}
                hideLabel
              />
            </div>
          ))}
        </Section>
      )}

      <Section title="Request">
        {detail.inputSchema !== null && (
          <div className="space-y-1">
            <Label htmlFor={`input-${detail.id}`} className="font-normal leading-normal text-xs text-muted-foreground">
              Example input (edit it: the snippets and Try it follow)
            </Label>
            <Textarea
              id={`input-${detail.id}`}
              value={inputText}
              onChange={(event) => setInputText(event.target.value)}
              rows={Math.min(12, Math.max(3, inputText.split("\n").length))}
              spellCheck={false}
              className="font-mono text-xs"
              aria-invalid={!parsed.ok}
            />
            {!parsed.ok && (
              <FormError className="text-xs">{parsed.error}</FormError>
            )}
          </div>
        )}
        <SegmentedControl
          ariaLabel="Snippet language"
          options={[
            { value: "curl", label: "curl" },
            { value: "fetch", label: "fetch" },
            { value: "sdk", label: "TypeScript SDK" },
          ]}
          value={tab}
          onValueChange={(next) => setTab(next)}
        />
        <CopyableValue
          value={requests[tab]}
          noun={tab === "sdk" ? "SDK snippet" : `${tab} snippet`}
          multiline
        />
        <p className="text-xs text-muted-foreground">
          Reads <code className="font-mono">$CHECKSTACK_API_KEY</code> from your environment: an application key
          ({" "}
          <code className="font-mono">ck_&lt;application-id&gt;_&lt;secret&gt;</code>). See the Overview for how to create one.
        </p>
      </Section>

      <TryIt detail={detail} availability={availability} inputText={inputText} />
    </div>
  );
}
