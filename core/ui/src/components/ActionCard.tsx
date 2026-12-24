import React from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  GripVertical,
  AlertTriangle,
  MoreVertical,
} from "lucide-react";
import { Card, CardContent, CardHeader } from "./Card";
import { Button } from "./Button";
import { DeleteIconButton } from "./IconButton";
import { Toggle } from "./Toggle";
import { DynamicIcon, type PluginIcon } from "./DynamicIcon";
import { Badge, type BadgeProps } from "./Badge";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
import { DropdownMenuItem, MenuList } from "./Menu";
import { useMediaQuery } from "./step-editor/useMediaQuery";
import { cn, focusRing, touchTarget, touchTargetHeight } from "../utils";

/**
 * A single entry in an {@link ActionCard}'s three-dot overflow menu. Used to
 * relocate per-card commands (Duplicate, Disable/Enable, Delete) off the
 * header row into a compact menu for a Home-Assistant-style collapsed card.
 */
export interface ActionCardMenuItem {
  label: string;
  icon?: PluginIcon;
  onClick: () => void;
  /** `destructive` tints the item red (e.g. Delete). Defaults to neutral. */
  variant?: "default" | "destructive";
}

export interface ActionCardProps {
  /** Stable identifier used for drag-reorder + React key. */
  id: string;
  /** Bold header label, e.g. "Notify user". */
  title: string;
  /** Operator-supplied description (the action's `id`/`description` field). */
  description?: string;
  /** Kind label, a subdued badge. Not shown when it only repeats the title. */
  category?: string;
  /** Icon (PascalCase) shown to the left of the title - lucide or brand. */
  icon?: PluginIcon;
  /** Toggle for the action's `enabled` flag. Omit to hide the toggle. */
  enabled?: boolean;
  onEnabledChange?: (enabled: boolean) => void;
  /** Removes the card from its container. Omit to hide the delete button. */
  onDelete?: () => void;
  /** Drag handle shown on the left; integrators wire it up via `dnd-kit`. */
  dragHandleProps?: React.HTMLAttributes<HTMLButtonElement> & {
    ref?: React.Ref<HTMLButtonElement>;
  };
  /**
   * Explicit Move up / Move down (dragging is awkward on touch screens and
   * with a keyboard): buttons, or entries of the three-dot menu on a phone.
   * Each is unavailable when its callback is omitted (the first step cannot
   * move up). Pass the object only when the card sits in a reorderable list.
   */
  reorder?: {
    onMoveUp?: () => void;
    onMoveDown?: () => void;
    /** Label of the step, for the buttons' accessible names. Defaults to the title. */
    label?: string;
  };
  /**
   * Content after the title block in the header, e.g. a `StepBadge` showing
   * the last run's status. Keep it small: the header is one line. On a phone
   * it sits under the title, so the title keeps the whole row.
   */
  trailing?: React.ReactNode;
  /**
   * Sheet mode only: this card's editor is open in the step panel. Drives
   * `aria-expanded` on the header button, so assistive tech announces the
   * card as expanded while its editor is showing.
   */
  selected?: boolean;
  /** Initial expanded state when uncontrolled. */
  defaultExpanded?: boolean;
  /** Controlled expanded state. */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  /**
   * When provided, the card behaves as a Home-Assistant-style collapsed
   * summary row: clicking the header opens the item's full configuration in
   * a side sheet (via this callback) instead of expanding inline. The body
   * `children` are not rendered inline in this mode - the host renders them
   * inside its own sheet. Omit to keep the legacy inline-expand behavior.
   */
  onOpenSheet?: () => void;
  /**
   * Compact, single-line summary shown under the title in the collapsed
   * summary row (e.g. derived from the item's config). Distinct from
   * `description`, which is the operator's free-text note; `summary` wins
   * when both are present.
   */
  summary?: string;
  /**
   * Overflow-menu commands rendered behind a three-dot button on the header
   * row (Duplicate / Disable / Delete, etc.). Omit to hide the menu.
   */
  actions?: ActionCardMenuItem[];
  /** Extra badges (e.g. produces / consumes hints). */
  badges?: Array<{
    label: string;
    variant?: BadgeProps["variant"];
    className?: string;
  }>;
  /** Card body — the action's config form. */
  children?: React.ReactNode;
  /** Optional class override on the outer Card. */
  className?: string;
  /**
   * Validation messages attached to this card. When non-empty the card
   * is marked with a destructive border + warning icon and the messages
   * are listed in the header. Pass finished sentences that name fields by
   * their label, never by their key.
   */
  errors?: string[];
}

/**
 * Collapsible card that wraps a single automation action in the visual
 * editor.
 *
 * Mirrors the visual layout of a connector card but stays decoupled
 * from `DynamicForm` so containers (`ChooseBlock`, `ParallelBlock`,
 * `RepeatBlock`) can supply their own children — typically nested lists
 * of `ActionCard`s rather than a flat config schema.
 *
 * Composition pattern (consumed by automation-frontend's editor):
 *
 *   ```tsx
 *   interface Action { id: string; title: string; enabled: boolean; config: Record<string, unknown> }
 *
 *   function EditableAction({ action, onChange, onDelete, schema }: {
 *     action: Action;
 *     onChange: (action: Action) => void;
 *     onDelete: () => void;
 *     schema: JsonSchema;
 *   }) {
 *     return (
 *       <ActionCard
 *         id={action.id}
 *         title={action.title}
 *         enabled={action.enabled}
 *         onEnabledChange={(enabled) => onChange({ ...action, enabled })}
 *         onDelete={onDelete}
 *       >
 *         <DynamicForm
 *           schema={schema}
 *           value={action.config}
 *           onValueChange={(config) => onChange({ ...action, config })}
 *           onDefaultsFilled={(fill) => onChange({ ...action, config: fill(action.config) })}
 *         />
 *       </ActionCard>
 *     );
 *   }
 *   ```
 *
 * The toggle, delete, and drag handle each gate on their respective
 * callback being supplied — pass `onDelete` to render the trash button,
 * `onEnabledChange` to render the enable toggle, `dragHandleProps` to
 * render the grip. Containers that don't want any of those (e.g. a
 * disabled preview) just omit them.
 */
export const ActionCard: React.FC<ActionCardProps> = ({
  id,
  title,
  description,
  category,
  icon,
  enabled,
  onEnabledChange,
  onDelete,
  dragHandleProps,
  reorder,
  trailing,
  selected,
  defaultExpanded = true,
  expanded,
  onExpandedChange,
  onOpenSheet,
  summary,
  actions,
  badges,
  children,
  className,
  errors,
}) => {
  const [internalExpanded, setInternalExpanded] =
    React.useState(defaultExpanded);
  const [menuOpen, setMenuOpen] = React.useState(false);
  // Sheet mode: the header opens a side sheet instead of expanding inline,
  // so the card stays a compact summary row at all times.
  const sheetMode = onOpenSheet !== undefined;
  const isExpanded = sheetMode ? false : (expanded ?? internalExpanded);
  const handleHeaderClick = () => {
    if (sheetMode) {
      onOpenSheet();
      return;
    }
    const next = !isExpanded;
    if (expanded === undefined) setInternalExpanded(next);
    onExpandedChange?.(next);
  };
  const hasErrors = errors !== undefined && errors.length > 0;
  // On a phone the name comes first: moving and deleting go into the menu and
  // the status drops under the name, so a row is the name and one button.
  const roomy = useMediaQuery({ query: "(min-width: 640px)" });
  const menuItems: ActionCardMenuItem[] = roomy
    ? (actions ?? [])
    : [
        ...(reorder?.onMoveUp ? [{ label: "Move up", icon: "ArrowUp" as const, onClick: reorder.onMoveUp }] : []),
        ...(reorder?.onMoveDown ? [{ label: "Move down", icon: "ArrowDown" as const, onClick: reorder.onMoveDown }] : []),
        ...(actions ?? []),
        ...(onDelete
          ? [{ label: "Delete", icon: "Trash" as const, variant: "destructive" as const, onClick: onDelete }]
          : []),
      ];
  // ONE value for the toggle's state AND its label: an action with no
  // `enabled` flag is on, so the toggle shows on and offers "Disable".
  const isEnabled = enabled ?? true;

  return (
    <Card
      data-action-id={id}
      data-has-errors={hasErrors ? "true" : undefined}
      className={cn(
        "transition-opacity",
        enabled === false && "opacity-60",
        hasErrors && "border-destructive/60 ring-1 ring-destructive/30",
        className,
      )}
    >
      <CardHeader className="flex flex-row flex-wrap items-center gap-2 p-3 space-y-0">
        {dragHandleProps && (
          <button
            type="button"
            className={cn(
              "inline-flex cursor-grab touch-none items-center justify-center rounded-sm text-muted-foreground hover:text-foreground",
              focusRing,
              touchTarget,
            )}
            aria-label={`Drag ${title} to reorder`}
            data-step-drag-handle=""
            {...dragHandleProps}
          >
            <GripVertical className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          onClick={handleHeaderClick}
          className={cn("flex min-w-0 flex-1 items-center gap-2 rounded-sm text-left sm:basis-40", focusRing, touchTargetHeight)}
          aria-expanded={sheetMode ? selected : isExpanded}
          aria-controls={sheetMode ? undefined : `${id}-body`}
        >
          {sheetMode ? (
            <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" />
          ) : isExpanded ? (
            <ChevronDown className="w-4 h-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" />
          )}
          {hasErrors ? (
            <AlertTriangle
              className="w-4 h-4 shrink-0 text-destructive"
              aria-label="Needs attention"
              role="img"
            />
          ) : (
            icon && <DynamicIcon name={icon} className="w-4 h-4 shrink-0" />
          )}
          <div className="flex-1 min-w-0">
            {/* Wraps: on a phone the badges drop under the title instead of
                squeezing it to "Update sy...". */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="min-w-0 max-w-full text-sm font-semibold truncate">
                {title}
              </span>
              {category && category !== title && (
                <Badge variant="outline" className="shrink-0 text-xs">
                  {category}
                </Badge>
              )}
              {badges?.map((badge) => (
                <Badge
                  key={badge.label}
                  variant={badge.variant ?? "outline"}
                  className={cn("shrink-0 text-xs", badge.className)}
                >
                  {badge.label}
                </Badge>
              ))}
            </div>
            {(summary ?? description) && (
              <p className="line-clamp-2 text-xs text-muted-foreground sm:line-clamp-1">
                {summary ?? description}
              </p>
            )}
            {hasErrors && (
              <ul className="mt-0.5 space-y-0.5">
                {errors!.map((error, index) => (
                  <li
                    key={index}
                    className="text-xs text-destructive"
                  >
                    {error}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </button>
        {!roomy && trailing !== undefined && trailing !== null && (
          <div className="order-last basis-full pl-6 empty:hidden">{trailing}</div>
        )}
        <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2 empty:hidden">
          {roomy && trailing}
          <div className="flex max-w-full flex-wrap items-center justify-end gap-2 empty:hidden">
            {roomy && reorder && (
              <div className="flex shrink-0 items-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-foreground"
                  aria-label={`Move ${reorder.label ?? title} up`}
                  data-step-move="up"
                  disabled={!reorder.onMoveUp}
                  onClick={reorder.onMoveUp}
                >
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-foreground"
                  aria-label={`Move ${reorder.label ?? title} down`}
                  data-step-move="down"
                  disabled={!reorder.onMoveDown}
                  onClick={reorder.onMoveDown}
                >
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden />
                </Button>
              </div>
            )}
            {onEnabledChange && (
              <Toggle
                checked={isEnabled}
                onCheckedChange={onEnabledChange}
                ariaLabel={`${title}: on or off`}
              />
            )}
            {menuItems.length > 0 && (
              <Popover open={menuOpen} onOpenChange={setMenuOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="w-8 h-8 text-muted-foreground hover:text-foreground shrink-0"
                    aria-label="More actions"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-48 p-1">
                  <MenuList ariaLabel={`Actions for ${title}`} onClose={() => setMenuOpen(false)}>
                    {menuItems.map((item) => (
                      <DropdownMenuItem
                        key={item.label}
                        onClick={item.onClick}
                        icon={
                          item.icon ? (
                            <DynamicIcon name={item.icon} className="w-4 h-4" />
                          ) : undefined
                        }
                        className={
                          item.variant === "destructive"
                            ? "text-destructive hover:text-destructive"
                            : undefined
                        }
                      >
                        {item.label}
                      </DropdownMenuItem>
                    ))}
                  </MenuList>
                </PopoverContent>
              </Popover>
            )}
            {roomy && onDelete && (
              <DeleteIconButton label="Delete action" onClick={onDelete} />
            )}
          </div>
        </div>
      </CardHeader>
      {isExpanded && children && (
        <CardContent id={`${id}-body`} className="p-3 border-t border-border">
          {children}
        </CardContent>
      )}
    </Card>
  );
};
