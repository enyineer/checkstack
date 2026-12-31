-- The seeded global default flow (`default-alert-call`) still asked "press 2 to decline": the
-- default in voice-common became "press 2 to escalate to the next person" (and no answer hangs
-- up), but the row seeded by 0001/0003 and reshaped by 0006-0009 was never rewritten.
--
-- Only the graph Checkstack seeded is replaced; a flow somebody changed (a text, a key, a
-- connection, a step) stays. What does not count as a change: card positions (the editor adds
-- them on save), a `configVersion` of 1 (the same as none) and the order of nodes and edges.
-- `updated_at` is left alone: nobody edited the flow. On a database without the row, or with an
-- already current graph, this does nothing.
UPDATE "call_flows" SET "graph" = '{"entryNodeId":"alert","nodes":[{"id":"alert","type":"voice.keypress","prompt":{"en":"Checkstack alert: {{problem.title}} on {{system.name}}. Press 1 to acknowledge, press 2 to escalate to the next person, press 9 to repeat."},"keys":["1","2","9"],"timeoutSeconds":8,"maxRetries":2},{"id":"acknowledge","type":"voice.action","action":"acknowledge","confirm":{"en":"Acknowledged. Thank you."}},{"id":"escalate","type":"voice.action","action":"escalate","confirm":{"en":"Escalating to the next person. Thank you."}},{"id":"hangup","type":"voice.hangup"}],"edges":[{"from":{"nodeId":"alert","port":"1"},"to":"acknowledge"},{"from":{"nodeId":"alert","port":"2"},"to":"escalate"},{"from":{"nodeId":"alert","port":"9"},"to":"alert"},{"from":{"nodeId":"alert","port":"no-answer"},"to":"hangup"},{"from":{"nodeId":"alert","port":"invalid"},"to":"alert"}]}'::jsonb
FROM (SELECT '{"entryNodeId":"alert","nodes":[{"id":"alert","type":"voice.keypress","prompt":{"en":"Checkstack alert: {{problem.title}} on {{system.name}}. Press 1 to acknowledge, press 2 to decline, press 9 to repeat."},"keys":["1","2","9"],"timeoutSeconds":8,"maxRetries":2},{"id":"acknowledge","type":"voice.action","action":"acknowledge","confirm":{"en":"Acknowledged. Thank you."}},{"id":"decline","type":"voice.action","action":"decline","confirm":{"en":"Declined."}}],"edges":[{"from":{"nodeId":"alert","port":"1"},"to":"acknowledge"},{"from":{"nodeId":"alert","port":"2"},"to":"decline"},{"from":{"nodeId":"alert","port":"9"},"to":"alert"},{"from":{"nodeId":"alert","port":"no-answer"},"to":"alert"},{"from":{"nodeId":"alert","port":"invalid"},"to":"alert"}]}'::jsonb AS "graph") AS "seeded"
WHERE "call_flows"."id" = 'default-alert-call'
  AND jsonb_typeof("call_flows"."graph" -> 'nodes') = 'array'
  AND jsonb_typeof("call_flows"."graph" -> 'edges') = 'array'
  AND (
  "call_flows"."graph" || jsonb_build_object(
    'nodes', (
      SELECT jsonb_agg(
        CASE WHEN node -> 'configVersion' = '1'::jsonb THEN node - 'position' - 'configVersion' ELSE node - 'position' END
        ORDER BY node ->> 'id'
      )
      FROM jsonb_array_elements("call_flows"."graph" -> 'nodes') AS node
    ),
    'edges', (
      SELECT jsonb_agg(edge ORDER BY edge -> 'from' ->> 'nodeId', edge -> 'from' ->> 'port')
      FROM jsonb_array_elements("call_flows"."graph" -> 'edges') AS edge
    )
  )
  ) = (
  "seeded"."graph" || jsonb_build_object(
    'nodes', (
      SELECT jsonb_agg(
        CASE WHEN node -> 'configVersion' = '1'::jsonb THEN node - 'position' - 'configVersion' ELSE node - 'position' END
        ORDER BY node ->> 'id'
      )
      FROM jsonb_array_elements("seeded"."graph" -> 'nodes') AS node
    ),
    'edges', (
      SELECT jsonb_agg(edge ORDER BY edge -> 'from' ->> 'nodeId', edge -> 'from' ->> 'port')
      FROM jsonb_array_elements("seeded"."graph" -> 'edges') AS edge
    )
  )
  );
