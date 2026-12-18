import {
  markdownMessageFormat,
  type NotificationMessageFormat,
} from "@checkstack/notification-backend-api";

const ZERO_WIDTH_SPACE = "\u200B";

/**
 * Neutralize Discord markup and mentions in untrusted text: backslash-escape
 * markdown control characters and break `@everyone` / `@here` / `<@id>` /
 * `<@&role>` / `<#channel>` with a zero-width space. This is defence in depth;
 * the primary protection is `allowed_mentions: { parse: [] }` on the message.
 */
export function escapeDiscordText({ text }: { text: string }): string {
  return text
    .replaceAll(/([\\*_~`|>[\]])/g, String.raw`\$1`)
    .replaceAll("@", `@${ZERO_WIDTH_SPACE}`)
    .replaceAll("<", `<${ZERO_WIDTH_SPACE}`);
}

/** Discord message option that makes every mention in the content inert. */
export const DISCORD_NO_MENTIONS = { parse: [] as string[] };

/**
 * Discord renders standard markdown (links, bold, code) natively, so the body
 * passes through unchanged; the format only adds what Discord itself needs to
 * be safe: untrusted names are escaped before they land in a link label.
 */
export const discordMessageFormat: NotificationMessageFormat = {
  id: "discord-markdown",
  syntax: {
    link: ({ name, url }) => `[${escapeDiscordText({ text: name })}](${url})`,
    strong: ({ text }) => `**${text}**`,
  },
  fromMarkdown: markdownMessageFormat.fromMarkdown,
};
