import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

/**
 * How an agent should manage a person's notification delivery: quiet hours,
 * digests, what each channel receives, and the chat accounts behind Acknowledge
 * buttons.
 */
export function buildNotificationGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "delivery-schedule",
      label: "Notifications: quiet hours, digests, channel filters and chat accounts",
      body: [
        "Quiet hours and digests only affect EXTERNAL channels (email, Slack, Discord, Telegram, ...). The in-app inbox always receives everything at once.",
        "Read first with {{tool:notification.getMyDeliverySchedule}}: it returns the quiet-hours window (`enabled`, `timeZone`, `start`, `end`, `criticalBypass`) and one row per enabled channel (`mode` instant, hourly or daily; `dailyAt`; `respectQuietHours`; `pendingCount` of held notifications). Then change only what the user asked with {{tool:notification.setMyDeliverySchedule}}; omitted parts stay as they are.",
        "Times are 24 h `HH:MM` in the given IANA `timeZone` (for example Europe/Berlin). An end earlier than the start spans midnight (22:00 to 07:00 is overnight). Ask for the time zone if you do not know it; never guess.",
        "During quiet hours non-critical notifications are held and delivered as ONE digest per channel when the window ends. An hourly or daily channel collects notifications and delivers one digest at the next hour or at `dailyAt`. Critical notifications skip both while `criticalBypass` is on; turning it off holds critical ones too, so confirm that with the user before doing it.",
        "Saving a schedule releases whatever is currently held within about a minute. Use {{tool:notification.getUserDeliveryChannels}} for channel ids and to see which channels are enabled and configured.",
        "What a channel receives is chosen per person and channel: {{tool:notification.getUserDeliveryChannels}} returns `filter` (what applies) and `defaultFilter`. `send` is `on-call` (only on-call alerts) or `everything` (also what the person follows, from `minImportance` up, and with `includeRecoveries` also the message that something is over). On-call alerts, test messages and account messages are always delivered, and the bell shows everything. The phone call channel starts at `on-call`, so \"why did my phone not ring\" for a followed problem is answered by its `filter`. An agent cannot change it: point the person to Settings > Personal > Notification settings > Your channels, open the channel, **What to send here**.",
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
      label: "Notifications: team channels",
      body: [
        "A team channel is a shared destination of a TEAM (a Slack or Discord channel, a mailing list, a webhook, a Telegram group, a Backstage group) that receives the alerts the team follows. Only managers of the team and notification admins can set it up; check with {{tool:notification.getTeamChannelAccess}} and find the teams the user manages with {{tool:auth.getMyManagingTeams}}.",
        "Tool chain: discover the channel types this instance offers and their address fields with {{tool:notification.listTeamChannelStrategies}} (some can search destinations with {{tool:notification.searchTeamDestinations}}), then draft and propose with {{tool:notification.proposeTeamChannel}}. The draft is validated as a whole and rejected with every problem listed; fix them all and propose again. Never invent a webhook URL or chat id: ask the user for it.",
        "Applying sends a 6-digit code to the channel. Nothing is delivered until the person who sent it reads the code in the channel and confirms it with {{tool:notification.confirmTeamChannel}} (pass the channel id and challengeId the proposal returned). An expired code is resent with {{tool:notification.sendTeamChannelCode}} (at most 5 per team per minute). Changing an address sends a new code to the new address (the proposal result carries it); a rename or a schedule change keeps the verification. To edit, read the channel with {{tool:notification.listTeamChannels}} (its `address` has no secret fields) and propose with its `channelId`, leaving secret fields empty to keep them. An address that moves from a webhook URL to a picked channel sends `webhookUrl: null` to remove the stored URL.",
        "Then make the team follow what it should hear about with {{tool:notification.setTeamFollow}} (systems or groups, optionally some alert types, environments or a minimum importance) and review with {{tool:notification.listTeamFollows}}. A team cannot follow everything.",
        "Tell the user: everyone in the channel sees the alerts, and a team channel only ever gets alerts about what the TEAM can read (its grants, inherited ones and public objects), never what one member can see. Kinds gated by a rule (anomalies, SLO digests, satellites) arrive only while a current team manager holds that rule. Each channel has its own `schedule`: instant (the default), or an hourly / daily digest, plus optional quiet hours whose held alerts arrive as one digest when they end (critical alerts bypass them unless turned off). When an alert offers an Acknowledge button and the channel supports buttons, a click acts as the Checkstack user linked to the clicking chat account; an unlinked clicker gets a private link to claim the chat account, and the next click gets a code that names the claiming user and only they can enter.",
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
    {
      id: "personal-channels",
      label: "Notifications: connecting a personal channel (Backstage, ...)",
      body: [
        "Some channels reach a person at their own address in another system (their Backstage user, for example). Nothing is sent there until the person connected it. Read the state with {{tool:notification.getMyChannelIdentities}}: per channel `status` is `none`, `active` (connected, `address`), `suggested` (a directory match waiting for an answer, in `suggestion`) or `paused` (the directory no longer confirms it; `reason` says why).",
        "Answering a suggestion (Turn on, Not me, Later) is the person's own decision and happens in the browser under Settings > Personal > Notification settings > Your channels; point them there. Unless an admin vouched for the mapping, the person confirms with a code sent to that inbox, which they type there. An agent cannot type the code or sign in for them.",
        "`emailVerified: false` or `emailIsPlaceholder: true` explains why no suggestion appears: suggestions by email use verified emails only. Tell the person to sign in once with their company login, ask an admin, or enter their address in the UI.",
        "{{tool:notification.disconnectChannelIdentity}} stops delivery to the address (destructive: confirm first).",
        "Admins: {{tool:notification.getChannelIdentityAdmin}} shows how people connect (sign-in status, redirect URI), the matching rule, coverage and conflicts. Change matching with {{tool:notification.updateChannelIdentitySettings}} (`mode` email, account or off; an `account` match may be vouched for, an email match never). {{tool:notification.syncChannelDirectory}} re-reads the directory now; {{tool:notification.inviteToChannel}} sends an in-app invitation to everyone not connected yet (it messages many people: confirm first). Test sign-in needs a browser round trip and is done in the UI.",
      ].join("\n\n"),
      tools: [
        "notification.getMyChannelIdentities",
        "notification.disconnectChannelIdentity",
        "notification.getChannelIdentityAdmin",
        "notification.updateChannelIdentitySettings",
        "notification.syncChannelDirectory",
        "notification.inviteToChannel",
      ],
    },
  ];
}
