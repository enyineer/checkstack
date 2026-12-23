import * as React from "react";
import { Link } from "react-router";
import { cn } from "../utils";
import { MoreVertical } from "lucide-react";
import { Button } from "./Button";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
import type { Tone } from "./tone";
import { DropdownMenuItem, MenuList } from "./Menu";

/**
 * RowActions - the container for a table row's action cluster. Renders its
 * actions right-aligned with consistent spacing. Pair with {@link RowAction}
 * so every data table's actions look identical.
 */
export function RowActions({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}): React.ReactElement {
  return (
    <div className={cn("flex items-center justify-end gap-1", className)}>
      {children}
    </div>
  );
}

export interface RowActionProps {
  /**
   * The action's icon component (e.g. a lucide `Trash`). Rendered at a fixed
   * size so actions never differ in size between tables.
   */
  icon: React.ComponentType<{ className?: string }>;
  /** Accessible name for the button; also the default tooltip. */
  label: string;
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  /** Tooltip override (e.g. a "Managed by GitOps" lock reason). Defaults to `label`. */
  title?: string;
  /**
   * Tints the icon while keeping the same quiet ghost-button shape - `RowAction`
   * is deliberately never a solid filled button, so a delete or a confirm reads
   * the same weight as an edit across every table. `danger` is red (delete,
   * remove); `success` is green (resolve, complete, approve).
   */
  tone?: Extract<Tone, "neutral" | "danger" | "success">;
  /**
   * Optional small count/indicator shown next to the icon (e.g. a "3 assigned"
   * badge). When set the button grows from the fixed square to fit the badge;
   * omit for the normal icon-only action.
   */
  badge?: React.ReactNode;
}

/**
 * RowAction - the single, canonical style for a table row action: a subtle,
 * compact ghost icon button. `tone="danger"` only tints it; it is never a
 * loud filled button. Use inside {@link RowActions}.
 */
export const RowAction = React.forwardRef<HTMLButtonElement, RowActionProps>(
  ({ icon: Icon, label, onClick, disabled, title, tone = "neutral", badge }, ref) => (
    <Button
      ref={ref}
      type="button"
      variant="ghost"
      size="sm"
      className={cn(
        // 40px touch target on a phone, the compact 28px square from sm up.
        "h-10 p-0 sm:h-7",
        badge == null ? "w-10 sm:w-7" : "w-auto min-w-10 gap-0.5 px-1.5 sm:min-w-7",
        tone === "danger" &&
          "text-destructive hover:bg-destructive/10 hover:text-destructive/90",
        tone === "success" &&
          "text-success hover:bg-success/10 hover:text-success/90",
      )}
      disabled={disabled}
      aria-label={label}
      title={title ?? label}
      onClick={onClick}
    >
      <Icon className="h-3.5 w-3.5" />
      {badge != null && (
        <span className="flex h-4 min-w-4 items-center justify-center rounded bg-muted px-1 text-[10px] font-semibold text-muted-foreground">
          {badge}
        </span>
      )}
    </Button>
  ),
);
RowAction.displayName = "RowAction";

export interface RowActionMenuItem {
  /** The visible, spelled-out label ("Pause"). */
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  /** `danger` tints the item red (Delete). */
  tone?: Extract<Tone, "neutral" | "danger">;
  disabled?: boolean;
  /** Why it is disabled, shown under the label ("Managed in Git"). */
  disabledReason?: string;
}

/**
 * RowActionMenu - the "..." overflow menu for a row's secondary actions. Keep
 * at most ONE {@link RowAction} icon visible per row (the primary one) and put
 * the rest here with spelled-out labels: four unlabeled icons per row were
 * unreadable and about 20px tap targets on a phone.
 */
export function RowActionMenu({
  items,
  label = "More actions",
}: {
  items: ReadonlyArray<RowActionMenuItem>;
  /** Accessible name of the trigger. */
  label?: string;
}): React.ReactElement {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-10 w-10 p-0 sm:h-7 sm:w-7"
          aria-label={label}
          title={label}
        >
          <MoreVertical className="h-3.5 w-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-52 p-1">
        <MenuList ariaLabel={label} onClose={() => setOpen(false)}>
          {items.map((item) => (
            <DropdownMenuItem
              key={item.label}
              onClick={item.onClick}
              icon={item.icon ? <item.icon className="h-4 w-4" /> : undefined}
              tone={item.tone}
              disabled={item.disabled}
              description={item.disabled ? item.disabledReason : undefined}
            >
              {item.label}
            </DropdownMenuItem>
          ))}
        </MenuList>
      </PopoverContent>
    </Popover>
  );
}

interface RowActionBase {
  /**
   * The bare verb ("Edit", "Resolve"). The row's name is added for screen
   * readers, so do not write it here.
   */
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: Extract<Tone, "neutral" | "danger" | "success">;
  /** Set it to turn the action off; the reader sees this reason. */
  disabledReason?: string;
}

/** An action that does something here. */
export interface RowActionCommand extends RowActionBase {
  onClick: () => void;
  to?: never;
}

/** An action that opens another page. */
export interface RowActionLink extends RowActionBase {
  to: string;
  onClick?: never;
}

/** Everything one row offers, as data: the table draws it in both layouts. */
export interface RowActionSet {
  /** The one thing people do most with a row. */
  primary?: RowActionCommand | RowActionLink;
  /** The rest, behind "...". The one that deletes goes last. */
  more?: readonly RowActionCommand[];
  /** A control with its own state, such as a Follow button. */
  controls?: React.ReactNode;
}

/** Whether a row has anything to offer. */
export function hasRowActions(set: RowActionSet | undefined): set is RowActionSet {
  return (
    set !== undefined &&
    (set.primary !== undefined ||
      (set.more?.length ?? 0) > 0 ||
      (set.controls !== undefined && set.controls !== null && set.controls !== false))
  );
}

const LABELED_TONE = {
  neutral: "secondary",
  success: "secondary",
  danger: "destructive",
} as const;

/** The primary action: an icon in a table row, a labeled button on a card. */
function PrimaryRowAction({
  action,
  name,
  labeled,
}: {
  action: RowActionCommand | RowActionLink;
  name: string;
  labeled: boolean;
}): React.ReactElement {
  const { icon: Icon, label, tone = "neutral", disabledReason } = action;
  const accessibleName = `${label} ${name}`;
  const disabled = disabledReason !== undefined;
  if (!labeled && action.to === undefined) {
    return (
      <RowAction
        icon={Icon}
        label={accessibleName}
        title={disabledReason ?? label}
        tone={tone}
        disabled={disabled}
        onClick={action.onClick}
      />
    );
  }
  const shared = {
    variant: labeled ? LABELED_TONE[tone] : "ghost",
    size: "sm",
    className: labeled ? undefined : "h-10 w-10 p-0 sm:h-7 sm:w-7",
    title: disabledReason ?? (labeled ? undefined : label),
  } as const;
  const content = (
    <>
      <Icon className="size-3.5" />
      {labeled && label}
    </>
  );
  if (action.to !== undefined && !disabled) {
    return (
      <Button {...shared} asChild aria-label={accessibleName}>
        <Link to={action.to}>{content}</Link>
      </Button>
    );
  }
  return (
    <>
      <Button
        {...shared}
        type="button"
        aria-label={accessibleName}
        disabled={disabled}
        onClick={action.onClick}
      >
        {content}
      </Button>
      {/* A finger has no tooltip, so a card says why in words. */}
      {labeled && disabled && (
        <span className="min-w-0 text-xs text-muted-foreground">{disabledReason}</span>
      )}
    </>
  );
}

/**
 * The actions of one row, drawn the same in every list: the primary action, the
 * row's own controls, and "..." at the far right.
 */
export function RowActionCluster({
  set,
  name,
  labeled = false,
}: {
  set: RowActionSet;
  /** The row's name, for the accessible names of its buttons. */
  name: string;
  /** Show the primary action with its label (on a card). */
  labeled?: boolean;
}): React.ReactElement {
  const more = set.more ?? [];
  return (
    <RowActions className={labeled ? "justify-start gap-2" : undefined}>
      {labeled && set.primary && <PrimaryRowAction action={set.primary} name={name} labeled />}
      {set.controls}
      {!labeled && set.primary && (
        <PrimaryRowAction action={set.primary} name={name} labeled={false} />
      )}
      {more.length > 0 && (
        <span className={labeled ? "ml-auto" : undefined}>
          <RowActionMenu
            label={`More actions for ${name}`}
            items={more.map(({ label, icon, tone, onClick, disabledReason }) => ({
              label,
              icon,
              onClick,
              tone: tone === "danger" ? tone : "neutral",
              disabled: disabledReason !== undefined,
              disabledReason,
            }))}
          />
        </span>
      )}
    </RowActions>
  );
}
