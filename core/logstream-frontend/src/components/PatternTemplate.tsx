import { Fragment } from "react";
import { cn } from "@checkstack/ui";

/**
 * Render a Drain template with its `<*>` wildcards shown as muted "..."
 * pills (the raw token is the engine's internal syntax and only appears in the
 * pattern-builder input), so operators can tell the fixed skeleton of a
 * pattern from its variable slots at a glance.
 */
export function PatternTemplate({
  template,
  className,
}: {
  template: string;
  className?: string;
}) {
  const parts = template.split("<*>");
  return (
    <code
      className={cn(
        "font-mono text-xs leading-relaxed break-words",
        className,
      )}
    >
      {parts.map((part, index) => (
        <Fragment key={index}>
          {part}
          {index < parts.length - 1 && (
            <span
              title="This part changes from line to line"
              aria-label="varies"
              className="mx-0.5 rounded bg-surface-inset px-1 text-muted-foreground"
            >
              {"\u00B7\u00B7\u00B7"}
            </span>
          )}
        </Fragment>
      ))}
    </code>
  );
}
