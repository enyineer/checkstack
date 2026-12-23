import { useMemo, useState } from "react";
import { CopyableValue } from "../CopyableValue";
import { SegmentedControl } from "../SegmentedControl";
import { Button } from "../Button";
import {
  buildSchemaTree,
  parseJsonSchema,
  schemaToExample,
} from "@checkstack/common";
import { SchemaTree } from "./SchemaTree";

type View = "schema" | "example" | "json";

/**
 * A JSON Schema as a collapsible tree with type chips, required markers,
 * constraints, defaults and descriptions, plus a generated example payload and
 * the raw JSON Schema. `schema === null` means the endpoint declares none.
 */
export function SchemaViewer({
  schema,
  ariaLabel,
  emptyText = "None.",
  example,
  showExample = true,
}: {
  schema: unknown;
  /** Accessible name of the viewer ("Input", "Output"). */
  ariaLabel: string;
  emptyText?: string;
  /** Authored/derived example to show instead of generating one from the schema. */
  example?: unknown;
  /** Offer the generated example payload view (default true). */
  showExample?: boolean;
}) {
  const [view, setView] = useState<View>("schema");
  const [openDepth, setOpenDepth] = useState(2);
  const parsed = useMemo(
    () => (schema === null || schema === undefined ? undefined : parseJsonSchema(schema)),
    [schema],
  );
  const tree = useMemo(() => (parsed ? buildSchemaTree({ schema: parsed }) : undefined), [parsed]);
  const exampleText = useMemo(
    () =>
      parsed
        ? JSON.stringify(example ?? schemaToExample({ schema: parsed }), null, 2)
        : "",
    [parsed, example],
  );
  const rawText = useMemo(() => (parsed ? JSON.stringify(parsed, null, 2) : ""), [parsed]);

  if (!parsed || !tree) {
    return (
      <p className="text-sm text-muted-foreground" aria-label={ariaLabel}>
        {emptyText}
      </p>
    );
  }

  return (
    <div className="rounded-md border border-border bg-surface-inset p-3" role="group" aria-label={ariaLabel}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          ariaLabel={`${ariaLabel} view`}
          size="sm"
          value={view}
          onValueChange={setView}
          options={[
            { value: "schema", label: "Schema" },
            ...(showExample ? [{ value: "example" as const, label: "Example" }] : []),
            { value: "json", label: "JSON Schema" },
          ]}
        />
        {view === "schema" && (
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => setOpenDepth(99)}>
              Expand all
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setOpenDepth(0)}>
              Collapse all
            </Button>
          </div>
        )}
      </div>
      {view === "schema" && <SchemaTree key={openDepth} root={tree} openDepth={openDepth} />}
      {view === "example" && (
        <CopyableValue value={exampleText} noun={`${ariaLabel} example`} multiline />
      )}
      {view === "json" && <CopyableValue value={rawText} noun={`${ariaLabel} JSON Schema`} multiline />}
    </div>
  );
}
