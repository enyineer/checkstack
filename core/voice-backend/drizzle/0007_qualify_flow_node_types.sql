-- Flow node types are plugin-qualified ids now ("say" -> "voice.say"): the six built-in node
-- types are contributed by the voice plugin through the same extension point a plugin uses.
-- Rewrite the `type` of every node of every stored flow (`call_flows.graph`) and of every flow
-- a stored call runs (`call_records.compiled_flow`), so a call in flight and the call history
-- keep working. A node already holding a qualified id (a type contributed by another plugin, or
-- a row this ran on before) is not touched, so the statements are idempotent and apply on a
-- fresh database (no rows) as well as a populated one.
UPDATE "call_flows" SET "graph" = jsonb_set(
	"graph",
	'{nodes}',
	(
		SELECT COALESCE(jsonb_agg(
			CASE WHEN node ->> 'type' IN ('say', 'keypress', 'listen', 'pause', 'action', 'hangup')
				THEN jsonb_set(node, '{type}', to_jsonb('voice.' || (node ->> 'type')))
				ELSE node
			END ORDER BY ordinality
		), '[]'::jsonb)
		FROM jsonb_array_elements("graph" -> 'nodes') WITH ORDINALITY AS nodes(node, ordinality)
	)
)
WHERE jsonb_typeof("graph" -> 'nodes') = 'array'
	AND EXISTS (
		SELECT 1 FROM jsonb_array_elements("graph" -> 'nodes') AS node
		WHERE node ->> 'type' IN ('say', 'keypress', 'listen', 'pause', 'action', 'hangup')
	);--> statement-breakpoint
UPDATE "call_records" SET "compiled_flow" = jsonb_set(
	"compiled_flow",
	'{nodes}',
	(
		SELECT COALESCE(jsonb_agg(
			CASE WHEN node ->> 'type' IN ('say', 'keypress', 'listen', 'pause', 'action', 'hangup')
				THEN jsonb_set(node, '{type}', to_jsonb('voice.' || (node ->> 'type')))
				ELSE node
			END ORDER BY ordinality
		), '[]'::jsonb)
		FROM jsonb_array_elements("compiled_flow" -> 'nodes') WITH ORDINALITY AS nodes(node, ordinality)
	)
)
WHERE jsonb_typeof("compiled_flow" -> 'nodes') = 'array'
	AND EXISTS (
		SELECT 1 FROM jsonb_array_elements("compiled_flow" -> 'nodes') AS node
		WHERE node ->> 'type' IN ('say', 'keypress', 'listen', 'pause', 'action', 'hangup')
	);
