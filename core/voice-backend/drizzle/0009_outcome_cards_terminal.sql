-- The outcome cards (Acknowledge, Decline and the new Escalate, all `voice.action`) END the call
-- now: they have no `done` output. What used to follow an outcome card is folded into the card's
-- confirmation text where that is exact, so a stored flow keeps saying the same words:
--
--   action --done--> Say (fixed text, only reached from here) --next--> ... --> Hang up
--
-- Every fixed Say on that chain, then the Hang up text, is appended to the card's confirmation
-- (per language, joined with a space; a language a part lacks uses that part's English text).
-- The folded Say cards are deleted, and a Hang up card nothing leads to any more is deleted too
-- (a Hang up card another output still leads to stays). The `done` edge goes away.
--
-- NOT exact, and handled the same way (the tail is dropped, a NOTICE names the flow and card):
-- a `done` that leads to anything but Say/Hang up (a question, a Pause, ...), to an
-- assistant-written Say, or to a Say that other outputs also lead to. The decision itself
-- (acknowledge / decline) is unchanged, and the call now ends right after the confirmation
-- instead of carrying on. Stored calls (`call_records.compiled_flow`) are left alone: a call in
-- flight ends at the card (the interpreter ignores a `done` route). Idempotent: once no action
-- node has a `done` edge the flow no longer matches; a fresh database (no rows) is untouched.
DO $$
DECLARE
  flow RECORD;
  nodes jsonb;
  edges jsonb;
  entry text;
  action_id text;
  action_node jsonb;
  cur text;
  n jsonb;
  parts jsonb[];
  folded_say text[];
  folded_hang text;
  inexact boolean;
  guard int;
  merged jsonb;
  incoming int;
  outgoing int;
BEGIN
  FOR flow IN
    SELECT "id", "graph" FROM "call_flows"
    WHERE jsonb_typeof("graph" -> 'nodes') = 'array'
      AND jsonb_typeof("graph" -> 'edges') = 'array'
      AND EXISTS (
        SELECT 1
        FROM jsonb_array_elements("graph" -> 'edges') AS e,
             jsonb_array_elements("graph" -> 'nodes') AS nd
        WHERE e -> 'from' ->> 'port' = 'done'
          AND nd ->> 'id' = e -> 'from' ->> 'nodeId'
          AND nd ->> 'type' = 'voice.action'
      )
  LOOP
    nodes := flow."graph" -> 'nodes';
    edges := flow."graph" -> 'edges';
    entry := flow."graph" ->> 'entryNodeId';

    FOR action_id IN
      SELECT nd ->> 'id' FROM jsonb_array_elements(flow."graph" -> 'nodes') AS nd
      WHERE nd ->> 'type' = 'voice.action'
    LOOP
      SELECT nd INTO action_node FROM jsonb_array_elements(nodes) AS nd WHERE nd ->> 'id' = action_id;
      SELECT e ->> 'to' INTO cur FROM jsonb_array_elements(edges) AS e
        WHERE e -> 'from' ->> 'nodeId' = action_id AND e -> 'from' ->> 'port' = 'done' LIMIT 1;
      -- Stale edges of the node (any port) go away in every case.
      IF NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(edges) AS e WHERE e -> 'from' ->> 'nodeId' = action_id
      ) THEN
        CONTINUE;
      END IF;

      parts := ARRAY[]::jsonb[];
      IF jsonb_typeof(action_node -> 'confirm') = 'object' THEN
        parts := parts || (action_node -> 'confirm');
      END IF;
      folded_say := ARRAY[]::text[];
      folded_hang := NULL;
      inexact := false;
      guard := 0;

      WHILE cur IS NOT NULL AND guard < 200 LOOP
        guard := guard + 1;
        SELECT nd INTO n FROM jsonb_array_elements(nodes) AS nd WHERE nd ->> 'id' = cur;
        IF n IS NULL THEN
          EXIT;
        ELSIF n ->> 'type' = 'voice.hangup' THEN
          IF jsonb_typeof(n -> 'text') = 'object' THEN
            parts := parts || (n -> 'text');
          END IF;
          folded_hang := cur;
          EXIT;
        ELSIF n ->> 'type' = 'voice.say'
          AND COALESCE(n ->> 'source', 'fixed') = 'fixed'
          AND jsonb_typeof(n -> 'text') = 'object' THEN
          SELECT count(*) INTO incoming FROM jsonb_array_elements(edges) AS e WHERE e ->> 'to' = cur;
          SELECT count(*) INTO outgoing FROM jsonb_array_elements(edges) AS e WHERE e -> 'from' ->> 'nodeId' = cur;
          IF incoming <> 1 OR outgoing > 1 OR cur = ANY (folded_say) THEN
            inexact := true;
            EXIT;
          END IF;
          parts := parts || (n -> 'text');
          folded_say := folded_say || cur;
          SELECT e ->> 'to' INTO cur FROM jsonb_array_elements(edges) AS e
            WHERE e -> 'from' ->> 'nodeId' = n ->> 'id' AND e -> 'from' ->> 'port' = 'next' LIMIT 1;
        ELSE
          inexact := true;
          EXIT;
        END IF;
      END LOOP;

      IF inexact THEN
        RAISE NOTICE 'call flow %: the steps after outcome card "%" cannot be folded exactly into its confirmation; the call now ends after the card', flow."id", action_id;
      END IF;

      -- The confirmation: every part, per language, joined with a space.
      SELECT COALESCE(jsonb_object_agg(loc, txt), '{}'::jsonb) INTO merged
      FROM (
        SELECT loc, left(btrim(string_agg(piece, ' ' ORDER BY ord)), 1000) AS txt
        FROM (
          SELECT l.loc, p.ord,
            COALESCE(NULLIF(btrim(p.part ->> l.loc), ''), NULLIF(btrim(p.part ->> 'en'), ''), '') AS piece
          FROM unnest(parts) WITH ORDINALITY AS p(part, ord)
          CROSS JOIN (
            SELECT DISTINCT k AS loc FROM unnest(parts) AS q(part), jsonb_object_keys(q.part) AS k
          ) AS l
        ) AS x
        WHERE piece <> ''
        GROUP BY loc
      ) AS y
      WHERE txt <> '';

      -- Edges: drop every edge of the card and every edge into or out of a folded Say.
      SELECT COALESCE(jsonb_agg(e ORDER BY ordinality), '[]'::jsonb) INTO edges
        FROM jsonb_array_elements(edges) WITH ORDINALITY AS t(e, ordinality)
        WHERE e -> 'from' ->> 'nodeId' <> action_id
          AND NOT (e -> 'from' ->> 'nodeId' = ANY (folded_say))
          AND NOT (e ->> 'to' = ANY (folded_say));

      -- Nodes: update the card, delete the folded Say cards, and the Hang up card when nothing leads to it now.
      SELECT COALESCE(jsonb_agg(
        CASE
          WHEN nd ->> 'id' = action_id THEN
            CASE WHEN merged = '{}'::jsonb THEN nd - 'confirm' ELSE jsonb_set(nd, '{confirm}', merged) END
          ELSE nd
        END ORDER BY ordinality
      ), '[]'::jsonb) INTO nodes
        FROM jsonb_array_elements(nodes) WITH ORDINALITY AS t(nd, ordinality)
        WHERE NOT (nd ->> 'id' = ANY (folded_say))
          AND NOT (
            folded_hang IS NOT NULL
            AND nd ->> 'id' = folded_hang
            AND nd ->> 'id' IS DISTINCT FROM entry
            AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(edges) AS e WHERE e ->> 'to' = folded_hang)
          );
    END LOOP;

    UPDATE "call_flows"
      SET "graph" = jsonb_set(jsonb_set(flow."graph", '{nodes}', nodes), '{edges}', edges)
      WHERE "id" = flow."id";
  END LOOP;
END
$$;
