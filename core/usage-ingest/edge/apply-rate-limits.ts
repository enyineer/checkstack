/**
 * Write RATE_LIMIT_RULES to the zone. Needs CLOUDFLARE_API_TOKEN with
 * Zone / WAF / Edit on the zone. `--check` prints the plan and writes nothing.
 *
 *   bun core/usage-ingest/edge/apply-rate-limits.ts [--check]
 */
import { RATE_LIMIT_RULES, RateLimitRuleSchema, ZONE_ID } from "./rate-limits";
import { fetchRules, planRules, putRules } from "./rulesets";

async function main({ check }: { check: boolean }) {
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
  if (!token) throw new Error("CLOUDFLARE_API_TOKEN is not set.");
  const desired = RATE_LIMIT_RULES.map((rule) => RateLimitRuleSchema.parse(rule));

  const existing = await fetchRules({ token, zoneId: ZONE_ID });
  const plan = planRules({ existing, desired });
  for (const [label, items] of [
    ["add", plan.added],
    ["update", plan.updated],
    ["remove", plan.removed],
  ] as const) {
    for (const item of items) console.log(`${label}: ${item}`);
  }
  if (!plan.changed) {
    console.log("Rate-limit rules are up to date.");
    return;
  }
  if (check) {
    console.log("--check: nothing written.");
    return;
  }
  await putRules({ token, zoneId: ZONE_ID, rules: plan.rules });
  console.log("Rate-limit rules applied.");
}

await main({ check: process.argv.includes("--check") });
