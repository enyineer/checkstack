-- The stored tool calls of a chat turn also repeat the drafts of health checks
-- and automations, and the outbound proxy address. Which of their fields are
-- secrets is up to each plugin, so no list of names finds them all: the turn
-- keeps its text and forgets the calls, as in the migration before this one.
UPDATE "ai_messages"
  SET "model_messages" = NULL
  WHERE "model_messages"::text ~ '"toolName": "(healthcheck_(propose|update|validateConfiguration)|automation_(propose|update|validateDefinition|testStep)|outbound-proxy_updateOutboundProxySettings)"';
