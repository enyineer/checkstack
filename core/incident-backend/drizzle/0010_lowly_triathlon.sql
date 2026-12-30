ALTER TABLE "incidents" ADD COLUMN "resolved_at" timestamp;
--> statement-breakpoint
-- Resolved incidents take the time of the update that resolved them (the first
-- "resolved" entry of the newest run), else their last change.
UPDATE "incidents" AS i SET "resolved_at" = COALESCE(
  (SELECT min(u."created_at") FROM "incident_updates" u
    WHERE u."incident_id" = i."id" AND u."status_change" = 'resolved'
      AND u."created_at" > COALESCE(
        (SELECT max(o."created_at") FROM "incident_updates" o
          WHERE o."incident_id" = i."id" AND o."status_change" <> 'resolved'),
        '-infinity'::timestamp)),
  i."updated_at")
WHERE i."status" = 'resolved';
