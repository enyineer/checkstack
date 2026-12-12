import type { CheckstackClient } from "@checkstack/sdk";

/**
 * Configure the demo admin's personal notification channels, quiet hours and
 * digests, so the notification settings render configured instead of "Setup
 * required".
 *
 * Every endpoint is CLEARLY FAKE and can never be contacted: hostnames use the
 * reserved `.invalid` TLD (RFC 6761), which never resolves. The screenshot
 * instance runs no live checks, so nothing is sent in the first place; the
 * reserved names make sure a stray delivery goes nowhere. `.invalid` (not
 * `.example`) because some resolvers still forward `.example` queries, so a
 * delivery attempt could leave the machine.
 */
export const FAKE_ENDPOINTS = {
  smtpHost: "smtp.acme.invalid",
  fromAddress: "alerts@acme.invalid",
  slackWebhook: "https://hooks.slack.invalid/services/ACME/ONCALL/demo",
  discordWebhook: "https://discord.invalid/api/webhooks/acme/platform-alerts",
  webhook: "https://alerts.acme.invalid/checkstack/notify",
} as const;

const STRATEGY = {
  email: "notification-smtp.smtp",
  slack: "notification-slack.slack",
  discord: "notification-discord.discord",
  webhook: "notification-webhook.webhook",
} as const;

export async function seedNotificationChannels({
  client,
}: {
  client: CheckstackClient;
}): Promise<void> {
  // Platform side: the channels an admin offers.
  await client.notification.updateDeliveryStrategy({
    strategyId: STRATEGY.email,
    enabled: true,
    config: {
      host: FAKE_ENDPOINTS.smtpHost,
      port: 587,
      secure: false,
      fromAddress: FAKE_ENDPOINTS.fromAddress,
      fromName: "Acme Checkstack",
    },
  });
  for (const strategyId of [STRATEGY.slack, STRATEGY.discord, STRATEGY.webhook]) {
    await client.notification.updateDeliveryStrategy({ strategyId, enabled: true });
  }

  // Personal side: the admin's own endpoints.
  await client.notification.setUserDeliveryPreference({
    strategyId: STRATEGY.email,
    enabled: true,
  });
  await client.notification.setUserDeliveryPreference({
    strategyId: STRATEGY.slack,
    enabled: true,
    userConfig: { webhookUrl: FAKE_ENDPOINTS.slackWebhook },
  });
  await client.notification.setUserDeliveryPreference({
    strategyId: STRATEGY.discord,
    enabled: true,
    userConfig: { webhookUrl: FAKE_ENDPOINTS.discordWebhook },
  });
  await client.notification.setUserDeliveryPreference({
    strategyId: STRATEGY.webhook,
    enabled: true,
    userConfig: { url: FAKE_ENDPOINTS.webhook },
  });

  // Quiet hours overnight (critical still gets through), Slack instant, email
  // as a daily digest, Discord hourly.
  await client.notification.setMyDeliverySchedule({
    quietHours: {
      enabled: true,
      timeZone: "Europe/Berlin",
      start: "22:00",
      end: "07:00",
      criticalBypass: true,
    },
    channels: [
      { strategyId: STRATEGY.slack, mode: "instant", dailyAt: "08:00", respectQuietHours: true },
      { strategyId: STRATEGY.email, mode: "daily", dailyAt: "08:00", respectQuietHours: true },
      { strategyId: STRATEGY.discord, mode: "hourly", dailyAt: "08:00", respectQuietHours: true },
      { strategyId: STRATEGY.webhook, mode: "instant", dailyAt: "08:00", respectQuietHours: false },
    ],
  });
}
