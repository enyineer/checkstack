-- The "First steps" tour chapter moved from the anomaly plugin to the tips
-- platform (`anomaly.first-steps` -> `tips.first-steps`). Carry stored progress
-- and "don't ask again" dismissals over to the new id. A row that already exists
-- under the new id wins (it is newer); the old row is then dropped either way.
UPDATE "tour_chapter_progress" AS old
SET "chapter_id" = 'tips.first-steps'
WHERE old."chapter_id" = 'anomaly.first-steps'
  AND NOT EXISTS (
    SELECT 1 FROM "tour_chapter_progress" AS cur
    WHERE cur."user_id" = old."user_id" AND cur."chapter_id" = 'tips.first-steps'
  );
--> statement-breakpoint
DELETE FROM "tour_chapter_progress" WHERE "chapter_id" = 'anomaly.first-steps';
--> statement-breakpoint
UPDATE "user_tip_dismissal" AS old
SET "tip_id" = 'tips.tour.mute.tips.first-steps'
WHERE old."tip_id" = 'tips.tour.mute.anomaly.first-steps'
  AND NOT EXISTS (
    SELECT 1 FROM "user_tip_dismissal" AS cur
    WHERE cur."user_id" = old."user_id" AND cur."tip_id" = 'tips.tour.mute.tips.first-steps'
  );
--> statement-breakpoint
DELETE FROM "user_tip_dismissal" WHERE "tip_id" = 'tips.tour.mute.anomaly.first-steps';
