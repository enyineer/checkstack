import React, { useCallback, useContext, useEffect, useState } from "react";
import { createRegisteredContext } from "../utils/registered-context";
import {
  parseStoredReduceMotion,
  REDUCE_MOTION_STORAGE_KEY,
  REDUCED_MOTION_MEDIA_QUERY,
  resolveIsLowPower,
} from "./PerformanceProvider.logic";

export {
  REDUCE_MOTION_STORAGE_KEY,
  parseStoredReduceMotion,
  resolveIsLowPower,
} from "./PerformanceProvider.logic";

interface PerformanceContextValue {
  /**
   * Whether expensive visual effects (animations, blurs, transitions) must be
   * disabled. True when the user's "Reduce motion" preference is on OR the
   * operating system requests reduced motion (`prefers-reduced-motion`).
   */
  isLowPower: boolean;
  /** Whether the state has been initialized from storage. */
  isLoaded: boolean;
  /** The user's "Reduce motion" preference. */
  reduceMotion: boolean;
  /** Whether the OS-level `prefers-reduced-motion: reduce` query matches. */
  prefersReducedMotion: boolean;
  /** Set the user's "Reduce motion" preference (cached in localStorage). */
  setReduceMotion: (value: boolean) => void;
  /** @deprecated Use `reduceMotion`. */
  manualLowPower: boolean;
  /** @deprecated Use `setReduceMotion(!reduceMotion)`. */
  toggleManualLowPower: () => void;
  /** @deprecated Use `setReduceMotion`. */
  setManualLowPower: (value: boolean) => void;
}

// Registered (singleton) context: @checkstack/ui is bundled per consumer, but
// the host's provider and a plugin's usePerformance() must share one context.
const PerformanceContext = createRegisteredContext<PerformanceContextValue>(
  "checkstack.ui.performance",
  {
    isLowPower: false,
    isLoaded: false,
    reduceMotion: false,
    prefersReducedMotion: false,
    setReduceMotion: () => {},
    manualLowPower: false,
    toggleManualLowPower: () => {},
    setManualLowPower: () => {},
  },
);

/**
 * usePerformance - Hook to access the global motion / performance state.
 * Use `isLowPower` to conditionally disable heavy visual effects.
 */
export const usePerformance = () => useContext(PerformanceContext);

interface PerformanceProviderProps {
  children: React.ReactNode;
}

const readStoredReduceMotion = (): boolean =>
  parseStoredReduceMotion({
    value: globalThis.localStorage?.getItem(REDUCE_MOTION_STORAGE_KEY),
  }) ?? false;

const readPrefersReducedMotion = (): boolean =>
  globalThis.matchMedia?.(REDUCED_MOTION_MEDIA_QUERY).matches ?? false;

/**
 * PerformanceProvider - holds the "Reduce motion" preference and the OS-level
 * reduced-motion setting. The preference is read synchronously from its
 * localStorage cache so the first paint already honours it; for signed-in
 * users the theme plugin then applies the server-stored value via
 * `setReduceMotion`.
 */
export const PerformanceProvider: React.FC<PerformanceProviderProps> = ({
  children,
}) => {
  const [reduceMotion, setReduceMotionState] = useState<boolean>(
    readStoredReduceMotion,
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(
    readPrefersReducedMotion,
  );
  const [isLoaded, setIsLoaded] = useState<boolean>(false);

  useEffect(() => {
    const mediaQuery = globalThis.matchMedia?.(REDUCED_MOTION_MEDIA_QUERY);
    setIsLoaded(true);
    if (!mediaQuery) return;
    setPrefersReducedMotion(mediaQuery.matches);
    const listener = (e: MediaQueryListEvent) =>
      setPrefersReducedMotion(e.matches);
    mediaQuery.addEventListener("change", listener);
    return () => mediaQuery.removeEventListener("change", listener);
  }, []);

  const setReduceMotion = useCallback((value: boolean) => {
    globalThis.localStorage?.setItem(REDUCE_MOTION_STORAGE_KEY, String(value));
    setReduceMotionState(value);
  }, []);

  const toggleManualLowPower = useCallback(() => {
    setReduceMotionState((prev) => {
      const next = !prev;
      globalThis.localStorage?.setItem(REDUCE_MOTION_STORAGE_KEY, String(next));
      return next;
    });
  }, []);

  const value: PerformanceContextValue = {
    isLowPower: resolveIsLowPower({ reduceMotion, prefersReducedMotion }),
    isLoaded,
    reduceMotion,
    prefersReducedMotion,
    setReduceMotion,
    manualLowPower: reduceMotion,
    toggleManualLowPower,
    setManualLowPower: setReduceMotion,
  };

  return (
    <PerformanceContext.Provider value={value}>
      {children}
    </PerformanceContext.Provider>
  );
};
