import React from "react";
import { Link } from "react-router";
import { ChevronDown } from "lucide-react";
import {
  ExtensionSlot,
  readyData,
  usePluginClient,
  useText,
} from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import {
  ProblemActionsSlot,
  ProblemsApi,
  type ProblemDetail,
  type ResolvedStoryLink,
} from "@checkstack/problems-common";
import {
  Button,
  PageBleed,
  cn,
  useDisclosure,
  usePerformance,
  useShellBottomBar,
} from "@checkstack/ui";

/**
 * The next step: "Assign to me" (become the responder), the kind's primary step
 * from its story links ("Open check"), and the contributed actions (link an
 * incident, page on-call) behind "More". Sticky at the bottom on phones so the
 * thumb reaches it; inline from `md` up. "Assign to me" is offered only to a caller
 * the contract lets assign responders and never for a closed problem.
 */
export const ActionBar: React.FC<{
  problem: ProblemDetail;
  primary: ResolvedStoryLink | undefined;
}> = ({ problem, primary }) => {
  const t = useText();
  const client = usePluginClient(ProblemsApi);
  const me = readyData(usePluginClient(AuthApi).getCurrentUserProfile.useGatedQuery({}))?.id;
  const take = client.setProblemResponder.useGatedMutation({
    toast: { ok: "You are handling this problem.", fail: "Could not assign the problem to you" },
  });
  const more = useDisclosure();
  const barRef = useShellBottomBar();
  const { isLowPower } = usePerformance();
  const canTake =
    !take.accessLoading &&
    take.allowed &&
    me !== undefined &&
    problem.state !== "closed" &&
    problem.responderUserId !== me;
  const youHandleIt = me !== undefined && problem.responderUserId === me && problem.state !== "closed";

  // A closed problem with no primary step would show only "More": no bar.
  if (problem.state === "closed" && !primary) return null;

  return (
    // ui-kit-allow: bordered-surface a phone-wide sticky bar (border-t only, full-bleed) that becomes a boxed bar from md up; not a Panel
    <PageBleed
      ref={barRef}
      phoneOnly
      data-testid="problem-actions"
      className="sticky bottom-0 z-10 border-t border-border bg-card py-2 md:static md:rounded-lg md:border md:px-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        {canTake && (
          <Button
            size="sm"
            disabled={take.isPending}
            onClick={() => take.mutate({ id: problem.id, userId: me })}
          >
            Assign to me
          </Button>
        )}
        {youHandleIt && <span className="text-sm text-muted-foreground">You are handling it</span>}
        {primary && (
          <Button size="sm" variant={canTake ? "secondary" : "primary"} asChild>
            <Link to={primary.href}>{t(primary.link.label)}</Link>
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          aria-label="More actions"
          {...more.triggerProps}
        >
          More actions
          <ChevronDown
            aria-hidden
            className={cn(
              "size-3.5",
              !isLowPower && "transition-transform",
              more.open && "rotate-180",
            )}
          />
        </Button>
      </div>
      <div {...more.panelProps}>
        {more.open && (
          <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border pt-2">
            <ExtensionSlot slot={ProblemActionsSlot} context={{ problem }} />
          </div>
        )}
      </div>
    </PageBleed>
  );
};
