import React from "react";
import { artifactDataEntries } from "../pages/artifacts.logic";

/**
 * An artifact's data, readably: a label/value list (labels from the type's
 * schema titles or the field names), plus the raw JSON behind a disclosure for
 * anyone who needs the exact shape (e.g. to write a template reference).
 * Carries its own opaque surface so it reads the same on any page.
 */
export const ArtifactDataView: React.FC<{
  data: Record<string, unknown>;
  schema?: Record<string, unknown>;
}> = ({ data, schema }) => {
  const entries = React.useMemo(
    () => artifactDataEntries({ data, schema }),
    [data, schema],
  );
  return (
    <div className="space-y-2 rounded-md border border-border bg-surface-inset p-3">
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">This artifact has no data.</p>
      ) : (
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[minmax(8rem,auto)_1fr]">
          {entries.map((entry) => (
            <React.Fragment key={entry.path}>
              <dt className="text-muted-foreground">{entry.label}</dt>
              <dd className="min-w-0 break-words font-mono text-xs leading-5 text-foreground">
                {entry.value}
              </dd>
            </React.Fragment>
          ))}
        </dl>
      )}
      <details>
        <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
          Raw JSON
        </summary>
        <pre className="mt-2 max-h-80 overflow-auto rounded border border-border bg-card p-2 text-xs">
          {JSON.stringify(data, null, 2)}
        </pre>
      </details>
    </div>
  );
};
