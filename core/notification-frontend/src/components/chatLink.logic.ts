import type { ConfirmChatLinkResult } from "@checkstack/notification-common";

/** Whether the typed text can be a 6-digit code (spaces and dashes allowed). */
export function isCompleteChatLinkCode({ code }: { code: string }): boolean {
  return /^\d{6}$/.test(code.replaceAll(/[\s.-]/g, ""));
}

/**
 * What the confirm dialog says after a failed confirm. `undefined` for
 * `linked` (the dialog closes with a toast instead).
 */
export function chatLinkResultMessage({
  result,
}: {
  result: ConfirmChatLinkResult;
}): string | undefined {
  switch (result.status) {
    case "linked": {
      return undefined;
    }
    case "wrong-code": {
      return result.attemptsLeft === 1
        ? "That code is not right. 1 try left."
        : `That code is not right. ${result.attemptsLeft} tries left.`;
    }
    case "locked": {
      return "Too many wrong codes. Click the button in chat again for a new code.";
    }
    case "other-user": {
      return "This link was sent for another Checkstack account. Sign in as the person the alert was sent to.";
    }
    case "linked-to-other-user": {
      return "This chat account is already linked to another Checkstack user. Ask them to disconnect it first.";
    }
    case "expired": {
      return "This code expired. Click the button in chat again for a new one.";
    }
  }
}
