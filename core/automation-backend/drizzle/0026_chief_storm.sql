-- An automation that was converted from a webhook subscription got the mode
-- `single`, which nobody chose. A subscription delivered every event; `single`
-- drops the ones that arrive while an earlier delivery is sent or repeated. Runs
-- once, so a mode chosen after this upgrade stays. An automation that was given
-- a waiting step or a mode per context since then keeps what it has: there
-- `single` already skipped events, and may be wanted.
UPDATE "automations"
SET "definition" = "definition" || '{"mode": "parallel", "max_runs": 1000}'::jsonb
WHERE "managed_by" LIKE 'migrated-subscription:%'
  AND "definition"->>'mode' = 'single'
  AND coalesce("definition"->>'concurrency_scope', 'automation') = 'automation'
  AND NOT jsonb_path_exists(
    "definition",
    '$.actions.** ? (exists(@.delay) || exists(@.wait_for_trigger) || exists(@.wait_until))'
  );
