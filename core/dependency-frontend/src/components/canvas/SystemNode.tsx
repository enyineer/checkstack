import { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { StatusBadge, cn, usePerformance } from "@checkstack/ui";
import { combineStatus, nodeStatusKind } from "../dependencyDisplay.logic";

export interface SystemNodeData extends Record<string, unknown> {
  label: string;
  status?: "operational" | "degraded" | "down" | "nodata";
  derivedState?: "info" | "degraded" | "down";
  systemId: string;
  /** Number of systems this node depends on (outgoing edges via right handle) */
  upstreamCount: number;
  /** Number of systems that depend on this node (incoming edges via left handle) */
  downstreamCount: number;
  /**
   * Whether the current user may MANAGE this system, and therefore ORIGINATE a
   * dependency FROM it. Only managed systems expose an enabled outgoing (source)
   * connection handle; the incoming (target) handle is always available since
   * targets are not access-checked.
   */
  canManage: boolean;
}

export type SystemNode = Node<SystemNodeData, "system">;

const ownStatusLabel: Record<string, string> = {
  operational: "Up",
  degraded: "Degraded",
  down: "Down",
  nodata: "No data",
};

const derivedStateLabel: Record<string, string> = {
  info: "↑ Upstream issue",
  degraded: "↑ Upstream degraded",
  down: "↑ Upstream down",
};

/**
 * Custom React Flow node representing a system in the dependency graph,
 * styled as a flat Porcelain card: a status badge (glyph + word) keyed to the
 * worst of own + derived status, with the own status as its word, and the two
 * directional dependency counts promoted to number-led heroes. Color-coded
 * handles preserve directionality.
 */
export const SystemNodeComponent = memo(function SystemNodeComponent({
  data,
  selected,
}: NodeProps<SystemNode>) {
  const { isLowPower } = usePerformance();
  const effectiveStatus = combineStatus({
    status: data.status,
    derivedState: data.derivedState,
  });
  const hasConnections = data.upstreamCount > 0 || data.downstreamCount > 0;

  const ownStatus = data.status ?? "nodata";

  return (
    <>
      {/* Target handle (left) — "I am depended upon" — muted */}
      <Handle
        type="target"
        position={Position.Left}
        className="!w-3 !h-3 !bg-muted-foreground/40 !border-2 !border-background !z-10"
      />

      <div
        className={cn(
          // Porcelain: an opaque, flat card (border, no gradient, shadow,
          // blur or hover lift). Selection is the cobalt ring.
          "relative min-w-[140px] max-w-[220px] overflow-hidden rounded-lg border border-border bg-card",
          !isLowPower && "transition-colors hover:border-border-strong",
          selected && "ring-2 ring-ring ring-offset-2 ring-offset-background",
          "cursor-grab active:cursor-grabbing",
        )}
      >

        {/* Main body */}
        <div className="py-3 pl-3 pr-3">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-sm font-medium text-foreground">
              {data.label}
            </span>
            {/* Status: glyph of the worst of own + derived status, own word.
                Static by design (no ping halo). */}
            <StatusBadge
              status={nodeStatusKind({ status: effectiveStatus })}
              label={ownStatusLabel[ownStatus]}
              size="sm"
              className="text-xs"
            />
          </div>

          {data.derivedState && (
            <p className="mt-1.5 text-xs text-muted-foreground">
              {derivedStateLabel[data.derivedState]}
            </p>
          )}
        </div>

        {/* Directional footer — the number-led moment, only when connected */}
        {hasConnections && (
          <div className="flex border-t border-border/60">
            {/* Left zone: incoming — systems that depend on this node */}
            <div className="flex flex-1 flex-col items-start px-3 py-2 border-r border-border/40">
              <span className="text-xl font-bold tabular-nums text-foreground leading-none">
                {data.downstreamCount}
              </span>
              <span className="mt-0.5 text-xs text-muted-foreground">
                used by
              </span>
            </div>

            {/* Right zone: outgoing — systems this node depends on */}
            <div className="flex flex-1 flex-col items-end px-3 py-2">
              <span className="text-xl font-bold tabular-nums text-foreground leading-none">
                {data.upstreamCount}
              </span>
              <span className="mt-0.5 text-xs text-muted-foreground">
                depends
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Source handle (right) — "I depend on..." — cobalt.
          ALWAYS rendered: React Flow silently drops every edge whose source
          node has no source handle, so hiding it for unmanaged systems erased
          all outgoing edges from read-only users' maps. Manage access gates
          only CONNECTABILITY (drag-to-connect); unmanaged systems show the
          same handle muted and inert. */}
      <Handle
        type="source"
        position={Position.Right}
        isConnectable={data.canManage}
        isConnectableStart={data.canManage}
        className={cn(
          "!w-3 !h-3 !border-2 !border-background !z-10",
          data.canManage
            ? "!bg-link"
            : "!bg-muted-foreground/25 !cursor-default",
        )}
        title={
          data.canManage
            ? undefined
            : "You can only add dependencies from systems you manage"
        }
        aria-label={
          data.canManage
            ? undefined
            : "You can only add dependencies from systems you manage"
        }
      />
    </>
  );
});
