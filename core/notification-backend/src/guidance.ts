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
    {
      id: "team-channels",
      title: "Notifications: team channels",
      body: [
        "A team channel is a shared destination of a TEAM (a Slack or Discord channel, a mailing list, a webhook, a Telegram group) that receives the alerts the team follows. Only managers of the team and notification admins can set it up; check with {{tool:notification.getTeamChannelAccess}} and find the teams the user manages with {{tool:auth.getMyManagingTeams}}.",
        "Tool chain: discover the channel types this instance offers and their address fields with {{tool:notification.listTeamChannelStrategies}} (some can search destinations with {{tool:notification.searchTeamDestinations}}), then draft and propose with {{tool:notification.proposeTeamChannel}}. The draft is validated as a whole and rejected with every problem listed; fix them all and propose again. Never invent a webhook URL or chat id: ask the user for it.",
        "Applying sends a 6-digit code to the channel. Nothing is delivered until the person who sent it reads the code in the channel and confirms it with {{tool:notification.confirmTeamChannel}} (pass the channel id and challengeId the proposal returned). An expired code is resent with {{tool:notification.sendTeamChannelCode}} (at most 5 per team per minute). Changing an address needs a new code.",
        "Then make the team follow what it should hear about with {{tool:notification.setTeamFollow}} (systems or groups, optionally some alert types, environments or a minimum importance) and review with {{tool:notification.listTeamFollows}}. A team cannot follow everything.",
        "Tell the user: everyone in the channel sees the alerts, and a team channel only ever gets alerts about what the TEAM can read (its grants, inherited ones and public objects), never what one member can see. Kinds gated by a rule (anomalies, SLO digests, satellites) arrive only while a current team manager holds that rule. Delivery is instant: quiet hours and digests are personal and do not apply to teams.",
      ].join("\n\n"),
      tools: [
        "notification.getTeamChannelAccess",
        "notification.listTeamChannelStrategies",
        "notification.searchTeamDestinations",
        "notification.proposeTeamChannel",
        "notification.confirmTeamChannel",
        "notification.sendTeamChannelCode",
        "notification.listTeamChannels",
        "notification.setTeamFollow",
        "notification.listTeamFollows",
      ],
    },
  ];
}
