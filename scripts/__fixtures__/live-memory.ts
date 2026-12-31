/**
 * Memory evidence for "this streams, it does not buffer".
 *
 * Resident memory (RSS) alone cannot tell the two apart: the runtime frees
 * garbage lazily, so a perfectly streaming 78 MB transfer can still peak near
 * 78 MB RSS. So the watcher forces a garbage collection before every sample
 * and records the LIVE bytes (JS heap + external memory). A buffering
 * implementation keeps the whole file reachable, so its live bytes grow with
 * the file; a streaming one stays near one chunk (or one S3 part).
 */
export interface LiveMemoryResult {
  /** Peak growth of live bytes (after a forced GC) over the start. */
  peakLiveGrowthBytes: number;
  /** Peak growth of resident memory over the start (informational). */
  peakRssGrowthBytes: number;
}

function liveBytes(): number {
  Bun.gc(true);
  const usage = process.memoryUsage();
  return usage.heapUsed + usage.external;
}

export function watchLiveMemory({
  intervalMs = 25,
}: { intervalMs?: number } = {}) {
  const baselineLive = liveBytes();
  const baselineRss = process.memoryUsage().rss;
  let peakLive = baselineLive;
  let peakRss = baselineRss;
  const sample = () => {
    peakLive = Math.max(peakLive, liveBytes());
    peakRss = Math.max(peakRss, process.memoryUsage().rss);
  };
  const timer = setInterval(sample, intervalMs);
  return {
    stop(): LiveMemoryResult {
      clearInterval(timer);
      sample();
      return {
        peakLiveGrowthBytes: peakLive - baselineLive,
        peakRssGrowthBytes: peakRss - baselineRss,
      };
    },
  };
}
