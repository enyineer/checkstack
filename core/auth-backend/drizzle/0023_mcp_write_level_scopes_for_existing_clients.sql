-- Better Auth only lets an OAuth client request scopes from its own stored
-- `scopes` list. MCP clients registered before the per-connection write levels
-- existed stored a list without `checkstack:write:none` / `checkstack:write:safe`;
-- discovery now advertises both, so every sign-in from such a client failed with
-- `invalid_scope`. Grant the level scopes they could already reach, never more:
--   * `checkstack:write:safe` expands to the same rules as `checkstack:write`,
--     so only clients that already hold `checkstack:write` get it.
--   * `checkstack:write:none` expands to nothing, so every client holding an
--     MCP bundle scope gets it.
-- A NULL list falls back to the server's full scope list and is left alone.
UPDATE "oauth_client"
SET "scopes" = array_append("scopes", 'checkstack:write:none')
WHERE "scopes" && ARRAY['checkstack:read', 'checkstack:write']::text[]
  AND NOT ('checkstack:write:none' = ANY ("scopes"));
--> statement-breakpoint
UPDATE "oauth_client"
SET "scopes" = array_append("scopes", 'checkstack:write:safe')
WHERE 'checkstack:write' = ANY ("scopes")
  AND NOT ('checkstack:write:safe' = ANY ("scopes"));
