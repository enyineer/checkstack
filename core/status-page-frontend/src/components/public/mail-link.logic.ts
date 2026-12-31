export interface MailLink {
  kind: "verify" | "unsubscribe";
  token: string;
}

/**
 * What came of a mail link: still asking, done, two answers of the server (see
 * `SubscriptionLinkResultSchema`), or no answer at all.
 */
export type MailLinkState = "pending" | "ok" | "unknown" | "closed" | "failed";

/** The subscription link in a page address, if there is one. */
export function readMailLink({ search }: { search: string }): MailLink | undefined {
  const params = new URLSearchParams(search);
  for (const kind of ["verify", "unsubscribe"] as const) {
    const token = params.get(kind);
    if (token) return { kind, token };
  }
  return undefined;
}

/** The same address without the secret of the mail link. */
export function withoutMailLink({ href }: { href: string }): string {
  const url = new URL(href);
  url.searchParams.delete("verify");
  url.searchParams.delete("unsubscribe");
  return `${url.pathname}${url.search}${url.hash}`;
}

/** What the visitor reads. Only `ok` says that something worked. */
export function mailLinkText({
  kind,
  state,
  canSubscribe,
}: {
  kind: MailLink["kind"];
  state: MailLinkState;
  canSubscribe: boolean;
}): { title: string; text?: string } {
  switch (state) {
    case "pending": {
      return {
        title:
          kind === "verify"
            ? "Confirming your subscription..."
            : "Unsubscribing you...",
      };
    }
    case "ok": {
      return kind === "verify"
        ? {
            title: "Your subscription is confirmed.",
            text: "You will get an email when there is an update.",
          }
        : {
            title: "You are unsubscribed.",
            text: "You will not get any more emails about this page.",
          };
    }
    case "unknown": {
      if (kind === "unsubscribe") {
        return {
          title: "This link is no longer valid.",
          text: "Your address is probably not subscribed any more. If you still get emails, use the link in the latest one.",
        };
      }
      return {
        title: "This link is no longer valid.",
        text: canSubscribe
          ? "Subscribe again at the end of this page to get a new one."
          : "Your subscription is not confirmed.",
      };
    }
    case "closed": {
      return {
        title: "This page no longer sends emails.",
        text: "You will not get any updates by email.",
      };
    }
    case "failed": {
      return {
        title: "We could not reach the server.",
        text:
          kind === "verify"
            ? "Your subscription is not confirmed yet."
            : "You are still subscribed.",
      };
    }
  }
}
