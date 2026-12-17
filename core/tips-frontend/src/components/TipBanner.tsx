import React, { useEffect, useLayoutEffect, useRef } from "react";
import { Button, cn } from "@checkstack/ui";
import type { PluginMetadata } from "@checkstack/common";
import { Lightbulb, X } from "lucide-react";
import { TipsApi, qualifyTipId } from "@checkstack/tips-common";
import { useTipState } from "../hooks/useTipState";
import { readTipHeightHint, writeTipHeightHint } from "../hooks/tipHeightHints";
import { TipGateResolver, type TipGate } from "./TipGateResolver";

export interface TipBannerProps {
  /**
   * The calling plugin's metadata. The plugin's `pluginId` is automatically
   * prepended to `id` to produce the fully-qualified tip identifier —
   * plugins never write the namespace themselves.
   */
  plugin: Pick<PluginMetadata, "pluginId">;
  /** Local tip identifier — the part *after* the plugin's namespace. */
  id: string;
  title: string;
  description?: React.ReactNode;
  action?: {
    label: string;
    onClick: () => void;
  };
  /**
   * Optional hint content rendered immediately to the right of the action
   * button on the same row — useful for short notes that relate to the
   * primary CTA (e.g. "Look for the lightbulb icons elsewhere in the UI").
   * Wraps below the button on narrow viewports.
   */
  actionHint?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
  /**
   * Who the banner is for. REQUIRED when the banner has an `action` (enforced
   * by the tip-gate audit test) and whenever the text suggests something the
   * reader may not be allowed to do. When the verdict is false the banner is
   * hidden, or shows `readOnly` text when given. See {@link TipGate}.
   */
  gate?: TipGate;
  /**
   * What a reader without the gate's access sees instead: no action, wording
   * for someone who can look but not change. Omit to hide the banner from them.
   */
  readOnly?: {
    title?: string;
    description?: React.ReactNode;
    actionHint?: React.ReactNode;
  };
}

/** A typical banner's height (px), reserved on a first visit before any hint. */
const TIP_BANNER_ESTIMATED_HEIGHT = 98;

/**
 * Holds the space the banner took last time while its answers (access, the
 * dismissed list) load, so it landing moves nothing below it. A banner that
 * was hidden last time reserves nothing.
 */
const ReservedSpace: React.FC<{ tipId: string; estimate?: number }> = ({
  tipId,
  estimate,
}) => {
  const remembered = readTipHeightHint({ tipId });
  // A first visit on this device has no hint: a reader who may see the banner
  // (the caller only passes `estimate` then) most likely will, so reserve a
  // typical banner's height rather than push the page down when it lands.
  const height = remembered ?? estimate;
  if (!height) return <></>;
  return <div aria-hidden="true" style={{ height }} />;
};

/** Remembers that the banner takes no space (dismissed, or not for this reader). */
const RecordHidden: React.FC<{ tipId: string }> = ({ tipId }) => {
  useEffect(() => {
    writeTipHeightHint({ tipId, height: 0 });
  }, [tipId]);
  return <></>;
};

/**
 * Inline, dismissable callout for use at the top of a page or alongside
 * an empty state. Disappears entirely once dismissed (no anchor remains),
 * which makes it appropriate for "first-time on this page" coaching where
 * there's no ongoing UI element to attach to.
 */
const TipBannerBody: React.FC<Omit<TipBannerProps, "gate" | "readOnly">> = ({
  plugin,
  id,
  title,
  description,
  action,
  actionHint,
  icon,
  className,
}) => {
  const { isDismissed, isLoading, dismiss, tipId } = useTipState({ plugin, id });
  const rootRef = useRef<HTMLDivElement>(null);
  const shown = !isDismissed && !isLoading;
  useLayoutEffect(() => {
    const element = rootRef.current;
    if (!shown || !element) return;
    writeTipHeightHint({
      tipId,
      height: element.getBoundingClientRect().height,
    });
  }, [shown, tipId]);

  if (isLoading) {
    return (
      <ReservedSpace tipId={tipId} estimate={TIP_BANNER_ESTIMATED_HEIGHT} />
    );
  }
  if (isDismissed) return <RecordHidden tipId={tipId} />;

  return (
    <div
      ref={rootRef}
      className={cn(
        // Porcelain: a flat opaque card. A tip is not a health state, so it
        // carries no status hue or accent stripe, just the neutral lightbulb.
        "relative overflow-hidden rounded-lg border border-border bg-card p-[var(--d-pad)] @container",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <span className="hidden size-9 shrink-0 items-center justify-center rounded-md border border-border bg-surface-inset text-muted-foreground @xs:inline-flex">
          {icon ?? <Lightbulb className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">{title}</p>
          {description && (
            <div className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {description}
            </div>
          )}
          {(action || actionHint) && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border/60 pt-3">
              {action ? (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    action.onClick();
                    dismiss();
                  }}
                >
                  {action.label}
                </Button>
              ) : (
                <span />
              )}
              {actionHint && (
                <div className="text-xs text-muted-foreground @md:ml-auto @md:text-right">
                  {actionHint}
                </div>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss tip"
          className="text-muted-foreground hover:text-foreground transition-colors"
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
};

/**
 * The public banner: applies the optional `gate` (see {@link TipGate}) and then
 * renders the banner. Without a verdict yet, or when the reader may not do what
 * the banner suggests, nothing is rendered (unless `readOnly` text is given).
 */
/** The procedures a {@link TipBanner} (and a `Tip`) reads, for a filler's `optionalReads`. */
export const tipReads = [TipsApi.contract.listDismissed] as const;

export const TipBanner: React.FC<TipBannerProps> = ({
  gate,
  readOnly,
  ...rest
}) => (
  <TipGateResolver gate={gate}>
    {({ allowed, loading }) => {
      const tipId = qualifyTipId(rest.plugin, rest.id);
      if (loading) return <ReservedSpace tipId={tipId} />;
      if (allowed) return <TipBannerBody {...rest} />;
      if (readOnly) {
        return (
          <TipBannerBody
            {...rest}
            title={readOnly.title ?? rest.title}
            description={readOnly.description ?? rest.description}
            actionHint={readOnly.actionHint ?? rest.actionHint}
            action={undefined}
          />
        );
      }
      return <RecordHidden tipId={tipId} />;
    }}
  </TipGateResolver>
);
