import * as React from "react";
// ui-kit-allow: raw-action-icon this is where the bin and the pencil come from
import { ArrowUpRight, CheckCircle2, Copy, Pencil, Trash } from "lucide-react";
import type { Tone } from "./tone";

/** An action many places have. The kit decides its icon, its word and its color. */
export type ActionKind =
  | "edit"
  | "duplicate"
  | "open"
  | "resolve"
  | "delete"
  | "remove"
  | "revoke"
  | "uninstall";

interface ActionLook {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: Extract<Tone, "neutral" | "danger" | "success">;
}

/** One entry per kind. Whatever takes something away has the red bin. */
export const ACTION_LOOK: Readonly<Record<ActionKind, ActionLook>> = {
  edit: { label: "Edit", icon: Pencil, tone: "neutral" },
  duplicate: { label: "Duplicate", icon: Copy, tone: "neutral" },
  open: { label: "Open", icon: ArrowUpRight, tone: "neutral" },
  resolve: { label: "Resolve", icon: CheckCircle2, tone: "success" },
  delete: { label: "Delete", icon: Trash, tone: "danger" },
  remove: { label: "Remove", icon: Trash, tone: "danger" },
  revoke: { label: "Revoke", icon: Trash, tone: "danger" },
  uninstall: { label: "Uninstall", icon: Trash, tone: "danger" },
};

/**
 * The icon of a common action, for a button with a label ("Delete team"). A row
 * of a list uses `RowActions` with a `kind`, a bin on its own is a
 * `DeleteIconButton`. Never import `Trash` or `Edit` from lucide yourself
 * (guard: `raw-action-icon`), so every place shows the same bin and pencil.
 */
export function ActionIcon({
  kind,
  className = "size-4",
}: {
  kind: ActionKind;
  /** Size and spacing. Default 16px. */
  className?: string;
}): React.ReactElement {
  const { icon: Icon } = ACTION_LOOK[kind];
  return <Icon className={className} aria-hidden />;
}
