import type { NormalizedLogRecord } from "@checkstack/telemetry-common";
import { K8sEventListSchema, K8sEventSchema } from "./k8s-event";
import { eventToLogRecord } from "./mapper";
import { isWithinWindow } from "./window";
import type { K8sEventsConfig } from "./schema";

/**
 * Shared, guard-agnostic pull driver used by BOTH the core backend `execute`
 * (with the platform's SSRF-guarded `ctx.fetch`) and the satellite executor
 * (with a guarded fetch built from `@checkstack/backend-api`). SSRF guarding is
 * the CALLER's responsibility - this module only shapes requests and maps
 * results, so it stays free of any node/backend import and reuses one code path
 * on both sides.
 *
 * VERIFIED Kubernetes API surface (events.k8s.io/v1):
 * - LIST all namespaces: `GET {apiServerUrl}/apis/events.k8s.io/v1/events`
 * - LIST one namespace:  `GET {apiServerUrl}/apis/events.k8s.io/v1/namespaces/{ns}/events`
 * - Auth header:         `Authorization: Bearer <token>`
 * - Pagination:          `?limit=<n>&continue=<token>`; the next token is
 *                        `metadata.continue` in the response (absent = last page).
 * - Filters:             `?fieldSelector=...&labelSelector=...`
 *
 * TRANSPORT vs RESULT (healthcheck-collectors rule): a non-2xx response, a
 * non-JSON body, or a body that is not a valid list envelope THROWS (the run is
 * a transport failure). A completed 2xx list with zero events is a SUCCESS. A
 * single item that fails the Event schema is SKIPPED and counted, never fatal.
 *
 * BUDGET vs WINDOW: the Kubernetes list API returns events in KEY order
 * (namespace, then name), NOT by time, and has no server-side time filter. The
 * recent events are therefore spread over ALL pages, so a pull reads every page
 * and two independent budgets keep it bounded:
 * - `maxEventsPerPull` caps the number of EMITTED (in-window) records. It never
 *   stops the scan: stopping at the cap would drop the namespaces that sort last,
 *   the same ones on every pull. The newest records are kept, and dropping any is
 *   reported as `truncated: true`.
 * - `K8S_EVENTS_MAX_PAGES` hard-bounds the SCAN so a busy cluster (or a broken
 *   server) can never spin unboundedly. If the budget is hit while a `continue`
 *   token is still pending: a scan that saw at least one item is a BUSY cluster
 *   - stop and return what was collected with `truncated: true`; a scan that saw
 *   ZERO items across every page yet kept getting `continue` tokens is a
 *   misbehaving server - THROW a transport error.
 */

/** Per-page item cap for the Kubernetes `limit` query parameter. */
export const K8S_EVENTS_PAGE_LIMIT = 500;

/**
 * Hard cap on pages SCANNED per pull: `K8S_EVENTS_MAX_PAGES` x
 * `K8S_EVENTS_PAGE_LIMIT` items (40 x 500 = 20k). Bounds the scan so a large
 * backlog or a misbehaving `continue` loop cannot page forever; unlike
 * `maxEventsPerPull` this counts scanned items, not emitted records.
 */
export const K8S_EVENTS_MAX_PAGES = 40;

/** Operator guidance for a truncated pull, on the server and on a satellite. */
export const K8S_EVENTS_TRUNCATED_MESSAGE =
  "The Kubernetes events pull found more events than it may read or emit, so some recent events are missing. Narrow the stream with a namespace or a field selector, or raise the maximum events per pull.";

export interface K8sEventsPullResult {
  /** Records inside the current window, ready for the sink. */
  records: NormalizedLogRecord[];
  /** Total events fetched across all pages this run. */
  fetched: number;
  /** Events skipped (schema-invalid or no usable timestamp). */
  skipped: number;
  /**
   * True when `records` is a partial view of the window: more in-window events
   * than `maxEventsPerPull` were found (the newest were kept), or the page-scan
   * budget ran out while the server still had more pages. Callers should warn
   * with {@link K8S_EVENTS_TRUNCATED_MESSAGE}.
   */
  truncated: boolean;
}

/** Build the events LIST URL for the configured (or all-) namespace. */
export function buildEventsListUrl({
  apiServerUrl,
  namespace,
}: {
  apiServerUrl: string;
  namespace?: string;
}): string {
  // Strip trailing slashes without a backtracking-prone regex: CodeQL's
  // js/polynomial-redos flags a quantifier-anchored `/\/+$/` on config-derived
  // input (the apiServerUrl comes from stream config). Scanning back over the
  // '/' (char code 47) and slicing once is linear and unambiguous.
  let end = apiServerUrl.length;
  while (end > 0 && apiServerUrl.codePointAt(end - 1) === 47) end--;
  const base = apiServerUrl.slice(0, end);
  const ns = namespace?.trim();
  return ns
    ? `${base}/apis/events.k8s.io/v1/namespaces/${encodeURIComponent(ns)}/events`
    : `${base}/apis/events.k8s.io/v1/events`;
}

/** Append the page/query parameters to the list URL. */
function pageUrl({
  listUrl,
  limit,
  cont,
  fieldSelector,
  labelSelector,
}: {
  listUrl: string;
  limit: number;
  cont: string | undefined;
  fieldSelector: string | undefined;
  labelSelector: string | undefined;
}): string {
  const url = new URL(listUrl);
  url.searchParams.set("limit", String(limit));
  if (cont) url.searchParams.set("continue", cont);
  if (fieldSelector) url.searchParams.set("fieldSelector", fieldSelector);
  if (labelSelector) url.searchParams.set("labelSelector", labelSelector);
  return url.toString();
}

/** The newest `limit` records, oldest first. */
function keepNewest({
  records,
  limit,
}: {
  records: NormalizedLogRecord[];
  limit: number;
}): NormalizedLogRecord[] {
  return records
    .toSorted((a, b) => a.ts.getTime() - b.ts.getTime())
    .slice(-limit);
}

/**
 * List Kubernetes events, paging with `limit`/`continue`, and return the records
 * whose effective timestamp falls in the current window: all of them, or the
 * newest `maxEventsPerPull`. Every page is read, up to the
 * `K8S_EVENTS_MAX_PAGES` scan budget.
 * `fetchImpl` MUST already apply the SSRF egress guard.
 */
export async function runK8sEventsPull({
  config,
  fetchImpl,
  now = () => new Date(),
  abortSignal,
}: {
  config: K8sEventsConfig;
  fetchImpl: typeof fetch;
  now?: () => Date;
  abortSignal?: AbortSignal;
}): Promise<K8sEventsPullResult> {
  const at = now();
  const listUrl = buildEventsListUrl({
    apiServerUrl: config.apiServerUrl,
    namespace: config.namespace,
  });

  let records: NormalizedLogRecord[] = [];
  let fetched = 0;
  let skipped = 0;
  let cont: string | undefined;
  let pages = 0;
  let truncated = false;

  for (;;) {
    if (pages >= K8S_EVENTS_MAX_PAGES) {
      // Budget exhausted with a continue token still pending (we only reach here
      // when the previous page returned one). A scan that saw items is a busy
      // cluster - stop and report truncation; a scan that saw ZERO items across
      // every page yet kept paging is a misbehaving server - fail as transport.
      if (fetched > 0) {
        truncated = true;
        break;
      }
      throw new Error(
        `kubernetes events list exceeded the page budget (${K8S_EVENTS_MAX_PAGES} pages) without completing - server paging is misbehaving`,
      );
    }
    pages += 1;
    const url = pageUrl({
      listUrl,
      limit: K8S_EVENTS_PAGE_LIMIT,
      cont,
      fieldSelector: config.fieldSelector,
      labelSelector: config.labelSelector,
    });

    const response = await fetchImpl(url, {
      headers: {
        authorization: `Bearer ${config.bearerToken}`,
        accept: "application/json",
      },
      ...(abortSignal ? { signal: abortSignal } : {}),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(
        `kubernetes events list failed: HTTP ${response.status} ${response.statusText}`,
      );
    }

    let json: unknown;
    try {
      json = await response.json();
    } catch (error) {
      throw new Error(
        `kubernetes events list returned non-JSON body: ${String(error)}`,
      );
    }

    const list = K8sEventListSchema.safeParse(json);
    if (!list.success) {
      throw new Error(
        `kubernetes events list envelope invalid: ${list.error.message}`,
      );
    }

    for (const item of list.data.items) {
      fetched++;
      const parsed = K8sEventSchema.safeParse(item);
      if (!parsed.success) {
        skipped++;
        continue;
      }
      const record = eventToLogRecord(parsed.data);
      if (!record) {
        skipped++;
        continue;
      }
      if (
        isWithinWindow({
          ts: record.ts,
          now: at,
          lookbackSeconds: config.lookbackSeconds,
        })
      ) {
        records.push(record);
      }
    }
    // Per page, so the memory a pull holds stays bounded by the cap.
    if (records.length > config.maxEventsPerPull) {
      records = keepNewest({ records, limit: config.maxEventsPerPull });
      truncated = true;
    }

    cont = list.data.metadata?.continue;
    if (!cont) break; // last page
  }

  return { records, fetched, skipped, truncated };
}
