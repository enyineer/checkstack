ALTER TABLE "call_flows" RENAME COLUMN "steps" TO "graph";--> statement-breakpoint
-- Voice has not shipped. A flow saved in the old ordered-list shape cannot be read as a graph
-- (nodes, edges, entry): re-seed the global default flow in the new shape (mirrors
-- `defaultCallFlowGraph()` in voice-common) and drop any other row still in the old shape;
-- calls fall back to the built-in default flow where none exists.
UPDATE "call_flows" SET "graph" = '{"entryNodeId":"alert","nodes":[{"id":"alert","type":"keypress","prompt":{"en":"Checkstack alert: {{problem.title}} on {{system.name}}. Press 1 to acknowledge, press 2 to decline, press 9 to repeat."},"keys":["1","2","9"],"timeoutSeconds":8,"maxRetries":2},{"id":"acknowledge","type":"action","action":"acknowledge","confirm":{"en":"Acknowledged. Thank you."},"endPorts":["done"]},{"id":"decline","type":"action","action":"decline","confirm":{"en":"Declined."},"endPorts":["done"]}],"edges":[{"from":{"nodeId":"alert","port":"1"},"to":"acknowledge"},{"from":{"nodeId":"alert","port":"2"},"to":"decline"},{"from":{"nodeId":"alert","port":"9"},"to":"alert"},{"from":{"nodeId":"alert","port":"no-answer"},"to":"alert"},{"from":{"nodeId":"alert","port":"invalid"},"to":"alert"}]}'::jsonb, "updated_at" = now()
WHERE "id" = 'default-alert-call' AND jsonb_typeof("graph") <> 'object';--> statement-breakpoint
DELETE FROM "call_flows" WHERE jsonb_typeof("graph") <> 'object';
