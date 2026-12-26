import * as React from "react";
import { Link } from "react-router";
import { cn } from "../utils";
import { MoreVertical } from "lucide-react";
import { ACTION_LOOK, type ActionKind } from "./ActionIcon";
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

/**
 * How an action looks. For an action many lists have, name its `kind`: the kit
 * brings the icon, the word and the color, so "Edit" is the same pencil
 * everywhere. Only an action of your own brings its `label` and `icon`.
 */
export type RowActionLook =
  | { kind: ActionKind; label?: never; icon?: never; tone?: never }
  | {
      kind?: never;
      /**
       * The bare verb ("Pause", "Copy address"). The row's name is added for
       * screen readers, so do not write it here.
       */
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      /**
       * Tints the icon, never fills the button: `danger` is red (deny),
       * `success` is green (approve).
       */
      tone?: Extract<Tone, "neutral" | "danger" | "success">;
    };

function lookOf(look: RowActionLook) {
  if (look.kind !== undefined) return ACTION_LOOK[look.kind];
  return { label: look.label, icon: look.icon, tone: look.tone ?? "neutral" };
}

export type RowActionProps = RowActionLook & {
  /** What the action is about ("Checkout API", "rule"), for its accessible name. */
  name: string;
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  /** Tooltip instead of the label, such as the reason it is off. */
  title?: string;
  /**
   * Optional small count next to the icon ("3 assigned"). The button then grows
   * from the fixed square to fit it.
   */
  badge?: React.ReactNode;
};

/**
 * RowAction - the single, canonical style for a table row action: a subtle,
 * compact ghost icon button. `tone="danger"` only tints it; it is never a
 * loud filled button. Use inside {@link RowActions}.
 */
export const RowAction = React.forwardRef<HTMLButtonElement, RowActionProps>(
  ({ name, onClick, disabled, title, badge, ...look }, ref) => {
    const { icon: Icon, label, tone } = lookOf(look);
    return (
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
        aria-label={`${label} ${name}`}
        title={title ?? label}
        onClick={onClick}
      >
        <Icon className="h-3.5 w-3.5" />
        {badge != null && (
          <span className="flex h-4 min-w-4 items-center justify-center rounded bg-muted px-1 text-xs font-semibold text-muted-foreground">
            {badge}
          </span>
        )}
      </Button>
    );
  },
);
RowAction.displayName = "RowAction";

export type RowActionMenuItem = RowActionLook & {
  onClick: () => void;
  /** Set it to turn the action off; the reader sees this reason under it. */
  disabledReason?: string;
};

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
          {items.map(({ onClick, disabledReason, ...look }) => {
            const { label: verb, icon: Icon, tone } = lookOf(look);
            return (
              <DropdownMenuItem
                key={verb}
                onClick={onClick}
                icon={<Icon className="h-4 w-4" />}
                tone={tone === "danger" ? "danger" : "neutral"}
                disabled={disabledReason !== undefined}
                description={disabledReason}
              >
                {verb}
              </DropdownMenuItem>
            );
          })}
        </MenuList>
      </PopoverContent>
    </Popover>
  );
}

/** An action that does something here. */
export type RowActionCommand = RowActionMenuItem & { to?: never };

/** An action that opens another page. */
export type RowActionLink = RowActionLook & {
  to: string;
  onClick?: never;
  /** Set it to turn the action off; the reader sees this reason. */
  disabledReason?: string;
};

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
  const { disabledReason } = action;
  const { icon: Icon, label, tone } = lookOf(action);
  const accessibleName = `${label} ${name}`;
  const disabled = disabledReason !== undefined;
  if (!labeled && action.to === undefined) {
    return (
      <RowAction
        icon={Icon}
        label={label}
        name={name}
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
        // On its own line below the buttons: beside them it is a few words wide.
        <span className="order-last min-w-0 basis-full text-xs text-muted-foreground">
          {disabledReason}
        </span>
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
    // In a table the cell takes the width of its buttons: a control with two
    // of them ("Acknowledge", "Resolve") would otherwise break into two lines
    // beside an empty column. On a card they may wrap.
    <RowActions className={labeled ? "flex-wrap justify-start gap-2" : "ml-auto w-max"}>
      {labeled && set.primary && <PrimaryRowAction action={set.primary} name={name} labeled />}
      {set.controls}
      {!labeled && set.primary && (
        <PrimaryRowAction action={set.primary} name={name} labeled={false} />
      )}
      {more.length > 0 && (
        <span className={labeled ? "ml-auto" : undefined}>
          <RowActionMenu
            label={`More actions for ${name}`}
            items={more}
          />
        </span>
      )}
    </RowActions>
  );
}
