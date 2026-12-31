-- Ending a call is always an explicit "Hang up" node now: a node no longer carries `endPorts`
-- (outputs the author left unconnected on purpose). Convert every stored flow (`call_flows.graph`):
-- each end port that has no edge gets an edge to ONE shared, silent `voice.hangup` node (new id,
-- placed one column right of the rightmost node), and the `endPorts` field is removed from every
-- node. A port that has an edge keeps it. Idempotent: once a flow has no `endPorts` key it no
-- longer matches, so a second run changes nothing; a fresh database (no rows) is untouched.
-- Stored calls (`call_records.compiled_flow`) are left alone: the interpreter still ends a call at
-- an unconnected output, so a call in flight behaves as before.
DO $$
DECLARE
  flow RECORD;
  graph_edges jsonb;
  graph_nodes jsonb;
  new_nodes jsonb;
  node jsonb;
  port text;
  hang_id text;
  suffix int;
  needs_hangup boolean;
  max_x numeric;
  has_position boolean;
BEGIN
  FOR flow IN
    SELECT "id", "graph" FROM "call_flows"
    WHERE jsonb_typeof("graph" -> 'nodes') = 'array'
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements("graph" -> 'nodes') AS nd
        WHERE jsonb_typeof(nd) = 'object' AND nd ? 'endPorts'
      )
  LOOP
    graph_nodes := flow."graph" -> 'nodes';
    graph_edges := CASE WHEN jsonb_typeof(flow."graph" -> 'edges') = 'array' THEN flow."graph" -> 'edges' ELSE '[]'::jsonb END;
    needs_hangup := false;

    -- Which end ports have no edge yet.
    FOR node IN SELECT value FROM jsonb_array_elements(graph_nodes) LOOP
      IF jsonb_typeof(node -> 'endPorts') = 'array' THEN
        FOR port IN SELECT jsonb_array_elements_text(node -> 'endPorts') LOOP
          IF NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(graph_edges) AS e
            WHERE e -> 'from' ->> 'nodeId' = node ->> 'id' AND e -> 'from' ->> 'port' = port
          ) THEN
            needs_hangup := true;
          END IF;
        END LOOP;
      END IF;
    END LOOP;

    IF needs_hangup THEN
      hang_id := 'hangup';
      suffix := 1;
      WHILE EXISTS (SELECT 1 FROM jsonb_array_elements(graph_nodes) AS nd WHERE nd ->> 'id' = hang_id) LOOP
        suffix := suffix + 1;
        hang_id := 'hangup-' || suffix;
      END LOOP;
      -- Edges: one per end port without an edge, in node order.
      FOR node IN SELECT value FROM jsonb_array_elements(graph_nodes) LOOP
        IF jsonb_typeof(node -> 'endPorts') = 'array' THEN
          FOR port IN SELECT jsonb_array_elements_text(node -> 'endPorts') LOOP
            IF NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements(graph_edges) AS e
              WHERE e -> 'from' ->> 'nodeId' = node ->> 'id' AND e -> 'from' ->> 'port' = port
            ) THEN
              graph_edges := graph_edges || jsonb_build_array(jsonb_build_object(
                'from', jsonb_build_object('nodeId', node ->> 'id', 'port', port),
                'to', hang_id
              ));
            END IF;
          END LOOP;
        END IF;
      END LOOP;
    END IF;

    -- Nodes: drop `endPorts` everywhere, append the shared hang up node.
    SELECT COALESCE(jsonb_agg(nd - 'endPorts' ORDER BY ordinality), '[]'::jsonb)
      INTO new_nodes
      FROM jsonb_array_elements(graph_nodes) WITH ORDINALITY AS nodes(nd, ordinality);

    IF needs_hangup THEN
      SELECT max((nd -> 'position' ->> 'x')::numeric), bool_or(nd -> 'position' ? 'x')
        INTO max_x, has_position
        FROM jsonb_array_elements(graph_nodes) AS nd
        WHERE jsonb_typeof(nd -> 'position') = 'object';
      new_nodes := new_nodes || jsonb_build_array(
        CASE WHEN COALESCE(has_position, false)
          THEN jsonb_build_object('id', hang_id, 'type', 'voice.hangup', 'position', jsonb_build_object('x', max_x + 410, 'y', 0))
          ELSE jsonb_build_object('id', hang_id, 'type', 'voice.hangup')
        END
      );
    END IF;

    UPDATE "call_flows"
      SET "graph" = jsonb_set(jsonb_set(flow."graph", '{nodes}', new_nodes), '{edges}', graph_edges)
      WHERE "id" = flow."id";
  END LOOP;
END
$$;
