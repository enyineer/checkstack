import type { AiGuidanceSection } from "@checkstack/ai-backend";

/**
 * How an agent should manage a person's notification delivery: quiet hours,
 * digests, and the chat accounts behind Acknowledge buttons.
 */
export function buildNotificationGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "delivery-schedule",
      title: "Notifications: quiet hours, digests and chat accounts",
      body: [
        "Quiet hours and digests only affect EXTERNAL channels (email, Slack, Discord, Telegram, ...). The in-app inbox always receives everything at once.",
        "Read first with {{tool:notification.getMyDeliverySchedule}}: it returns the quiet-hours window (`enabled`, `timeZone`, `start`, `end`, `criticalBypass`) and one row per enabled channel (`mode` instant, hourly or daily; `dailyAt`; `respectQuietHours`; `pendingCount` of held notifications). Then change only what the user asked with {{tool:notification.setMyDeliverySchedule}}; omitted parts stay as they are.",
        "Times are 24 h `HH:MM` in the given IANA `timeZone` (for example Europe/Berlin). An end earlier than the start spans midnight (22:00 to 07:00 is overnight). Ask for the time zone if you do not know it; never guess.",
        "During quiet hours non-critical notifications are held and delivered as ONE digest per channel when the window ends. An hourly or daily channel collects notifications and delivers one digest at the next hour or at `dailyAt`. Critical notifications skip both while `criticalBypass` is on; turning it off holds critical ones too, so confirm that with the user before doing it.",
        "Saving a schedule releases whatever is currently held within about a minute. Use {{tool:notification.getUserDeliveryChannels}} for channel ids and to see which channels are enabled and configured.",
        "The Acknowledge button on incident messages acts as the Checkstack user who linked that chat account: {{tool:notification.listMyChatAccounts}} lists the links and {{tool:notification.unlinkMyChatAccount}} removes one. Linking itself happens in the browser from the link a click produces; an agent cannot link an account.",
      ].join("\n\n"),
      tools: [
        "notification.getMyDeliverySchedule",
        "notification.setMyDeliverySchedule",
        "notification.getUserDeliveryChannels",
        "notification.listMyChatAccounts",
        "notification.unlinkMyChatAccount",
      ],
    },
  ];
}
