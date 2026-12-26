import React, { useEffect, useState } from "react";
import { AppMark, ThemeProvider, cn, useNow, formatClockTime } from "@checkstack/ui";
import { useWallZoomStyle } from "@checkstack/frontend-api";
import { FreshnessMarker } from "./FreshnessMarker";

/** Cursor hides after this long without pointer movement. */
export const KIOSK_CURSOR_IDLE_MS = 3000;

function useIdleCursor({ idleMs }: { idleMs: number }): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let handle: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      setIdle(false);
      if (handle !== undefined) clearTimeout(handle);
      handle = setTimeout(() => setIdle(true), idleMs);
    };
    arm();
    globalThis.addEventListener("pointermove", arm);
    globalThis.addEventListener("pointerdown", arm);
    return () => {
      if (handle !== undefined) clearTimeout(handle);
      globalThis.removeEventListener("pointermove", arm);
      globalThis.removeEventListener("pointerdown", arm);
    };
  }, [idleMs]);
  return idle;
}

function KioskClock(): React.ReactElement {
  const now = useNow({ intervalMs: 5000 });
  return (
    <time
      dateTime={now.toISOString()}
      className="numeric text-lg font-bold text-foreground"
    >
      {formatClockTime({ value: now })}
    </time>
  );
}

/**
 * Wall (kiosk) mode: the page without sidebar, top bar or breadcrumbs, in a
 * forced dark theme that is not persisted. The strip owns the ONE clock and the
 * ONE freshness line of the screen, so a page never brings its own. Everything
 * grows with the width of the screen (see `useWallZoomStyle`), because a TV is
 * read from across a room. Esc leaves kiosk mode; the cursor hides after 3s of
 * no movement.
 */
export function KioskLayout({
  onExit,
  children,
}: {
  onExit: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  const idle = useIdleCursor({ idleMs: KIOSK_CURSOR_IDLE_MS });
  const zoomStyle = useWallZoomStyle();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onExit();
    };
    globalThis.addEventListener("keydown", onKeyDown);
    return () => globalThis.removeEventListener("keydown", onKeyDown);
  }, [onExit]);

  return (
    <ThemeProvider forcedTheme="dark">
      <div
        className={cn(
          "flex h-dvh flex-col overflow-hidden bg-background pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] font-sans text-foreground",
          idle && "cursor-none",
        )}
        data-kiosk
      >
        <div
          style={zoomStyle}
          className="flex h-11 shrink-0 items-center justify-between border-b border-border bg-surface px-4"
        >
          <div className="flex items-center gap-2">
            <AppMark size={20} title="Checkstack" />
            <span className="text-sm font-bold">Checkstack</span>
          </div>
          <div className="flex items-center gap-4">
            {/* Nobody can press a button on a wall. */}
            <FreshnessMarker readOnly />
            <KioskClock />
          </div>
        </div>
        {/* Kiosk is a wall display: it keeps a fixed-height frame with an inner
            scroller at every width (never document-scrolled). `data-shell-scroll`
            makes the shell-scroll helper resolve to this element. */}
        <main
          data-shell-scroll=""
          className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4 md:p-6"
        >
          <div style={zoomStyle} className="flex shrink-0 grow flex-col">
            {children}
          </div>
          {/* End-of-page spacer: a `shrink-0` item trails overflowing content
              (bottom padding on a bounded flex scroller does not). */}
          <div
            aria-hidden
            data-testid="shell-end-spacer"
            className="h-[env(safe-area-inset-bottom)] shrink-0"
          />
        </main>
      </div>
    </ThemeProvider>
  );
}
