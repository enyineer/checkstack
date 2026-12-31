import React, { useEffect, useRef, useState } from "react";
import { Ban, CheckCircle2, CircleAlert, Hourglass, type LucideIcon } from "lucide-react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Button,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import { StatusPageApi } from "@checkstack/status-page-common";
import {
  mailLinkText,
  readMailLink,
  withoutMailLink,
  type MailLink,
  type MailLinkState,
} from "./mail-link.logic";

const TONE: Readonly<Record<MailLinkState, React.ComponentProps<typeof Alert>["tone"]>> = {
  pending: "neutral",
  ok: "success",
  unknown: "warning",
  closed: "warning",
  failed: "danger",
};

const ICON: Readonly<Record<MailLinkState, LucideIcon>> = {
  pending: Hourglass,
  ok: CheckCircle2,
  unknown: CircleAlert,
  closed: Ban,
  failed: CircleAlert,
};

export interface MailLinkRead {
  link: MailLink;
  state: MailLinkState;
  retry: () => void;
}

/**
 * Follows the link a visitor opened from a subscription mail (`?verify=` or
 * `?unsubscribe=` in the browser's own address: the public bundle's router is
 * in-memory), once, and says what came of it. `undefined` when the address
 * carries no such link.
 *
 * It does not depend on the page itself: unsubscribing also has to work after
 * the page was taken offline.
 */
export function useMailLink(): MailLinkRead | undefined {
  const client = usePluginClient(StatusPageApi);
  const [link] = useState(() => readMailLink({ search: globalThis.location?.search ?? "" }));
  const [state, setState] = useState<MailLinkState>("pending");
  const verify = client.verifyStatusPageSubscription.useMutation();
  const unsubscribe = client.unsubscribeFromStatusPage.useMutation();
  // A second run of the effect must not send the same link twice.
  const sent = useRef(false);

  const send = async ({ kind, token }: MailLink) => {
    setState("pending");
    try {
      const result =
        kind === "verify"
          ? await verify.mutateAsync({ token })
          : await unsubscribe.mutateAsync({ token });
      setState(result.ok ? "ok" : result.reason);
      // Done: a reload or a shared address must not repeat it.
      const { location, history } = globalThis;
      history.replaceState(history.state, "", withoutMailLink({ href: location.href }));
    } catch {
      setState("failed");
    }
  };

  useEffect(() => {
    if (!link || sent.current) return;
    sent.current = true;
    void send(link);
    // The link is read once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link]);

  return link && { link, state, retry: () => void send(link) };
}

/**
 * The answer to a mail link, at the top of the page and focused, so nobody has
 * to scroll to the form to learn whether it worked.
 */
export const MailLinkNotice: React.FC<{
  read: MailLinkRead;
  /** The page has a form to subscribe again. */
  canSubscribe: boolean;
}> = ({ read: { link, state, retry }, canSubscribe }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state !== "pending") ref.current?.focus();
  }, [state]);
  const { title, text } = mailLinkText({ kind: link.kind, state, canSubscribe });
  const Icon = ICON[state];
  return (
    <div ref={ref} tabIndex={-1} className="mb-6 rounded-lg outline-none">
      <Alert role="status" tone={TONE[state]}>
        <AlertIcon>
          <Icon aria-hidden className="size-4" />
        </AlertIcon>
        <AlertContent>
          <AlertTitle>{title}</AlertTitle>
          {text && <AlertDescription>{text}</AlertDescription>}
          {state === "failed" && (
            <Button variant="secondary" size="sm" className="mt-2" onClick={retry}>
              Try again
            </Button>
          )}
        </AlertContent>
      </Alert>
    </div>
  );
};
