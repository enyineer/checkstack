import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AutomationApi } from "@checkstack/automation-common";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  CodeEditor,
  ResultViewer,
} from "@checkstack/ui";
import { userFacingErrorText } from "@checkstack/common";
import { playgroundEnvelope, type PlaygroundResult } from "./playground.logic";

const DEFAULT_TEMPLATE = `Hello {{ trigger.payload.title }}!

The incident severity is {{ trigger.payload.severity | upper }}.`;

const DEFAULT_CONTEXT = `{
  "trigger": {
    "event": "incident.created",
    "payload": {
      "incidentId": "INC-42",
      "title": "API latency spike",
      "severity": "high"
    }
  }
}`;

/**
 * Live template-engine playground. Two editors on top — template body
 * (with `{{ }}` syntax) and sample JSON context — and a button that
 * sends both to the `renderTemplate` RPC; the result drops into the
 * shared ResultViewer at the bottom.
 *
 * Switching the mode between `template` and `condition` swaps which
 * field on the response is rendered (`output` for templates,
 * `booleanResult` for conditions). Parse errors come back with a
 * `line` / `column`, named in the verdict summary.
 */
const TemplatePlaygroundContent: React.FC = () => {
  const client = usePluginClient(AutomationApi);

  const [template, setTemplate] = React.useState(DEFAULT_TEMPLATE);
  const [contextText, setContextText] = React.useState(DEFAULT_CONTEXT);
  const [mode, setMode] = React.useState<"template" | "condition">("template");
  const [result, setResult] = React.useState<PlaygroundResult | null>(null);

  // Stateless `type-scoped` render utility (no automation id in input): the gate
  // is "any automation grant", already enforced at the page surface, and there
  // is no resource instance to fuse a per-call gate onto. Stays raw (the
  // utility/no-instance exception the rule documents).
  // eslint-disable-next-line checkstack/prefer-gated-mutation -- type-scoped utility, no resource id to gate on; surface-gated
  const renderMutation = client.renderTemplate.useMutation({
    onSuccess: (data) => {
      if (data.success) {
        setResult({
          kind: "ok",
          mode,
          output: data.output,
          booleanResult: data.booleanResult,
        });
      } else if (data.error) {
        setResult({
          kind: "err",
          message: data.error.message,
          line: data.error.line,
          column: data.error.column,
        });
      } else {
        setResult({ kind: "err", message: "The text could not be rendered." });
      }
    },
    onError: (error) => {
      setResult({ kind: "err", message: userFacingErrorText({ error, fallback: "The text could not be rendered." }) });
    },
  });

  const handleRender = () => {
    let parsedContext: Record<string, unknown> = {};
    try {
      parsedContext = JSON.parse(contextText) as Record<string, unknown>;
    } catch {
      setResult({
        kind: "err",
        message: "The example data is not valid JSON. Check for a missing comma, quote or bracket.",
      });
      return;
    }
    renderMutation.mutate({
      template,
      context: parsedContext,
      mode,
    });
  };

  return (
    <>
      <p className="mb-4 text-sm text-muted-foreground">
        Try out a text or a condition with example data, before you use it in an automation.
      </p>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="border-b">
            <CardTitle className="text-base flex items-center gap-2">
              What to test
              <Select
                value={mode}
                onValueChange={(value) =>
                  setMode(value as "template" | "condition")
                }
              >
                <SelectTrigger controlSize="sm" aria-label="What to test" className="ml-auto w-36 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="template">Text</SelectItem>
                  <SelectItem value="condition">Condition</SelectItem>
                </SelectContent>
              </Select>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <CodeEditor
              value={template}
              onValueChange={setTemplate}
              language="markdown"
              minHeight="320px"
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="border-b">
            <CardTitle className="text-base">Example data (JSON)</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <CodeEditor
              value={contextText}
              onValueChange={setContextText}
              language="json"
              minHeight="320px"
            />
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 flex items-center gap-2">
        <Button
          type="button"
          onClick={handleRender}
          disabled={renderMutation.isPending}
        >
          {renderMutation.isPending ? "Rendering…" : "Render"}
        </Button>
      </div>

      <div className="mt-4">
        {result ? (
          <ResultViewer
            result={playgroundEnvelope(result)}
            onRunAgain={handleRender}
            pending={renderMutation.isPending}
          />
        ) : (
          <p className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
            Press Render to see the result.
          </p>
        )}
      </div>
    </>
  );
};

/** The Playground tab of the Automations page (surface-gated by the page). */
export const PlaygroundPanel = TemplatePlaygroundContent;
