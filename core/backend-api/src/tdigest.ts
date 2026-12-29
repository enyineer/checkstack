import { TDigest } from "tdigest";

/**
 * Shared t-digest helpers for approximate percentile aggregation (p95 latency,
 * span-duration percentiles, ...). A t-digest is a small, MERGEABLE sketch: two
 * digests over disjoint samples combine into one whose percentiles approximate
 * the percentiles of the union, so per-bucket sketches can be folded up a
 * rollup hierarchy without keeping raw samples.
 *
 * These live in `backend-api` (not any one plugin) because both the healthcheck
 * hourly aggregates and the tracestream op-bucket p95 need them; the `tdigest`
 * npm dependency is owned here so consumers get it transitively.
 *
 * Storage format: a flat number array of `[mean1, n1, mean2, n2, ...]` centroid
 * pairs (compact, JSON-serializable). An empty digest serializes to `[]`.
 */

/** Serialized t-digest: flat `[mean1, n1, mean2, n2, ...]` centroid pairs. */
export type TDigestState = number[];

/** A t-digest in memory. Store it with {@link serializeTDigest}. */
export interface TDigestSketch {
  /** Add one sample. */
  push(value: number): void;
  /** The estimate for `q` (0..1); `undefined` while the digest is empty. */
  percentile(q: number): number | undefined;
  /** Its centroids, in ascending order of `mean`. */
  toArray(): { mean: number; n: number }[];
}

/**
 * The library estimates a percentile on the line between two centroid means.
 * Equal samples share ONE centroid, so with 59 runs of 1 ms and one of 2000 ms
 * that line spans the whole gap and p95 reads 1833 ms. This picks the centroid
 * that holds the sample of the wanted rank (nearest rank) and returns its mean:
 * exact for repeated values, and within one small centroid for spread-out ones.
 */
class NearestRankTDigest implements TDigestSketch {
  private readonly digest = new TDigest();

  push(value: number): void {
    this.digest.push(value);
  }

  pushCentroids(centroids: Array<{ mean: number; n: number }>): void {
    this.digest.push_centroid(centroids);
  }

  toArray(): { mean: number; n: number }[] {
    return this.digest.toArray();
  }

  percentile(q: number): number | undefined {
    const centroids = this.toArray();
    const total = centroids.reduce((sum, { n }) => sum + n, 0);
    // 0.07 * 100 is 7.000000000000001: that is rank 7, not 8.
    const rank = Math.ceil(q * total - 1e-9);
    let seen = 0;
    for (const { mean, n } of centroids) {
      seen += n;
      if (seen >= rank) return mean;
    }
    return centroids.at(-1)?.mean;
  }
}

/** A fresh, empty t-digest. */
export function createTDigest(): TDigestSketch {
  return new NearestRankTDigest();
}

/** Serialize a t-digest to the flat centroid-pair storage format. */
export function serializeTDigest(digest: TDigestSketch): TDigestState {
  const centroids = digest.toArray();
  const result: TDigestState = [];
  for (const c of centroids) {
    result.push(c.mean, c.n);
  }
  return result;
}

/** Reconstruct a t-digest from the flat centroid-pair storage format. */
export function deserializeTDigest(state: TDigestState): TDigestSketch {
  const digest = new NearestRankTDigest();
  if (state.length === 0) return digest;

  // Reconstruct centroids from pairs of [mean, n].
  const centroids: Array<{ mean: number; n: number }> = [];
  for (let i = 0; i < state.length; i += 2) {
    const mean = state[i];
    const n = state[i + 1];
    if (mean !== undefined && n !== undefined && n > 0) {
      centroids.push({ mean, n });
    }
  }
  if (centroids.length > 0) digest.pushCentroids(centroids);
  return digest;
}

/**
 * Fold raw sample `values` into an existing serialized digest (or a fresh one
 * when `state` is null/empty), returning the new serialized digest. Read-then-
 * write: the caller persists the returned state.
 */
export function pushValuesIntoState({
  state,
  values,
}: {
  state: TDigestState | null | undefined;
  values: number[];
}): TDigestState {
  const digest = deserializeTDigest(state ?? []);
  for (const v of values) digest.push(v);
  return serializeTDigest(digest);
}

/** Build a serialized digest from raw sample values. `null` for no samples. */
export function tdigestStateFromValues(values: number[]): TDigestState | null {
  if (values.length === 0) return null;
  const digest = new NearestRankTDigest();
  for (const v of values) digest.push(v);
  return serializeTDigest(digest);
}

/**
 * Merge several serialized digests into one. Null/empty inputs are skipped;
 * returns `null` when every input is empty (so an all-empty merge stays null
 * rather than an empty sketch). This is the mergeable-sketch operation that
 * lets per-bucket digests roll up (minute -> hour) or combine across rows
 * (many `(service, op)` digests -> one bucket p95).
 */
export function mergeTDigestStates(
  states: Array<TDigestState | null | undefined>,
): TDigestState | null {
  const merged = new NearestRankTDigest();
  let any = false;
  for (const state of states) {
    if (!state || state.length === 0) continue;
    const centroids: Array<{ mean: number; n: number }> = [];
    for (let i = 0; i < state.length; i += 2) {
      const mean = state[i];
      const n = state[i + 1];
      if (mean !== undefined && n !== undefined && n > 0) {
        centroids.push({ mean, n });
      }
    }
    if (centroids.length > 0) {
      merged.pushCentroids(centroids);
      any = true;
    }
  }
  return any ? serializeTDigest(merged) : null;
}

/**
 * Read a percentile `q` (0..1, e.g. 0.95 for p95) from a serialized digest.
 * Returns `null` when the digest is absent/empty or the estimate is not finite.
 */
export function percentileFromState({
  state,
  q,
}: {
  state: TDigestState | null | undefined;
  q: number;
}): number | null {
  if (!state || state.length === 0) return null;
  const value = deserializeTDigest(state).percentile(q);
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
