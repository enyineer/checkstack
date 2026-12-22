import React from "react";
import { MessageSquareText } from "lucide-react";
import type { ScriptLine } from "@checkstack/voice-common";
import {
  cn,
  Kbd,
  Badge,
} from "@checkstack/ui";

/**
 * The whole call as a script: what is said, in flow order, and where each output goes.
 * Rendered with sample values, so it reads like the call a person hears. Every
 * line names its own verb (the node type chose it), so a node type contributed
 * by a plugin reads like a built-in one.
 */
export function ScriptPreview({
  lines,
  className,
}: {
  lines: readonly ScriptLine[];
  className?: string;
}): React.ReactElement {
  return (
    <ol
      className={cn(
        "space-y-3 rounded-md border border-border bg-surface-inset p-4",
        className,
      )}
      aria-label="Call script"
    >
      {lines.map((line) => (
        <li key={line.stepId} className="flex gap-3">
          <MessageSquareText
            className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <div className="min-w-0 space-y-1">
            <p className="text-sm">
              <span className="font-medium">{line.kind}: </span>
              {line.text === "" ? (
                <span className="text-muted-foreground">(nothing)</span>
              ) : line.spoken ? (
                `"${line.text}"`
              ) : (
                line.text
              )}
              {line.fallback && (
                <Badge as="span" variant="outline" className="ml-2 font-normal text-muted-foreground">
                  fallback text; the assistant writes this one
                </Badge>
              )}
            </p>
            {line.outputs && line.outputs.length > 0 && (
              <ul className="space-y-0.5 text-sm text-muted-foreground">
                {line.outputs.map((output) => (
                  <li key={output.port}>
                    <Kbd>{output.label}</Kbd>{" "}
                    {output.goesTo}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
