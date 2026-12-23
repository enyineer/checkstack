import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn, focusRing, touchTarget } from "../../utils";
import type {
  SchemaNode,
  SchemaProperty,
  SchemaVariant,
} from "@checkstack/common";

/** Type-chip colours from the Porcelain chart tokens; a string type is not "up". */
const TYPE_COLORS: Record<string, string> = {
  string: "text-chart-3",
  number: "text-chart-4",
  integer: "text-chart-4",
  boolean: "text-chart-5",
};

function chipClass(extra?: string): string {
  return cn(
    "inline-flex items-center rounded border border-border bg-surface-inset px-1.5 py-px font-mono text-xs leading-5",
    extra,
  );
}

function TypeChip({ node }: { node: SchemaNode }) {
  const color =
    node.kind === "primitive"
      ? TYPE_COLORS[node.typeLabel]
      : node.kind === "enum" || node.kind === "const"
        ? "text-chart-3"
        : undefined;
  return (
    <span className={chipClass(color ?? "text-foreground")}>
      {node.kind === "ref" ? `${node.typeLabel} (recursive)` : node.typeLabel}
    </span>
  );
}

function Chips({ node }: { node: SchemaNode }) {
  return (
    <>
      {node.nullable && <span className={chipClass("text-muted-foreground")}>nullable</span>}
      {node.constraints.map((constraint) => (
        <span key={constraint} className={chipClass("text-muted-foreground")}>
          {constraint}
        </span>
      ))}
      {node.hasDefault && (
        <span className={chipClass("text-muted-foreground")}>
          default {JSON.stringify(node.defaultValue)}
        </span>
      )}
      {node.readOnly && <span className={chipClass("text-muted-foreground")}>read-only</span>}
      {node.deprecated && <span className={chipClass("text-status-degraded-text")}>deprecated</span>}
    </>
  );
}

const MAX_INLINE_ENUM = 8;

/**
 * The node whose allowed values to list under a field: the field itself
 * for an enum, or its items for an array of enum values (`Array<enum>`).
 */
export function enumSource(node: SchemaNode): SchemaNode | undefined {
  if (node.kind === "enum") return node;
  if (node.kind === "array" && node.items?.kind === "enum") return node.items;
  return undefined;
}

function EnumValues({ node }: { node: SchemaNode }) {
  const values = node.enumValues ?? [];
  const shown = values.slice(0, MAX_INLINE_ENUM);
  return (
    <span className="inline-flex flex-wrap items-center gap-1" aria-label="Allowed values">
      {shown.map((value) => (
        <span key={JSON.stringify(value)} className={chipClass("text-chart-3")}>
          {JSON.stringify(value)}
        </span>
      ))}
      {values.length > shown.length && (
        <span className="text-xs text-muted-foreground">+{values.length - shown.length} more</span>
      )}
    </span>
  );
}

/** The node whose children a collapsed row reveals: arrays unwrap to their item type. */
function innerNode(node: SchemaNode): SchemaNode {
  let current = node;
  while (current.kind === "array" && current.items) current = current.items;
  return current;
}

function hasChildren(node: SchemaNode): boolean {
  const inner = innerNode(node);
  switch (inner.kind) {
    case "object": {
      return (inner.properties?.length ?? 0) > 0 || inner.values !== undefined;
    }
    case "record": {
      return inner.values !== undefined && hasChildren(inner.values);
    }
    case "union": {
      return (inner.variants?.length ?? 0) > 0;
    }
    default: {
      return false;
    }
  }
}

function Toggle({
  open,
  onToggle,
  label,
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-label={`${open ? "Collapse" : "Expand"} ${label}`}
      className={cn("-ml-1 inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground", focusRing, touchTarget)}
    >
      <ChevronRight className={cn("size-3.5", open && "rotate-90")} />
    </button>
  );
}

interface TreeProps {
  /** Rows at this depth or shallower start open. */
  openDepth: number;
  depth: number;
}

function Description({ text }: { text?: string }) {
  if (!text) return null;
  return <p className="mt-0.5 text-xs text-muted-foreground">{text}</p>;
}

function Row({
  label,
  node,
  required,
  optionalMarker,
  openDepth,
  depth,
}: {
  label: string;
  node: SchemaNode;
  required?: boolean;
  optionalMarker?: boolean;
  openDepth: number;
  depth: number;
}) {
  const expandable = hasChildren(node);
  const [open, setOpen] = useState(depth < openDepth);
  return (
    <li className="py-1">
      {/* Fixed toggle column + one content block: everything that wraps
          (type, markers, allowed values, description, children) stays
          indented under the field name instead of falling back to the
          row's left edge. */}
      <div className="flex items-start gap-1">
        {expandable ? (
          <Toggle open={open} onToggle={() => setOpen(!open)} label={label} />
        ) : (
          <span className="size-5 shrink-0" aria-hidden />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="[overflow-wrap:anywhere] font-mono text-sm font-medium text-link">{label}</span>
            <TypeChip node={node} />
            {node.addedBy && (
              <span className={chipClass("text-muted-foreground")}>added by {node.addedBy}</span>
            )}
            {required === true && <span className="text-xs font-medium text-status-down-text">required</span>}
            {required === false && optionalMarker !== false && (
              <span className="text-xs text-muted-foreground">optional</span>
            )}
            <Chips node={node} />
          </div>
          {enumSource(node) && (
            <div className="mt-1">
              <EnumValues node={enumSource(node) as SchemaNode} />
            </div>
          )}
          <Description text={node.description} />
          {expandable && open && <NodeBody node={node} openDepth={openDepth} depth={depth + 1} />}
        </div>
      </div>
    </li>
  );
}

function PropertyRows({
  properties,
  openDepth,
  depth,
}: { properties: SchemaProperty[] } & TreeProps) {
  return (
    <>
      {properties.map((property) => (
        <Row
          key={property.name}
          label={property.name}
          node={property.node}
          required={property.required}
          openDepth={openDepth}
          depth={depth}
        />
      ))}
    </>
  );
}

function VariantBlock({
  variant,
  openDepth,
  depth,
}: { variant: SchemaVariant } & TreeProps) {
  const expandable = hasChildren(variant.node);
  const [open, setOpen] = useState(depth < openDepth);
  return (
    <li className="py-1">
      <div className="flex items-start gap-1">
        {expandable ? (
          <Toggle open={open} onToggle={() => setOpen(!open)} label={variant.label} />
        ) : (
          <span className="size-5 shrink-0" aria-hidden />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={chipClass("text-foreground")}>{variant.label}</span>
            {variant.node.kind !== "object" && <TypeChip node={variant.node} />}
            <Chips node={variant.node} />
          </div>
          {enumSource(variant.node) && (
            <div className="mt-1">
              <EnumValues node={enumSource(variant.node) as SchemaNode} />
            </div>
          )}
          <Description text={variant.node.description} />
          {expandable && open && (
            <NodeBody node={variant.node} openDepth={openDepth} depth={depth + 1} />
          )}
        </div>
      </div>
    </li>
  );
}

/** The children of a node as an indented list. */
export function NodeBody({
  node,
  openDepth,
  depth,
}: { node: SchemaNode } & TreeProps) {
  const inner = innerNode(node);
  const isArray = node !== inner;
  let content: React.ReactNode = null;
  if (inner.kind === "object") {
    content = (
      <>
        <PropertyRows properties={inner.properties ?? []} openDepth={openDepth} depth={depth} />
        {inner.values && (
          <Row label="[key: string]" node={inner.values} openDepth={openDepth} depth={depth} />
        )}
      </>
    );
  } else if (inner.kind === "record" && inner.values) {
    content = <Row label="[key: string]" node={inner.values} openDepth={openDepth} depth={depth} />;
  } else if (inner.kind === "union") {
    content = (
      <>
        {(inner.variants ?? []).map((variant) => (
          <VariantBlock key={variant.label} variant={variant} openDepth={openDepth} depth={depth} />
        ))}
      </>
    );
  }
  if (!content) return null;
  return (
    <div>
      {isArray && (
        <p className="mt-1 text-xs text-muted-foreground">Each item:</p>
      )}
      {inner.kind === "union" && (
        <p className="mt-1 text-xs text-muted-foreground">
          One of{inner.discriminator ? ` (tagged by \`${inner.discriminator}\`)` : ""}:
        </p>
      )}
      <ul className="ml-2 border-l border-border pl-3">{content}</ul>
    </div>
  );
}

/** The whole schema: the root type line, then its children. */
export function SchemaTree({
  root,
  openDepth,
}: {
  root: SchemaNode;
  openDepth: number;
}) {
  const body = <NodeBody node={root} openDepth={openDepth} depth={0} />;
  const rootIsPlainObject = root.kind === "object" && !root.description;
  return (
    <div className="text-sm">
      {!rootIsPlainObject && (
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <TypeChip node={root} />
          <Chips node={root} />
          {root.kind === "enum" && <EnumValues node={root} />}
        </div>
      )}
      {root.description && <Description text={root.description} />}
      {root.kind === "object" && (root.properties?.length ?? 0) === 0 && root.values === undefined ? (
        <p className="text-xs text-muted-foreground">An empty object.</p>
      ) : (
        body
      )}
    </div>
  );
}
