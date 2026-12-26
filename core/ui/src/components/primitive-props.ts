import type * as React from "react";

/**
 * The props of the components that wrap a headless UI library (Dialog, Sheet,
 * Popover, Select, Accordion). They are Checkstack's own types on purpose: the
 * library behind them is an implementation detail, so a new major of it, or a
 * move to another one, never breaks a plugin
 * (`scripts/third-party-types.test.ts`).
 */

/** An icon component, e.g. any icon of `lucide-react`. */
export type IconComponent = React.ComponentType<{
  className?: string;
  size?: number | string;
  strokeWidth?: number | string;
  style?: React.CSSProperties;
  role?: string;
  "aria-hidden"?: boolean | "true" | "false";
  "aria-label"?: string;
}>;

/** Render the only child instead of the default element, with these props. */
interface AsChildProps {
  asChild?: boolean;
}

/** A button that opens, closes or toggles something. */
export interface PrimitiveButtonProps
  extends React.ComponentPropsWithoutRef<"button">, AsChildProps {}

/** A plain box of a wrapped component. */
export interface PrimitiveBoxProps
  extends React.ComponentPropsWithoutRef<"div">, AsChildProps {}

/** State of a layer that opens and closes. Leave `open` out to let it keep its own state. */
interface OpenStateProps {
  children?: React.ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export interface DialogProps extends OpenStateProps {
  /** Whether the page behind is inert. Default true. */
  modal?: boolean;
}

export interface DialogPortalProps {
  children?: React.ReactNode;
  /** Where to render; default `document.body`. */
  container?: Element | DocumentFragment | null;
  /** Keep it mounted while closed, for an own exit animation. */
  forceMount?: true;
}

export interface DialogTitleProps
  extends React.ComponentPropsWithoutRef<"h2">, AsChildProps {}

export interface DialogDescriptionProps
  extends React.ComponentPropsWithoutRef<"p">, AsChildProps {}

/** A press outside a layer; `detail.originalEvent` is the event of the page. */
export type OutsidePointerEvent = CustomEvent<{ originalEvent: PointerEvent }>;
/** The focus moved outside a layer. */
export type OutsideFocusEvent = CustomEvent<{ originalEvent: FocusEvent }>;

/** What the content of every floating layer takes. Call `preventDefault` to keep it as it is. */
export interface LayerContentProps extends PrimitiveBoxProps {
  forceMount?: true;
  /** The layer opened and is about to take the focus. */
  onOpenAutoFocus?: (event: Event) => void;
  /** The layer closed and is about to give the focus back. */
  onCloseAutoFocus?: (event: Event) => void;
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  onPointerDownOutside?: (event: OutsidePointerEvent) => void;
  onFocusOutside?: (event: OutsideFocusEvent) => void;
  onInteractOutside?: (event: OutsidePointerEvent | OutsideFocusEvent) => void;
}

/** Where a floating layer sits relative to what opened it. */
export interface LayerPositionProps {
  side?: "top" | "right" | "bottom" | "left";
  /** Distance from the trigger, in px. */
  sideOffset?: number;
  align?: "start" | "center" | "end";
  alignOffset?: number;
  /** Flip and shift to stay on the screen. Default true. */
  avoidCollisions?: boolean;
  /** Distance to keep from the edges of the screen, in px. */
  collisionPadding?:
    | number
    | Partial<Record<"top" | "right" | "bottom" | "left", number>>;
}

export interface PopoverProps extends OpenStateProps {
  /** Whether the page behind is inert. Default false. */
  modal?: boolean;
}

export interface PopoverAnchorProps extends PrimitiveBoxProps {
  /** Position against this element instead of the rendered one. */
  virtualRef?: React.RefObject<{ getBoundingClientRect: () => DOMRect } | null>;
}

export interface SelectProps<TValue extends string = string> extends OpenStateProps {
  /** The chosen item's value. `null` = nothing selected, so the placeholder shows. */
  value?: TValue | null;
  defaultValue?: TValue;
  onValueChange?: (value: TValue) => void;
  dir?: "ltr" | "rtl";
  name?: string;
  autoComplete?: string;
  disabled?: boolean;
  required?: boolean;
  form?: string;
}

export interface SelectValueProps
  extends Omit<React.ComponentPropsWithoutRef<"span">, "placeholder">, AsChildProps {
  /** Shown while nothing is selected. */
  placeholder?: React.ReactNode;
}

export interface SelectContentProps
  extends PrimitiveBoxProps,
    LayerPositionProps,
    Pick<
      LayerContentProps,
      "onCloseAutoFocus" | "onEscapeKeyDown" | "onPointerDownOutside"
    > {
  /** `popper` (default) opens below the trigger, `item-aligned` over it. */
  position?: "item-aligned" | "popper";
}

export interface SelectItemProps extends PrimitiveBoxProps {
  value: string;
  disabled?: boolean;
  /** The text typed to jump to the item; default: its text content. */
  textValue?: string;
}

interface AccordionBaseProps
  extends Omit<PrimitiveBoxProps, "defaultValue" | "dir" | "onChange"> {
  disabled?: boolean;
  dir?: "ltr" | "rtl";
  orientation?: "horizontal" | "vertical";
}

/**
 * How many items are open: always one (`single`, the default), one or none
 * (`optional`, `null` while all are closed), or any number (`multiple`).
 */
export type AccordionProps<TValue extends string = string> =
  | (AccordionBaseProps & {
      mode?: "single";
      value?: TValue | null;
      defaultValue?: TValue;
      onValueChange?: (value: TValue) => void;
    })
  | (AccordionBaseProps & {
      mode: "optional";
      value?: TValue | null;
      defaultValue?: TValue;
      onValueChange?: (value: TValue | null) => void;
    })
  | (AccordionBaseProps & {
      mode: "multiple";
      value?: TValue[];
      defaultValue?: TValue[];
      onValueChange?: (value: TValue[]) => void;
    });

export interface AccordionItemProps extends PrimitiveBoxProps {
  value: string;
  disabled?: boolean;
}

export interface AccordionContentProps extends PrimitiveBoxProps {
  forceMount?: true;
}
