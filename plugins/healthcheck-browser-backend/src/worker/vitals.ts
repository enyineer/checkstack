import type { Page } from "playwright-core";
import { withTimeout } from "./timeout";

/**
 * Core Web Vitals, measured with the browser's own PerformanceObservers.
 * The init script runs in every document before its own scripts, so LCP and
 * layout shifts are buffered from the start.
 */
export const VITALS_INIT_SCRIPT = `(() => {
  if (window.__csVitals) return;
  const vitals = { lcp: undefined, cls: 0 };
  window.__csVitals = vitals;
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) vitals.lcp = entry.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) vitals.cls += entry.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  } catch {}
})();`;

export interface VitalsReading {
  lcpMs?: number;
  cls?: number;
  ttfbMs?: number;
}

/** Read the vitals of the page's current document; empty when it has none. */
export async function readVitals({ page }: { page: Page }): Promise<VitalsReading> {
  const raw = await withTimeout({
    ms: 2500,
    fallback: undefined,
    run: () =>
      page.evaluate(() => {
      const holder = (
        globalThis as unknown as { __csVitals?: { lcp?: number; cls?: number } }
      ).__csVitals;
      const navigation = performance.getEntriesByType("navigation")[0] as
        | PerformanceNavigationTiming
        | undefined;
      return {
        lcp: holder?.lcp,
        cls: holder?.cls,
        ttfb:
          navigation !== undefined && navigation.responseStart > 0
            ? navigation.responseStart
            : undefined,
      };
    }),
  });
  if (raw === undefined) return {};
  {
    const reading: VitalsReading = {};
    if (typeof raw.lcp === "number") reading.lcpMs = Math.round(raw.lcp);
    if (typeof raw.cls === "number") reading.cls = Math.round(raw.cls * 1000) / 1000;
    if (typeof raw.ttfb === "number") reading.ttfbMs = Math.round(raw.ttfb);
    return reading;
  }
}
