/**
 * Pure helpers and a small API client for the zone's `http_ratelimit` entry
 * point ruleset. Only rules whose description starts with MANAGED_PREFIX are
 * owned here; every other rule in the phase is passed through unchanged.
 */
import { z } from "zod";
import { MANAGED_PREFIX, type RateLimitRule } from "./rate-limits";

const API = "https://api.cloudflare.com/client/v4";
const PHASE = "http_ratelimit";

/** A rule as the API returns it. Unknown fields are kept for pass-through. */
export const RemoteRuleSchema = z
  .object({
    id: z.string().optional(),
    description: z.string().optional(),
    expression: z.string(),
    action: z.string(),
    enabled: z.boolean().optional(),
    ratelimit: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();
export type RemoteRule = z.infer<typeof RemoteRuleSchema>;

const EnvelopeSchema = z.object({
  success: z.boolean(),
  errors: z.array(z.object({ code: z.number(), message: z.string() })).default([]),
  result: z
    .object({ rules: z.array(RemoteRuleSchema).optional() })
    .passthrough()
    .nullable()
    .optional(),
});

/** Cloudflare's "no entry point ruleset in this phase yet". */
const NO_ENTRYPOINT_CODE = 10_003;

export function isManaged({ rule }: { rule: { description?: string } }): boolean {
  return (rule.description ?? "").startsWith(MANAGED_PREFIX);
}

/** Fields a rule is compared and written on (ids and timestamps excluded). */
function comparable({ rule }: { rule: RemoteRule | RateLimitRule }) {
  const ratelimit: Record<string, unknown> = { ...rule.ratelimit };
  // Cloudflare stores `characteristics` in its own order; the set is what counts.
  if (Array.isArray(ratelimit.characteristics)) {
    ratelimit.characteristics = ratelimit.characteristics.map(String).toSorted();
  }
  return {
    description: rule.description ?? "",
    expression: rule.expression,
    action: rule.action,
    enabled: rule.enabled ?? true,
    ratelimit,
  };
}

/** Stable JSON: object keys sorted, so equal rules compare equal. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value).toSorted(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export interface RulesPlan {
  /** The full rule list to PUT: unmanaged rules first, then the desired ones. */
  rules: Array<Record<string, unknown>>;
  changed: boolean;
  added: string[];
  removed: string[];
  updated: string[];
}

/**
 * Merge the desired managed rules into the phase's current rules. Unmanaged
 * rules keep their id and every field. Managed rules are matched by
 * description: an unchanged one keeps its id, a changed one is rewritten,
 * a missing one is added and a managed rule no longer desired is removed.
 */
export function planRules({
  existing,
  desired,
}: {
  existing: RemoteRule[];
  desired: RateLimitRule[];
}): RulesPlan {
  const unmanaged = existing.filter((rule) => !isManaged({ rule }));
  const managedByDescription = new Map(
    existing.filter((rule) => isManaged({ rule })).map((rule) => [rule.description ?? "", rule]),
  );
  const added: string[] = [];
  const updated: string[] = [];
  const managed = desired.map((rule) => {
    const current = managedByDescription.get(rule.description);
    managedByDescription.delete(rule.description);
    const next = comparable({ rule });
    if (!current) {
      added.push(rule.description);
      return next;
    }
    if (stableJson(comparable({ rule: current })) !== stableJson(next)) {
      updated.push(rule.description);
      return next;
    }
    return { ...next, ...(current.id ? { id: current.id } : {}) };
  });
  const removed = [...managedByDescription.keys()];
  return {
    rules: [...unmanaged, ...managed],
    changed: added.length + updated.length + removed.length > 0,
    added,
    removed,
    updated,
  };
}

async function call({
  token,
  zoneId,
  method,
  body,
  fetchImpl,
}: {
  token: string;
  zoneId: string;
  method: "GET" | "PUT";
  body?: unknown;
  fetchImpl: typeof fetch;
}) {
  const response = await fetchImpl(`${API}/zones/${zoneId}/rulesets/phases/${PHASE}/entrypoint`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return EnvelopeSchema.parse(await response.json());
}

/** The phase's current rules; an empty list when no entry point exists yet. */
export async function fetchRules({
  token,
  zoneId,
  fetchImpl = fetch,
}: {
  token: string;
  zoneId: string;
  fetchImpl?: typeof fetch;
}): Promise<RemoteRule[]> {
  const envelope = await call({ token, zoneId, method: "GET", fetchImpl });
  if (envelope.success) return envelope.result?.rules ?? [];
  if (envelope.errors.some((error) => error.code === NO_ENTRYPOINT_CODE)) return [];
  throw new Error(`Reading the rate-limit rules failed: ${JSON.stringify(envelope.errors)}`);
}

/** Replace the phase's rules (creates the entry point when it is missing). */
export async function putRules({
  token,
  zoneId,
  rules,
  fetchImpl = fetch,
}: {
  token: string;
  zoneId: string;
  rules: RulesPlan["rules"];
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const envelope = await call({ token, zoneId, method: "PUT", body: { rules }, fetchImpl });
  if (!envelope.success) {
    throw new Error(`Writing the rate-limit rules failed: ${JSON.stringify(envelope.errors)}`);
  }
}
