-- X3: provider and engine ids are now plugin-qualified (<pluginId>.<id>). Idempotent: a row that already holds the new id is not touched. The saved provider settings (`plugin_configs` rows `provider.<id>` and `active-provider`) live in the platform config table, which a plugin migration cannot reach, so voice-backend renames them on start (`providerConfig.migrateLegacyIds`).
--> statement-breakpoint
UPDATE "call_records" SET "provider_id" = 'voice-sip.sip' WHERE "provider_id" = 'sip';
--> statement-breakpoint
UPDATE "call_records" SET "provider_id" = 'voice-twilio.twilio' WHERE "provider_id" = 'twilio';
--> statement-breakpoint
UPDATE "call_records" SET "provider_id" = 'voice.fake' WHERE "provider_id" = 'fake';
--> statement-breakpoint
UPDATE "tts_clips" SET "engine_id" = 'speech-espeak.espeak-ng' WHERE "engine_id" = 'espeak-ng';
--> statement-breakpoint
UPDATE "tts_clips" SET "engine_id" = 'speech-flite.flite' WHERE "engine_id" = 'flite';
--> statement-breakpoint
UPDATE "tts_clips" SET "engine_id" = 'speech-neural.kokoro' WHERE "engine_id" = 'kokoro';
--> statement-breakpoint
UPDATE "tts_clips" SET "engine_id" = 'speech-neural.kitten' WHERE "engine_id" = 'kitten';
--> statement-breakpoint
UPDATE "tts_clips" SET "engine_id" = 'speech-openai-compatible.openai-compatible-server-tts' WHERE "engine_id" = 'openai-compatible-server-tts';
--> statement-breakpoint
UPDATE "tts_clips" SET "engine_id" = 'speech-openai-compatible.openai-audio-tts' WHERE "engine_id" = 'openai-audio-tts';
