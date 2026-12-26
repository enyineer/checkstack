import React, { useEffect, useState } from "react";
import {
  PerformanceProvider,
  REDUCE_MOTION_STORAGE_KEY,
} from "../../src/components/PerformanceProvider";

/**
 * Renders its children with `usePerformance().isLowPower === true`, so a story
 * can show a chart's reduced-motion fallback (no entry animations, no
 * transitions). It seeds the same localStorage preference the real "Reduce
 * motion" setting uses, then mounts a nested provider, and restores the
 * previous value on unmount so other stories are unaffected.
 */
export const LowPowerScope: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [previous] = useState(() => {
    const stored = globalThis.localStorage?.getItem(REDUCE_MOTION_STORAGE_KEY);
    globalThis.localStorage?.setItem(REDUCE_MOTION_STORAGE_KEY, "true");
    return stored;
  });
  useEffect(
    () => () => {
      if (previous === null || previous === undefined) {
        globalThis.localStorage?.removeItem(REDUCE_MOTION_STORAGE_KEY);
      } else {
        globalThis.localStorage?.setItem(REDUCE_MOTION_STORAGE_KEY, previous);
      }
    },
    [previous],
  );
  return (
    <PerformanceProvider>
      <p className="mb-2 text-xs font-semibold text-muted-foreground">
        isLowPower = true (reduce motion)
      </p>
      {children}
    </PerformanceProvider>
  );
};
