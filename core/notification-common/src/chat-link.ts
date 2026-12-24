import { resolveSettingsPath } from "@checkstack/common";
import { notificationsSettingsPage } from "./settings";

/** The settings section that connects chat accounts and asks for the code. */
export const CHAT_ACCOUNTS_SECTION = "chat-accounts";

/** Query parameter of a chat button's link: the open request to connect an account. */
export const CHAT_LINK_CHANNEL_PARAM = "linkChannel";

/**
 * Query parameter of a team channel button's link URL naming the clicking chat
 * account (`<strategyId>:<externalUserId>`) the link code is bound to. Shared
 * by the backend that builds the URL and the settings page that reads it.
 */
export const CHAT_LINK_CLICKER_PARAM = "linkClicker";

/**
 * Where a chat button's reply sends a person who has to connect their chat
 * account. The section is part of the address, because the settings page shows
 * one section at a time and only this one asks for the code.
 */
export function chatLinkPath({
  challengeId,
  clicker,
}: {
  challengeId: string;
  /** Team channel clicks: the chat account the code is bound to. */
  clicker?: string;
}): string {
  const query = new URLSearchParams({
    [CHAT_LINK_CHANNEL_PARAM]: challengeId,
    ...(clicker ? { [CHAT_LINK_CLICKER_PARAM]: clicker } : {}),
  });
  const path = resolveSettingsPath({
    page: notificationsSettingsPage,
    section: CHAT_ACCOUNTS_SECTION,
  });
  return `${path}?${query.toString()}`;
}
