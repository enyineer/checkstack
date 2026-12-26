import { useMemo, useState } from "react";
import { CodeBlock, CopyButton, Panel, Tabs } from "@checkstack/ui";
import type {
  PushEndpointDescriptor,
  TelemetrySignal,
} from "@checkstack/telemetry-common";
import {
  buildPushSnippets,
  type PushSnippetId,
} from "../lib/push-snippets.logic";

export interface PushSnippetsPanelProps {
  /** The type's inbound endpoints (from the descriptor or a PushInfo reveal). */
  endpoints: PushEndpointDescriptor[];
  /** Signals the instance emits; drives the OTLP endpoint keys. */
  signals: TelemetrySignal[];
  /**
   * A freshly-minted token to bake into the snippets. Omitted when retrieving
   * setup for an existing source (only the token is shown once), so the
   * snippets carry a visible placeholder instead.
   */
  token?: string;
  /** The source does not exist yet, so nobody has its token. */
  isNew?: boolean;
  /** Runs when a snippet was copied. With `token` that copies the token as well. */
  onCopied?: () => void;
}

/**
 * Ready-to-paste setup snippets for a PUSH source, templated with this
 * instance's real endpoints (origin-prefixed from `window.location.origin`).
 * Renders an "OpenTelemetry Collector" tab for the type's OTLP endpoint and a "curl
 * (native)" tab for its native endpoint. Shown both on the create/rotate reveal
 * (with the live token) and when viewing an existing push source (placeholder
 * token, since the real one is never retrievable again). Self-contained opaque
 * surface so it reads correctly on any page backdrop.
 */
export function PushSnippetsPanel({
  endpoints,
  signals,
  token,
  isNew = false,
  onCopied,
}: PushSnippetsPanelProps) {
  const origin =
    globalThis.window === undefined
      ? "https://checkstack"
      : globalThis.window.location.origin;

  const snippets = useMemo(
    () => buildPushSnippets({ origin, endpoints, signals, token }),
    [origin, endpoints, signals, token],
  );

  const [activeTab, setActiveTab] = useState<PushSnippetId>(
    snippets[0]?.id ?? "otel-collector",
  );
  const active = snippets.find((s) => s.id === activeTab) ?? snippets[0];

  if (!active) return null;

  return (
    <Panel surface="inset" padding="lg" className="space-y-3">
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">
          Send data to this source
        </p>
        <p className="text-xs text-muted-foreground">
          Point your tool at:
        </p>
        <ul className="space-y-1">
          {endpoints.map((endpoint) => (
            <li
              key={endpoint.path}
              className="flex flex-wrap items-center gap-2 text-xs"
            >
              <code className="[overflow-wrap:anywhere] rounded bg-card px-1.5 py-0.5 font-mono">
                {origin}
                {endpoint.path}
              </code>
              <span className="text-muted-foreground">({endpoint.label})</span>
              <CopyButton
                variant="ghost"
                noun={`${endpoint.label} address`}
                value={`${origin}${endpoint.path}`}
              />
            </li>
          ))}
        </ul>
        {token === undefined && (
          <p className="text-xs text-muted-foreground">
            {isNew
              ? "Your tool needs the token of this source. You get it once the source is created."
              : 'Your tool needs the token of this source. If you lost it, replace it from the "..." menu of the source in the list.'}
          </p>
        )}
      </div>

      {snippets.length > 1 && (
        <Tabs
          items={snippets.map((s) => ({ id: s.id, label: s.label }))}
          value={activeTab}
          onValueChange={(id) => setActiveTab(id as PushSnippetId)}
        />
      )}

      <p className="text-sm text-muted-foreground">{active.description}</p>

      <CodeBlock
        code={active.code}
        ariaLabel={`${active.label} snippet`}
        maxHeight="lg"
        copyNoun={`${active.label} snippet`}
        onCopied={onCopied}
      />
    </Panel>
  );
}
