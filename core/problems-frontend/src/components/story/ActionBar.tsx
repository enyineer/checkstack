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
import { ResponderPicker } from "../ResponderControl";

/**
 * The next step: "Acknowledge" (tell the others you are handling it), the
 * kind's primary step from its story links ("Open check"), and the rest
 * (assign someone else, link an incident, page on-call) behind "More actions".
 * Sticky at the bottom on phones so the thumb reaches it; inline from `md` up.
 * Who handles it is said once, in the Status card. "Acknowledge" is offered
 * only to a caller the contract lets assign responders and never for a closed
 * problem.
 */
export const ActionBar: React.FC<{
  problem: ProblemDetail;
  primary: ResolvedStoryLink | undefined;
}> = ({ problem, primary }) => {
  const t = useText();
  const client = usePluginClient(ProblemsApi);
  const me = readyData(usePluginClient(AuthApi).getCurrentUserProfile.useGatedQuery({}))?.id;
  const take = client.setProblemResponder.useGatedMutation({
    toast: { ok: "You are handling it.", fail: "Could not acknowledge the problem" },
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
  const canAssign = !take.accessLoading && take.allowed && problem.state !== "closed";
  const [assigning, setAssigning] = React.useState(false);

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
            Acknowledge
          </Button>
        )}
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
            {canAssign &&
              (assigning ? (
                <ResponderPicker problem={problem} onDone={() => setAssigning(false)} />
              ) : (
                <Button size="sm" variant="secondary" onClick={() => setAssigning(true)}>
                  Assign to someone else
                </Button>
              ))}
            <ExtensionSlot slot={ProblemActionsSlot} context={{ problem }} />
          </div>
        )}
      </div>
    </PageBleed>
  );
};
