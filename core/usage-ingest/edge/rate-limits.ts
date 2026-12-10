/**
 * Cloudflare rate-limiting rules in front of the ingest Worker, as code.
 * `apply-rate-limits.ts` writes them to the zone's `http_ratelimit` entry point
 * ruleset; the deploy workflow runs it after `wrangler deploy`. Edit this file
 * and release to change a rule, never the dashboard: the next deploy would put
 * the values from here back.
 *
 * The zone is on the Free plan, which allows one rate-limiting rule, a 10
 * second counting period and a 10 second block, counted per IP address and
 * Cloudflare data centre (`ip.src` + `cf.colo.id`).
 */
import { z } from "zod";

/** The `checkstack.dev` zone. An identifier, not a secret. */
export const ZONE_ID = "411077a922976e88bc81168e956dd092";

/**
 * Prefix of every rule description this package manages. Rules in the zone
 * without it (added by hand or by another project) are kept as they are.
 */
export const MANAGED_PREFIX = "[usage-ingest] ";

export const RateLimitRuleSchema = z.object({
  description: z.string().startsWith(MANAGED_PREFIX),
  expression: z.string().min(1),
  action: z.literal("block"),
  enabled: z.boolean(),
  ratelimit: z.object({
    characteristics: z.array(z.string()).min(1),
    period: z.number().int().positive(),
    requests_per_period: z.number().int().positive(),
    mitigation_timeout: z.number().int().nonnegative(),
  }),
});
export type RateLimitRule = z.infer<typeof RateLimitRuleSchema>;

export const RATE_LIMIT_RULES: RateLimitRule[] = [
  {
    // Instances send one report a day (2 a day are accepted), so 10 per 10
    // seconds from one address only trips on a flood, even with many
    // installations behind one NAT.
    description: `${MANAGED_PREFIX}POST /v1/report per IP`,
    expression:
      '(http.host eq "usage.checkstack.dev" and http.request.method eq "POST" and http.request.uri.path eq "/v1/report")',
    action: "block",
    enabled: true,
    ratelimit: {
      characteristics: ["ip.src", "cf.colo.id"],
      period: 10,
      requests_per_period: 10,
      mitigation_timeout: 10,
    },
  },
];
