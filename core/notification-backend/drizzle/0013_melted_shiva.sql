-- Chat-account link requests moved onto the platform verification service
-- (core `verification_challenges`, purpose `notification.chat-link`). Rows here
-- were 15-minute, single-use prompts created by unlinked button clicks; none is
-- durable user data. A prompt still pending at upgrade time simply asks the
-- person to click the button again. Linked identities
-- (`notification_channel_identities`) are untouched.
DROP TABLE "notification_channel_link_requests" CASCADE;
