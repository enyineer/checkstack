ALTER TABLE "role_access_rule" ADD COLUMN "superseded" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- While old and new pods run side by side, an old pod still gives new people the
-- role "users", which became "viewer". Without this the insert fails half way and
-- leaves an account without any role behind.
CREATE FUNCTION "users_role_is_viewer"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  "has_users" boolean;
BEGIN
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I."role" WHERE "id" = ''users'')', TG_TABLE_SCHEMA)
    INTO "has_users";
  IF NOT "has_users" THEN
    NEW."role_id" := 'viewer';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "user_role_users_is_viewer" BEFORE INSERT ON "user_role"
  FOR EACH ROW WHEN (NEW."role_id" = 'users') EXECUTE FUNCTION "users_role_is_viewer"();
