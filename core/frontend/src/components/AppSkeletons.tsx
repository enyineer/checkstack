import React, { useState } from "react";
import { Skeleton, StillLoading, usePerformance } from "@checkstack/ui";
import {
  BOOT_SHELL_ROOT_ATTRS,
  BOOT_SPLASH_ID,
  bootShellInnerHtml,
  bootShellPhase,
} from "../boot/boot-shell";

/**
 * Content-area placeholder shown while a route page chunk loads (and during
 * access checks). It mirrors a typical page's header + body so the app shell
 * stays put and only the content region streams in - no full-page spinner and
 * no layout jump when the real page resolves.
 */
export function PageSkeleton() {
  return (
    <div
      className="page-skeleton flex flex-col gap-6 p-1"
      role="status"
      aria-busy="true"
      aria-label="Loading"
    >
      <div className="space-y-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton variant="text" className="w-72 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton variant="card" />
        <Skeleton variant="card" />
        <Skeleton variant="card" />
      </div>
      <Skeleton variant="chart" />
      <StillLoading />
    </div>
  );
}

/**
 * Anchor (document-timeline ms) of the static splash's animations, resolved
 * once: React phases then continue the splash's clock, and any later remount
 * (Suspense fallback -> config loading -> access gate) stays on the same phase.
 */
let bootAnchor: number | undefined;

function resolveBootAnchor({ now }: { now: number }): number {
  if (bootAnchor !== undefined) return bootAnchor;
  const splash = globalThis.document?.getElementById(BOOT_SPLASH_ID);
  const running =
    typeof splash?.getAnimations === "function"
      ? splash
          .getAnimations({ subtree: true })
          .find((animation) => typeof animation.currentTime === "number")
      : undefined;
  bootAnchor =
    running && typeof running.currentTime === "number"
      ? now - running.currentTime
      : 0;
  return bootAnchor;
}

/** Test seam: forget the resolved anchor. */
export function resetBootAnchor(): void {
  bootAnchor = undefined;
}

/**
 * Full-screen shell placeholder for the window before the app shell can
 * mount (providers, runtime config, the auth plugin). It is phase 2 of the
 * boot loader: the SAME markup and stylesheet as the static `#boot-splash` in
 * index.html (both from `src/boot/boot-shell.ts`), so the handoff is invisible.
 * Its animations start part-way through their cycle so they continue where the
 * CSS-only splash was; low-power / reduced motion renders it static.
 */
export function ShellSkeleton() {
  const { isLowPower } = usePerformance();
  const [phase] = useState(() =>
    bootShellPhase({
      now: globalThis.performance.now(),
      anchor: resolveBootAnchor({ now: globalThis.performance.now() }),
    }),
  );
  return (
    <div
      {...BOOT_SHELL_ROOT_ATTRS}
      data-motion={isLowPower ? "off" : undefined}
      style={
        {
          "--boot-delay-draw": phase.draw,
          "--boot-delay-pulse": phase.pulse,
        } as React.CSSProperties
      }
      dangerouslySetInnerHTML={{ __html: bootShellInnerHtml() }}
    />
  );
}
