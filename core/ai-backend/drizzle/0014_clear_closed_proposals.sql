-- A proposal that was applied or expired no longer needs the arguments it was
-- made with, and those arguments can hold a secret somebody set through the
-- assistant. Open proposals keep theirs: they live for ten minutes.
UPDATE "ai_tool_calls"
  SET "proposed_payload" = NULL
  WHERE "proposed_payload" IS NOT NULL AND "status" <> 'proposed';
--> statement-breakpoint
-- The stored tool calls of a chat turn repeat the arguments. For the tools that
-- take a secret the turn keeps its text and forgets the calls.
UPDATE "ai_messages"
  SET "model_messages" = NULL
  WHERE "model_messages"::text ~ '"toolName": "(secrets_(createSecret|setSecret|setBackendConfig|testBackend)|integration_(createConnection|updateConnection|testProviderConnection|getConnectionOptions)|auth_(updateStrategy|testStrategy)|telemetry_(createSource|updateSource|testSourceConfig)|gitops_(createProvider|updateProvider)|voice_setProviderConfig|notification_(updateDeliveryStrategy|testDeliveryStrategy)|(cache|queue)_(updateConfiguration|testConnection)|healthcheck_testNow)"';
